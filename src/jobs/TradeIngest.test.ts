import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { upsertMock, logger } = vi.hoisted(() => ({
  upsertMock: vi.fn(),
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../services/TradeBuckets.js', () => ({ upsertBuckets: upsertMock }));

vi.mock('../utils/logger.js', () => ({ createLogger: () => logger }));

import type { TradeBucket } from '../services/TradeBuckets.js';
import type { TradeHistoryRow } from '../services/IdleClansApi.js';
import { ingestSlice, planSlices, type FetchHistory } from './TradeIngest.js';

/** The moment the tests run at. */
const NOW = new Date('2026-11-30T00:00:00Z');

/** The stored buckets, one row per (item, period, bucket time). */
const stored = new Map<string, string>();

/**
 * The fake store behind `upsertBuckets`.
 *
 * Postgres refuses a batch that touches one conflict key twice and writes
 * nothing when the numbers did not change; the fake does the same, so a second
 * run over the same slice really observes zero rows written.
 */
function storeBuckets(buckets: TradeBucket[]): number {
  const seen = new Set<string>();
  let written = 0;

  for (const bucket of buckets) {
    const key = `${bucket.itemId}|${bucket.period}|${bucket.bucketAt.toISOString()}`;
    if (seen.has(key)) {
      throw new Error(`ON CONFLICT DO UPDATE cannot affect row a second time: ${key}`);
    }
    seen.add(key);

    const numbers = `${bucket.avg}|${bucket.low}|${bucket.high}|${bucket.units}|${bucket.source}`;
    if (stored.get(key) === numbers) continue;
    stored.set(key, numbers);
    written += 1;
  }

  return written;
}

/** One row of the vendor's trade history. */
function historyRow(at: string, overrides: Partial<TradeHistoryRow> = {}): TradeHistoryRow {
  return {
    at: Date.parse(at),
    avg: 48,
    low: 40,
    high: 55,
    volume: 1200,
    ...overrides,
  };
}

/** The buckets the last `upsertBuckets` call received. */
function writtenBuckets(): TradeBucket[] {
  const call = upsertMock.mock.calls[upsertMock.mock.calls.length - 1];
  return (call?.[0] ?? []) as TradeBucket[];
}

beforeEach(() => {
  vi.clearAllMocks();
  stored.clear();
  upsertMock.mockImplementation(async (buckets: TradeBucket[]) => storeBuckets(buckets));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('planSlices', () => {
  it('covers every item exactly once for every period', () => {
    const items = [7, 3, 11, 2, 5];
    const slices = planSlices(items, ['1d', '30d'], 2);

    for (const period of ['1d', '30d'] as const) {
      const covered = slices
        .filter((slice) => slice.period === period)
        .flatMap((slice) => slice.itemIds);
      expect(covered.slice().sort((a, b) => a - b)).toEqual([2, 3, 5, 7, 11]);
      expect(new Set(covered).size).toBe(covered.length);
    }
  });

  it('never holds more than the asked size, and splits the rest evenly', () => {
    const slices = planSlices([1, 2, 3, 4, 5], ['30d', '1y'], 2);

    expect(slices).toHaveLength(6);
    expect(slices.map((slice) => slice.itemIds.length)).toEqual([2, 2, 1, 2, 2, 1]);
    expect(slices.every((slice) => slice.itemIds.length <= 2)).toBe(true);
  });

  it('answers the same work the same way twice', () => {
    const first = planSlices([5, 1, 3], ['1y', '30d'], 2);
    const second = planSlices([5, 1, 3], ['1y', '30d'], 2);

    expect(first).toEqual(second);
  });

  it('walks the items ascending and the periods in the vendor order', () => {
    const slices = planSlices([5, 1, 3], ['1y', '30d'], 2);

    expect(slices.map((slice) => slice.period)).toEqual(['30d', '30d', '1y', '1y']);
    expect(slices[0].itemIds).toEqual([1, 3]);
    expect(slices[1].itemIds).toEqual([5]);
  });

  it('refuses a size below one item', () => {
    expect(() => planSlices([1, 2], ['1d'], 0)).toThrow();
    expect(() => planSlices([1, 2], ['1d'], -1)).toThrow();
  });

  it('plans nothing when there is no item', () => {
    expect(planSlices([], ['1d', '1y'], 100)).toEqual([]);
  });
});

describe('ingestSlice', () => {
  it('maps a history row to a bucket', async () => {
    const fetch: FetchHistory = vi.fn(async () => [
      historyRow('2026-11-27T00:00:00Z', { avg: 48, low: 40, high: 55, volume: 1200 }),
    ]);

    const result = await ingestSlice({ itemIds: [7], period: '30d' }, fetch, NOW);

    expect(fetch).toHaveBeenCalledWith(7, '30d');
    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(writtenBuckets()).toEqual([
      {
        itemId: 7,
        period: '30d',
        bucketAt: new Date('2026-11-27T00:00:00.000Z'),
        avg: 48,
        low: 40,
        high: 55,
        units: 1200,
        source: 'vendor',
      },
    ]);
    expect(result).toEqual({ written: 1, failed: [] });
  });

  it('reports an item whose history is missing and stores the others', async () => {
    const fetch: FetchHistory = vi.fn(async (itemId: number) =>
      itemId === 2 ? null : [historyRow('2026-11-27T00:00:00Z')],
    );

    const result = await ingestSlice({ itemIds: [1, 2, 3], period: '1d' }, fetch, NOW);

    expect(result.failed).toEqual([2]);
    expect(result.written).toBe(2);
    expect(writtenBuckets().map((bucket) => bucket.itemId)).toEqual([1, 3]);
  });

  it('reports an item whose fetch throws and does not throw itself', async () => {
    const fetch: FetchHistory = vi.fn(async (itemId: number) => {
      if (itemId === 2) throw new Error('the vendor is down');
      return [historyRow('2026-11-27T00:00:00Z')];
    });

    const result = await ingestSlice({ itemIds: [1, 2], period: '1d' }, fetch, NOW);

    expect(result.failed).toEqual([2]);
    expect(result.written).toBe(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('collapses two rows that share a bucket time', async () => {
    const fetch: FetchHistory = vi.fn(async () => [
      historyRow('2026-11-27T00:00:00Z', { avg: 48 }),
      historyRow('2026-11-27T00:00:00Z', { avg: 52 }),
    ]);

    const result = await ingestSlice({ itemIds: [7], period: '1d' }, fetch, NOW);

    expect(writtenBuckets()).toHaveLength(1);
    expect(writtenBuckets()[0].avg).toBe(52);
    expect(result.written).toBe(1);
  });

  it('writes nothing on a second run over the same slice', async () => {
    const fetch: FetchHistory = vi.fn(async () => [historyRow('2026-11-27T00:00:00Z')]);
    const slice = { itemIds: [7], period: '1d' };

    const first = await ingestSlice(slice, fetch, NOW);
    const second = await ingestSlice(slice, fetch, NOW);

    expect(first.written).toBe(1);
    expect(second.written).toBe(0);
    expect(second.failed).toEqual([]);
  });

  it('stores nothing when every item of the slice failed', async () => {
    const fetch: FetchHistory = vi.fn(async () => null);

    const result = await ingestSlice({ itemIds: [1, 2], period: '1d' }, fetch, NOW);

    expect(result).toEqual({ written: 0, failed: [1, 2] });
    expect(writtenBuckets()).toEqual([]);
  });

  it('never stamps a bucket with the clock', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const clock = vi.spyOn(Date, 'now');
    const fetch: FetchHistory = vi.fn(async () => [historyRow('2026-05-01T00:00:00Z')]);

    await ingestSlice({ itemIds: [7], period: '1d' }, fetch, new Date('2026-06-01T00:00:00Z'));

    expect(clock).not.toHaveBeenCalled();
    expect(writtenBuckets().map((bucket) => bucket.bucketAt.toISOString())).toEqual([
      '2026-05-01T00:00:00.000Z',
    ]);
  });
});
