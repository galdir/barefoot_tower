import { buildBuilding, getStairAccessXAtFloor, getStairPositionAtY } from './building.js';
import { classifyRound } from './classification.js';
import {
  applyBallisticOrExplosiveDamage,
  dropJohnEquipment,
  dropTerroristEquipment,
  findOverlappingGlassPatch,
  generateFloorGlassPatches,
  isJohnSlowedByGlass,
  stepGlassAndFootprints,
  stepGroundItems,
} from './equipment.js';
import {
  raycastCorridor,
  segmentIntersectsAabb,
} from './geometry.js';
import { DEFAULT_SIM_PARAMS, deriveJumpKinematics, type SimParams } from './params.js';
import { normalizeSeed } from './rng.js';
import {
  startRace,
  stepRace,
  stepRacePostPhase,
} from './race.js';
import {
  TIMER_EPS,
  corridorForFloor,
  createTerrorists,
  damageCrateObstacle,
  decrementTimer,
  emitNoise,
  pickJohnRespawnPoint,
  resetJumpShot,
  stepTerrorists,
} from './terrorists.js';
import {
  STAIR_FLOOR_DETACH_TOL,
  createElevatorDoors,
  findNearbySpecialWeapon,
  getContextualAction,
  isJohnHiddenInTransport,
  isJohnProtected,
  stepDuctTrip,
  stepElevatorDoorVisuals,
  stepElevatorTrip,
  tryPickupSpecialWeapon,
  tryStartTransport,
} from './transport.js';
import {
  computeGrenadeVelocity,
  detonateExplosion,
  spawnGrenade,
  stepGrenades,
  stepMachineGunRespawn,
} from './weapons.js';
import type {
  BuildingState,
  BulletState,
  Obstacle,
  PlayerInput,
  SimState,
  StairShaft,
} from './types.js';

const EPS = 1e-6;
const STAIR_INPUT_DEADZONE = 0.15;

export interface SimulationOptions extends Partial<SimParams> {
  obstacles?: readonly Obstacle[];
  /** Optional 0-based starting floor (0 = Andar 1, 4 = Andar 5) */
  spawnFloor?: number;
  /** Dev/test option: initial sneaker durability (0..3) */
  initialSneakers?: number;
  /** Dev/test option: initial vest durability (0..3) */
  initialVest?: number;
}

export function resolveSimParams(options?: Partial<SimParams>): SimParams {
  if (!options) return DEFAULT_SIM_PARAMS;
  return {
    ...DEFAULT_SIM_PARAMS,
    ...options,
  };
}

export function clampCameraX(rawX: number, corridorWidth: number, screenWidth: number): number {
  const halfScreen = screenWidth / 2;
  if (corridorWidth <= screenWidth) {
    return corridorWidth / 2;
  }
  return Math.max(halfScreen, Math.min(corridorWidth - halfScreen, rawX));
}

export function clampCameraY(
  rawY: number,
  floorCount: number,
  floorHeight: number,
  visibleFloors: number,
): number {
  const totalHeight = floorCount * floorHeight;
  const halfViewHeight = (visibleFloors * floorHeight) / 2;
  if (totalHeight <= visibleFloors * floorHeight) {
    return totalHeight / 2;
  }
  return Math.max(halfViewHeight, Math.min(totalHeight - halfViewHeight, rawY));
}

function getFloorIndexForY(y: number, building: BuildingState): number {
  const raw = Math.floor((y + EPS) / building.floorHeight);
  return Math.max(0, Math.min(building.floorCount - 1, raw));
}

function getActiveFloorIndexForJohn(y: number, building: BuildingState): number {
  const raw = Math.round(y / building.floorHeight);
  return Math.max(0, Math.min(building.floorCount - 1, raw));
}

function findStairAtFloorAccess(
  building: BuildingState,
  floorIndex: number,
  x: number,
  captureHalfWidth: number,
): { stair: StairShaft; accessX: number } | null {
  for (const stair of building.stairs) {
    const accessX = getStairAccessXAtFloor(stair, floorIndex);
    if (accessX !== null && Math.abs(x - accessX) <= captureHalfWidth) {
      return { stair, accessX };
    }
  }
  return null;
}

function findStairById(building: BuildingState, id: string | null): StairShaft | null {
  if (!id) return null;
  return building.stairs.find((s) => s.id === id) ?? null;
}

export function createSimulation(seed: number, options?: SimulationOptions): SimState {
  const params = resolveSimParams(options);
  const normalizedSeed = normalizeSeed(seed);
  const building = buildBuilding(params, options?.obstacles);

  const requestedFloor = options?.spawnFloor ?? 0;
  const spawnFloorIndex = Math.max(0, Math.min(building.floorCount - 1, Math.floor(requestedFloor)));
  const spawnFloor = building.floors[spawnFloorIndex];
  const spawnY = spawnFloor.baseY;

  const halfJohnW = params.johnWidth / 2;
  const spawnX = Math.max(halfJohnW, Math.min(params.corridorWidth - halfJohnW, params.spawnX));
  const initialCamX = clampCameraX(spawnX, params.corridorWidth, params.screenWidth);
  const initialCamY = clampCameraY(
    spawnY + params.floorHeight * 0.5,
    building.floorCount,
    building.floorHeight,
    params.visibleFloors,
  );

  const initialState: SimState = {
    seed: normalizedSeed,
    rngState: normalizedSeed,
    tick: 0,
    time: 0,
    nextBulletId: 1,
    nextItemId: 1,
    nextGrenadeId: 1,
    machineGunRespawnRemaining: 0,
    phase: 'survival',
    classificationRemaining: 0,
    survivalEndReason: null,
    finalistLaunch: null,
    cardsCollected: 0,
    race: null,
    stats: {
      terroristsEliminated: 0,
      raceShootersEliminated: 0,
      deaths: 0,
      maxTimeAliveSec: 0,
      currentAliveSec: 0,
      cardsCollected: 0,
      raceProgress: 0,
      sessionWins: 0,
    },
    john: {
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      facing: 1,
      floorIndex: spawnFloorIndex,
      onStairId: null,
      stairIdleTimer: 0,
      crouching: false,
      grounded: true,
      standingOnId: 'floor',
      jumpElapsed: 0,
      jumpWasHeld: false,
      jumpBufferRemaining: 0,
      coyoteTimeRemaining: 0,
      hp: params.johnMaxHp,
      maxHp: params.johnMaxHp,
      alive: true,
      respawnRemaining: 0,
      spawnProtectionRemaining: params.spawnProtectionSec,
      transportCooldownRemaining: 0,
      elevatorTrip: null,
      ductTrip: null,
      contextualAction: null,
      pistolCooldown: 0,
      pistolBufferRemaining: 0,
      hitFlashRemaining: 0,
      specialWeapon: null,
      specialAmmo: 0,
      burstRemaining: 0,
      burstShotTimer: 0,
      weaponPickupCooldownRemaining: 0,
      preferTransportAfterSwap: false,
      grenadeCharging: false,
      grenadeChargeElapsed: 0,
      grenadeChargePower: 0,
      fireWasHeld: false,
      sneakers: Math.max(0, Math.min(params.sneakerMaxDurability, Math.floor(options?.initialSneakers ?? 0))),
      vest: Math.max(0, Math.min(params.vestMaxDurability, Math.floor(options?.initialVest ?? 0))),
      hasCard: false,
      activeGlassId: null,
      activeGlassProtected: false,
      activeGlassPendingBreak: false,
      bloodTrailRemaining: 0,
      bloodFootprintCooldown: 0,
      stealthTargetId: null,
      deathX: spawnX,
      deathY: spawnY,
    },
    terrorists: [],
    camera: {
      x: initialCamX,
      y: initialCamY,
      lookAhead: 0,
    },
    building,
    elevatorDoors: createElevatorDoors(building.floorCount),
    corridor: corridorForFloor(spawnFloor),
    bullets: [],
    grenades: [],
    groundItems: [],
    footprints: [],
    pendingNoises: [],
    events: [],
  };
  for (const floor of initialState.building.floors) {
    floor.glassPatches = generateFloorGlassPatches(initialState, floor, initialState.building.stairs, params);
  }
  initialState.terrorists = createTerrorists(initialState, params, params.terroristCount);
  initialState.john.contextualAction = getContextualAction(initialState, params);
  return initialState;
}

function clampMoveInput(moveX: number): number {
  if (!Number.isFinite(moveX)) return 0;
  return Math.max(-1, Math.min(1, moveX));
}

function overlapsHorizontally(
  johnX: number,
  halfJohnW: number,
  obstacle: Obstacle,
): boolean {
  return johnX + halfJohnW > obstacle.x + EPS && johnX - halfJohnW < obstacle.x + obstacle.width - EPS;
}

function overlapsVertically(
  johnY: number,
  johnHeight: number,
  obstacle: Obstacle,
): boolean {
  return johnY + johnHeight > obstacle.y + EPS && johnY < obstacle.y + obstacle.height - EPS;
}

function findObstacleById(obstacles: readonly Obstacle[], id: string | 'floor' | null): Obstacle | undefined {
  if (!id || id === 'floor') return undefined;
  return obstacles.find((o) => o.id === id);
}

function detachFromStair(john: SimState['john'], floorY: number, floorIndex: number): void {
  john.onStairId = null;
  john.stairIdleTimer = 0;
  john.crouching = false;
  john.y = floorY;
  john.vy = 0;
  john.grounded = true;
  john.standingOnId = 'floor';
  john.floorIndex = floorIndex;
  john.coyoteTimeRemaining = 0;
}

/** Returns John's muzzle world position (chest height standing, leg height crouched). */
export function getMuzzlePosition(
  john: Pick<SimState['john'], 'x' | 'y' | 'crouching'>,
  params: SimParams = DEFAULT_SIM_PARAMS,
): { x: number; y: number } {
  const frac = john.crouching ? params.crouchedMuzzleHeightFraction : params.muzzleHeightFraction;
  return {
    x: john.x,
    y: john.y + params.johnHeight * frac,
  };
}

/**
 * Returns the ID of the nearest unaware terrorist eligible for a silent back takedown,
 * or null if John is not in position or ready.
 */
export function findStealthTakedownTarget(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): string | null {
  const { john, building, terrorists } = state;
  if (!john.alive) return null;
  if (!john.grounded || john.standingOnId !== 'floor') return null;
  if (john.onStairId !== null || john.elevatorTrip !== null || john.ductTrip !== null) return null;
  if (john.pistolCooldown > TIMER_EPS || john.burstRemaining > 0) return null;

  const floor = building.floors[john.floorIndex];
  const floorCorridor = corridorForFloor(floor);
  const rayY = floor.baseY + params.johnHeight * 0.35;

  let bestId: string | null = null;
  let bestDist = Infinity;

  for (const terr of terrorists) {
    if (!terr.alive) continue;
    if (terr.floorIndex !== john.floorIndex) continue;
    if (terr.mode === 'chase' || terr.alertRemaining > TIMER_EPS) continue;

    const dx = terr.x - john.x;
    const dist = Math.abs(dx);
    if (dist > params.stealthTakedownRange + EPS) continue;

    // Back alignment: John is behind terrorist and facing toward terrorist
    if ((john.x - terr.x) * terr.facing >= 0) continue;
    if (dx * john.facing <= 0) continue;

    // No solid obstacle between them
    if (dist > EPS) {
      const dir = dx > 0 ? 1 : -1;
      const hit = raycastCorridor(john.x, rayY, dir, 0, dist, floorCorridor);
      if (hit) continue;
    }

    if (dist < bestDist) {
      bestDist = dist;
      bestId = terr.id;
    }
  }

  return bestId;
}

function executeStealthTakedown(
  state: SimState,
  targetId: string,
  params: SimParams,
): boolean {
  const terr = state.terrorists.find((t) => t.id === targetId && t.alive);
  if (!terr) return false;

  const { john } = state;
  john.spawnProtectionRemaining = 0;
  john.pistolCooldown = params.stealthTakedownCooldownSec;
  john.pistolBufferRemaining = 0;
  john.grenadeCharging = false;
  john.grenadeChargeElapsed = 0;
  john.grenadeChargePower = 0;
  john.stealthTargetId = null;

  terr.alive = false;
  terr.vx = 0;
  terr.windingUp = false;
  terr.burstRemaining = 0;
  terr.burstShotTimer = 0;
  resetJumpShot(terr, terr.y);
  terr.respawnRemaining = params.terroristRespawnDelaySec;
  terr.deathX = terr.x;
  terr.deathY = terr.y;
  dropTerroristEquipment(state, terr, params);
  state.events.push({ type: 'stealth_takedown', targetId: terr.id, x: terr.x, y: terr.y });
  state.events.push({ type: 'death', targetId: terr.id, x: terr.x, y: terr.y });
  return true;
}

/**
 * Advances the simulation by one fixed step (default 1/60 s).
 * Pure with respect to DOM, rendering, and wall clock.
 */
export function stepSimulation(
  state: SimState,
  input: PlayerInput,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const dt = params.fixedDt;
  const halfW = params.johnWidth / 2;
  const { gravity, initialVelocity } = deriveJumpKinematics(params);
  const { john, building, camera } = state;
  const climbSpeed = building.floorHeight / params.stairClimbDurationSec;

  state.events.length = 0;

  // Handle non-survival phases & hard 4:00 cutoff BEFORE any damage, pickup, or respawn
  if (state.phase === 'classification') {
    state.classificationRemaining = decrementTimer(state.classificationRemaining, dt);
    if (state.classificationRemaining <= TIMER_EPS) {
      state.classificationRemaining = 0;
      startRace(state, state.finalistLaunch ?? undefined, params);
    }
    return;
  }
  if (state.phase === 'race') {
    stepRace(state, input, params);
    return;
  }
  if (state.phase === 'victory' || state.phase === 'defeat' || state.phase === 'scoreboard') {
    stepRacePostPhase(state, params);
    return;
  }
  if (state.phase === 'race_ready' || state.phase === 'eliminated_no_card') {
    return;
  }
  if (state.time >= params.survivalDurationSec - TIMER_EPS) {
    classifyRound(state, 'time_limit', params);
    return;
  }

  if (john.alive) {
    state.stats.currentAliveSec += dt;
    if (state.stats.currentAliveSec > state.stats.maxTimeAliveSec) {
      state.stats.maxTimeAliveSec = state.stats.currentAliveSec;
    }
  } else {
    state.stats.currentAliveSec = 0;
  }

  // Sync scoreboard stats with live survival counters
  state.stats.cardsCollected = state.cardsCollected;

  // Decrement timers cleanly (with float tolerance so exact tick limits match spec)
  john.pistolCooldown = decrementTimer(john.pistolCooldown, dt);
  john.pistolBufferRemaining = decrementTimer(john.pistolBufferRemaining, dt);
  john.spawnProtectionRemaining = decrementTimer(john.spawnProtectionRemaining, dt);
  john.transportCooldownRemaining = decrementTimer(john.transportCooldownRemaining, dt);
  john.weaponPickupCooldownRemaining = decrementTimer(john.weaponPickupCooldownRemaining, dt);
  john.hitFlashRemaining = decrementTimer(john.hitFlashRemaining, dt);
  john.jumpBufferRemaining = decrementTimer(john.jumpBufferRemaining, dt);
  john.coyoteTimeRemaining = decrementTimer(john.coyoteTimeRemaining, dt);

  let moveX = 0;
  let moveY = 0;
  let transportHandled = false;

  if (!john.alive) {
    john.vx = 0;
    john.vy = 0;
    john.crouching = false;
    john.onStairId = null;
    john.stairIdleTimer = 0;
    john.elevatorTrip = null;
    john.ductTrip = null;
    john.contextualAction = null;
    john.pistolBufferRemaining = 0;
    john.burstRemaining = 0;
    john.burstShotTimer = 0;
    john.grenadeCharging = false;
    john.grenadeChargeElapsed = 0;
    john.grenadeChargePower = 0;
    john.fireWasHeld = false;
    john.stealthTargetId = null;
    john.jumpBufferRemaining = 0;
    john.coyoteTimeRemaining = 0;
    john.jumpWasHeld = input.jump;
    john.respawnRemaining = Math.max(0, john.respawnRemaining - dt);
    if (john.respawnRemaining <= TIMER_EPS) {
      respawnJohn(state, params);
    }
  } else {
    moveX = clampMoveInput(input.moveX);
    moveY = clampMoveInput(input.moveY ?? 0);

    if (john.elevatorTrip) {
      transportHandled = stepElevatorTrip(state, input, dt, params);
      if (state.phase !== 'survival') {
        return;
      }
    } else if (john.ductTrip) {
      transportHandled = stepDuctTrip(state, input, dt, params);
    } else if (!john.onStairId && tryPickupSpecialWeapon(state, input, params)) {
      // Weapon pickup handled on this strict upward press; do not also enter transport/stair
      transportHandled = true;
      john.jumpWasHeld = input.jump;
    } else if (!john.onStairId && tryStartTransport(state, input, params)) {
      transportHandled = true;
    }

    // 0. Stair attachment check (requires predominantly vertical input; prioritizes descending over crouching)
    const predominantlyVertical =
      Math.abs(moveY) > STAIR_INPUT_DEADZONE &&
      Math.abs(moveY) >= Math.abs(moveX) * params.stairAttachVerticalRatio;
    if (!transportHandled && !john.onStairId && predominantlyVertical) {
      const currentFloorIdx = getActiveFloorIndexForJohn(john.y, building);
      const currentFloorY = currentFloorIdx * building.floorHeight;
      const alignedWithFloor = Math.abs(john.y - currentFloorY) <= STAIR_FLOOR_DETACH_TOL;
      const candidate = alignedWithFloor
        ? findStairAtFloorAccess(building, currentFloorIdx, john.x, params.stairCaptureHalfWidth)
        : null;
      if (candidate) {
        const stairMinY = candidate.stair.bottomFloor * building.floorHeight;
        const stairMaxY = candidate.stair.topFloor * building.floorHeight;
        const canGoUp = moveY > STAIR_INPUT_DEADZONE && john.y < stairMaxY - EPS;
        const canGoDown = moveY < -STAIR_INPUT_DEADZONE && john.y > stairMinY + EPS;
        if (canGoUp || canGoDown) {
          john.onStairId = candidate.stair.id;
          john.stairIdleTimer = 0;
          john.crouching = false;
          john.x = candidate.accessX;
          john.y = currentFloorY;
          john.grounded = false;
          john.standingOnId = null;
          john.vx = 0;
          john.vy = 0;
          john.jumpElapsed = 0;
          john.jumpBufferRemaining = 0;
          john.coyoteTimeRemaining = 0;
        }
      }
    }

    const activeStair = transportHandled ? null : findStairById(building, john.onStairId);
    if (activeStair) {
      // Climbing / stopping mid-stair along inclined zigzag flights: no crouch, no gravity, no jump, silent
      const stairMinY = activeStair.bottomFloor * building.floorHeight;
      const stairMaxY = activeStair.topFloor * building.floorHeight;
      john.crouching = false;
      john.jumpWasHeld = input.jump;
      john.jumpBufferRemaining = 0;
      john.coyoteTimeRemaining = 0;

      const nearestFloorIdx = getActiveFloorIndexForJohn(john.y, building);
      const nearestFloorY = nearestFloorIdx * building.floorHeight;
      const alignedWithFloor = Math.abs(john.y - nearestFloorY) <= STAIR_FLOOR_DETACH_TOL;
      const pullingSidewaysAtLanding =
        alignedWithFloor &&
        Math.abs(moveX) > STAIR_INPUT_DEADZONE &&
        Math.abs(moveX) >= Math.abs(moveY);

      if (pullingSidewaysAtLanding) {
        // Step horizontally off the stair onto the aligned landing
        const accessX = getStairAccessXAtFloor(activeStair, nearestFloorIdx);
        if (accessX !== null) {
          john.x = accessX;
        }
        john.facing = moveX > 0 ? 1 : -1;
        detachFromStair(john, nearestFloorY, nearestFloorIdx);
      } else {
        john.vx = 0;
        if (Math.abs(moveY) > STAIR_INPUT_DEADZONE) {
          john.stairIdleTimer = 0;
          john.vy = moveY * climbSpeed;
          const targetY = Math.max(stairMinY, Math.min(stairMaxY, john.y + john.vy * dt));
          const pos = getStairPositionAtY(activeStair, targetY, moveY);
          john.x = pos.x;
          if (Math.abs(moveX) > STAIR_INPUT_DEADZONE) {
            john.facing = moveX > 0 ? 1 : -1;
          } else {
            john.facing = pos.travelDirX;
          }
          if (targetY >= stairMaxY - EPS) {
            detachFromStair(john, stairMaxY, activeStair.topFloor);
          } else if (targetY <= stairMinY + EPS) {
            detachFromStair(john, stairMinY, activeStair.bottomFloor);
          } else {
            john.y = pos.y;
          }
        } else {
          // Stopped mid-stair: can turn left/right and fire horizontally briefly.
          // After stairMaxMidStopSec outside a landing, smoothly slide down to the lower landing.
          if (Math.abs(moveX) > STAIR_INPUT_DEADZONE) {
            john.facing = moveX > 0 ? 1 : -1;
          }
          let autoSliding = false;
          if (alignedWithFloor && john.stairIdleTimer < params.stairMaxMidStopSec - TIMER_EPS) {
            john.stairIdleTimer = 0;
          } else {
            john.stairIdleTimer += dt;
            if (john.stairIdleTimer >= params.stairMaxMidStopSec - TIMER_EPS) {
              autoSliding = true;
              const lowerFloorIdx = Math.max(
                activeStair.bottomFloor,
                Math.floor((john.y - EPS) / building.floorHeight),
              );
              const lowerFloorY = lowerFloorIdx * building.floorHeight;
              john.vy = -climbSpeed * params.stairAutoSlideSpeedFactor;
              const targetY = Math.max(lowerFloorY, john.y + john.vy * dt);
              const pos = getStairPositionAtY(activeStair, targetY, -1);
              john.x = pos.x;
              if (targetY <= lowerFloorY + EPS) {
                detachFromStair(john, lowerFloorY, lowerFloorIdx);
              } else {
                john.y = pos.y;
              }
            }
          }
          if (!autoSliding) {
            john.vy = 0;
            const pos = getStairPositionAtY(activeStair, john.y, 1);
            john.x = pos.x;
          }
        }
      }
    }

    if (!transportHandled && !john.onStairId) {
      // Normal horizontal walking, crouching, and vertical jumping on the current floor
      const floorIndex = john.floorIndex;
      const floor = building.floors[floorIndex];
      const floorBaseY = floor.baseY;
      const floorCeilingY = floorBaseY + floor.height;
      const floorObstacles = floor.obstacles;

      // Crouch when holding deliberately downward (moveY <= -crouchJoystickMinDownY) while grounded outside a stair upper entry
      john.crouching = john.grounded && moveY <= -params.crouchJoystickMinDownY;
      const onBarefootGlassNow =
        john.grounded &&
        john.standingOnId === 'floor' &&
        findOverlappingGlassPatch(john.x, floor, params) !== null &&
        !(john.activeGlassId ? john.activeGlassProtected : john.sneakers > 0);
      const glassSpeedFactor = onBarefootGlassNow ? params.glassBarefootSpeedFactor : 1;
      const crouchSpeedFactor = john.crouching ? params.crouchWalkSpeedFactor : 1;
      john.vx = moveX * params.maxWalkSpeed * crouchSpeedFactor * glassSpeedFactor;

      if (Math.abs(moveX) > 0.01) {
        john.facing = moveX > 0 ? 1 : -1;
      }

      const activeJohnHeight = john.crouching
        ? params.johnHeight * params.crouchHeightFraction
        : params.johnHeight;

      // 1. Horizontal displacement with side collision against obstacles and walls
      const prevX = john.x;
      let nextX = prevX + john.vx * dt;

      if (john.vx !== 0) {
        for (const obs of floorObstacles) {
          if (!overlapsVertically(john.y, activeJohnHeight, obs)) continue;
          if (john.vx > 0 && prevX + halfW <= obs.x + EPS && nextX + halfW > obs.x) {
            nextX = obs.x - halfW;
          } else if (
            john.vx < 0 &&
            prevX - halfW >= obs.x + obs.width - EPS &&
            nextX - halfW < obs.x + obs.width
          ) {
            nextX = obs.x + obs.width + halfW;
          }
        }
      }

      // Clamp to corridor left/right walls
      nextX = Math.max(halfW, Math.min(floor.width - halfW, nextX));
      john.x = nextX;

      // 2. Check if John walked off the obstacle he was standing on (starts Coyote Time)
      if (john.grounded && john.standingOnId && john.standingOnId !== 'floor') {
        const support = findObstacleById(floorObstacles, john.standingOnId);
        if (!support || !overlapsHorizontally(john.x, halfW, support)) {
          john.grounded = false;
          john.crouching = false;
          john.standingOnId = null;
          john.vy = 0;
          john.coyoteTimeRemaining = params.coyoteTimeSec;
        }
      }

      // 3. Jump trigger with Jump Buffer (~100 ms) and Coyote Time (~80 ms); no double jump
      const jumpPressed = input.jump && !john.jumpWasHeld;
      if (jumpPressed) {
        john.jumpBufferRemaining = params.jumpBufferSec;
      }
      const canJump = john.grounded || john.coyoteTimeRemaining > TIMER_EPS;
      if (canJump && john.jumpBufferRemaining > TIMER_EPS) {
        john.vy = initialVelocity;
        john.grounded = false;
        john.crouching = false;
        john.standingOnId = null;
        john.jumpElapsed = 0;
        john.jumpBufferRemaining = 0;
        john.coyoteTimeRemaining = 0;
      }
      john.jumpWasHeld = input.jump;

      // 4. Vertical integration (exact constant-acceleration step) & landing
      if (!john.grounded) {
        const prevY = john.y;
        const prevVy = john.vy;
        let nextY = prevY + prevVy * dt - 0.5 * gravity * dt * dt;
        let nextVy = prevVy - gravity * dt;

        // Prevent regular jump from ever passing upward through the ceiling slab
        if (nextY + params.johnHeight > floorCeilingY) {
          nextY = floorCeilingY - params.johnHeight;
          if (nextVy > 0) nextVy = 0;
        }

        john.jumpElapsed += dt;

        let landedSurfaceY: number | null = null;
        let landedId: string | 'floor' | null = null;

        if (prevVy <= 0 || nextVy <= 0) {
          // Check obstacle top surfaces on this floor (pick highest crossed surface)
          for (const obs of floorObstacles) {
            const topY = obs.y + obs.height;
            if (!overlapsHorizontally(john.x, halfW, obs)) continue;
            if (prevY >= topY - EPS && nextY <= topY + EPS) {
              if (landedSurfaceY === null || topY > landedSurfaceY) {
                landedSurfaceY = topY;
                landedId = obs.id;
              }
            }
          }
        }

        // Check floor slab
        if (landedSurfaceY === null && nextY <= floorBaseY + EPS) {
          landedSurfaceY = floorBaseY;
          landedId = 'floor';
        }

        if (landedSurfaceY !== null && landedId !== null) {
          john.y = landedSurfaceY;
          john.vy = 0;
          john.grounded = true;
          john.standingOnId = landedId;
          john.jumpElapsed = 0;
          john.coyoteTimeRemaining = 0;

          // Stomp stagger + mini-bounce: descending from a jump (prevVy < 0) onto a non-staggered living terrorist
          let stomped = false;
          if (prevVy < 0) {
            for (const t of state.terrorists) {
              if (!t.alive || t.floorIndex !== floorIndex) continue;
              if (t.staggerRemaining > TIMER_EPS) continue;
              const overlapsX = Math.abs(john.x - t.x) < params.johnWidth;
              const sameGroundLevel =
                Math.abs(landedSurfaceY - floorBaseY) <= EPS &&
                Math.abs(t.y - floorBaseY) <= params.terroristJumpShotApexHeight + EPS;
              if (overlapsX && sameGroundLevel) {
                stomped = true;
                t.staggerRemaining = params.terroristStaggerDurationSec;
                t.vx = 0;
                t.windingUp = false;
                t.windupRemaining = 0;
                t.crouching = false;
                t.openingShotFired = false;
                t.alertRemaining = 0;
                t.flinchRemaining = 0;
                resetJumpShot(t, floorBaseY);
                state.events.push({
                  type: 'stagger',
                  targetId: t.id,
                  x: t.x,
                  y: t.y + params.johnHeight,
                  duration: params.terroristStaggerDurationSec,
                });
              }
            }
          }

          if (stomped) {
            john.vy = initialVelocity * params.stompBounceVelocityFraction;
            john.grounded = false;
            john.crouching = false;
            john.standingOnId = null;
            john.jumpElapsed = 0;
            john.coyoteTimeRemaining = 0;
          } else {
            if (prevVy < 0) {
              if (john.sneakers > 0) {
                // Rubber sneaker soles absorb jump landings silently while keeping momentum
              } else if (moveY <= -params.crouchJoystickMinDownY) {
                // Barefoot cushioned landing: silent, immediately enters crouch
                john.crouching = true;
                state.events.push({ type: 'cushioned_landing', x: john.x, y: john.y });
              } else {
                // Barefoot standing landing emits a short thud alerting nearby terrorists
                emitNoise(state, 'jump_landing', floorIndex, john.x);
              }
            }
            if (john.jumpBufferRemaining > TIMER_EPS) {
              // If jump was buffered just before landing, trigger it on this landing tick
              john.vy = initialVelocity;
              john.grounded = false;
              john.crouching = false;
              john.standingOnId = null;
              john.jumpElapsed = 0;
              john.jumpBufferRemaining = 0;
            }
          }
        } else {
          john.y = nextY;
          john.vy = nextVy;
        }
      }
    }

    // Update John's current floor index & keep state.corridor synced
    if (!john.elevatorTrip && !john.ductTrip) {
      if (john.onStairId) {
        john.floorIndex = getActiveFloorIndexForJohn(john.y, building);
      }
      state.corridor = corridorForFloor(building.floors[john.floorIndex]);
    }

    // 5. Horizontal weapons (stealth takedown / pistol / machine gun burst / charged grenade throw)
    const inBlockedTransport =
      Boolean(john.ductTrip) || (john.elevatorTrip !== null && john.elevatorTrip.phase !== 'selecting');
    const fireHeldNow = Boolean(input.fireHeld ?? input.fire);
    john.stealthTargetId = inBlockedTransport ? null : findStealthTakedownTarget(state, params);
    const executedStealthTakedown =
      !inBlockedTransport &&
      Boolean(input.fire) &&
      john.stealthTargetId !== null &&
      executeStealthTakedown(state, john.stealthTargetId, params);

    if (inBlockedTransport) {
      john.pistolBufferRemaining = 0;
      john.burstRemaining = 0;
      john.burstShotTimer = 0;
      john.grenadeCharging = false;
      john.grenadeChargeElapsed = 0;
      john.grenadeChargePower = 0;
    } else if (!executedStealthTakedown) {
      // Advance any active machine gun burst (rounds 2 and 3 separated by 0.1 s)
      if (john.burstRemaining > 0 && john.specialWeapon === 'machine_gun' && john.specialAmmo > 0) {
        john.burstShotTimer = decrementTimer(john.burstShotTimer, dt);
        if (john.burstShotTimer <= TIMER_EPS) {
          fireJohnMachineGunRound(state, params);
          if (john.burstRemaining > 0) {
            john.burstRemaining -= 1;
            john.burstShotTimer = john.burstRemaining > 0 ? params.machineGunBurstShotIntervalSec : 0;
          }
        }
      } else if (john.burstRemaining > 0) {
        john.burstRemaining = 0;
        john.burstShotTimer = 0;
      }

      if (john.specialWeapon === 'grenade' && john.specialAmmo > 0) {
        john.pistolBufferRemaining = 0;
        if (input.cancelGrenade) {
          john.grenadeCharging = false;
          john.grenadeChargeElapsed = 0;
          john.grenadeChargePower = 0;
        } else if (fireHeldNow) {
          if (!john.grenadeCharging) {
            if (!john.fireWasHeld || input.fire) {
              john.grenadeCharging = true;
              john.grenadeChargeElapsed = dt;
              john.grenadeChargePower = Math.min(1, john.grenadeChargeElapsed / params.grenadeChargeFullSec);
            }
          } else {
            john.grenadeChargeElapsed += dt;
            john.grenadeChargePower = Math.min(1, john.grenadeChargeElapsed / params.grenadeChargeFullSec);
          }
        } else if (john.grenadeCharging) {
          // Released fire button: quick tap => medium range, hold => charged power
          const isQuickTap = john.grenadeChargeElapsed <= params.grenadeTapThresholdSec + TIMER_EPS;
          const power = isQuickTap ? params.grenadeTapPower : john.grenadeChargePower;
          throwJohnGrenade(state, power, params);
        }
      } else {
        john.grenadeCharging = false;
        john.grenadeChargeElapsed = 0;
        john.grenadeChargePower = 0;
        if (input.fire) {
          john.pistolBufferRemaining = params.pistolBufferSec;
        }
        if (
          john.pistolBufferRemaining > TIMER_EPS &&
          john.pistolCooldown <= TIMER_EPS &&
          john.burstRemaining === 0
        ) {
          if (john.specialWeapon === 'machine_gun' && john.specialAmmo > 0) {
            startJohnMachineGunBurst(state, params);
          } else {
            tryFirePistol(state, params);
          }
        }
      }
    }
    john.fireWasHeld = fireHeldNow;

    if (john.preferTransportAfterSwap && !findNearbySpecialWeapon(state, params)) {
      john.preferTransportAfterSwap = false;
    }

    john.contextualAction = getContextualAction(state, params);
  }

  // Advance elevator door visuals and arrival beacons
  stepElevatorDoorVisuals(state, dt, params);

  // 6. Advance active projectiles first (allows simultaneous deaths & posthumous kills)
  stepBullets(state, dt, params);

  // 6a. Advance live grenades (bounces, 2 s fuse, explosions)
  stepGrenades(state, dt, params);

  // 6b. Advance glass contact, footprints, and ground items
  stepGlassAndFootprints(state, dt, params);
  if (isJohnSlowedByGlass(state, params)) {
    const crouchSpeedFactor = john.crouching ? params.crouchWalkSpeedFactor : 1;
    john.vx = moveX * params.maxWalkSpeed * crouchSpeedFactor * params.glassBarefootSpeedFactor;
  }
  stepGroundItems(state, dt, params);

  // 6c. Advance terrorists (patrol, perception, hearing, combat, and respawns)
  stepTerrorists(state, dt, params);

  // 6d. Advance unique machine gun respawn timer (15 s after exhaustion)
  stepMachineGunRespawn(state, dt, params);

  // Refresh stealth takedown eligibility indicator after movement and AI updates
  john.stealthTargetId = findStealthTakedownTarget(state, params);

  // 7. Smooth camera with directional lookahead (X) and 3-floor vertical centering (Y)
  const targetLookAhead =
    !john.crouching && Math.abs(moveX) > 0.01
      ? moveX * params.cameraLookAheadDistance
      : john.facing * params.cameraLookAheadDistance * 0.5;
  const lookAheadAlpha = 1 - Math.exp(-params.cameraLookAheadSmoothRate * dt);
  camera.lookAhead += (targetLookAhead - camera.lookAhead) * lookAheadAlpha;

  const desiredCamX = clampCameraX(
    john.x + camera.lookAhead,
    building.floorWidth,
    params.screenWidth,
  );
  const camAlphaX = 1 - Math.exp(-params.cameraSmoothRateX * dt);
  camera.x += (desiredCamX - camera.x) * camAlphaX;
  camera.x = clampCameraX(camera.x, building.floorWidth, params.screenWidth);

  const desiredCamY = clampCameraY(
    john.y + building.floorHeight * 0.5,
    building.floorCount,
    building.floorHeight,
    params.visibleFloors,
  );
  const camAlphaY = 1 - Math.exp(-params.cameraSmoothRateY * dt);
  camera.y += (desiredCamY - camera.y) * camAlphaY;
  camera.y = clampCameraY(
    camera.y,
    building.floorCount,
    building.floorHeight,
    params.visibleFloors,
  );

  // 8. Advance fixed clock
  state.tick += 1;
  state.time = state.tick * dt;
}

function respawnJohn(state: SimState, params: SimParams): void {
  const { john, building } = state;
  const spot = pickJohnRespawnPoint(state, params);
  const floor = building.floors[spot.floorIndex];

  john.x = spot.x;
  john.y = spot.y;
  john.vx = 0;
  john.vy = 0;
  john.floorIndex = spot.floorIndex;
  john.onStairId = null;
  john.stairIdleTimer = 0;
  john.crouching = false;
  john.grounded = true;
  john.standingOnId = 'floor';
  john.jumpElapsed = 0;
  john.jumpBufferRemaining = 0;
  john.coyoteTimeRemaining = 0;
  john.hp = john.maxHp;
  john.alive = true;
  john.respawnRemaining = 0;
  john.spawnProtectionRemaining = params.spawnProtectionSec;
  john.transportCooldownRemaining = 0;
  john.elevatorTrip = null;
  john.ductTrip = null;
  john.pistolCooldown = 0;
  john.pistolBufferRemaining = 0;
  john.hitFlashRemaining = 0;
  john.specialWeapon = null;
  john.specialAmmo = 0;
  john.burstRemaining = 0;
  john.burstShotTimer = 0;
  john.weaponPickupCooldownRemaining = 0;
  john.preferTransportAfterSwap = false;
  john.grenadeCharging = false;
  john.grenadeChargeElapsed = 0;
  john.grenadeChargePower = 0;
  john.fireWasHeld = false;
  john.sneakers = 0;
  john.vest = 0;
  john.hasCard = false;
  john.activeGlassId = null;
  john.activeGlassProtected = false;
  john.activeGlassPendingBreak = false;
  john.bloodTrailRemaining = 0;
  john.bloodFootprintCooldown = 0;
  john.stealthTargetId = null;
  state.corridor = corridorForFloor(floor);
  john.contextualAction = getContextualAction(state, params);
  state.events.push({ type: 'respawn', targetId: 'john', x: john.x, y: john.y });
}

function tryFirePistol(state: SimState, params: SimParams): void {
  const { john } = state;
  if (!john.alive || john.pistolCooldown > TIMER_EPS) return;

  const dx = john.facing;
  const angle = dx > 0 ? 0 : Math.PI;
  const shotHeight = john.crouching ? 'low' : 'high';
  const muzzle = getMuzzlePosition(john, params);
  const muzzleX = muzzle.x;
  const muzzleY = muzzle.y;

  // Attacking cancels spawn protection immediately and consumes any buffered shot
  john.spawnProtectionRemaining = 0;
  john.pistolCooldown = john.crouching ? params.pistolCrouchedCooldownSec : params.pistolCooldownSec;
  john.pistolBufferRemaining = 0;

  const bullet: BulletState = {
    id: state.nextBulletId++,
    ownerId: 'john',
    x: muzzleX,
    y: muzzleY,
    vx: dx * params.bulletSpeed,
    vy: 0,
    remainingRange: params.bulletMaxRange,
    shotHeight,
  };
  state.bullets.push(bullet);
  state.events.push({
    type: 'shot',
    ownerId: 'john',
    x: muzzleX,
    y: muzzleY,
    angle,
    shotHeight,
    weapon: 'pistol',
  });
  emitNoise(state, 'pistol', john.floorIndex, muzzleX);
}

function fireJohnMachineGunRound(state: SimState, params: SimParams): void {
  const { john } = state;
  if (!john.alive || john.specialWeapon !== 'machine_gun' || john.specialAmmo <= 0) return;

  const dx = john.facing;
  const angle = dx > 0 ? 0 : Math.PI;
  const shotHeight = john.crouching ? 'low' : 'high';
  const muzzle = getMuzzlePosition(john, params);

  john.spawnProtectionRemaining = 0;
  state.bullets.push({
    id: state.nextBulletId++,
    ownerId: 'john',
    x: muzzle.x,
    y: muzzle.y,
    vx: dx * params.bulletSpeed,
    vy: 0,
    remainingRange: params.bulletMaxRange,
    shotHeight,
  });
  state.events.push({
    type: 'shot',
    ownerId: 'john',
    x: muzzle.x,
    y: muzzle.y,
    angle,
    shotHeight,
    weapon: 'machine_gun',
  });
  emitNoise(state, 'machine_gun', john.floorIndex, muzzle.x);

  john.specialAmmo -= 1;
  if (john.specialAmmo <= 0) {
    john.specialWeapon = null;
    john.specialAmmo = 0;
    john.burstRemaining = 0;
    john.burstShotTimer = 0;
    state.machineGunRespawnRemaining = params.machineGunRespawnDelaySec;
  }
}

function startJohnMachineGunBurst(state: SimState, params: SimParams): void {
  const { john } = state;
  if (!john.alive || john.specialWeapon !== 'machine_gun' || john.specialAmmo <= 0) return;
  if (john.pistolCooldown > TIMER_EPS || john.burstRemaining > 0) return;

  john.pistolCooldown = params.machineGunJohnBurstCooldownSec;
  john.pistolBufferRemaining = 0;

  const burstCount = Math.min(params.machineGunBurstSize, john.specialAmmo);
  fireJohnMachineGunRound(state, params);
  if (john.specialWeapon === 'machine_gun' && burstCount > 1 && john.specialAmmo > 0) {
    john.burstRemaining = burstCount - 1;
    john.burstShotTimer = params.machineGunBurstShotIntervalSec;
  }
}

function throwJohnGrenade(state: SimState, power: number, params: SimParams): void {
  const { john } = state;
  if (!john.alive || john.specialWeapon !== 'grenade' || john.specialAmmo <= 0) return;

  const muzzle = getMuzzlePosition(john, params);
  const vel = computeGrenadeVelocity(john.facing, power, params);
  john.spawnProtectionRemaining = 0;
  john.specialWeapon = null;
  john.specialAmmo = 0;
  john.grenadeCharging = false;
  john.grenadeChargeElapsed = 0;
  john.grenadeChargePower = 0;
  john.pistolBufferRemaining = 0;
  spawnGrenade(state, 'john', john.floorIndex, muzzle.x, muzzle.y, vel.x, vel.y, params);
}

function stepBullets(state: SimState, dt: number, params: SimParams): void {
  const { bullets, building, john, terrorists } = state;
  const halfW = params.johnWidth / 2;
  const survivors: BulletState[] = [];
  // Collect deaths that happen in this tick so simultaneous hits resolve fairly
  const deadJohnPending = { hit: false, x: 0, y: 0 };
  const deadTerroristsPending = new Set<string>();

  for (const b of bullets) {
    let distLeft = Math.min(Math.hypot(b.vx, b.vy) * dt, b.remainingRange);
    let alive = distLeft > TIMER_EPS;

    while (alive && distLeft > TIMER_EPS) {
      const speed = Math.hypot(b.vx, b.vy);
      if (speed <= TIMER_EPS) {
        alive = false;
        break;
      }
      const dx = b.vx / speed;
      const dy = b.vy / speed;

      const bulletFloor = building.floors[getFloorIndexForY(b.y, building)];
      const bulletCorridor = corridorForFloor(bulletFloor);
      const geoHit = raycastCorridor(b.x, b.y, dx, dy, distLeft, bulletCorridor);
      const segLen = geoHit ? geoHit.distance : distLeft;
      const endX = b.x + dx * segLen;
      const endY = b.y + dy * segLen;

      // Find the earliest character or live grenade hit along this sub-segment
      type HitCandidate = {
        kind: 'john' | 'terrorist' | 'grenade';
        t: number;
        x: number;
        y: number;
        terroristIdx: number;
        grenadeIdx: number;
      };
      let bestHit: HitCandidate | null = null;

      const checkTarget = (
        kind: 'john' | 'terrorist',
        targetX: number,
        targetY: number,
        targetHeight: number,
        terroristIdx: number,
        currentBest: HitCandidate | null,
      ): HitCandidate | null => {
        const t = segmentIntersectsAabb(
          b.x,
          b.y,
          endX,
          endY,
          targetX - halfW,
          targetY,
          targetX + halfW,
          targetY + targetHeight,
        );
        if (t !== null && (!currentBest || t < currentBest.t)) {
          return {
            kind,
            t,
            x: b.x + (endX - b.x) * t,
            y: b.y + (endY - b.y) * t,
            terroristIdx,
            grenadeIdx: -1,
          };
        }
        return currentBest;
      };

      const crouchH = params.johnHeight * params.crouchHeightFraction;
      if (john.alive && !isJohnHiddenInTransport(john) && b.ownerId !== 'john') {
        const johnH = john.crouching ? crouchH : params.johnHeight;
        bestHit = checkTarget('john', john.x, john.y, johnH, -1, bestHit);
      }

      for (let i = 0; i < terrorists.length; i += 1) {
        const terr = terrorists[i];
        if (!terr.alive) continue;
        if (b.ownerId === terr.id) continue;
        const terrH = terr.crouching ? crouchH : params.johnHeight;
        bestHit = checkTarget('terrorist', terr.x, terr.y, terrH, i, bestHit);
      }

      const grenadeHitR = params.grenadeHitRadius;
      for (let i = 0; i < state.grenades.length; i += 1) {
        const g = state.grenades[i];
        if (g.floorIndex !== bulletFloor.index) continue;
        const t = segmentIntersectsAabb(
          b.x,
          b.y,
          endX,
          endY,
          g.x - grenadeHitR,
          g.y - grenadeHitR,
          g.x + grenadeHitR,
          g.y + grenadeHitR,
        );
        if (t !== null && (!bestHit || t < bestHit.t)) {
          bestHit = {
            kind: 'grenade',
            t,
            x: b.x + (endX - b.x) * t,
            y: b.y + (endY - b.y) * t,
            terroristIdx: -1,
            grenadeIdx: i,
          };
        }
      }

      if (bestHit) {
        alive = false;
        if (bestHit.kind === 'grenade') {
          const [hitGrenade] = state.grenades.splice(bestHit.grenadeIdx, 1);
          if (hitGrenade) {
            detonateExplosion(
              state,
              hitGrenade.floorIndex,
              hitGrenade.x,
              hitGrenade.y,
              hitGrenade.ownerId,
              params,
            );
          }
        } else if (bestHit.kind === 'john') {
          const res = applyBallisticOrExplosiveDamage(
            state,
            'john',
            1,
            bestHit.x,
            bestHit.y,
            b.ownerId,
            params,
            isJohnProtected(john),
          );
          if (res.died && !deadJohnPending.hit) {
            deadJohnPending.hit = true;
            deadJohnPending.x = john.x;
            deadJohnPending.y = john.y;
          }
        } else {
          const terr = terrorists[bestHit.terroristIdx];
          const terrHeight = terr.crouching ? crouchH : params.johnHeight;
          const isHeadshot = bestHit.y - terr.y > terrHeight * params.vestTopFraction;
          const bypassVest = (b.shotHeight === 'low' && !terr.crouching) || isHeadshot;
          const res = applyBallisticOrExplosiveDamage(
            state,
            terr,
            1,
            bestHit.x,
            bestHit.y,
            b.ownerId,
            params,
            false,
            bypassVest,
          );
          if (res.died) {
            deadTerroristsPending.add(terr.id);
          }
        }
        break;
      }

      if (geoHit) {
        b.x = geoHit.x;
        b.y = geoHit.y;
        b.remainingRange -= geoHit.distance;
        distLeft -= geoHit.distance;
        if (geoHit.material === 'wood') {
          damageCrateObstacle(state, bulletFloor.index, geoHit.surfaceId, 1, geoHit.x, geoHit.y, params);
        }
        state.events.push({
          type: 'absorb',
          x: geoHit.x,
          y: geoHit.y,
          material: geoHit.material,
        });
        alive = false;
      } else {
        b.x = endX;
        b.y = endY;
        b.remainingRange -= segLen;
        distLeft -= segLen;
      }

      if (b.remainingRange <= TIMER_EPS) {
        alive = false;
      }
    }

    if (alive) {
      survivors.push(b);
    }
  }

  // Apply simultaneous deaths after processing all bullets for this tick
  if (deadJohnPending.hit && john.alive) {
    john.alive = false;
    john.crouching = false;
    john.vx = 0;
    john.vy = 0;
    john.pistolBufferRemaining = 0;
    john.respawnRemaining = params.respawnDelaySec;
    john.deathX = deadJohnPending.x;
    john.deathY = deadJohnPending.y;
    dropJohnEquipment(state, params);
    state.events.push({ type: 'death', targetId: 'john', x: john.x, y: john.y });
  }
  if (deadTerroristsPending.size > 0) {
    for (const terr of terrorists) {
      if (!terr.alive || !deadTerroristsPending.has(terr.id)) continue;
      terr.alive = false;
      terr.vx = 0;
      terr.windingUp = false;
      terr.burstRemaining = 0;
      terr.burstShotTimer = 0;
      resetJumpShot(terr, terr.y);
      terr.respawnRemaining = params.terroristRespawnDelaySec;
      terr.deathX = terr.x;
      terr.deathY = terr.y;
      dropTerroristEquipment(state, terr, params);
      state.stats.terroristsEliminated += 1;
      state.events.push({ type: 'death', targetId: terr.id, x: terr.x, y: terr.y });
    }
  }

  state.bullets = survivors;
}

/**
 * Replays a sequence of per-tick inputs deterministically from a seed.
 */
export function replaySimulation(
  seed: number,
  inputs: readonly PlayerInput[],
  options?: SimulationOptions,
): SimState {
  const params = resolveSimParams(options);
  const state = createSimulation(seed, options);
  for (const input of inputs) {
    stepSimulation(state, input, params);
  }
  return state;
}
