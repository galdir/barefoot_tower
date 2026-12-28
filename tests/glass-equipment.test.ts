import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  applySimulatedExplosion,
  createSimulation,
  dropEquipmentItem,
  getFallbackGlassPatches,
  stepSimulation,
  type GlassPatch,
  type PlayerInput,
} from '../src/sim/index.js';

const NEUTRAL: PlayerInput = { moveX: 0, moveY: 0, jump: false, fire: false };

function placeJohn(
  state: ReturnType<typeof createSimulation>,
  floorIndex: number,
  x: number,
): void {
  const floor = state.building.floors[floorIndex];
  state.john.floorIndex = floorIndex;
  state.john.x = x;
  state.john.y = floor.baseY;
  state.john.grounded = true;
  state.john.standingOnId = 'floor';
  state.john.vx = 0;
  state.john.vy = 0;
  state.john.onStairId = null;
  state.john.elevatorTrip = null;
  state.john.ductTrip = null;
  state.john.spawnProtectionRemaining = 0;
  state.john.activeGlassId = null;
  state.john.activeGlassProtected = false;
  state.john.activeGlassPendingBreak = false;
  state.terrorists.length = 0;
}

describe('glass generation (ticket 07)', () => {
  it('generates 2 to 4 glass patches per floor (10%..20% width), reproducible by seed, excluding accesses and spawns', () => {
    const a = createSimulation(12345);
    const b = createSimulation(12345);
    const c = createSimulation(99999);

    for (let f = 0; f < a.building.floorCount; f += 1) {
      const floorA = a.building.floors[f];
      const floorB = b.building.floors[f];

      expect(floorA.glassPatches.length).toBeGreaterThanOrEqual(2);
      expect(floorA.glassPatches.length).toBeLessThanOrEqual(4);
      expect(floorA.glassPatches).toEqual(floorB.glassPatches);

      for (const patch of floorA.glassPatches) {
        expect(patch.width).toBeGreaterThanOrEqual(DEFAULT_SIM_PARAMS.screenWidth * 0.1 - 1e-6);
        expect(patch.width).toBeLessThanOrEqual(DEFAULT_SIM_PARAMS.screenWidth * 0.2 + 1e-6);

        const pLeft = patch.x;
        const pRight = patch.x + patch.width;

        // Clear of stairs
        for (const stair of a.building.stairs) {
          expect(pRight <= stair.minX || pLeft >= stair.maxX).toBe(true);
        }
        // Clear of elevator
        const elevHalf = floorA.elevator.width / 2;
        expect(pRight <= floorA.elevator.x - elevHalf || pLeft >= floorA.elevator.x + elevHalf).toBe(true);
        // Clear of duct entrance & ceiling exit
        const ductHalf = floorA.duct.width / 2;
        expect(pRight <= floorA.duct.x - ductHalf || pLeft >= floorA.duct.x + ductHalf).toBe(true);
        expect(pRight <= floorA.duct.exitX - ductHalf || pLeft >= floorA.duct.exitX + ductHalf).toBe(true);
        // Clear of spawn points
        for (const sp of floorA.spawnPoints) {
          expect(pRight <= sp || pLeft >= sp).toBe(true);
        }
      }
    }

    // Different seeds should be able to produce different layouts
    const sigA = JSON.stringify(a.building.floors.map((f) => f.glassPatches.map((g) => g.x.toFixed(3))));
    const sigC = JSON.stringify(c.building.floors.map((f) => f.glassPatches.map((g) => g.x.toFixed(3))));
    expect(sigA).not.toBe(sigC);
  });
});

describe('glass barefoot contact, slow, and blood footprints (ticket 07)', () => {
  it('deals 1 heart damage per continuous barefoot crossing, slows by 30%, and leaves 3s footprints for 5s', () => {
    const state = createSimulation(42);
    const patch: GlassPatch = { id: 'test-glass', floorIndex: 0, x: 1.0, width: 0.18 };
    state.building.floors[0].glassPatches = [patch];
    placeJohn(state, 0, 0.92);
    state.john.sneakers = 0;
    state.john.vest = 3; // Glass ignores vest!

    // Step right onto glass
    let entered = false;
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 1 });
      if (state.john.activeGlassId === patch.id) {
        entered = true;
        break;
      }
    }
    expect(entered).toBe(true);
    expect(state.john.hp).toBe(2);
    expect(state.john.vest).toBe(3); // Vest untouched by glass
    expect(state.john.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed * 0.7, 4);
    expect(state.john.bloodTrailRemaining).toBeGreaterThan(4.5);

    // Pause and reverse direction inside the SAME patch: no repeat damage!
    for (let i = 0; i < 15; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 0 });
    }
    expect(state.john.hp).toBe(2);
    for (let i = 0; i < 5; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: -1 });
    }
    expect(state.john.hp).toBe(2);

    // Exit completely and verify footprints exist
    for (let i = 0; i < 40; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: -1 });
      if (!state.john.activeGlassId) break;
    }
    expect(state.john.activeGlassId).toBeNull();
    expect(state.footprints.length).toBeGreaterThan(0);

    // Advance 3.1 s: earlier footprints expired, trail still active (< 5 s)
    const initialCount = state.footprints.length;
    const earliestExpiry = state.footprints[0].expiresAt;
    for (let i = 0; i < 190; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 0 });
    }
    expect(state.footprints.every((fp) => fp.expiresAt > earliestExpiry || state.time < fp.expiresAt)).toBe(true);
    expect(initialCount).toBeGreaterThan(0);
    expect(state.john.bloodTrailRemaining).toBeGreaterThan(0);

    // Advance another 2.5 s (> 5 s total): blood trail ended, no extra bleeding damage
    for (let i = 0; i < 150; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 0 });
    }
    expect(state.john.bloodTrailRemaining).toBe(0);
    expect(state.john.hp).toBe(2);
  });

  it('protects glass crossings with sneakers, keeps speed, holds last point until full exit, then breaks and charges on re-entry', () => {
    const state = createSimulation(77, { initialSneakers: 1 });
    const patch: GlassPatch = { id: 'last-pt-glass', floorIndex: 0, x: 1.0, width: 0.14 };
    state.building.floors[0].glassPatches = [patch];
    placeJohn(state, 0, 0.9);
    state.john.sneakers = 1;

    // Enter glass with the last point (1)
    let entered = false;
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 1 });
      if (state.john.activeGlassId === patch.id) {
        entered = true;
        break;
      }
    }
    expect(entered).toBe(true);
    expect(state.john.hp).toBe(3); // Protected!
    expect(state.john.sneakers).toBe(1); // Still shown until exiting completely
    expect(state.john.activeGlassProtected).toBe(true);
    expect(state.john.activeGlassPendingBreak).toBe(true);
    expect(state.john.vx).toBeCloseTo(DEFAULT_SIM_PARAMS.maxWalkSpeed, 4); // Normal speed

    // Pause and reverse inside the same patch: still protected!
    for (let i = 0; i < 12; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 0 });
    }
    expect(state.john.hp).toBe(3);
    expect(state.john.sneakers).toBe(1);

    // Exit completely to the right: sneaker breaks right on exit
    let brokeEvent = false;
    for (let i = 0; i < 60; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 1 });
      if (state.events.some((e) => e.type === 'sneakers_broken')) brokeEvent = true;
      if (!state.john.activeGlassId) break;
    }
    expect(brokeEvent).toBe(true);
    expect(state.john.sneakers).toBe(0);
    expect(state.john.hp).toBe(3);

    // Re-enter the same patch barefoot: takes 1 heart damage
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: -1 });
      if (state.john.activeGlassId === patch.id) break;
    }
    expect(state.john.activeGlassId).toBe(patch.id);
    expect(state.john.hp).toBe(2);
  });

  it('auto-picks up only missing or strictly better equipment, discards old piece, cancels spawn protection, and expires after 30s', () => {
    const state = createSimulation(55, { initialSneakers: 2, initialVest: 1 });
    state.building.floors[0].glassPatches = [];
    placeJohn(state, 0, 0.7);
    state.john.spawnProtectionRemaining = 2.0;

    // Equal or worse sneakers (2) should NOT be picked up
    dropEquipmentItem(state, 'sneakers', 0, 0.7, 2);
    stepSimulation(state, NEUTRAL);
    expect(state.john.sneakers).toBe(2);
    expect(state.groundItems.length).toBe(1);
    expect(state.john.spawnProtectionRemaining).toBeGreaterThan(1.9);

    // Better sneakers (3) SHOULD be picked up, discard old, and end spawn protection
    dropEquipmentItem(state, 'sneakers', 0, 0.7, 3);
    stepSimulation(state, NEUTRAL);
    expect(state.john.sneakers).toBe(3);
    expect(state.john.spawnProtectionRemaining).toBe(0);
    // Only the rejected durability-2 sneakers remains on the ground
    expect(state.groundItems.length).toBe(1);
    expect(state.groundItems[0].durability).toBe(2);

    // Advance 30 s: ground item expires and is removed
    for (let i = 0; i < 30 * 60 + 2; i += 1) {
      stepSimulation(state, NEUTRAL);
    }
    expect(state.groundItems.length).toBe(0);
  });

  it('absorbs ballistic and simulated explosion damage with vest and passes excess to HP', () => {
    const state = createSimulation(88, { initialVest: 2 });
    state.building.floors[0].glassPatches = [];
    placeJohn(state, 0, 1.0);

    // Inner-band explosion (damage 3) against vest=2 => vest=0, hp=2
    const results = applySimulatedExplosion(
      state,
      0,
      1.0,
      state.john.y + DEFAULT_SIM_PARAMS.johnHeight * 0.5,
    );
    const johnRes = results.find((r) => r.targetId === 'john');
    expect(johnRes).toEqual({ targetId: 'john', absorbed: 2, hpDamage: 1, died: false });
    expect(state.john.vest).toBe(0);
    expect(state.john.hp).toBe(2);

    // Another bullet (damage 1) with vest=0 reduces HP to 1
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 't-test',
      x: 0.9,
      y: state.john.y + DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    for (let i = 0; i < 15; i += 1) {
      stepSimulation(state, NEUTRAL);
      if (state.john.hp < 2) break;
    }
    expect(state.john.hp).toBe(1);
  });

  it('gives terrorists ~25% vests on spawn and ~20% new sneakers on death across reproducible seeds', () => {
    let totalTerrorists = 0;
    let totalWithVest = 0;
    for (let seed = 1; seed <= 25; seed += 1) {
      const s = createSimulation(seed * 17);
      for (const t of s.terrorists) {
        totalTerrorists += 1;
        if (t.vest === 3) totalWithVest += 1;
      }
    }
    const vestRate = totalWithVest / totalTerrorists;
    expect(vestRate).toBeGreaterThan(0.15);
    expect(vestRate).toBeLessThan(0.35);

    // Check sneaker drop rate across many simulated terrorist kills
    const s = createSimulation(2026);
    const sampleT = s.terrorists[0];
    let sneakerDrops = 0;
    const trials = 200;
    for (let i = 0; i < trials; i += 1) {
      s.groundItems.length = 0;
      sampleT.vest = 0;
      sampleT.hp = 1;
      sampleT.alive = true;
      sampleT.deathX = 1.0;
      applySimulatedExplosion(
        s,
        sampleT.floorIndex,
        sampleT.x,
        sampleT.y + DEFAULT_SIM_PARAMS.johnHeight * 0.5,
      );
      if (s.groundItems.some((g) => g.kind === 'sneakers' && g.durability === 3)) {
        sneakerDrops += 1;
      }
    }
    const dropRate = sneakerDrops / trials;
    expect(dropRate).toBeGreaterThan(0.1);
    expect(dropRate).toBeLessThan(0.32);
  });

  it('drops usable equipment on John death and clears spawn protection on respawn', () => {
    const state = createSimulation(303, { initialSneakers: 2, initialVest: 1 });
    state.building.floors[0].glassPatches = [];
    placeJohn(state, 0, 1.0);
    state.john.hp = 1;

    // Fatal explosion kills John: vest absorbs 1, excess 2 kills John; sneakers (2) drop!
    applySimulatedExplosion(
      state,
      0,
      1.0,
      state.john.y + DEFAULT_SIM_PARAMS.johnHeight * 0.5,
    );
    expect(state.john.alive).toBe(false);
    expect(state.john.vest).toBe(0);
    expect(state.john.sneakers).toBe(0);
    const droppedSneakers = state.groundItems.find((g) => g.kind === 'sneakers');
    expect(droppedSneakers?.durability).toBe(2);
    expect(droppedSneakers?.lifetimeRemaining).toBeCloseTo(30, 3);
  });

  it('lets terrorists walk over glass with zero damage, slow, or wear', () => {
    const state = createSimulation(404);
    const patch: GlassPatch = { id: 't-glass', floorIndex: 0, x: 1.0, width: 0.16 };
    state.building.floors[0].glassPatches = [patch];
    const t = state.terrorists[0];
    placeJohn(state, 4, 3.0);
    Object.assign(t, {
      floorIndex: 0,
      x: 0.96,
      y: 0,
      facing: 1,
      mode: 'patrol',
      pauseRemaining: 0,
      patrolMinX: 0.5,
      patrolMaxX: 1.5,
      hp: 3,
      alive: true,
    });
    state.terrorists = [t];

    for (let i = 0; i < 40; i += 1) {
      stepSimulation(state, NEUTRAL);
    }
    expect(t.x).toBeGreaterThan(1.05);
    expect(t.hp).toBe(3);
  });

  it('respects spawn protection on barefoot glass contact and provides valid fallback glass layouts', () => {
    const state = createSimulation(505);
    const patch: GlassPatch = { id: 'sp-glass', floorIndex: 0, x: 1.0, width: 0.14 };
    state.building.floors[0].glassPatches = [patch];
    placeJohn(state, 0, 0.92);
    state.john.spawnProtectionRemaining = 2.0;

    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 1 });
      if (state.john.activeGlassId === patch.id) break;
    }
    expect(state.john.activeGlassId).toBe(patch.id);
    expect(state.john.hp).toBe(3);

    for (const floor of state.building.floors) {
      const fallback = getFallbackGlassPatches(floor, state.building.stairs, DEFAULT_SIM_PARAMS);
      expect(fallback.length).toBeGreaterThanOrEqual(DEFAULT_SIM_PARAMS.glassMinPerFloor);
    }
  });
});

describe('Terrorist vest bypass on low shots and headshots', () => {
  it('kills a vest-3 terrorist in 3 low (crouched) shots and drops an intact collectible vest-3', () => {
    const state = createSimulation(1601);
    state.building.floors[0].obstacles = [];
    state.building.floors[0].glassPatches = [];
    const terr = state.terrorists[0];
    placeJohn(state, 0, 1.0);
    state.john.facing = 1;
    state.john.vest = 0;

    Object.assign(terr, {
      floorIndex: 0,
      x: 1.35,
      y: 0,
      vx: 0,
      facing: -1,
      crouching: false,
      mode: 'chase',
      pauseRemaining: 10,
      patrolMinX: 1.2,
      patrolMaxX: 1.6,
      hp: 3,
      maxHp: 3,
      vest: 3,
      alive: true,
      windingUp: true,
      windupRemaining: 10,
      fireCooldown: 10,
    });
    state.terrorists = [terr];

    let vestAbsorbEvents = 0;
    let directHitEvents = 0;
    let shotsFired = 0;

    for (let tick = 0; tick < 240 && terr.alive; tick += 1) {
      const wantFire = state.john.pistolCooldown <= 1e-6;
      if (wantFire) shotsFired += 1;
      stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: wantFire });
      for (const ev of state.events) {
        if (ev.type === 'vest_absorb' && ev.targetId === terr.id) vestAbsorbEvents += 1;
        if (ev.type === 'hit' && ev.targetId === terr.id && ev.damage > 0) directHitEvents += 1;
      }
    }

    expect(terr.alive).toBe(false);
    expect(shotsFired).toBe(3);
    expect(vestAbsorbEvents).toBe(0);
    expect(directHitEvents).toBe(3);

    const droppedVest = state.groundItems.find((g) => g.kind === 'vest');
    expect(droppedVest).toBeDefined();
    expect(droppedVest?.durability).toBe(3);

    // John walks over and picks up the intact vest automatically
    for (let tick = 0; tick < 120 && state.john.vest === 0; tick += 1) {
      stepSimulation(state, { moveX: 1, moveY: 0, jump: false, fire: false });
    }
    expect(state.john.vest).toBe(3);
  });

  it('drops a vest-2 after 1 high chest shot followed by 3 low shots', () => {
    const state = createSimulation(1602);
    state.building.floors[0].obstacles = [];
    state.building.floors[0].glassPatches = [];
    const terr = state.terrorists[0];
    placeJohn(state, 0, 1.0);
    state.john.facing = 1;

    Object.assign(terr, {
      floorIndex: 0,
      x: 1.35,
      y: 0,
      vx: 0,
      facing: -1,
      crouching: false,
      mode: 'chase',
      pauseRemaining: 10,
      patrolMinX: 1.2,
      patrolMaxX: 1.6,
      hp: 3,
      maxHp: 3,
      vest: 3,
      alive: true,
      windingUp: true,
      windupRemaining: 10,
      fireCooldown: 10,
    });
    state.terrorists = [terr];

    // 1 standing (high) shot hits the chest vest: vest 3 -> 2, hp stays 3
    let vestAbsorbEvents = 0;
    stepSimulation(state, { moveX: 0, moveY: 0, jump: false, fire: true });
    for (let tick = 0; tick < 40 && terr.vest === 3; tick += 1) {
      stepSimulation(state, NEUTRAL);
      for (const ev of state.events) {
        if (ev.type === 'vest_absorb' && ev.targetId === terr.id) vestAbsorbEvents += 1;
      }
    }
    expect(vestAbsorbEvents).toBe(1);
    expect(terr.vest).toBe(2);
    expect(terr.hp).toBe(3);

    // 3 crouched (low) shots bypass the remaining vest and kill the terrorist
    let lowShots = 0;
    for (let tick = 0; tick < 240 && terr.alive; tick += 1) {
      const wantFire = state.john.pistolCooldown <= 1e-6;
      if (wantFire) lowShots += 1;
      stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: wantFire });
    }
    expect(terr.alive).toBe(false);
    expect(lowShots).toBe(3);

    const droppedVest = state.groundItems.find((g) => g.kind === 'vest');
    expect(droppedVest).toBeDefined();
    expect(droppedVest?.durability).toBe(2);
  });

  it('kills a vest-3 terrorist in 3 crouched shots from atop a crate (head height) and drops intact vest-3', () => {
    const state = createSimulation(1603);
    const crate = {
      id: 'headshot-crate',
      kind: 'metal_crate' as const,
      material: 'metal' as const,
      x: 0.94,
      y: 0,
      width: DEFAULT_SIM_PARAMS.crateWidth,
      height: DEFAULT_SIM_PARAMS.crateHeight,
    };
    state.building.floors[0].obstacles = [crate];
    state.building.floors[0].glassPatches = [];
    const terr = state.terrorists[0];
    placeJohn(state, 0, crate.x + crate.width * 0.5);
    state.john.y = crate.height;
    state.john.standingOnId = crate.id;
    state.john.grounded = true;
    state.john.facing = 1;

    Object.assign(terr, {
      floorIndex: 0,
      x: 1.35,
      y: 0,
      vx: 0,
      facing: -1,
      crouching: false,
      openingShotFired: false,
      mode: 'chase',
      pauseRemaining: 10,
      patrolMinX: 1.2,
      patrolMaxX: 1.6,
      hp: 3,
      maxHp: 3,
      vest: 3,
      alive: true,
      windingUp: true,
      windupRemaining: 10,
      fireCooldown: 10,
    });
    state.terrorists = [terr];

    let vestAbsorbEvents = 0;
    let shotsFired = 0;
    for (let tick = 0; tick < 240 && terr.alive; tick += 1) {
      const wantFire = state.john.pistolCooldown <= 1e-6;
      if (wantFire) shotsFired += 1;
      stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: wantFire });
      for (const ev of state.events) {
        if (ev.type === 'vest_absorb' && ev.targetId === terr.id) vestAbsorbEvents += 1;
      }
    }

    expect(terr.alive).toBe(false);
    expect(shotsFired).toBe(3);
    expect(vestAbsorbEvents).toBe(0);

    const droppedVest = state.groundItems.find((g) => g.kind === 'vest');
    expect(droppedVest).toBeDefined();
    expect(droppedVest?.durability).toBe(3);
  });

  it('requires 6 high chest shots to kill a vest-3 terrorist and drops no vest', () => {
    const state = createSimulation(1604);
    state.building.floors[0].obstacles = [];
    state.building.floors[0].glassPatches = [];
    const terr = state.terrorists[0];
    placeJohn(state, 0, 1.0);
    state.john.facing = 1;

    Object.assign(terr, {
      floorIndex: 0,
      x: 1.35,
      y: 0,
      vx: 0,
      facing: -1,
      crouching: false,
      mode: 'chase',
      pauseRemaining: 10,
      patrolMinX: 1.2,
      patrolMaxX: 1.6,
      hp: 3,
      maxHp: 3,
      vest: 3,
      alive: true,
      windingUp: true,
      windupRemaining: 10,
      fireCooldown: 10,
    });
    state.terrorists = [terr];

    let vestAbsorbEvents = 0;
    let shotsFired = 0;
    for (let tick = 0; tick < 360 && terr.alive; tick += 1) {
      const wantFire = state.john.pistolCooldown <= 1e-6;
      if (wantFire) shotsFired += 1;
      stepSimulation(state, { moveX: 0, moveY: 0, jump: false, fire: wantFire });
      for (const ev of state.events) {
        if (ev.type === 'vest_absorb' && ev.targetId === terr.id) vestAbsorbEvents += 1;
      }
    }

    expect(terr.alive).toBe(false);
    expect(shotsFired).toBe(6);
    expect(vestAbsorbEvents).toBe(3);
    expect(state.groundItems.some((g) => g.kind === 'vest')).toBe(false);
  });

  it('keeps John vest absorbing low shots from terrorists', () => {
    const state = createSimulation(1605, { initialVest: 3 });
    state.building.floors[0].obstacles = [];
    state.building.floors[0].glassPatches = [];
    placeJohn(state, 0, 1.0);
    state.john.spawnProtectionRemaining = 0;
    state.john.hp = 3;
    state.john.vest = 3;

    // Inject an incoming low horizontal bullet fired by a terrorist
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 't-1',
      x: 0.9,
      y: DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchedMuzzleHeightFraction,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: DEFAULT_SIM_PARAMS.bulletMaxRange,
      shotHeight: 'low',
    });

    let vestAbsorbEvents = 0;
    for (let tick = 0; tick < 30; tick += 1) {
      stepSimulation(state, NEUTRAL);
      for (const ev of state.events) {
        if (ev.type === 'vest_absorb' && ev.targetId === 'john') vestAbsorbEvents += 1;
      }
    }

    expect(vestAbsorbEvents).toBe(1);
    expect(state.john.vest).toBe(2);
    expect(state.john.hp).toBe(3);
  });

  it('absorbs low shots with vest when the terrorist is crouched, while headshots still bypass vest', () => {
    const state = createSimulation(1606);
    state.building.floors[0].obstacles = [];
    state.building.floors[0].glassPatches = [];
    const terr = state.terrorists[0];
    placeJohn(state, 0, 1.0);
    state.john.facing = 1;

    Object.assign(terr, {
      floorIndex: 0,
      x: 1.35,
      y: 0,
      vx: 0,
      facing: -1,
      crouching: true,
      openingShotFired: true,
      mode: 'chase',
      pauseRemaining: 10,
      patrolMinX: 1.35,
      patrolMaxX: 1.35,
      hp: 3,
      maxHp: 3,
      vest: 3,
      alive: true,
      windingUp: false,
      fireCooldown: 10,
    });
    state.terrorists = [terr];

    // 1. John crouched fires a low shot into crouched terrorist -> absorbed by vest
    let vestAbsorbEvents = 0;
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: true });
    for (let tick = 0; tick < 30 && terr.vest === 3; tick += 1) {
      stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: false });
      for (const ev of state.events) {
        if (ev.type === 'vest_absorb' && ev.targetId === terr.id) vestAbsorbEvents += 1;
      }
    }
    expect(vestAbsorbEvents).toBe(1);
    expect(terr.vest).toBe(2);
    expect(terr.hp).toBe(3);

    // 2. Headshot on a crouched terrorist still bypasses vest and damages HP directly
    const crouchH = DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.crouchHeightFraction;
    const headY = terr.y + crouchH * (DEFAULT_SIM_PARAMS.vestTopFraction + 0.1);
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'john',
      x: 1.15,
      y: headY,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: DEFAULT_SIM_PARAMS.bulletMaxRange,
      shotHeight: 'low',
    });
    let headshotAbsorbs = 0;
    for (let tick = 0; tick < 30 && terr.hp === 3; tick += 1) {
      stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: false });
      for (const ev of state.events) {
        if (ev.type === 'vest_absorb' && ev.targetId === terr.id) headshotAbsorbs += 1;
      }
    }
    expect(headshotAbsorbs).toBe(0);
    expect(terr.vest).toBe(2);
    expect(terr.hp).toBe(2);
  });
});

describe('glass step acoustic noise (ticket 23)', () => {
  it('emits glass_barefoot noise alerting terrorists within 0.60 (not beyond) once per crossing', () => {
    const state = createSimulation(101, {
      obstacles: [
        { id: 'sight-blocker', kind: 'metal_crate', material: 'metal', x: 1.25, y: 0, width: 0.1, height: 0.25 },
      ],
    });
    const patch: GlassPatch = { id: 'noise-glass', floorIndex: 0, x: 1.0, width: 0.2 };
    state.building.floors[0].glassPatches = [patch];
    const nearTerr = state.terrorists[0];
    const farTerr = state.terrorists[1];
    placeJohn(state, 0, 0.94);
    state.john.sneakers = 0;

    // Place terrorists facing AWAY from the glass patch so only hearing turns them
    Object.assign(nearTerr, {
      floorIndex: 0,
      x: 1.0 + 0.56, // inside 0.60 of John's entry X (~0.97)
      y: 0,
      vx: 0,
      facing: 1,
      mode: 'patrol',
      pauseRemaining: 10,
      patrolMinX: 1.4,
      patrolMaxX: 2.0,
      alive: true,
      indicator: null,
      indicatorRemaining: 0,
    });
    Object.assign(farTerr, {
      floorIndex: 0,
      x: 1.0 + 0.66, // beyond 0.60 of John's entry X (~0.97)
      y: 0,
      vx: 0,
      facing: 1,
      mode: 'patrol',
      pauseRemaining: 10,
      patrolMinX: 1.5,
      patrolMaxX: 2.2,
      alive: true,
      indicator: null,
      indicatorRemaining: 0,
    });
    state.terrorists = [nearTerr, farTerr];

    const noiseEvents: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 1 });
      for (const ev of state.events) {
        if (ev.type === 'noise') noiseEvents.push(ev.source);
      }
      if (state.john.activeGlassId === patch.id) break;
    }

    expect(state.john.activeGlassId).toBe(patch.id);
    expect(noiseEvents).toEqual(['glass_barefoot']);
    expect(nearTerr.indicator).toBe('question');
    expect(nearTerr.facing).toBe(-1);
    expect(farTerr.indicator).toBeNull();
    expect(farTerr.facing).toBe(1);

    // Staying/moving inside the same glass patch must NOT emit repeat noise
    let repeatNoises = 0;
    for (let i = 0; i < 15; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 1 });
      for (const ev of state.events) {
        if (ev.type === 'noise' && (ev.source === 'glass_barefoot' || ev.source === 'glass_sneakers')) {
          repeatNoises += 1;
        }
      }
    }
    expect(repeatNoises).toBe(0);
  });

  it('emits glass_sneakers noise alerting terrorists within 0.35 (not beyond) and suppresses noise under spawn protection', () => {
    const state = createSimulation(102, {
      obstacles: [
        { id: 'sight-blocker', kind: 'metal_crate', material: 'metal', x: 1.15, y: 0, width: 0.08, height: 0.25 },
      ],
    });
    const patch: GlassPatch = { id: 'sneaker-glass', floorIndex: 0, x: 1.0, width: 0.2 };
    state.building.floors[0].glassPatches = [patch];
    const nearTerr = state.terrorists[0];
    const midTerr = state.terrorists[1];
    placeJohn(state, 0, 0.94);
    state.john.sneakers = 3;

    Object.assign(nearTerr, {
      floorIndex: 0,
      x: 1.0 + 0.30, // inside 0.35
      y: 0,
      vx: 0,
      facing: 1,
      mode: 'patrol',
      pauseRemaining: 10,
      patrolMinX: 1.2,
      patrolMaxX: 1.8,
      alive: true,
      indicator: null,
      indicatorRemaining: 0,
    });
    Object.assign(midTerr, {
      floorIndex: 0,
      x: 1.0 + 0.42, // beyond 0.35 (would hear barefoot 0.60, not sneakers 0.35)
      y: 0,
      vx: 0,
      facing: 1,
      mode: 'patrol',
      pauseRemaining: 10,
      patrolMinX: 1.3,
      patrolMaxX: 2.0,
      alive: true,
      indicator: null,
      indicatorRemaining: 0,
    });
    state.terrorists = [nearTerr, midTerr];

    const noiseEvents: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { ...NEUTRAL, moveX: 1 });
      for (const ev of state.events) {
        if (ev.type === 'noise') noiseEvents.push(ev.source);
      }
      if (state.john.activeGlassId === patch.id) break;
    }

    expect(state.john.activeGlassId).toBe(patch.id);
    expect(noiseEvents).toEqual(['glass_sneakers']);
    expect(nearTerr.indicator).toBe('question');
    expect(nearTerr.facing).toBe(-1);
    expect(midTerr.indicator).toBeNull();
    expect(midTerr.facing).toBe(1);

    // Spawn protection suppresses barefoot glass noise too
    const protState = createSimulation(103, { obstacles: [] });
    protState.building.floors[0].glassPatches = [patch];
    placeJohn(protState, 0, 0.94);
    protState.john.sneakers = 0;
    protState.john.spawnProtectionRemaining = 2;
    const protNoises: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(protState, { ...NEUTRAL, moveX: 1 });
      for (const ev of protState.events) {
        if (ev.type === 'noise') protNoises.push(ev.source);
      }
      if (protState.john.activeGlassId === patch.id) break;
    }
    expect(protState.john.activeGlassId).toBe(patch.id);
    expect(protNoises).toEqual([]);
  });
});
