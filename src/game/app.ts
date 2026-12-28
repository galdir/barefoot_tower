import {
  DEFAULT_SIM_PARAMS,
  advanceSurvivalTime,
  createFixedClock,
  createSimulation,
  resetClockBaseline,
  startRace,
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
          <span>Desktop: A/D/←→, W/↑ escada, S/↓ agachar/descer, Espaço, J/Enter ou clique para atirar</span>
          ${supportsFullscreen ? '<button type="button" class="icon-btn" id="title-fs-btn">Tela cheia</button>' : ''}
        </div>
      </section>

      <main class="play-column hidden" id="play-column">
        <header class="hud" id="hud">
          <div class="hud-group">
            <span class="hud-name" id="hud-name">John</span>
            <span class="hud-hearts" id="hud-hearts" aria-label="Vida">♥♥♥</span>
            <span class="hud-badge hud-floor" id="hud-floor" aria-label="Andar atual">Andar 1/5</span>
            <span class="hud-badge hud-equip" id="hud-sneakers" aria-label="Durabilidade do tênis">Tênis 0</span>
            <span class="hud-badge hud-equip" id="hud-vest" aria-label="Durabilidade do colete">Colete 0</span>
            <span class="hud-badge hud-card" id="hud-card" aria-label="Cartão de acesso">Sem cartão</span>
            <span class="hud-badge hud-ammo" id="hud-ammo" aria-label="Munição da pistola">Pistola ∞</span>
            <span class="hud-badge hud-clock" id="hud-time">0:00</span>
          </div>
          <div class="hud-actions">
            ${
              import.meta.env.DEV
                ? '<select class="icon-btn" id="dev-floor-select" aria-label="Andar inicial (dev)" title="Escolher andar de nascimento (apenas dev)"><option value="0">A1</option><option value="1">A2</option><option value="2">A3</option><option value="3">A4</option><option value="4">A5</option></select><select class="icon-btn" id="dev-equip-select" aria-label="Equipamento inicial (dev)" title="Escolher equipamento (apenas dev)"><option value="0-0">Descalço</option><option value="3-0">Tênis 3</option><option value="0-3">Colete 3</option><option value="3-3">Tênis+Colete</option></select><button type="button" class="icon-btn" id="dev-time-plus30" title="Avançar 30 s (apenas dev)">+30s</button><button type="button" class="icon-btn" id="dev-time-warn" title="Ir para 3:48 (apenas dev)">3:48</button><button type="button" class="icon-btn" id="dev-race-btn" title="Iniciar corrida final diretamente (apenas dev)">Corrida</button><button type="button" class="icon-btn" id="dev-debug-btn" title="Alternar FPS e colisões (F3)">Debug</button>'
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
          <div class="survival-banner hidden" id="survival-banner" role="status" aria-live="polite"></div>
          <div class="race-progress-wrap hidden" id="race-progress-wrap" aria-label="Progresso na corrida final">
            <div class="race-progress-bar">
              <div class="race-progress-fill" id="race-progress-fill"></div>
            </div>
            <span class="race-progress-label" id="race-progress-label">0%</span>
          </div>
          <div class="elevator-selector hidden" id="elevator-selector" role="dialog" aria-label="Escolher andar do elevador">
            <span class="elevator-selector-title">Andar</span>
            <button type="button" class="elevator-floor-btn elevator-roof-btn hidden" id="elevator-roof-btn">TELHADO</button>
            <button type="button" class="elevator-floor-btn" data-floor="4">5</button>
            <button type="button" class="elevator-floor-btn" data-floor="3">4</button>
            <button type="button" class="elevator-floor-btn" data-floor="2">3</button>
            <button type="button" class="elevator-floor-btn" data-floor="1">2</button>
            <button type="button" class="elevator-floor-btn" data-floor="0">1</button>
            <button type="button" class="elevator-floor-btn elevator-cancel-btn" id="elevator-cancel-btn" aria-label="Cancelar">×</button>
          </div>
          <div class="phase-overlay hidden" id="classification-overlay" role="status" aria-live="assertive">
            <div class="phase-kicker">ELEVADOR PARA O TELHADO</div>
            <div class="elevator-ascent" aria-hidden="true">
              <div class="elevator-ascent-shaft">
                <div class="elevator-ascent-cab" id="elevator-ascent-cab"></div>
              </div>
              <span class="elevator-ascent-label">TELHADO</span>
            </div>
            <div class="phase-title">SALVE OS REFÉNS!</div>
            <div class="phase-countdown" id="classification-countdown">10</div>
            <div class="phase-resources" id="classification-resources"></div>
          </div>
          <div class="phase-overlay hidden" id="eliminated-overlay" role="alertdialog" aria-label="Rodada encerrada">
            <div class="phase-kicker">4:00 — CLASSIFICAÇÃO ENCERRADA</div>
            <div class="phase-title" id="eliminated-title">SEM CARTÃO</div>
            <p class="phase-desc" id="eliminated-desc">Você não possuía um cartão de acesso às 4:00.</p>
            <button type="button" class="play-btn" id="retry-round-btn">Tentar novamente</button>
          </div>
          <div class="phase-overlay hidden" id="race-ready-overlay" role="status" aria-live="polite">
            <div class="phase-kicker" id="race-result-kicker">CORRIDA FINAL</div>
            <div class="phase-title" id="race-result-title">REFÉNS A SALVO!</div>
            <p class="phase-desc" id="race-result-desc">O helicóptero retirou os reféns e o John saltou pela fachada.</p>
            <div class="phase-resources" id="race-ready-resources"></div>
            <button type="button" class="play-btn" id="race-restart-btn">Nova tentativa</button>
          </div>
        </div>

        <footer class="controls-bar" id="controls-bar">
          <div class="joystick-zone" id="joystick-zone" aria-label="Controle direcional esquerdo">
            <div class="joystick-axis"></div>
            <div class="joystick-thumb" id="joystick-thumb"></div>
          </div>
          <div class="right-controls">
            <button type="button" class="action-btn fire-btn" id="fire-btn" aria-label="Atirar">
              ATIRAR
            </button>
            <button type="button" class="action-btn jump-btn" id="jump-btn" aria-label="Pular">
              PULAR
            </button>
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
  const hudSneakers = mustGet<HTMLElement>(root, '#hud-sneakers');
  const hudVest = mustGet<HTMLElement>(root, '#hud-vest');
  const hudCard = mustGet<HTMLElement>(root, '#hud-card');
  const hudAmmo = mustGet<HTMLElement>(root, '#hud-ammo');
  const hudTime = mustGet<HTMLElement>(root, '#hud-time');
  const viewportFrame = mustGet<HTMLElement>(root, '#viewport-frame');
  const survivalBanner = mustGet<HTMLElement>(root, '#survival-banner');
  const raceProgressWrap = mustGet<HTMLElement>(root, '#race-progress-wrap');
  const raceProgressFill = mustGet<HTMLElement>(root, '#race-progress-fill');
  const raceProgressLabel = mustGet<HTMLElement>(root, '#race-progress-label');
  const elevatorSelector = mustGet<HTMLElement>(root, '#elevator-selector');
  const elevatorRoofBtn = mustGet<HTMLButtonElement>(root, '#elevator-roof-btn');
  const elevatorCancelBtn = mustGet<HTMLButtonElement>(root, '#elevator-cancel-btn');
  const elevatorFloorBtns = Array.from(
    root.querySelectorAll<HTMLButtonElement>('.elevator-floor-btn[data-floor]'),
  );
  const classificationOverlay = mustGet<HTMLElement>(root, '#classification-overlay');
  const elevatorAscentCab = mustGet<HTMLElement>(root, '#elevator-ascent-cab');
  const classificationCountdown = mustGet<HTMLElement>(root, '#classification-countdown');
  const classificationResources = mustGet<HTMLElement>(root, '#classification-resources');
  const eliminatedOverlay = mustGet<HTMLElement>(root, '#eliminated-overlay');
  const eliminatedTitle = mustGet<HTMLElement>(root, '#eliminated-title');
  const eliminatedDesc = mustGet<HTMLElement>(root, '#eliminated-desc');
  const retryRoundBtn = mustGet<HTMLButtonElement>(root, '#retry-round-btn');
  const raceReadyOverlay = mustGet<HTMLElement>(root, '#race-ready-overlay');
  const raceResultKicker = mustGet<HTMLElement>(root, '#race-result-kicker');
  const raceResultTitle = mustGet<HTMLElement>(root, '#race-result-title');
  const raceResultDesc = mustGet<HTMLElement>(root, '#race-result-desc');
  const raceReadyResources = mustGet<HTMLElement>(root, '#race-ready-resources');
  const raceRestartBtn = mustGet<HTMLButtonElement>(root, '#race-restart-btn');
  const controlsBar = mustGet<HTMLElement>(root, '#controls-bar');
  const joystickZone = mustGet<HTMLElement>(root, '#joystick-zone');
  const joystickThumb = mustGet<HTMLElement>(root, '#joystick-thumb');
  const fireBtn = mustGet<HTMLButtonElement>(root, '#fire-btn');
  const jumpBtn = mustGet<HTMLButtonElement>(root, '#jump-btn');
  const devDebugBtn = import.meta.env.DEV
    ? root.querySelector<HTMLButtonElement>('#dev-debug-btn')
    : null;
  const devFloorSelect = import.meta.env.DEV
    ? root.querySelector<HTMLSelectElement>('#dev-floor-select')
    : null;
  const devEquipSelect = import.meta.env.DEV
    ? root.querySelector<HTMLSelectElement>('#dev-equip-select')
    : null;
  const devTimePlus30 = import.meta.env.DEV
    ? root.querySelector<HTMLButtonElement>('#dev-time-plus30')
    : null;
  const devTimeWarn = import.meta.env.DEV
    ? root.querySelector<HTMLButtonElement>('#dev-time-warn')
    : null;
  const devRaceBtn = import.meta.env.DEV
    ? root.querySelector<HTMLButtonElement>('#dev-race-btn')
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

  // Fire button (direct horizontal shot on touch + mouse; drag-out cancels charged grenade)
  let firePointerId: number | null = null;
  let fireCancelledByDrag = false;
  const resetFireVisual = () => {
    firePointerId = null;
    fireCancelledByDrag = false;
    fireBtn.classList.remove('pressed');
    input.setFireButton(false);
  };

  fireBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    firePointerId = e.pointerId;
    fireCancelledByDrag = false;
    fireBtn.setPointerCapture(e.pointerId);
    fireBtn.classList.add('pressed');
    input.setFireButton(true);
  });

  fireBtn.addEventListener('pointermove', (e) => {
    if (e.pointerId !== firePointerId || fireCancelledByDrag) return;
    if (sim.john.specialWeapon !== 'grenade' || !sim.john.grenadeCharging) return;
    const rect = fireBtn.getBoundingClientRect();
    const pad = 10;
    const outside =
      e.clientX < rect.left - pad ||
      e.clientX > rect.right + pad ||
      e.clientY < rect.top - pad ||
      e.clientY > rect.bottom + pad;
    if (outside) {
      fireCancelledByDrag = true;
      fireBtn.classList.remove('pressed');
      input.cancelGrenade();
    }
  });

  const endFire = (e: PointerEvent) => {
    if (e.pointerId !== firePointerId) return;
    resetFireVisual();
  };
  fireBtn.addEventListener('pointerup', endFire);
  fireBtn.addEventListener('pointercancel', endFire);
  fireBtn.addEventListener('lostpointercapture', endFire);

  // Optional desktop left-click hold to fire/charge grenade; right-click cancels charged grenade
  viewportFrame.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  viewportFrame.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.button === 0) {
      e.preventDefault();
      input.setMouseFireHeld(true);
    } else if (e.button === 2) {
      e.preventDefault();
      input.cancelGrenade();
    }
  });

  const endMouseFire = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    input.setMouseFireHeld(false);
  };
  window.addEventListener('pointerup', endMouseFire);

  // Neutralize visuals & inputs on blur / tab hidden; reset clock baseline on resume
  const handleFocusLoss = () => {
    input.neutralize();
    sim.john.pistolBufferRemaining = 0;
    sim.john.grenadeCharging = false;
    sim.john.grenadeChargeElapsed = 0;
    sim.john.grenadeChargePower = 0;
    resetJoystickVisual();
    resetFireVisual();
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
    const restartFromDev = () => {
      const selectedFloor = Number.parseInt(devFloorSelect?.value ?? '0', 10);
      const [snk, vst] = (devEquipSelect?.value ?? '0-0').split('-').map((n) => Number.parseInt(n, 10) || 0);
      sim = createSimulation(DEFAULT_SEED, {
        spawnFloor: Number.isFinite(selectedFloor) ? selectedFloor : 0,
        initialSneakers: snk,
        initialVest: vst,
      });
      resetClockBaseline(clock, null);
    };
    devFloorSelect?.addEventListener('change', restartFromDev);
    devEquipSelect?.addEventListener('change', restartFromDev);
    devTimePlus30?.addEventListener('click', () => {
      advanceSurvivalTime(sim, 30, DEFAULT_SIM_PARAMS);
    });
    devTimeWarn?.addEventListener('click', () => {
      const warnTarget = DEFAULT_SIM_PARAMS.survivalCountdownStartSec - 2;
      if (sim.phase === 'survival' && sim.time < warnTarget) {
        advanceSurvivalTime(sim, warnTarget - sim.time, DEFAULT_SIM_PARAMS);
      }
    });
    devRaceBtn?.addEventListener('click', () => {
      const [snk, vst] = (devEquipSelect?.value ?? '0-0').split('-').map((n) => Number.parseInt(n, 10) || 0);
      sim = createSimulation(DEFAULT_SEED, {
        initialSneakers: snk,
        initialVest: vst,
      });
      startRace(
        sim,
        {
          hp: DEFAULT_SIM_PARAMS.johnMaxHp,
          maxHp: DEFAULT_SIM_PARAMS.johnMaxHp,
          specialWeapon: null,
          specialAmmo: 0,
          sneakers: snk,
          vest: vst,
        },
        DEFAULT_SIM_PARAMS,
      );
      input.neutralize();
      resetClockBaseline(clock, null);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        toggleDebug();
      }
    });
  }

  const restartRound = () => {
    sim = createSimulation(DEFAULT_SEED);
    input.neutralize();
    resetClockBaseline(clock, null);
  };
  retryRoundBtn.addEventListener('click', restartRound);
  raceRestartBtn.addEventListener('click', restartRound);

  elevatorRoofBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });
  elevatorRoofBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    input.selectRoofExtraction();
  });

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
    hudSneakers.textContent = `Tênis ${sim.john.sneakers}`;
    hudSneakers.classList.toggle('active-sneakers', sim.john.sneakers > 0);
    hudVest.textContent = `Colete ${sim.john.vest}`;
    hudVest.classList.toggle('active-vest', sim.john.vest > 0);
    hudCard.textContent = sim.john.hasCard ? 'Cartão' : 'Sem cartão';
    hudCard.classList.toggle('active-card', sim.john.hasCard);
    if (sim.john.specialWeapon === 'machine_gun' && sim.john.specialAmmo > 0) {
      hudAmmo.textContent = `Metralhadora ${sim.john.specialAmmo}`;
      hudAmmo.dataset.weapon = 'machine_gun';
    } else if (sim.john.specialWeapon === 'grenade' && sim.john.specialAmmo > 0) {
      hudAmmo.textContent = `Granada ${sim.john.specialAmmo}`;
      hudAmmo.dataset.weapon = 'grenade';
    } else {
      hudAmmo.textContent = 'Pistola ∞';
      hudAmmo.dataset.weapon = 'pistol';
    }

    const inRace = sim.phase === 'race' && sim.race !== null;
    if (inRace && sim.race) {
      const rem = Math.max(0, sim.race.timeLimitSec - sim.race.elapsed);
      hudTime.textContent = `${rem.toFixed(1)}s`;
      hudFloor.textContent = `Setor ${Math.min(3, Math.floor(sim.john.x / sim.race.sectorWidth) + 1)}/3`;
      const pct = Math.round(Math.max(0, Math.min(1, sim.john.x / sim.race.ladderX)) * 100);
      raceProgressWrap.classList.remove('hidden');
      raceProgressFill.style.width = `${pct}%`;
      raceProgressLabel.textContent = `${pct}%`;
    } else {
      raceProgressWrap.classList.add('hidden');
      const totalSec = Math.floor(Math.min(sim.time, DEFAULT_SIM_PARAMS.survivalDurationSec));
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      hudTime.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
    }
    const isWarn60 =
      sim.phase === 'survival' &&
      sim.time >= DEFAULT_SIM_PARAMS.survivalWarn60Sec &&
      sim.time < DEFAULT_SIM_PARAMS.survivalWarn30Sec;
    const isWarn30 =
      sim.phase === 'survival' &&
      sim.time >= DEFAULT_SIM_PARAMS.survivalWarn30Sec &&
      sim.time < DEFAULT_SIM_PARAMS.survivalCountdownStartSec;
    const isCountdown =
      sim.phase === 'survival' && sim.time >= DEFAULT_SIM_PARAMS.survivalCountdownStartSec;
    hudTime.classList.toggle('warn-60', isWarn60);
    hudTime.classList.toggle('warn-30', isWarn30);
    hudTime.classList.toggle('warn-countdown', isCountdown);

    if (isCountdown) {
      const rem = Math.max(0, Math.ceil(DEFAULT_SIM_PARAMS.survivalDurationSec - sim.time));
      survivalBanner.textContent = `CLASSIFICAÇÃO EM ${rem}`;
      survivalBanner.className = 'survival-banner countdown';
    } else if (isWarn30) {
      survivalBanner.textContent = '30 s para a classificação!';
      survivalBanner.className = 'survival-banner warn-30';
    } else if (isWarn60) {
      survivalBanner.textContent = '1 min para a classificação!';
      survivalBanner.className = 'survival-banner warn-60';
    } else {
      survivalBanner.className = 'survival-banner hidden';
    }

    const selectingFloor = sim.phase === 'survival' && sim.john.elevatorTrip?.phase === 'selecting';
    elevatorSelector.classList.toggle('hidden', !selectingFloor);
    if (selectingFloor) {
      elevatorRoofBtn.classList.toggle('hidden', !sim.john.hasCard);
      for (const btn of elevatorFloorBtns) {
        const idx = Number.parseInt(btn.dataset.floor ?? '', 10);
        btn.classList.toggle('current', idx === sim.john.floorIndex);
      }
    }

    const formatResources = (f: NonNullable<SimState['finalistLaunch']>) => {
      const weaponLabel =
        f.specialWeapon === 'machine_gun'
          ? `Metralhadora (${f.specialAmmo})`
          : f.specialWeapon === 'grenade'
            ? `Granada (${f.specialAmmo})`
            : 'Pistola ∞';
      return `Vida ${f.hp}/${f.maxHp} • ${weaponLabel} • Tênis ${f.sneakers} • Colete ${f.vest}`;
    };

    const inClassification = sim.phase === 'classification';
    classificationOverlay.classList.toggle('hidden', !inClassification);
    if (inClassification && sim.finalistLaunch) {
      const progress = Math.max(
        0,
        Math.min(
          1,
          1 - sim.classificationRemaining / DEFAULT_SIM_PARAMS.classificationTransitionSec,
        ),
      );
      elevatorAscentCab.style.bottom = `${Math.round(progress * 74)}%`;
      classificationCountdown.textContent = String(Math.max(0, Math.ceil(sim.classificationRemaining)));
      classificationResources.textContent = formatResources(sim.finalistLaunch);
    }

    const isEliminated = sim.phase === 'eliminated_no_card';
    eliminatedOverlay.classList.toggle('hidden', !isEliminated);
    if (isEliminated) {
      const diedAtCutoff = !sim.john.alive;
      eliminatedTitle.textContent = diedAtCutoff ? 'ELIMINADO ÀS 4:00' : 'SEM CARTÃO';
      eliminatedDesc.textContent = diedAtCutoff
        ? 'O John estava eliminado/em renascimento no corte das 4:00.'
        : 'Você não possuía um cartão de acesso às 4:00.';
    }

    const showRaceOutcome =
      sim.phase === 'victory' ||
      sim.phase === 'defeat' ||
      sim.phase === 'scoreboard' ||
      sim.phase === 'race_ready';
    raceReadyOverlay.classList.toggle('hidden', !showRaceOutcome);
    if (showRaceOutcome) {
      if (sim.phase === 'victory') {
        raceResultKicker.textContent = 'RESGATE NO TELHADO';
        raceResultTitle.textContent = 'REFÉNS A SALVO!';
        raceResultDesc.textContent = 'Helicóptero retirado. John saltou pela fachada e sobreviveu.';
        raceReadyResources.textContent = `Tempo: ${sim.race?.elapsed.toFixed(2) ?? '0.00'}s • Progresso: 100% • Vitórias na sessão: ${sim.stats.sessionWins}`;
      } else if (sim.phase === 'defeat') {
        const timeout = sim.race?.outcome === 'timeout';
        raceResultKicker.textContent = 'TELHADO PERDIDO';
        raceResultTitle.textContent = timeout ? 'TEMPO ESGOTADO' : 'MORTE NA CORRIDA';
        raceResultDesc.textContent = timeout
          ? 'O limite de 50 s expirou antes de tocar a escada.'
          : 'O John foi eliminado no corredor final.';
        raceReadyResources.textContent = `Progresso: ${Math.round((sim.race?.maxProgress ?? 0) * 100)}% • Atiradores abatidos: ${sim.stats.raceShootersEliminated}`;
      } else if (sim.phase === 'scoreboard') {
        raceResultKicker.textContent = 'PLACAR INDIVIDUAL';
        raceResultTitle.textContent = sim.race?.outcome === 'victory' ? 'VITÓRIA' : 'DERROTA';
        raceResultDesc.textContent = `Eliminações: ${sim.stats.terroristsEliminated + sim.stats.raceShootersEliminated} • Mortes: ${sim.stats.deaths} • Maior tempo vivo: ${sim.stats.maxTimeAliveSec.toFixed(1)}s`;
        raceReadyResources.textContent = `Cartões: ${sim.stats.cardsCollected} • Progresso: ${Math.round((sim.race?.maxProgress ?? 0) * 100)}% • Vitórias: ${sim.stats.sessionWins}`;
      } else if (sim.finalistLaunch) {
        raceResultKicker.textContent = 'CORRIDA FINAL';
        raceResultTitle.textContent = 'LARGADA LIBERADA!';
        raceResultDesc.textContent = 'Estado de largada pronto para o corredor final.';
        raceReadyResources.textContent = formatResources(sim.finalistLaunch);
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
      window.removeEventListener('pointerup', endMouseFire);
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
