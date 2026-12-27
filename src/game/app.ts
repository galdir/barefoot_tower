import {
  DEFAULT_SIM_PARAMS,
  createFixedClock,
  createSimulation,
  getMuzzlePosition,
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
          <span>Desktop: A / D, W / S escadas, Espaço, mouse mira/atira (direito cancela)</span>
          ${supportsFullscreen ? '<button type="button" class="icon-btn" id="title-fs-btn">Tela cheia</button>' : ''}
        </div>
      </section>

      <main class="play-column hidden" id="play-column">
        <header class="hud" id="hud">
          <div class="hud-group">
            <span class="hud-name" id="hud-name">John</span>
            <span class="hud-hearts" id="hud-hearts" aria-label="Vida">♥♥♥</span>
            <span class="hud-badge hud-floor" id="hud-floor" aria-label="Andar atual">Andar 1/5</span>
            <span class="hud-badge hud-ammo" id="hud-ammo" aria-label="Munição da pistola">Pistola ∞</span>
            <span class="hud-badge" id="hud-time">0.0s</span>
          </div>
          <div class="hud-actions">
            ${
              import.meta.env.DEV
                ? '<select class="icon-btn" id="dev-floor-select" aria-label="Andar inicial (dev)" title="Escolher andar de nascimento (apenas dev)"><option value="0">A1</option><option value="1">A2</option><option value="2">A3</option><option value="3">A4</option><option value="4">A5</option></select><button type="button" class="icon-btn" id="dev-debug-btn" title="Alternar FPS e colisões (F3)">Debug</button>'
                : ''
            }
            ${
              supportsFullscreen
                ? '<button type="button" class="icon-btn" id="hud-fs-btn">Tela cheia</button>'
                : ''
            }
          </div>
        </header>

        <div class="viewport-frame" id="viewport-frame">
          <div class="elevator-selector hidden" id="elevator-selector" role="dialog" aria-label="Escolher andar do elevador">
            <span class="elevator-selector-title">Andar</span>
            <button type="button" class="elevator-floor-btn" data-floor="4">5</button>
            <button type="button" class="elevator-floor-btn" data-floor="3">4</button>
            <button type="button" class="elevator-floor-btn" data-floor="2">3</button>
            <button type="button" class="elevator-floor-btn" data-floor="1">2</button>
            <button type="button" class="elevator-floor-btn" data-floor="0">1</button>
            <button type="button" class="elevator-floor-btn elevator-cancel-btn" id="elevator-cancel-btn" aria-label="Cancelar">×</button>
          </div>
        </div>

        <footer class="controls-bar" id="controls-bar">
          <div class="joystick-zone" id="joystick-zone" aria-label="Controle direcional esquerdo">
            <div class="joystick-axis"></div>
            <div class="joystick-thumb" id="joystick-thumb"></div>
          </div>
          <div class="right-controls">
            <button type="button" class="jump-btn" id="jump-btn" aria-label="Saltar">
              SALTAR
            </button>
            <div class="aim-joystick-zone" id="aim-joystick-zone" aria-label="Mira 360 graus">
              <div class="aim-center-dot"></div>
              <div class="joystick-thumb aim-thumb" id="aim-joystick-thumb"></div>
            </div>
          </div>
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
  const hudHearts = mustGet<HTMLElement>(root, '#hud-hearts');
  const hudFloor = mustGet<HTMLElement>(root, '#hud-floor');
  const hudAmmo = mustGet<HTMLElement>(root, '#hud-ammo');
  const hudTime = mustGet<HTMLElement>(root, '#hud-time');
  const viewportFrame = mustGet<HTMLElement>(root, '#viewport-frame');
  const elevatorSelector = mustGet<HTMLElement>(root, '#elevator-selector');
  const elevatorCancelBtn = mustGet<HTMLButtonElement>(root, '#elevator-cancel-btn');
  const elevatorFloorBtns = Array.from(
    root.querySelectorAll<HTMLButtonElement>('.elevator-floor-btn[data-floor]'),
  );
  const controlsBar = mustGet<HTMLElement>(root, '#controls-bar');
  const joystickZone = mustGet<HTMLElement>(root, '#joystick-zone');
  const joystickThumb = mustGet<HTMLElement>(root, '#joystick-thumb');
  const aimJoystickZone = mustGet<HTMLElement>(root, '#aim-joystick-zone');
  const aimJoystickThumb = mustGet<HTMLElement>(root, '#aim-joystick-thumb');
  const jumpBtn = mustGet<HTMLButtonElement>(root, '#jump-btn');
  const devDebugBtn = import.meta.env.DEV
    ? root.querySelector<HTMLButtonElement>('#dev-debug-btn')
    : null;
  const devFloorSelect = import.meta.env.DEV
    ? root.querySelector<HTMLSelectElement>('#dev-floor-select')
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

  // Virtual left analog joystick (2D: horizontal walk + vertical stair climb)
  let joystickPointerId: number | null = null;
  const maxStickOffsetPx = 28;

  const resetJoystickVisual = () => {
    joystickPointerId = null;
    joystickThumb.classList.remove('dragging');
    joystickThumb.style.transform = 'translate3d(0, 0, 0)';
    input.setJoystickVector(0, 0);
  };

  const updateJoystickFromPointer = (clientX: number, clientY: number) => {
    const rect = joystickZone.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const dx = clientX - centerX;
    const dy = clientY - centerY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxStickOffsetPx, dist);
    const ux = dist > 0.001 ? dx / dist : 0;
    const uy = dist > 0.001 ? dy / dist : 0;
    const visualX = ux * clampedDist;
    const visualY = uy * clampedDist;

    const normX = visualX / maxStickOffsetPx;
    const normY = -visualY / maxStickOffsetPx; // screen Y down -> world Y up
    const valueX = Math.abs(normX) < 0.08 ? 0 : normX;
    const valueY = Math.abs(normY) < 0.12 ? 0 : normY;
    joystickThumb.style.transform = `translate3d(${visualX}px, ${visualY}px, 0)`;
    input.setJoystickVector(valueX, valueY);
  };

  joystickZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (joystickPointerId !== null) return;
    joystickPointerId = e.pointerId;
    joystickZone.setPointerCapture(e.pointerId);
    joystickThumb.classList.add('dragging');
    updateJoystickFromPointer(e.clientX, e.clientY);
  });

  joystickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joystickPointerId) return;
    e.preventDefault();
    updateJoystickFromPointer(e.clientX, e.clientY);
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

  // Virtual right 360° aim joystick (drag to aim, release to fire, center to cancel)
  let aimPointerId: number | null = null;
  let aimCancelledByCenter = false;
  let lastAimAngle = 0;
  const maxAimOffsetPx = 30;
  const aimDeadzonePx = 10;

  const resetAimVisual = (shouldCancel = false) => {
    aimPointerId = null;
    aimCancelledByCenter = false;
    aimJoystickThumb.classList.remove('dragging');
    aimJoystickThumb.classList.remove('cancelling');
    aimJoystickThumb.style.transform = 'translate3d(0, 0, 0)';
    if (shouldCancel) {
      input.cancelAim();
    }
  };

  const updateAimStickFromPointer = (clientX: number, clientY: number) => {
    const rect = aimJoystickZone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxAimOffsetPx, dist);
    const ux = dist > 0.001 ? dx / dist : 1;
    const uy = dist > 0.001 ? dy / dist : 0;

    aimJoystickThumb.style.transform = `translate3d(${ux * clampedDist}px, ${uy * clampedDist}px, 0)`;

    if (dist < aimDeadzonePx) {
      aimCancelledByCenter = true;
      aimJoystickThumb.classList.add('cancelling');
      input.cancelAim();
      return;
    }

    aimCancelledByCenter = false;
    aimJoystickThumb.classList.remove('cancelling');
    // Convert screen Y-down to world Y-up angle
    lastAimAngle = Math.atan2(-dy, dx);
    input.setAim(true, lastAimAngle);
  };

  aimJoystickZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (aimPointerId !== null) return;
    aimPointerId = e.pointerId;
    aimJoystickZone.setPointerCapture(e.pointerId);
    aimJoystickThumb.classList.add('dragging');
    updateAimStickFromPointer(e.clientX, e.clientY);
  });

  aimJoystickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== aimPointerId) return;
    e.preventDefault();
    updateAimStickFromPointer(e.clientX, e.clientY);
  });

  const endAimStick = (e: PointerEvent, cancel: boolean) => {
    if (e.pointerId !== aimPointerId) return;
    const shouldCancel = cancel || aimCancelledByCenter;
    const angle = lastAimAngle;
    resetAimVisual(false);
    if (shouldCancel) {
      input.cancelAim();
    } else {
      input.requestFire(angle);
    }
  };
  aimJoystickZone.addEventListener('pointerup', (e) => endAimStick(e, false));
  aimJoystickZone.addEventListener('pointercancel', (e) => endAimStick(e, true));
  aimJoystickZone.addEventListener('lostpointercapture', (e) => endAimStick(e, true));

  // Desktop mouse aim on viewport (hold LMB to aim, release to fire, RMB to cancel)
  let mouseAiming = false;
  let lastMouseAngle = 0;

  const computeMouseAimAngle = (clientX: number, clientY: number): number => {
    const rect = viewportFrame.getBoundingClientRect();
    const ppu = rect.width / DEFAULT_SIM_PARAMS.screenWidth;
    const camLeft = sim.camera.x - DEFAULT_SIM_PARAMS.screenWidth / 2;
    const viewWorldH = DEFAULT_SIM_PARAMS.visibleFloors * DEFAULT_SIM_PARAMS.floorHeight;
    const camTop = sim.camera.y + viewWorldH / 2;
    const muzzle = getMuzzlePosition(sim.john, DEFAULT_SIM_PARAMS);
    const muzzleScreenX = rect.left + (muzzle.x - camLeft) * ppu;
    const muzzleScreenY = rect.top + (camTop - muzzle.y) * ppu;
    return Math.atan2(-(clientY - muzzleScreenY), clientX - muzzleScreenX);
  };

  viewportFrame.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  viewportFrame.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.button === 2) {
      e.preventDefault();
      if (mouseAiming) {
        mouseAiming = false;
        input.cancelAim();
      }
      return;
    }
    if (e.button === 0) {
      e.preventDefault();
      mouseAiming = true;
      lastMouseAngle = computeMouseAimAngle(e.clientX, e.clientY);
      input.setAim(true, lastMouseAngle);
    }
  });

  const onMouseMove = (e: PointerEvent) => {
    if (!mouseAiming || e.pointerType !== 'mouse') return;
    lastMouseAngle = computeMouseAimAngle(e.clientX, e.clientY);
    input.setAim(true, lastMouseAngle);
  };

  const onMouseUp = (e: PointerEvent) => {
    if (!mouseAiming || e.pointerType !== 'mouse') return;
    if (e.button === 0) {
      mouseAiming = false;
      lastMouseAngle = computeMouseAimAngle(e.clientX, e.clientY);
      input.requestFire(lastMouseAngle);
    }
  };

  window.addEventListener('pointermove', onMouseMove);
  window.addEventListener('pointerup', onMouseUp);

  // Neutralize visuals & inputs on blur / tab hidden; reset clock baseline on resume
  const handleFocusLoss = () => {
    mouseAiming = false;
    input.neutralize();
    resetJoystickVisual();
    resetAimVisual(false);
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
    devFloorSelect?.addEventListener('change', () => {
      const selectedFloor = Number.parseInt(devFloorSelect.value, 10);
      if (Number.isFinite(selectedFloor)) {
        sim = createSimulation(DEFAULT_SEED, { spawnFloor: selectedFloor });
        resetClockBaseline(clock, null);
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        toggleDebug();
      }
    });
  }

  for (const btn of elevatorFloorBtns) {
    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number.parseInt(btn.dataset.floor ?? '', 10);
      if (Number.isInteger(idx)) {
        input.selectElevatorFloor(idx);
      }
    });
  }
  elevatorCancelBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });
  elevatorCancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    input.cancelTransport();
  });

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
    for (let i = 0; i < steps; i += 1) {
      const currentInput = input.readInput();
      stepSimulation(sim, currentInput, DEFAULT_SIM_PARAMS);
      if (sim.events.length > 0) {
        renderer?.recordEvents(sim.events, sim.time);
      }
    }

    renderer?.render(
      sim,
      DEFAULT_SIM_PARAMS,
      import.meta.env.DEV ? { fps: smoothedFps, visible: debugVisible } : null,
    );

    const fullHearts = '♥'.repeat(sim.john.hp);
    const emptyHearts = '♡'.repeat(Math.max(0, sim.john.maxHp - sim.john.hp));
    hudHearts.textContent = fullHearts + emptyHearts;
    hudHearts.dataset.hp = String(sim.john.hp);
    hudFloor.textContent = `Andar ${sim.john.floorIndex + 1}/${sim.building.floorCount}`;
    hudFloor.dataset.floor = String(sim.john.floorIndex + 1);
    hudAmmo.textContent = 'Pistola ∞';
    hudTime.textContent = `${sim.time.toFixed(1)}s`;

    const selectingFloor = sim.john.elevatorTrip?.phase === 'selecting';
    elevatorSelector.classList.toggle('hidden', !selectingFloor);
    if (selectingFloor) {
      for (const btn of elevatorFloorBtns) {
        const idx = Number.parseInt(btn.dataset.floor ?? '', 10);
        btn.classList.toggle('current', idx === sim.john.floorIndex);
      }
    }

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
      window.removeEventListener('pointermove', onMouseMove);
      window.removeEventListener('pointerup', onMouseUp);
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
