/**
 * How often a claim still holds at the next observation.
 *
 * A pattern that fires on everything is not news, and a claim that is gone by
 * the next trade was never a fact about the item. This module answers the
 * second question: the same decile for a price claim, the same direction and at
 * least half the move for an event claim. The measurement tool reads the answer
 * per pattern and holds each one to the gate before it may post.
 *
 * The module is pure: no clock, no database, no network. The window travels
 * with the sample because a decile has no meaning without it.
 */
import type { Claim } from './patterns.js';

/** The claims that are read as a position in the window's price range. */
const RANGE_KINDS: ReadonlySet<Claim['kind']> = new Set([
  'range_low',
  'range_high',
  'percentile',
  'new_low',
  'new_high',
]);

/** The direction an event claim points, or null when it points nowhere. */
function signOf(value: number): number {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/**
 * The tenth of the window's price range a value falls in, from 0 to 9.
 *
 * A window without a range -- one value, or every value the same -- has no
 * tenths to divide into, so it answers 0. A value outside the range clamps to
 * the end it passed: a price below everything the window observed is at its
 * bottom, however far below.
 */
export function decileIn(window: number[], value: number): number {
  if (window.length === 0) return 0;

  let low = window[0];
  let high = window[0];
  for (const entry of window) {
    if (entry < low) low = entry;
    if (entry > high) high = entry;
  }

  const span = high - low;
  if (span === 0) return 0;

  const share = (value - low) / span;
  if (share <= 0) return 0;
  if (share >= 1) return 9;
  return Math.floor(share * 10);
}

/**
 * Whether a claim still holds at the next observation.
 *
 * A price claim holds while the price stays in the same tenth of the range it
 * was claimed from -- a low that climbs out of the bottom tenth has stopped
 * being the same low. An event claim holds while the move keeps its direction
 * and keeps at least half of its size: a residual of -4 still holds at -2, and
 * a volume rate that halves still describes the same regime. A claim whose
 * next observation never arrives is not verified, so it does not hold.
 */
export function stillHolds(
  kind: Claim['kind'],
  claimValue: number,
  nextValue: number | null,
  window: number[],
): boolean {
  if (nextValue === null) return false;

  if (RANGE_KINDS.has(kind)) {
    return decileIn(window, nextValue) === decileIn(window, claimValue);
  }

  if (claimValue === 0) return false;

  return (
    signOf(nextValue) === signOf(claimValue) && Math.abs(nextValue) >= Math.abs(claimValue) / 2
  );
}

/** One claim and what the next observation of the same item said. */
export interface PersistenceSample {
  kind: Claim['kind'];
  value: number;
  next: number | null;
  window: number[];
}

/**
 * The share of claims that still held at the next observation, 0 when none.
 *
 * A firing without a later observation counts against the pattern: a claim
 * that cannot be checked is not evidence that it is true.
 */
export function persistence(samples: PersistenceSample[]): number {
  if (samples.length === 0) return 0;

  let held = 0;
  for (const sample of samples) {
    if (stillHolds(sample.kind, sample.value, sample.next, sample.window)) held += 1;
  }
  return held / samples.length;
}
