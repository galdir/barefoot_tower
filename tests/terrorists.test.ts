import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  applySimulatedExplosion,
  canTerroristSeeJohn,
  createSimulation,
  emitNoise,
  getHearingRange,
  getTerroristMuzzle,
  pickJohnRespawnPoint,
  spawnGrenade,
  stepSimulation,
  type Facing,
  type NoiseSource,
  type TerroristState,
} from '../src/sim/index.js';

function placeTerrorist(
  t: TerroristState,
  floorIndex: number,
  x: number,
  facing: Facing = 1,
  overrides: Partial<Pick<TerroristState, 'patrolMinX' | 'patrolMaxX' | 'pauseRemaining' | 'mode' | 'hp'>> = {},
) {
  (t as { floorIndex: number }).floorIndex = floorIndex;
  t.y = floorIndex * DEFAULT_SIM_PARAMS.floorHeight;
  t.x = x;
  t.facing = facing;
  t.specialWeapon = null;
  t.specialAmmo = 0;
  t.burstRemaining = 0;
  t.burstShotTimer = 0;
  if (overrides.patrolMinX !== undefined) t.patrolMinX = overrides.patrolMinX;
  if (overrides.patrolMaxX !== undefined) t.patrolMaxX = overrides.patrolMaxX;
  if (overrides.pauseRemaining !== undefined) t.pauseRemaining = overrides.pauseRemaining;
  if (overrides.mode !== undefined) t.mode = overrides.mode;
  if (overrides.hp !== undefined) t.hp = overrides.hp;
}

function stepTicks(
  state: ReturnType<typeof createSimulation>,
  ticks: number,
  input: Parameters<typeof stepSimulation>[1] = { moveX: 0, jump: false },
) {
  for (let i = 0; i < ticks; i += 1) {
    stepSimulation(state, input, DEFAULT_SIM_PARAMS);
  }
}

describe('Terroristas e combate contra IA — população e patrulha', () => {
  it('distribui 19 terroristas pelos cinco andares com sorteio determinístico', () => {
    const simA = createSimulation(42);
    const simB = createSimulation(42);

    expect(simA.terrorists).toHaveLength(19);
    expect(simB.terrorists).toHaveLength(19);

    // Every floor has at least 3 terrorists (19 across 5 floors => 4,4,4,4,3 or similar)
    const perFloor = [0, 0, 0, 0, 0];
    const ids = new Set<string>();
    for (const t of simA.terrorists) {
      expect(t.alive).toBe(true);
      expect(t.hp).toBe(3);
      expect(t.maxHp).toBe(3);
      expect(t.floorIndex).toBeGreaterThanOrEqual(0);
      expect(t.floorIndex).toBeLessThan(5);
      expect(t.y).toBeCloseTo(t.floorIndex * DEFAULT_SIM_PARAMS.floorHeight, 6);
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      perFloor[t.floorIndex] += 1;
    }

    expect(perFloor.reduce((a, b) => a + b, 0)).toBe(19);
    for (const count of perFloor) {
      expect(count).toBeGreaterThanOrEqual(3);
      expect(count).toBeLessThanOrEqual(4);
    }

    // Same seed produces identical positions & facings
    expect(simA.terrorists.map((t) => ({ id: t.id, x: t.x, f: t.floorIndex, dir: t.facing }))).toEqual(
      simB.terrorists.map((t) => ({ id: t.id, x: t.x, f: t.floorIndex, dir: t.facing })),
    );
  });

  it('patrulha a 60% da velocidade máxima, faz pausas de 0,5 a 2 s, respeita obstáculos e atravessa personagens', () => {
    const sim = createSimulation(7, {
      spawnFloor: 4,
      terroristCount: 2,
      obstacles: [
        { id: 'block', kind: 'crate', material: 'wood', x: 1.5, y: 0, width: 0.2, height: 0.14 },
      ],
    });

    const t1 = sim.terrorists[0];
    const t2 = sim.terrorists[1];
    // Place both on floor 0 inside the continuous area [0, 1.5]
    placeTerrorist(t1, 0, 0.5, 1, {
      patrolMinX: DEFAULT_SIM_PARAMS.johnWidth / 2,
      patrolMaxX: 1.5 - DEFAULT_SIM_PARAMS.johnWidth / 2,
      pauseRemaining: 0,
      mode: 'patrol',
    });
    placeTerrorist(t2, 0, 0.6, -1, {
      patrolMinX: DEFAULT_SIM_PARAMS.johnWidth / 2,
      patrolMaxX: 1.5 - DEFAULT_SIM_PARAMS.johnWidth / 2,
      pauseRemaining: 0,
      mode: 'patrol',
    });

    const startX = t1.x;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    const expectedPatrolSpeed =
      DEFAULT_SIM_PARAMS.maxWalkSpeed * DEFAULT_SIM_PARAMS.terroristPatrolSpeedFactor;
    expect(t1.vx).toBeCloseTo(expectedPatrolSpeed, 6);
    expect(t1.x).toBeCloseTo(startX + expectedPatrolSpeed * DEFAULT_SIM_PARAMS.fixedDt, 6);

    // Passing right through t2 does not block either terrorist
    stepTicks(sim, 30);
    expect(t1.x).toBeGreaterThan(t2.x);
    expect(t1.y).toBe(0);
    expect(t2.y).toBe(0);

    // Continue patrolling: should never cross the obstacle at x=1.5, should pause 0.5..2s and reverse
    let sawPause = false;
    let sawReverse = false;
    for (let i = 0; i < 60 * 10; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      expect(t1.x).toBeLessThanOrEqual(t1.patrolMaxX + 1e-6);
      expect(t1.x).toBeGreaterThanOrEqual(t1.patrolMinX - 1e-6);
      expect(t1.y).toBe(0);
      if (t1.pauseRemaining > 0) {
        sawPause = true;
        expect(t1.pauseRemaining).toBeLessThanOrEqual(DEFAULT_SIM_PARAMS.terroristPauseMaxSec + 1e-6);
      }
      if (t1.facing < 0) sawReverse = true;
    }
    expect(sawPause).toBe(true);
    expect(sawReverse).toBe(true);
  });
});

describe('Terroristas e combate contra IA — percepção, perseguição e audição', () => {
  it('reconhece John vulnerável apenas no cone frontal de 90° até 0,75 tela, respeitando paredes e proteção', () => {
    const sim = createSimulation(101, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [
        { id: 'wall-mid', kind: 'metal_crate', material: 'metal', x: 0.7, y: 0, width: 0.08, height: 0.3 },
      ],
    });
    const floor = sim.building.floors[0];
    const t = sim.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.y = 0;
    t.x = 0.5;
    t.facing = 1;
    t.patrolMinX = DEFAULT_SIM_PARAMS.johnWidth / 2;
    t.patrolMaxX = 3.9;

    // 1. John under spawn protection is NOT recognized
    sim.john.x = 0.62;
    sim.john.y = 0;
    sim.john.spawnProtectionRemaining = 1.0;
    expect(canTerroristSeeJohn(t, sim.john, floor, DEFAULT_SIM_PARAMS)).toBe(false);

    // 2. John vulnerable inside cone and unobstructed IS recognized
    sim.john.spawnProtectionRemaining = 0;
    expect(canTerroristSeeJohn(t, sim.john, floor, DEFAULT_SIM_PARAMS)).toBe(true);

    // 3. John blocked by wall is NOT recognized
    sim.john.x = 0.9;
    expect(canTerroristSeeJohn(t, sim.john, floor, DEFAULT_SIM_PARAMS)).toBe(false);

    // 4. John behind terrorist is NOT recognized
    sim.john.x = 0.3;
    expect(canTerroristSeeJohn(t, sim.john, floor, DEFAULT_SIM_PARAMS)).toBe(false);

    // 5. John beyond 0.75 screen width is NOT recognized
    t.facing = -1;
    sim.john.x = 0.5;
    t.x = 1.3;
    expect(canTerroristSeeJohn(t, sim.john, floor, DEFAULT_SIM_PARAMS)).toBe(false);

    // 6. John on another floor is NOT recognized
    t.x = 0.6;
    sim.john.x = 0.6;
    sim.john.y = DEFAULT_SIM_PARAMS.floorHeight;
    sim.john.floorIndex = 1;
    expect(canTerroristSeeJohn(t, sim.john, floor, DEFAULT_SIM_PARAMS)).toBe(false);
  });

  it('persegue a 100%, ao perder visão vai até a última posição alcançável, espera 2 s e volta à patrulha', () => {
    const sim = createSimulation(102, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.y = 0;
    t.x = 0.5;
    t.facing = 1;
    t.patrolMinX = DEFAULT_SIM_PARAMS.johnWidth / 2;
    t.patrolMaxX = 3.9;
    t.mode = 'patrol';
    t.pauseRemaining = 0;
    sim.john.spawnProtectionRemaining = 0;

    // Step once while John is visible => enters chase at 100% speed
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.mode).toBe('chase');
    expect(t.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);

    // John moves up to another floor (loses visual contact)
    sim.john.y = DEFAULT_SIM_PARAMS.floorHeight;
    sim.john.floorIndex = 1;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.mode).toBe('investigate');
    expect(t.lastKnownX).toBeCloseTo(1.0, 2);
    expect(t.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);

    // Walk until reaching lastKnownX (~0.5 m at 0.5 m/s = 60 ticks)
    stepTicks(sim, 60);
    expect(Math.abs(t.x - 1.0)).toBeLessThan(0.02);
    expect(t.mode).toBe('investigate');

    // Wait 1.9 s: still investigating
    stepTicks(sim, 114);
    expect(t.mode).toBe('investigate');

    // After full 2 s wait: returns to patrol
    stepTicks(sim, 10);
    expect(t.mode).toBe('patrol');
  });

  it('reage individualmente aos sons do próprio andar pelos alcances da seção 5 sem alertar aliados', () => {
    const sources: Array<{ source: NoiseSource; expected: number }> = [
      { source: 'pistol', expected: 1.0 },
      { source: 'machine_gun', expected: 1.5 },
      { source: 'explosion', expected: 2.0 },
      { source: 'elevator', expected: 1.0 },
      { source: 'duct', expected: 0.5 },
    ];

    for (const { source, expected } of sources) {
      expect(getHearingRange(source, DEFAULT_SIM_PARAMS)).toBe(expected);

      const sim = createSimulation(200, {
        spawnFloor: 4, // keep John out of sight
        terroristCount: 3,
        obstacles: [],
      });
      const [inside, outside, otherFloor] = sim.terrorists;

      (inside as { floorIndex: number }).floorIndex = 0;
      inside.y = 0;
      inside.x = 1.0;
      inside.facing = -1; // looking away from noise at 1.0 + expected - 0.02
      inside.mode = 'patrol';
      inside.pauseRemaining = 5;

      (outside as { floorIndex: number }).floorIndex = 0;
      outside.y = 0;
      outside.x = 1.0;
      outside.facing = -1;
      outside.mode = 'patrol';
      outside.pauseRemaining = 5;

      (otherFloor as { floorIndex: number }).floorIndex = 1;
      otherFloor.y = DEFAULT_SIM_PARAMS.floorHeight;
      otherFloor.x = 1.0 + expected - 0.02;
      otherFloor.facing = -1;
      otherFloor.mode = 'patrol';
      otherFloor.pauseRemaining = 5;

      const noiseX = 1.0 + expected - 0.02;
      emitNoise(sim, source, 0, noiseX);
      // Place `outside` just beyond hearing range
      outside.x = noiseX + expected + 0.05;
      outside.facing = 1; // looking away from noise to the left

      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);

      // Terrorist inside range turns toward sound, stays in patrol (no target identification)
      expect(inside.facing).toBe(1);
      expect(inside.mode).toBe('patrol');
      // Terrorist outside range ignores it
      expect(outside.facing).toBe(1);
      expect(outside.mode).toBe('patrol');
      // Terrorist on another floor ignores it
      expect(otherFloor.facing).toBe(-1);
      expect(otherFloor.mode).toBe('patrol');
    }
  });
});

describe('Terroristas e combate contra IA — combate, fogo amigo e reposições', () => {
  it('prepara o disparo por 0,4 a 0,7 s, dispara a cada 0,80 s estritamente na horizontal e evita aliado na linha direta', () => {
    const sim = createSimulation(303, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 2,
      obstacles: [],
    });
    const [shooter, ally] = sim.terrorists;
    (shooter as { floorIndex: number }).floorIndex = 0;
    shooter.y = 0;
    shooter.x = 0.5;
    shooter.facing = 1;
    shooter.patrolMinX = 0.05;
    shooter.patrolMaxX = 3.9;
    shooter.mode = 'patrol';
    shooter.pauseRemaining = 0;
    shooter.specialWeapon = null;
    shooter.specialAmmo = 0;
    ally.specialWeapon = null;
    ally.specialAmmo = 0;

    // Move ally far away first to test windup and cooldown cleanly
    (ally as { floorIndex: number }).floorIndex = 1;
    ally.y = DEFAULT_SIM_PARAMS.floorHeight;
    ally.x = 3.0;

    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 100;
    sim.john.maxHp = 100;

    const shotTicks: number[] = [];
    const shotAngles: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of sim.events) {
        if (ev.type === 'shot' && ev.ownerId === shooter.id) {
          shotTicks.push(sim.tick);
          shotAngles.push(ev.angle);
        }
      }
    }

    expect(shotTicks.length).toBeGreaterThanOrEqual(2);
    // First shot windup must be within [0.4, 0.7] s (24..42 ticks)
    const firstShotSec = shotTicks[0] * DEFAULT_SIM_PARAMS.fixedDt;
    expect(firstShotSec).toBeGreaterThanOrEqual(0.4 - 1e-6);
    expect(firstShotSec).toBeLessThanOrEqual(0.7 + 0.02);

    // Second shot interval must be ~0.80 s (48 ticks)
    const intervalSec = (shotTicks[1] - shotTicks[0]) * DEFAULT_SIM_PARAMS.fixedDt;
    expect(intervalSec).toBeGreaterThanOrEqual(0.8 - 0.02);
    expect(intervalSec).toBeLessThanOrEqual(0.8 + 0.04);

    // All terrorist shots are strictly horizontal (0° vertical deviation)
    for (const a of shotAngles) {
      expect(a).toBe(0);
    }

    // Now place ally directly in front of shooter between shooter and John and verify stepSimulation holds fire
    placeTerrorist(ally, 0, (shooter.x + sim.john.x) * 0.5, 1, { pauseRemaining: 10 });
    shooter.x = 0.5;
    shooter.patrolMinX = 0.5;
    shooter.patrolMaxX = 0.5;
    shooter.windingUp = false;
    shooter.fireCooldown = 0;

    let firedWhileBlocked = false;
    for (let i = 0; i < 90; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      if (sim.events.some((ev) => ev.type === 'shot' && ev.ownerId === shooter.id)) {
        firedWhileBlocked = true;
      }
    }
    expect(firedWhileBlocked).toBe(false);
  });

  it('para para atirar dentro de 0,35 tela com linha limpa e avança a 100% se longe ou com aliado/obstáculo bloqueando', () => {
    expect(DEFAULT_SIM_PARAMS.terroristEngageDistance).toBe(0.35);

    const sim = createSimulation(312, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 2,
      obstacles: [
        { id: 'desk-1', kind: 'desk', material: 'wood', x: 1.15, y: 0, width: DEFAULT_SIM_PARAMS.deskWidth, height: DEFAULT_SIM_PARAMS.deskHeight },
      ],
    });
    const [shooter, ally] = sim.terrorists;
    // Keep ally out of the way initially
    placeTerrorist(ally, 1, 3.0, 1, { pauseRemaining: 10 });
    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 100;
    sim.john.maxHp = 100;

    // 1. John inside 0.35 screen width with clear line of sight => plants feet (vx = 0)
    placeTerrorist(shooter, 0, 0.7, 1, {
      patrolMinX: 0.1,
      patrolMaxX: 3.9,
      pauseRemaining: 0,
      mode: 'chase',
    });
    shooter.windingUp = true;
    shooter.windupRemaining = 0.5;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.mode).toBe('chase');
    expect(shooter.vx).toBe(0);
    expect(shooter.x).toBeCloseTo(0.7, 6);

    // 2. John beyond 0.35 screen width => advances at 100% speed until within engage distance
    shooter.x = 0.5;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);
    expect(shooter.x).toBeGreaterThan(0.5);

    // 3. Ally blocking line of fire inside 0.35 screen width => advances at 100% speed
    shooter.x = 0.7;
    placeTerrorist(ally, 0, 0.85, 1, {
      patrolMinX: 0.85,
      patrolMaxX: 0.85,
      pauseRemaining: 10,
      mode: 'patrol',
    });
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);

    // 4. Standing shooter sees John clearly over desk inside 0.35 screen width => plants feet (vx = 0)
    placeTerrorist(ally, 1, 3.0, 1, { pauseRemaining: 10 });
    sim.john.x = 1.4;
    shooter.x = 1.1; // just left of desk at 1.15..1.37
    shooter.patrolMinX = 0.1;
    shooter.patrolMaxX = 1.1;
    shooter.facing = 1;
    shooter.openingShotFired = false;
    shooter.crouching = false;
    shooter.windingUp = false;
    shooter.fireCooldown = 1.0;
    stepSimulation(sim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.crouching).toBe(false);
    expect(shooter.vx).toBe(0);

    // 5. Obstacle (crate) blocks the horizontal shot while John is still visible above it => advances at 100%
    const crateSim = createSimulation(313, {
      spawnFloor: 0,
      spawnX: 1.35,
      terroristCount: 1,
      obstacles: [
        { id: 'crate-1', kind: 'crate', material: 'wood', x: 1.15, y: 0, width: DEFAULT_SIM_PARAMS.crateWidth, height: DEFAULT_SIM_PARAMS.crateHeight },
      ],
    });
    const crateShooter = crateSim.terrorists[0];
    placeTerrorist(crateShooter, 0, 1.05, 1, {
      patrolMinX: 0.1,
      patrolMaxX: 1.14,
      pauseRemaining: 0,
      mode: 'chase',
    });
    crateSim.john.spawnProtectionRemaining = 0;
    crateSim.john.y = DEFAULT_SIM_PARAMS.crateHeight; // elevated so diagonal LOS clears crate, horizontal shot hits crate
    crateSim.john.grounded = true;
    crateShooter.windingUp = true;
    crateShooter.windupRemaining = 0.5;
    crateShooter.jumpShotCooldown = DEFAULT_SIM_PARAMS.terroristJumpShotCooldownSec;
    stepSimulation(crateSim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(crateShooter.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);
    expect(crateShooter.x).toBeGreaterThan(1.05);
  });

  it('atira em pé no primeiro disparo (tiro alto), agacha se o John permanecer agachado no aberto e levanta quando John levanta', () => {
    const sim = createSimulation(310, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 0.5, 1, {
      patrolMinX: 0.5,
      patrolMaxX: 0.5,
      pauseRemaining: 0,
      mode: 'patrol',
    });
    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 10;
    sim.john.maxHp = 10;

    // Hold crouch from the very start: first shot MUST still be standing ('high')
    let firstShotHeight: string | null = null;
    let secondShotHeight: string | null = null;
    for (let i = 0; i < 160; i += 1) {
      stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of sim.events) {
        if (ev.type === 'shot' && ev.ownerId === t.id) {
          if (firstShotHeight === null) {
            firstShotHeight = ev.shotHeight;
          } else if (secondShotHeight === null) {
            secondShotHeight = ev.shotHeight;
          }
        }
      }
      if (secondShotHeight !== null) break;
    }
    expect(firstShotHeight).toBe('high');
    expect(secondShotHeight).toBe('low');
    expect(t.crouching).toBe(true);
    // Let the second (low) shot finish traveling to hit crouched John
    stepTicks(sim, 25, { moveX: 0, moveY: -1, jump: false });
    expect(sim.john.hp).toBe(9); // first high shot missed, second low shot hit!

    // John stands up: terrorist immediately stands back up
    stepSimulation(sim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.crouching).toBe(false);
  });

  it('contra-ataca agachado em 0,50 s após o 1º tiro alto contra John agachado no chão', () => {
    expect(DEFAULT_SIM_PARAMS.terroristCrouchAdaptCooldownSec).toBe(0.5);

    const sim = createSimulation(315, {
      spawnFloor: 0,
      spawnX: 0.85,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 0.55, 1, {
      patrolMinX: 0.55,
      patrolMaxX: 0.55,
      pauseRemaining: 0,
      mode: 'patrol',
    });
    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 10;
    sim.john.maxHp = 10;

    const shots: Array<{ tick: number; height: string }> = [];
    for (let i = 0; i < 180; i += 1) {
      stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of sim.events) {
        if (ev.type === 'shot' && ev.ownerId === t.id) {
          shots.push({ tick: sim.tick, height: ev.shotHeight });
        }
      }
      if (shots.length >= 3) break;
    }

    expect(shots.length).toBeGreaterThanOrEqual(3);
    expect(shots[0].height).toBe('high');
    expect(shots[1].height).toBe('low');
    expect(shots[2].height).toBe('low');

    // Interval between 1st high shot and 1st crouched counter-attack is ~0.50 s (30 ticks)
    const adaptIntervalSec = (shots[1].tick - shots[0].tick) * DEFAULT_SIM_PARAMS.fixedDt;
    expect(adaptIntervalSec).toBeGreaterThanOrEqual(0.5 - 0.02);
    expect(adaptIntervalSec).toBeLessThanOrEqual(0.5 + 0.04);

    // Subsequent crouched shots use standard 0.80 s pistol cooldown
    const followUpIntervalSec = (shots[2].tick - shots[1].tick) * DEFAULT_SIM_PARAMS.fixedDt;
    expect(followUpIntervalSec).toBeGreaterThanOrEqual(0.8 - 0.02);
    expect(followUpIntervalSec).toBeLessThanOrEqual(0.8 + 0.04);
  });

  it('entra em alerta por 2,5 s ao perder visão, pune peek-shooting com windup de 0,18 s e expira após 2,5 s', () => {
    expect(DEFAULT_SIM_PARAMS.terroristAlertDurationSec).toBe(2.5);
    expect(DEFAULT_SIM_PARAMS.terroristAlertWindupSec).toBe(0.18);

    const deskX = 0.82;
    const sim = createSimulation(316, {
      spawnFloor: 0,
      spawnX: deskX + DEFAULT_SIM_PARAMS.deskWidth + 0.08,
      terroristCount: 1,
      obstacles: [
        {
          id: 'desk-peek',
          kind: 'desk',
          material: 'wood',
          x: deskX,
          y: 0,
          width: DEFAULT_SIM_PARAMS.deskWidth,
          height: DEFAULT_SIM_PARAMS.deskHeight,
        },
      ],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, deskX - 0.12, 1, {
      patrolMinX: deskX - 0.12,
      patrolMaxX: deskX - 0.12,
      pauseRemaining: 0,
      mode: 'chase',
    });
    t.openingShotFired = true;
    t.windingUp = false;
    t.fireCooldown = 0;

    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 10;
    sim.john.maxHp = 10;

    // 1. John crouches behind the desk -> terrorist loses line of sight, enters investigate with 2.5 s alert
    stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.mode).toBe('investigate');
    expect(t.crouching).toBe(false);
    expect(t.alertRemaining).toBeCloseTo(2.5, 5);
    expect(t.openingShotFired).toBe(true);

    // 2. Wait 1.0 s (still inside 2.5 s alert window), then John peeks (stands up) behind the desk
    stepTicks(sim, 60, { moveX: 0, moveY: -1, jump: false });
    expect(t.alertRemaining).toBeGreaterThan(1.4);
    expect(t.openingShotFired).toBe(true);

    stepSimulation(sim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.mode).toBe('chase');
    expect(t.windingUp).toBe(true);
    expect(t.windupRemaining).toBeCloseTo(0.18 - DEFAULT_SIM_PARAMS.fixedDt, 5);
    expect(t.openingShotFired).toBe(true);
    expect(t.alertRemaining).toBe(0);

    // 3. John ducks back behind the desk and stays hidden past the full 2.5 s alert window
    stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.mode).toBe('investigate');
    expect(t.alertRemaining).toBeCloseTo(2.5, 5);
    stepTicks(sim, 151, { moveX: 0, moveY: -1, jump: false });
    expect(t.alertRemaining).toBe(0);
    expect(t.openingShotFired).toBe(false);

    // 4. John stands up again in front of the terrorist after alert expired -> full reaction windup (0.4..0.7 s)
    t.facing = 1;
    stepSimulation(sim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.mode).toBe('chase');
    expect(t.windupRemaining).toBeGreaterThanOrEqual(
      DEFAULT_SIM_PARAMS.terroristReactionMinSec - DEFAULT_SIM_PARAMS.fixedDt - 1e-6,
    );
    expect(t.windupRemaining).toBeLessThanOrEqual(DEFAULT_SIM_PARAMS.terroristReactionMaxSec + 1e-6);
  });

  it('permite abate póstumo por bala disparada antes da morte do terrorista', () => {
    const sim = createSimulation(307, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 0.5, 1, { hp: 1, pauseRemaining: 10 });
    t.vest = 0;
    sim.john.hp = 1;
    sim.john.spawnProtectionRemaining = 0;

    const muzzleY = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction;
    // Terrorist bullet is already in flight toward John; John kills terrorist before bullet arrives
    sim.bullets.push(
      {
        id: sim.nextBulletId++,
        ownerId: t.id,
        x: 0.72,
        y: muzzleY,
        vx: DEFAULT_SIM_PARAMS.bulletSpeed,
        vy: 0,
        remainingRange: 1.5,
        shotHeight: 'high',
      },
      {
        id: sim.nextBulletId++,
        ownerId: 'john',
        x: 0.55,
        y: muzzleY,
        vx: -DEFAULT_SIM_PARAMS.bulletSpeed,
        vy: 0,
        remainingRange: 1.5,
        shotHeight: 'high',
      },
    );

    // Tick 1: John's bullet kills terrorist; terrorist's respawn timer must remain full 5.0 s
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.alive).toBe(false);
    expect(t.respawnRemaining).toBeCloseTo(DEFAULT_SIM_PARAMS.terroristRespawnDelaySec, 6);
    expect(sim.john.alive).toBe(true);

    // Remaining ticks: dead terrorist's bullet still kills John (posthumous kill)
    let posthumousHitOwner: string | null = null;
    for (let i = 0; i < 20; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      const hitEv = sim.events.find((ev) => ev.type === 'hit' && ev.targetId === 'john');
      if (hitEv && hitEv.type === 'hit') posthumousHitOwner = hitEv.ownerId;
      if (!sim.john.alive) break;
    }
    expect(posthumousHitOwner).toBe(t.id);
    expect(sim.john.alive).toBe(false);
  });

  it('repõe terrorista fora da janela de 3 andares do John e renasce John longe dos inimigos', () => {
    const sim = createSimulation(308, {
      spawnFloor: 0,
      spawnX: 2.0,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 1, 2.0, 1, { hp: 1, pauseRemaining: 10 });
    t.alive = false;
    t.deathX = 2.0;
    t.deathY = DEFAULT_SIM_PARAMS.floorHeight;
    t.respawnRemaining = DEFAULT_SIM_PARAMS.fixedDt;

    // Camera centered at x=2.0 covers [1.5, 2.5] horizontally across floors 0, 1, 2
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.alive).toBe(true);
    const camLeft = sim.camera.x - DEFAULT_SIM_PARAMS.screenWidth / 2;
    const camRight = sim.camera.x + DEFAULT_SIM_PARAMS.screenWidth / 2;
    expect(t.x < camLeft || t.x > camRight).toBe(true);

    // Verify John respawn avoids overlap and picks the farthest spawn point on the drawn floor
    const johnSpot = pickJohnRespawnPoint(sim, DEFAULT_SIM_PARAMS);
    const floor = sim.building.floors[johnSpot.floorIndex];
    expect(floor.spawnPoints).toContain(johnSpot.x);
    if (t.floorIndex === johnSpot.floorIndex) {
      expect(Math.abs(johnSpot.x - t.x)).toBeGreaterThanOrEqual(DEFAULT_SIM_PARAMS.johnWidth);
    }
  });

  it('permite fogo amigo acidental quando um aliado entra na linha de tiro após o disparo', () => {
    const sim = createSimulation(304, {
      spawnFloor: 4,
      terroristCount: 2,
      obstacles: [],
    });
    const [shooter, ally] = sim.terrorists;
    (shooter as { floorIndex: number }).floorIndex = 0;
    shooter.y = 0;
    shooter.x = 0.25;
    shooter.facing = 1;
    shooter.pauseRemaining = 10;

    (ally as { floorIndex: number }).floorIndex = 0;
    ally.y = 0;
    ally.x = 0.55;
    ally.facing = -1;
    ally.pauseRemaining = 10;

    const muzzle = getTerroristMuzzle(shooter, DEFAULT_SIM_PARAMS);
    sim.bullets.push({
      id: sim.nextBulletId++,
      ownerId: shooter.id,
      x: muzzle.x,
      y: muzzle.y,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: DEFAULT_SIM_PARAMS.bulletMaxRange,
      shotHeight: 'high',
    });

    stepTicks(sim, 30);
    expect(ally.hp).toBe(2);
  });

  it('permite tiros horizontais do John e contra ele na escada inclinada e projéteis atravessam os degraus', () => {
    const stairEntryX = 0.44;
    const sim = createSimulation(305, {
      spawnFloor: 0,
      spawnX: stairEntryX,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.y = 0;
    t.x = stairEntryX + 0.45;
    t.facing = -1;
    t.patrolMinX = 0.05;
    t.patrolMaxX = 3.9;
    sim.john.spawnProtectionRemaining = 0;

    // Climb briefly onto the inclined stair flight and stop mid-stair
    stepTicks(sim, 10, { moveX: 0, moveY: 1, jump: false });
    expect(sim.john.onStairId).toBe('stair-left');
    expect(sim.john.x).toBeLessThan(stairEntryX);
    expect(sim.john.y).toBeGreaterThan(0);

    // Turn right and fire horizontally at terrorist on floor 0 while on stair (bullet traverses stair steps unobstructed)
    stepSimulation(
      sim,
      { moveX: 1, moveY: 0, jump: false, fire: true },
      DEFAULT_SIM_PARAMS,
    );
    expect(sim.john.facing).toBe(1);
    expect(sim.bullets).toHaveLength(1);
    expect(sim.bullets[0].vy).toBe(0);
    stepTicks(sim, 25);
    expect(t.hp).toBeLessThan(3);

    // Terrorist can see and shoot John while John is on the inclined stair
    let johnHit = false;
    for (let i = 0; i < 120; i += 1) {
      stepSimulation(sim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
      if (sim.john.hp < 3) {
        johnHit = true;
        break;
      }
    }
    expect(johnHit).toBe(true);
  });

  it('mantém terroristas atravessando a área da escada sem engatar automaticamente', () => {
    const sim = createSimulation(309, {
      spawnFloor: 4,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 0.55, -1, {
      patrolMinX: DEFAULT_SIM_PARAMS.johnWidth / 2,
      patrolMaxX: 1.5,
      pauseRemaining: 0,
      mode: 'patrol',
    });

    // Walk right through the left stairwell projection [0.12..0.44] on floor 0
    stepTicks(sim, 100, { moveX: 0, jump: false });
    expect(t.y).toBeCloseTo(0, 6);
    expect(t.floorIndex).toBe(0);
    expect(t.x).toBeLessThan(0.12);
  });

  it('aplica 3 pontos de vida, mortes simultâneas, abate póstumo, reposição em 5 s e população 1+19', () => {
    const sim = createSimulation(306, {
      spawnFloor: 0,
      spawnX: 0.5,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.y = 0;
    t.x = 1.0;
    t.facing = -1;
    t.hp = 1;
    t.vest = 0;
    t.pauseRemaining = 10;
    sim.john.hp = 1;
    sim.john.spawnProtectionRemaining = 0;

    const muzzleY = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction;
    // Two opposing bullets that hit simultaneously on the same tick
    sim.bullets.push(
      {
        id: sim.nextBulletId++,
        ownerId: 'john',
        x: 0.94,
        y: muzzleY,
        vx: DEFAULT_SIM_PARAMS.bulletSpeed,
        vy: 0,
        remainingRange: 1.5,
        shotHeight: 'high',
      },
      {
        id: sim.nextBulletId++,
        ownerId: t.id,
        x: 0.56,
        y: muzzleY,
        vx: -DEFAULT_SIM_PARAMS.bulletSpeed,
        vy: 0,
        remainingRange: 1.5,
        shotHeight: 'high',
      },
    );

    stepTicks(sim, 3);
    expect(sim.john.alive).toBe(false);
    expect(t.alive).toBe(false);

    // After 3 s (180 ticks), John respawns alive with 2 s protection at an accessible spot
    stepTicks(sim, 180);
    expect(sim.john.alive).toBe(true);
    expect(sim.john.hp).toBe(3);
    expect(sim.john.spawnProtectionRemaining).toBeCloseTo(2.0, 1);

    // Terrorist is still waiting (total ~3.05 s < 5 s)
    expect(t.alive).toBe(false);

    // After full 5 s since death (~120 more ticks), terrorist respawns
    stepTicks(sim, 125);
    expect(t.alive).toBe(true);
    expect(t.hp).toBe(3);

    // Full population soak test with fixed seed (1 John + 19 terrorists, zero duplications)
    const full = createSimulation(999);
    expect(full.terrorists).toHaveLength(19);
    const initialIds = new Set(full.terrorists.map((x) => x.id));
    expect(initialIds.size).toBe(19);

    stepTicks(full, 60 * 12); // 12 seconds of active survival simulation
    expect(full.terrorists).toHaveLength(19);
    expect(new Set(full.terrorists.map((x) => x.id))).toEqual(initialIds);
  });

  it('quebra caixa de madeira em 3 tiros ou explosão, libera patrulha e preserva caixa de metal indestrutível', () => {
    const sim = createSimulation(401, {
      spawnFloor: 0,
      spawnX: 0.4,
      terroristCount: 1,
      obstacles: [
        { id: 'wood-1', kind: 'crate', material: 'wood', x: 0.9, y: 0, width: DEFAULT_SIM_PARAMS.crateWidth, height: DEFAULT_SIM_PARAMS.crateHeight },
        { id: 'metal-1', kind: 'metal_crate', material: 'metal', x: 2.0, y: 0, width: DEFAULT_SIM_PARAMS.crateWidth, height: DEFAULT_SIM_PARAMS.crateHeight },
      ],
    });
    const floor = sim.building.floors[0];
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 1.35, -1, {
      patrolMinX: 0.9 + DEFAULT_SIM_PARAMS.crateWidth + DEFAULT_SIM_PARAMS.johnWidth / 2,
      patrolMaxX: 2.0 - DEFAULT_SIM_PARAMS.johnWidth / 2,
      pauseRemaining: 0,
      mode: 'patrol',
    });

    // Shots 1 and 2 damage wood crate without destroying it
    for (let s = 1; s <= 2; s += 1) {
      sim.john.pistolCooldown = 0;
      stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
      stepTicks(sim, 30);
      const wood = floor.obstacles.find((o) => o.id === 'wood-1');
      expect(wood).toBeDefined();
      expect(wood?.hp).toBe(3 - s);
    }

    // Shot 3 breaks wood crate, frees patrol bounds, and clears line of sight
    sim.john.pistolCooldown = 0;
    stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    let sawBreak = false;
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      if (sim.events.some((e) => e.type === 'crate_break' && e.obstacleId === 'wood-1')) {
        sawBreak = true;
      }
    }
    expect(sawBreak).toBe(true);
    expect(floor.obstacles.find((o) => o.id === 'wood-1')).toBeUndefined();
    expect(t.patrolMinX).toBeLessThan(0.9);

    // Metal crate absorbs 4 direct shots and an inner-band explosion without breaking
    sim.john.x = 1.65;
    sim.john.facing = 1;
    for (let s = 0; s < 4; s += 1) {
      sim.john.pistolCooldown = 0;
      stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
      stepTicks(sim, 25);
    }
    applySimulatedExplosion(sim, 0, 1.98, 0.05, 'grenade', DEFAULT_SIM_PARAMS.explosionRadius, DEFAULT_SIM_PARAMS);
    expect(floor.obstacles.find((o) => o.id === 'metal-1')).toBeDefined();

    // Explosion also destroys an intact wood crate in the inner band (3 dmg)
    const expSim = createSimulation(402, {
      spawnFloor: 4,
      terroristCount: 0,
      obstacles: [
        { id: 'wood-exp', kind: 'crate', material: 'wood', x: 1.0, y: 0, width: DEFAULT_SIM_PARAMS.crateWidth, height: DEFAULT_SIM_PARAMS.crateHeight },
      ],
    });
    applySimulatedExplosion(expSim, 0, 0.99, 0.05, 'grenade', DEFAULT_SIM_PARAMS.explosionRadius, DEFAULT_SIM_PARAMS);
    expect(expSim.building.floors[0].obstacles.find((o) => o.id === 'wood-exp')).toBeUndefined();
  });

  it('atordoa terrorista por 0,7 s ao aterrissar de um salto sobre ele, interrompe tiro e reinicia preparação', () => {
    const sim = createSimulation(403, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 1.0, 1, {
      patrolMinX: 0.2,
      patrolMaxX: 3.5,
      pauseRemaining: 0,
      mode: 'chase',
    });
    t.windingUp = true;
    t.windupRemaining = 0.05;
    t.openingShotFired = true;
    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 10;
    sim.john.maxHp = 10;

    // Put John airborne directly above terrorist, descending (vy < 0)
    sim.john.x = 1.0;
    sim.john.y = 0.005;
    sim.john.vy = -0.35;
    sim.john.grounded = false;
    sim.john.standingOnId = null;

    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    // Mini-bounce: John launches upward with stompBounceVelocityFraction * initialVelocity
    expect(sim.john.grounded).toBe(false);
    expect(sim.john.vy).toBeGreaterThan(0);
    expect(t.staggerRemaining).toBeCloseTo(DEFAULT_SIM_PARAMS.terroristStaggerDurationSec - DEFAULT_SIM_PARAMS.fixedDt, 5);
    expect(t.vx).toBe(0);
    expect(t.windingUp).toBe(false);
    expect(t.openingShotFired).toBe(false);
    expect(sim.events.some((e) => e.type === 'stagger' && e.targetId === t.id)).toBe(true);

    const startX = t.x;
    let shotsDuringStagger = 0;
    // Next 39 ticks (total ~0.67 s): John falls back down onto the already-staggered terrorist without re-triggering stagger
    for (let i = 0; i < 39; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      expect(t.staggerRemaining).toBeGreaterThan(0);
      expect(t.x).toBeCloseTo(startX, 6);
      if (sim.events.some((e) => e.type === 'shot' && e.ownerId === t.id)) {
        shotsDuringStagger += 1;
      }
      expect(sim.events.some((e) => e.type === 'stagger')).toBe(false);
    }
    expect(shotsDuringStagger).toBe(0);

    // Step 3 more ticks (total 42 ticks = 0.7 s): terrorist recovers and restarts windup before firing
    stepTicks(sim, 3);
    expect(t.staggerRemaining).toBe(0);
    expect(t.windingUp).toBe(true);
    expect(t.windupRemaining).toBeGreaterThan(0.3);
  });

  it('exibe indicadores ? (ruído) e ! (visão/preparo) e expira após 0,65 s', () => {
    const sim = createSimulation(501, {
      spawnFloor: 0,
      spawnX: 2.5,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 1.0, -1, {
      patrolMinX: 0.2,
      patrolMaxX: 3.5,
      pauseRemaining: 10,
      mode: 'patrol',
    });
    t.vest = 0;
    sim.john.spawnProtectionRemaining = 0;

    // Noise behind terrorist outside chase => '?' indicator and turn toward noise
    emitNoise(sim, 'pistol', 0, 1.5);
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.facing).toBe(1);
    expect(t.indicator).toBe('question');
    expect(t.indicatorRemaining).toBeCloseTo(
      DEFAULT_SIM_PARAMS.terroristIndicatorDurationSec - DEFAULT_SIM_PARAMS.fixedDt,
      5,
    );

    // Advance just past indicator duration (0.65 s = 39 ticks) => clears
    stepTicks(sim, 40);
    expect(t.indicator).toBeNull();
    expect(t.indicatorRemaining).toBe(0);

    // Move John inside frontal cone => enters chase and shows '!' indicator
    sim.john.x = 1.4;
    sim.john.y = 0;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.mode).toBe('chase');
    expect(t.indicator).toBe('exclamation');
    expect(t.indicatorRemaining).toBeCloseTo(DEFAULT_SIM_PARAMS.terroristIndicatorDurationSec, 5);
  });

  it('aplica flinch de 0,08 s apenas em dano direto à vida (sem resetar windup/openingShotFired) e ignora absorção pelo colete', () => {
    const sim = createSimulation(502, {
      spawnFloor: 0,
      spawnX: 1.4,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 1.0, 1, {
      patrolMinX: 0.2,
      patrolMaxX: 3.5,
      pauseRemaining: 0,
      mode: 'chase',
    });
    t.vest = 2;
    t.hp = 3;
    t.openingShotFired = true;
    t.windingUp = true;
    t.windupRemaining = 0.25;
    sim.john.spawnProtectionRemaining = 0;

    // 1. High shot hits vest (absorbed > 0, hpDamage === 0) => NO flinch
    const chestY = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction;
    sim.bullets.push({
      id: sim.nextBulletId++,
      ownerId: 'john',
      x: 1.05,
      y: chestY,
      vx: -DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.vest).toBe(1);
    expect(t.hp).toBe(3);
    expect(t.flinchRemaining).toBe(0);

    // 2. Low shot bypasses vest (hpDamage > 0, survives) => flinch 0.08 s, keeps openingShotFired & windupRemaining
    const legY = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchedMuzzleHeightFraction;
    const windupBefore = t.windupRemaining;
    sim.bullets.push({
      id: sim.nextBulletId++,
      ownerId: 'john',
      x: 1.05,
      y: legY,
      vx: -DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'low',
    });
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(t.hp).toBe(2);
    expect(t.flinchRemaining).toBeGreaterThan(0);
    expect(t.flinchRemaining).toBeLessThanOrEqual(DEFAULT_SIM_PARAMS.terroristFlinchDurationSec + 1e-6);
    expect(t.vx).toBe(0);
    expect(t.openingShotFired).toBe(true);
    expect(t.windingUp).toBe(true);
    expect(t.windupRemaining).toBeCloseTo(windupBefore, 5);
  });

  it('mantém o terrorista em pé quando o John está agachado em cima de mesa e acerta o tiro alto', () => {
    const deskX = 0.9;
    const sim = createSimulation(410, {
      spawnFloor: 0,
      spawnX: deskX + DEFAULT_SIM_PARAMS.deskWidth * 0.5,
      terroristCount: 1,
      obstacles: [
        {
          id: 'desk-perch',
          kind: 'desk',
          material: 'wood',
          x: deskX,
          y: 0,
          width: DEFAULT_SIM_PARAMS.deskWidth,
          height: DEFAULT_SIM_PARAMS.deskHeight,
        },
      ],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, deskX - 0.15, 1, {
      patrolMinX: 0.1,
      patrolMaxX: deskX - DEFAULT_SIM_PARAMS.johnWidth / 2,
      pauseRemaining: 0,
      mode: 'chase',
    });
    t.openingShotFired = true; // even after opening shot, must NOT crouch!
    t.windingUp = false;
    t.fireCooldown = 0;

    // Place John crouched on top of the desk
    sim.john.spawnProtectionRemaining = 0;
    sim.john.y = DEFAULT_SIM_PARAMS.deskHeight;
    sim.john.grounded = true;
    sim.john.standingOnId = 'desk-perch';
    sim.john.hp = 3;
    sim.john.maxHp = 3;

    let sawHighShot = false;
    let sawLowShot = false;
    for (let i = 0; i < 60; i += 1) {
      stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
      expect(t.crouching).toBe(false);
      for (const ev of sim.events) {
        if (ev.type === 'shot' && ev.ownerId === t.id) {
          if (ev.shotHeight === 'high') sawHighShot = true;
          if (ev.shotHeight === 'low') sawLowShot = true;
        }
      }
      if (sim.john.hp < 3) break;
    }
    expect(sawHighShot).toBe(true);
    expect(sawLowShot).toBe(false);
    expect(sim.john.hp).toBe(2);
  });

  it('executa jump-shot imediato dentro de 0,35 tela sem encostar na base e avança durante o cooldown ou além de 0,35 tela', () => {
    for (const kind of ['crate', 'metal_crate'] as const) {
      const crateX = 1.0;
      const crateRight = crateX + DEFAULT_SIM_PARAMS.crateWidth;
      const material = kind === 'metal_crate' ? 'metal' : 'wood';
      const sim = createSimulation(411, {
        spawnFloor: 0,
        spawnX: crateX + DEFAULT_SIM_PARAMS.crateWidth * 0.5,
        terroristCount: 1,
        obstacles: [
          {
            id: `${kind}-perch`,
            kind,
            material,
            x: crateX,
            y: 0,
            width: DEFAULT_SIM_PARAMS.crateWidth,
            height: DEFAULT_SIM_PARAMS.crateHeight,
          },
        ],
      });
      const t = sim.terrorists[0];
      const baseX = crateX - DEFAULT_SIM_PARAMS.johnWidth / 2;
      const startX = crateX - 0.16; // dist to John (1.055) is 0.215 <= 0.35
      placeTerrorist(t, 0, startX, 1, {
        patrolMinX: 0.1,
        patrolMaxX: baseX,
        pauseRemaining: 0,
        mode: 'patrol',
      });

      // Place John crouched on top of the crate
      sim.john.spawnProtectionRemaining = 0;
      sim.john.y = DEFAULT_SIM_PARAMS.crateHeight;
      sim.john.grounded = true;
      sim.john.standingOnId = `${kind}-perch`;
      sim.john.hp = 3;
      sim.john.maxHp = 3;

      let sawTelegraph = false;
      let sawAirborne = false;
      let maxTerroristY = 0;
      let shotY = 0;
      let shotAngle: number | null = null;

      for (let i = 0; i < 120; i += 1) {
        stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
        expect(t.x).toBeLessThanOrEqual(crateX + 1e-6);
        expect(t.x).toBeLessThan(crateRight);
        expect(t.crouching).toBe(false);
        if (t.jumpShotTelegraphRemaining > 0) {
          sawTelegraph = true;
          expect(t.x).toBeCloseTo(startX, 5);
          expect(t.vx).toBe(0);
        }
        if (t.jumpShotActive) {
          sawAirborne = true;
          expect(t.x).toBeCloseTo(startX, 5);
        }
        if (t.y > maxTerroristY) maxTerroristY = t.y;
        for (const ev of sim.events) {
          if (ev.type === 'shot' && ev.ownerId === t.id) {
            shotY = ev.y;
            shotAngle = ev.angle;
          }
        }
        if (sim.john.hp < 3 && !t.jumpShotActive) break;
      }

      expect(sawTelegraph).toBe(true);
      expect(sawAirborne).toBe(true);
      expect(maxTerroristY).toBeCloseTo(DEFAULT_SIM_PARAMS.terroristJumpShotApexHeight, 2);
      expect(shotAngle).toBe(0);
      expect(shotY).toBeGreaterThan(DEFAULT_SIM_PARAMS.crateHeight);
      expect(shotY).toBeLessThan(
        DEFAULT_SIM_PARAMS.crateHeight + DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchHeightFraction,
      );
      expect(sim.john.hp).toBe(2);
      expect(t.y).toBeCloseTo(0, 6);
      expect(t.x).toBeCloseTo(startX, 5);
      expect(t.jumpShotCooldown).toBeGreaterThan(0);

      // During the 1.2 s jump-shot cooldown, terrorist advances toward the platform base at 100% speed
      stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
      expect(t.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);
      expect(t.x).toBeGreaterThan(startX);
    }

    // Beyond 0.35 screen width, terrorist advances at 100% speed before starting telegraph
    const crateX = 1.0;
    const farSim = createSimulation(413, {
      spawnFloor: 0,
      spawnX: crateX + DEFAULT_SIM_PARAMS.crateWidth * 0.5,
      terroristCount: 1,
      obstacles: [
        {
          id: 'far-crate',
          kind: 'metal_crate',
          material: 'metal',
          x: crateX,
          y: 0,
          width: DEFAULT_SIM_PARAMS.crateWidth,
          height: DEFAULT_SIM_PARAMS.crateHeight,
        },
      ],
    });
    const farT = farSim.terrorists[0];
    placeTerrorist(farT, 0, crateX - 0.5, 1, {
      patrolMinX: 0.1,
      patrolMaxX: crateX - DEFAULT_SIM_PARAMS.johnWidth / 2,
      pauseRemaining: 0,
      mode: 'chase',
    });
    farSim.john.spawnProtectionRemaining = 0;
    farSim.john.y = DEFAULT_SIM_PARAMS.crateHeight;
    farSim.john.grounded = true;
    farSim.john.standingOnId = 'far-crate';
    stepSimulation(farSim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(farT.jumpShotTelegraphRemaining).toBe(0);
    expect(farT.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 5);
    expect(farT.x).toBeGreaterThan(crateX - 0.5);
  });

  it('respeita aliado na linha de tiro elevada no ápice e cancela telegrafia/salto por stagger ou perda de visão', () => {
    const crateX = 1.0;
    const baseX = crateX - DEFAULT_SIM_PARAMS.johnWidth / 2;
    const sim = createSimulation(412, {
      spawnFloor: 0,
      spawnX: crateX + DEFAULT_SIM_PARAMS.crateWidth * 0.5,
      terroristCount: 2,
      obstacles: [
        {
          id: 'crate-guard',
          kind: 'metal_crate',
          material: 'metal',
          x: crateX,
          y: 0,
          width: DEFAULT_SIM_PARAMS.crateWidth,
          height: DEFAULT_SIM_PARAMS.crateHeight,
        },
      ],
    });
    const [shooter, ally] = sim.terrorists;
    placeTerrorist(shooter, 0, baseX, 1, {
      patrolMinX: baseX,
      patrolMaxX: baseX,
      pauseRemaining: 0,
      mode: 'chase',
    });
    // Place ally standing right on the elevated line of fire between shooter and John
    placeTerrorist(ally, 0, crateX + 0.01, 1, {
      patrolMinX: crateX + 0.01,
      patrolMaxX: crateX + 0.01,
      pauseRemaining: 10,
      mode: 'patrol',
    });
    ally.y = 0.04; // elevated enough to intersect apex shot at ~0.165

    sim.john.spawnProtectionRemaining = 0;
    sim.john.y = DEFAULT_SIM_PARAMS.crateHeight;
    sim.john.grounded = true;
    sim.john.standingOnId = 'crate-guard';
    sim.john.hp = 3;

    // With ally blocking apex line of fire, shooter must NOT start jump-shot telegraph
    stepTicks(sim, 30, { moveX: 0, moveY: -1, jump: false });
    expect(shooter.jumpShotTelegraphRemaining).toBe(0);
    expect(shooter.jumpShotActive).toBe(false);

    // Move ally away -> shooter starts telegraphing
    placeTerrorist(ally, 1, 3.0, 1, { pauseRemaining: 10 });
    stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.jumpShotTelegraphRemaining).toBeGreaterThan(0);

    // Lose sight of John during telegraph -> telegraph cancelled immediately, enters investigate
    sim.john.floorIndex = 1;
    sim.john.y = DEFAULT_SIM_PARAMS.floorHeight;
    stepSimulation(sim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.jumpShotTelegraphRemaining).toBe(0);
    expect(shooter.jumpShotActive).toBe(false);
    expect(shooter.mode).toBe('investigate');

    // Bring John back onto crate and let shooter begin hopping, then stagger -> hop cancelled & snapped to floor
    sim.john.floorIndex = 0;
    sim.john.y = DEFAULT_SIM_PARAMS.crateHeight;
    sim.john.grounded = true;
    sim.john.standingOnId = 'crate-guard';
    shooter.mode = 'chase';
    shooter.jumpShotCooldown = 0;
    shooter.jumpShotTelegraphRemaining = DEFAULT_SIM_PARAMS.fixedDt;
    stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.jumpShotActive).toBe(true);
    stepTicks(sim, 5, { moveX: 0, moveY: -1, jump: false });
    expect(shooter.y).toBeGreaterThan(0);

    // Stagger interrupts active jump-shot immediately
    shooter.staggerRemaining = DEFAULT_SIM_PARAMS.terroristStaggerDurationSec;
    stepSimulation(sim, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(shooter.jumpShotActive).toBe(false);
    expect(shooter.jumpShotTelegraphRemaining).toBe(0);
    expect(shooter.y).toBeCloseTo(0, 6);
  });
});

describe('Terroristas e combate contra IA — fuga tática de granada ativa', () => {
  it('interrompe postura agachada e telegrafia de jump-shot e foge a 100% da velocidade para fora do raio', () => {
    const sim = createSimulation(210, {
      spawnFloor: 0,
      spawnX: 0.8,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    placeTerrorist(t, 0, 1.0, -1, {
      patrolMinX: 0.1,
      patrolMaxX: 2.0,
      pauseRemaining: 0,
      mode: 'chase',
    });
    t.crouching = true;
    t.windingUp = true;
    t.windupRemaining = 0.4;
    t.jumpShotTelegraphRemaining = 0.3;

    // Live grenade on the same floor 0.15 to the left of the terrorist
    spawnGrenade(sim, 'john', 0, 0.85, 0.05, 0, 0, DEFAULT_SIM_PARAMS);

    const startX = t.x;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);

    expect(t.crouching).toBe(false);
    expect(t.windingUp).toBe(false);
    expect(t.jumpShotTelegraphRemaining).toBe(0);
    expect(t.facing).toBe(1); // Facing away from grenade
    expect(t.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed * DEFAULT_SIM_PARAMS.terroristChaseSpeedFactor, 5);
    expect(t.x).toBeGreaterThan(startX);

    // Run until terrorist flees out of terroristGrenadeFleeRange (0.30)
    stepTicks(sim, 25);
    expect(t.x - 0.85).toBeGreaterThan(DEFAULT_SIM_PARAMS.terroristGrenadeFleeRange - 0.02);
  });

  it('não oscila quando encurralado no limite da área de patrulha e ignora granada atrás de obstáculo sólido', () => {
    const sim = createSimulation(211, {
      spawnFloor: 0,
      spawnX: 0.2,
      terroristCount: 2,
      obstacles: [
        { id: 'solid-wall', kind: 'metal_crate', material: 'metal', x: 1.5, y: 0, width: 0.1, height: 0.3 },
      ],
    });
    const cornered = sim.terrorists[0];
    const behindWall = sim.terrorists[1];

    placeTerrorist(cornered, 0, 1.4, -1, {
      patrolMinX: 0.5,
      patrolMaxX: 1.4,
      pauseRemaining: 10,
      mode: 'patrol',
    });
    placeTerrorist(behindWall, 0, 1.72, -1, {
      patrolMinX: 1.65,
      patrolMaxX: 3.0,
      pauseRemaining: 10,
      mode: 'patrol',
    });

    // Grenade between cornered and wall (distance 0.05 to cornered, 0.27 to behindWall but wall blocks!)
    spawnGrenade(sim, 'john', 0, 1.35, 0.05, 0, 0, DEFAULT_SIM_PARAMS);

    const wallStart = behindWall.x;
    stepTicks(sim, 10);

    // Cornered stays clamped cleanly at patrolMaxX with zero velocity (no oscillation)
    expect(cornered.x).toBeCloseTo(1.4, 6);
    expect(cornered.vx).toBe(0);
    // Terrorist behind solid wall does NOT flee
    expect(behindWall.x).toBeCloseTo(wallStart, 6);
  });
});

describe('Abate furtivo pelas costas (takedown silencioso)', () => {
  it('elimina terrorista desprevenido com colete intacto (3/3) sem emitir ruído', () => {
    const sim = createSimulation(301, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 2,
      obstacles: [],
    });
    sim.building.floors[0].glassPatches = [];
    const target = sim.terrorists[0];
    const ally = sim.terrorists[1];

    placeTerrorist(target, 0, 1.06, 1, {
      patrolMinX: 0.5,
      patrolMaxX: 2.0,
      pauseRemaining: 10,
      mode: 'patrol',
      hp: 3,
    });
    target.vest = 3;

    placeTerrorist(ally, 0, 1.35, 1, {
      patrolMinX: 1.1,
      patrolMaxX: 2.5,
      pauseRemaining: 10,
      mode: 'patrol',
      hp: 3,
    });

    sim.john.x = 1.0;
    sim.john.facing = 1;
    sim.john.pistolCooldown = 0;

    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.stealthTargetId).toBe(target.id);

    stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);

    expect(target.alive).toBe(false);
    expect(sim.bullets).toHaveLength(0);

    const vestDrop = sim.events.find((e) => e.type === 'item_drop' && e.kind === 'vest');
    expect(vestDrop).toBeDefined();
    expect(vestDrop && vestDrop.type === 'item_drop' ? vestDrop.durability : 0).toBe(3);
    // Vest stays intact at 3/3 (either on ground or auto-picked up by nearby John)
    const vestOnGround = sim.groundItems.find((item) => item.kind === 'vest');
    expect(vestOnGround ? vestOnGround.durability : sim.john.vest).toBe(3);

    const eventTypes = sim.events.map((e) => e.type);
    const takedownIdx = eventTypes.indexOf('stealth_takedown');
    const deathIdx = eventTypes.indexOf('death');
    expect(takedownIdx).toBeGreaterThanOrEqual(0);
    expect(deathIdx).toBeGreaterThan(takedownIdx);
    expect(eventTypes).not.toContain('noise');
    expect(eventTypes).not.toContain('shot');

    // Nearby ally stays unaware (no turn, no '?')
    expect(ally.facing).toBe(1);
    expect(ally.indicator).toBeNull();
    expect(ally.mode).toBe('patrol');
  });

  it('não permite abate furtivo pela frente, em perseguição, em alerta ou com o John virado ao contrário', () => {
    const sim = createSimulation(302, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    sim.building.floors[0].glassPatches = [];
    const target = sim.terrorists[0];

    // 1. John virado para o lado oposto
    placeTerrorist(target, 0, 1.06, 1, { pauseRemaining: 10, mode: 'patrol' });
    sim.john.x = 1.0;
    sim.john.facing = -1;
    sim.john.pistolCooldown = 0;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.stealthTargetId).toBeNull();

    // 2. Pela frente (terrorista olhando para o John)
    placeTerrorist(target, 0, 1.06, -1, { pauseRemaining: 10, mode: 'patrol' });
    sim.john.facing = 1;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.stealthTargetId).toBeNull();

    // 3. Terrorista em chase
    placeTerrorist(target, 0, 1.06, 1, { pauseRemaining: 10, mode: 'chase' });
    sim.john.facing = 1;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.stealthTargetId).toBeNull();

    // 4. Terrorista fora de chase mas dentro da janela de alerta (alertRemaining > 0)
    placeTerrorist(target, 0, 1.06, 1, { pauseRemaining: 10, mode: 'investigate' });
    target.alertRemaining = 1.0;
    sim.john.facing = 1;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.stealthTargetId).toBeNull();

    // 5. Fora do alcance (> 0.08)
    placeTerrorist(target, 0, 1.1, 1, { pauseRemaining: 10, mode: 'patrol' });
    target.alertRemaining = 0;
    sim.john.x = 1.0;
    sim.john.facing = 1;
    stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.stealthTargetId).toBeNull();

    // Acionar fire quando não elegível dispara pistola normal
    stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(sim.events.map((e) => e.type)).not.toContain('stealth_takedown');
    expect(sim.bullets.length).toBe(1);
    expect(target.alive).toBe(true);
  });
});

describe('Ruído de aterrissagem de salto e aterrissagem amortecida (ticket 23)', () => {
  it('alerta terrorista dentro de 0,35 tela ao aterrissar descalço em pé (e não além), e silencia ao segurar para baixo ou usar tênis', () => {
    const expectedRanges: Array<[NoiseSource, number]> = [
      ['glass_barefoot', 0.6],
      ['glass_sneakers', 0.35],
      ['jump_landing', 0.35],
    ];
    for (const [src, range] of expectedRanges) {
      expect(getHearingRange(src, DEFAULT_SIM_PARAMS)).toBe(range);
    }

    // 1. Barefoot standing jump landing emits jump_landing noise alerting near (0.30) but not far (0.42)
    const sim = createSimulation(401, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 2,
      obstacles: [
        { id: 'sight-blocker', kind: 'metal_crate', material: 'metal', x: 1.15, y: 0, width: 0.08, height: 0.25 },
      ],
    });
    sim.building.floors[0].glassPatches = [];
    sim.john.spawnProtectionRemaining = 0;
    sim.john.sneakers = 0;
    const near = sim.terrorists[0];
    const far = sim.terrorists[1];
    placeTerrorist(near, 0, 1.3, 1, { pauseRemaining: 10, mode: 'patrol', patrolMinX: 1.25, patrolMaxX: 1.9 });
    placeTerrorist(far, 0, 1.42, 1, { pauseRemaining: 10, mode: 'patrol', patrolMinX: 1.3, patrolMaxX: 2.0 });

    const landingNoises: string[] = [];
    stepSimulation(sim, { moveX: 0, moveY: 0, jump: true }, DEFAULT_SIM_PARAMS);
    for (let i = 0; i < 45; i += 1) {
      stepSimulation(sim, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of sim.events) {
        if (ev.type === 'noise') landingNoises.push(ev.source);
      }
      if (sim.john.grounded) break;
    }
    expect(landingNoises).toEqual(['jump_landing']);
    expect(near.indicator).toBe('question');
    expect(near.facing).toBe(-1);
    expect(far.indicator).toBeNull();
    expect(far.facing).toBe(1);

    // 2. Barefoot cushioned landing (holding down at touchdown) is silent and enters crouch immediately
    const cush = createSimulation(402, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    cush.building.floors[0].glassPatches = [];
    cush.john.spawnProtectionRemaining = 0;
    cush.john.sneakers = 0;
    const cushTerr = cush.terrorists[0];
    placeTerrorist(cushTerr, 0, 1.25, 1, { pauseRemaining: 10, mode: 'patrol', patrolMinX: 1.2, patrolMaxX: 1.8 });

    const cushNoises: string[] = [];
    stepSimulation(cush, { moveX: 0, moveY: 0, jump: true }, DEFAULT_SIM_PARAMS);
    for (let i = 0; i < 45; i += 1) {
      stepSimulation(cush, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of cush.events) {
        if (ev.type === 'noise') cushNoises.push(ev.source);
      }
      if (cush.john.grounded) break;
    }
    expect(cushNoises).toEqual([]);
    expect(cush.john.crouching).toBe(true);
    expect(cushTerr.indicator).toBeNull();
    expect(cushTerr.facing).toBe(1);

    // 3. Sneaker standing landing is also completely silent
    const sneak = createSimulation(403, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    sneak.building.floors[0].glassPatches = [];
    sneak.john.spawnProtectionRemaining = 0;
    sneak.john.sneakers = 2;
    const sneakTerr = sneak.terrorists[0];
    placeTerrorist(sneakTerr, 0, 1.25, 1, { pauseRemaining: 10, mode: 'patrol', patrolMinX: 1.2, patrolMaxX: 1.8 });

    const sneakNoises: string[] = [];
    stepSimulation(sneak, { moveX: 0, moveY: 0, jump: true }, DEFAULT_SIM_PARAMS);
    for (let i = 0; i < 45; i += 1) {
      stepSimulation(sneak, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of sneak.events) {
        if (ev.type === 'noise') sneakNoises.push(ev.source);
      }
      if (sneak.john.grounded) break;
    }
    expect(sneakNoises).toEqual([]);
    expect(sneakTerr.indicator).toBeNull();
    expect(sneakTerr.facing).toBe(1);
  });
});
