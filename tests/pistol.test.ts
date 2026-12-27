import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  computePistolTrajectory,
  createSimulation,
  stepSimulation,
  type Obstacle,
} from '../src/sim/index.js';

function stepTicks(
  state: ReturnType<typeof createSimulation>,
  ticks: number,
  input: Parameters<typeof stepSimulation>[1] = { moveX: 0, jump: false },
) {
  for (let i = 0; i < ticks; i += 1) {
    stepSimulation(state, input, DEFAULT_SIM_PARAMS);
  }
}

describe('Pistola, ricochete e sobrevivência — trajetória', () => {
  it('reflete uma vez no teto, chão, parede, metal ou porta fechada e respeita o alcance de 1,5 tela', () => {
    const state = createSimulation(1, {
      ...DEFAULT_SIM_PARAMS,
      corridorWidth: 4,
      floorHeight: 0.42,
      obstacles: [],
    });

    // Horizontal shot right from x=0.5 reaches maxRange=1.5 at x=2.0 with no reflection
    const straight = computePistolTrajectory(
      0.5,
      0.1,
      1,
      0,
      state.corridor,
      DEFAULT_SIM_PARAMS.bulletMaxRange,
    );
    expect(straight.points).toHaveLength(2);
    expect(straight.points[1].x).toBeCloseTo(2.0, 5);
    expect(straight.points[1].y).toBeCloseTo(0.1, 5);
    expect(straight.endReason).toBe('range');

    // Angled shot up-right hits ceiling (y=0.42), reflects once downward, finishes at total length 1.5
    const angle = Math.PI / 4;
    const bounce = computePistolTrajectory(
      0.5,
      0.1,
      Math.cos(angle),
      Math.sin(angle),
      state.corridor,
      DEFAULT_SIM_PARAMS.bulletMaxRange,
    );
    expect(bounce.points).toHaveLength(3);
    expect(bounce.reflection).not.toBeNull();
    expect(bounce.reflection?.material).toBe('ceiling');
    expect(bounce.points[1].y).toBeCloseTo(0.42, 5);
    // Total polyline length should equal 1.5 (stopped on second bounce or at range)
    const seg1 = Math.hypot(
      bounce.points[1].x - bounce.points[0].x,
      bounce.points[1].y - bounce.points[0].y,
    );
    const seg2 = Math.hypot(
      bounce.points[2].x - bounce.points[1].x,
      bounce.points[2].y - bounce.points[1].y,
    );
    expect(seg1 + seg2).toBeLessThanOrEqual(DEFAULT_SIM_PARAMS.bulletMaxRange + 1e-6);
    expect(bounce.points[2].y).toBeLessThan(bounce.points[1].y);

    // Metal crate and closed door both reflect
    const reflectiveObstacles: Obstacle[] = [
      { id: 'm1', kind: 'metal_crate', material: 'metal', x: 1.0, y: 0, width: 0.12, height: 0.25 },
      { id: 'd1', kind: 'closed_door', material: 'closed_door', x: 2.0, y: 0, width: 0.08, height: 0.35 },
    ];
    const metalSim = createSimulation(2, {
      ...DEFAULT_SIM_PARAMS,
      obstacles: reflectiveObstacles,
    });
    const metalShot = computePistolTrajectory(
      0.5,
      0.1,
      1,
      0,
      metalSim.corridor,
      DEFAULT_SIM_PARAMS.bulletMaxRange,
    );
    expect(metalShot.reflection?.material).toBe('metal');
    expect(metalShot.points[1].x).toBeCloseTo(1.0, 5);
    expect(metalShot.points[2].x).toBeCloseTo(0.0, 5);

    const doorShot = computePistolTrajectory(
      1.5,
      0.1,
      1,
      0,
      metalSim.corridor,
      DEFAULT_SIM_PARAMS.bulletMaxRange,
    );
    expect(doorShot.reflection?.material).toBe('closed_door');
    expect(doorShot.points[1].x).toBeCloseTo(2.0, 5);
    expect(doorShot.points[2].x).toBeLessThan(2.0);
  });

  it('absorve o tiro na madeira sem refletir', () => {
    const woodSim = createSimulation(3, {
      ...DEFAULT_SIM_PARAMS,
      obstacles: [
        { id: 'w-desk', kind: 'desk', material: 'wood', x: 1.0, y: 0, width: 0.2, height: 0.2 },
      ],
    });
    const shot = computePistolTrajectory(
      0.5,
      0.1,
      1,
      0,
      woodSim.corridor,
      DEFAULT_SIM_PARAMS.bulletMaxRange,
    );
    expect(shot.reflection).toBeNull();
    expect(shot.endReason).toBe('absorbed');
    expect(shot.points).toHaveLength(2);
    expect(shot.points[1].x).toBeCloseTo(1.0, 5);
  });
});

describe('Pistola, ricochete e sobrevivência — combate', () => {
  it('respeita o intervalo mínimo de 0,5 s, permite mirar sem reduzir caminhada e preserva o pulo', () => {
    const state = createSimulation(10, { ...DEFAULT_SIM_PARAMS, spawnX: 0.5, obstacles: [] });
    const startX = state.john.x;

    // Walk right + aim + jump simultaneously for 36 ticks (0.6 s)
    for (let i = 0; i < 36; i += 1) {
      stepSimulation(
        state,
        { moveX: 1, jump: i === 0, aimActive: true, aimAngle: Math.PI / 6 },
        DEFAULT_SIM_PARAMS,
      );
    }
    expect(state.john.x - startX).toBeCloseTo(DEFAULT_SIM_PARAMS.screenWidth * 0.3, 4);
    expect(state.john.grounded).toBe(true);
    expect(state.john.aiming).toBe(true);

    // First fire succeeds and cancels spawn protection
    stepSimulation(
      state,
      { moveX: 0, jump: false, fire: true, aimAngle: 0 },
      DEFAULT_SIM_PARAMS,
    );
    expect(state.bullets).toHaveLength(1);
    expect(state.john.spawnProtectionRemaining).toBe(0);
    expect(state.john.pistolCooldown).toBeCloseTo(0.5, 5);

    // Trying to fire at tick +29 (0.4833 s) is ignored
    stepTicks(state, 28);
    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: 0 }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);

    // At tick +30 (0.5 s exactly) firing works again
    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: 0 }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(2);
  });

  it('cancela a mira sem disparar e sem cancelar a proteção ao nascer', () => {
    const state = createSimulation(11, { ...DEFAULT_SIM_PARAMS, spawnX: 0.5, obstacles: [] });
    const initialProtection = state.john.spawnProtectionRemaining;
    expect(initialProtection).toBeCloseTo(2.0, 5);

    stepSimulation(
      state,
      { moveX: 0, jump: false, aimActive: true, aimAngle: 0 },
      DEFAULT_SIM_PARAMS,
    );
    expect(state.john.aiming).toBe(true);

    stepSimulation(
      state,
      { moveX: 0, jump: false, aimCancel: true, fire: true, aimAngle: 0 },
      DEFAULT_SIM_PARAMS,
    );
    expect(state.john.aiming).toBe(false);
    expect(state.bullets).toHaveLength(0);
    expect(state.john.spawnProtectionRemaining).toBeGreaterThan(1.9);
  });

  it('dispara balas que percorrem 1 tela em 0,6 s e expiram ao atingir 1,5 tela', () => {
    const state = createSimulation(12, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.2,
      obstacles: [],
      terroristCount: 0,
    });
    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: 0 }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);
    const startX = state.bullets[0].x;

    // 36 ticks = 0.6 s => +1.0 screen width
    stepTicks(state, 36);
    expect(state.bullets).toHaveLength(1);
    expect(state.bullets[0].x - startX).toBeCloseTo(1.0, 3);

    // After another 18 ticks (total 0.9 s = 1.5 screen widths), bullet expires
    stepTicks(state, 18);
    expect(state.bullets).toHaveLength(0);
  });

  it('absorve a bala na madeira e impede ricochete', () => {
    const state = createSimulation(13, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.4,
      obstacles: [
        { id: 'wood-crate', kind: 'crate', material: 'wood', x: 0.7, y: 0, width: 0.12, height: 0.2 },
      ],
    });
    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: 0 }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 30);
    expect(state.bullets).toHaveLength(0);
    expect(state.john.hp).toBe(3);
  });

  it('só causa dano ao próprio John após ricochete, permite esquiva com salto e mata em 3 acertos', () => {
    const state = createSimulation(14, { ...DEFAULT_SIM_PARAMS, spawnX: 0.25, obstacles: [] });
    // Aim directly at left wall (PI) — bullet reflects right straight back at John!
    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: Math.PI }, DEFAULT_SIM_PARAMS);
    expect(state.john.hp).toBe(3); // not hurt on spawn

    // Step until bullet hits left wall and comes back (distance ~0.5 => ~0.3s = 18 ticks)
    stepTicks(state, 30);
    expect(state.john.hp).toBe(2);
    expect(state.bullets).toHaveLength(0); // terminated on hit

    // Dodge the returning bullet by jumping!
    stepTicks(state, 10);
    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: Math.PI }, DEFAULT_SIM_PARAMS);
    // Jump right before bullet returns (~tick 12 after firing)
    stepTicks(state, 8);
    stepSimulation(state, { moveX: 0, jump: true }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 30);
    expect(state.john.hp).toBe(2); // dodged!

    // Wait for cooldown and take 2 more self-hits to die (hp 2 -> 1 -> 0)
    stepTicks(state, 20);
    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: Math.PI }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 35);
    expect(state.john.hp).toBe(1);

    stepSimulation(state, { moveX: 0, jump: false, fire: true, aimAngle: Math.PI }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 35);
    expect(state.john.hp).toBe(0);
    expect(state.john.alive).toBe(false);
    expect(state.john.respawnRemaining).toBeGreaterThan(2.5);
  });

  it('mantém projéteis ativos após a morte do autor, renasce em 3 s com 2 s de proteção cancelada ao atacar', () => {
    const sim = createSimulation(16, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.25,
      obstacles: [],
      terroristCount: 0,
    });
    sim.john.hp = 1;
    sim.john.spawnProtectionRemaining = 0;

    // Shoot far right (bullet 1 lives for 0.9 s = 54 ticks)
    stepSimulation(sim, { moveX: 0, jump: false, fire: true, aimAngle: 0 }, DEFAULT_SIM_PARAMS);
    stepTicks(sim, 30); // cooldown elapsed, bullet 1 still active (24 ticks left)

    // Shoot lethal wall bounce left and pinpoint the exact death tick
    stepSimulation(sim, { moveX: 0, jump: false, fire: true, aimAngle: Math.PI }, DEFAULT_SIM_PARAMS);
    let diedAtTick: number | null = null;
    for (let i = 1; i <= 40; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      if (sim.events.some((ev) => ev.type === 'death')) {
        diedAtTick = sim.tick;
        break;
      }
    }
    expect(diedAtTick).not.toBeNull();
    expect(sim.john.alive).toBe(false);
    // Bullet 1 is still active right after John's death
    expect(sim.bullets.length).toBeGreaterThanOrEqual(1);

    // At 179 ticks after death (2.983 s) John must still be dead
    stepTicks(sim, 179);
    expect(sim.john.alive).toBe(false);
    expect(sim.john.respawnRemaining).toBeGreaterThan(0);

    // At 180 ticks after death (3.000 s) John respawns alive with full HP and 2 s protection
    stepTicks(sim, 1);
    expect(sim.john.alive).toBe(true);
    expect(sim.john.hp).toBe(3);
    expect(sim.john.spawnProtectionRemaining).toBeCloseTo(2.0, 5);

    // Firing right after respawn cancels respawn protection immediately
    stepSimulation(sim, { moveX: 0, jump: false, fire: true, aimAngle: 0 }, DEFAULT_SIM_PARAMS);
    expect(sim.john.spawnProtectionRemaining).toBe(0);

    // Exact 2 s protection expiry boundary when not attacking (119 ticks > 0, 120 ticks === 0)
    const protSim = createSimulation(17, { ...DEFAULT_SIM_PARAMS, spawnX: 0.25, obstacles: [] });
    stepTicks(protSim, 119);
    expect(protSim.john.spawnProtectionRemaining).toBeGreaterThan(0);
    stepTicks(protSim, 1);
    expect(protSim.john.spawnProtectionRemaining).toBe(0);
  });

  it('protege contra dano próprio enquanto proteção ao nascer estiver ativa', () => {
    const state = createSimulation(18, { ...DEFAULT_SIM_PARAMS, spawnX: 0.25, obstacles: [] });
    // Artificially fire a bullet already belonging to John without cancelling protection (simulating an external/post-respawn bullet)
    state.bullets.push({
      id: 1,
      ownerId: 'john',
      x: state.john.x - 0.01,
      y: state.john.y + DEFAULT_SIM_PARAMS.johnHeight * 0.6,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.0,
      bouncesRemaining: 0,
      hasReflected: true,
    });
    expect(state.john.spawnProtectionRemaining).toBeGreaterThan(0);
    stepSimulation(state, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.hp).toBe(3);
    expect(state.bullets).toHaveLength(0);
  });
});
