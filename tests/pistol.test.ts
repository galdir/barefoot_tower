import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  createSimulation,
  getMuzzlePosition,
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

describe('Pistola horizontal, agachar e cobertura (ADR 0003)', () => {
  it('dispara balas estritamente horizontais que percorrem 1 tela em 0,6 s e expiram em 1,5 tela', () => {
    const state = createSimulation(12, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.2,
      obstacles: [],
      terroristCount: 0,
    });
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);
    const bullet = state.bullets[0];
    expect(bullet.vy).toBe(0);
    expect(bullet.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.bulletSpeed, 6);
    expect(bullet.shotHeight).toBe('high');
    const startX = bullet.x;

    // 36 ticks = 0.6 s => +1.0 screen width
    stepTicks(state, 36);
    expect(state.bullets).toHaveLength(1);
    expect(state.bullets[0].x - startX).toBeCloseTo(1.0, 3);
    expect(state.bullets[0].y).toBeCloseTo(bullet.y, 6);

    // After another 18 ticks (total 0.9 s = 1.5 screen widths), bullet expires
    stepTicks(state, 18);
    expect(state.bullets).toHaveLength(0);
  });

  it('absorve balas em paredes, metal, porta fechada e madeira sem ricochete nem dano próprio', () => {
    const obstacles: Obstacle[] = [
      { id: 'm1', kind: 'metal_crate', material: 'metal', x: 0.8, y: 0, width: 0.12, height: 0.25 },
      { id: 'd1', kind: 'closed_door', material: 'closed_door', x: 1.4, y: 0, width: 0.08, height: 0.35 },
    ];
    const state = createSimulation(2, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.4,
      obstacles,
      terroristCount: 0,
    });
    state.john.spawnProtectionRemaining = 0;

    // Fire right into metal crate: absorbed with no bounce and no self-damage
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 30);
    expect(state.bullets).toHaveLength(0);
    expect(state.john.hp).toBe(3);

    // Turn left and fire directly into left wall: absorbed with no bounce and no self-damage
    state.john.x = 0.25;
    stepSimulation(state, { moveX: -1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 30);
    expect(state.bullets).toHaveLength(0);
    expect(state.john.hp).toBe(3);

    // Fire right into closed door: absorbed
    state.john.x = 1.1;
    stepSimulation(state, { moveX: 1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 30);
    expect(state.bullets).toHaveLength(0);
    expect(state.john.hp).toBe(3);
  });

  it('respeita o intervalo mínimo de 0,30 s, permite atirar andando e no ar durante o salto', () => {
    const state = createSimulation(10, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.5,
      obstacles: [],
      terroristCount: 0,
    });
    const startX = state.john.x;

    // Walk right + jump + fire mid-air
    stepSimulation(state, { moveX: 1, jump: true }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 10, { moveX: 1, jump: false });
    expect(state.john.grounded).toBe(false);
    const airborneY = state.john.y;
    expect(airborneY).toBeGreaterThan(0);

    stepSimulation(state, { moveX: 1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);
    expect(state.bullets[0].shotHeight).toBe('high');
    expect(state.bullets[0].y).toBeCloseTo(
      state.john.y + DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      4,
    );
    expect(state.bullets[0].vy).toBe(0);
    expect(state.john.spawnProtectionRemaining).toBe(0);
    expect(state.john.pistolCooldown).toBeCloseTo(0.3, 5);
    expect(state.john.x).toBeGreaterThan(startX);

    // After 16 idle ticks + 1 fire tick (total 17 ticks = 0.2833 s < 0.30 s), still on cooldown (buffered)
    stepTicks(state, 16);
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);

    // On tick +18 (0.30 s exactly), cooldown reaches 0 and buffered shot fires automatically
    stepSimulation(state, { moveX: 0, jump: false, fire: false }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(2);
  });

  it('aplica cooldown de 0,42 s agachado e 0,30 s em pé, preservando shot buffer de 0,08 s', () => {
    const state = createSimulation(14, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.5,
      obstacles: [],
      terroristCount: 0,
    });
    expect(DEFAULT_SIM_PARAMS.pistolCrouchedCooldownSec).toBe(0.42);

    // Crouch and fire shot #1 -> cooldown 0.42 s (~25.2 ticks, so fires on tick 26)
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(true);
    expect(state.bullets).toHaveLength(1);
    expect(state.john.pistolCooldown).toBeCloseTo(0.42, 5);

    // At 0.30 s (18 ticks), still on cooldown (must NOT fire yet)
    stepTicks(state, 18, { moveX: 0, moveY: -1, jump: false, fire: false });
    expect(state.john.pistolCooldown).toBeGreaterThan(0.1);
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);

    // At 0.383 s (23 ticks total), remaining = 0.0367 s <= 0.08 s buffer -> queue shot #2
    stepTicks(state, 4, { moveX: 0, moveY: -1, jump: false, fire: false });
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);
    expect(state.john.pistolBufferRemaining).toBeCloseTo(DEFAULT_SIM_PARAMS.pistolBufferSec, 5);

    // Advance 3 ticks (total 26 ticks = 0.433 s >= 0.42 s): buffered shot fires automatically
    stepTicks(state, 3, { moveX: 0, moveY: -1, jump: false, fire: false });
    expect(state.bullets).toHaveLength(2);
    expect(state.bullets[1].shotHeight).toBe('low');

    // Standing shot still uses 0.30 s cooldown
    stepTicks(state, 30, { moveX: 0, moveY: 0, jump: false, fire: false });
    stepSimulation(state, { moveX: 0, moveY: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(false);
    expect(state.john.pistolCooldown).toBeCloseTo(0.3, 5);
  });

  it('enfileira disparo no shot buffer de 0,08 s e descarta intenção ao morrer ou entrar em transporte', () => {
    const state = createSimulation(11, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.5,
      obstacles: [],
      terroristCount: 0,
    });
    expect(DEFAULT_SIM_PARAMS.pistolBufferSec).toBe(0.08);

    // Fire shot #1 (cooldown = 0.30 s = 18 ticks)
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);

    // Wait 14 ticks (remaining = 4/60 = 0.0667 s <= 0.08 s buffer)
    stepTicks(state, 13);
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);
    expect(state.john.pistolBufferRemaining).toBeCloseTo(DEFAULT_SIM_PARAMS.pistolBufferSec, 5);

    // Release fire and step until cooldown reaches 0: shot #2 fires automatically!
    stepTicks(state, 4, { moveX: 0, jump: false, fire: false });
    expect(state.bullets).toHaveLength(2);
    expect(state.john.pistolBufferRemaining).toBe(0);

    // Outside buffer window (remaining = 0.20 s > 0.08 s): queued input expires before cooldown finishes
    stepTicks(state, 5, { moveX: 0, jump: false, fire: false });
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 15, { moveX: 0, jump: false, fire: false });
    expect(state.bullets).toHaveLength(2);

    // Discard on death: fire, buffer near end, kill John => buffer cleared
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(3);
    stepTicks(state, 14);
    stepSimulation(state, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.john.pistolBufferRemaining).toBeGreaterThan(0);
    state.john.hp = 1;
    state.john.spawnProtectionRemaining = 0;
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.01,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.0,
      shotHeight: 'high',
    });
    stepSimulation(state, { moveX: 0, jump: false, fire: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.alive).toBe(false);
    expect(state.john.pistolBufferRemaining).toBe(0);

    // Discard on blocked transport (duct entry)
    const ductSim = createSimulation(13, {
      ...DEFAULT_SIM_PARAMS,
      spawnFloor: 0,
      spawnX: DEFAULT_SIM_PARAMS.ductLeftX,
      obstacles: [],
      terroristCount: 0,
    });
    stepSimulation(ductSim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(ductSim.bullets).toHaveLength(1);
    stepTicks(ductSim, 14);
    stepSimulation(ductSim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(ductSim.john.pistolBufferRemaining).toBeGreaterThan(0);
    stepSimulation(ductSim, { moveX: 0, moveY: 1, jump: false, fire: false }, DEFAULT_SIM_PARAMS);
    expect(ductSim.john.ductTrip).not.toBeNull();
    expect(ductSim.john.pistolBufferRemaining).toBe(0);
  });

  it('agacha com moveY deliberado para baixo (40% da velocidade), levanta imediatamente ao soltar, dispara tiro baixo e desvia de tiro alto no aberto', () => {
    const state = createSimulation(15, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.8,
      obstacles: [],
      terroristCount: 0,
    });
    state.john.spawnProtectionRemaining = 0;

    // Diagonal down-right input while walking must NOT freeze John into a crouch
    stepSimulation(state, { moveX: 0.9, moveY: -0.25, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(false);
    expect(state.john.vx).toBeGreaterThan(0);

    // Hold down + right: John crouches and moves slowly at 40% of maxWalkSpeed, updating facing
    state.john.x = 0.8;
    stepTicks(state, 10, { moveX: 0.5, moveY: -1, jump: false });
    expect(state.john.crouching).toBe(true);
    expect(state.john.vx).toBeCloseTo(
      0.5 * DEFAULT_SIM_PARAMS.maxWalkSpeed * DEFAULT_SIM_PARAMS.crouchWalkSpeedFactor,
      5,
    );
    expect(state.john.x).toBeGreaterThan(0.8);

    // Firing while crouched creates a low horizontal shot at leg height
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.bullets).toHaveLength(1);
    const lowShot = state.bullets[0];
    expect(lowShot.shotHeight).toBe('low');
    expect(lowShot.vy).toBe(0);
    expect(lowShot.y).toBeCloseTo(getMuzzlePosition(state.john, DEFAULT_SIM_PARAMS).y, 6);
    expect(lowShot.y).toBeLessThan(DEFAULT_SIM_PARAMS.deskHeight);

    // Incoming high shot in the open corridor passes harmlessly OVER crouched John
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.15,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepTicks(state, 15, { moveX: 0, moveY: -1, jump: false });
    expect(state.john.hp).toBe(3);

    // Releasing down stands John up immediately; an incoming high shot now hits him
    stepSimulation(state, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(false);
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.1,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepTicks(state, 10, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.hp).toBe(2);
  });

  it('diferencia cobertura: mesa bloqueia tiro baixo e deixa tiro alto passar; caixa bloqueia ambos', () => {
    const deskX = 1.0;
    const crateX = 2.0;
    const state = createSimulation(20, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.6,
      obstacles: [
        {
          id: 'desk-1',
          kind: 'desk',
          material: 'wood',
          x: deskX,
          y: 0,
          width: DEFAULT_SIM_PARAMS.deskWidth,
          height: DEFAULT_SIM_PARAMS.deskHeight,
        },
        {
          id: 'crate-1',
          kind: 'crate',
          material: 'wood',
          x: crateX,
          y: 0,
          width: DEFAULT_SIM_PARAMS.crateWidth,
          height: DEFAULT_SIM_PARAMS.crateHeight,
        },
      ],
      terroristCount: 0,
    });

    const highY = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction;
    const lowY = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchedMuzzleHeightFraction;

    // 1. Low shot stops at the desk
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: 0.8,
      y: lowY,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'low',
    });
    stepTicks(state, 20);
    expect(state.bullets).toHaveLength(0);

    // 2. High shot passes OVER the desk and stops at the crate
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: 0.8,
      y: highY,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepTicks(state, 25); // past desk (x=1.22), before crate (x=2.0)
    expect(state.bullets).toHaveLength(1);
    expect(state.bullets[0].x).toBeGreaterThan(deskX + DEFAULT_SIM_PARAMS.deskWidth);
    stepTicks(state, 30); // hits crate and disappears
    expect(state.bullets).toHaveLength(0);

    // 3. Low shot directly at the crate also stops at the crate
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: 1.7,
      y: lowY,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'low',
    });
    stepTicks(state, 20);
    expect(state.bullets).toHaveLength(0);
  });

  it('calibra crateHeight em 0,115: bloqueia tiro alto do chão mas permite tiro agachado de cima da caixa acertar terrorista em pé', () => {
    expect(DEFAULT_SIM_PARAMS.crateHeight).toBe(0.115);

    const crateX = 1.0;
    const state = createSimulation(22, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: crateX + DEFAULT_SIM_PARAMS.crateWidth / 2,
      obstacles: [
        {
          id: 'metal-1',
          kind: 'metal_crate',
          material: 'metal',
          x: crateX,
          y: 0,
          width: DEFAULT_SIM_PARAMS.crateWidth,
          height: DEFAULT_SIM_PARAMS.crateHeight,
        },
      ],
      terroristCount: 1,
    });
    const t = state.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.y = 0;
    t.x = 1.45;
    t.facing = -1;
    t.patrolMinX = 1.45;
    t.patrolMaxX = 1.45;
    t.pauseRemaining = 10;
    t.vest = 0;
    t.hp = 3;

    // 1. Standing high shot (0.1088) and crouched low shot (0.04) from the ground are both blocked by the 0.115 crate
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: 0.7,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepTicks(state, 20);
    expect(state.bullets).toHaveLength(0);

    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: 0.7,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchedMuzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'low',
    });
    stepTicks(state, 20);
    expect(state.bullets).toHaveLength(0);

    // 2. John crouched on top of the crate fires at 0.115 + 0.04 = 0.155, hitting standing terrorist (0.16)
    state.john.x = crateX + DEFAULT_SIM_PARAMS.crateWidth / 2;
    state.john.y = DEFAULT_SIM_PARAMS.crateHeight;
    state.john.grounded = true;
    state.john.standingOnId = 'metal-1';
    state.john.facing = 1;
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.john.crouching).toBe(true);
    expect(state.bullets).toHaveLength(1);
    expect(state.bullets[0].shotHeight).toBe('low');
    expect(state.bullets[0].y).toBeCloseTo(0.155, 5);
    expect(state.bullets[0].y).toBeGreaterThan(DEFAULT_SIM_PARAMS.crateHeight);
    expect(state.bullets[0].y).toBeLessThan(DEFAULT_SIM_PARAMS.johnHeight);

    stepTicks(state, 25, { moveX: 0, moveY: -1, jump: false });
    expect(t.hp).toBe(2);
  });

  it('permite desviar de tiro baixo com um salto', () => {
    const state = createSimulation(21, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.8,
      obstacles: [],
      terroristCount: 0,
    });
    state.john.spawnProtectionRemaining = 0;

    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: 0.55,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchedMuzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'low',
    });

    stepSimulation(state, { moveX: 0, jump: true }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 25);
    expect(state.john.hp).toBe(3);
  });

  it('mantém projéteis ativos após a morte, renasce em 3 s com 2 s de proteção cancelada ao atacar', () => {
    const sim = createSimulation(16, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.5,
      obstacles: [],
      terroristCount: 0,
    });
    sim.john.hp = 1;
    sim.john.spawnProtectionRemaining = 0;

    // John fires right (bullet lives for 0.9 s = 54 ticks)
    stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(sim.bullets).toHaveLength(1);

    // Enemy bullet kills John
    sim.bullets.push({
      id: sim.nextBulletId++,
      ownerId: 'enemy',
      x: sim.john.x - 0.05,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepTicks(sim, 5);
    expect(sim.john.alive).toBe(false);
    // John's bullet is still active after his death
    expect(sim.bullets.length).toBeGreaterThanOrEqual(1);

    // At 179 ticks after death (2.983 s) John must still be dead
    stepTicks(sim, 174);
    expect(sim.john.alive).toBe(false);
    expect(sim.john.respawnRemaining).toBeGreaterThan(0);

    // Wait exact remaining tick (death was on tick 3, so find respawn boundary cleanly)
    let respawned = false;
    for (let i = 0; i < 6; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      if (sim.john.alive) {
        respawned = true;
        break;
      }
    }
    expect(respawned).toBe(true);
    expect(sim.john.hp).toBe(3);
    expect(sim.john.spawnProtectionRemaining).toBeCloseTo(2.0, 5);

    // Firing right after respawn cancels respawn protection immediately
    stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(sim.john.spawnProtectionRemaining).toBe(0);

    // Exact 2 s protection expiry boundary when not attacking (119 ticks > 0, 120 ticks === 0)
    const protSim = createSimulation(17, { ...DEFAULT_SIM_PARAMS, spawnX: 0.25, obstacles: [] });
    stepTicks(protSim, 119);
    expect(protSim.john.spawnProtectionRemaining).toBeGreaterThan(0);
    stepTicks(protSim, 1);
    expect(protSim.john.spawnProtectionRemaining).toBe(0);
  });

  it('protege contra balas inimigas enquanto proteção ao nascer estiver ativa', () => {
    const state = createSimulation(18, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.25,
      obstacles: [],
      terroristCount: 0,
    });
    state.bullets.push({
      id: 1,
      ownerId: 'enemy',
      x: state.john.x - 0.01,
      y: state.john.y + DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.0,
      shotHeight: 'high',
    });
    expect(state.john.spawnProtectionRemaining).toBeGreaterThan(0);
    stepSimulation(state, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.hp).toBe(3);
    expect(state.bullets).toHaveLength(0);
  });
});
