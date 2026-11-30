/**
 * The vendor's trade history, one row per item, period and bucket.
 *
 * A bucket is what actually changed hands in a window: an average, the range
 * it reached and the units that moved. It is neither an ask nor a bid, so the
 * price analysis reads these and never the book (`docs/CONVENTIONS.md` §2.2).
 */
import { query } from '../db/pool.js';

/** The windows the vendor serves. */
export type Period = '1d' | '7d' | '30d' | '1y';

/** One bucket of trade history for one item and period. */
export interface TradeBucket {
  itemId: number;
  period: Period;
  bucketAt: Date;
  avg: number | null;
  low: number | null;
  high: number | null;
  units: number | null;
  source: 'vendor' | 'derived';
}

/** A `trade_buckets` row as Postgres returns it: numeric and bigint columns come back as strings. */
interface BucketRow {
  item_id: number | string;
  period: string;
  bucket_at: Date | string;
  avg: string | number | null;
  low: string | number | null;
  high: string | number | null;
  units: string | number | null;
  source: string;
}

/** Convert a stored number to a number, keeping a missing value null. */
function num(value: string | number | null): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/** Turn a stored row into the bucket the analysis reads. */
function toBucket(row: BucketRow): TradeBucket {
  return {
    itemId: Number(row.item_id),
    period: row.period as Period,
    bucketAt: new Date(row.bucket_at),
    avg: num(row.avg),
    low: num(row.low),
    high: num(row.high),
    units: num(row.units),
    source: row.source as TradeBucket['source'],
  };
}

/**
 * Store a batch of buckets and report how many rows were written.
 *
 * One statement carries the whole batch. The `IS DISTINCT FROM` guard is what
 * makes the count honest: a bucket that is already stored unchanged is not
 * written again, so a second run over the same window reports zero rows.
 *
 * A batch must not carry the same bucket twice -- Postgres refuses a statement
 * that touches one conflict key twice.
 */
export async function upsertBuckets(buckets: TradeBucket[]): Promise<number> {
  if (buckets.length === 0) return 0;

  const res = await query(
    `INSERT INTO trade_buckets (item_id, period, bucket_at, avg, low, high, units, source)
     SELECT * FROM unnest($1::int[], $2::text[], $3::timestamptz[], $4::numeric[],
                          $5::numeric[], $6::numeric[], $7::bigint[], $8::text[])
       AS t(item_id, period, bucket_at, avg, low, high, units, source)
     ON CONFLICT (item_id, period, bucket_at) DO UPDATE SET
       avg = excluded.avg,
       low = excluded.low,
       high = excluded.high,
       units = excluded.units,
       source = excluded.source
     WHERE (trade_buckets.avg, trade_buckets.low, trade_buckets.high, trade_buckets.units, trade_buckets.source)
       IS DISTINCT FROM (excluded.avg, excluded.low, excluded.high, excluded.units, excluded.source)`,
    [
      buckets.map((b) => b.itemId),
      buckets.map((b) => b.period),
      buckets.map((b) => b.bucketAt),
      buckets.map((b) => b.avg),
      buckets.map((b) => b.low),
      buckets.map((b) => b.high),
      buckets.map((b) => b.units),
      buckets.map((b) => b.source),
    ],
  );

  return res.rowCount ?? 0;
}

/**
 * How old a period's newest bucket may be before the pair counts as stale.
 *
 * A weekly window only gets a new bucket once a week, so holding it to the
 * daily threshold would call every run stale and page the owner for nothing.
 */
export function staleLimitMs(period: Period, thresholdMs: number): number {
  return period === '1y' ? 8 * 86_400_000 : thresholdMs;
}

/**
 * The windows the ingest keeps fresh, and the only ones worth the vendor's budget.
 *
 * `FeatureBuild` is the only reader of `trade_buckets` and it builds `30d` and
 * `1y`; `/graph` asks the vendor directly. Fetching `1d` and `7d` as well wrote
 * rows nothing reads and starved the window that feeds the cards.
 */
export const INGEST_PERIODS: Period[] = ['30d', '1y'];

/** One pair of item and period that needs work: the cursor of an ingest run. */
export interface StalePair {
  itemId: number;
  period: Period;
}

/** A row of the work list, as Postgres hands it back. */
interface StaleRow {
  item_id: number | string;
  period: string;
}

/**
 * The pairs that need work: the tradeable items whose newest bucket is older
 * than their window allows, and the pairs that have no bucket at all.
 *
 * One statement, read only. The cursor is the data: a pair without a bucket is
 * work too, so the first run on an empty table fills itself and an interrupted
 * run resumes where the buckets stop.
 *
 * The windows come first, the freshest one before the older ones, so a run that
 * is cut short leaves the data that moves fastest already stored.
 */
export async function stalePairs(
  now: Date,
  thresholdMs: number,
  limit: number,
): Promise<StalePair[]> {
  const res = await query<StaleRow>(
    `SELECT i.item_id, w.period
     FROM items i
     CROSS JOIN unnest($2::text[]) AS w(period)
     LEFT JOIN (
       SELECT item_id, period, max(bucket_at) AS newest
       FROM trade_buckets
       GROUP BY item_id, period
     ) n ON n.item_id = i.item_id AND n.period = w.period
     WHERE i.tradeable
       AND (n.newest IS NULL
            OR n.newest < $1::timestamptz - CASE
                 WHEN w.period = '1y' THEN interval '8 days'
                 ELSE make_interval(secs => $4::double precision)
               END)
     ORDER BY array_position($2::text[], w.period), i.item_id
     LIMIT $3`,
    [now, INGEST_PERIODS, limit, thresholdMs / 1000],
  );

  return res.rows.map((row) => ({ itemId: Number(row.item_id), period: row.period as Period }));
}

/**
 * Read one item's buckets of one period, oldest first.
 *
 * `from` is the lower bound of the window; without it the whole history of the
 * item is read. The order is part of the answer: the features read a series in
 * time order.
 */
export async function readBuckets(
  itemId: number,
  period: Period,
  from?: Date,
): Promise<TradeBucket[]> {
  const sql = `SELECT item_id, period, bucket_at, avg, low, high, units, source
     FROM trade_buckets
     WHERE item_id = $1 AND period = $2${from === undefined ? '' : ' AND bucket_at >= $3'}
     ORDER BY bucket_at ASC`;

  const res = await query<BucketRow>(
    sql,
    from === undefined ? [itemId, period] : [itemId, period, from],
  );

  return res.rows.map(toBucket);
}
