import { applyBallisticOrExplosiveDamage } from './equipment.js';
import { raycastCorridor, segmentIntersectsAabb } from './geometry.js';
import { DEFAULT_SIM_PARAMS, deriveJumpKinematics, type SimParams } from './params.js';
import { nextRandom } from './rng.js';
import { TIMER_EPS, decrementTimer } from './terrorists.js';
import type {
  BulletState,
  CorridorState,
  Facing,
  FinalistLaunchState,
  GlassPatch,
  Obstacle,
  PlayerInput,
  RaceSegmentTemplate,
  RaceShooterState,
  RaceState,
  SimState,
  Vec2,
} from './types.js';

const EPS = 1e-6;
/** Exact millisecond tolerance so 50.000 s inclusive wins and 50.001 s loses */
export const RACE_TIME_EPS = 1e-6;

const SECTOR_1_SEGMENTS: readonly RaceSegmentTemplate[] = [
  {
    id: 's1-a',
    sectorIndex: 0,
    width: 5,
    obstacles: [
      { kind: 'desk', material: 'wood', x: 1.05, y: 0, width: 0.22, height: 0.095 },
      { kind: 'crate', material: 'wood', x: 2.1, y: 0, width: 0.11, height: 0.115, hp: 3, maxHp: 3 },
      { kind: 'platform', material: 'metal', x: 2.75, y: 0.048, width: 0.42, height: 0.016 },
      { kind: 'desk', material: 'wood', x: 3.9, y: 0, width: 0.22, height: 0.095 },
    ],
    glassPatches: [
      { offsetX: 1.52, width: 0.14 },
      { offsetX: 3.38, width: 0.16 },
    ],
    shooters: [
      { offsetX: 4.55, y: 0, pose: 'crouched', shotHeight: 'low' },
    ],
  },
  {
    id: 's1-b',
    sectorIndex: 0,
    width: 5,
    obstacles: [
      { kind: 'desk', material: 'wood', x: 0.92, y: 0, width: 0.22, height: 0.095 },
      { kind: 'platform', material: 'metal', x: 1.85, y: 0.048, width: 0.4, height: 0.016 },
      { kind: 'metal_crate', material: 'metal', x: 2.85, y: 0, width: 0.11, height: 0.115 },
      { kind: 'desk', material: 'wood', x: 4.15, y: 0, width: 0.22, height: 0.095 },
    ],
    glassPatches: [
      { offsetX: 1.38, width: 0.13 },
      { offsetX: 3.32, width: 0.15 },
    ],
    shooters: [
      { offsetX: 3.85, y: 0, pose: 'crouched', shotHeight: 'low' },
    ],
  },
];

const SECTOR_2_SEGMENTS: readonly RaceSegmentTemplate[] = [
  {
    id: 's2-a',
    sectorIndex: 1,
    width: 5,
    obstacles: [
      { kind: 'desk', material: 'wood', x: 0.85, y: 0, width: 0.22, height: 0.095 },
      // Wood crate protects the standing shooter behind it (riser top 0.02 -> muzzle 0.1288 > 0.115)
      { kind: 'crate', material: 'wood', x: 1.9, y: 0, width: 0.11, height: 0.115, hp: 3, maxHp: 3 },
      { kind: 'platform', material: 'metal', x: 2.04, y: 0.004, width: 0.22, height: 0.016 },
      { kind: 'platform', material: 'metal', x: 2.95, y: 0.048, width: 0.48, height: 0.016 },
      { kind: 'metal_crate', material: 'metal', x: 4.25, y: 0, width: 0.11, height: 0.115 },
    ],
    glassPatches: [
      { offsetX: 1.32, width: 0.14 },
      { offsetX: 3.62, width: 0.15 },
    ],
    shooters: [
      { offsetX: 2.15, y: 0.02, pose: 'standing_crate', shotHeight: 'high' },
      { offsetX: 4.02, y: 0, pose: 'crouched', shotHeight: 'low' },
    ],
  },
  {
    id: 's2-b',
    sectorIndex: 1,
    width: 5,
    obstacles: [
      { kind: 'metal_crate', material: 'metal', x: 0.9, y: 0, width: 0.11, height: 0.115 },
      // Mezzanine scaffold at 0.048 (chest muzzle 0.1568 hits standing John, misses crouched John)
      { kind: 'platform', material: 'metal', x: 1.65, y: 0.032, width: 0.56, height: 0.016 },
      { kind: 'desk', material: 'wood', x: 2.75, y: 0, width: 0.22, height: 0.095 },
      { kind: 'crate', material: 'wood', x: 3.85, y: 0, width: 0.11, height: 0.115, hp: 3, maxHp: 3 },
    ],
    glassPatches: [
      { offsetX: 1.25, width: 0.14 },
      { offsetX: 2.38, width: 0.15 },
      { offsetX: 3.22, width: 0.14 },
    ],
    shooters: [
      { offsetX: 1.98, y: 0.048, pose: 'mezzanine', shotHeight: 'high' },
      { offsetX: 3.58, y: 0, pose: 'crouched', shotHeight: 'low' },
    ],
  },
];

const SECTOR_3_SEGMENTS: readonly RaceSegmentTemplate[] = [
  {
    id: 's3-a',
    sectorIndex: 2,
    width: 5,
    obstacles: [
      { kind: 'desk', material: 'wood', x: 0.65, y: 0, width: 0.22, height: 0.095 },
      // Mezzanine shooter (high shot)
      { kind: 'platform', material: 'metal', x: 1.95, y: 0.032, width: 0.56, height: 0.016 },
      // Wood crate + riser for standing shooter near glass (high shot)
      { kind: 'crate', material: 'wood', x: 3.45, y: 0, width: 0.11, height: 0.115, hp: 3, maxHp: 3 },
      { kind: 'platform', material: 'metal', x: 3.59, y: 0.004, width: 0.22, height: 0.016 },
      { kind: 'desk', material: 'wood', x: 4.18, y: 0, width: 0.22, height: 0.095 },
    ],
    glassPatches: [
      { offsetX: 0.98, width: 0.13 },
      { offsetX: 2.85, width: 0.14 },
      { offsetX: 3.92, width: 0.12 },
    ],
    shooters: [
      { offsetX: 1.38, y: 0, pose: 'crouched', shotHeight: 'low' },
      { offsetX: 2.28, y: 0.048, pose: 'mezzanine', shotHeight: 'high' },
      { offsetX: 3.7, y: 0.02, pose: 'standing_crate', shotHeight: 'high' },
    ],
  },
  {
    id: 's3-b',
    sectorIndex: 2,
    width: 5,
    obstacles: [
      { kind: 'platform', material: 'metal', x: 0.95, y: 0.032, width: 0.54, height: 0.016 },
      { kind: 'metal_crate', material: 'metal', x: 2.15, y: 0, width: 0.11, height: 0.115 },
      { kind: 'crate', material: 'wood', x: 3.55, y: 0, width: 0.11, height: 0.115, hp: 3, maxHp: 3 },
      { kind: 'platform', material: 'metal', x: 3.69, y: 0.004, width: 0.22, height: 0.016 },
    ],
    glassPatches: [
      { offsetX: 1.72, width: 0.14 },
      { offsetX: 3.12, width: 0.14 },
    ],
    shooters: [
      { offsetX: 1.25, y: 0.048, pose: 'mezzanine', shotHeight: 'high' },
      { offsetX: 2.68, y: 0, pose: 'crouched', shotHeight: 'low' },
      { offsetX: 3.8, y: 0.02, pose: 'standing_crate', shotHeight: 'high' },
    ],
  },
];

export const RACE_SEGMENT_LIBRARY: readonly (readonly RaceSegmentTemplate[])[] = [
  SECTOR_1_SEGMENTS,
  SECTOR_2_SEGMENTS,
  SECTOR_3_SEGMENTS,
];

/** Returns the muzzle world position for a race shooter based on its shotHeight and feet Y. */
export function getRaceShooterMuzzle(
  shooter: Pick<RaceShooterState, 'x' | 'y' | 'shotHeight'>,
  params: SimParams = DEFAULT_SIM_PARAMS,
): Vec2 {
  const frac =
    shooter.shotHeight === 'low' ? params.crouchedMuzzleHeightFraction : params.muzzleHeightFraction;
  return {
    x: shooter.x,
    y: shooter.y + params.johnHeight * frac,
  };
}

/**
 * Builds the 15-screen-width final race state by choosing one tested segment per sector
 * using the simulation RNG (reproducible per seed).
 */
export function buildRaceState(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): RaceState {
  const chosenIds: string[] = [];
  const obstacles: Obstacle[] = [];
  const glassPatches: GlassPatch[] = [];
  const shooters: RaceShooterState[] = [];
  const crouchH = params.johnHeight * params.crouchHeightFraction;

  let obstacleIdx = 1;
  let glassIdx = 1;
  let shooterIdx = 1;

  for (let sector = 0; sector < 3; sector += 1) {
    const pool = RACE_SEGMENT_LIBRARY[sector];
    const rand = nextRandom(state.rngState);
    state.rngState = rand.state;
    const pick = Math.floor(rand.value * pool.length) % pool.length;
    const tpl = pool[pick];
    const baseOffset = sector * params.raceSectorWidth;
    chosenIds.push(tpl.id);

    for (const obs of tpl.obstacles) {
      obstacles.push({
        id: `race-obs-${obstacleIdx++}`,
        kind: obs.kind,
        material: obs.material,
        x: baseOffset + obs.x,
        y: obs.y,
        width: obs.width,
        height: obs.height,
        ...(obs.hp !== undefined ? { hp: obs.hp } : {}),
        ...(obs.maxHp !== undefined ? { maxHp: obs.maxHp } : {}),
      });
    }

    for (const g of tpl.glassPatches) {
      glassPatches.push({
        id: `race-glass-${glassIdx++}`,
        floorIndex: 0,
        x: baseOffset + g.offsetX,
        width: g.width,
      });
    }

    for (const s of tpl.shooters) {
      shooters.push({
        id: `race-shooter-${shooterIdx++}`,
        sectorIndex: tpl.sectorIndex,
        x: baseOffset + s.offsetX,
        y: s.y,
        facing: -1,
        pose: s.pose,
        shotHeight: s.shotHeight,
        height: s.pose === 'crouched' ? crouchH : params.johnHeight,
        hp: params.raceShooterHp,
        alive: true,
        phase: 'idle',
        passed: false,
        warningRemaining: 0,
        fireCooldown: 0,
        hitFlashRemaining: 0,
      });
    }
  }

  return {
    elapsed: 0,
    timeLimitSec: params.raceTimeLimitSec,
    corridorWidth: params.raceCorridorWidth,
    sectorWidth: params.raceSectorWidth,
    ladderX: params.raceLadderX,
    ladderHalfWidth: params.raceLadderHalfWidth,
    segmentIds: chosenIds,
    obstacles,
    glassPatches,
    shooters,
    outcome: null,
    maxProgress: 0,
    resultRemaining: 0,
    scoreboardRemaining: 0,
  };
}

/**
 * Transitions the simulation into the final race phase.
 * Preserves equipped special weapon, ammo, sneakers, and vest durability from `finalistLaunch`
 * (without restoring durability), restores full HP, and discards all survival entities/events.
 */
export function startRace(
  state: SimState,
  finalistOverride?: FinalistLaunchState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const finalist: FinalistLaunchState = finalistOverride ??
    state.finalistLaunch ?? {
      hp: params.johnMaxHp,
      maxHp: params.johnMaxHp,
      specialWeapon: state.john.specialWeapon,
      specialAmmo: state.john.specialAmmo,
      sneakers: state.john.sneakers,
      vest: state.john.vest,
    };

  const race = buildRaceState(state, params);
  state.race = race;
  state.finalistLaunch = finalist;
  state.phase = 'race';
  state.classificationRemaining = 0;

  // Clear all survival-only state so no late building events leak into the race
  state.bullets.length = 0;
  state.grenades.length = 0;
  state.groundItems.length = 0;
  state.footprints.length = 0;
  state.pendingNoises.length = 0;
  state.machineGunRespawnRemaining = 0;
  for (const t of state.terrorists) {
    t.alive = false;
    t.respawnRemaining = 0;
  }

  const { john } = state;
  john.x = params.raceStartX;
  john.y = 0;
  john.vx = 0;
  john.vy = 0;
  john.facing = 1;
  john.floorIndex = 0;
  john.onStairId = null;
  john.stairIdleTimer = 0;
  john.crouching = false;
  john.grounded = true;
  john.standingOnId = 'floor';
  john.jumpElapsed = 0;
  john.jumpWasHeld = false;
  john.jumpBufferRemaining = 0;
  john.coyoteTimeRemaining = 0;
  john.alive = true;
  john.respawnRemaining = 0;
  john.spawnProtectionRemaining = 0;
  john.transportCooldownRemaining = 0;
  john.elevatorTrip = null;
  john.ductTrip = null;
  john.contextualAction = null;
  john.pistolCooldown = 0;
  john.pistolBufferRemaining = 0;
  john.hitFlashRemaining = 0;
  john.burstRemaining = 0;
  john.burstShotTimer = 0;
  john.weaponPickupCooldownRemaining = 0;
  john.preferTransportAfterSwap = false;
  john.grenadeCharging = false;
  john.grenadeChargeElapsed = 0;
  john.grenadeChargePower = 0;
  john.fireWasHeld = false;
  john.activeGlassId = null;
  john.activeGlassProtected = false;
  john.activeGlassPendingBreak = false;
  john.bloodTrailRemaining = 0;
  john.bloodFootprintCooldown = 0;
  john.stealthTargetId = null;
  john.hasCard = false;

  // Restore full HP, preserve equipment durability & special weapon/ammo verbatim
  john.maxHp = finalist.maxHp;
  john.hp = finalist.maxHp;
  john.specialWeapon = finalist.specialWeapon;
  john.specialAmmo = finalist.specialAmmo;
  john.sneakers = finalist.sneakers;
  john.vest = finalist.vest;

  state.corridor = {
    width: race.corridorWidth,
    floorHeight: params.floorHeight,
    baseY: 0,
    obstacles: race.obstacles,
  };

  state.camera.x = clampRaceCameraX(john.x, race.corridorWidth, params.screenWidth);
  state.camera.y = params.floorHeight * 0.5;
  state.camera.lookAhead = 0;

  state.events.push({
    type: 'race_started',
    finalist,
    segmentIds: race.segmentIds,
  });
}

function clampRaceCameraX(rawX: number, corridorWidth: number, screenWidth: number): number {
  const half = screenWidth / 2;
  if (corridorWidth <= screenWidth) return corridorWidth / 2;
  return Math.max(half, Math.min(corridorWidth - half, rawX));
}

function raceCorridorState(race: RaceState, params: SimParams): CorridorState {
  return {
    width: race.corridorWidth,
    floorHeight: params.floorHeight,
    baseY: 0,
    obstacles: race.obstacles,
  };
}

/**
 * Checks whether John is touching the roof ladder at the end of the corridor.
 */
export function isJohnTouchingRaceLadder(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const race = state.race;
  if (!race || !state.john.alive) return false;
  const halfW = params.johnWidth / 2;
  const johnLeft = state.john.x - halfW;
  const johnRight = state.john.x + halfW;
  const ladderLeft = race.ladderX - race.ladderHalfWidth;
  const ladderRight = race.ladderX + race.ladderHalfWidth;
  return johnRight >= ladderLeft - EPS && johnLeft <= ladderRight + EPS;
}

function finishRaceVictory(state: SimState, params: SimParams): void {
  const race = state.race;
  if (!race || race.outcome !== null) return;
  race.outcome = 'victory';
  race.maxProgress = 1;
  state.stats.raceProgress = 1;
  state.stats.sessionWins += 1;
  race.resultRemaining = params.raceVictoryBannerSec;
  state.phase = 'victory';
  state.bullets.length = 0;
  state.grenades.length = 0;
  state.john.vx = 0;
  state.john.vy = 0;
  state.events.push({
    type: 'race_victory',
    time: race.elapsed,
    progress: 1,
  });
}

function finishRaceDefeat(
  state: SimState,
  cause: 'death' | 'timeout',
  params: SimParams,
): void {
  const race = state.race;
  if (!race || race.outcome !== null) return;
  race.outcome = cause;
  race.resultRemaining = params.raceDefeatBannerSec;
  state.phase = 'defeat';
  state.bullets.length = 0;
  state.grenades.length = 0;
  state.john.vx = 0;
  state.john.vy = 0;
  state.events.push({
    type: 'race_defeat',
    time: race.elapsed,
    cause,
    progress: race.maxProgress,
  });
}

function fireRaceShooterBullet(
  state: SimState,
  shooter: RaceShooterState,
  params: SimParams,
): void {
  const muzzle = getRaceShooterMuzzle(shooter, params);
  const vx = shooter.facing * params.bulletSpeed;
  state.bullets.push({
    id: state.nextBulletId++,
    ownerId: shooter.id,
    x: muzzle.x,
    y: muzzle.y,
    vx,
    vy: 0,
    remainingRange: params.bulletMaxRange,
    shotHeight: shooter.shotHeight,
  });
  state.events.push({
    type: 'shot',
    ownerId: shooter.id,
    x: muzzle.x,
    y: muzzle.y,
    angle: shooter.facing > 0 ? 0 : Math.PI,
    shotHeight: shooter.shotHeight,
    weapon: 'pistol',
  });
}

function stepRaceShooters(
  state: SimState,
  dt: number,
  params: SimParams,
): void {
  const race = state.race;
  if (!race) return;
  const { john } = state;

  for (const shooter of race.shooters) {
    shooter.hitFlashRemaining = decrementTimer(shooter.hitFlashRemaining, dt);
    if (!shooter.alive) {
      shooter.phase = 'deactivated';
      continue;
    }

    const inFrontZone =
      john.x >= shooter.x - params.raceShooterActivationRange - EPS && john.x <= shooter.x + EPS;
    const isBeyond = john.x > shooter.x + EPS;

    if (isBeyond) {
      // Crossing past interrupts the attack immediately
      shooter.passed = true;
      shooter.phase = 'deactivated';
      shooter.warningRemaining = 0;
      shooter.fireCooldown = 0;
      continue;
    }

    if (inFrontZone) {
      if (shooter.phase === 'idle' || shooter.phase === 'deactivated') {
        // First entry OR retreating back after passing triggers a full 0.7 s warning
        shooter.passed = false;
        shooter.phase = 'warning';
        shooter.warningRemaining = params.raceShooterWarningSec;
        shooter.fireCooldown = 0;
        state.events.push({
          type: 'race_shooter_warning',
          shooterId: shooter.id,
          x: shooter.x,
          y: shooter.y,
          shotHeight: shooter.shotHeight,
        });
      }
    }

    // Once activated (before passing), pulling back further does NOT reset warning or cadence
    if (shooter.phase === 'warning') {
      shooter.warningRemaining = decrementTimer(shooter.warningRemaining, dt);
      if (shooter.warningRemaining <= TIMER_EPS) {
        shooter.warningRemaining = 0;
        shooter.phase = 'firing';
        fireRaceShooterBullet(state, shooter, params);
        shooter.fireCooldown = params.raceShooterFireIntervalSec;
      }
    } else if (shooter.phase === 'firing') {
      shooter.fireCooldown = decrementTimer(shooter.fireCooldown, dt);
      if (shooter.fireCooldown <= TIMER_EPS) {
        fireRaceShooterBullet(state, shooter, params);
        shooter.fireCooldown = params.raceShooterFireIntervalSec;
      }
    }
  }
}

function damageRaceCrate(
  state: SimState,
  obstacleId: string,
  damage: number,
  hitX: number,
  hitY: number,
): void {
  const race = state.race;
  if (!race) return;
  const idx = race.obstacles.findIndex((o) => o.id === obstacleId);
  if (idx === -1) return;
  const obs = race.obstacles[idx];
  if (obs.kind !== 'crate' || obs.material === 'metal') return;
  const maxHp = obs.maxHp ?? 3;
  const nextHp = Math.max(0, (obs.hp ?? maxHp) - damage);
  obs.hp = nextHp;
  if (nextHp <= 0) {
    race.obstacles.splice(idx, 1);
    state.events.push({
      type: 'crate_break',
      obstacleId: obs.id,
      floorIndex: 0,
      x: obs.x,
      y: obs.y,
      width: obs.width,
      height: obs.height,
    });
  } else {
    state.events.push({
      type: 'crate_hit',
      obstacleId: obs.id,
      x: hitX,
      y: hitY,
      remainingHp: nextHp,
      maxHp,
    });
  }
}

function detonateRaceExplosion(
  state: SimState,
  x: number,
  y: number,
  ownerId: string,
  params: SimParams,
): void {
  const race = state.race;
  if (!race) return;
  const radius = params.explosionRadius;
  const corridor = raceCorridorState(race, params);

  state.events.push({
    type: 'explosion',
    ownerId,
    floorIndex: 0,
    x,
    y,
    radius,
  });

  // Damage destructible wood crates within blast radius
  const cratesToDamage: { id: string; dist: number; cx: number; cy: number }[] = [];
  for (const obs of race.obstacles) {
    if (obs.kind !== 'crate' || obs.material === 'metal') continue;
    const cx = obs.x + obs.width * 0.5;
    const cy = obs.y + obs.height * 0.5;
    const dist = Math.hypot(cx - x, cy - y);
    if (dist <= radius + EPS) {
      cratesToDamage.push({ id: obs.id, dist, cx, cy });
    }
  }
  for (const c of cratesToDamage) {
    const damage = c.dist <= radius / 3 + EPS ? 3 : c.dist <= (2 * radius) / 3 + EPS ? 2 : 1;
    damageRaceCrate(state, c.id, damage, c.cx, c.cy);
  }

  // Damage race shooters (1 HP, no vest, no drops)
  for (const shooter of race.shooters) {
    if (!shooter.alive) continue;
    const targetY = shooter.y + shooter.height * 0.5;
    const dx = shooter.x - x;
    const dy = targetY - y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius + EPS) continue;
    if (dist > EPS && raycastCorridor(x, y, dx / dist, dy / dist, dist, corridor)) continue;
    shooter.alive = false;
    shooter.hp = 0;
    shooter.phase = 'deactivated';
    state.stats.raceShootersEliminated += 1;
    state.events.push({ type: 'death', targetId: shooter.id, x: shooter.x, y: shooter.y });
  }

  // Damage John (self-damage allowed; vest absorbs damage and halves knockback impulse!)
  const { john } = state;
  if (john.alive) {
    const johnH = john.crouching ? params.johnHeight * params.crouchHeightFraction : params.johnHeight;
    const targetY = john.y + johnH * 0.5;
    const dx = john.x - x;
    const dy = targetY - y;
    const dist = Math.hypot(dx, dy);
    if (dist <= radius + EPS) {
      const blocked =
        dist > EPS && raycastCorridor(x, y, dx / dist, dy / dist, dist, corridor) !== null;
      if (!blocked) {
        const damage = dist <= radius / 3 + EPS ? 3 : dist <= (2 * radius) / 3 + EPS ? 2 : 1;
        const hadVestBefore = john.vest > 0;
        const res = applyBallisticOrExplosiveDamage(
          state,
          'john',
          damage,
          john.x,
          targetY,
          ownerId,
          params,
          false,
        );
        // Apply horizontal knockback impulse up to 15% of screen width, halved if vest protected
        const factor = Math.max(0, 1 - dist / radius);
        const dir: Facing = dx >= 0 ? 1 : -1;
        const rawImpulse = params.explosionMaxImpulse * factor;
        const appliedImpulse = hadVestBefore ? rawImpulse * 0.5 : rawImpulse;
        const halfW = params.johnWidth / 2;
        john.x = Math.max(halfW, Math.min(race.corridorWidth - halfW, john.x + dir * appliedImpulse));
        if (res.died) {
          john.alive = false;
          john.vx = 0;
          john.vy = 0;
          state.stats.deaths += 1;
          state.events.push({ type: 'death', targetId: 'john', x: john.x, y: john.y });
        }
      }
    }
  }
}

function stepRaceGrenades(state: SimState, dt: number, params: SimParams): void {
  const race = state.race;
  if (!race || state.grenades.length === 0) return;

  const remaining: typeof state.grenades = [];
  for (const g of state.grenades) {
    g.vy -= params.grenadeGravity * dt;
    let nextX = g.x + g.vx * dt;
    let nextY = g.y + g.vy * dt;

    if (nextX <= 0.01) {
      nextX = 0.01;
      g.vx = Math.abs(g.vx) * params.grenadeBounceRestitutionX;
    } else if (nextX >= race.corridorWidth - 0.01) {
      nextX = race.corridorWidth - 0.01;
      g.vx = -Math.abs(g.vx) * params.grenadeBounceRestitutionX;
    }

    // Bounce off solid obstacles (desks, crates, metal crates; ignore one-way platforms)
    for (const obs of race.obstacles) {
      if (obs.kind === 'platform') continue;
      if (nextX > obs.x - EPS && nextX < obs.x + obs.width + EPS && nextY > obs.y - EPS && nextY < obs.y + obs.height + EPS) {
        if (g.x <= obs.x + EPS) {
          nextX = obs.x;
          g.vx = -Math.abs(g.vx) * params.grenadeBounceRestitutionX;
        } else if (g.x >= obs.x + obs.width - EPS) {
          nextX = obs.x + obs.width;
          g.vx = Math.abs(g.vx) * params.grenadeBounceRestitutionX;
        } else if (g.y >= obs.y + obs.height - EPS) {
          nextY = obs.y + obs.height;
          g.vy = Math.abs(g.vy) * params.grenadeBounceRestitutionY;
          g.vx *= params.grenadeBounceFrictionX;
        } else {
          nextY = obs.y;
          g.vy = -Math.abs(g.vy) * params.grenadeBounceRestitutionY;
        }
        state.events.push({ type: 'grenade_bounce', grenadeId: g.id, x: nextX, y: nextY });
      }
    }

    if (nextY <= 0.008) {
      nextY = 0.008;
      if (Math.abs(g.vy) > 0.05) {
        g.vy = Math.abs(g.vy) * params.grenadeBounceRestitutionY;
        g.vx *= params.grenadeBounceFrictionX;
        state.events.push({ type: 'grenade_bounce', grenadeId: g.id, x: nextX, y: nextY });
      } else {
        g.vy = 0;
        g.vx *= 0.9;
      }
    } else if (nextY >= params.floorHeight - 0.008) {
      nextY = params.floorHeight - 0.008;
      g.vy = -Math.abs(g.vy) * params.grenadeBounceRestitutionY;
    }

    g.x = nextX;
    g.y = nextY;
    g.fuseRemaining = decrementTimer(g.fuseRemaining, dt);
    if (g.fuseRemaining <= TIMER_EPS) {
      detonateRaceExplosion(state, g.x, g.y, g.ownerId, params);
    } else {
      remaining.push(g);
    }
  }
  state.grenades = remaining;
}

function stepRaceBullets(state: SimState, dt: number, params: SimParams): void {
  const race = state.race;
  if (!race || state.bullets.length === 0) return;

  const corridor = raceCorridorState(race, params);
  const halfW = params.johnWidth / 2;
  const crouchH = params.johnHeight * params.crouchHeightFraction;
  const survivors: BulletState[] = [];

  for (const b of state.bullets) {
    const speed = Math.hypot(b.vx, b.vy);
    const distLeft = Math.min(speed * dt, b.remainingRange);
    if (speed <= TIMER_EPS || distLeft <= TIMER_EPS) continue;

    const dx = b.vx / speed;
    const dy = b.vy / speed;
    const geoHit = raycastCorridor(b.x, b.y, dx, dy, distLeft, corridor);
    const segLen = geoHit ? geoHit.distance : distLeft;
    const endX = b.x + dx * segLen;
    const endY = b.y + dy * segLen;

    let bestT: number | null = null;
    let bestKind: 'john' | 'shooter' | 'grenade' | null = null;
    let bestShooterIdx = -1;
    let bestGrenadeIdx = -1;

    if (state.john.alive && b.ownerId !== 'john') {
      const johnH = state.john.crouching ? crouchH : params.johnHeight;
      const t = segmentIntersectsAabb(
        b.x,
        b.y,
        endX,
        endY,
        state.john.x - halfW,
        state.john.y,
        state.john.x + halfW,
        state.john.y + johnH,
      );
      if (t !== null && (bestT === null || t < bestT)) {
        bestT = t;
        bestKind = 'john';
      }
    }

    for (let i = 0; i < race.shooters.length; i += 1) {
      const s = race.shooters[i];
      if (!s.alive || b.ownerId === s.id) continue;
      const t = segmentIntersectsAabb(
        b.x,
        b.y,
        endX,
        endY,
        s.x - halfW,
        s.y,
        s.x + halfW,
        s.y + s.height,
      );
      if (t !== null && (bestT === null || t < bestT)) {
        bestT = t;
        bestKind = 'shooter';
        bestShooterIdx = i;
      }
    }

    const gr = params.grenadeHitRadius;
    for (let i = 0; i < state.grenades.length; i += 1) {
      const g = state.grenades[i];
      const t = segmentIntersectsAabb(b.x, b.y, endX, endY, g.x - gr, g.y - gr, g.x + gr, g.y + gr);
      if (t !== null && (bestT === null || t < bestT)) {
        bestT = t;
        bestKind = 'grenade';
        bestGrenadeIdx = i;
      }
    }

    if (bestKind !== null && bestT !== null) {
      const hx = b.x + (endX - b.x) * bestT;
      const hy = b.y + (endY - b.y) * bestT;
      if (bestKind === 'grenade') {
        const [hitG] = state.grenades.splice(bestGrenadeIdx, 1);
        if (hitG) detonateRaceExplosion(state, hitG.x, hitG.y, hitG.ownerId, params);
      } else if (bestKind === 'john') {
        const res = applyBallisticOrExplosiveDamage(
          state,
          'john',
          1,
          hx,
          hy,
          b.ownerId,
          params,
          false,
        );
        if (res.died) {
          state.john.alive = false;
          state.john.vx = 0;
          state.john.vy = 0;
          state.stats.deaths += 1;
          state.events.push({ type: 'death', targetId: 'john', x: state.john.x, y: state.john.y });
        }
      } else {
        const s = race.shooters[bestShooterIdx];
        s.alive = false;
        s.hp = 0;
        s.phase = 'deactivated';
        s.hitFlashRemaining = params.hitFlashSec;
        state.stats.raceShootersEliminated += 1;
        state.events.push({
          type: 'hit',
          targetId: s.id,
          ownerId: b.ownerId,
          x: hx,
          y: hy,
          damage: 1,
          blockedByProtection: false,
        });
        state.events.push({ type: 'death', targetId: s.id, x: s.x, y: s.y });
      }
      continue;
    }

    if (geoHit) {
      if (geoHit.material === 'wood') {
        damageRaceCrate(state, geoHit.surfaceId, 1, geoHit.x, geoHit.y);
      }
      state.events.push({
        type: 'absorb',
        x: geoHit.x,
        y: geoHit.y,
        material: geoHit.material,
      });
      continue;
    }

    b.x = endX;
    b.y = endY;
    b.remainingRange -= segLen;
    if (b.remainingRange > TIMER_EPS) {
      survivors.push(b);
    }
  }

  state.bullets = survivors;
}

/**
 * Steps the final race by one fixed tick.
 * Victory at exact contact <= 50.000 s takes precedence over simultaneous timeout or explosion.
 */
export function stepRace(
  state: SimState,
  input: PlayerInput,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const race = state.race;
  if (!race) return;

  const dt = params.fixedDt;
  const { john } = state;
  const halfW = params.johnWidth / 2;
  const { gravity, initialVelocity } = deriveJumpKinematics(params);

  // Advance race clock first, remembering previous elapsed for mid-tick contact interpolation
  const prevElapsed = race.elapsed;
  race.elapsed += dt;
  state.time += dt;
  state.tick += 1;

  // Decrement John timers
  john.pistolCooldown = decrementTimer(john.pistolCooldown, dt);
  john.pistolBufferRemaining = decrementTimer(john.pistolBufferRemaining, dt);
  john.hitFlashRemaining = decrementTimer(john.hitFlashRemaining, dt);
  john.jumpBufferRemaining = decrementTimer(john.jumpBufferRemaining, dt);
  john.coyoteTimeRemaining = decrementTimer(john.coyoteTimeRemaining, dt);

  // Input normalization
  const moveX = Number.isFinite(input.moveX) ? Math.max(-1, Math.min(1, input.moveX)) : 0;
  const moveY = Number.isFinite(input.moveY ?? 0) ? Math.max(-1, Math.min(1, input.moveY ?? 0)) : 0;
  const wantsCrouch = moveY <= -params.crouchJoystickMinDownY;
  john.crouching = john.grounded && wantsCrouch;

  if (moveX > 0.05) john.facing = 1;
  else if (moveX < -0.05) john.facing = -1;

  // Jump buffer & coyote time
  const jumpJustPressed = input.jump && !john.jumpWasHeld;
  john.jumpWasHeld = input.jump;
  if (jumpJustPressed) {
    john.jumpBufferRemaining = params.jumpBufferSec;
  }
  if (john.grounded) {
    john.coyoteTimeRemaining = params.coyoteTimeSec;
  }

  if (john.jumpBufferRemaining > TIMER_EPS && (john.grounded || john.coyoteTimeRemaining > TIMER_EPS)) {
    john.grounded = false;
    john.crouching = false;
    john.standingOnId = null;
    john.vy = initialVelocity;
    john.jumpElapsed = 0;
    john.jumpBufferRemaining = 0;
    john.coyoteTimeRemaining = 0;
  }

  // Horizontal velocity (with barefoot glass slowdown & crouch walk factor)
  const onGlass = john.grounded && findOverlappingRaceGlass(race.glassPatches, john.x, halfW) !== null;
  const glassFactor =
    onGlass && john.sneakers <= 0 && !john.activeGlassProtected ? params.glassBarefootSpeedFactor : 1;
  const crouchFactor = john.crouching ? params.crouchWalkSpeedFactor : 1;
  john.vx = moveX * params.maxWalkSpeed * glassFactor * crouchFactor;

  const prevX = john.x;
  const prevY = john.y;
  let nextX = Math.max(halfW, Math.min(race.corridorWidth - halfW, prevX + john.vx * dt));

  // Solid obstacle horizontal collision (platforms are one-way and skipped)
  const johnH = john.crouching ? params.johnHeight * params.crouchHeightFraction : params.johnHeight;
  for (const obs of race.obstacles) {
    if (obs.kind === 'platform') continue;
    const overlapY = john.y + johnH > obs.y + EPS && john.y < obs.y + obs.height - EPS;
    if (!overlapY) continue;
    if (nextX + halfW > obs.x + EPS && nextX - halfW < obs.x + obs.width - EPS) {
      if (prevX + halfW <= obs.x + EPS) {
        nextX = obs.x - halfW;
      } else if (prevX - halfW >= obs.x + obs.width - EPS) {
        nextX = obs.x + obs.width + halfW;
      }
    }
  }
  john.x = nextX;

  // Vertical integration + landing on floor, desks/crates, or one-way mezzanine platforms
  if (!john.grounded) {
    john.vy -= gravity * dt;
    john.jumpElapsed += dt;
  }
  let nextY = prevY + john.vy * dt;
  let landed = false;
  let landedOnId: string | 'floor' | null = null;

  if (john.vy <= 0) {
    let bestSurfaceY = 0;
    let bestId: string | 'floor' = 'floor';

    for (const obs of race.obstacles) {
      const topY = obs.y + obs.height;
      const withinX = john.x + halfW > obs.x + EPS && john.x - halfW < obs.x + obs.width - EPS;
      if (!withinX) continue;
      if (prevY >= topY - 0.012 && nextY <= topY + EPS && topY > bestSurfaceY) {
        bestSurfaceY = topY;
        bestId = obs.id;
      }
    }

    if (nextY <= bestSurfaceY + EPS) {
      nextY = bestSurfaceY;
      john.vy = 0;
      landed = true;
      landedOnId = bestId;
    }
  } else if (john.grounded && john.standingOnId && john.standingOnId !== 'floor') {
    const obs = race.obstacles.find((o) => o.id === john.standingOnId);
    if (!obs || john.x + halfW <= obs.x + EPS || john.x - halfW >= obs.x + obs.width - EPS) {
      john.grounded = false;
      john.standingOnId = null;
    }
  }

  john.y = nextY;
  if (landed) {
    john.grounded = true;
    john.standingOnId = landedOnId;
    john.jumpElapsed = 0;
  } else {
    updateRacePlatformSupport(john, race.obstacles, halfW);
  }

  // Update horizontal progress
  const progress = Math.max(0, Math.min(1, john.x / race.ladderX));
  if (progress > race.maxProgress) {
    race.maxProgress = progress;
    state.stats.raceProgress = progress;
  }

  // Check ladder contact FIRST using exact contact-instant interpolation within the step:
  // reaching the ladder at <= 50.000 s wins over simultaneous expiration or explosion!
  if (john.alive && isJohnTouchingRaceLadder(state, params)) {
    const ladderLeft = race.ladderX - race.ladderHalfWidth;
    const prevRight = prevX + halfW;
    const currRight = john.x + halfW;
    let contactTime = race.elapsed;
    if (prevRight < ladderLeft - EPS && currRight >= ladderLeft - EPS && currRight > prevRight + EPS) {
      const frac = Math.max(0, Math.min(1, (ladderLeft - prevRight) / (currRight - prevRight)));
      contactTime = prevElapsed + frac * dt;
    }
    if (contactTime <= race.timeLimitSec + RACE_TIME_EPS) {
      race.elapsed = Math.min(contactTime, race.timeLimitSec);
      finishRaceVictory(state, params);
      return;
    }
  }

  // If the 50.000 s limit has already passed without a valid ladder touch, end as timeout immediately.
  if (race.elapsed > race.timeLimitSec + RACE_TIME_EPS) {
    finishRaceDefeat(state, 'timeout', params);
    return;
  }

  // Glass contact handling (preserves sneakers durability; barefoot takes 1 dmg per crossing)
  const hitGlass = john.grounded ? findOverlappingRaceGlass(race.glassPatches, john.x, halfW) : null;
  if (hitGlass) {
    if (john.activeGlassId !== hitGlass.id) {
      john.activeGlassId = hitGlass.id;
      if (john.sneakers > 0) {
        john.activeGlassProtected = true;
        john.sneakers -= 1;
        john.activeGlassPendingBreak = john.sneakers === 0;
        state.events.push({
          type: 'glass_step',
          targetId: 'john',
          glassId: hitGlass.id,
          x: john.x,
          y: john.y,
          protectedBySneakers: true,
          damaged: false,
        });
      } else {
        john.activeGlassProtected = false;
        john.activeGlassPendingBreak = false;
        john.hp = Math.max(0, john.hp - params.glassDamage);
        john.hitFlashRemaining = params.hitFlashSec;
        john.bloodTrailRemaining = params.glassBloodTrailDurationSec;
        state.events.push({
          type: 'glass_step',
          targetId: 'john',
          glassId: hitGlass.id,
          x: john.x,
          y: john.y,
          protectedBySneakers: false,
          damaged: true,
        });
        if (john.hp <= 0) {
          john.alive = false;
          state.stats.deaths += 1;
          state.events.push({ type: 'death', targetId: 'john', x: john.x, y: john.y });
        }
      }
    }
  } else if (john.activeGlassId !== null) {
    if (john.activeGlassPendingBreak) {
      state.events.push({ type: 'sneakers_broken', targetId: 'john', x: john.x, y: john.y });
    }
    john.activeGlassId = null;
    john.activeGlassProtected = false;
    john.activeGlassPendingBreak = false;
  }

  // Handle John firing (pistol, machine gun burst, or grenade throw/charge/cancel)
  const fireHeld = Boolean(input.fireHeld ?? input.fire);
  const firePressed = Boolean(input.fire) || (fireHeld && !john.fireWasHeld);
  const fireReleased = !fireHeld && john.fireWasHeld;
  john.fireWasHeld = fireHeld;

  if (john.alive) {
    if (john.specialWeapon === 'grenade' && john.specialAmmo > 0) {
      if (input.cancelGrenade) {
        john.grenadeCharging = false;
        john.grenadeChargeElapsed = 0;
        john.grenadeChargePower = 0;
      } else {
        if (firePressed && !john.grenadeCharging) {
          john.grenadeCharging = true;
          john.grenadeChargeElapsed = 0;
          john.grenadeChargePower = params.grenadeTapPower;
        }
        if (john.grenadeCharging && fireHeld) {
          john.grenadeChargeElapsed += dt;
          john.grenadeChargePower = Math.min(1, john.grenadeChargeElapsed / params.grenadeChargeFullSec);
        }
        if (john.grenadeCharging && fireReleased) {
          const power =
            john.grenadeChargeElapsed < params.grenadeTapThresholdSec
              ? params.grenadeTapPower
              : john.grenadeChargePower;
          const muzzleY =
            john.y +
            params.johnHeight *
              (john.crouching ? params.crouchedMuzzleHeightFraction : params.muzzleHeightFraction);
          const vx =
            john.facing *
            (params.grenadeMinThrowSpeedX +
              (params.grenadeMaxThrowSpeedX - params.grenadeMinThrowSpeedX) * power);
          const vy =
            params.grenadeMinThrowSpeedY +
            (params.grenadeMaxThrowSpeedY - params.grenadeMinThrowSpeedY) * power;
          state.grenades.push({
            id: state.nextGrenadeId++,
            ownerId: 'john',
            floorIndex: 0,
            x: john.x,
            y: muzzleY,
            vx,
            vy,
            fuseRemaining: params.grenadeFuseSec,
          });
          john.specialWeapon = null;
          john.specialAmmo = 0;
          john.grenadeCharging = false;
          john.grenadeChargeElapsed = 0;
          john.grenadeChargePower = 0;
        }
      }
    } else if (john.specialWeapon === 'machine_gun' && john.specialAmmo > 0) {
      if (john.burstRemaining > 0) {
        john.burstShotTimer = decrementTimer(john.burstShotTimer, dt);
        if (john.burstShotTimer <= TIMER_EPS) {
          fireRaceJohnBullet(state, 'machine_gun', params);
          john.specialAmmo -= 1;
          john.burstRemaining -= 1;
          john.burstShotTimer = john.burstRemaining > 0 ? params.machineGunBurstShotIntervalSec : 0;
          if (john.specialAmmo <= 0) {
            john.specialWeapon = null;
            john.specialAmmo = 0;
            john.burstRemaining = 0;
          }
        }
      } else if (firePressed && john.pistolCooldown <= TIMER_EPS) {
        john.pistolCooldown = params.machineGunJohnBurstCooldownSec;
        const burstCount = Math.min(params.machineGunBurstSize, john.specialAmmo);
        fireRaceJohnBullet(state, 'machine_gun', params);
        john.specialAmmo -= 1;
        if (john.specialAmmo <= 0) {
          john.specialWeapon = null;
          john.specialAmmo = 0;
          john.burstRemaining = 0;
        } else if (burstCount > 1) {
          john.burstRemaining = burstCount - 1;
          john.burstShotTimer = params.machineGunBurstShotIntervalSec;
        }
      }
    } else {
      if (firePressed) {
        john.pistolBufferRemaining = params.pistolBufferSec;
      }
      if (john.pistolBufferRemaining > TIMER_EPS && john.pistolCooldown <= TIMER_EPS) {
        john.pistolCooldown = john.crouching
          ? params.pistolCrouchedCooldownSec
          : params.pistolCooldownSec;
        john.pistolBufferRemaining = 0;
        fireRaceJohnBullet(state, 'pistol', params);
      }
    }
  }

  // Step shooters, grenades, and bullets
  stepRaceShooters(state, dt, params);
  stepRaceGrenades(state, dt, params);
  stepRaceBullets(state, dt, params);

  // Camera tracks John smoothly in X, locked vertically to the single centered corridor
  const lookTarget = john.facing * params.cameraLookAheadDistance;
  state.camera.lookAhead +=
    (lookTarget - state.camera.lookAhead) * Math.min(1, params.cameraLookAheadSmoothRate * dt);
  const desiredCamX = clampRaceCameraX(
    john.x + state.camera.lookAhead,
    race.corridorWidth,
    params.screenWidth,
  );
  state.camera.x += (desiredCamX - state.camera.x) * Math.min(1, params.cameraSmoothRateX * dt);
  state.camera.y = params.floorHeight * 0.5;

  // Outcome evaluation (death vs timeout)
  if (!john.alive) {
    finishRaceDefeat(state, 'death', params);
    return;
  }
  if (race.elapsed > race.timeLimitSec + RACE_TIME_EPS) {
    finishRaceDefeat(state, 'timeout', params);
  }
}

function updateRacePlatformSupport(
  john: SimState['john'],
  obstacles: readonly Obstacle[],
  halfW: number,
): void {
  if (!john.grounded || !john.standingOnId || john.standingOnId === 'floor') return;
  const obs = obstacles.find((o) => o.id === john.standingOnId);
  if (!obs || john.x + halfW <= obs.x + EPS || john.x - halfW >= obs.x + obs.width - EPS) {
    john.grounded = false;
    john.standingOnId = null;
  }
}

function findOverlappingRaceGlass(
  patches: readonly GlassPatch[],
  johnX: number,
  halfW: number,
): GlassPatch | null {
  for (const patch of patches) {
    if (johnX + halfW > patch.x + EPS && johnX - halfW < patch.x + patch.width - EPS) {
      return patch;
    }
  }
  return null;
}

function fireRaceJohnBullet(
  state: SimState,
  weapon: 'pistol' | 'machine_gun',
  params: SimParams,
): void {
  const { john } = state;
  const frac = john.crouching ? params.crouchedMuzzleHeightFraction : params.muzzleHeightFraction;
  const muzzleY = john.y + params.johnHeight * frac;
  const shotHeight = john.crouching ? 'low' : 'high';
  state.bullets.push({
    id: state.nextBulletId++,
    ownerId: 'john',
    x: john.x,
    y: muzzleY,
    vx: john.facing * params.bulletSpeed,
    vy: 0,
    remainingRange: params.bulletMaxRange,
    shotHeight,
  });
  state.events.push({
    type: 'shot',
    ownerId: 'john',
    x: john.x,
    y: muzzleY,
    angle: john.facing > 0 ? 0 : Math.PI,
    shotHeight,
    weapon,
  });
}

/**
 * Steps the victory/defeat banner countdown and scoreboard countdown.
 */
export function stepRacePostPhase(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const race = state.race;
  if (!race) return;
  const dt = params.fixedDt;

  if (state.phase === 'victory' || state.phase === 'defeat') {
    race.resultRemaining = decrementTimer(race.resultRemaining, dt);
    if (race.resultRemaining <= TIMER_EPS) {
      race.resultRemaining = 0;
      race.scoreboardRemaining = params.raceScoreboardSec;
      state.phase = 'scoreboard';
      state.events.push({ type: 'scoreboard_started', outcome: race.outcome });
    }
  } else if (state.phase === 'scoreboard') {
    race.scoreboardRemaining = decrementTimer(race.scoreboardRemaining, dt);
  }
}
