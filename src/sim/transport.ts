import { getStairAccessXAtFloor } from './building.js';
import { classifyRound } from './classification.js';
import { dropEquipmentItem } from './equipment.js';
import { DEFAULT_SIM_PARAMS, type SimParams } from './params.js';
import { TIMER_EPS, corridorForFloor, decrementTimer, emitNoise } from './terrorists.js';
import type {
  ContextualAction,
  ElevatorDoorVisual,
  GroundItem,
  JohnState,
  PlayerInput,
  SimState,
  SpecialWeaponKind,
} from './types.js';

export const STAIR_FLOOR_DETACH_TOL = 0.05;

/**
 * Returns true while John is inside a closed elevator ('traveling' or 'arriving')
 * or traveling inside a duct.
 */
export function isJohnHiddenInTransport(john: JohnState): boolean {
  if (john.ductTrip !== null) return true;
  if (john.elevatorTrip !== null) {
    return john.elevatorTrip.phase === 'traveling' || john.elevatorTrip.phase === 'arriving';
  }
  return false;
}

/**
 * Returns true if John is currently invulnerable:
 * - spawn/respawn protection window
 * - inside an elevator while the doors are completely closed ('traveling' or 'arriving')
 * - traveling inside a duct (before exiting through the destination ceiling)
 */
export function isJohnProtected(john: JohnState): boolean {
  if (john.spawnProtectionRemaining > TIMER_EPS) return true;
  return isJohnHiddenInTransport(john);
}

/**
 * Returns true when John is strictly pushing upward (W/ArrowUp or straight-up stick),
 * rejecting diagonal movement so running past accesses doesn't accidentally trigger them.
 */
export function isStrictUpwardInput(
  input: Pick<PlayerInput, 'moveX' | 'moveY'>,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const moveY = Number.isFinite(input.moveY) ? (input.moveY as number) : 0;
  const moveX = Number.isFinite(input.moveX) ? input.moveX : 0;
  return moveY >= params.strictUpMinY && Math.abs(moveX) <= params.strictUpMaxAbsX;
}

/**
 * Creates the per-floor visual door state array (all doors initially open).
 */
export function createElevatorDoors(floorCount: number): ElevatorDoorVisual[] {
  const doors: ElevatorDoorVisual[] = [];
  for (let i = 0; i < floorCount; i += 1) {
    doors.push({
      floorIndex: i,
      openProgress: 1,
      arrivalSignalRemaining: 0,
    });
  }
  return doors;
}

/**
 * Finds the nearest special weapon (`machine_gun` or `grenade`) on John's floor
 * within manual pickup range.
 */
export function findNearbySpecialWeapon(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): GroundItem | null {
  const { john, groundItems } = state;
  if (!john.alive || john.elevatorTrip || john.ductTrip) return null;
  const pickupHalfW = params.johnWidth * 0.95;
  let best: GroundItem | null = null;
  let bestDist = Infinity;

  for (const item of groundItems) {
    if (item.kind !== 'machine_gun' && item.kind !== 'grenade') continue;
    if (item.durability <= 0) continue;
    if (item.floorIndex !== john.floorIndex) continue;
    const dx = Math.abs(john.x - item.x);
    const dy = Math.abs(john.y - item.y);
    if (dx <= pickupHalfW && dy <= params.johnHeight * 0.95 && dx < bestDist) {
      bestDist = dx;
      best = item;
    }
  }
  return best;
}

/**
 * Computes which contextual action an upward command would execute at John's current position.
 * Priority (spec §7): special weapon pickup (unless locked or after a swap over transport),
 * then elevator/duct (when not on transport cooldown), then stair.
 */
export function getContextualAction(
  state: SimState,
  params: SimParams = DEFAULT_SIM_PARAMS,
): ContextualAction {
  const { john, building } = state;
  if (!john.alive || john.onStairId || john.elevatorTrip || john.ductTrip) {
    return null;
  }

  const floorIdx = john.floorIndex;
  const floor = building.floors[floorIdx];
  if (!floor) return null;

  const alignedWithFloor = Math.abs(john.y - floor.baseY) <= STAIR_FLOOR_DETACH_TOL;
  if (!alignedWithFloor) return null;

  const nearbyWeapon = findNearbySpecialWeapon(state, params);
  const canPickupWeapon =
    nearbyWeapon !== null &&
    john.weaponPickupCooldownRemaining <= TIMER_EPS &&
    !john.preferTransportAfterSwap;
  if (canPickupWeapon) {
    return 'weapon';
  }

  const canUseTransport = john.transportCooldownRemaining <= TIMER_EPS;
  if (canUseTransport) {
    const elevHalf = floor.elevator.width * 0.5;
    if (Math.abs(john.x - floor.elevator.x) <= elevHalf) {
      return 'elevator';
    }
    const ductHalf = floor.duct.width * 0.5;
    if (Math.abs(john.x - floor.duct.x) <= ductHalf) {
      return 'duct';
    }
  }

  for (const stair of building.stairs) {
    const accessX = getStairAccessXAtFloor(stair, floorIdx);
    if (accessX !== null && Math.abs(john.x - accessX) <= params.stairCaptureHalfWidth) {
      const stairMaxY = stair.topFloor * building.floorHeight;
      if (john.y < stairMaxY - 1e-6) {
        return 'stair';
      }
    }
  }

  // Fallback: if no transport/stair is present here, still allow weapon pickup once lock expires
  if (nearbyWeapon !== null && john.weaponPickupCooldownRemaining <= TIMER_EPS) {
    return 'weapon';
  }

  return null;
}

/**
 * Attempts to manually pick up (or swap) a nearby special weapon on a strict upward command.
 * Drops the previous special weapon on the floor (preserving remaining ammo).
 * Applies a 0.5 s pickup lock and flags `preferTransportAfterSwap` so a follow-up upward
 * command at the same spot prioritizes elevator/duct/stair.
 */
export function tryPickupSpecialWeapon(
  state: SimState,
  input: PlayerInput,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const { john } = state;
  if (!john.alive || john.onStairId || john.elevatorTrip || john.ductTrip) return false;
  if (!isStrictUpwardInput(input, params)) return false;
  if (john.weaponPickupCooldownRemaining > TIMER_EPS) return false;

  const action = getContextualAction(state, params);
  if (action !== 'weapon') return false;

  const item = findNearbySpecialWeapon(state, params);
  if (!item) return false;

  const idx = state.groundItems.indexOf(item);
  if (idx === -1) return false;
  state.groundItems.splice(idx, 1);

  const hadSpecial = john.specialWeapon !== null && john.specialAmmo > 0;
  const prevWeapon = john.specialWeapon;
  const prevAmmo = john.specialAmmo;

  // Equip the new special weapon
  const newKind = item.kind as SpecialWeaponKind;
  john.specialWeapon = newKind;
  john.specialAmmo = item.durability;
  john.burstRemaining = 0;
  john.burstShotTimer = 0;
  john.grenadeCharging = false;
  john.grenadeChargeElapsed = 0;
  john.grenadeChargePower = 0;
  john.spawnProtectionRemaining = 0;
  john.weaponPickupCooldownRemaining = params.weaponPickupLockSec;

  // Drop the previous special weapon on the floor if swapping
  if (hadSpecial && prevWeapon) {
    dropEquipmentItem(state, prevWeapon, john.floorIndex, item.x, prevAmmo, params);
    john.preferTransportAfterSwap = true;
  } else {
    john.preferTransportAfterSwap = false;
  }

  state.events.push({
    type: 'item_pickup',
    targetId: 'john',
    itemId: item.id,
    kind: newKind,
    durability: item.durability,
  });
  return true;
}

/**
 * Steps active elevator door opening/beacon visuals across all floors.
 */
export function stepElevatorDoorVisuals(
  state: SimState,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  const trip = state.john.elevatorTrip;
  const openRate = params.elevatorOpenDurationSec > 0 ? 1 / params.elevatorOpenDurationSec : 10;

  for (const door of state.elevatorDoors) {
    door.arrivalSignalRemaining = decrementTimer(door.arrivalSignalRemaining, dt);

    if (trip && trip.phase === 'closing' && door.floorIndex === trip.fromFloor) {
      const t = trip.phaseDuration > 0 ? Math.max(0, Math.min(1, trip.phaseRemaining / trip.phaseDuration)) : 0;
      door.openProgress = t;
    } else if (trip && trip.phase === 'traveling' && door.floorIndex === trip.targetFloor) {
      door.openProgress = 0;
    } else if (trip && trip.phase === 'arriving' && door.floorIndex === trip.targetFloor) {
      door.openProgress = 0;
    } else if (door.openProgress < 1) {
      door.openProgress = Math.min(1, door.openProgress + openRate * dt);
    }
  }
}

/**
 * Attempts to start an elevator selector or enter a duct on a strict upward command.
 * Returns true if a transport interaction was triggered this tick.
 */
export function tryStartTransport(
  state: SimState,
  input: PlayerInput,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const { john, building } = state;
  if (!john.alive || john.onStairId || john.elevatorTrip || john.ductTrip) return false;
  if (!isStrictUpwardInput(input, params)) return false;

  const action = getContextualAction(state, params);
  const floor = building.floors[john.floorIndex];
  if (!floor) return false;

  if (action === 'elevator') {
    john.preferTransportAfterSwap = false;
    john.x = floor.elevator.x;
    john.y = floor.baseY;
    john.vx = 0;
    john.vy = 0;
    john.grounded = true;
    john.standingOnId = 'floor';
    john.elevatorTrip = {
      phase: 'selecting',
      fromFloor: floor.index,
      targetFloor: floor.index,
      x: floor.elevator.x,
      phaseRemaining: 0,
      phaseDuration: 0,
    };
    return true;
  }

  if (action === 'duct') {
    john.preferTransportAfterSwap = false;
    const duct = floor.duct;
    john.x = duct.x;
    john.y = floor.baseY;
    john.vx = 0;
    john.vy = 0;
    john.grounded = true;
    john.standingOnId = 'floor';
    john.crouching = false;
    john.ductTrip = {
      fromFloor: floor.index,
      targetFloor: duct.targetFloorIndex,
      exitX: duct.exitX,
      remaining: params.ductTravelDurationSec,
      duration: params.ductTravelDurationSec,
      warningActive: false,
    };
    state.events.push({
      type: 'duct_enter',
      fromFloor: floor.index,
      targetFloor: duct.targetFloorIndex,
      x: duct.x,
    });
    return true;
  }

  return false;
}

/**
 * Advances an active elevator trip (selecting -> closing -> traveling -> arriving -> open/exit).
 * Returns true if John's movement is currently owned by the elevator.
 */
export function stepElevatorTrip(
  state: SimState,
  input: PlayerInput,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const { john, building } = state;
  const trip = john.elevatorTrip;
  if (!trip) return false;

  john.vx = 0;
  john.vy = 0;
  john.jumpWasHeld = input.jump;

  if (trip.phase === 'selecting') {
    if (input.cancelTransport) {
      john.elevatorTrip = null;
      return true;
    }
    if (input.selectRoofExtraction && john.alive && john.hasCard) {
      classifyRound(state, 'early_extraction', params);
      return true;
    }
    if (typeof input.selectElevatorFloor === 'number' && Number.isInteger(input.selectElevatorFloor)) {
      const target = Math.max(0, Math.min(building.floorCount - 1, input.selectElevatorFloor));
      if (target === trip.fromFloor) {
        john.elevatorTrip = null;
        return true;
      }
      trip.phase = 'closing';
      trip.targetFloor = target;
      trip.phaseDuration = params.elevatorCloseDurationSec;
      trip.phaseRemaining = params.elevatorCloseDurationSec;
      john.crouching = false;
    }
    return true;
  }

  // Cannot fire while doors are closing, traveling, or waiting to open
  john.crouching = false;
  trip.phaseRemaining = decrementTimer(trip.phaseRemaining, dt);

  if (trip.phase === 'closing') {
    if (trip.phaseRemaining <= TIMER_EPS) {
      const floorDelta = Math.abs(trip.targetFloor - trip.fromFloor);
      const travelSec = floorDelta * params.elevatorTravelPerFloorSec;
      trip.phase = 'traveling';
      trip.phaseDuration = travelSec;
      trip.phaseRemaining = travelSec;
      const fromDoor = state.elevatorDoors[trip.fromFloor];
      if (fromDoor) fromDoor.openProgress = 0;
      const toDoor = state.elevatorDoors[trip.targetFloor];
      if (toDoor) toDoor.openProgress = 0;
    }
    return true;
  }

  if (trip.phase === 'traveling') {
    // Interpolate John's vertical position smoothly between origin and destination floors
    const fromY = building.floors[trip.fromFloor].baseY;
    const toY = building.floors[trip.targetFloor].baseY;
    const frac =
      trip.phaseDuration > 0
        ? 1 - Math.max(0, Math.min(1, trip.phaseRemaining / trip.phaseDuration))
        : 1;
    john.y = fromY + (toY - fromY) * frac;
    john.x = trip.x;

    if (trip.phaseRemaining <= TIMER_EPS) {
      const destFloor = building.floors[trip.targetFloor];
      john.y = destFloor.baseY;
      john.floorIndex = destFloor.index;
      state.corridor = corridorForFloor(destFloor);

      trip.phase = 'arriving';
      trip.phaseDuration = params.elevatorArrivalWaitSec;
      trip.phaseRemaining = params.elevatorArrivalWaitSec;

      const destDoor = state.elevatorDoors[destFloor.index];
      if (destDoor) {
        destDoor.openProgress = 0;
        destDoor.arrivalSignalRemaining = params.elevatorArrivalSignalSec;
      }
      state.events.push({
        type: 'elevator_arrived',
        floorIndex: destFloor.index,
        x: destFloor.elevator.x,
      });
      emitNoise(state, 'elevator', destFloor.index, destFloor.elevator.x);
    }
    return true;
  }

  if (trip.phase === 'arriving') {
    if (trip.phaseRemaining <= TIMER_EPS) {
      const destFloor = building.floors[trip.targetFloor];
      john.y = destFloor.baseY;
      john.x = destFloor.elevator.x;
      john.floorIndex = destFloor.index;
      john.grounded = true;
      john.standingOnId = 'floor';
      john.elevatorTrip = null;
      // Vulnerability returns immediately at the start of door opening; 2 s cooldown starts now
      john.transportCooldownRemaining = params.transportCooldownSec;
      state.corridor = corridorForFloor(destFloor);
      state.events.push({
        type: 'elevator_opened',
        floorIndex: destFloor.index,
        x: destFloor.elevator.x,
      });
    }
    return true;
  }

  return true;
}

/**
 * Advances an active duct trip (1.5 s travel, no attacking, warning in last 0.5 s,
 * opposite-side ceiling exit with 2 s cooldown and immediate vulnerability on exit).
 */
export function stepDuctTrip(
  state: SimState,
  input: PlayerInput,
  dt: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): boolean {
  const { john, building } = state;
  const trip = john.ductTrip;
  if (!trip) return false;

  john.vx = 0;
  john.vy = 0;
  john.crouching = false;
  john.jumpWasHeld = input.jump;

  trip.remaining = decrementTimer(trip.remaining, dt);

  if (!trip.warningActive && trip.remaining <= params.ductWarningWindowSec + TIMER_EPS) {
    trip.warningActive = true;
    state.events.push({
      type: 'duct_warning',
      floorIndex: trip.targetFloor,
      x: trip.exitX,
    });
  }

  if (trip.remaining <= TIMER_EPS) {
    const destFloor = building.floors[trip.targetFloor];
    john.x = trip.exitX;
    // Emerge from the upper ceiling vent of the destination floor (stays < 0.5*floorHeight so floor rounding stays on destFloor)
    john.y = destFloor.baseY + destFloor.height * 0.48;
    john.vy = 0;
    john.floorIndex = destFloor.index;
    john.grounded = false;
    john.standingOnId = null;
    john.ductTrip = null;
    john.transportCooldownRemaining = params.transportCooldownSec;
    state.corridor = corridorForFloor(destFloor);
    state.events.push({
      type: 'duct_exit',
      floorIndex: destFloor.index,
      x: trip.exitX,
    });
    emitNoise(state, 'duct', destFloor.index, trip.exitX);
  }

  return true;
}
