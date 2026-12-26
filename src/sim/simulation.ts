import { buildDefaultCorridorObstacles } from './corridor.js';
import { DEFAULT_SIM_PARAMS, deriveJumpKinematics, type SimParams } from './params.js';
import { normalizeSeed } from './rng.js';
import type { Obstacle, PlayerInput, SimState } from './types.js';

const EPS = 1e-6;

export interface SimulationOptions extends Partial<SimParams> {
  obstacles?: readonly Obstacle[];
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

export function createSimulation(seed: number, options?: SimulationOptions): SimState {
  const params = resolveSimParams(options);
  const normalizedSeed = normalizeSeed(seed);
  const obstacles = options?.obstacles
    ? options.obstacles.map((o) => ({ ...o }))
    : buildDefaultCorridorObstacles(params);

  const halfJohnW = params.johnWidth / 2;
  const spawnX = Math.max(halfJohnW, Math.min(params.corridorWidth - halfJohnW, params.spawnX));
  const initialCamX = clampCameraX(spawnX, params.corridorWidth, params.screenWidth);

  return {
    seed: normalizedSeed,
    rngState: normalizedSeed,
    tick: 0,
    time: 0,
    john: {
      x: spawnX,
      y: 0,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: true,
      standingOnId: 'floor',
      jumpElapsed: 0,
      jumpWasHeld: false,
    },
    camera: {
      x: initialCamX,
      lookAhead: 0,
    },
    corridor: {
      width: params.corridorWidth,
      floorHeight: params.floorHeight,
      obstacles,
    },
  };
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
  const { john, corridor, camera } = state;

  const moveX = clampMoveInput(input.moveX);
  john.vx = moveX * params.maxWalkSpeed;

  if (Math.abs(moveX) > 0.01) {
    john.facing = moveX > 0 ? 1 : -1;
  }

  // 1. Horizontal displacement with side collision against obstacles and walls
  const prevX = john.x;
  let nextX = prevX + john.vx * dt;

  if (john.vx !== 0) {
    for (const obs of corridor.obstacles) {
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
  nextX = Math.max(halfW, Math.min(corridor.width - halfW, nextX));
  john.x = nextX;

  // 2. Check if John walked off the obstacle he was standing on
  if (john.grounded && john.standingOnId && john.standingOnId !== 'floor') {
    const support = findObstacleById(corridor.obstacles, john.standingOnId);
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
    const nextY = prevY + prevVy * dt - 0.5 * gravity * dt * dt;
    const nextVy = prevVy - gravity * dt;

    john.jumpElapsed += dt;

    let landedSurfaceY: number | null = null;
    let landedId: string | 'floor' | null = null;

    if (prevVy <= 0 || nextVy <= 0) {
      // Check obstacle top surfaces (pick highest crossed surface)
      for (const obs of corridor.obstacles) {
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

    // Check floor
    if (landedSurfaceY === null && nextY <= EPS) {
      landedSurfaceY = 0;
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

  // 5. Smooth camera with directional lookahead
  const targetLookAhead =
    Math.abs(moveX) > 0.01
      ? moveX * params.cameraLookAheadDistance
      : john.facing * params.cameraLookAheadDistance * 0.5;
  const lookAheadAlpha = 1 - Math.exp(-params.cameraLookAheadSmoothRate * dt);
  camera.lookAhead += (targetLookAhead - camera.lookAhead) * lookAheadAlpha;

  const desiredCamX = clampCameraX(
    john.x + camera.lookAhead,
    corridor.width,
    params.screenWidth,
  );
  const camAlpha = 1 - Math.exp(-params.cameraSmoothRateX * dt);
  camera.x += (desiredCamX - camera.x) * camAlpha;
  camera.x = clampCameraX(camera.x, corridor.width, params.screenWidth);

  // 6. Advance fixed clock
  state.tick += 1;
  state.time = state.tick * dt;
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
