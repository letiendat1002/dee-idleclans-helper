import { describe, it, expect } from 'vitest';

import {
  decileIn,
  heldAt,
  persistence,
  reversion,
  retention,
  stillHolds,
  type PersistenceSample,
} from './measure.js';

/** Ten values, one per decile of a 10..19 range. */
const RAMPED = Array.from({ length: 10 }, (_, index) => 10 + index);

/** A hundred values: a value's tens digit is its decile. */
const HUNDRED = Array.from({ length: 100 }, (_, index) => index);

/** One claim and its next observation, with every field the case does not name. */
function sample(overrides: Partial<PersistenceSample> = {}): PersistenceSample {
  return { kind: 'isolated', value: 4, next: 2, window: HUNDRED, ...overrides };
}

describe('decileIn', () => {
  it('maps the bottom, middle and top of a ten-value window to their decile', () => {
    expect(decileIn(RAMPED, 10)).toBe(0);
    expect(decileIn(RAMPED, 14)).toBe(4);
    expect(decileIn(RAMPED, 19)).toBe(9);
  });

  it('answers 0 for a window with a single value', () => {
    expect(decileIn([42], 42)).toBe(0);
  });

  it('answers 0 for a window whose values are all equal', () => {
    expect(decileIn([7, 7, 7, 7], 7)).toBe(0);
  });

  it('answers 0 for an empty window', () => {
    expect(decileIn([], 10)).toBe(0);
  });

  it('clamps a value below the window to the bottom decile', () => {
    expect(decileIn(RAMPED, 1)).toBe(0);
  });

  it('clamps a value above the window to the top decile', () => {
    expect(decileIn(RAMPED, 1000)).toBe(9);
  });

  it('keeps every value of a hundred-value window on its tens digit', () => {
    for (const value of [0, 9, 10, 42, 89, 99]) {
      expect(decileIn(HUNDRED, value)).toBe(Math.floor(value / 10));
    }
  });

  it('cuts the tenths from the range, not from the window length', () => {
    // Two points 100 apart: range 100, length 2. The middle of the range is
    // the fifth tenth. A length-based cut would put it at the top.
    expect(decileIn([0, 100], 55)).toBe(5);
  });
});

describe('stillHolds for a range claim', () => {
  it('holds while the next value stays in the same decile', () => {
    expect(stillHolds('range_low', 12, 19, HUNDRED)).toBe(true);
  });

  it('fails when the next value moves one decile', () => {
    expect(stillHolds('range_low', 12, 20, HUNDRED)).toBe(false);
  });

  it('fails when there is no next observation', () => {
    expect(stillHolds('range_low', 12, null, HUNDRED)).toBe(false);
  });

  it('holds when the window has no range, because both sides sit in decile 0', () => {
    expect(stillHolds('range_low', 5, 9, [5, 5, 5])).toBe(true);
  });

  it('reads a high claim the same way as a low one', () => {
    expect(stillHolds('range_high', 95, 98, HUNDRED)).toBe(true);
    expect(stillHolds('range_high', 95, 88, HUNDRED)).toBe(false);
  });
});

describe('stillHolds for an event claim', () => {
  it('holds when the move keeps its sign and exactly half its size', () => {
    expect(stillHolds('isolated', -4, -2, HUNDRED)).toBe(true);
  });

  it('fails when less than half the move is left', () => {
    expect(stillHolds('isolated', 4, 1.9, HUNDRED)).toBe(false);
  });

  it('fails when the move reverses', () => {
    expect(stillHolds('isolated', 4, -4, HUNDRED)).toBe(false);
  });

  it('fails when there is nothing to move from', () => {
    expect(stillHolds('isolated', 0, 3, HUNDRED)).toBe(false);
  });

  it('reads a volume claim by the same rule', () => {
    expect(stillHolds('volume', 100, 50, HUNDRED)).toBe(true);
    expect(stillHolds('volume', 100, 49, HUNDRED)).toBe(false);
  });

  it('reads a streak by the same rule', () => {
    expect(stillHolds('streak', -3, -2, HUNDRED)).toBe(true);
    expect(stillHolds('streak', -3, 2, HUNDRED)).toBe(false);
  });
});

describe('persistence', () => {
  it('answers 1 when every claim held', () => {
    expect(persistence([sample(), sample({ kind: 'range_low', value: 40, next: 45 })])).toBe(1);
  });

  it('answers 0 when no claim held', () => {
    expect(persistence([sample({ next: null }), sample({ next: -4 })])).toBe(0);
  });

  it('answers the held share of four claims', () => {
    expect(persistence([sample(), sample(), sample(), sample({ next: 1 })])).toBeCloseTo(3 / 4, 10);
  });

  it('answers 0 for no samples at all', () => {
    expect(persistence([])).toBe(0);
  });

  it('judges a mixed batch by each kind its own rule', () => {
    const samples = [
      // range claim: 12 and 19 sit in decile 1, so it holds
      sample({ kind: 'percentile', value: 12, next: 19 }),
      // event claim: the direction reversed, so it does not
      sample({ kind: 'isolated', value: 4, next: -2 }),
    ];
    expect(persistence(samples)).toBeCloseTo(1 / 2, 10);
  });
});

describe('heldAt', () => {
  it('answers one entry per later observation, in order', () => {
    expect(heldAt('range_low', 12, [19, 20], HUNDRED)).toEqual([true, false]);
  });

  it('keeps a missing observation null instead of false', () => {
    expect(heldAt('range_low', 12, [null, 20], HUNDRED)).toEqual([null, false]);
  });

  it('answers an empty series with an empty answer', () => {
    expect(heldAt('range_low', 12, [], HUNDRED)).toEqual([]);
  });

  it('reads an event claim on its own rule at each entry', () => {
    expect(heldAt('isolated', -4, [-2, -1], HUNDRED)).toEqual([true, false]);
  });

  it('fails an event claim of zero, because there is no move to keep', () => {
    expect(heldAt('isolated', 0, [3], HUNDRED)).toEqual([false]);
  });

  it('fails a claim whose observation is missing, and says so', () => {
    expect(heldAt('range_low', 12, [null], HUNDRED)).toEqual([null]);
  });
});

describe('retention', () => {
  it('answers 1 when the move kept its whole size', () => {
    expect(retention(4, 4)).toBe(1);
  });

  it('answers the share of the move that is left', () => {
    expect(retention(4, 2)).toBeCloseTo(1 / 2, 10);
  });

  it('ignores the direction of the move', () => {
    expect(retention(-4, 2)).toBeCloseTo(1 / 2, 10);
    expect(retention(-4, -2)).toBeCloseTo(1 / 2, 10);
  });

  it('answers null when the observation is missing', () => {
    expect(retention(4, null)).toBeNull();
  });

  it('answers null when the claim has no size to keep', () => {
    expect(retention(0, 3)).toBeNull();
  });
});

describe('reversion', () => {
  it('answers 1 when the whole move was given back', () => {
    expect(reversion(100, 120, 100)).toBe(1);
  });

  it('answers the share of the move that was given back', () => {
    expect(reversion(100, 120, 110)).toBeCloseTo(1 / 2, 10);
  });

  it('answers 0 when the move was not given back at all', () => {
    expect(reversion(100, 120, 120)).toBe(0);
  });

  it('counts a price that overshot the level it came from as fully reverted', () => {
    expect(reversion(100, 120, 80)).toBe(1);
  });

  it('counts a price that kept going the other way as nothing given back', () => {
    expect(reversion(100, 120, 130)).toBe(0);
  });

  it('reads a fall the same way as a rise', () => {
    expect(reversion(120, 100, 110)).toBeCloseTo(1 / 2, 10);
  });

  it('answers null when the observation is missing', () => {
    expect(reversion(100, 120, null)).toBeNull();
  });

  it('answers null when there was no move to give back', () => {
    expect(reversion(100, 100, 90)).toBeNull();
  });
});
