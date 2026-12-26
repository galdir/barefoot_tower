import type { SimParams } from './params.js';

export interface FixedClock {
  readonly fixedDtMs: number;
  readonly maxFrameDtMs: number;
  readonly suspensionThresholdMs: number;
  accumulatorMs: number;
  lastTimestampMs: number | null;
}

export function createFixedClock(params: SimParams): FixedClock {
  return {
    fixedDtMs: params.fixedDt * 1000,
    maxFrameDtMs: params.maxFrameDt * 1000,
    suspensionThresholdMs: params.suspensionThresholdSec * 1000,
    accumulatorMs: 0,
    lastTimestampMs: null,
  };
}

/**
 * Resets the clock baseline without advancing simulation time.
 * Call when resuming from tab hidden/suspended state.
 */
export function resetClockBaseline(clock: FixedClock, timestampMs: number | null = null): void {
  clock.lastTimestampMs = timestampMs;
  clock.accumulatorMs = 0;
}

/**
 * Feeds the current frame timestamp and returns how many fixed 60 Hz steps to run.
 * If the elapsed gap exceeds `suspensionThresholdMs` (tab suspended / paused by OS),
 * resets the baseline and returns 0 to prevent artificial catch-up jumps.
 */
export function stepFixedClock(clock: FixedClock, timestampMs: number): number {
  if (clock.lastTimestampMs === null) {
    clock.lastTimestampMs = timestampMs;
    return 0;
  }

  const rawDeltaMs = timestampMs - clock.lastTimestampMs;
  clock.lastTimestampMs = timestampMs;

  if (rawDeltaMs < 0 || rawDeltaMs > clock.suspensionThresholdMs) {
    clock.accumulatorMs = 0;
    return 0;
  }

  const clampedDeltaMs = Math.min(rawDeltaMs, clock.maxFrameDtMs);
  clock.accumulatorMs += clampedDeltaMs;

  // Guard tiny floating-point rounding drift (e.g., 3 frames of 16.666666... vs 50ms)
  const epsilonMs = 1e-4;
  let steps = 0;
  while (clock.accumulatorMs + epsilonMs >= clock.fixedDtMs) {
    clock.accumulatorMs = Math.max(0, clock.accumulatorMs - clock.fixedDtMs);
    steps += 1;
  }
  return steps;
}
