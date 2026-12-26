export {
  DEFAULT_SIM_PARAMS,
  deriveJumpKinematics,
  type SimParams,
} from './params.js';
export {
  createFixedClock,
  resetClockBaseline,
  stepFixedClock,
  type FixedClock,
} from './clock.js';
export { buildDefaultCorridorObstacles } from './corridor.js';
export {
  computePistolTrajectory,
  getObstacleMaterial,
  isReflectiveMaterial,
  raycastCorridor,
  reflectVector,
  segmentIntersectsAabb,
} from './geometry.js';
export { nextRandom, normalizeSeed } from './rng.js';
export {
  clampCameraX,
  createSimulation,
  getMuzzlePosition,
  replaySimulation,
  resolveSimParams,
  stepSimulation,
  type SimulationOptions,
} from './simulation.js';
export {
  NEUTRAL_INPUT,
  type BulletState,
  type CameraState,
  type CorridorState,
  type Facing,
  type JohnState,
  type Obstacle,
  type ObstacleKind,
  type ObstacleMaterial,
  type PlayerInput,
  type RayHit,
  type SimEvent,
  type SimState,
  type SurfaceMaterial,
  type TrajectoryResult,
  type Vec2,
} from './types.js';
