export type ObstacleKind = 'desk' | 'crate' | 'metal_crate' | 'closed_door';

export type ObstacleMaterial = 'wood' | 'metal' | 'closed_door';

export type SurfaceMaterial = 'floor' | 'ceiling' | 'wall' | 'metal' | 'closed_door' | 'wood';

export interface Obstacle {
  readonly id: string;
  readonly kind: ObstacleKind;
  /** Surface material for projectile reflection/absorption */
  readonly material?: ObstacleMaterial;
  /** Left edge X in screen-width units */
  readonly x: number;
  /** Bottom edge Y above floor (0 = resting on floor) */
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface RayHit {
  x: number;
  y: number;
  nx: number;
  ny: number;
  distance: number;
  material: SurfaceMaterial;
  surfaceId: string;
}

export interface TrajectoryResult {
  points: Vec2[];
  reflection: RayHit | null;
  endReason: 'range' | 'absorbed' | 'reflected_end';
}

export type Facing = -1 | 1;

export interface BulletState {
  readonly id: number;
  readonly ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  remainingRange: number;
  bouncesRemaining: number;
  hasReflected: boolean;
}

export type SimEvent =
  | { type: 'shot'; ownerId: string; x: number; y: number; angle: number }
  | { type: 'ricochet'; x: number; y: number; material: SurfaceMaterial }
  | { type: 'absorb'; x: number; y: number; material: SurfaceMaterial }
  | {
      type: 'hit';
      targetId: string;
      ownerId: string;
      x: number;
      y: number;
      damage: number;
      blockedByProtection: boolean;
    }
  | { type: 'death'; targetId: string; x: number; y: number }
  | { type: 'respawn'; targetId: string; x: number; y: number };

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
  /** Current health points (hearts) */
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Remaining respawn timer in seconds (0 while alive) */
  respawnRemaining: number;
  /** Remaining spawn/respawn protection timer in seconds */
  spawnProtectionRemaining: number;
  /** Minimum interval cooldown before next pistol shot (s) */
  pistolCooldown: number;
  /** Active manual aim flag */
  aiming: boolean;
  /** Current aim angle in radians (0 = right, +PI/2 = up) */
  aimAngle: number;
  /** Remaining visual hit flash timer (s) */
  hitFlashRemaining: number;
  /** Last death position for local respawn countdown display */
  deathX: number;
  deathY: number;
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
  /** Whether manual aim is currently held (right joystick drag or LMB hold) */
  aimActive?: boolean;
  /** Manual aim direction in radians (0 = right, +PI/2 = up) */
  aimAngle?: number;
  /** True when aim is cancelled this step (stick center, RMB, focus loss) */
  aimCancel?: boolean;
  /** True on release tick when attempting to fire */
  fire?: boolean;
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
  nextBulletId: number;
  john: JohnState;
  camera: CameraState;
  corridor: CorridorState;
  bullets: BulletState[];
  events: SimEvent[];
}

export const NEUTRAL_INPUT: Readonly<PlayerInput> = Object.freeze({
  moveX: 0,
  jump: false,
  aimActive: false,
  aimAngle: 0,
  aimCancel: false,
  fire: false,
});
