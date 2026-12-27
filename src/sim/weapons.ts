import { DEFAULT_SIM_PARAMS, type SimParams } from './params.js';
import { raycastCorridor } from './geometry.js';
import {
  applyBallisticOrExplosiveDamage,
  dropJohnEquipment,
  dropTerroristEquipment,
} from './equipment.js';
import { damageCrateObstacle, decrementTimer, emitNoise, TIMER_EPS } from './terrorists.js';
import type {
  Facing,
  FloorState,
  GrenadeState,
  SimState,
  Vec2,
} from './types.js';

const EPS = 1e-6;

/**
 * Returns the initial grenade throw velocity vector for a given facing direction
 * and normalized charge power in `[0, 1]`.
 */
export function computeGrenadeVelocity(
  facing: Facing,
  power: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): Vec2 {
  const p = Number.isFinite(power) ? Math.max(0, Math.min(1, power)) : params.grenadeTapPower;
  const speedX =
    params.grenadeMinThrowSpeedX +
    (params.grenadeMaxThrowSpeedX - params.grenadeMinThrowSpeedX) * p;
  const speedY =
    params.grenadeMinThrowSpeedY +
    (params.grenadeMaxThrowSpeedY - params.grenadeMinThrowSpeedY) * p;
  return {
    x: facing * speedX,
    y: speedY,
  };
}

/**
 * Simulates the final horizontal post-bounce travel distance of a grenade thrown
 * on an unobstructed flat floor for a normalized charge power in `[0, 1]`.
 */
function simulateFlatGrenadeDistance(power: number, params: SimParams): number {
  const vel = computeGrenadeVelocity(1, power, params);
  const startX = 0.5;
  const body = {
    x: startX,
    y: params.johnHeight * params.muzzleHeightFraction,
    vx: vel.x,
    vy: vel.y,
  };
  const flatFloor = {
    baseY: 0,
    width: params.corridorWidth,
    height: params.floorHeight,
    obstacles: [],
  };
  const dt = params.fixedDt;
  const steps = Math.max(1, Math.round(params.grenadeFuseSec / dt));
  for (let i = 0; i < steps; i += 1) {
    advanceGrenadeBody(body, dt, flatFloor, params);
  }
  return body.x - startX;
}

/**
 * Computes the normalized throw power `[0, 1]` that best lands a grenade near `targetDist`
 * horizontally when thrown by a terrorist or test helper.
 */
export function estimateGrenadePowerForDistance(
  targetDist: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): number {
  const clamped = Math.max(0.1, Math.min(params.terroristGrenadeMaxRange, targetDist));
  let lo = 0;
  let hi = 1;
  let bestP = params.grenadeTapPower;
  let bestErr = Infinity;

  for (let i = 0; i < 12; i += 1) {
    const mid = (lo + hi) * 0.5;
    const dist = simulateFlatGrenadeDistance(mid, params);
    const err = Math.abs(dist - clamped);
    if (err < bestErr) {
      bestErr = err;
      bestP = mid;
    }
    if (dist < clamped) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return Math.max(0, Math.min(1, bestP));
}

/**
 * Advances a grenade-like position by `dt` against the floor, ceiling, walls,
 * and solid obstacles (ignores characters). Returns whether a bounce occurred.
 */
function advanceGrenadeBody(
  body: { x: number; y: number; vx: number; vy: number },
  dt: number,
  floor: Pick<FloorState, 'baseY' | 'height' | 'width' | 'obstacles'>,
  params: SimParams,
): boolean {
  let bounced = false;
  const minY = floor.baseY + 0.008;
  const maxY = floor.baseY + floor.height - 0.008;
  const minX = 0.01;
  const maxX = floor.width - 0.01;

  // Vertical integration with gravity
  const prevY = body.y;
  body.vy -= params.grenadeGravity * dt;
  let nextY = prevY + body.vy * dt;

  // Horizontal integration
  const prevX = body.x;
  let nextX = prevX + body.vx * dt;

  // Bounce off corridor left/right walls
  if (nextX <= minX) {
    nextX = minX;
    body.vx = Math.abs(body.vx) * params.grenadeBounceRestitutionX;
    bounced = true;
  } else if (nextX >= maxX) {
    nextX = maxX;
    body.vx = -Math.abs(body.vx) * params.grenadeBounceRestitutionX;
    bounced = true;
  }

  // Bounce off solid obstacles (desks, crates, metal crates, closed doors)
  for (const obs of floor.obstacles) {
    const insideX = nextX > obs.x - EPS && nextX < obs.x + obs.width + EPS;
    const insideY = nextY > obs.y - EPS && nextY < obs.y + obs.height + EPS;
    if (!insideX || !insideY) continue;

    // Determine entry face from previous position
    const wasAbove = prevY >= obs.y + obs.height - EPS;
    const wasBelow = prevY <= obs.y + EPS;
    const wasLeft = prevX <= obs.x + EPS;
    const wasRight = prevX >= obs.x + obs.width - EPS;

    if (wasAbove && body.vy <= 0) {
      nextY = obs.y + obs.height + 0.002;
      if (Math.abs(body.vy) > 0.05) {
        body.vy = -body.vy * params.grenadeBounceRestitutionY;
        body.vx *= params.grenadeBounceFrictionX;
        bounced = true;
      } else {
        body.vy = 0;
        body.vx *= params.grenadeBounceFrictionX;
      }
    } else if (wasBelow && body.vy > 0) {
      nextY = obs.y - 0.002;
      body.vy = -body.vy * params.grenadeBounceRestitutionY;
      bounced = true;
    } else if (wasLeft && body.vx > 0) {
      nextX = obs.x - 0.002;
      body.vx = -body.vx * params.grenadeBounceRestitutionX;
      bounced = true;
    } else if (wasRight && body.vx < 0) {
      nextX = obs.x + obs.width + 0.002;
      body.vx = -body.vx * params.grenadeBounceRestitutionX;
      bounced = true;
    } else {
      // Fallback: push upward onto surface
      nextY = obs.y + obs.height + 0.002;
      body.vy = Math.abs(body.vy) * params.grenadeBounceRestitutionY;
      bounced = true;
    }
  }

  // Bounce off floor slab
  if (nextY <= minY) {
    nextY = minY;
    if (Math.abs(body.vy) > 0.06) {
      body.vy = Math.abs(body.vy) * params.grenadeBounceRestitutionY;
      body.vx *= params.grenadeBounceFrictionX;
      bounced = true;
    } else {
      body.vy = 0;
      body.vx *= 0.85;
      if (Math.abs(body.vx) < 0.01) body.vx = 0;
    }
  } else if (nextY >= maxY) {
    nextY = maxY;
    body.vy = -Math.abs(body.vy) * params.grenadeBounceRestitutionY;
    bounced = true;
  }

  body.x = nextX;
  body.y = nextY;
  return bounced;
}

/**
 * Predicts the parabolic trajectory points of a grenade against the floor geometry
 * (ignoring characters) for the dotted aiming preview.
 */
export function predictGrenadeTrajectory(
  startX: number,
  startY: number,
  vx: number,
  vy: number,
  floor: FloorState,
  params: SimParams = DEFAULT_SIM_PARAMS,
  maxTime: number = params.grenadeFuseSec,
  sampleStepCount: number = 22,
): Vec2[] {
  const points: Vec2[] = [{ x: startX, y: startY }];
  const body = { x: startX, y: startY, vx, vy };
  const simDt = params.fixedDt;
  const totalSteps = Math.max(1, Math.round(maxTime / simDt));
  const recordEvery = Math.max(1, Math.floor(totalSteps / sampleStepCount));

  for (let i = 1; i <= totalSteps; i += 1) {
    advanceGrenadeBody(body, simDt, floor, params);
    if (i % recordEvery === 0 || i === totalSteps) {
      points.push({ x: body.x, y: body.y });
    }
  }
  return points;
}

/**
 * Spawns a live combat grenade into `state.grenades` and emits `grenade_throw`.
 */
export function spawnGrenade(
  state: SimState,
  ownerId: string,
  floorIndex: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): GrenadeState {
  const grenade: GrenadeState = {
    id: state.nextGrenadeId++,
    ownerId,
    floorIndex,
    x,
    y,
    vx,
    vy,
    fuseRemaining: params.grenadeFuseSec,
  };
  state.grenades.push(grenade);
  state.events.push({
    type: 'grenade_throw',
    ownerId,
    grenadeId: grenade.id,
    x,
    y,
    vx,
    vy,
  });
  return grenade;
}

/**
 * Applies a horizontal knockback displacement away from an explosion center,
 * clamped by corridor walls and floor-level obstacles.
 */
function applyHorizontalKnockback(
  entity: { x: number; y: number },
  centerX: number,
  impulseDistance: number,
  floor: FloorState,
  params: SimParams,
): void {
  if (impulseDistance <= EPS) return;
  const halfW = params.johnWidth / 2;
  const dir = entity.x >= centerX ? 1 : -1;
  let targetX = entity.x + dir * impulseDistance;

  // Clamp against solid floor-level obstacles along the push path
  for (const obs of floor.obstacles) {
    if (entity.y >= obs.y + obs.height - EPS) continue;
    if (dir > 0 && entity.x + halfW <= obs.x + EPS && targetX + halfW > obs.x) {
      targetX = obs.x - halfW;
    } else if (
      dir < 0 &&
      entity.x - halfW >= obs.x + obs.width - EPS &&
      targetX - halfW < obs.x + obs.width
    ) {
      targetX = obs.x + obs.width + halfW;
    }
  }

  entity.x = Math.max(halfW, Math.min(floor.width - halfW, targetX));
}

/**
 * Detonates a grenade (or generic explosion) at `(centerX, centerY)` on `floorIndex`:
 * - Radius = 20% of screenWidth (3 equal bands: 3 / 2 / 1 damage; boundaries belong to inner band)
 * - Solid obstacles occlude blast damage
 * - Damages destructible wood crates (`kind === 'crate'`)
 * - Includes self-damage and friendly fire
 * - Applies horizontal knockback impulse up to 15% of screenWidth, halved if the target had vest before impact
 * - Emits `explosion` event and `explosion` noise (2.0 screen widths on same floor)
 */
export function detonateExplosion(
  state: SimState,
  floorIndex: number,
  centerX: number,
  centerY: number,
  ownerId: string,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const floor = state.building.floors[floorIndex];
  if (!floor) return;

  const radius = params.explosionRadius;
  const corridor = {
    width: floor.width,
    floorHeight: floor.height,
    baseY: floor.baseY,
    obstacles: floor.obstacles,
  };

  state.events.push({
    type: 'explosion',
    ownerId,
    floorIndex,
    x: centerX,
    y: centerY,
    radius,
  });
  emitNoise(state, 'explosion', floorIndex, centerX);

  const computeBandDamage = (dist: number): number => {
    if (dist > radius + EPS) return 0;
    const third = radius / 3;
    if (dist <= third + EPS) return 3;
    if (dist <= 2 * third + EPS) return 2;
    return 1;
  };

  const isOccluded = (tx: number, ty: number): boolean => {
    const dx = tx - centerX;
    const dy = ty - centerY;
    const dist = Math.hypot(dx, dy);
    if (dist <= EPS) return false;
    const hit = raycastCorridor(centerX, centerY, dx / dist, dy / dist, dist, corridor);
    return hit !== null && hit.distance < dist - params.johnWidth * 0.4;
  };

  const { john } = state;
  if (john.alive && john.floorIndex === floorIndex) {
    const targetY = john.y + params.johnHeight * 0.5;
    const dist = Math.hypot(john.x - centerX, targetY - centerY);
    const dmg = computeBandDamage(dist);
    if (dmg > 0 && !isOccluded(john.x, targetY)) {
      const protectedNow = john.spawnProtectionRemaining > TIMER_EPS || Boolean(john.ductTrip);
      const hadVestBefore = john.vest > 0;
      const res = applyBallisticOrExplosiveDamage(
        state,
        'john',
        dmg,
        john.x,
        targetY,
        ownerId,
        params,
        protectedNow,
      );
      if (!protectedNow) {
        const rawImpulse = params.explosionMaxImpulse * (dmg / 3);
        const impulse = hadVestBefore ? rawImpulse * 0.5 : rawImpulse;
        applyHorizontalKnockback(john, centerX, impulse, floor, params);
      }
      if (res.died && john.alive) {
        john.alive = false;
        john.crouching = false;
        john.vx = 0;
        john.vy = 0;
        john.grenadeCharging = false;
        john.grenadeChargeElapsed = 0;
        john.grenadeChargePower = 0;
        john.respawnRemaining = params.respawnDelaySec;
        john.deathX = john.x;
        john.deathY = john.y;
        dropJohnEquipment(state, params);
        state.events.push({ type: 'death', targetId: 'john', x: john.x, y: john.y });
      }
    }
  }

  for (const terr of state.terrorists) {
    if (!terr.alive || terr.floorIndex !== floorIndex) continue;
    const targetY = terr.y + params.johnHeight * 0.5;
    const dist = Math.hypot(terr.x - centerX, targetY - centerY);
    const dmg = computeBandDamage(dist);
    if (dmg > 0 && !isOccluded(terr.x, targetY)) {
      const hadVestBefore = terr.vest > 0;
      const res = applyBallisticOrExplosiveDamage(
        state,
        terr,
        dmg,
        terr.x,
        targetY,
        ownerId,
        params,
        false,
      );
      const rawImpulse = params.explosionMaxImpulse * (dmg / 3);
      const impulse = hadVestBefore ? rawImpulse * 0.5 : rawImpulse;
      applyHorizontalKnockback(terr, centerX, impulse, floor, params);
      if (res.died && terr.alive) {
        terr.alive = false;
        terr.vx = 0;
        terr.windingUp = false;
        terr.respawnRemaining = params.terroristRespawnDelaySec;
        terr.deathX = terr.x;
        terr.deathY = terr.y;
        dropTerroristEquipment(state, terr, params);
        state.events.push({ type: 'death', targetId: terr.id, x: terr.x, y: terr.y });
      }
    }
  }

  // Damage destructible wood crates within blast radius (ignoring self-occlusion)
  const crateHits: Array<{ id: string; dmg: number; hitX: number; hitY: number }> = [];
  for (const obs of floor.obstacles) {
    if (obs.kind !== 'crate') continue;
    const closestX = Math.max(obs.x, Math.min(centerX, obs.x + obs.width));
    const closestY = Math.max(obs.y, Math.min(centerY, obs.y + obs.height));
    const dx = closestX - centerX;
    const dy = closestY - centerY;
    const dist = Math.hypot(dx, dy);
    const dmg = computeBandDamage(dist);
    if (dmg <= 0) continue;
    let occluded = false;
    if (dist > EPS) {
      const hit = raycastCorridor(centerX, centerY, dx / dist, dy / dist, dist, corridor);
      occluded = hit !== null && hit.surfaceId !== obs.id && hit.distance < dist - EPS;
    }
    if (!occluded) {
      crateHits.push({ id: obs.id, dmg, hitX: closestX, hitY: closestY });
    }
  }
  for (const ch of crateHits) {
    damageCrateObstacle(state, floorIndex, ch.id, ch.dmg, ch.hitX, ch.hitY, params);
  }
}

/**
 * Advances all live grenades: gravity, scenario bounces (ignoring characters),
 * fuse countdown (2 s), and detonation.
 */
export function stepGrenades(
  state: SimState,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  if (state.grenades.length === 0) return;
  const survivors: GrenadeState[] = [];
  const toDetonate: GrenadeState[] = [];

  for (const g of state.grenades) {
    const floor = state.building.floors[g.floorIndex];
    if (!floor) continue;

    const bounced = advanceGrenadeBody(g, dt, floor, params);
    if (bounced) {
      state.events.push({ type: 'grenade_bounce', grenadeId: g.id, x: g.x, y: g.y });
    }

    g.fuseRemaining = decrementTimer(g.fuseRemaining, dt);
    if (g.fuseRemaining <= TIMER_EPS) {
      toDetonate.push(g);
    } else {
      survivors.push(g);
    }
  }

  state.grenades = survivors;
  for (const g of toDetonate) {
    detonateExplosion(state, g.floorIndex, g.x, g.y, g.ownerId, params);
  }
}

/**
 * Returns true if the unique machine gun already exists anywhere in the world
 * (held by John, held by a living terrorist, or sitting on the ground).
 */
export function isMachineGunInWorld(state: SimState): boolean {
  if (state.john.specialWeapon === 'machine_gun' && state.john.specialAmmo > 0) {
    return true;
  }
  if (
    state.terrorists.some(
      (t) => t.alive && t.specialWeapon === 'machine_gun' && t.specialAmmo > 0,
    )
  ) {
    return true;
  }
  if (state.groundItems.some((item) => item.kind === 'machine_gun' && item.durability > 0)) {
    return true;
  }
  return false;
}

/**
 * Counts down the 15 s respawn timer after the unique machine gun is exhausted
 * and gives the reloaded weapon (30 rounds) to an eligible living terrorist
 * (preferring one who only has a pistol).
 */
export function stepMachineGunRespawn(
  state: SimState,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  if (state.machineGunRespawnRemaining <= TIMER_EPS) return;
  if (isMachineGunInWorld(state)) {
    state.machineGunRespawnRemaining = 0;
    return;
  }

  state.machineGunRespawnRemaining = decrementTimer(state.machineGunRespawnRemaining, dt);
  if (state.machineGunRespawnRemaining > TIMER_EPS) return;

  const living = state.terrorists.filter((t) => t.alive);
  if (living.length === 0) {
    // Wait until a terrorist respawns on a later tick
    state.machineGunRespawnRemaining = dt;
    return;
  }

  const pistolOnly = living.filter((t) => t.specialWeapon === null);
  const pool = pistolOnly.length > 0 ? pistolOnly : living;
  const chosen = pool[0];
  chosen.specialWeapon = 'machine_gun';
  chosen.specialAmmo = params.machineGunMaxAmmo;
  chosen.burstRemaining = 0;
  chosen.burstShotTimer = 0;
  state.events.push({
    type: 'weapon_respawn',
    targetId: chosen.id,
    weapon: 'machine_gun',
    ammo: params.machineGunMaxAmmo,
  });
}
