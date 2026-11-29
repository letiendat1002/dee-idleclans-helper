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
