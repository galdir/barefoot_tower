import { buildBuilding, getStairAccessXAtFloor, getStairPositionAtY } from './building.js';
import {
  isReflectiveMaterial,
  raycastCorridor,
  reflectVector,
  segmentIntersectsAabb,
} from './geometry.js';
import { DEFAULT_SIM_PARAMS, deriveJumpKinematics, type SimParams } from './params.js';
import { normalizeSeed } from './rng.js';
import {
  TIMER_EPS,
  corridorForFloor,
  createTerrorists,
  decrementTimer,
  emitNoise,
  pickJohnRespawnPoint,
  stepTerrorists,
} from './terrorists.js';
import {
  STAIR_FLOOR_DETACH_TOL,
  createElevatorDoors,
  getContextualAction,
  isJohnHiddenInTransport,
  isJohnProtected,
  stepDuctTrip,
  stepElevatorDoorVisuals,
  stepElevatorTrip,
  tryStartTransport,
} from './transport.js';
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
    john: {
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      facing: 1,
      floorIndex: spawnFloorIndex,
      onStairId: null,
      grounded: true,
      standingOnId: 'floor',
      jumpElapsed: 0,
      jumpWasHeld: false,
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
      aiming: false,
      aimAngle: 0,
      hitFlashRemaining: 0,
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
    pendingNoises: [],
    events: [],
  };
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
  john.y = floorY;
  john.vy = 0;
  john.grounded = true;
  john.standingOnId = 'floor';
  john.floorIndex = floorIndex;
}

/** Returns John's muzzle world position used for aim prediction and shot origin. */
export function getMuzzlePosition(
  john: SimState['john'],
  params: SimParams = DEFAULT_SIM_PARAMS,
): { x: number; y: number } {
  return {
    x: john.x,
    y: john.y + params.johnHeight * params.muzzleHeightFraction,
  };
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

  // Decrement timers cleanly (with float tolerance so exact 30/120/180 tick limits match spec)
  john.pistolCooldown = decrementTimer(john.pistolCooldown, dt);
  john.spawnProtectionRemaining = decrementTimer(john.spawnProtectionRemaining, dt);
  john.transportCooldownRemaining = decrementTimer(john.transportCooldownRemaining, dt);
  john.hitFlashRemaining = decrementTimer(john.hitFlashRemaining, dt);

  let moveX = 0;
  let moveY = 0;
  let transportHandled = false;

  if (!john.alive) {
    john.vx = 0;
    john.vy = 0;
    john.aiming = false;
    john.onStairId = null;
    john.elevatorTrip = null;
    john.ductTrip = null;
    john.contextualAction = null;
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
    } else if (john.ductTrip) {
      transportHandled = stepDuctTrip(state, input, dt, params);
    } else if (!john.onStairId && tryStartTransport(state, input, params)) {
      transportHandled = true;
    }

    // 0. Stair attachment check when not currently on a stair or transport
    if (!transportHandled && !john.onStairId && Math.abs(moveY) > STAIR_INPUT_DEADZONE) {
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
          john.x = candidate.accessX;
          john.y = currentFloorY;
          john.grounded = false;
          john.standingOnId = null;
          john.vx = 0;
          john.vy = 0;
          john.jumpElapsed = 0;
        }
      }
    }

    const activeStair = transportHandled ? null : findStairById(building, john.onStairId);
    if (activeStair) {
      // Climbing / stopping mid-stair along inclined zigzag flights: no gravity, no jump, silent, aim stays available
      const stairMinY = activeStair.bottomFloor * building.floorHeight;
      const stairMaxY = activeStair.topFloor * building.floorHeight;
      john.jumpWasHeld = input.jump;

      const nearestFloorIdx = getActiveFloorIndexForJohn(john.y, building);
      const nearestFloorY = nearestFloorIdx * building.floorHeight;
      const alignedWithFloor = Math.abs(john.y - nearestFloorY) <= STAIR_FLOOR_DETACH_TOL;
      const activelyAiming = Boolean(input.aimActive || input.fire);

      if (Math.abs(moveY) <= STAIR_INPUT_DEADZONE && alignedWithFloor && Math.abs(moveX) > STAIR_INPUT_DEADZONE) {
        // Step horizontally off the stair onto the aligned floor
        const accessX = getStairAccessXAtFloor(activeStair, nearestFloorIdx);
        if (accessX !== null) {
          john.x = accessX;
        }
        detachFromStair(john, nearestFloorY, nearestFloorIdx);
      } else {
        john.vx = 0;
        if (Math.abs(moveY) > STAIR_INPUT_DEADZONE) {
          john.vy = moveY * climbSpeed;
          const targetY = Math.max(stairMinY, Math.min(stairMaxY, john.y + john.vy * dt));
          const pos = getStairPositionAtY(activeStair, targetY, moveY);
          john.x = pos.x;
          if (!activelyAiming) {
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
          // Stopped mid-stair
          john.vy = 0;
          const pos = getStairPositionAtY(activeStair, john.y, 1);
          john.x = pos.x;
        }
      }
    }

    if (!transportHandled && !john.onStairId) {
      // Normal horizontal walking and vertical jumping on the current floor
      const floorIndex = getActiveFloorIndexForJohn(john.y, building);
      const floor = building.floors[floorIndex];
      const floorBaseY = floor.baseY;
      const floorCeilingY = floorBaseY + floor.height;
      const floorObstacles = floor.obstacles;

      john.vx = moveX * params.maxWalkSpeed;

      if (Math.abs(moveX) > 0.01) {
        john.facing = moveX > 0 ? 1 : -1;
      }

      // 1. Horizontal displacement with side collision against obstacles and walls
      const prevX = john.x;
      let nextX = prevX + john.vx * dt;

      if (john.vx !== 0) {
        for (const obs of floorObstacles) {
          if (!overlapsVertically(john.y, params.johnHeight, obs)) continue;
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

      // 2. Check if John walked off the obstacle he was standing on
      if (john.grounded && john.standingOnId && john.standingOnId !== 'floor') {
        const support = findObstacleById(floorObstacles, john.standingOnId);
        if (!support || !overlapsHorizontally(john.x, halfW, support)) {
          john.grounded = false;
          john.standingOnId = null;
          john.vy = 0;
        }
      }

      // 3. Jump trigger (no double jump; must be grounded and newly pressed)
      const jumpPressed = input.jump && !john.jumpWasHeld;
      if (john.grounded && jumpPressed) {
        john.vy = initialVelocity;
        john.grounded = false;
        john.standingOnId = null;
        john.jumpElapsed = 0;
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
        } else {
          john.y = nextY;
          john.vy = nextVy;
        }
      }
    }

    // Update John's current floor index & keep state.corridor synced
    if (!john.elevatorTrip && !john.ductTrip) {
      john.floorIndex = getActiveFloorIndexForJohn(john.y, building);
      state.corridor = corridorForFloor(building.floors[john.floorIndex]);
    }

    // 5. Manual 360° aim, cancel, and pistol fire (never reduces walk speed; available on stairs; disabled during travel)
    if (john.ductTrip || (john.elevatorTrip && john.elevatorTrip.phase !== 'selecting')) {
      john.aiming = false;
    } else if (input.aimCancel) {
      john.aiming = false;
    } else {
      if (typeof input.aimAngle === 'number' && Number.isFinite(input.aimAngle)) {
        john.aimAngle = input.aimAngle;
      }
      if (input.aimActive) {
        john.aiming = true;
      }
      if (input.fire) {
        john.aiming = false;
        tryFirePistol(state, params);
      } else if (!input.aimActive) {
        john.aiming = false;
      }
    }

    john.contextualAction = getContextualAction(state, params);
  }

  // Advance elevator door visuals and arrival beacons
  stepElevatorDoorVisuals(state, dt, params);

  // 6. Advance active projectiles first (allows simultaneous deaths & posthumous kills)
  stepBullets(state, dt, params);

  // 6b. Advance terrorists (patrol, perception, hearing, combat, and respawns)
  stepTerrorists(state, dt, params);

  // 7. Smooth camera with directional lookahead (X) and 3-floor vertical centering (Y)
  const aimLook =
    john.alive && john.aiming
      ? Math.cos(john.aimAngle) * params.cameraLookAheadDistance
      : null;
  const targetLookAhead =
    aimLook !== null
      ? aimLook
      : Math.abs(moveX) > 0.01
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
  john.grounded = true;
  john.standingOnId = 'floor';
  john.jumpElapsed = 0;
  john.hp = john.maxHp;
  john.alive = true;
  john.respawnRemaining = 0;
  john.spawnProtectionRemaining = params.spawnProtectionSec;
  john.transportCooldownRemaining = 0;
  john.elevatorTrip = null;
  john.ductTrip = null;
  john.pistolCooldown = 0;
  john.aiming = false;
  john.hitFlashRemaining = 0;
  state.corridor = corridorForFloor(floor);
  john.contextualAction = getContextualAction(state, params);
  state.events.push({ type: 'respawn', targetId: 'john', x: john.x, y: john.y });
}

function tryFirePistol(state: SimState, params: SimParams): void {
  const { john } = state;
  if (!john.alive || john.pistolCooldown > TIMER_EPS) return;

  const angle = john.aimAngle;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const muzzle = getMuzzlePosition(john, params);
  const muzzleX = muzzle.x;
  const muzzleY = muzzle.y;

  // Attacking cancels spawn protection immediately
  john.spawnProtectionRemaining = 0;
  john.pistolCooldown = params.pistolCooldownSec;

  const bullet: BulletState = {
    id: state.nextBulletId++,
    ownerId: 'john',
    x: muzzleX,
    y: muzzleY,
    vx: dx * params.bulletSpeed,
    vy: dy * params.bulletSpeed,
    remainingRange: params.bulletMaxRange,
    bouncesRemaining: 1,
    hasReflected: false,
  };
  state.bullets.push(bullet);
  state.events.push({ type: 'shot', ownerId: 'john', x: muzzleX, y: muzzleY, angle });
  emitNoise(state, 'pistol', john.floorIndex, muzzleX);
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

      // Find the earliest character hit along this sub-segment (John or any living terrorist)
      type HitCandidate = {
        kind: 'john' | 'terrorist';
        t: number;
        x: number;
        y: number;
        terroristIdx: number;
      };
      let bestHit: HitCandidate | null = null;

      const checkTarget = (
        kind: 'john' | 'terrorist',
        targetX: number,
        targetY: number,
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
          targetY + params.johnHeight,
        );
        if (t !== null && (!currentBest || t < currentBest.t)) {
          return {
            kind,
            t,
            x: b.x + (endX - b.x) * t,
            y: b.y + (endY - b.y) * t,
            terroristIdx,
          };
        }
        return currentBest;
      };

      if (john.alive && !isJohnHiddenInTransport(john) && (b.ownerId !== 'john' || b.hasReflected)) {
        bestHit = checkTarget('john', john.x, john.y, -1, bestHit);
      }

      for (let i = 0; i < terrorists.length; i += 1) {
        const terr = terrorists[i];
        if (!terr.alive) continue;
        if (b.ownerId === terr.id && !b.hasReflected) continue;
        bestHit = checkTarget('terrorist', terr.x, terr.y, i, bestHit);
      }

      if (bestHit) {
        alive = false;
        if (bestHit.kind === 'john') {
          if (isJohnProtected(john)) {
            state.events.push({
              type: 'hit',
              targetId: 'john',
              ownerId: b.ownerId,
              x: bestHit.x,
              y: bestHit.y,
              damage: 0,
              blockedByProtection: true,
            });
          } else {
            john.hp = Math.max(0, john.hp - 1);
            john.hitFlashRemaining = params.hitFlashSec;
            state.events.push({
              type: 'hit',
              targetId: 'john',
              ownerId: b.ownerId,
              x: bestHit.x,
              y: bestHit.y,
              damage: 1,
              blockedByProtection: false,
            });
            if (john.hp === 0 && !deadJohnPending.hit) {
              deadJohnPending.hit = true;
              deadJohnPending.x = john.x;
              deadJohnPending.y = john.y;
            }
          }
        } else {
          const terr = terrorists[bestHit.terroristIdx];
          terr.hp = Math.max(0, terr.hp - 1);
          terr.hitFlashRemaining = params.hitFlashSec;
          state.events.push({
            type: 'hit',
            targetId: terr.id,
            ownerId: b.ownerId,
            x: bestHit.x,
            y: bestHit.y,
            damage: 1,
            blockedByProtection: false,
          });
          if (terr.hp === 0) {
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

        if (!isReflectiveMaterial(geoHit.material) || b.bouncesRemaining <= 0) {
          state.events.push({
            type: 'absorb',
            x: geoHit.x,
            y: geoHit.y,
            material: geoHit.material,
          });
          alive = false;
        } else {
          const refl = reflectVector(dx, dy, geoHit.nx, geoHit.ny);
          b.vx = refl.x * speed;
          b.vy = refl.y * speed;
          b.x += geoHit.nx * 1e-5;
          b.y += geoHit.ny * 1e-5;
          b.bouncesRemaining -= 1;
          b.hasReflected = true;
          state.events.push({
            type: 'ricochet',
            x: geoHit.x,
            y: geoHit.y,
            material: geoHit.material,
          });
        }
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
    john.aiming = false;
    john.vx = 0;
    john.vy = 0;
    john.respawnRemaining = params.respawnDelaySec;
    john.deathX = deadJohnPending.x;
    john.deathY = deadJohnPending.y;
    state.events.push({ type: 'death', targetId: 'john', x: john.x, y: john.y });
  }
  if (deadTerroristsPending.size > 0) {
    for (const terr of terrorists) {
      if (!terr.alive || !deadTerroristsPending.has(terr.id)) continue;
      terr.alive = false;
      terr.vx = 0;
      terr.windingUp = false;
      terr.respawnRemaining = params.terroristRespawnDelaySec;
      terr.deathX = terr.x;
      terr.deathY = terr.y;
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
