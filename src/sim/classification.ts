import { DEFAULT_SIM_PARAMS, type SimParams } from './params.js';
import { TIMER_EPS } from './terrorists.js';
import type { FinalistLaunchState, SimState } from './types.js';

/**
 * Counts the total number of access cards currently in play across John,
 * living terrorists, and ground items. Used to enforce the 3-card invariant.
 */
export function countCardsInWorld(state: SimState): number {
  let total = state.john.hasCard ? 1 : 0;
  for (const t of state.terrorists) {
    if (t.alive && t.hasCard) total += 1;
  }
  for (const item of state.groundItems) {
    if (item.kind === 'card') total += 1;
  }
  return total;
}

/**
 * Freezes survival immediately, discards active projectiles/grenades/pending noises,
 * and either classifies John (living with card, even mid-stair/elevator/duct)
 * or eliminates him immediately (dead, respawning, or without a card).
 */
export function classifyRound(
  state: SimState,
  reason: 'time_limit' | 'early_extraction',
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  if (state.phase !== 'survival') return;

  const { john, building } = state;

  // Discard all in-flight projectiles, live grenades, and pending noises
  state.bullets.length = 0;
  state.grenades.length = 0;
  state.pendingNoises.length = 0;
  state.machineGunRespawnRemaining = 0;

  if (john.alive && john.hasCard) {
    const finalist: FinalistLaunchState = {
      hp: john.maxHp,
      maxHp: john.maxHp,
      specialWeapon: john.specialWeapon,
      specialAmmo: john.specialAmmo,
      sneakers: john.sneakers,
      vest: john.vest,
    };

    // Consume the card, restore full health, and visually normalize to the elevator
    john.hasCard = false;
    john.hp = john.maxHp;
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
    john.stealthTargetId = null;

    const floor = building.floors[john.floorIndex] ?? building.floors[0];
    if (floor) {
      john.x = floor.elevator.x;
      john.y = floor.baseY;
      john.grounded = true;
      john.standingOnId = 'floor';
    }

    state.phase = 'classification';
    state.classificationRemaining = params.classificationTransitionSec;
    state.survivalEndReason = reason;
    state.finalistLaunch = finalist;
    state.events.push({
      type: 'classification_started',
      reason,
      time: state.time,
      finalist,
    });
    return;
  }

  state.phase = 'eliminated_no_card';
  state.classificationRemaining = 0;
  state.survivalEndReason = reason;
  state.finalistLaunch = null;
  state.events.push({
    type: 'eliminated_no_card',
    time: state.time,
    cause: john.alive ? 'no_card' : 'dead',
  });
}

/**
 * Controlled time advance helper (dev/testing only).
 * Moves the survival clock forward without exceeding the 4:00 limit.
 */
export function advanceSurvivalTime(
  state: SimState,
  deltaSec: number,
  params: SimParams = DEFAULT_SIM_PARAMS,
): void {
  if (state.phase !== 'survival') return;
  const dt = Math.max(0, deltaSec);
  if (dt <= TIMER_EPS) return;
  const target = Math.min(params.survivalDurationSec, state.time + dt);
  state.time = target;
  state.tick = Math.round(target / params.fixedDt);
}
