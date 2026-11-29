/**
 * The vendor's trade history, fetched into `trade_buckets`.
 *
 * The cursor of a backfill is the data itself: a pair (item, period) is work
 * when it has no bucket or its newest bucket is older than the threshold, so an
 * interrupted run resumes where the buckets stop and no state table can drift
 * from reality (`docs/CONVENTIONS.md` §3).
 *
 * The module asks nobody and reads no clock: the caller hands in a `fetch` and
 * a `now`, which is what makes the whole ingest testable without a network.
 */
import { upsertBuckets, type Period, type TradeBucket } from '../services/TradeBuckets.js';
import type { TradeHistoryRow } from '../services/IdleClansApi.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('TRADE-INGEST');

/** How the caller asks the vendor for one item's history. */
export type FetchHistory = (itemId: number, period: Period) => Promise<TradeHistoryRow[] | null>;

/** One unit of work: the items of one period the caller fetches together. */
export interface TradeSlice {
  itemIds: number[];
  period: Period;
}

/** The windows the vendor serves, in the order the slices walk them. */
const PERIOD_ORDER: Period[] = ['1d', '7d', '30d', '1y'];

/**
 * Split the work into slices: every item of every period, once.
 *
 * The order is fixed so two runs of the same work ask the vendor in the same
 * order: the items ascending inside a period, the periods in the order the
 * vendor serves them. A slice never holds more than `size` items.
 */
export function planSlices(itemIds: number[], periods: Period[], size: number): TradeSlice[] {
  if (size < 1) throw new Error(`a slice must hold at least one item, got ${size}`);

  const items = [...new Set(itemIds)].sort((a, b) => a - b);
  const ordered = [...new Set(periods)].sort(
    (a, b) => PERIOD_ORDER.indexOf(a) - PERIOD_ORDER.indexOf(b),
  );

  const slices: TradeSlice[] = [];
  for (const period of ordered) {
    for (let start = 0; start < items.length; start += size) {
      slices.push({ itemIds: items.slice(start, start + size), period });
    }
  }
  return slices;
}

/**
 * The buckets of one item, with a repeated bucket time collapsed.
 *
 * `upsertBuckets` refuses a batch that carries one conflict key twice, and a
 * payload that repeats a bucket time hands it exactly that. The last row of a
 * repeated time wins.
 */
function toBuckets(itemId: number, period: Period, rows: TradeHistoryRow[]): TradeBucket[] {
  const byTime = new Map<number, TradeHistoryRow>();
  for (const row of rows) byTime.set(row.at, row);

  return [...byTime.values()].map((row) => ({
    itemId,
    period,
    bucketAt: new Date(row.at),
    avg: row.avg,
    low: row.low,
    high: row.high,
    units: row.volume,
    source: 'vendor',
  }));
}

/**
 * Fetch one slice's history and store it.
 *
 * One item that cannot be fetched never kills the slice: it is reported in
 * `failed` and the other items are still stored. `now` is the caller's clock —
 * the freshness decision belongs to the caller, and the buckets carry the
 * vendor's own bucket times and nothing else.
 */
export async function ingestSlice(
  slice: TradeSlice,
  fetch: FetchHistory,
  now: Date,
): Promise<{ written: number; failed: number[] }> {
  const buckets: TradeBucket[] = [];
  const failed: number[] = [];

  for (const itemId of slice.itemIds) {
    let rows: TradeHistoryRow[] | null;
    try {
      rows = await fetch(itemId, slice.period);
    } catch (error) {
      failed.push(itemId);
      logger.warn('trade history unavailable', {
        itemId,
        period: slice.period,
        runAt: now.toISOString(),
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    if (rows === null) {
      failed.push(itemId);
      continue;
    }
    buckets.push(...toBuckets(itemId, slice.period, rows));
  }

  const written = await upsertBuckets(buckets);
  return { written, failed };
}
