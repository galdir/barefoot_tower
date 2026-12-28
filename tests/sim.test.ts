import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  NEUTRAL_INPUT,
  createFixedClock,
  createSimulation,
  replaySimulation,
  stepFixedClock,
  stepSimulation,
  resetClockBaseline,
  type PlayerInput,
} from '../src/sim/index.js';

describe('Primeiro corredor jogável — simulação', () => {
  it('percorre uma largura de tela em 2 s na velocidade máxima', () => {
    const state = createSimulation(42, {
      ...DEFAULT_SIM_PARAMS,
      corridorWidth: 6,
      obstacles: [],
    });
    state.building.floors[0].glassPatches = [];
    const startX = state.john.x;
    const ticksForTwoSeconds = Math.round(DEFAULT_SIM_PARAMS.fixedHz * 2);

    for (let i = 0; i < ticksForTwoSeconds; i += 1) {
      stepSimulation(state, { moveX: 1, jump: false }, DEFAULT_SIM_PARAMS);
    }

    expect(state.time).toBeCloseTo(2, 6);
    expect(state.john.x - startX).toBeCloseTo(DEFAULT_SIM_PARAMS.screenWidth, 4);
  });

  it('respeita movimento analógico proporcional e limites do corredor', () => {
    const state = createSimulation(7);
    const startX = state.john.x;
    const ticks = 60; // 1 s

    for (let i = 0; i < ticks; i += 1) {
      stepSimulation(state, { moveX: 0.5, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.x - startX).toBeCloseTo(DEFAULT_SIM_PARAMS.screenWidth * 0.25, 4);

    // Push past left wall
    for (let i = 0; i < 240; i += 1) {
      stepSimulation(state, { moveX: -1, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.x).toBeGreaterThanOrEqual(DEFAULT_SIM_PARAMS.johnWidth / 2 - 1e-6);

    // Push past right wall
    for (let i = 0; i < 800; i += 1) {
      stepSimulation(state, { moveX: 1, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.x).toBeLessThanOrEqual(
      DEFAULT_SIM_PARAMS.corridorWidth - DEFAULT_SIM_PARAMS.johnWidth / 2 + 1e-6,
    );
  });

  it('salta parado em 0,6 s com altura dos pés de 1,2 altura do John e sem salto duplo', () => {
    const state = createSimulation(1, { ...DEFAULT_SIM_PARAMS, obstacles: [] });
    const startX = state.john.x;
    let maxHeight = 0;
    let landedTick: number | null = null;

    // Trigger jump on tick 1
    stepSimulation(state, { moveX: 0, jump: true }, DEFAULT_SIM_PARAMS);
    maxHeight = Math.max(maxHeight, state.john.y);

    // Release and press jump again mid-air to verify no double jump
    for (let tick = 2; tick <= 50; tick += 1) {
      const tryDoubleJump = tick === 15;
      stepSimulation(state, { moveX: 0, jump: tryDoubleJump }, DEFAULT_SIM_PARAMS);
      maxHeight = Math.max(maxHeight, state.john.y);
      if (state.john.grounded && landedTick === null) {
        landedTick = tick;
      }
    }

    const expectedApex = DEFAULT_SIM_PARAMS.jumpHeightInJohnHeights * DEFAULT_SIM_PARAMS.johnHeight;
    expect(maxHeight).toBeCloseTo(expectedApex, 3);
    expect(landedTick).toBe(Math.round(DEFAULT_SIM_PARAMS.jumpDurationSec * DEFAULT_SIM_PARAMS.fixedHz));
    expect(state.john.x).toBeCloseTo(startX, 6);
    expect(state.john.y).toBe(0);
  });

  it('alcança 30% da tela no salto em velocidade máxima e permite ajuste no ar', () => {
    const moving = createSimulation(1, { ...DEFAULT_SIM_PARAMS, obstacles: [] });
    const startX = moving.john.x;
    let landedTick: number | null = null;

    for (let tick = 1; tick <= 40; tick += 1) {
      stepSimulation(moving, { moveX: 1, jump: tick === 1 }, DEFAULT_SIM_PARAMS);
      if (moving.john.grounded && landedTick === null) {
        landedTick = tick;
        break;
      }
    }

    expect(landedTick).toBe(36);
    expect(moving.john.x - startX).toBeCloseTo(DEFAULT_SIM_PARAMS.screenWidth * 0.3, 4);

    // Standing jump then steering left in mid-air
    const airControl = createSimulation(1, { ...DEFAULT_SIM_PARAMS, spawnX: 1, obstacles: [] });
    stepSimulation(airControl, { moveX: 0, jump: true }, DEFAULT_SIM_PARAMS);
    for (let i = 0; i < 18; i += 1) {
      stepSimulation(airControl, { moveX: -1, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(airControl.john.grounded).toBe(false);
    expect(airControl.john.x).toBeLessThan(1);
    expect(airControl.john.facing).toBe(-1);
  });

  it('bloqueia caminhada lateral em mesa e caixa, mas permite saltar em cima e atravessar', () => {
    const state = createSimulation(123);
    const firstObstacle = state.corridor.obstacles[0];
    expect(firstObstacle).toBeDefined();

    // Walk toward the first obstacle without jumping — John should stop at its left edge
    for (let i = 0; i < 240; i += 1) {
      stepSimulation(state, { moveX: 1, jump: false }, DEFAULT_SIM_PARAMS);
    }
    const maxAllowedX = firstObstacle.x - DEFAULT_SIM_PARAMS.johnWidth / 2;
    expect(state.john.x).toBeCloseTo(maxAllowedX, 4);
    expect(state.john.grounded).toBe(true);

    // Jump forward onto the obstacle
    for (let i = 0; i < 36; i += 1) {
      stepSimulation(state, { moveX: 1, jump: i === 0 }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.x).toBeGreaterThan(firstObstacle.x);
    expect(state.john.y).toBeCloseTo(firstObstacle.height, 3);
    expect(state.john.grounded).toBe(true);
    expect(state.john.standingOnId).toBe(firstObstacle.id);

    // Walk off the obstacle and land back on the floor
    for (let i = 0; i < 90; i += 1) {
      stepSimulation(state, { moveX: 1, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.y).toBe(0);
    expect(state.john.standingOnId).toBe('floor');
  });

  it('antecipa o deslocamento na câmera com suavidade', () => {
    const state = createSimulation(5, { ...DEFAULT_SIM_PARAMS, spawnX: 1.5, obstacles: [] });
    const initialCamX = state.camera.x;
    expect(initialCamX).toBeCloseTo(1.5, 4);

    for (let i = 0; i < 60; i += 1) {
      stepSimulation(state, { moveX: 1, jump: false }, DEFAULT_SIM_PARAMS);
    }

    expect(state.camera.x).toBeGreaterThan(state.john.x);
    expect(state.camera.lookAhead).toBeGreaterThan(0);
  });

  it('produz o mesmo resultado sob diferentes frequências de desenho (30 Hz, 60 Hz, 120 Hz)', () => {
    const runAtDisplayHz = (displayHz: number) => {
      const sim = createSimulation(99);
      const clock = createFixedClock(DEFAULT_SIM_PARAMS);
      const frameMs = 1000 / displayHz;
      let nowMs = 0;
      stepFixedClock(clock, nowMs); // initialize baseline at t = 0

      // Run 2.5 seconds of display frames with a deterministic move+jump schedule
      const totalFrames = Math.round(displayHz * 2.5);
      for (let f = 0; f < totalFrames; f += 1) {
        nowMs += frameMs;
        const steps = stepFixedClock(clock, nowMs);
        for (let s = 0; s < steps; s += 1) {
          const t = sim.tick / DEFAULT_SIM_PARAMS.fixedHz;
          const input: PlayerInput = {
            moveX: t < 1.8 ? 1 : -0.5,
            jump: sim.tick === 35 || sim.tick === 95,
          };
          stepSimulation(sim, input, DEFAULT_SIM_PARAMS);
        }
      }
      return sim;
    };

    const at30 = runAtDisplayHz(30);
    const at60 = runAtDisplayHz(60);
    const at120 = runAtDisplayHz(120);

    expect(at30.tick).toBe(at60.tick);
    expect(at120.tick).toBe(at60.tick);
    expect(at30.john.x).toBeCloseTo(at60.john.x, 8);
    expect(at120.john.x).toBeCloseTo(at60.john.x, 8);
    expect(at30.john.y).toBeCloseTo(at60.john.y, 8);
    expect(at120.john.y).toBeCloseTo(at60.john.y, 8);
  });

  it('não avança artificialmente após suspensão do navegador', () => {
    const clock = createFixedClock(DEFAULT_SIM_PARAMS);
    expect(stepFixedClock(clock, 1000)).toBe(0); // initializes baseline
    expect(stepFixedClock(clock, 1000 + 1000 / 60)).toBe(1);

    // Simulate 15 seconds of tab suspension
    const stepsAfterResume = stepFixedClock(clock, 16000);
    expect(stepsAfterResume).toBe(0);

    // Next normal frame advances only 1 tick
    expect(stepFixedClock(clock, 16000 + 1000 / 60)).toBe(1);

    // Explicit reset on visibilitychange also clears accumulator
    resetClockBaseline(clock, 20000);
    expect(stepFixedClock(clock, 20000 + 1000 / 60)).toBe(1);
  });

  it('reproduz exatamente os mesmos estados a partir da mesma semente e comandos', () => {
    const inputs: PlayerInput[] = [];
    for (let i = 0; i < 180; i += 1) {
      inputs.push({
        moveX: i < 90 ? 1 : i < 130 ? -0.4 : 0.8,
        jump: i === 20 || i === 70 || i === 140,
      });
    }

    const first = replaySimulation(2026, inputs, DEFAULT_SIM_PARAMS);
    const second = replaySimulation(2026, inputs, DEFAULT_SIM_PARAMS);

    expect(second.tick).toBe(first.tick);
    expect(second.john).toEqual(first.john);
    expect(second.camera).toEqual(first.camera);
    expect(second.rngState).toBe(first.rngState);

    // Neutral input keeps John standing idle
    const idle = createSimulation(2026);
    stepSimulation(idle, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(idle.john.vx).toBe(0);
    expect(idle.john.grounded).toBe(true);
  });

  it('aplica Jump Buffer (~100 ms) antes de tocar o chão preservando altura e duração do salto', () => {
    const state = createSimulation(55, { ...DEFAULT_SIM_PARAMS, obstacles: [], terroristCount: 0 });
    stepSimulation(state, { moveX: 0, jump: true }, DEFAULT_SIM_PARAMS);
    // Walk until 4 ticks (~66 ms < 100 ms) before landing
    for (let i = 0; i < 31; i += 1) {
      stepSimulation(state, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.grounded).toBe(false);
    // Press jump slightly early (within 100 ms buffer)
    stepSimulation(state, { moveX: 0, jump: true }, DEFAULT_SIM_PARAMS);
    // Release and step 6 ticks: John lands and immediately jumps again!
    for (let i = 0; i < 6; i += 1) {
      stepSimulation(state, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.grounded).toBe(false);
    expect(state.john.y).toBeGreaterThan(0);
    expect(state.john.vy).toBeGreaterThan(0);
  });

  it('permite parar na escada fora de patamar por até 2,0 s e depois desliza até o patamar inferior', () => {
    const state = createSimulation(77, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.44,
      spawnFloor: 0,
      terroristCount: 0,
    });
    // Climb for 45 ticks (0.75 s) to reach mid-flight between floor 0 and floor 1
    for (let i = 0; i < 45; i += 1) {
      stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.onStairId).toBe('stair-left');
    const midY = state.john.y;
    expect(midY).toBeCloseTo(DEFAULT_SIM_PARAMS.floorHeight * 0.5, 2);

    // Stay idle for 1.8 s (108 ticks), turning and firing once: must remain at midY
    for (let i = 0; i < 108; i += 1) {
      stepSimulation(state, { moveX: i === 20 ? 1 : 0, moveY: 0, jump: false, fire: i === 20 }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.y).toBeCloseTo(midY, 4);
    expect(state.john.onStairId).toBe('stair-left');
    expect(state.john.facing).toBe(1);

    // Pass 2.0 s total idle (15 more ticks): auto-slide starts downward
    for (let i = 0; i < 15; i += 1) {
      stepSimulation(state, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.y).toBeLessThan(midY);
    expect(state.john.vy).toBeLessThan(0);

    // Active vertical input resets timer and climbs again
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.stairIdleTimer).toBe(0);

    // Release again for 2.5 s + slide time: slides all the way down to floor 0 and detaches
    for (let i = 0; i < 240; i += 1) {
      stepSimulation(state, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.onStairId).toBeNull();
    expect(state.john.y).toBeCloseTo(0, 5);
    expect(state.john.floorIndex).toBe(0);
    expect(state.john.grounded).toBe(true);
  });

  it('aplica Coyote Time (~80 ms) ao sair da borda de uma mesa/caixa preservando altura do salto', () => {
    const state = createSimulation(56, {
      ...DEFAULT_SIM_PARAMS,
      obstacles: [{ id: 'd1', kind: 'desk', material: 'wood', x: 0.5, y: 0, width: 0.22, height: 0.095 }],
      terroristCount: 0,
    });
    // Place John on top right edge of the desk
    state.john.x = 0.72 + DEFAULT_SIM_PARAMS.johnWidth / 2 - 0.005;
    state.john.y = 0.095;
    state.john.grounded = true;
    state.john.standingOnId = 'd1';

    // Walk right off the ledge (tick 1 leaves edge, ticks 2..3 are ~33 ms < 80 ms coyote time)
    stepSimulation(state, { moveX: 1, jump: false }, DEFAULT_SIM_PARAMS);
    stepSimulation(state, { moveX: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.grounded).toBe(false);
    expect(state.john.coyoteTimeRemaining).toBeGreaterThan(0);

    // Jump during coyote window succeeds!
    stepSimulation(state, { moveX: 0, jump: true }, DEFAULT_SIM_PARAMS);
    expect(state.john.vy).toBeGreaterThan(0);
    let maxY = state.john.y;
    for (let i = 0; i < 20; i += 1) {
      stepSimulation(state, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      maxY = Math.max(maxY, state.john.y);
    }
    const rawApex = 0.095 + DEFAULT_SIM_PARAMS.jumpHeightInJohnHeights * DEFAULT_SIM_PARAMS.johnHeight;
    const expectedApex = Math.min(rawApex, DEFAULT_SIM_PARAMS.floorHeight - DEFAULT_SIM_PARAMS.johnHeight);
    expect(maxY).toBeGreaterThan(expectedApex - 0.02);
    expect(state.john.floorIndex).toBe(0);
  });

  it('restaura todas as caixas de madeira intactas ao reiniciar a rodada', () => {
    const first = createSimulation(777, { spawnFloor: 0, spawnX: 2.75, terroristCount: 0 });
    const floor0 = first.building.floors[0];
    const wood = floor0.obstacles.find((o) => o.kind === 'crate');
    expect(wood).toBeDefined();
    for (let s = 0; s < 3; s += 1) {
      first.john.pistolCooldown = 0;
      stepSimulation(first, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
      for (let i = 0; i < 30; i += 1) {
        stepSimulation(first, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      }
    }
    expect(floor0.obstacles.find((o) => o.id === wood!.id)).toBeUndefined();

    const restarted = createSimulation(777, { spawnFloor: 0, spawnX: 2.75, terroristCount: 0 });
    const restoredWood = restarted.building.floors[0].obstacles.find((o) => o.id === wood!.id);
    expect(restoredWood).toBeDefined();
    expect(restoredWood?.hp).toBe(DEFAULT_SIM_PARAMS.crateMaxHp);
  });

  it('abate furtivo não consome metralhadora nem granada, aplica cooldown de 0,25 s e cancela proteção ao nascer', () => {
    const setupBackTakedownSim = (seed: number) => {
      const sim = createSimulation(seed, {
        spawnFloor: 0,
        spawnX: 1.0,
        terroristCount: 1,
        obstacles: [],
      });
      sim.building.floors[0].glassPatches = [];
      const target = sim.terrorists[0];
      (target as { floorIndex: number }).floorIndex = 0;
      target.x = 1.06;
      target.y = 0;
      target.facing = 1;
      target.mode = 'patrol';
      target.pauseRemaining = 10;
      target.alertRemaining = 0;
      target.specialWeapon = null;
      target.specialAmmo = 0;
      sim.john.x = 1.0;
      sim.john.facing = 1;
      sim.john.spawnProtectionRemaining = 1.5;
      return { sim, target };
    };

    // Metralhadora preservada e bloqueio durante o cooldown de 0,25 s
    const { sim: simMg, target: targetMg } = setupBackTakedownSim(303);
    simMg.john.specialWeapon = 'machine_gun';
    simMg.john.specialAmmo = 30;

    stepSimulation(simMg, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(targetMg.alive).toBe(false);
    expect(simMg.john.specialWeapon).toBe('machine_gun');
    expect(simMg.john.specialAmmo).toBe(30);
    expect(simMg.john.burstRemaining).toBe(0);
    expect(simMg.john.spawnProtectionRemaining).toBe(0);
    expect(simMg.john.pistolCooldown).toBeCloseTo(DEFAULT_SIM_PARAMS.stealthTakedownCooldownSec, 5);
    expect(simMg.bullets).toHaveLength(0);

    // Tentativa de disparo durante o cooldown (0,1 s) não consome munição nem dispara
    for (let i = 0; i < 6; i += 1) {
      stepSimulation(simMg, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    }
    stepSimulation(simMg, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(simMg.john.specialAmmo).toBe(30);
    expect(simMg.bullets).toHaveLength(0);

    // Granada preservada e sem iniciar carga
    const { sim: simGren, target: targetGren } = setupBackTakedownSim(304);
    simGren.john.specialWeapon = 'grenade';
    simGren.john.specialAmmo = 1;

    stepSimulation(simGren, { moveX: 0, jump: false, fire: true, fireHeld: true }, DEFAULT_SIM_PARAMS);
    expect(targetGren.alive).toBe(false);
    expect(simGren.john.specialWeapon).toBe('grenade');
    expect(simGren.john.specialAmmo).toBe(1);
    expect(simGren.john.grenadeCharging).toBe(false);
    expect(simGren.john.spawnProtectionRemaining).toBe(0);
    expect(simGren.john.pistolCooldown).toBeCloseTo(DEFAULT_SIM_PARAMS.stealthTakedownCooldownSec, 5);
    expect(simGren.grenades).toHaveLength(0);

    // Soltar o botão no tick seguinte não arremessa a granada
    stepSimulation(simGren, { moveX: 0, jump: false, fire: false, fireHeld: false }, DEFAULT_SIM_PARAMS);
    expect(simGren.john.specialWeapon).toBe('grenade');
    expect(simGren.john.specialAmmo).toBe(1);
    expect(simGren.grenades).toHaveLength(0);
  });
});

describe('Andar agachado lento (ticket 23 — revisão ADR 0003)', () => {
  it('move a 40% da velocidade máxima com moveY <= -0,55, ignora leve diagonal, não anula vidro e mantém prioridade da escada', () => {
    const state = createSimulation(501, {
      spawnFloor: 0,
      spawnX: 0.8,
      obstacles: [],
      terroristCount: 0,
    });
    state.building.floors[0].glassPatches = [];
    state.john.spawnProtectionRemaining = 0;

    // Slight downward tilt (above -0.55 threshold) must NOT trigger crouch
    stepSimulation(state, { moveX: 0.9, moveY: -0.45, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(false);
    expect(state.john.vx).toBeCloseTo(0.9 * DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);

    // Deliberate downward input (S+D => moveX=1, moveY=-1) crouch-walks at 40% of maxWalkSpeed (0.20)
    const startX = state.john.x;
    const expectedCrouchSpeed =
      DEFAULT_SIM_PARAMS.maxWalkSpeed * DEFAULT_SIM_PARAMS.crouchWalkSpeedFactor;
    expect(expectedCrouchSpeed).toBeCloseTo(0.2, 6);
    stepSimulation(state, { moveX: 1, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(true);
    expect(state.john.vx).toBeCloseTo(expectedCrouchSpeed, 5);
    expect(state.john.x - startX).toBeCloseTo(expectedCrouchSpeed * DEFAULT_SIM_PARAMS.fixedDt, 5);
    expect(state.john.facing).toBe(1);

    // Touch diagonal with moveY = -0.55 also triggers crouch-walk
    stepSimulation(state, { moveX: -1, moveY: -0.55, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(true);
    expect(state.john.vx).toBeCloseTo(-expectedCrouchSpeed, 5);
    expect(state.john.facing).toBe(-1);

    // Walking barefoot on glass while crouched stacks glassBarefootSpeedFactor AND still damages & emits noise
    state.building.floors[0].glassPatches = [
      { id: 'crouch-glass', floorIndex: 0, x: 1.0, width: 0.2 },
    ];
    state.john.x = 0.96;
    state.john.hp = 3;
    state.john.sneakers = 0;
    const glassNoises: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { moveX: 1, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of state.events) {
        if (ev.type === 'noise') glassNoises.push(ev.source);
      }
      if (state.john.activeGlassId === 'crouch-glass') break;
    }
    expect(state.john.crouching).toBe(true);
    expect(state.john.hp).toBe(2);
    expect(glassNoises).toEqual(['glass_barefoot']);
    expect(state.john.vx).toBeCloseTo(
      expectedCrouchSpeed * DEFAULT_SIM_PARAMS.glassBarefootSpeedFactor,
      5,
    );

    // Walking crouched off the edge of a crate preserves coyoteTime
    const crateSim = createSimulation(502, {
      spawnFloor: 0,
      spawnX: 1.0,
      obstacles: [
        { id: 'c1', kind: 'crate', material: 'wood', x: 1.0, y: 0, width: 0.11, height: DEFAULT_SIM_PARAMS.crateHeight },
      ],
      terroristCount: 0,
    });
    crateSim.building.floors[0].glassPatches = [];
    crateSim.john.x = 1.0 + 0.11;
    crateSim.john.y = DEFAULT_SIM_PARAMS.crateHeight;
    crateSim.john.grounded = true;
    crateSim.john.standingOnId = 'c1';
    let coyoteSeen = false;
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(crateSim, { moveX: 1, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
      if (crateSim.john.coyoteTimeRemaining > 0) {
        coyoteSeen = true;
        break;
      }
    }
    expect(coyoteSeen).toBe(true);
    expect(crateSim.john.crouching).toBe(false);

    // Priority of descending stair at upper entry over crouch/crouch-walk
    const stairSim = createSimulation(503, { spawnFloor: 1, terroristCount: 0 });
    stairSim.building.floors[1].glassPatches = [];
    const stair = stairSim.building.stairs[0];
    stairSim.john.x = stair.flights[0].endX;
    stairSim.john.y = stairSim.building.floors[1].baseY;
    stairSim.john.grounded = true;
    stairSim.john.standingOnId = 'floor';
    stepSimulation(stairSim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(stairSim.john.onStairId).toBe(stair.id);
    expect(stairSim.john.crouching).toBe(false);
  });
});
