import {
  DEFAULT_SIM_PARAMS,
  createFixedClock,
  createSimulation,
  resetClockBaseline,
  stepFixedClock,
  stepSimulation,
  type SimState,
} from '../sim/index.js';
import { createInputController } from './input.js';
import { createGameRenderer, type RendererHandle } from './renderer.js';
import { MAX_NICKNAME_LENGTH, loadNickname, saveNickname } from './storage.js';

const VIEWPORT_ASPECT =
  DEFAULT_SIM_PARAMS.screenWidth /
  (DEFAULT_SIM_PARAMS.visibleFloors * DEFAULT_SIM_PARAMS.floorHeight);

const DEFAULT_SEED = 2026;

export async function mountGame(root: HTMLElement): Promise<void> {
  const savedName = loadNickname();
  const supportsFullscreen =
    typeof document.fullscreenEnabled === 'boolean' && document.fullscreenEnabled;

  root.innerHTML = `
    <div class="shell">
      <div class="orientation-hint" role="status" aria-live="polite">
        Gire para a orientação vertical para melhor visão
      </div>

      <section class="title-screen" id="title-screen">
        <div class="title-kicker">Primeiro corredor jogável</div>
        <h1 class="title-heading">Barefoot Tower</h1>
        <p class="title-subtitle">
          Atravesse o andar descalço, salte mesas e caixas e teste a câmera. Sem cadastro.
        </p>
        <form id="start-form" class="nickname-field">
          <label for="nickname-input">Apelido (opcional, até ${MAX_NICKNAME_LENGTH} caracteres)</label>
          <input
            id="nickname-input"
            type="text"
            maxlength="${MAX_NICKNAME_LENGTH}"
            placeholder="John"
            autocomplete="off"
            value="${escapeHtmlAttr(savedName)}"
          />
          <button type="submit" class="play-btn" id="play-btn">Jogar</button>
        </form>
        <div class="title-meta">
          <span>Desktop: A / D e Espaço</span>
          ${supportsFullscreen ? '<button type="button" class="icon-btn" id="title-fs-btn">Tela cheia</button>' : ''}
        </div>
      </section>

      <main class="play-column hidden" id="play-column">
        <header class="hud" id="hud">
          <div class="hud-group">
            <span class="hud-name" id="hud-name">John</span>
            <span class="hud-badge" id="hud-pos">0.0 / 4.0</span>
            <span class="hud-badge" id="hud-time">0.0s</span>
          </div>
          <div class="hud-actions">
            ${
              import.meta.env.DEV
                ? '<button type="button" class="icon-btn" id="dev-debug-btn" title="Alternar FPS e colisões (F3)">Debug</button>'
                : ''
            }
            ${
              supportsFullscreen
                ? '<button type="button" class="icon-btn" id="hud-fs-btn">Tela cheia</button>'
                : ''
            }
          </div>
        </header>

        <div class="viewport-frame" id="viewport-frame"></div>

        <footer class="controls-bar" id="controls-bar">
          <div class="joystick-zone" id="joystick-zone" aria-label="Controle direcional esquerdo">
            <div class="joystick-axis"></div>
            <div class="joystick-thumb" id="joystick-thumb"></div>
          </div>
          <div class="controls-hint">
            A / D ou joystick<br />Espaço ou botão Saltar
          </div>
          <button type="button" class="jump-btn" id="jump-btn" aria-label="Saltar">
            SALTAR
          </button>
        </footer>
      </main>
    </div>
  `;

  const titleScreen = mustGet<HTMLElement>(root, '#title-screen');
  const startForm = mustGet<HTMLFormElement>(root, '#start-form');
  const nicknameInput = mustGet<HTMLInputElement>(root, '#nickname-input');
  const playColumn = mustGet<HTMLElement>(root, '#play-column');
  const hud = mustGet<HTMLElement>(root, '#hud');
  const hudName = mustGet<HTMLElement>(root, '#hud-name');
  const hudPos = mustGet<HTMLElement>(root, '#hud-pos');
  const hudTime = mustGet<HTMLElement>(root, '#hud-time');
  const viewportFrame = mustGet<HTMLElement>(root, '#viewport-frame');
  const controlsBar = mustGet<HTMLElement>(root, '#controls-bar');
  const joystickZone = mustGet<HTMLElement>(root, '#joystick-zone');
  const joystickThumb = mustGet<HTMLElement>(root, '#joystick-thumb');
  const jumpBtn = mustGet<HTMLButtonElement>(root, '#jump-btn');
  const devDebugBtn = import.meta.env.DEV
    ? root.querySelector<HTMLButtonElement>('#dev-debug-btn')
    : null;

  const input = createInputController();
  const clock = createFixedClock(DEFAULT_SIM_PARAMS);
  let sim: SimState = createSimulation(DEFAULT_SEED);
  let renderer: RendererHandle | null = null;
  let started = false;
  let rafId = 0;

  // Dev-only debug overlay state
  let debugVisible = false;
  let smoothedFps = 60;
  let lastRenderTimestampMs: number | null = null;

  // Fullscreen toggle
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore user-agent fullscreen rejection
    }
  };

  const fsButtons = ['#title-fs-btn', '#hud-fs-btn']
    .map((selector) => root.querySelector<HTMLButtonElement>(selector))
    .filter((btn): btn is HTMLButtonElement => btn !== null);

  const syncFullscreenLabels = () => {
    const label = document.fullscreenElement ? 'Sair tela cheia' : 'Tela cheia';
    for (const btn of fsButtons) {
      btn.textContent = label;
    }
  };

  for (const btn of fsButtons) {
    btn.addEventListener('click', () => {
      void toggleFullscreen();
    });
  }
  document.addEventListener('fullscreenchange', syncFullscreenLabels);

  // Layout sizing preserving exact vertical 3-floor FOV across resize and rotation
  const updateLayout = () => {
    if (!started) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const padX = 16;
    const padY = 16;
    const gapTotal = 16;
    const hudH = hud.getBoundingClientRect().height || 44;
    const controlsH = controlsBar.getBoundingClientRect().height || 108;

    const maxAvailW = Math.max(180, vw - padX);
    const maxAvailH = Math.max(180, vh - padY - gapTotal - hudH - controlsH);

    let frameW = maxAvailW;
    let frameH = frameW / VIEWPORT_ASPECT;
    if (frameH > maxAvailH) {
      frameH = maxAvailH;
      frameW = frameH * VIEWPORT_ASPECT;
    }

    frameW = Math.floor(frameW);
    frameH = Math.floor(frameH);

    viewportFrame.style.width = `${frameW}px`;
    viewportFrame.style.height = `${frameH}px`;
    hud.style.width = `${Math.max(frameW, Math.min(vw - padX, 420))}px`;
    controlsBar.style.width = `${Math.max(frameW, Math.min(vw - padX, 420))}px`;

    renderer?.resize(frameW, frameH);
  };

  // Virtual left analog joystick
  let joystickPointerId: number | null = null;
  const maxStickOffsetPx = 28;

  const resetJoystickVisual = () => {
    joystickPointerId = null;
    joystickThumb.classList.remove('dragging');
    joystickThumb.style.transform = 'translate3d(0, 0, 0)';
    input.setJoystickValue(0);
  };

  const updateJoystickFromPointer = (clientX: number) => {
    const rect = joystickZone.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const dx = clientX - centerX;
    const clamped = Math.max(-maxStickOffsetPx, Math.min(maxStickOffsetPx, dx));
    const normalized = clamped / maxStickOffsetPx;
    const value = Math.abs(normalized) < 0.08 ? 0 : normalized;
    joystickThumb.style.transform = `translate3d(${clamped}px, 0, 0)`;
    input.setJoystickValue(value);
  };

  joystickZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (joystickPointerId !== null) return;
    joystickPointerId = e.pointerId;
    joystickZone.setPointerCapture(e.pointerId);
    joystickThumb.classList.add('dragging');
    updateJoystickFromPointer(e.clientX);
  });

  joystickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joystickPointerId) return;
    e.preventDefault();
    updateJoystickFromPointer(e.clientX);
  });

  const endJoystick = (e: PointerEvent) => {
    if (e.pointerId !== joystickPointerId) return;
    resetJoystickVisual();
  };
  joystickZone.addEventListener('pointerup', endJoystick);
  joystickZone.addEventListener('pointercancel', endJoystick);
  joystickZone.addEventListener('lostpointercapture', endJoystick);

  // Jump button (touch + mouse)
  let jumpPointerId: number | null = null;
  const resetJumpVisual = () => {
    jumpPointerId = null;
    jumpBtn.classList.remove('pressed');
    input.setJumpButton(false);
  };

  jumpBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    jumpPointerId = e.pointerId;
    jumpBtn.setPointerCapture(e.pointerId);
    jumpBtn.classList.add('pressed');
    input.setJumpButton(true);
  });

  const endJump = (e: PointerEvent) => {
    if (e.pointerId !== jumpPointerId) return;
    resetJumpVisual();
  };
  jumpBtn.addEventListener('pointerup', endJump);
  jumpBtn.addEventListener('pointercancel', endJump);
  jumpBtn.addEventListener('lostpointercapture', endJump);

  // Neutralize visuals & inputs on blur / tab hidden; reset clock baseline on resume
  const handleFocusLoss = () => {
    input.neutralize();
    resetJoystickVisual();
    resetJumpVisual();
  };

  const handleVisibilityChange = () => {
    if (document.hidden) {
      handleFocusLoss();
    }
    resetClockBaseline(clock, null);
    lastRenderTimestampMs = null;
  };

  window.addEventListener('blur', handleFocusLoss);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('resize', updateLayout);
  window.addEventListener('orientationchange', updateLayout);

  // Dev-only debug toggle (F3 or button)
  const toggleDebug = () => {
    if (!import.meta.env.DEV) return;
    debugVisible = !debugVisible;
    devDebugBtn?.classList.toggle('active', debugVisible);
  };

  if (import.meta.env.DEV) {
    devDebugBtn?.addEventListener('click', toggleDebug);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        toggleDebug();
      }
    });
  }

  // Main render + fixed-timestep simulation loop
  const tickFrame = (timestampMs: number) => {
    if (lastRenderTimestampMs !== null) {
      const frameDeltaMs = timestampMs - lastRenderTimestampMs;
      if (frameDeltaMs > 0 && frameDeltaMs < 250) {
        const instantFps = 1000 / frameDeltaMs;
        smoothedFps += (instantFps - smoothedFps) * 0.1;
      }
    }
    lastRenderTimestampMs = timestampMs;

    const steps = stepFixedClock(clock, timestampMs);
    const currentInput = input.readInput();
    for (let i = 0; i < steps; i += 1) {
      stepSimulation(sim, currentInput, DEFAULT_SIM_PARAMS);
    }

    renderer?.render(
      sim,
      DEFAULT_SIM_PARAMS,
      import.meta.env.DEV ? { fps: smoothedFps, visible: debugVisible } : null,
    );

    hudPos.textContent = `${sim.john.x.toFixed(2)} / ${sim.corridor.width.toFixed(1)}`;
    hudTime.textContent = `${sim.time.toFixed(1)}s`;

    rafId = window.requestAnimationFrame(tickFrame);
  };

  startForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (started) return;

    const cleanName = saveNickname(nicknameInput.value);
    hudName.textContent = cleanName || 'John';

    titleScreen.classList.add('hidden');
    playColumn.classList.remove('hidden');
    started = true;

    updateLayout();
    sim = createSimulation(DEFAULT_SEED);
    renderer = await createGameRenderer(viewportFrame);
    updateLayout();

    resetClockBaseline(clock, null);
    rafId = window.requestAnimationFrame(tickFrame);
  });

  // Clean up on Vite HMR
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('blur', handleFocusLoss);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('fullscreenchange', syncFullscreenLabels);
      window.removeEventListener('resize', updateLayout);
      window.removeEventListener('orientationchange', updateLayout);
      input.dispose();
      renderer?.destroy();
    });
  }
}

function mustGet<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return el;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
