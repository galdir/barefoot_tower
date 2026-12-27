import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  computeGrenadeVelocity,
  createSimulation,
  detonateExplosion,
  dropEquipmentItem,
  estimateGrenadePowerForDistance,
  getHearingRange,
  isMachineGunInWorld,
  predictGrenadeTrajectory,
  spawnGrenade,
  stepSimulation,
  type PlayerInput,
} from '../src/sim/index.js';

function stepTicks(
  state: ReturnType<typeof createSimulation>,
  ticks: number,
  input: PlayerInput = { moveX: 0, jump: false },
) {
  for (let i = 0; i < ticks; i += 1) {
    stepSimulation(state, input, DEFAULT_SIM_PARAMS);
  }
}

describe('Armas especiais — distribuição inicial, unicidade e coleta manual', () => {
  it('começa com exatamente 1 metralhadora (30 balas) e ~20% de granada nos outros 18 terroristas', () => {
    let totalOthers = 0;
    let totalGrenades = 0;

    for (let seed = 1; seed <= 40; seed += 1) {
      const sim = createSimulation(seed);
      expect(sim.terrorists).toHaveLength(19);
      const mgCarriers = sim.terrorists.filter((t) => t.specialWeapon === 'machine_gun');
      const grenadeCarriers = sim.terrorists.filter((t) => t.specialWeapon === 'grenade');
      const pistolOnly = sim.terrorists.filter((t) => t.specialWeapon === null);

      expect(mgCarriers).toHaveLength(1);
      expect(mgCarriers[0].specialAmmo).toBe(30);
      expect(grenadeCarriers.length + pistolOnly.length).toBe(18);
      for (const g of grenadeCarriers) {
        expect(g.specialAmmo).toBe(1);
      }

      totalOthers += 18;
      totalGrenades += grenadeCarriers.length;
    }

    const grenadeRate = totalGrenades / totalOthers;
    expect(grenadeRate).toBeGreaterThan(0.12);
    expect(grenadeRate).toBeLessThan(0.28);
  });

  it('nunca cria uma segunda metralhadora ao repor terroristas mortos', () => {
    const sim = createSimulation(77);
    // Kill several pistol/grenade terrorists and let them respawn (5 s = 300 ticks)
    const mgId = sim.terrorists.find((t) => t.specialWeapon === 'machine_gun')!.id;
    let killed = 0;
    for (const t of sim.terrorists) {
      if (t.id === mgId) continue;
      if (killed >= 8) break;
      t.alive = false;
      t.respawnRemaining = 5;
      t.specialWeapon = null;
      t.specialAmmo = 0;
      killed += 1;
    }
    stepTicks(sim, 310);

    const mgCount = sim.terrorists.filter((t) => t.specialWeapon === 'machine_gun').length;
    expect(mgCount).toBe(1);
  });

  it('coleta manualmente para cima, troca derrubando a anterior, aplica trava de 0,5 s e prioriza transporte sobreposto', () => {
    const sim = createSimulation(12, {
      spawnFloor: 0,
      spawnX: DEFAULT_SIM_PARAMS.elevatorX,
      terroristCount: 0,
      obstacles: [],
    });

    // Drop a machine gun and a grenade right at the elevator entrance
    dropEquipmentItem(sim, 'machine_gun', 0, DEFAULT_SIM_PARAMS.elevatorX, 24);
    stepTicks(sim, 1);
    expect(sim.john.specialWeapon).toBeNull(); // Never auto-picked
    expect(sim.john.contextualAction).toBe('weapon');

    // Manual strict upward press picks up the machine gun
    stepSimulation(sim, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.specialWeapon).toBe('machine_gun');
    expect(sim.john.specialAmmo).toBe(24);
    expect(sim.john.weaponPickupCooldownRemaining).toBeCloseTo(0.5, 2);
    expect(sim.john.elevatorTrip).toBeNull();

    // Place a grenade at the same elevator spot; while locked (< 0.5 s) cannot pick it up yet
    dropEquipmentItem(sim, 'grenade', 0, DEFAULT_SIM_PARAMS.elevatorX, 1);
    stepTicks(sim, 10, { moveX: 0, moveY: 0, jump: false });
    expect(sim.john.contextualAction).toBe('elevator');

    // Wait past the 0.5 s lock -> weapon priority returns
    stepTicks(sim, 25, { moveX: 0, moveY: 0, jump: false });
    expect(sim.john.contextualAction).toBe('weapon');

    // Swap grenade in -> drops previous machine gun with 24 remaining ammo
    stepSimulation(sim, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.specialWeapon).toBe('grenade');
    expect(sim.john.specialAmmo).toBe(1);
    const droppedMg = sim.groundItems.find((i) => i.kind === 'machine_gun');
    expect(droppedMg).toBeDefined();
    expect(droppedMg!.durability).toBe(24);
    expect(sim.john.preferTransportAfterSwap).toBe(true);

    // Wait past 0.5 s lock while still standing over the dropped weapon at the elevator
    stepTicks(sim, 35, { moveX: 0, moveY: 0, jump: false });
    expect(sim.john.contextualAction).toBe('elevator');

    // Next upward command prioritizes elevator instead of picking the dropped weapon back up
    stepSimulation(sim, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.elevatorTrip?.phase).toBe('selecting');
    expect(sim.john.specialWeapon).toBe('grenade');
  });

  it('mantém metralhadora no chão sem expirar e expira granada avulsa em 30 s sem acumular', () => {
    const sim = createSimulation(9, { spawnFloor: 0, spawnX: 0.2, terroristCount: 0, obstacles: [] });
    dropEquipmentItem(sim, 'machine_gun', 0, 2.0, 17);
    dropEquipmentItem(sim, 'grenade', 0, 2.2, 1);

    // Advance 31 seconds
    stepTicks(sim, 31 * 60);

    const mg = sim.groundItems.find((i) => i.kind === 'machine_gun');
    const grenade = sim.groundItems.find((i) => i.kind === 'grenade');
    expect(mg).toBeDefined();
    expect(mg!.durability).toBe(17);
    expect(grenade).toBeUndefined();
  });
});

describe('Metralhadora única — rajadas horizontais, cadência e reposição em 15 s', () => {
  it('dispara 30 balas em 10 rajadas de 3 estritamente horizontais (0,1 s interno, 0,6 s entre rajadas), sem ricochete e volta para pistola', () => {
    const sim = createSimulation(50, {
      spawnFloor: 0,
      spawnX: 0.5,
      terroristCount: 0,
      obstacles: [{ id: 'metal-wall', kind: 'metal_crate', material: 'metal', x: 1.4, y: 0, width: 0.11, height: 0.115 }],
    });
    sim.john.specialWeapon = 'machine_gun';
    sim.john.specialAmmo = 30;
    sim.john.facing = 1;

    const shotTicks: number[] = [];
    const shotWeapons: string[] = [];
    const noiseSources: string[] = [];

    // Fire 10 bursts of 3 bullets (0.6 s = 36 ticks between burst starts)
    for (let burst = 0; burst < 10; burst += 1) {
      stepSimulation(sim, { moveX: 0, jump: false, fire: true, fireHeld: true }, DEFAULT_SIM_PARAMS);
      for (const ev of sim.events) {
        if (ev.type === 'shot' && ev.ownerId === 'john') {
          shotTicks.push(sim.tick);
          shotWeapons.push(ev.weapon ?? 'pistol');
          expect(ev.angle).toBe(0); // Strictly horizontal right
        }
        if (ev.type === 'noise' && ev.source === 'machine_gun') {
          noiseSources.push(ev.source);
        }
      }
      // Step 36 ticks for the burst + cooldown (holding no fire)
      for (let t = 0; t < 35; t += 1) {
        stepSimulation(sim, { moveX: 0, jump: false, fire: false, fireHeld: false }, DEFAULT_SIM_PARAMS);
        for (const ev of sim.events) {
          if (ev.type === 'shot' && ev.ownerId === 'john') {
            shotTicks.push(sim.tick);
            shotWeapons.push(ev.weapon ?? 'pistol');
            expect(ev.angle).toBe(0);
          }
          if (ev.type === 'noise' && ev.source === 'machine_gun') {
            noiseSources.push(ev.source);
          }
        }
      }
    }

    expect(shotTicks).toHaveLength(30);
    expect(shotWeapons.every((w) => w === 'machine_gun')).toBe(true);
    expect(noiseSources).toHaveLength(30);
    expect(getHearingRange('machine_gun', DEFAULT_SIM_PARAMS)).toBe(1.5);

    // Internal burst spacing = 0.1 s (6 ticks)
    expect((shotTicks[1] - shotTicks[0]) * DEFAULT_SIM_PARAMS.fixedDt).toBeCloseTo(0.1, 2);
    expect((shotTicks[2] - shotTicks[1]) * DEFAULT_SIM_PARAMS.fixedDt).toBeCloseTo(0.1, 2);
    // Burst start spacing = 0.6 s (36 ticks)
    expect((shotTicks[3] - shotTicks[0]) * DEFAULT_SIM_PARAMS.fixedDt).toBeCloseTo(0.6, 2);

    // Returned automatically to pistol and 15 s respawn timer started
    expect(sim.john.specialWeapon).toBeNull();
    expect(sim.john.specialAmmo).toBe(0);
    expect(sim.john.hp).toBe(3); // No self-damage or ricochet
    expect(sim.machineGunRespawnRemaining).toBeGreaterThan(14);
    expect(isMachineGunInWorld(sim)).toBe(false);

    // Next shot fires pistol
    stepSimulation(sim, { moveX: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(sim.events.some((e) => e.type === 'shot' && e.weapon === 'pistol')).toBe(true);
  });

  it('repõe a metralhadora em 15 s com um terrorista elegível (preferindo pistola)', () => {
    const sim = createSimulation(21, { spawnFloor: 0, spawnX: 0.2, terroristCount: 3 });
    for (const t of sim.terrorists) {
      t.specialWeapon = null;
      t.specialAmmo = 0;
    }
    sim.terrorists[0].specialWeapon = 'grenade';
    sim.terrorists[0].specialAmmo = 1;
    sim.machineGunRespawnRemaining = 15.0;

    // At 14.9 s, still not respawned
    stepTicks(sim, 14 * 60 + 54);
    expect(sim.terrorists.some((t) => t.specialWeapon === 'machine_gun')).toBe(false);

    // Past 15 s, respawned onto a pistol-only terrorist with 30 bullets
    stepTicks(sim, 12);
    const carriers = sim.terrorists.filter((t) => t.specialWeapon === 'machine_gun');
    expect(carriers).toHaveLength(1);
    expect(carriers[0].specialAmmo).toBe(30);
    expect(carriers[0].id).not.toBe(sim.terrorists[0].id);
  });

  it('terrorista com metralhadora dispara rajada de 3 com 1,5 s entre inícios', () => {
    const sim = createSimulation(61, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 1,
      obstacles: [],
    });
    const t = sim.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.x = 0.7;
    t.y = 0;
    t.facing = 1;
    t.patrolMinX = 0.7;
    t.patrolMaxX = 0.7;
    t.pauseRemaining = 0;
    t.specialWeapon = 'machine_gun';
    t.specialAmmo = 30;
    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 20;
    sim.john.maxHp = 20;

    const shotTicks: number[] = [];
    for (let i = 0; i < 160; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      for (const ev of sim.events) {
        if (ev.type === 'shot' && ev.ownerId === t.id) {
          shotTicks.push(sim.tick);
        }
      }
      if (shotTicks.length >= 4) break;
    }

    expect(shotTicks.length).toBeGreaterThanOrEqual(4);
    expect((shotTicks[1] - shotTicks[0]) * DEFAULT_SIM_PARAMS.fixedDt).toBeCloseTo(0.1, 2);
    expect((shotTicks[2] - shotTicks[1]) * DEFAULT_SIM_PARAMS.fixedDt).toBeCloseTo(0.1, 2);
    expect((shotTicks[3] - shotTicks[0]) * DEFAULT_SIM_PARAMS.fixedDt).toBeCloseTo(1.5, 1);
  });
});

describe('Granada de combate — carregamento, cancelamento, quique, explosão 3/2/1 e impulso', () => {
  it('faz arremesso médio no toque rápido, carrega progressivamente ao segurar e cancela sem gastar', () => {
    const sim = createSimulation(88, { spawnFloor: 0, spawnX: 0.5, terroristCount: 0, obstacles: [] });
    sim.john.specialWeapon = 'grenade';
    sim.john.specialAmmo = 1;
    sim.john.facing = 1;

    // Hold for 0.6 s to charge, verify power increases and trajectory prediction works
    stepTicks(sim, 36, { moveX: 0, jump: false, fire: false, fireHeld: true });
    expect(sim.john.grenadeCharging).toBe(true);
    expect(sim.john.grenadeChargePower).toBeCloseTo(0.6, 1);

    const vel = computeGrenadeVelocity(sim.john.facing, sim.john.grenadeChargePower, DEFAULT_SIM_PARAMS);
    const pts = predictGrenadeTrajectory(
      sim.john.x,
      sim.john.y + 0.1,
      vel.x,
      vel.y,
      sim.building.floors[0],
      DEFAULT_SIM_PARAMS,
    );
    expect(pts.length).toBeGreaterThan(5);

    // Cancel without spending grenade
    stepSimulation(sim, { moveX: 0, jump: false, fireHeld: true, cancelGrenade: true }, DEFAULT_SIM_PARAMS);
    expect(sim.john.grenadeCharging).toBe(false);
    expect(sim.john.specialWeapon).toBe('grenade');
    expect(sim.john.specialAmmo).toBe(1);
    expect(sim.grenades).toHaveLength(0);

    // Quick tap (1 tick press, then release) => medium throw (power 0.5) and returns to pistol
    stepSimulation(sim, { moveX: 0, jump: false, fire: true, fireHeld: true }, DEFAULT_SIM_PARAMS);
    stepSimulation(sim, { moveX: 0, jump: false, fire: false, fireHeld: false }, DEFAULT_SIM_PARAMS);
    expect(sim.john.specialWeapon).toBeNull();
    expect(sim.grenades).toHaveLength(1);
    const expectedMedVel = computeGrenadeVelocity(1, DEFAULT_SIM_PARAMS.grenadeTapPower, DEFAULT_SIM_PARAMS);
    const throwEv = sim.events.find((e) => e.type === 'grenade_throw');
    expect(throwEv).toBeDefined();
    if (throwEv?.type === 'grenade_throw') {
      expect(throwEv.vx).toBeCloseTo(expectedMedVel.x, 4);
      expect(throwEv.vy).toBeCloseTo(expectedMedVel.y, 4);
    }
  });

  it('atravessa personagens, quica no cenário e explode exatamente após 1,5 s', () => {
    const sim = createSimulation(91, { spawnFloor: 0, spawnX: 0.5, terroristCount: 1, obstacles: [] });
    const t = sim.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.x = 0.72;
    t.y = 0;
    t.hp = 3;
    t.vest = 0;
    t.pauseRemaining = 10;

    spawnGrenade(sim, 'john', 0, 0.5, 0.1, 0.5, 0.35, DEFAULT_SIM_PARAMS);
    let bounced = false;
    let explodedTick = -1;

    for (let i = 0; i < 120; i += 1) {
      stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
      if (sim.events.some((e) => e.type === 'grenade_bounce')) bounced = true;
      if (sim.events.some((e) => e.type === 'explosion')) {
        explodedTick = sim.tick;
        break;
      }
    }

    expect(bounced).toBe(true);
    expect(explodedTick).toBe(90); // Exactly 1.5 s at 60 Hz
    expect(sim.grenades).toHaveLength(0);
  });

  it('calibra alcance pós-quique (p=0 ~0,14, p=0,5 ~0,43, p=1 ~0,84) e precisão de estimateGrenadePowerForDistance', () => {
    const measureLandingDist = (power: number) => {
      const sim = createSimulation(301, { spawnFloor: 0, spawnX: 0.5, terroristCount: 0, obstacles: [] });
      const vel = computeGrenadeVelocity(1, power, DEFAULT_SIM_PARAMS);
      spawnGrenade(
        sim,
        'john',
        0,
        0.5,
        DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
        vel.x,
        vel.y,
        DEFAULT_SIM_PARAMS,
      );
      for (let i = 0; i < 120; i += 1) {
        stepSimulation(sim, { moveX: 0, jump: false }, DEFAULT_SIM_PARAMS);
        const ev = sim.events.find((e) => e.type === 'explosion');
        if (ev && ev.type === 'explosion') {
          return ev.x - 0.5;
        }
      }
      throw new Error('Grenade did not explode');
    };

    expect(DEFAULT_SIM_PARAMS.grenadeFuseSec).toBe(1.5);
    expect(DEFAULT_SIM_PARAMS.explosionRadius).toBe(0.24);
    expect(measureLandingDist(0)).toBeCloseTo(0.138, 2);
    expect(measureLandingDist(0.5)).toBeCloseTo(0.431, 2);
    expect(measureLandingDist(1)).toBeCloseTo(0.835, 2);

    for (let target = 0.16; target <= 0.75 + 1e-6; target += 0.05) {
      const power = estimateGrenadePowerForDistance(target, DEFAULT_SIM_PARAMS);
      const actual = measureLandingDist(power);
      expect(Math.abs(actual - target)).toBeLessThan(0.02);
    }
  });

  it('aplica dano 3/2/1 por terços do raio de 24%, cobertura sólida, dano próprio, fogo amigo e impulso de até 15% (metade com colete)', () => {
    const sim = createSimulation(99, {
      spawnFloor: 0,
      spawnX: 1.0,
      terroristCount: 3,
      obstacles: [{ id: 'cover-crate', kind: 'metal_crate', material: 'metal', x: 1.06, y: 0, width: 0.08, height: 0.16 }],
    });
    sim.john.spawnProtectionRemaining = 0;
    sim.john.hp = 3;
    sim.john.vest = 0;

    const r = DEFAULT_SIM_PARAMS.explosionRadius; // 0.2
    const centerX = 1.0;
    const centerY = DEFAULT_SIM_PARAMS.johnHeight * 0.5;

    // t0: inner third exact boundary (damage 3)
    const t0 = sim.terrorists[0];
    (t0 as { floorIndex: number }).floorIndex = 0;
    t0.x = centerX - r / 3;
    t0.y = 0;
    t0.hp = 5;
    t0.vest = 0;

    // t1: middle third exact boundary (damage 2) WITH vest -> half impulse
    const t1 = sim.terrorists[1];
    (t1 as { floorIndex: number }).floorIndex = 0;
    t1.x = centerX - (2 * r) / 3;
    t1.y = 0;
    t1.hp = 5;
    t1.vest = 3;

    // t2: behind solid metal crate inside radius -> 0 damage (occluded)
    const t2 = sim.terrorists[2];
    (t2 as { floorIndex: number }).floorIndex = 0;
    t2.x = centerX + 0.18;
    t2.y = 0;
    t2.hp = 3;
    t2.vest = 0;

    const t0StartX = t0.x;
    const t1StartX = t1.x;

    detonateExplosion(sim, 0, centerX, centerY, 'john', DEFAULT_SIM_PARAMS);

    // Self-damage included (John is at center => 3 damage)
    expect(sim.john.hp).toBe(0);
    expect(sim.john.alive).toBe(false);

    // t0: inner band => 3 damage, full 15% impulse left
    expect(t0.hp).toBe(2);
    expect(t0StartX - t0.x).toBeCloseTo(0.15, 3);

    // t1: middle band => 2 damage absorbed by vest, HALF impulse (0.10 * 0.5 = 0.05)
    expect(t1.hp).toBe(5);
    expect(t1.vest).toBe(1);
    expect(t1StartX - t1.x).toBeCloseTo(0.05, 3);

    // t2: occluded by solid metal crate => 0 damage
    expect(t2.hp).toBe(3);

    // Explosion noise emitted (2.0 screen widths)
    expect(sim.events.some((e) => e.type === 'noise' && e.source === 'explosion')).toBe(true);
    expect(getHearingRange('explosion', DEFAULT_SIM_PARAMS)).toBe(2.0);
  });

  it('terrorista com granada prioriza arremessar contra John em cima de caixa e volta para pistola', () => {
    const crate = {
      id: 'elev-crate',
      kind: 'metal_crate' as const,
      material: 'metal' as const,
      x: 1.0,
      y: 0,
      width: 0.16,
      height: 0.115,
    };
    const sim = createSimulation(123, {
      spawnFloor: 0,
      spawnX: 1.08,
      terroristCount: 1,
      obstacles: [crate],
    });
    sim.john.y = crate.height;
    sim.john.grounded = true;
    sim.john.standingOnId = crate.id;
    sim.john.spawnProtectionRemaining = 0;

    const t = sim.terrorists[0];
    (t as { floorIndex: number }).floorIndex = 0;
    t.x = 0.6;
    t.y = 0;
    t.facing = 1;
    t.pauseRemaining = 0;
    t.specialWeapon = 'grenade';
    t.specialAmmo = 1;

    stepTicks(sim, 60);

    expect(t.specialWeapon).toBeNull();
    expect(t.specialAmmo).toBe(0);
    expect(sim.grenades.length).toBeGreaterThanOrEqual(1);
  });

  it('detona granada ativa imediatamente quando atingida por bala (no chão e no ar), causando dano em área e quebrando caixa de madeira', () => {
    // 1. Mid-air grenade shot by John's standing shot
    const simAir = createSimulation(140, {
      spawnFloor: 0,
      spawnX: 0.5,
      terroristCount: 1,
      obstacles: [],
    });
    simAir.john.facing = 1;
    const tAir = simAir.terrorists[0];
    (tAir as { floorIndex: number }).floorIndex = 0;
    tAir.x = 0.86;
    tAir.y = 0;
    tAir.hp = 3;
    tAir.vest = 0;
    tAir.pauseRemaining = 10;

    const standingMuzzleY = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction;
    spawnGrenade(simAir, 't-1', 0, 0.65, standingMuzzleY, 0, 0, DEFAULT_SIM_PARAMS);
    tAir.x = 0.68;
    tAir.patrolMinX = 0.68;
    tAir.patrolMaxX = 0.68;

    // Fire John's pistol horizontally toward the grenade
    let explodedAir = false;
    for (let i = 0; i < 20; i += 1) {
      stepSimulation(
        simAir,
        { moveX: 0, jump: false, fire: i === 0 },
        DEFAULT_SIM_PARAMS,
      );
      if (simAir.events.some((e) => e.type === 'explosion')) {
        explodedAir = true;
        break;
      }
    }
    expect(explodedAir).toBe(true);
    expect(simAir.grenades).toHaveLength(0);
    expect(simAir.bullets).toHaveLength(0);
    expect(tAir.alive).toBe(false); // Inner-band blast deals 3 damage

    // 2. Low grenade shot by John's crouched shot, next to a destructible wood crate
    const crate = {
      id: 'wood-boom',
      kind: 'crate' as const,
      material: 'wood' as const,
      x: 0.72,
      y: 0,
      width: DEFAULT_SIM_PARAMS.crateWidth,
      height: DEFAULT_SIM_PARAMS.crateHeight,
      hp: 3,
      maxHp: 3,
    };
    const simGround = createSimulation(141, {
      spawnFloor: 0,
      spawnX: 0.5,
      terroristCount: 0,
      obstacles: [crate],
    });
    simGround.john.facing = 1;
    simGround.john.crouching = true;
    const crouchedMuzzleY =
      DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchedMuzzleHeightFraction;
    spawnGrenade(simGround, 'john', 0, 0.65, crouchedMuzzleY, 0, 0, DEFAULT_SIM_PARAMS);

    let explodedGround = false;
    let crateBroke = false;
    for (let i = 0; i < 20; i += 1) {
      stepSimulation(
        simGround,
        { moveX: 0, moveY: -1, jump: false, fire: i === 0 },
        DEFAULT_SIM_PARAMS,
      );
      if (simGround.events.some((e) => e.type === 'explosion')) explodedGround = true;
      if (simGround.events.some((e) => e.type === 'crate_break' && e.obstacleId === 'wood-boom')) {
        crateBroke = true;
      }
      if (explodedGround) break;
    }
    expect(explodedGround).toBe(true);
    expect(crateBroke).toBe(true);
    expect(simGround.grenades).toHaveLength(0);
    expect(simGround.bullets).toHaveLength(0);
    expect(simGround.building.floors[0].obstacles.find((o) => o.id === 'wood-boom')).toBeUndefined();
  });
});
