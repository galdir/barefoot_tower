export type ObstacleKind = 'desk' | 'crate' | 'metal_crate' | 'closed_door' | 'platform';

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
  /** Remaining hit points for destructible wood crates */
  hp?: number;
  /** Maximum hit points for destructible wood crates */
  readonly maxHp?: number;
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

export type Facing = -1 | 1;

export type TerroristAiMode = 'patrol' | 'chase' | 'investigate';

export type TerroristIndicatorKind = 'question' | 'exclamation';

export type NoiseSource =
  | 'pistol'
  | 'machine_gun'
  | 'explosion'
  | 'elevator'
  | 'duct'
  | 'glass_barefoot'
  | 'glass_sneakers'
  | 'jump_landing';

export interface NoiseEvent {
  readonly source: NoiseSource;
  readonly floorIndex: number;
  readonly x: number;
}

export type ShotHeight = 'high' | 'low';

export interface GlassPatch {
  readonly id: string;
  readonly floorIndex: number;
  /** Left edge X in screen-width units */
  readonly x: number;
  /** Width in screen-width units (10%..20% of screenWidth) */
  readonly width: number;
}

export type SpecialWeaponKind = 'machine_gun' | 'grenade';

export type ActiveWeaponKind = 'pistol' | SpecialWeaponKind;

export type GroundItemKind = 'sneakers' | 'vest' | 'card' | SpecialWeaponKind;

export type RoundPhase =
  | 'survival'
  | 'classification'
  | 'race_ready'
  | 'race'
  | 'victory'
  | 'defeat'
  | 'scoreboard'
  | 'eliminated_no_card';

export type RaceOutcome = 'victory' | 'death' | 'timeout' | null;

export type RaceShooterPose = 'crouched' | 'standing_crate' | 'mezzanine';

export type RaceShooterPhase = 'idle' | 'warning' | 'firing' | 'deactivated';

export interface RaceShooterState {
  readonly id: string;
  readonly sectorIndex: 0 | 1 | 2;
  /** Horizontal center X in screen-width units */
  readonly x: number;
  /** Feet world Y in screen-width units */
  readonly y: number;
  /** Direction the shooter fires (normally -1 toward the incoming John) */
  facing: Facing;
  readonly pose: RaceShooterPose;
  /** Horizontal bullet height emitted by this shooter */
  readonly shotHeight: ShotHeight;
  /** Hurtbox height (0.0832 for crouched, johnHeight for standing/mezzanine) */
  readonly height: number;
  hp: number;
  alive: boolean;
  phase: RaceShooterPhase;
  /** True if John has crossed past shooter.x since last activation */
  passed: boolean;
  /** Remaining warning windup before the first shot (s) */
  warningRemaining: number;
  /** Remaining cooldown between shots after warning finishes (s) */
  fireCooldown: number;
  /** Remaining visual hit flash timer (s) */
  hitFlashRemaining: number;
}

export interface RaceSegmentTemplate {
  readonly id: string;
  readonly sectorIndex: 0 | 1 | 2;
  /** Length of the segment in screen widths */
  readonly width: number;
  readonly obstacles: readonly Omit<Obstacle, 'id'>[];
  readonly glassPatches: readonly { readonly offsetX: number; readonly width: number }[];
  readonly shooters: readonly {
    readonly offsetX: number;
    readonly y: number;
    readonly pose: RaceShooterPose;
    readonly shotHeight: ShotHeight;
  }[];
}

export interface RaceState {
  /** Elapsed time inside the race phase (s), starts at 0 on launch */
  elapsed: number;
  /** Hard time limit (50.000 s) */
  readonly timeLimitSec: number;
  /** Total corridor width (15 screen widths) */
  readonly corridorWidth: number;
  /** Sector width (5 screen widths) */
  readonly sectorWidth: number;
  /** X center of the roof ladder goal */
  readonly ladderX: number;
  /** Ladder capture half width */
  readonly ladderHalfWidth: number;
  /** Chosen segment IDs for each sector (for reproducibility / inspection) */
  readonly segmentIds: readonly string[];
  /** Obstacles in the race corridor (floor Y = 0) */
  obstacles: Obstacle[];
  /** Glass patches in the race corridor (6..9 total) */
  glassPatches: GlassPatch[];
  /** Stationary race shooters (1 in S1, 2 in S2, 3 in S3 = 6 total) */
  shooters: RaceShooterState[];
  /** Outcome once race finishes */
  outcome: RaceOutcome;
  /** Max horizontal progress reached by John in [0, 1] */
  maxProgress: number;
  /** Remaining time on the victory (10 s) or defeat (5 s) banner */
  resultRemaining: number;
  /** Remaining time on the individual scoreboard (5 s) */
  scoreboardRemaining: number;
}

export interface RoundStats {
  terroristsEliminated: number;
  raceShootersEliminated: number;
  deaths: number;
  maxTimeAliveSec: number;
  currentAliveSec: number;
  cardsCollected: number;
  raceProgress: number;
  sessionWins: number;
}

export type ClassificationReason = 'time_limit' | 'early_extraction' | null;

export interface FinalistLaunchState {
  readonly hp: number;
  readonly maxHp: number;
  readonly specialWeapon: SpecialWeaponKind | null;
  readonly specialAmmo: number;
  readonly sneakers: number;
  readonly vest: number;
}

export interface GroundItem {
  readonly id: number;
  readonly kind: GroundItemKind;
  readonly floorIndex: number;
  /** Horizontal center X in screen-width units */
  readonly x: number;
  /** Feet/ground world Y in screen-width units */
  readonly y: number;
  durability: number;
  readonly maxDurability: number;
  lifetimeRemaining: number;
}

export interface BloodFootprint {
  readonly floorIndex: number;
  readonly x: number;
  readonly y: number;
  readonly facing: Facing;
  readonly expiresAt: number;
}

export interface TerroristState {
  readonly id: string;
  /** Horizontal center X in screen-width units */
  x: number;
  /** Feet world height in screen-width units (stays on origin floor) */
  y: number;
  /** Horizontal velocity (screen widths / s) */
  vx: number;
  facing: Facing;
  /** Whether the terrorist is currently crouched to fire low shots */
  crouching: boolean;
  /** Whether the terrorist has fired its opening standing shot in this visual encounter */
  openingShotFired: boolean;
  /** Remaining readiness window after losing visual contact leaving chase (s) */
  alertRemaining: number;
  /** Fixed 0-based origin floor index (0..4) */
  readonly floorIndex: number;
  /** Continuous walkable patrol interval [minX, maxX] on origin floor */
  patrolMinX: number;
  patrolMaxX: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Remaining respawn countdown after death (s) */
  respawnRemaining: number;
  mode: TerroristAiMode;
  /** Remaining idle pause during patrol (s) */
  pauseRemaining: number;
  /** Last known reachable X position on origin floor while investigating */
  lastKnownX: number | null;
  /** Remaining wait time at last known position (s) */
  investigateRemaining: number;
  /** Remaining reaction/aim preparation before first shot (s) */
  windupRemaining: number;
  /** Whether the terrorist is currently winding up its first shot on target */
  windingUp: boolean;
  /** Remaining cooldown between pistol shots (s) */
  fireCooldown: number;
  /** Remaining visual hit flash timer (s) */
  hitFlashRemaining: number;
  /** Remaining stagger timer after John lands on the terrorist from a jump (s) */
  staggerRemaining: number;
  /** Remaining tactile flinch timer after taking direct HP damage (s) */
  flinchRemaining: number;
  /** Active visual indicator above terrorist head (? on noise, ! on chase/windup) */
  indicator: TerroristIndicatorKind | null;
  /** Remaining duration for the active visual indicator (s) */
  indicatorRemaining: number;
  /** Remaining telegraph windup before starting an in-place jump-shot (s) */
  jumpShotTelegraphRemaining: number;
  /** Elapsed time in the current vertical jump-shot hop (s) */
  jumpShotElapsed: number;
  /** True while the terrorist is airborne executing an in-place jump-shot */
  jumpShotActive: boolean;
  /** True once the apex horizontal shot has fired during the current jump-shot */
  jumpShotFired: boolean;
  /** Remaining cooldown before the terrorist can start another jump-shot (s) */
  jumpShotCooldown: number;
  /** Current vest durability (0..3); absorbs ballistic/explosive damage */
  vest: number;
  /** Whether this terrorist carries one of the three access cards */
  hasCard: boolean;
  /** Equipped special weapon, or null when only carrying the permanent pistol */
  specialWeapon: SpecialWeaponKind | null;
  /** Remaining ammo for special weapon (machine_gun: 1..30, grenade: 1, null: 0) */
  specialAmmo: number;
  /** Remaining rounds to fire in the current machine gun burst */
  burstRemaining: number;
  /** Time until the next round inside the current machine gun burst (s) */
  burstShotTimer: number;
  /** Last death position for FX */
  deathX: number;
  deathY: number;
}

export interface BulletState {
  readonly id: number;
  readonly ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  remainingRange: number;
  /** High (chest height) or low (leg height) horizontal shot */
  shotHeight: ShotHeight;
}

export interface GrenadeState {
  readonly id: number;
  readonly ownerId: string;
  floorIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Remaining fuse timer before detonation (s) */
  fuseRemaining: number;
}

export type ContextualAction = 'weapon' | 'elevator' | 'duct' | 'stair' | null;

export type ElevatorTripPhase = 'selecting' | 'closing' | 'traveling' | 'arriving';

export interface ElevatorTripState {
  phase: ElevatorTripPhase;
  fromFloor: number;
  targetFloor: number;
  x: number;
  /** Remaining duration of current phase (s); 0 while 'selecting' */
  phaseRemaining: number;
  /** Total duration of current phase (s) */
  phaseDuration: number;
}

export interface ElevatorDoorVisual {
  readonly floorIndex: number;
  /** 0 = completely closed, 1 = completely open */
  openProgress: number;
  /** Remaining visual arrival beacon highlight duration (s) */
  arrivalSignalRemaining: number;
}

export interface DuctTripState {
  fromFloor: number;
  targetFloor: number;
  exitX: number;
  remaining: number;
  duration: number;
  /** True during the final 0.5 s when the destination grate shakes and emits dust */
  warningActive: boolean;
}

export type SimEvent =
  | {
      type: 'shot';
      ownerId: string;
      x: number;
      y: number;
      angle: number;
      shotHeight: ShotHeight;
      weapon?: ActiveWeaponKind;
    }
  | { type: 'absorb'; x: number; y: number; material: SurfaceMaterial }
  | {
      type: 'crate_hit';
      obstacleId: string;
      x: number;
      y: number;
      remainingHp: number;
      maxHp: number;
    }
  | {
      type: 'crate_break';
      obstacleId: string;
      floorIndex: number;
      x: number;
      y: number;
      width: number;
      height: number;
    }
  | { type: 'stagger'; targetId: string; x: number; y: number; duration: number }
  | {
      type: 'hit';
      targetId: string;
      ownerId: string;
      x: number;
      y: number;
      damage: number;
      blockedByProtection: boolean;
    }
  | {
      type: 'vest_absorb';
      targetId: string;
      x: number;
      y: number;
      absorbed: number;
      remainingVest: number;
      hpDamage: number;
    }
  | {
      type: 'glass_step';
      targetId: 'john';
      glassId: string;
      x: number;
      y: number;
      protectedBySneakers: boolean;
      damaged: boolean;
    }
  | { type: 'sneakers_broken'; targetId: 'john'; x: number; y: number }
  | {
      type: 'item_drop';
      itemId: number;
      kind: GroundItemKind;
      x: number;
      y: number;
      durability: number;
    }
  | {
      type: 'item_pickup';
      targetId: 'john';
      itemId: number;
      kind: GroundItemKind;
      durability: number;
    }
  | { type: 'stealth_takedown'; targetId: string; x: number; y: number }
  | { type: 'cushioned_landing'; x: number; y: number }
  | { type: 'death'; targetId: string; x: number; y: number }
  | { type: 'respawn'; targetId: string; x: number; y: number }
  | { type: 'noise'; source: NoiseSource; floorIndex: number; x: number }
  | {
      type: 'grenade_throw';
      ownerId: string;
      grenadeId: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
    }
  | {
      type: 'grenade_bounce';
      grenadeId: number;
      x: number;
      y: number;
    }
  | {
      type: 'explosion';
      ownerId: string;
      floorIndex: number;
      x: number;
      y: number;
      radius: number;
    }
  | {
      type: 'weapon_respawn';
      targetId: string;
      weapon: SpecialWeaponKind;
      ammo: number;
    }
  | { type: 'elevator_arrived'; floorIndex: number; x: number }
  | { type: 'elevator_opened'; floorIndex: number; x: number }
  | { type: 'duct_enter'; fromFloor: number; targetFloor: number; x: number }
  | { type: 'duct_warning'; floorIndex: number; x: number }
  | { type: 'duct_exit'; floorIndex: number; x: number }
  | { type: 'card_pickup'; targetId: 'john'; itemId: number; x: number; y: number }
  | {
      type: 'classification_started';
      reason: 'time_limit' | 'early_extraction';
      time: number;
      finalist: FinalistLaunchState;
    }
  | { type: 'eliminated_no_card'; time: number; cause: 'no_card' | 'dead' }
  | { type: 'race_ready'; finalist: FinalistLaunchState }
  | { type: 'race_started'; finalist: FinalistLaunchState; segmentIds: readonly string[] }
  | { type: 'race_shooter_warning'; shooterId: string; x: number; y: number; shotHeight: ShotHeight }
  | { type: 'race_victory'; time: number; progress: number }
  | { type: 'race_defeat'; time: number; cause: 'death' | 'timeout'; progress: number }
  | { type: 'scoreboard_started'; outcome: RaceOutcome };

export interface StairFlight {
  readonly fromFloor: number;
  readonly toFloor: number;
  /** X coordinate where the flight meets fromFloor (lower floor) */
  readonly startX: number;
  /** X coordinate where the flight meets toFloor (upper floor) */
  readonly endX: number;
  /** Lower floor slab world Y */
  readonly startY: number;
  /** Upper floor slab world Y */
  readonly endY: number;
}

export interface StairShaft {
  readonly id: string;
  /** Center X coordinate in screen-width units */
  readonly x: number;
  /** Left edge of the stairwell horizontal projection */
  readonly minX: number;
  /** Right edge of the stairwell horizontal projection */
  readonly maxX: number;
  readonly bottomFloor: number;
  readonly topFloor: number;
  /** Inclined zigzag flights connecting consecutive floors */
  readonly flights: readonly StairFlight[];
}

export interface ElevatorAccess {
  readonly id: string;
  readonly floorIndex: number;
  /** Center X coordinate in screen-width units */
  readonly x: number;
  readonly width: number;
}

export interface DuctAccess {
  readonly id: string;
  readonly floorIndex: number;
  /** 0-based destination floor (spec: 1->3, 2->5, 3->1, 4->2, 5->4) */
  readonly targetFloorIndex: number;
  /** Center X coordinate of the entrance in screen-width units */
  readonly x: number;
  /** Center X coordinate of the ceiling exit on the opposite side of targetFloorIndex */
  readonly exitX: number;
  readonly width: number;
}

export interface FloorState {
  readonly index: number;
  readonly width: number;
  readonly baseY: number;
  readonly height: number;
  obstacles: Obstacle[];
  readonly elevator: ElevatorAccess;
  readonly duct: DuctAccess;
  readonly spawnPoints: readonly number[];
  glassPatches: GlassPatch[];
}

export interface BuildingState {
  readonly floorCount: number;
  readonly floorWidth: number;
  readonly floorHeight: number;
  readonly floors: readonly FloorState[];
  readonly stairs: readonly StairShaft[];
}

export interface JohnState {
  /** Horizontal center X in screen-width units */
  x: number;
  /** Feet world height in screen-width units (0 = floor 1 slab, floorHeight = floor 2 slab, ...) */
  y: number;
  /** Horizontal velocity (screen widths / s) */
  vx: number;
  /** Vertical velocity (screen widths / s, positive = upward) */
  vy: number;
  facing: Facing;
  /** Current 0-based floor index (0..4 => Andar 1..5) */
  floorIndex: number;
  /** Active stair shaft ID when attached to a stair, otherwise null */
  onStairId: string | null;
  /** Accumulated idle time while stopped mid-stair outside a landing (s) */
  stairIdleTimer: number;
  /** Whether John is currently crouched (slow walk, low profile, fires low shots) */
  crouching: boolean;
  grounded: boolean;
  /** Which surface John is standing on, if any */
  standingOnId: string | 'floor' | null;
  /** Seconds elapsed in current jump (0 when grounded) */
  jumpElapsed: number;
  /** Whether jump input was held on previous step (prevents repeat/double jump) */
  jumpWasHeld: boolean;
  /** Remaining jump buffer window (s) when pressed just before landing */
  jumpBufferRemaining: number;
  /** Remaining coyote time window (s) after walking off a ledge */
  coyoteTimeRemaining: number;
  /** Current health points (hearts) */
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Remaining respawn timer in seconds (0 while alive) */
  respawnRemaining: number;
  /** Remaining spawn/respawn protection timer in seconds */
  spawnProtectionRemaining: number;
  /** Remaining cooldown after exiting elevator or duct before either transport can be used again (s) */
  transportCooldownRemaining: number;
  /** Active elevator interaction/trip state, or null */
  elevatorTrip: ElevatorTripState | null;
  /** Active duct travel state, or null */
  ductTrip: DuctTripState | null;
  /** Contextual action that upward input would currently trigger */
  contextualAction: ContextualAction;
  /** Minimum interval cooldown before next pistol shot (s) */
  pistolCooldown: number;
  /** Remaining pistol shot buffer window (s) when pressed just before cooldown ends */
  pistolBufferRemaining: number;
  /** Remaining visual hit flash timer (s) */
  hitFlashRemaining: number;
  /** Equipped special weapon, or null when only carrying the permanent pistol */
  specialWeapon: SpecialWeaponKind | null;
  /** Remaining ammo for special weapon (machine_gun: 1..30, grenade: 1, null: 0) */
  specialAmmo: number;
  /** Remaining rounds to fire in the current machine gun burst */
  burstRemaining: number;
  /** Time until the next round inside the current machine gun burst (s) */
  burstShotTimer: number;
  /** Remaining lock after picking up/swapping a special weapon (s) */
  weaponPickupCooldownRemaining: number;
  /** True when a swap left a weapon at this spot so the next upward press prioritizes transport */
  preferTransportAfterSwap: boolean;
  /** True while holding fire to charge a grenade throw */
  grenadeCharging: boolean;
  /** Elapsed hold duration for the current grenade charge (s) */
  grenadeChargeElapsed: number;
  /** Normalized charge power [0, 1] for the current grenade charge */
  grenadeChargePower: number;
  /** Whether fire was held on the previous simulation step */
  fireWasHeld: boolean;
  /** Equipped sneaker durability (0..3 glass crossings) */
  sneakers: number;
  /** Equipped vest durability (0..3 ballistic/explosive damage points) */
  vest: number;
  /** Whether John is currently carrying an access card (max 1) */
  hasCard: boolean;
  /** Glass patch ID John is currently in continuous contact with, or null */
  activeGlassId: string | null;
  /** Whether the current continuous glass crossing is protected by sneakers */
  activeGlassProtected: boolean;
  /** True when the last sneaker point was consumed entering the current glass patch (breaks on exit) */
  activeGlassPendingBreak: boolean;
  /** Remaining duration to leave blood footprints after barefoot glass injury (s) */
  bloodTrailRemaining: number;
  /** Cooldown before spawning the next blood footprint (s) */
  bloodFootprintCooldown: number;
  /** ID of an unaware terrorist currently eligible for a silent back takedown, or null */
  stealthTargetId: string | null;
  /** Last death position for local respawn countdown display */
  deathX: number;
  deathY: number;
}

export interface CameraState {
  /** Horizontal center of the viewport in world units */
  x: number;
  /** Vertical center of the viewport in world units */
  y: number;
  /** Current smoothed lookahead offset */
  lookAhead: number;
}

export interface PlayerInput {
  /** Analog horizontal movement in [-1, 1] */
  moveX: number;
  /** Analog vertical movement in [-1, 1] (+1 = up, -1 = down) for stairs / crouch / interact */
  moveY?: number;
  /** Jump action (button / Space) */
  jump: boolean;
  /** True on tick when firing horizontally */
  fire?: boolean;
  /** True while the fire button/key is held down (used to charge grenade throws) */
  fireHeld?: boolean;
  /** True when cancelling a charged grenade without spending it (right-click or drag-out) */
  cancelGrenade?: boolean;
  /** 0-based destination floor selected from the elevator UI */
  selectElevatorFloor?: number | null;
  /** True when explicitly choosing the TELHADO early-extraction option (SP only, requires card) */
  selectRoofExtraction?: boolean;
  /** True when explicitly closing/cancelling the elevator selector */
  cancelTransport?: boolean;
}

export interface CorridorState {
  readonly width: number;
  readonly floorHeight: number;
  /** World Y of this corridor's floor slab (default 0) */
  readonly baseY?: number;
  readonly obstacles: readonly Obstacle[];
}

export interface SimState {
  readonly seed: number;
  rngState: number;
  tick: number;
  time: number;
  nextBulletId: number;
  nextItemId: number;
  nextGrenadeId: number;
  /** Remaining delay before an exhausted machine gun respawns on an eligible terrorist (0 when active/on ground) */
  machineGunRespawnRemaining: number;
  /** Current round phase */
  phase: RoundPhase;
  /** Remaining countdown during the 10 s classification transition (s) */
  classificationRemaining: number;
  /** Why survival ended (time limit or early extraction) */
  survivalEndReason: ClassificationReason;
  /** Prepared launch state exposed to ticket 10 (race) once John qualifies */
  finalistLaunch: FinalistLaunchState | null;
  /** Number of times John collected a card in the current round */
  cardsCollected: number;
  /** Active final-race state once the race starts (null during survival) */
  race: RaceState | null;
  /** Round statistics for the individual scoreboard */
  stats: RoundStats;
  john: JohnState;
  terrorists: TerroristState[];
  camera: CameraState;
  building: BuildingState;
  elevatorDoors: ElevatorDoorVisual[];
  corridor: CorridorState;
  bullets: BulletState[];
  grenades: GrenadeState[];
  groundItems: GroundItem[];
  footprints: BloodFootprint[];
  pendingNoises: NoiseEvent[];
  events: SimEvent[];
}

export const NEUTRAL_INPUT: Readonly<PlayerInput> = Object.freeze({
  moveX: 0,
  moveY: 0,
  jump: false,
  fire: false,
});
