export const DEFAULT_SIM_PARAMS = {
  /** Fixed simulation frequency (Hz) */
  fixedHz: 60,
  /** Fixed step duration (s) */
  fixedDt: 1 / 60,
  /** Clamp normal frame delta to prevent spiral of death (s) */
  maxFrameDt: 0.1,
  /** Delta above this threshold is treated as suspension/resume and resets clock (s) */
  suspensionThresholdSec: 0.25,

  /** Canonical horizontal visible extent (1 "Largura de tela") */
  screenWidth: 1,
  /** Corridor length in screen widths (same scale as a standard building floor) */
  corridorWidth: 4,
  /** Number of standard floors in the building */
  floorCount: 5,
  /** Vertical extent of one floor in screen-width units (3 floors visible vertically) */
  floorHeight: 0.42,
  /** Number of visible floors in the vertical framing */
  visibleFloors: 3,

  /** Building access X coordinates (clearly separated across 4 screen widths) */
  stairLeftX: 0.28,
  stairRightX: 3.72,
  stairHalfWidth: 0.16,
  stairCaptureHalfWidth: 0.08,
  stairClimbDurationSec: 1.5,
  elevatorX: 2.0,
  elevatorWidth: 0.22,
  ductLeftX: 1.05,
  ductRightX: 2.95,
  ductWidth: 0.16,
  minAccessSeparation: 0.45,

  /** John collider dimensions in screen-width units */
  johnWidth: 0.065,
  johnHeight: 0.16,
  /** Crouched height fraction of johnHeight (0.16 * 0.52 = 0.0832 < deskHeight 0.095) */
  crouchHeightFraction: 0.52,

  /** Walk speed: crosses 1 screen width in 2.0 s => 0.5 screen widths / s */
  walkCrossTimeSec: 2,
  maxWalkSpeed: 0.5,

  /** Jump parameters: 0.6 s total duration, feet apex at 1.2 * johnHeight */
  jumpDurationSec: 0.6,
  jumpHeightInJohnHeights: 1.2,
  /** Jump ergonomics: input buffer before landing & coyote time after walking off a ledge */
  jumpBufferSec: 0.1,
  coyoteTimeSec: 0.08,
  /** Stair attachment requires |moveY| >= |moveX| * stairAttachVerticalRatio */
  stairAttachVerticalRatio: 1.25,

  /** Camera lookahead smoothing */
  cameraLookAheadDistance: 0.16,
  cameraSmoothRateX: 6,
  cameraSmoothRateY: 6,
  cameraLookAheadSmoothRate: 4.5,

  /** Spawn X position in screen-width units */
  spawnX: 0.48,

  /** Obstacle sizes (both comfortably jumpable with a single jump) */
  deskWidth: 0.22,
  deskHeight: 0.095,
  crateWidth: 0.11,
  /** Calibrated so ground high shots (0.1088) stay blocked while crouched shots from atop (0.155) hit standing targets (0.16) */
  crateHeight: 0.115,
  /** Destructible wood crate hit points (metal crates remain indestructible) */
  crateMaxHp: 3,

  /** Pistol & survival combat parameters */
  johnMaxHp: 3,
  pistolCooldownSec: 0.3,
  /** Slower pistol cooldown while crouched to prevent zero-risk crouch-spam in 1v1 duels (s) */
  pistolCrouchedCooldownSec: 0.42,
  /** Input buffer window before pistol cooldown ends so quick taps/clicks are not dropped (s) */
  pistolBufferSec: 0.08,
  /** Bullet crosses 1 screen width in 0.6 s => 1/0.6 screen widths / s */
  bulletCrossTimeSec: 0.6,
  bulletSpeed: 1 / 0.6,
  /** Total bullet range including any post-ricochet segment */
  bulletMaxRange: 1.5,
  /** Respawn countdown after death during survival (s) */
  respawnDelaySec: 3,
  /** Spawn/respawn invulnerability period (s) */
  spawnProtectionSec: 2,
  /** Relative height of standing chest muzzle from feet (0.16 * 0.68 = 0.1088 > deskHeight 0.095, < crateHeight 0.115) */
  muzzleHeightFraction: 0.68,
  /** Relative height of crouched leg-level muzzle from feet (0.16 * 0.25 = 0.04 < deskHeight 0.095) */
  crouchedMuzzleHeightFraction: 0.25,
  /** Duration of visual hit flash (s) */
  hitFlashSec: 0.25,

  /** Terrorist AI & population parameters (M1 section 5) */
  terroristCount: 19,
  terroristMaxHp: 3,
  /** Patrol speed as fraction of maxWalkSpeed (60%) */
  terroristPatrolSpeedFactor: 0.6,
  /** Chase speed as fraction of maxWalkSpeed (100%) */
  terroristChaseSpeedFactor: 1.0,
  /** Random patrol pause duration bounds (s) */
  terroristPauseMinSec: 0.5,
  terroristPauseMaxSec: 2.0,
  /** Wait at last known reachable position after losing sight (s) */
  terroristInvestigateWaitSec: 2.0,
  /** Vision cone total angle (degrees) and range (screen widths) */
  terroristVisionConeDeg: 90,
  terroristVisionRange: 0.75,
  /** Initial reaction / aim windup before first shot (s) */
  terroristReactionMinSec: 0.4,
  terroristReactionMaxSec: 0.7,
  /** Interval between pistol shots after initial reaction (s) */
  terroristPistolCooldownSec: 0.8,
  /** Reduced interval between the 1st high shot and 1st crouched counter-attack when John is crouched on the ground (s) */
  terroristCrouchAdaptCooldownSec: 0.5,
  /** Readiness window after losing visual contact when leaving chase (s) */
  terroristAlertDurationSec: 2.5,
  /** Short aim windup when re-acquiring John while still inside the alert window (s) */
  terroristAlertWindupSec: 0.18,
  /** Max horizontal distance (screen widths) where a terrorist plants feet to shoot with a clear line of fire */
  terroristEngageDistance: 0.35,
  /** Terrorist respawn delay after death (s) */
  terroristRespawnDelaySec: 5.0,
  /** Stagger duration when John lands on a living terrorist from a jump (s) */
  terroristStaggerDurationSec: 0.7,
  /** Brief tactile recoil/pause when a shot deals direct HP damage to a terrorist (s) */
  terroristFlinchDurationSec: 0.08,
  /** Visual duration of AI state indicators (? on noise, ! on chase/windup) (s) */
  terroristIndicatorDurationSec: 0.65,
  /** Fraction of normal jump initial velocity applied to John on a stomp bounce */
  stompBounceVelocityFraction: 0.48,
  /** Max seconds John may stay idle mid-stair outside a landing before auto-sliding down */
  stairMaxMidStopSec: 2.0,
  /** Relative speed of automatic stair slide down to the lower landing */
  stairAutoSlideSpeedFactor: 0.65,
  /** Telegraph windup before a terrorist executes an in-place jump-shot against an elevated John (s) */
  terroristJumpShotTelegraphSec: 0.35,
  /** Total duration of the in-place vertical jump-shot hop (s) */
  terroristJumpShotDurationSec: 0.36,
  /** Apex height of the jump-shot hop (~35% of johnHeight, raising apex shot to ~0.165) */
  terroristJumpShotApexHeight: 0.056,
  /** Minimum cooldown between consecutive jump-shots (s) */
  terroristJumpShotCooldownSec: 1.2,

  /** Max horizontal center-to-center distance for a silent back takedown (screen widths) */
  stealthTakedownRange: 0.08,
  /** Brief recovery cooldown after a stealth takedown before the next attack (s) */
  stealthTakedownCooldownSec: 0.25,

  /** Hearing ranges on the same floor (in screen widths) */
  hearingRangePistol: 1.0,
  hearingRangeMachineGun: 1.5,
  hearingRangeExplosion: 2.0,
  hearingRangeElevator: 1.0,
  hearingRangeDuct: 0.5,
  hearingRangeGlassBarefoot: 0.6,
  hearingRangeGlassSneakers: 0.35,
  hearingRangeJumpLanding: 0.35,

  /** Speed multiplier when walking while crouched (40% of maxWalkSpeed = 0.20 screen widths / s) */
  crouchWalkSpeedFactor: 0.4,
  /** Deliberate downward threshold on stick/input to activate crouching / crouch-walking */
  crouchJoystickMinDownY: 0.55,

  /** Elevator & duct transport parameters (M1 section 6) */
  elevatorCloseDurationSec: 0.5,
  elevatorTravelPerFloorSec: 0.5,
  elevatorArrivalWaitSec: 1.0,
  elevatorOpenDurationSec: 0.5,
  elevatorArrivalSignalSec: 1.5,
  ductTravelDurationSec: 1.5,
  ductWarningWindowSec: 0.5,
  transportCooldownSec: 2.0,
  /** Strict upward input thresholds to separate vertical interaction from diagonal walking */
  strictUpMinY: 0.5,
  strictUpMaxAbsX: 0.35,

  /** Glass, sneakers, and vest parameters (M1 section 7) */
  glassMinPerFloor: 2,
  glassMaxPerFloor: 4,
  glassMinWidth: 0.1,
  glassMaxWidth: 0.2,
  /** Speed multiplier when barefoot on glass (loses 30% speed) */
  glassBarefootSpeedFactor: 0.7,
  /** Damage dealt on first contact with a glass patch while barefoot */
  glassDamage: 1,
  /** Duration John leaves blood footprints after being injured by glass (s) */
  glassBloodTrailDurationSec: 5.0,
  /** Individual footprint visibility duration (s) */
  glassFootprintLifetimeSec: 3.0,
  /** Interval between spawned blood footprints while moving (s) */
  glassFootprintIntervalSec: 0.22,
  /** Minimum clearance from accesses/spawns/obstacles for glass patches (screen widths) */
  glassExclusionMargin: 0.02,
  /** Max random placement attempts per floor before using fallback layout */
  glassMaxPlacementAttempts: 80,

  /** Compatible sneakers drop chance on terrorist death (20%) */
  sneakerDropChance: 0.2,
  /** New sneakers protect this many glass crossings */
  sneakerMaxDurability: 3,

  /** Vest spawn chance on terrorist creation/respawn (25%) */
  vestSpawnChance: 0.25,
  /** New vest absorbs this many ballistic/explosive damage points */
  vestMaxDurability: 3,
  /** Upper boundary of terrorist torso covered by vest as fraction of current height (shots above bypass vest as headshots) */
  vestTopFraction: 0.78,

  /** Duration dropped sneakers, vests, and grenades remain on the ground (s) */
  equipmentLifetimeSec: 30.0,

  /** Special weapons parameters (M1 sections 3, 4, 5, 7) */
  /** Initial terrorist grenade chance for the 18 non-MG terrorists (20%) */
  terroristGrenadeChance: 0.2,
  /** Unique machine gun magazine capacity (30 rounds = 10 bursts of 3) */
  machineGunMaxAmmo: 30,
  /** Rounds per machine gun burst */
  machineGunBurstSize: 3,
  /** Internal interval between shots inside a burst (s) */
  machineGunBurstShotIntervalSec: 0.1,
  /** Minimum interval between burst starts for John (s) */
  machineGunJohnBurstCooldownSec: 0.6,
  /** Minimum interval between burst starts for terrorists (s) */
  machineGunTerroristBurstCooldownSec: 1.5,
  /** Delay before an exhausted machine gun respawns on another eligible terrorist (s) */
  machineGunRespawnDelaySec: 15.0,
  /** Lock duration after picking up/swapping a special weapon (s) */
  weaponPickupLockSec: 0.5,

  /** Combat grenade physics & blast parameters (M1 section 4, ADR 0003) */
  /** Fuse duration from throw to explosion (s) */
  grenadeFuseSec: 1.5,
  /** Quick tap threshold for medium-range throw (s) */
  grenadeTapThresholdSec: 0.15,
  /** Time holding fire to reach maximum throw distance (s) */
  grenadeChargeFullSec: 1.0,
  /** Default power for a quick tap throw (0..1) */
  grenadeTapPower: 0.5,
  /** Minimum and maximum horizontal throw speed (screen widths / s) */
  grenadeMinThrowSpeedX: 0.2,
  grenadeMaxThrowSpeedX: 0.85,
  /** Minimum and maximum upward throw speed (screen widths / s) */
  grenadeMinThrowSpeedY: 0.38,
  grenadeMaxThrowSpeedY: 0.72,
  /** Gravity applied to thrown grenades (screen widths / s^2) */
  grenadeGravity: 2.2,
  /** Restitution factor when bouncing off floors/ceilings */
  grenadeBounceRestitutionY: 0.35,
  /** Horizontal damping factor when bouncing off floors */
  grenadeBounceFrictionX: 0.55,
  /** Horizontal restitution when bouncing off walls/obstacles */
  grenadeBounceRestitutionX: 0.55,
  /** Explosion radius (24% of screen width) */
  explosionRadius: 0.24,
  /** Maximum explosion knockback impulse (15% of screen width; halved with vest) */
  explosionMaxImpulse: 0.15,
  /** Collision radius for bullets intercepting live grenades (screen widths) */
  grenadeHitRadius: 0.024,
  /** Maximum same-floor horizontal distance where terrorists react and flee a live grenade (screen widths) */
  terroristGrenadeFleeRange: 0.3,
  /** Minimum distance for a terrorist to consider throwing a grenade in open combat */
  terroristGrenadeMinRange: 0.16,
  /** Maximum distance for a terrorist to throw a grenade */
  terroristGrenadeMaxRange: 0.75,

  /** Cards & classification parameters (M1 sections 1, 7 & HUD) */
  /** Total access cards circulating in survival */
  cardCount: 3,
  /** Maximum duration of the survival phase (4:00 = 240 s) */
  survivalDurationSec: 240,
  /** Time elapsed when the 1-minute warning appears (3:00 = 180 s) */
  survivalWarn60Sec: 180,
  /** Time elapsed when the 30-second warning appears (3:30 = 210 s) */
  survivalWarn30Sec: 210,
  /** Time elapsed when the prominent countdown starts (3:50 = 230 s) */
  survivalCountdownStartSec: 230,
  /** Automatic transition duration for qualified John before race start (s) */
  classificationTransitionSec: 10,

  /** Final race parameters (M1 section 8) */
  raceCorridorWidth: 15,
  raceSectorWidth: 5,
  raceTimeLimitSec: 50,
  raceStartX: 0.25,
  raceLadderX: 14.72,
  raceLadderHalfWidth: 0.09,
  raceShooterHp: 1,
  raceShooterActivationRange: 0.7,
  raceShooterWarningSec: 0.7,
  raceShooterFireIntervalSec: 1.5,
  raceGlassMin: 6,
  raceGlassMax: 9,
  raceVictoryBannerSec: 10,
  raceDefeatBannerSec: 5,
  raceScoreboardSec: 5,
} as const;

export type SimParams = {
  readonly [K in keyof typeof DEFAULT_SIM_PARAMS]: number;
};

/** Derived jump kinematics for a symmetric parabolic arc. */
export function deriveJumpKinematics(params: SimParams) {
  const apexHeight = params.jumpHeightInJohnHeights * params.johnHeight;
  const halfDuration = params.jumpDurationSec / 2;
  const gravity = (2 * apexHeight) / (halfDuration * halfDuration);
  const initialVelocity = gravity * halfDuration;
  return { apexHeight, halfDuration, gravity, initialVelocity };
}
