import { raycastCorridor, segmentIntersectsAabb } from './geometry.js';
import { isXOnGlass } from './equipment.js';
import { DEFAULT_SIM_PARAMS, type SimParams } from './params.js';
import { nextRandom } from './rng.js';
import {
  computeGrenadeVelocity,
  estimateGrenadePowerForDistance,
  spawnGrenade,
} from './weapons.js';
import type {
  ActiveWeaponKind,
  CorridorState,
  Facing,
  FloorState,
  GrenadeState,
  JohnState,
  NoiseEvent,
  NoiseSource,
  SimState,
  TerroristState,
} from './types.js';

const EPS = 1e-6;
export const TIMER_EPS = 1e-7;
const DEG_TO_RAD = Math.PI / 180;

function getCharacterHeight(crouching: boolean, params: SimParams): number {
  return crouching ? params.johnHeight * params.crouchHeightFraction : params.johnHeight;
}

function randFloat(state: SimState, min: number, max: number): number {
  const next = nextRandom(state.rngState);
  state.rngState = next.state;
  return min + (max - min) * next.value;
}

export function decrementTimer(value: number, dt: number): number {
  if (value <= 0) return 0;
  const next = Math.max(0, value - dt);
  return next < TIMER_EPS ? 0 : next;
}

export function corridorForFloor(floor: FloorState): CorridorState {
  return {
    width: floor.width,
    floorHeight: floor.height,
    baseY: floor.baseY,
    obstacles: floor.obstacles,
  };
}

/**
 * Recomputes continuous patrol bounds for every terrorist on `floorIndex`.
 * Called when a destructible wood crate breaks and opens the corridor.
 */
export function recomputeFloorPatrolBounds(
  state: SimState,
  floorIndex: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const floor = state.building.floors[floorIndex];
  if (!floor) return;
  for (const t of state.terrorists) {
    if (t.floorIndex !== floorIndex) continue;
    const bounds = computePatrolBounds(floor, t.x, params);
    t.patrolMinX = bounds.minX;
    t.patrolMaxX = bounds.maxX;
  }
}

/**
 * Applies ballistic or explosive damage to a destructible wood crate (`kind === 'crate'`).
 * Metal crates, desks, and closed doors are indestructible and ignored.
 * Returns true if the crate was damaged.
 */
export function damageCrateObstacle(
  state: SimState,
  floorIndex: number,
  obstacleId: string,
  damage: number,
  hitX: number,
  hitY: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const amount = Math.max(0, Math.round(damage));
  if (amount <= 0) return false;
  const floor = state.building.floors[floorIndex];
  if (!floor) return false;
  const idx = floor.obstacles.findIndex((o) => o.id === obstacleId);
  if (idx === -1) return false;
  const obs = floor.obstacles[idx];
  if (obs.kind !== 'crate') return false;

  const maxHp = obs.maxHp ?? params.crateMaxHp;
  const currentHp = obs.hp ?? maxHp;
  const nextHp = Math.max(0, currentHp - amount);
  obs.hp = nextHp;

  state.events.push({
    type: 'crate_hit',
    obstacleId: obs.id,
    x: hitX,
    y: hitY,
    remainingHp: nextHp,
    maxHp,
  });

  if (nextHp <= 0) {
    floor.obstacles.splice(idx, 1);
    if (state.john.floorIndex === floorIndex) {
      state.corridor = corridorForFloor(floor);
      if (state.john.standingOnId === obs.id) {
        state.john.standingOnId = null;
        state.john.grounded = false;
        state.john.crouching = false;
        state.john.vy = 0;
      }
    }
    state.events.push({
      type: 'crate_break',
      obstacleId: obs.id,
      floorIndex,
      x: obs.x,
      y: obs.y,
      width: obs.width,
      height: obs.height,
    });
    recomputeFloorPatrolBounds(state, floorIndex, params);
  }
  return true;
}

function getClampedTargetY(
  john: JohnState,
  floor: FloorState,
  params: SimParams,
): number {
  const frac = john.crouching ? params.crouchedMuzzleHeightFraction : params.muzzleHeightFraction;
  const rawTargetY = john.y + params.johnHeight * frac;
  return Math.max(floor.baseY + 0.02, Math.min(floor.baseY + floor.height - 0.02, rawTargetY));
}

/**
 * Computes the continuous walkable X interval [minX, maxX] containing `x` on `floor`.
 * Terrorists never jump obstacles, so floor-level desks/crates bound their patrol area.
 */
export function computePatrolBounds(
  floor: FloorState,
  x: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): { minX: number; maxX: number } {
  const halfW = params.johnWidth / 2;
  let minX = halfW;
  let maxX = floor.width - halfW;

  for (const obs of floor.obstacles) {
    // Only floor-resting obstacles block walking horizontally
    if (obs.y > floor.baseY + params.johnHeight) continue;
    const obsLeft = obs.x - halfW;
    const obsRight = obs.x + obs.width + halfW;
    if (obs.x + obs.width <= x + EPS) {
      if (obsRight > minX) minX = obsRight;
    } else if (obs.x >= x - EPS) {
      if (obsLeft < maxX) maxX = obsLeft;
    }
  }

  if (minX > maxX) {
    const mid = Math.max(halfW, Math.min(floor.width - halfW, x));
    return { minX: mid, maxX: mid };
  }
  return { minX, maxX };
}

/**
 * Collects candidate horizontal patrol intervals (at least wide enough for a terrorist to walk).
 */
function getFloorPatrolSegments(
  floor: FloorState,
  params: SimParams,
): Array<{ minX: number; maxX: number }> {
  const halfW = params.johnWidth / 2;
  const blocking = floor.obstacles
    .filter((o) => o.y <= floor.baseY + params.johnHeight)
    .slice()
    .sort((a, b) => a.x - b.x);

  const segments: Array<{ minX: number; maxX: number }> = [];
  let cursor = halfW;
  for (const obs of blocking) {
    const segEnd = obs.x - halfW;
    if (segEnd - cursor > params.johnWidth * 2) {
      segments.push({ minX: cursor, maxX: segEnd });
    }
    cursor = Math.max(cursor, obs.x + obs.width + halfW);
  }
  const lastEnd = floor.width - halfW;
  if (lastEnd - cursor > params.johnWidth * 2) {
    segments.push({ minX: cursor, maxX: lastEnd });
  }
  return segments;
}

/**
 * Creates `count` terrorists (default 19) distributed evenly across the 5 floors.
 * Deterministic for a given simulation seed.
 */
export function createTerrorists(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
  count: number = params.terroristCount,
): TerroristState[] {
  const total = Math.max(0, Math.floor(count));
  const list: TerroristState[] = [];
  if (total === 0) return list;

  const floorCount = state.building.floorCount;
  // Distribute evenly across floors (19 => 4,4,4,4,3 rotated by seed)
  const startFloorOffset = Math.floor(randFloat(state, 0, floorCount));
  const floorAssignments: number[] = [];
  for (let i = 0; i < total; i += 1) {
    floorAssignments.push((i + startFloorOffset) % floorCount);
  }

  // Pick exactly one terrorist to hold the unique machine gun
  const machineGunCarrierIndex = Math.floor(randFloat(state, 0, total));

  for (let i = 0; i < total; i += 1) {
    const floorIndex = floorAssignments[i];
    const floor = state.building.floors[floorIndex];
    const segments = getFloorPatrolSegments(floor, params);

    // Pick a segment deterministically, preferring segments not immediately on top of John
    let seg = segments[Math.floor(randFloat(state, 0, segments.length))] ?? {
      minX: params.johnWidth / 2,
      maxX: floor.width - params.johnWidth / 2,
    };

    let spawnX = randFloat(state, seg.minX + 0.02, Math.max(seg.minX + 0.02, seg.maxX - 0.02));
    // On John's spawn floor, nudge away if too close to initial spawn X
    if (floorIndex === state.john.floorIndex && Math.abs(spawnX - state.john.x) < 0.35) {
      const altSegments = segments.filter(
        (s) => Math.max(Math.abs(s.minX - state.john.x), Math.abs(s.maxX - state.john.x)) > 0.6,
      );
      if (altSegments.length > 0) {
        seg = altSegments[Math.floor(randFloat(state, 0, altSegments.length))];
        spawnX = randFloat(state, seg.minX + 0.02, Math.max(seg.minX + 0.02, seg.maxX - 0.02));
        if (Math.abs(spawnX - state.john.x) < 0.45) {
          spawnX = Math.abs(seg.maxX - state.john.x) > Math.abs(seg.minX - state.john.x)
            ? seg.maxX - 0.02
            : seg.minX + 0.02;
        }
      }
    }

    const bounds = computePatrolBounds(floor, spawnX, params);
    const clampedX = Math.max(bounds.minX, Math.min(bounds.maxX, spawnX));
    const facing: Facing = randFloat(state, 0, 1) < 0.5 ? -1 : 1;
    const initialPause =
      randFloat(state, 0, 1) < 0.25
        ? randFloat(state, params.terroristPauseMinSec, params.terroristPauseMaxSec)
        : 0;
    const hasVest = randFloat(state, 0, 1) < params.vestSpawnChance;
    const isMachineGunCarrier = i === machineGunCarrierIndex;
    const hasGrenade = !isMachineGunCarrier && randFloat(state, 0, 1) < params.terroristGrenadeChance;

    list.push({
      id: `t-${i + 1}`,
      x: clampedX,
      y: floor.baseY,
      vx: 0,
      facing,
      crouching: false,
      openingShotFired: false,
      alertRemaining: 0,
      floorIndex,
      patrolMinX: bounds.minX,
      patrolMaxX: bounds.maxX,
      hp: params.terroristMaxHp,
      maxHp: params.terroristMaxHp,
      alive: true,
      respawnRemaining: 0,
      mode: 'patrol',
      pauseRemaining: initialPause,
      lastKnownX: null,
      investigateRemaining: 0,
      windupRemaining: 0,
      windingUp: false,
      fireCooldown: 0,
      hitFlashRemaining: 0,
      staggerRemaining: 0,
      flinchRemaining: 0,
      indicator: null,
      indicatorRemaining: 0,
      jumpShotTelegraphRemaining: 0,
      jumpShotElapsed: 0,
      jumpShotActive: false,
      jumpShotFired: false,
      jumpShotCooldown: 0,
      vest: hasVest ? params.vestMaxDurability : 0,
      hasCard: false,
      specialWeapon: isMachineGunCarrier ? 'machine_gun' : hasGrenade ? 'grenade' : null,
      specialAmmo: isMachineGunCarrier ? params.machineGunMaxAmmo : hasGrenade ? 1 : 0,
      burstRemaining: 0,
      burstShotTimer: 0,
      deathX: clampedX,
      deathY: floor.baseY,
    });
  }

  // Assign up to cardCount (3) access cards on different floors, excluding the initial MG carrier
  const eligibleByFloor = new Map<number, number[]>();
  for (let i = 0; i < list.length; i += 1) {
    if (i === machineGunCarrierIndex) continue;
    const f = list[i].floorIndex;
    let bucket = eligibleByFloor.get(f);
    if (!bucket) {
      bucket = [];
      eligibleByFloor.set(f, bucket);
    }
    bucket.push(i);
  }
  const availableFloors = Array.from(eligibleByFloor.keys());
  // Deterministic Fisher-Yates shuffle over floors
  for (let i = availableFloors.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randFloat(state, 0, i + 1));
    const tmp = availableFloors[i];
    availableFloors[i] = availableFloors[j];
    availableFloors[j] = tmp;
  }
  const cardsToPlace = Math.min(params.cardCount, availableFloors.length);
  for (let c = 0; c < cardsToPlace; c += 1) {
    const bucket = eligibleByFloor.get(availableFloors[c])!;
    const chosenIdx = bucket[Math.floor(randFloat(state, 0, bucket.length))];
    list[chosenIdx].hasCard = true;
  }

  return list;
}

export function getTerroristMuzzle(
  t: Pick<TerroristState, 'x' | 'y' | 'crouching'>,
  params: SimParams = DEFAULT_SIM_PARAMS,
): { x: number; y: number } {
  const frac = t.crouching ? params.crouchedMuzzleHeightFraction : params.muzzleHeightFraction;
  return {
    x: t.x,
    y: t.y + params.johnHeight * frac,
  };
}

export function getHearingRange(
  source: NoiseSource,
  params: SimParams = DEFAULT_SIM_PARAMS,
): number {
  switch (source) {
    case 'pistol':
      return params.hearingRangePistol;
    case 'machine_gun':
      return params.hearingRangeMachineGun;
    case 'explosion':
      return params.hearingRangeExplosion;
    case 'elevator':
      return params.hearingRangeElevator;
    case 'duct':
      return params.hearingRangeDuct;
    case 'glass_barefoot':
      return params.hearingRangeGlassBarefoot;
    case 'glass_sneakers':
      return params.hearingRangeGlassSneakers;
    case 'jump_landing':
      return params.hearingRangeJumpLanding;
  }
}

/**
 * Queues a noise event on a floor to be heard individually by terrorists on that floor.
 * Safe to call from simulation systems or tests for sources not yet implemented.
 */
export function emitNoise(
  state: SimState,
  source: NoiseSource,
  floorIndex: number,
  x: number,
): void {
  if (floorIndex < 0 || floorIndex >= state.building.floorCount) return;
  state.pendingNoises.push({ source, floorIndex, x });
  state.events.push({ type: 'noise', source, floorIndex, x });
}

/**
 * Checks if John is vertically overlapping the terrorist's floor (handles John on stairs).
 */
export function isJohnOnTerroristFloor(
  john: JohnState,
  floor: FloorState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const johnBottom = john.y;
  const johnTop = john.y + params.johnHeight;
  const floorBottom = floor.baseY;
  const floorTop = floor.baseY + floor.height;
  return johnTop > floorBottom + EPS && johnBottom < floorTop - EPS;
}

/**
 * Checks whether a terrorist can see a vulnerable John inside its 90° frontal cone
 * up to 75% of one screen width, blocked by walls/obstacles (not characters).
 */
export function canTerroristSeeJohn(
  t: TerroristState,
  john: JohnState,
  floor: FloorState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  if (!t.alive || !john.alive) return false;
  if (john.spawnProtectionRemaining > TIMER_EPS) return false;
  if (john.ductTrip) return false;
  if (john.elevatorTrip && (john.elevatorTrip.phase === 'traveling' || john.elevatorTrip.phase === 'arriving')) {
    return false;
  }
  if (!isJohnOnTerroristFloor(john, floor, params)) return false;

  const origin = getTerroristMuzzle(t, params);
  const targetY = getClampedTargetY(john, floor, params);
  const dx = john.x - origin.x;
  const dy = targetY - origin.y;
  const dist = Math.hypot(dx, dy);

  if (dist > params.terroristVisionRange + EPS) return false;
  if (dist <= EPS) return true;

  // Frontal 90° cone (+/- 45° around facing direction)
  const ux = dx / dist;
  const cosHalfCone = Math.cos((params.terroristVisionConeDeg * 0.5) * DEG_TO_RAD);
  if (ux * t.facing < cosHalfCone - EPS) return false;

  const uy = dy / dist;
  const corridor = corridorForFloor(floor);
  const hit = raycastCorridor(origin.x, origin.y, ux, uy, dist, corridor);
  // If solid geometry is hit strictly closer than John, line of sight is blocked
  if (hit && hit.distance < dist - params.johnWidth * 0.45) {
    return false;
  }
  return true;
}

/**
 * Checks in a single raycast whether an ally or solid obstacle blocks the terrorist's
 * horizontal shot in its current posture before reaching `targetDist`.
 */
function checkLineOfFire(
  shooter: TerroristState,
  angle: number,
  terrorists: readonly TerroristState[],
  floor: FloorState,
  targetDist: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): { allyBlocked: boolean; obstacleBlocked: boolean } {
  const origin = getTerroristMuzzle(shooter, params);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const maxCheck = Math.min(params.bulletMaxRange, targetDist);
  const corridor = corridorForFloor(floor);
  const geoHit = raycastCorridor(origin.x, origin.y, dx, dy, maxCheck, corridor);
  const segLen = geoHit ? geoHit.distance : maxCheck;
  const endX = origin.x + dx * segLen;
  const endY = origin.y + dy * segLen;
  const halfW = params.johnWidth / 2;

  let allyBlocked = false;
  for (const ally of terrorists) {
    if (!ally.alive || ally.id === shooter.id || ally.floorIndex !== shooter.floorIndex) continue;
    const allyHeight = getCharacterHeight(ally.crouching, params);
    const hitT = segmentIntersectsAabb(
      origin.x,
      origin.y,
      endX,
      endY,
      ally.x - halfW,
      ally.y,
      ally.x + halfW,
      ally.y + allyHeight,
    );
    if (hitT !== null) {
      allyBlocked = true;
      break;
    }
  }

  const obstacleBlocked =
    geoHit !== null && geoHit.distance < targetDist - params.johnWidth * 0.45;
  return { allyBlocked, obstacleBlocked };
}

/**
 * Checks whether another living terrorist is directly in the shooter's line of fire
 * before the bullet hits a wall or reaches max range.
 */
export function hasAllyInLineOfFire(
  shooter: TerroristState,
  angle: number,
  terrorists: readonly TerroristState[],
  floor: FloorState,
  targetDist: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  return checkLineOfFire(shooter, angle, terrorists, floor, targetDist, params).allyBlocked;
}

function fireTerroristBullet(
  state: SimState,
  t: TerroristState,
  weapon: ActiveWeaponKind,
  params: SimParams,
): void {
  const muzzle = getTerroristMuzzle(t, params);
  const dx = t.facing;
  const finalAngle = dx > 0 ? 0 : Math.PI;
  const shotHeight = t.crouching ? 'low' : 'high';

  state.bullets.push({
    id: state.nextBulletId++,
    ownerId: t.id,
    x: muzzle.x,
    y: muzzle.y,
    vx: dx * params.bulletSpeed,
    vy: 0,
    remainingRange: params.bulletMaxRange,
    shotHeight,
  });
  state.events.push({
    type: 'shot',
    ownerId: t.id,
    x: muzzle.x,
    y: muzzle.y,
    angle: finalAngle,
    shotHeight,
    weapon,
  });
  emitNoise(state, weapon === 'machine_gun' ? 'machine_gun' : 'pistol', t.floorIndex, muzzle.x);
}

function fireTerroristPistol(
  state: SimState,
  t: TerroristState,
  params: SimParams,
): void {
  fireTerroristBullet(state, t, 'pistol', params);
}

function fireTerroristMachineGunRound(
  state: SimState,
  t: TerroristState,
  params: SimParams,
): void {
  if (t.specialWeapon !== 'machine_gun' || t.specialAmmo <= 0) return;
  fireTerroristBullet(state, t, 'machine_gun', params);
  t.specialAmmo -= 1;
  if (t.specialAmmo <= 0) {
    t.specialWeapon = null;
    t.specialAmmo = 0;
    t.burstRemaining = 0;
    t.burstShotTimer = 0;
    state.machineGunRespawnRemaining = params.machineGunRespawnDelaySec;
  }
}

function throwTerroristGrenade(
  state: SimState,
  t: TerroristState,
  targetDist: number,
  params: SimParams,
): void {
  if (t.specialWeapon !== 'grenade' || t.specialAmmo <= 0) return;
  const muzzle = getTerroristMuzzle(t, params);
  const power = estimateGrenadePowerForDistance(targetDist, params);
  const vel = computeGrenadeVelocity(t.facing, power, params);
  spawnGrenade(state, t.id, t.floorIndex, muzzle.x, muzzle.y, vel.x, vel.y, params);
  t.specialWeapon = null;
  t.specialAmmo = 0;
  t.openingShotFired = true;
  t.windingUp = false;
  t.fireCooldown = params.terroristPistolCooldownSec;
}

/**
 * Picks an accessible respawn position for a terrorist after its 5 s death delay.
 * Prefers a position outside John's 3-floor camera viewport.
 */
function pickTerroristRespawnPosition(
  state: SimState,
  t: TerroristState,
  floor: FloorState,
  params: SimParams,
): { x: number; minX: number; maxX: number } {
  const segments = getFloorPatrolSegments(floor, params);
  const fallback = {
    x: Math.max(t.patrolMinX, Math.min(t.patrolMaxX, t.deathX)),
    minX: t.patrolMinX,
    maxX: t.patrolMaxX,
  };
  if (segments.length === 0) return fallback;

  const camLeft = state.camera.x - params.screenWidth / 2;
  const camRight = state.camera.x + params.screenWidth / 2;
  const viewWorldH = params.visibleFloors * params.floorHeight;
  const camBottom = state.camera.y - viewWorldH / 2;
  const camTop = state.camera.y + viewWorldH / 2;
  const verticallyVisible = floor.baseY + floor.height > camBottom && floor.baseY < camTop;

  const candidates: Array<{ x: number; minX: number; maxX: number; outOfSight: boolean }> = [];
  for (const seg of segments) {
    const samplePositions = [seg.minX + 0.04, (seg.minX + seg.maxX) * 0.5, seg.maxX - 0.04];
    for (const sx of samplePositions) {
      const clampedX = Math.max(seg.minX, Math.min(seg.maxX, sx));
      const horizontallyVisible = clampedX >= camLeft && clampedX <= camRight;
      const outOfSight = !(verticallyVisible && horizontallyVisible);
      candidates.push({ x: clampedX, minX: seg.minX, maxX: seg.maxX, outOfSight });
    }
  }

  const preferred = candidates.filter((c) => c.outOfSight);
  const pool = preferred.length > 0 ? preferred : candidates;
  const pick = pool[Math.floor(randFloat(state, 0, pool.length))];
  return { x: pick.x, minX: pick.minX, maxX: pick.maxX };
}

/**
 * Picks an accessible respawn point for John following Spec §2:
 * draw a floor first, exclude spawn points overlapping living terrorists (when any are free),
 * and choose the point farthest from the nearest living terrorist.
 * Falls back to John's death position when no terrorists exist (isolated tests).
 */
export function pickJohnRespawnPoint(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): { floorIndex: number; x: number; y: number } {
  const { building, john, terrorists } = state;
  const livingTerrorists = terrorists.filter((t) => t.alive);

  if (livingTerrorists.length === 0) {
    const floorIndex = Math.max(0, Math.min(building.floorCount - 1, Math.floor((john.deathY + EPS) / building.floorHeight)));
    const floor = building.floors[floorIndex];
    const halfW = params.johnWidth / 2;
    let x = Math.max(halfW, Math.min(floor.width - halfW, john.deathX));
    for (const obs of floor.obstacles) {
      if (x + halfW > obs.x + EPS && x - halfW < obs.x + obs.width - EPS && obs.y <= floor.baseY + EPS) {
        const leftOption = obs.x - halfW - 0.01;
        const rightOption = obs.x + obs.width + halfW + 0.01;
        if (leftOption >= halfW) x = leftOption;
        else if (rightOption <= floor.width - halfW) x = rightOption;
      }
    }
    return { floorIndex, x, y: floor.baseY };
  }

  const drawnFloorIndex = Math.floor(randFloat(state, 0, building.floorCount));
  const floor = building.floors[drawnFloorIndex];
  const overlapWidth = params.johnWidth;

  const glassFree = floor.spawnPoints.filter(
    (spX) => !isXOnGlass(spX, floor, params.johnWidth / 2),
  );
  const accessible = glassFree.length > 0 ? glassFree : floor.spawnPoints;

  const nonOverlapping = accessible.filter(
    (spX) =>
      !livingTerrorists.some(
        (t) => t.floorIndex === drawnFloorIndex && Math.abs(t.x - spX) < overlapWidth,
      ),
  );
  const candidates = nonOverlapping.length > 0 ? nonOverlapping : accessible;

  let bestX = candidates[0] ?? params.spawnX;
  let bestMinDist = -1;
  for (const spX of candidates) {
    let nearest = Infinity;
    for (const t of livingTerrorists) {
      const d = Math.hypot(t.x - spX, t.y - floor.baseY);
      if (d < nearest) nearest = d;
    }
    const score = nearest + randFloat(state, 0, 0.001);
    if (score > bestMinDist) {
      bestMinDist = score;
      bestX = spX;
    }
  }

  return {
    floorIndex: drawnFloorIndex,
    x: bestX,
    y: floor.baseY,
  };
}

function processNoises(
  state: SimState,
  noises: readonly NoiseEvent[],
  params: SimParams,
): void {
  if (noises.length === 0) return;

  for (const noise of noises) {
    const range = getHearingRange(noise.source, params);
    for (const t of state.terrorists) {
      if (!t.alive) continue;
      if (t.floorIndex !== noise.floorIndex) continue;
      if (t.staggerRemaining > TIMER_EPS) continue;
      if (t.mode === 'chase') continue; // Already visually locked on John
      const dist = Math.abs(noise.x - t.x);
      if (dist <= range + EPS) {
        // Sound turns the terrorist toward the noise source without identifying who shot
        if (Math.abs(noise.x - t.x) > EPS) {
          t.facing = noise.x >= t.x ? 1 : -1;
        }
        t.indicator = 'question';
        t.indicatorRemaining = params.terroristIndicatorDurationSec;
      }
    }
  }
}

export function resetJumpShot(t: TerroristState, floorBaseY: number): void {
  t.jumpShotTelegraphRemaining = 0;
  t.jumpShotElapsed = 0;
  t.jumpShotActive = false;
  t.jumpShotFired = false;
  t.y = floorBaseY;
}

/**
 * Checks whether a terrorist's horizontal shot from the jump-shot apex height
 * would be blocked by an ally or solid obstacle before reaching `targetDist`.
 */
function checkApexLineOfFire(
  shooter: TerroristState,
  angle: number,
  terrorists: readonly TerroristState[],
  floor: FloorState,
  targetDist: number,
  params: SimParams,
): { allyBlocked: boolean; obstacleBlocked: boolean } {
  const apexProbe: TerroristState = {
    ...shooter,
    y: floor.baseY + params.terroristJumpShotApexHeight,
    crouching: false,
  };
  return checkLineOfFire(apexProbe, angle, terrorists, floor, targetDist, params);
}

/**
 * Checks whether John is standing/crouching on an elevated platform above the
 * terrorist's standing horizontal line of fire (e.g. wood or metal crate, NOT a desk).
 */
function isJohnOnElevatedPlatform(
  john: JohnState,
  floor: FloorState,
  params: SimParams,
): boolean {
  const standingMuzzleY = floor.baseY + params.johnHeight * params.muzzleHeightFraction;
  return john.grounded && john.y > standingMuzzleY + EPS;
}

function findNearestThreatGrenade(
  t: TerroristState,
  grenades: readonly GrenadeState[],
  floor: FloorState,
  params: SimParams,
): GrenadeState | null {
  if (grenades.length === 0) return null;
  const maxRange = params.terroristGrenadeFleeRange;
  const corridor = corridorForFloor(floor);
  const eyeY = t.y + params.johnHeight * params.muzzleHeightFraction;
  let nearest: GrenadeState | null = null;
  let nearestDist = Infinity;

  for (const g of grenades) {
    if (g.floorIndex !== t.floorIndex) continue;
    const dx = Math.abs(g.x - t.x);
    if (dx > maxRange + EPS || dx >= nearestDist) continue;

    // Check whether a solid obstacle blocks immediate perception of the grenade
    const vx = g.x - t.x;
    const vy = g.y - eyeY;
    const dist = Math.hypot(vx, vy);
    if (dist > EPS) {
      const hit = raycastCorridor(t.x, eyeY, vx / dist, vy / dist, dist, corridor);
      if (hit && hit.distance < dist - params.grenadeHitRadius - EPS) {
        continue;
      }
    }

    nearestDist = dx;
    nearest = g;
  }
  return nearest;
}

export function stepTerrorists(
  state: SimState,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const { building, john, terrorists } = state;

  // Snapshot and clear queued noises for this tick
  const noises = state.pendingNoises.slice();
  state.pendingNoises.length = 0;

  // Process sounds heard individually by each terrorist on the same floor
  processNoises(state, noises, params);

  const patrolSpeed = params.maxWalkSpeed * params.terroristPatrolSpeedFactor;
  const chaseSpeed = params.maxWalkSpeed * params.terroristChaseSpeedFactor;
  const diedThisTick = new Set<string>();
  for (const ev of state.events) {
    if (ev.type === 'death') diedThisTick.add(ev.targetId);
  }

  for (const t of terrorists) {
    t.hitFlashRemaining = decrementTimer(t.hitFlashRemaining, dt);
    t.flinchRemaining = decrementTimer(t.flinchRemaining, dt);
    t.indicatorRemaining = decrementTimer(t.indicatorRemaining, dt);
    if (t.indicatorRemaining <= TIMER_EPS) {
      t.indicator = null;
    }
    t.fireCooldown = decrementTimer(t.fireCooldown, dt);
    t.jumpShotCooldown = decrementTimer(t.jumpShotCooldown, dt);
    t.alertRemaining = decrementTimer(t.alertRemaining, dt);

    if (!t.alive) {
      t.vx = 0;
      if (diedThisTick.has(t.id)) continue;
      t.respawnRemaining = Math.max(0, t.respawnRemaining - dt);
      if (t.respawnRemaining <= TIMER_EPS) {
        const floor = building.floors[t.floorIndex];
        const spot = pickTerroristRespawnPosition(state, t, floor, params);
        t.x = spot.x;
        t.y = floor.baseY;
        t.patrolMinX = spot.minX;
        t.patrolMaxX = spot.maxX;
        t.vx = 0;
        t.facing = randFloat(state, 0, 1) < 0.5 ? -1 : 1;
        t.crouching = false;
        t.openingShotFired = false;
        t.alertRemaining = 0;
        t.hp = t.maxHp;
        t.alive = true;
        t.respawnRemaining = 0;
        t.mode = 'patrol';
        t.pauseRemaining = 0;
        t.lastKnownX = null;
        t.investigateRemaining = 0;
        t.windupRemaining = 0;
        t.windingUp = false;
        t.fireCooldown = 0;
        t.hitFlashRemaining = 0;
        t.staggerRemaining = 0;
        t.flinchRemaining = 0;
        t.indicator = null;
        t.indicatorRemaining = 0;
        resetJumpShot(t, floor.baseY);
        t.jumpShotCooldown = 0;
        t.vest = randFloat(state, 0, 1) < params.vestSpawnChance ? params.vestMaxDurability : 0;
        t.hasCard = false;
        const respawnGrenade = randFloat(state, 0, 1) < params.terroristGrenadeChance;
        t.specialWeapon = respawnGrenade ? 'grenade' : null;
        t.specialAmmo = respawnGrenade ? 1 : 0;
        t.burstRemaining = 0;
        t.burstShotTimer = 0;
        state.events.push({ type: 'respawn', targetId: t.id, x: t.x, y: t.y });
      }
      continue;
    }

    const floor: FloorState = building.floors[t.floorIndex];
    const wasStaggered = t.staggerRemaining > TIMER_EPS;
    t.staggerRemaining = decrementTimer(t.staggerRemaining, dt);
    if (t.staggerRemaining > TIMER_EPS) {
      t.vx = 0;
      t.windingUp = false;
      t.windupRemaining = 0;
      t.crouching = false;
      t.openingShotFired = false;
      t.alertRemaining = 0;
      t.flinchRemaining = 0;
      t.indicator = null;
      t.indicatorRemaining = 0;
      t.burstRemaining = 0;
      t.burstShotTimer = 0;
      resetJumpShot(t, floor.baseY);
      continue;
    }

    // Brief tactile flinch on direct HP hit (pauses ground advance without resetting windup, openingShotFired, or freezing mid-air jump-shot physics)
    if (t.flinchRemaining > TIMER_EPS && !t.jumpShotActive) {
      t.vx = 0;
      continue;
    }

    // Finish any active machine gun burst (rounds 2 and 3 separated by 0.1 s)
    if (t.burstRemaining > 0 && t.specialWeapon === 'machine_gun' && t.specialAmmo > 0) {
      t.burstShotTimer = decrementTimer(t.burstShotTimer, dt);
      if (t.burstShotTimer <= TIMER_EPS) {
        fireTerroristMachineGunRound(state, t, params);
        if (t.burstRemaining > 0) {
          t.burstRemaining -= 1;
          t.burstShotTimer = t.burstRemaining > 0 ? params.machineGunBurstShotIntervalSec : 0;
        }
      }
    } else if (t.burstRemaining > 0) {
      t.burstRemaining = 0;
      t.burstShotTimer = 0;
    }

    const seesJohn = canTerroristSeeJohn(t, john, floor, params);

    // Active in-place vertical jump-shot hop (never moves horizontally or crosses obstacles)
    if (t.jumpShotActive) {
      t.vx = 0;
      t.crouching = false;
      t.jumpShotElapsed += dt;
      const duration = params.terroristJumpShotDurationSec;
      const progress = Math.min(1, t.jumpShotElapsed / duration);
      t.y = floor.baseY + 4 * params.terroristJumpShotApexHeight * progress * (1 - progress);

      if (seesJohn && Math.abs(john.x - t.x) > EPS) {
        t.facing = john.x >= t.x ? 1 : -1;
      }

      if (progress >= 0.5 && !t.jumpShotFired) {
        if (seesJohn) {
          const aimAngle = t.facing > 0 ? 0 : Math.PI;
          const targetDist = Math.abs(john.x - t.x);
          const { allyBlocked, obstacleBlocked } = checkLineOfFire(
            t,
            aimAngle,
            terrorists,
            floor,
            targetDist,
            params,
          );
          if (!allyBlocked && !obstacleBlocked) {
            fireTerroristPistol(state, t, params);
            t.openingShotFired = true;
            t.windingUp = false;
            t.fireCooldown = params.terroristPistolCooldownSec;
          }
        }
        t.jumpShotFired = true;
      }

      if (progress >= 1 - EPS) {
        resetJumpShot(t, floor.baseY);
        t.jumpShotCooldown = params.terroristJumpShotCooldownSec;
      }
      continue;
    }

    // Tactical grenade evasion: interrupt firing/crouching/jump-shot telegraph and flee at 100% speed
    const threatGrenade = findNearestThreatGrenade(t, state.grenades, floor, params);
    if (threatGrenade) {
      t.crouching = false;
      t.windingUp = false;
      t.windupRemaining = 0;
      t.jumpShotTelegraphRemaining = 0;
      t.pauseRemaining = 0;
      const awayDir: Facing = t.x >= threatGrenade.x ? 1 : -1;
      t.facing = awayDir;
      const nextX = t.x + awayDir * chaseSpeed * dt;
      const clamped = Math.max(t.patrolMinX, Math.min(t.patrolMaxX, nextX));
      t.vx = (clamped - t.x) / dt;
      t.x = clamped;
      continue;
    }

    if (seesJohn) {
      const wasChasing = t.mode === 'chase';
      t.mode = 'chase';
      t.pauseRemaining = 0;
      t.investigateRemaining = 0;
      t.lastKnownX = Math.max(t.patrolMinX, Math.min(t.patrolMaxX, john.x));

      if (!wasChasing || wasStaggered) {
        const isAlertReacquire = !wasStaggered && t.alertRemaining > TIMER_EPS;
        t.crouching = false;
        t.windingUp = true;
        t.indicator = 'exclamation';
        t.indicatorRemaining = params.terroristIndicatorDurationSec;
        if (isAlertReacquire) {
          // Preserve openingShotFired and use short windup to punish peek-shooting
          t.windupRemaining = params.terroristAlertWindupSec;
        } else {
          t.openingShotFired = false;
          t.windupRemaining = randFloat(
            state,
            params.terroristReactionMinSec,
            params.terroristReactionMaxSec,
          );
        }
        t.alertRemaining = 0;
      }

      // Face toward John
      if (Math.abs(john.x - t.x) > EPS) {
        t.facing = john.x >= t.x ? 1 : -1;
      }

      const johnElevated = isJohnOnElevatedPlatform(john, floor, params);
      const dxToJohn = john.x - t.x;
      const targetDist = Math.abs(dxToJohn);
      const aimAngle = t.facing > 0 ? 0 : Math.PI;

      // Elevated-platform reaction (e.g. wood or metal crates above standing shot height).
      // Grenade carriers prioritize throwing a grenade to flush John off the platform.
      if (johnElevated) {
        if (
          t.specialWeapon === 'grenade' &&
          t.specialAmmo > 0 &&
          targetDist <= params.terroristGrenadeMaxRange + EPS
        ) {
          t.vx = 0;
          t.crouching = false;
          if (t.windingUp) {
            t.windupRemaining = decrementTimer(t.windupRemaining, dt);
          }
          const readyToThrow = t.windingUp
            ? t.windupRemaining <= TIMER_EPS
            : t.fireCooldown <= TIMER_EPS;
          if (readyToThrow) {
            throwTerroristGrenade(state, t, targetDist, params);
          }
          continue;
        }

        t.crouching = false;

        if (t.jumpShotTelegraphRemaining > TIMER_EPS) {
          t.vx = 0;
          t.jumpShotTelegraphRemaining = decrementTimer(t.jumpShotTelegraphRemaining, dt);
          if (t.jumpShotTelegraphRemaining <= TIMER_EPS) {
            t.jumpShotActive = true;
            t.jumpShotElapsed = 0;
            t.jumpShotFired = false;
          }
          continue;
        }

        const inEngageRange = targetDist <= params.terroristEngageDistance + EPS;
        if (inEngageRange && t.jumpShotCooldown <= TIMER_EPS) {
          const apexCheck = checkApexLineOfFire(t, aimAngle, terrorists, floor, targetDist, params);
          if (!apexCheck.allyBlocked && !apexCheck.obstacleBlocked) {
            t.vx = 0;
            t.jumpShotTelegraphRemaining = params.terroristJumpShotTelegraphSec;
            t.windingUp = false;
            continue;
          }
        }

        const dir: Facing = dxToJohn >= 0 ? 1 : -1;
        const targetBound = dir > 0 ? t.patrolMaxX : t.patrolMinX;
        const atPlatformBase = Math.abs(t.x - targetBound) <= EPS;
        // Advance at 100% speed toward the base only beyond engage range, during cooldown, or when apex line is blocked.
        if (!atPlatformBase) {
          const nextX = t.x + dir * chaseSpeed * dt;
          const clamped = Math.max(t.patrolMinX, Math.min(t.patrolMaxX, nextX));
          t.vx = (clamped - t.x) / dt;
          t.x = clamped;
        } else {
          t.vx = 0;
        }
        continue;
      }

      // Cancel any pending jump-shot telegraph if John drops off the elevated platform
      t.jumpShotTelegraphRemaining = 0;

      // Adapt posture: first shot in an encounter is always standing (high shot).
      // Only crouch to fire low shots when John is crouched on the SAME floor level
      // (never when John is elevated on a desk, where standing high shots still hit).
      const johnOnFloorLevel = john.y <= floor.baseY + EPS;
      t.crouching = t.openingShotFired && john.crouching && johnOnFloorLevel;

      // Combat: evaluate line of fire and engagement distance before moving or shooting
      const { allyBlocked, obstacleBlocked } = checkLineOfFire(
        t,
        aimAngle,
        terrorists,
        floor,
        targetDist,
        params,
      );
      const hasCleanShot = !allyBlocked && !obstacleBlocked;
      const inEngageRange = targetDist <= params.terroristEngageDistance + EPS;

      // Plant feet to shoot when crouched or within engagement distance with a clean line of fire.
      // Otherwise advance at 100% speed until regaining a clean shot within range.
      if (!t.crouching && !(inEngageRange && hasCleanShot)) {
        const dir = dxToJohn >= 0 ? 1 : -1;
        const nextX = t.x + dir * chaseSpeed * dt;
        const clamped = Math.max(t.patrolMinX, Math.min(t.patrolMaxX, nextX));
        t.vx = (clamped - t.x) / dt;
        t.x = clamped;
      } else {
        t.vx = 0;
      }

      // Initial reaction windup (0.4..0.7 s), then 0.80 s pistol / 1.5 s MG burst / single grenade
      if (t.windingUp) {
        t.windupRemaining = decrementTimer(t.windupRemaining, dt);
      }
      const readyToFire = t.windingUp
        ? t.windupRemaining <= TIMER_EPS
        : t.fireCooldown <= TIMER_EPS;
      if (readyToFire && t.burstRemaining === 0) {
        if (
          t.specialWeapon === 'grenade' &&
          t.specialAmmo > 0 &&
          targetDist >= params.terroristGrenadeMinRange - EPS &&
          targetDist <= params.terroristGrenadeMaxRange + EPS
        ) {
          throwTerroristGrenade(state, t, targetDist, params);
        } else if (t.specialWeapon === 'machine_gun' && t.specialAmmo > 0 && !allyBlocked) {
          const burstCount = Math.min(params.machineGunBurstSize, t.specialAmmo);
          fireTerroristMachineGunRound(state, t, params);
          if (t.specialWeapon === 'machine_gun' && burstCount > 1 && t.specialAmmo > 0) {
            t.burstRemaining = burstCount - 1;
            t.burstShotTimer = params.machineGunBurstShotIntervalSec;
          }
          t.openingShotFired = true;
          t.windingUp = false;
          t.fireCooldown = params.machineGunTerroristBurstCooldownSec;
        } else if (!allyBlocked) {
          const isOpeningAgainstCrouched = !t.openingShotFired && john.crouching && johnOnFloorLevel;
          fireTerroristPistol(state, t, params);
          t.openingShotFired = true;
          t.windingUp = false;
          t.fireCooldown = isOpeningAgainstCrouched
            ? params.terroristCrouchAdaptCooldownSec
            : params.terroristPistolCooldownSec;
        }
      }
      continue;
    }

    // Lost visual contact with John: enter alert window (preserving openingShotFired), stand up, cancel jump-shot telegraph
    if (t.mode === 'chase') {
      t.mode = 'investigate';
      t.crouching = false;
      t.windingUp = false;
      t.jumpShotTelegraphRemaining = 0;
      t.investigateRemaining = params.terroristInvestigateWaitSec;
      t.alertRemaining = params.terroristAlertDurationSec;
    } else if (t.alertRemaining <= TIMER_EPS) {
      t.openingShotFired = false;
    }

    if (t.mode === 'investigate') {
      const targetX = t.lastKnownX ?? t.x;
      const distX = targetX - t.x;
      if (Math.abs(distX) > 0.01) {
        const dir: Facing = distX >= 0 ? 1 : -1;
        t.facing = dir;
        const step = dir * chaseSpeed * dt;
        const rawNext = Math.abs(step) >= Math.abs(distX) ? targetX : t.x + step;
        const clamped = Math.max(t.patrolMinX, Math.min(t.patrolMaxX, rawNext));
        t.vx = (clamped - t.x) / dt;
        t.x = clamped;
        // If blocked by patrol bound, start waiting right here
        if (Math.abs(clamped - targetX) > 0.01 && (clamped <= t.patrolMinX + EPS || clamped >= t.patrolMaxX - EPS)) {
          t.lastKnownX = clamped;
        }
      } else {
        t.vx = 0;
        t.investigateRemaining = decrementTimer(t.investigateRemaining, dt);
        if (t.investigateRemaining <= TIMER_EPS) {
          t.mode = 'patrol';
          t.lastKnownX = null;
          t.pauseRemaining = 0;
        }
      }
      continue;
    }

    // Patrol mode: 60% speed, random pauses 0.5..2 s, reverse at patrol bounds
    if (t.pauseRemaining > TIMER_EPS) {
      t.vx = 0;
      t.pauseRemaining = decrementTimer(t.pauseRemaining, dt);
      continue;
    }

    const nextX = t.x + t.facing * patrolSpeed * dt;
    if (nextX >= t.patrolMaxX - EPS) {
      t.x = t.patrolMaxX;
      t.vx = 0;
      t.facing = -1;
      t.pauseRemaining = randFloat(state, params.terroristPauseMinSec, params.terroristPauseMaxSec);
    } else if (nextX <= t.patrolMinX + EPS) {
      t.x = t.patrolMinX;
      t.vx = 0;
      t.facing = 1;
      t.pauseRemaining = randFloat(state, params.terroristPauseMinSec, params.terroristPauseMaxSec);
    } else {
      t.x = nextX;
      t.vx = t.facing * patrolSpeed;
    }
  }
}
