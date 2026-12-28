import { DEFAULT_SIM_PARAMS, deriveJumpKinematics, type SimParams } from './params.js';
import { nextRandom } from './rng.js';
import { raycastCorridor } from './geometry.js';
import { damageCrateObstacle, emitNoise } from './terrorists.js';
import type {
  FloorState,
  GlassPatch,
  GroundItem,
  GroundItemKind,
  SimState,
  StairShaft,
  TerroristState,
} from './types.js';

const EPS = 1e-6;
const TIMER_EPS = 1e-7;

function randFloat(state: { rngState: number }, min: number, max: number): number {
  const next = nextRandom(state.rngState);
  state.rngState = next.state;
  return min + (max - min) * next.value;
}

function decrementTimer(value: number, dt: number): number {
  if (value <= 0) return 0;
  const next = Math.max(0, value - dt);
  return next < TIMER_EPS ? 0 : next;
}

function rangesOverlap(aMin: number, aMax: number, bMin: number, bMax: number): boolean {
  return aMax > bMin + EPS && aMin < bMax - EPS;
}

/**
 * Returns the maximum horizontal distance John can clear in one jump
 * using the actual jump kinematics from `params`.
 */
export function getMaxJumpHorizontalSpan(params: SimParams = DEFAULT_SIM_PARAMS): number {
  const { gravity, initialVelocity } = deriveJumpKinematics(params);
  const flightTime = (2 * initialVelocity) / gravity;
  return params.maxWalkSpeed * flightTime;
}

/**
 * Checks whether a candidate standing X position on `floor` is safe for takeoff/landing:
 * inside corridor walls, clear of floor-level obstacles, and clear of stairwell shafts.
 */
function isSafeLandingX(
  x: number,
  floor: FloorState,
  stairs: readonly StairShaft[],
  params: SimParams,
): boolean {
  const halfW = params.johnWidth / 2;
  if (x - halfW < 0 || x + halfW > floor.width) return false;

  for (const obs of floor.obstacles) {
    if (obs.y > floor.baseY + params.johnHeight) continue;
    if (rangesOverlap(x - halfW, x + halfW, obs.x, obs.x + obs.width)) {
      return false;
    }
  }

  for (const stair of stairs) {
    if (rangesOverlap(x - halfW, x + halfW, stair.minX, stair.maxX)) {
      return false;
    }
  }

  return true;
}

/**
 * Tests if a glass patch is valid on `floor`:
 * - width in [glassMinWidth, glassMaxWidth]
 * - does not overlap stairs, elevator, duct entrance/exit, spawn points, obstacles, or existing patches
 * - allows a safe jump over the patch in BOTH directions using real jump physics
 */
export function validateGlassPatch(
  patch: Pick<GlassPatch, 'x' | 'width'>,
  floor: FloorState,
  stairs: readonly StairShaft[],
  existing: readonly GlassPatch[],
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const pLeft = patch.x;
  const pRight = patch.x + patch.width;
  const margin = params.glassExclusionMargin;
  const halfW = params.johnWidth / 2;

  if (patch.width < params.glassMinWidth - EPS || patch.width > params.glassMaxWidth + EPS) {
    return false;
  }
  if (pLeft < halfW + margin || pRight > floor.width - halfW - margin) {
    return false;
  }

  // Exclude stair projections
  for (const stair of stairs) {
    if (rangesOverlap(pLeft, pRight, stair.minX - margin, stair.maxX + margin)) {
      return false;
    }
  }

  // Exclude elevator access
  const elevHalf = floor.elevator.width / 2;
  if (rangesOverlap(pLeft, pRight, floor.elevator.x - elevHalf - margin, floor.elevator.x + elevHalf + margin)) {
    return false;
  }

  // Exclude duct entrance and ceiling exit
  const ductHalf = floor.duct.width / 2;
  if (rangesOverlap(pLeft, pRight, floor.duct.x - ductHalf - margin, floor.duct.x + ductHalf + margin)) {
    return false;
  }
  if (rangesOverlap(pLeft, pRight, floor.duct.exitX - ductHalf - margin, floor.duct.exitX + ductHalf + margin)) {
    return false;
  }

  // Exclude spawn points (with character half-width clearance)
  for (const spX of floor.spawnPoints) {
    if (rangesOverlap(pLeft, pRight, spX - halfW - margin, spX + halfW + margin)) {
      return false;
    }
  }

  // Exclude obstacles and immediate takeoff/landing zones around them
  for (const obs of floor.obstacles) {
    if (obs.y > floor.baseY + params.johnHeight) continue;
    if (rangesOverlap(pLeft, pRight, obs.x - margin, obs.x + obs.width + margin)) {
      return false;
    }
  }

  // Avoid overlapping or crowding existing patches (must leave safe ground between them)
  for (const other of existing) {
    if (rangesOverlap(pLeft, pRight, other.x - params.johnWidth - margin, other.x + other.width + params.johnWidth + margin)) {
      return false;
    }
  }

  // Validate bidirectional jumps with real jump kinematics:
  // There must exist a safe takeoff & landing pair clearing the patch left->right AND right->left.
  const maxJumpSpan = getMaxJumpHorizontalSpan(params);
  // Required center-to-center distance to never touch the patch at takeoff or landing
  const minClearDist = patch.width + params.johnWidth + 0.01;
  if (minClearDist > maxJumpSpan - 1e-4) {
    return false;
  }

  const slack = Math.max(0, maxJumpSpan - minClearDist);
  const sampleOffsets = [0.005, slack * 0.25, slack * 0.5, slack * 0.75, slack - 0.005].filter(
    (d) => d >= 0 && d <= slack,
  );
  if (sampleOffsets.length === 0) sampleOffsets.push(0);

  let hasSafeJump = false;

  for (const off of sampleOffsets) {
    const takeoffL = pLeft - halfW - 0.005 - off * 0.5;
    const landingR = pRight + halfW + 0.005 + (slack - off) * 0.5;
    if (
      landingR - takeoffL <= maxJumpSpan + EPS &&
      isSafeLandingX(takeoffL, floor, stairs, params) &&
      isSafeLandingX(landingR, floor, stairs, params)
    ) {
      hasSafeJump = true;
      break;
    }
  }

  return hasSafeJump;
}

/**
 * Deterministic pre-validated fallback glass layout for each floor.
 * Guarantees at least `glassMinPerFloor` valid patches in open lanes clear of accesses, spawns, and obstacles.
 */
export function getFallbackGlassPatches(
  floor: FloorState,
  stairs: readonly StairShaft[],
  params: SimParams = DEFAULT_SIM_PARAMS,
): GlassPatch[] {
  const width = params.glassMinWidth;
  const result: GlassPatch[] = [];

  for (let x = params.glassExclusionMargin; x + width <= floor.width - params.glassExclusionMargin; x += 0.01) {
    if (result.length >= params.glassMinPerFloor) break;
    const candidate = { x, width };
    if (validateGlassPatch(candidate, floor, stairs, result, params)) {
      result.push({
        id: `f${floor.index + 1}-glass-${result.length + 1}`,
        floorIndex: floor.index,
        x: candidate.x,
        width: candidate.width,
      });
    }
  }
  return result;
}

/**
 * Generates 2 to 4 reproducible, validated glass patches for a single floor.
 * Discards invalid draws and uses a tested fallback if needed.
 */
export function generateFloorGlassPatches(
  state: { rngState: number },
  floor: FloorState,
  stairs: readonly StairShaft[],
  params: SimParams = DEFAULT_SIM_PARAMS,
): GlassPatch[] {
  const countSpan = params.glassMaxPerFloor - params.glassMinPerFloor + 1;
  const targetCount = params.glassMinPerFloor + Math.floor(randFloat(state, 0, countSpan));
  const patches: GlassPatch[] = [];

  for (let attempt = 0; attempt < params.glassMaxPlacementAttempts && patches.length < targetCount; attempt += 1) {
    const width = randFloat(state, params.glassMinWidth, params.glassMaxWidth);
    const x = randFloat(state, params.glassExclusionMargin, floor.width - width - params.glassExclusionMargin);
    if (validateGlassPatch({ x, width }, floor, stairs, patches, params)) {
      patches.push({
        id: `f${floor.index + 1}-glass-${patches.length + 1}`,
        floorIndex: floor.index,
        x,
        width,
      });
    }
  }

  if (patches.length < params.glassMinPerFloor) {
    return getFallbackGlassPatches(floor, stairs, params);
  }
  return patches;
}

/**
 * Returns true if `x` overlaps any glass patch on `floor`.
 */
export function isXOnGlass(
  x: number,
  floor: FloorState,
  halfWidth: number = 0,
): boolean {
  for (const patch of floor.glassPatches) {
    if (x + halfWidth > patch.x + EPS && x - halfWidth < patch.x + patch.width - EPS) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the first glass patch currently overlapped by John's horizontal footprint.
 */
export function findOverlappingGlassPatch(
  x: number,
  floor: FloorState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): GlassPatch | null {
  const halfW = params.johnWidth / 2;
  for (const patch of floor.glassPatches) {
    if (x + halfW > patch.x + EPS && x - halfW < patch.x + patch.width - EPS) {
      return patch;
    }
  }
  return null;
}

/**
 * Returns true when John is currently barefoot on a glass patch on the floor slab.
 */
export function isJohnSlowedByGlass(state: SimState, params: SimParams = DEFAULT_SIM_PARAMS): boolean {
  const { john, building } = state;
  if (!john.alive || !john.grounded || john.standingOnId !== 'floor' || john.onStairId) {
    return false;
  }
  if (john.elevatorTrip || john.ductTrip) return false;
  if (john.activeGlassId && !john.activeGlassProtected) {
    const floor = building.floors[john.floorIndex];
    if (floor && findOverlappingGlassPatch(john.x, floor, params)?.id === john.activeGlassId) {
      return true;
    }
  }
  return false;
}

/**
 * Snaps a ground item X coordinate to the nearest accessible floor position
 * outside floor-level obstacles and walls.
 */
export function snapItemToAccessibleX(
  x: number,
  floor: FloorState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): number {
  const halfW = params.johnWidth * 0.45;
  let clamped = Math.max(halfW, Math.min(floor.width - halfW, x));

  for (const obs of floor.obstacles) {
    if (obs.y > floor.baseY + params.johnHeight) continue;
    if (clamped + halfW > obs.x + EPS && clamped - halfW < obs.x + obs.width - EPS) {
      const leftOpt = obs.x - halfW - 0.01;
      const rightOpt = obs.x + obs.width + halfW + 0.01;
      const canLeft = leftOpt >= halfW;
      const canRight = rightOpt <= floor.width - halfW;
      if (canLeft && canRight) {
        clamped = Math.abs(clamped - leftOpt) <= Math.abs(rightOpt - clamped) ? leftOpt : rightOpt;
      } else if (canLeft) {
        clamped = leftOpt;
      } else if (canRight) {
        clamped = rightOpt;
      }
    }
  }

  return clamped;
}

/**
 * Drops a sneakers or vest item on `floorIndex` with 30 s ground lifetime.
 * Ignores non-positive durability.
 */
export function dropEquipmentItem(
  state: SimState,
  kind: GroundItemKind,
  floorIndex: number,
  x: number,
  durability: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): GroundItem | null {
  if (durability <= 0) return null;
  const clampedFloor = Math.max(0, Math.min(state.building.floorCount - 1, floorIndex));
  const floor = state.building.floors[clampedFloor];
  const safeX = snapItemToAccessibleX(x, floor, params);
  const maxDurability =
    kind === 'sneakers'
      ? params.sneakerMaxDurability
      : kind === 'vest'
        ? params.vestMaxDurability
        : kind === 'machine_gun'
          ? params.machineGunMaxAmmo
          : 1;
  const lifetimeRemaining =
    kind === 'machine_gun' || kind === 'card' ? Infinity : params.equipmentLifetimeSec;
  const item: GroundItem = {
    id: state.nextItemId++,
    kind,
    floorIndex: clampedFloor,
    x: safeX,
    y: floor.baseY,
    durability: Math.min(maxDurability, durability),
    maxDurability,
    lifetimeRemaining,
  };
  state.groundItems.push(item);
  state.events.push({
    type: 'item_drop',
    itemId: item.id,
    kind,
    x: item.x,
    y: item.y,
    durability: item.durability,
  });
  return item;
}

/**
 * Handles terrorist death equipment drops:
 * - remaining vest durability (> 0)
 * - 20% chance of brand-new compatible sneakers (durability 3)
 */
export function dropTerroristEquipment(
  state: SimState,
  terr: TerroristState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  if (terr.vest > 0) {
    dropEquipmentItem(state, 'vest', terr.floorIndex, terr.deathX - 0.03, terr.vest, params);
    terr.vest = 0;
  }
  if (terr.hasCard) {
    dropEquipmentItem(state, 'card', terr.floorIndex, terr.deathX + 0.015, 1, params);
    terr.hasCard = false;
  }
  if (terr.specialWeapon === 'machine_gun' && terr.specialAmmo > 0) {
    dropEquipmentItem(
      state,
      'machine_gun',
      terr.floorIndex,
      terr.deathX,
      terr.specialAmmo,
      params,
    );
    terr.specialWeapon = null;
    terr.specialAmmo = 0;
    terr.burstRemaining = 0;
    terr.burstShotTimer = 0;
  } else if (terr.specialWeapon === 'grenade' && terr.specialAmmo > 0) {
    dropEquipmentItem(state, 'grenade', terr.floorIndex, terr.deathX, 1, params);
    terr.specialWeapon = null;
    terr.specialAmmo = 0;
  } else {
    terr.specialWeapon = null;
    terr.specialAmmo = 0;
    terr.burstRemaining = 0;
    terr.burstShotTimer = 0;
  }
  const roll = randFloat(state, 0, 1);
  if (roll < params.sneakerDropChance) {
    dropEquipmentItem(
      state,
      'sneakers',
      terr.floorIndex,
      terr.deathX + 0.03,
      params.sneakerMaxDurability,
      params,
    );
  }
}

/**
 * Drops John's usable equipment (sneakers and vest with remaining durability) on death.
 * If John died while on glass with his last sneaker point already spent, that sneaker is not dropped.
 */
export function dropJohnEquipment(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const { john } = state;
  const droppableSneakers = john.activeGlassPendingBreak ? 0 : john.sneakers;
  if (droppableSneakers > 0) {
    dropEquipmentItem(state, 'sneakers', john.floorIndex, john.deathX - 0.03, droppableSneakers, params);
  }
  if (john.vest > 0) {
    dropEquipmentItem(state, 'vest', john.floorIndex, john.deathX + 0.03, john.vest, params);
  }
  if (john.hasCard) {
    dropEquipmentItem(state, 'card', john.floorIndex, john.deathX - 0.015, 1, params);
  }
  if (john.specialWeapon === 'machine_gun' && john.specialAmmo > 0) {
    dropEquipmentItem(state, 'machine_gun', john.floorIndex, john.deathX, john.specialAmmo, params);
  } else if (john.specialWeapon === 'grenade' && john.specialAmmo > 0) {
    dropEquipmentItem(state, 'grenade', john.floorIndex, john.deathX, 1, params);
  }
  john.sneakers = 0;
  john.vest = 0;
  john.hasCard = false;
  john.specialWeapon = null;
  john.specialAmmo = 0;
  john.burstRemaining = 0;
  john.burstShotTimer = 0;
  john.grenadeCharging = false;
  john.grenadeChargeElapsed = 0;
  john.grenadeChargePower = 0;
  john.activeGlassId = null;
  john.activeGlassProtected = false;
  john.activeGlassPendingBreak = false;
}

/**
 * Applies ballistic or explosive damage to John or a terrorist:
 * absorbs up to remaining vest durability and passes any excess to HP.
 * When `bypassVest` is true, damage goes directly to HP without reducing vest or emitting `vest_absorb`.
 * Glass damage MUST NOT use this function (glass ignores the vest).
 */
export function applyBallisticOrExplosiveDamage(
  state: SimState,
  target: 'john' | TerroristState,
  rawDamage: number,
  hitX: number,
  hitY: number,
  ownerId: string,
  params: SimParams = DEFAULT_SIM_PARAMS,
  isProtected: boolean = false,
  bypassVest: boolean = false,
): { absorbed: number; hpDamage: number; died: boolean } {
  const amount = Math.max(0, Math.round(rawDamage));
  if (amount === 0) return { absorbed: 0, hpDamage: 0, died: false };

  const targetId = target === 'john' ? 'john' : target.id;
  if (isProtected) {
    state.events.push({
      type: 'hit',
      targetId,
      ownerId,
      x: hitX,
      y: hitY,
      damage: 0,
      blockedByProtection: true,
    });
    return { absorbed: 0, hpDamage: 0, died: false };
  }

  const entity = target === 'john' ? state.john : target;
  const absorbed = bypassVest ? 0 : Math.min(entity.vest, amount);
  const hpDamage = amount - absorbed;

  if (absorbed > 0) {
    entity.vest -= absorbed;
    state.events.push({
      type: 'vest_absorb',
      targetId,
      x: hitX,
      y: hitY,
      absorbed,
      remainingVest: entity.vest,
      hpDamage,
    });
  }

  if (hpDamage > 0) {
    entity.hp = Math.max(0, entity.hp - hpDamage);
    if (target !== 'john' && entity.hp > 0) {
      target.flinchRemaining = params.terroristFlinchDurationSec;
    }
  }
  entity.hitFlashRemaining = params.hitFlashSec;
  state.events.push({
    type: 'hit',
    targetId,
    ownerId,
    x: hitX,
    y: hitY,
    damage: hpDamage,
    blockedByProtection: false,
  });

  return {
    absorbed,
    hpDamage,
    died: entity.hp === 0,
  };
}

/**
 * Simulates an explosion at `(centerX, centerY)` on `floorIndex` with 3 equal radial damage bands
 * (3 inner, 2 middle, 1 outer; boundaries belong to inner band; solid obstacles block damage).
 * Used for testing vest absorption against explosions before grenades ship in ticket 08.
 */
export function applySimulatedExplosion(
  state: SimState,
  floorIndex: number,
  centerX: number,
  centerY: number,
  ownerId: string = 'explosion',
  radius: number = DEFAULT_SIM_PARAMS.explosionRadius,
  params: SimParams = DEFAULT_SIM_PARAMS,
): Array<{ targetId: string; absorbed: number; hpDamage: number; died: boolean }> {
  const results: Array<{ targetId: string; absorbed: number; hpDamage: number; died: boolean }> = [];
  const floor = state.building.floors[floorIndex];
  if (!floor) return results;

  const corridor = {
    width: floor.width,
    floorHeight: floor.height,
    baseY: floor.baseY,
    obstacles: floor.obstacles,
  };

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
      if (res.died && john.alive) {
        john.alive = false;
        john.crouching = false;
        john.vx = 0;
        john.vy = 0;
        john.respawnRemaining = params.respawnDelaySec;
        john.deathX = john.x;
        john.deathY = john.y;
        dropJohnEquipment(state, params);
        state.events.push({ type: 'death', targetId: 'john', x: john.x, y: john.y });
      }
      results.push({ targetId: 'john', ...res });
    }
  }

  for (const terr of state.terrorists) {
    if (!terr.alive || terr.floorIndex !== floorIndex) continue;
    const targetY = terr.y + params.johnHeight * 0.5;
    const dist = Math.hypot(terr.x - centerX, targetY - centerY);
    const dmg = computeBandDamage(dist);
    if (dmg > 0 && !isOccluded(terr.x, targetY)) {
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
      results.push({ targetId: terr.id, ...res });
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

  return results;
}

/**
 * Steps glass contact, continuous crossing protection, last-point sneaker breaking,
 * barefoot injury, and 5 s / 3 s blood footprint trails.
 */
export function stepGlassAndFootprints(
  state: SimState,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const { john, building } = state;

  // Prune expired blood footprints
  if (state.footprints.length > 0) {
    const now = state.time + dt;
    let w = 0;
    for (let i = 0; i < state.footprints.length; i += 1) {
      const fp = state.footprints[i];
      if (fp.expiresAt > now) {
        state.footprints[w++] = fp;
      }
    }
    state.footprints.length = w;
  }

  if (!john.alive) {
    john.activeGlassId = null;
    john.activeGlassProtected = false;
    john.activeGlassPendingBreak = false;
    return;
  }

  const onFloorSlab =
    !john.onStairId &&
    !john.elevatorTrip &&
    !john.ductTrip &&
    john.grounded &&
    john.standingOnId === 'floor';

  const floor = building.floors[john.floorIndex];
  const touched = onFloorSlab && floor ? findOverlappingGlassPatch(john.x, floor, params) : null;

  // Handle exiting previous glass patch completely
  if (john.activeGlassId && (!touched || touched.id !== john.activeGlassId)) {
    if (john.activeGlassPendingBreak) {
      john.sneakers = 0;
      john.activeGlassPendingBreak = false;
      state.events.push({ type: 'sneakers_broken', targetId: 'john', x: john.x, y: john.y });
    }
    john.activeGlassId = null;
    john.activeGlassProtected = false;
  }

  // Handle entering a new glass patch
  if (touched && !john.activeGlassId) {
    john.activeGlassId = touched.id;
    if (john.sneakers > 0) {
      john.activeGlassProtected = true;
      if (john.sneakers === 1) {
        // Last point protects until completely exiting the patch
        john.activeGlassPendingBreak = true;
      } else {
        john.sneakers -= 1;
        john.activeGlassPendingBreak = false;
      }
      state.events.push({
        type: 'glass_step',
        targetId: 'john',
        glassId: touched.id,
        x: john.x,
        y: john.y,
        protectedBySneakers: true,
        damaged: false,
      });
      emitNoise(state, 'glass_sneakers', john.floorIndex, john.x);
    } else if (john.spawnProtectionRemaining > TIMER_EPS) {
      john.activeGlassProtected = false;
      john.activeGlassPendingBreak = false;
      state.events.push({
        type: 'glass_step',
        targetId: 'john',
        glassId: touched.id,
        x: john.x,
        y: john.y,
        protectedBySneakers: false,
        damaged: false,
      });
    } else {
      john.activeGlassProtected = false;
      john.activeGlassPendingBreak = false;
      // Glass ignores vest!
      john.hp = Math.max(0, john.hp - params.glassDamage);
      john.hitFlashRemaining = params.hitFlashSec;
      john.bloodTrailRemaining = params.glassBloodTrailDurationSec;
      john.bloodFootprintCooldown = 0;
      state.events.push({
        type: 'glass_step',
        targetId: 'john',
        glassId: touched.id,
        x: john.x,
        y: john.y,
        protectedBySneakers: false,
        damaged: true,
      });
      emitNoise(state, 'glass_barefoot', john.floorIndex, john.x);
      state.events.push({
        type: 'hit',
        targetId: 'john',
        ownerId: 'glass',
        x: john.x,
        y: john.y,
        damage: params.glassDamage,
        blockedByProtection: false,
      });
      if (john.hp === 0) {
        john.alive = false;
        john.crouching = false;
        john.vx = 0;
        john.vy = 0;
        john.respawnRemaining = params.respawnDelaySec;
        john.deathX = john.x;
        john.deathY = john.y;
        dropJohnEquipment(state, params);
        state.events.push({ type: 'death', targetId: 'john', x: john.x, y: john.y });
        return;
      }
    }
  }

  // Update 5 s blood trail and spawn footprints visible for 3 s each (no extra bleeding damage)
  john.bloodFootprintCooldown = decrementTimer(john.bloodFootprintCooldown, dt);
  if (john.bloodTrailRemaining > TIMER_EPS) {
    john.bloodTrailRemaining = decrementTimer(john.bloodTrailRemaining, dt);
    if (onFloorSlab && Math.abs(john.vx) > 0.02 && john.bloodFootprintCooldown <= TIMER_EPS) {
      state.footprints.push({
        floorIndex: john.floorIndex,
        x: john.x,
        y: floor.baseY,
        facing: john.facing,
        expiresAt: state.time + dt + params.glassFootprintLifetimeSec,
      });
      john.bloodFootprintCooldown = params.glassFootprintIntervalSec;
    }
  }
}

/**
 * Steps ground equipment expiration (30 s) and automatic pickup by a living John.
 * Only picks up missing or strictly higher-durability pieces; discards replaced piece;
 * cancels spawn protection immediately on pickup.
 */
export function stepGroundItems(
  state: SimState,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const { john, groundItems } = state;
  if (groundItems.length === 0) return;

  const canPickup = john.alive && !john.elevatorTrip && !john.ductTrip;
  const pickupHalfW = params.johnWidth * 0.85;
  const survivors: GroundItem[] = [];

  for (const item of groundItems) {
    if (Number.isFinite(item.lifetimeRemaining)) {
      item.lifetimeRemaining = decrementTimer(item.lifetimeRemaining, dt);
      if (item.lifetimeRemaining <= TIMER_EPS || item.durability <= 0) {
        continue;
      }
    } else if (item.durability <= 0) {
      continue;
    }

    let pickedUp = false;
    if (
      canPickup &&
      item.floorIndex === john.floorIndex &&
      Math.abs(john.x - item.x) <= pickupHalfW &&
      Math.abs(john.y - item.y) <= params.johnHeight * 0.9
    ) {
      if (item.kind === 'sneakers') {
        const currentEffective = john.activeGlassPendingBreak ? 0 : john.sneakers;
        if (item.durability > currentEffective) {
          john.sneakers = item.durability;
          john.activeGlassPendingBreak = false;
          john.spawnProtectionRemaining = 0;
          pickedUp = true;
        }
      } else if (item.kind === 'vest') {
        if (item.durability > john.vest) {
          john.vest = item.durability;
          john.spawnProtectionRemaining = 0;
          pickedUp = true;
        }
      } else if (item.kind === 'card') {
        if (!john.hasCard) {
          john.hasCard = true;
          john.spawnProtectionRemaining = 0;
          state.cardsCollected += 1;
          pickedUp = true;
          state.events.push({
            type: 'card_pickup',
            targetId: 'john',
            itemId: item.id,
            x: item.x,
            y: item.y,
          });
        }
      }
    }

    if (pickedUp) {
      state.events.push({
        type: 'item_pickup',
        targetId: 'john',
        itemId: item.id,
        kind: item.kind,
        durability: item.durability,
      });
    } else {
      survivors.push(item);
    }
  }

  state.groundItems = survivors;
}
