/**
 * Deterministic Mulberry32 PRNG.
 * Advances and returns the next unsigned 32-bit state alongside a float in [0, 1).
 */
export function nextRandom(state: number): { value: number; state: number } {
  let t = (state + 0x6d2b79f5) | 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state: nextState >>> 0 };
}

export function normalizeSeed(seed: number): number {
  return seed >>> 0;
}
