export type ObstacleKind = 'desk' | 'crate';

export interface Obstacle {
  readonly id: string;
  readonly kind: ObstacleKind;
  /** Left edge X in screen-width units */
  readonly x: number;
  /** Bottom edge Y above floor (0 = resting on floor) */
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Facing = -1 | 1;

export interface JohnState {
  /** Horizontal center X in screen-width units */
  x: number;
  /** Feet height above the floor (0 = floor level, positive = upward) */
  y: number;
  /** Horizontal velocity (screen widths / s) */
  vx: number;
  /** Vertical velocity (screen widths / s, positive = upward) */
  vy: number;
  facing: Facing;
  grounded: boolean;
  /** Which surface John is standing on, if any */
  standingOnId: string | 'floor' | null;
  /** Seconds elapsed in current jump (0 when grounded) */
  jumpElapsed: number;
  /** Whether jump input was held on previous step (prevents repeat/double jump) */
  jumpWasHeld: boolean;
}

export interface CameraState {
  /** Horizontal center of the viewport in world units */
  x: number;
  /** Current smoothed lookahead offset */
  lookAhead: number;
}

export interface PlayerInput {
  /** Analog horizontal movement in [-1, 1] */
  moveX: number;
  /** Jump action (button / Space) */
  jump: boolean;
}

export interface CorridorState {
  readonly width: number;
  readonly floorHeight: number;
  readonly obstacles: readonly Obstacle[];
}

export interface SimState {
  readonly seed: number;
  rngState: number;
  tick: number;
  time: number;
  john: JohnState;
  camera: CameraState;
  corridor: CorridorState;
}

export const NEUTRAL_INPUT: Readonly<PlayerInput> = Object.freeze({
  moveX: 0,
  jump: false,
});
