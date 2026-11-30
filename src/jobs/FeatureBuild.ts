/**
 * The daily features of every tradeable item, stored in `item_features`.
 *
 * The job is the bridge between the trade history and the analysis: it reads
 * the buckets of one day, turns them into features and stores one row per
 * item, period and day. It asks no clock of its own -- the caller hands in
 * the `now` -- and every row it stores is a pure function of the buckets, so a
 * claim can always be rebuilt from the data it came from.
 *
 * A window that holds too few buckets is not stored at all: a claim that says
 * "over this many days" needs the days to be there.
 */
import { query } from '../db/pool.js';
import {
  INGEST_PERIODS,
  readBuckets,
  type Period,
  type TradeBucket,
} from '../services/TradeBuckets.js';
import { readIndex } from '../services/MarketIndex.js';
import {
  DAY_MS,
  buildFeatures,
  windowEndingAt,
  type FeatureRow,
} from '../services/insight/features.js';
import { MIN_BUCKETS_ANY } from '../services/insight/patterns.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('FEATURE-BUILD');

/** The periods that are built, in the order they are built. */
const PERIODS: Period[] = INGEST_PERIODS;

/** How many items one batch holds. */
const ITEM_BATCH = 50;

/** How many windows of one batch are read at the same time. */
const READ_CONCURRENCY = 10;

/** The columns of `item_features`, in the order the INSERT lists them. */
const COLUMNS = [
  'item_id',
  'period',
  'as_of',
  'buckets',
  'price',
  'pct_rank',
  'range_pos',
  'robust_z',
  'ret',
  'beta',
  'residual',
  'fluctuation',
  'multiple',
  'units_per_hour',
  'volume_ratio',
  'scale',
  'span_days',
  'trust',
  'events',
  'method_version',
] as const;

/** One window of work: one item, one period. */
interface ItemWindow {
  itemId: number;
  period: Period;
}

/** The UTC calendar day of a date, as `YYYY-MM-DD`. */
function utcDay(day: Date): string {
  return day.toISOString().slice(0, 10);
}

/** The pieces of a list, at most `size` each. */
function chunked<T>(items: T[], size: number): T[][] {
  const pieces: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    pieces.push(items.slice(start, start + size));
  }
  return pieces;
}

/**
 * The market return a window may be measured against.
 *
 * A weekly return divided by a daily market return mixes two units of time.
 */
function marketReturnFor(period: Period, marketRet: number | null): number | null {
  return period === '30d' ? marketRet : null;
}

/** The tradeable items of the catalogue, ascending. */
async function tradeableItemIds(): Promise<number[]> {
  const res = await query<{ item_id: number }>(
    'SELECT item_id FROM items WHERE tradeable ORDER BY item_id',
  );
  return res.rows.map((row) => Number(row.item_id));
}

/** The values of one feature row, in the order the INSERT lists them. */
function featureValues(row: FeatureRow): unknown[] {
  return [
    row.itemId,
    row.period,
    utcDay(row.asOf),
    row.buckets,
    row.price,
    row.pctRank,
    row.rangePos,
    row.robustZ,
    row.ret,
    row.beta,
    row.residual,
    row.fluctuation,
    row.multiple,
    row.unitsPerHour,
    row.volumeRatio,
    row.scale,
    row.spanDays,
    row.trust,
    JSON.stringify(row.events),
    row.methodVersion,
  ];
}

/** The upsert that stores a batch of feature rows. */
function insertSql(rowCount: number): string {
  const tuples: string[] = [];
  for (let index = 0; index < rowCount; index += 1) {
    const offset = index * COLUMNS.length;
    const placeholders = COLUMNS.map((column, columnIndex) => {
      const placeholder = `$${offset + columnIndex + 1}`;
      return column === 'events' ? `${placeholder}::jsonb` : placeholder;
    });
    tuples.push(`(${placeholders.join(', ')})`);
  }

  const updates = COLUMNS.map((column) => `${column} = EXCLUDED.${column}`).join(', ');

  return `INSERT INTO item_features (${COLUMNS.join(', ')})
     VALUES ${tuples.join(', ')}
     ON CONFLICT (item_id, period, as_of) DO UPDATE SET ${updates}`;
}

/**
 * The features of one item and period, or null when the window cannot carry them.
 *
 * The window is the buckets that closed before the day ended: a row stamped
 * with the 29th must not carry the 30th's trades, and the stored series grows
 * every day, so the cut and the `WINDOW_BUCKETS` cap are both part of it
 * (`windowEndingAt`).
 *
 * The window must hold the fewest buckets the patterns use
 * (`MIN_BUCKETS_ANY`): a window below that floor says nothing about the
 * item's history, so no row is built from it. A read that fails is reported
 * and the pair is skipped: one item that cannot be read must not stop the
 * other items of the batch.
 */
async function buildWindow(
  unit: ItemWindow,
  marketRet: number | null,
  asOf: Date,
): Promise<FeatureRow | null> {
  let buckets: TradeBucket[];
  try {
    const end = new Date(asOf.getTime() + DAY_MS);
    buckets = windowEndingAt(await readBuckets(unit.itemId, unit.period), end);
  } catch (error) {
    logger.warn('trade buckets unavailable', {
      itemId: unit.itemId,
      period: unit.period,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }

  return buildFeatures({
    itemId: unit.itemId,
    period: unit.period,
    asOf,
    buckets,
    marketRet: marketReturnFor(unit.period, marketRet),
    minBuckets: MIN_BUCKETS_ANY,
  });
}

/**
 * Build and store the features of every tradeable item of one day.
 *
 * The day is the UTC calendar day of `now`, and it is the same day for every
 * row of a run: the rows of a day answer one question together, so they must
 * share one date. The catalogue decides the universe -- tradeability comes
 * from `items.tradeable`, never from a quote (`docs/CONVENTIONS.md` §3).
 *
 * `rows` counts the feature rows stored, `skipped` the (item, period) pairs
 * whose window was too short to carry a claim.
 */
export async function buildAll(now: Date): Promise<{ rows: number; skipped: number }> {
  const itemIds = await tradeableItemIds();
  if (itemIds.length === 0) return { rows: 0, skipped: 0 };

  const asOf = new Date(`${utcDay(now)}T00:00:00.000Z`);
  const marketRet = await readIndex(asOf);

  let rows = 0;
  let skipped = 0;

  for (const batch of chunked(itemIds, ITEM_BATCH)) {
    const windows: ItemWindow[] = [];
    for (const itemId of batch) {
      for (const period of PERIODS) windows.push({ itemId, period });
    }

    const built: FeatureRow[] = [];
    let batchSkipped = 0;

    for (const group of chunked(windows, READ_CONCURRENCY)) {
      const results = await Promise.all(group.map((unit) => buildWindow(unit, marketRet, asOf)));
      for (const row of results) {
        if (row === null) batchSkipped += 1;
        else built.push(row);
      }
    }

    if (built.length > 0) {
      await query(insertSql(built.length), built.flatMap(featureValues));
    }

    rows += built.length;
    skipped += batchSkipped;
    logger.info('feature batch built', {
      items: batch.length,
      rows: built.length,
      skipped: batchSkipped,
    });
  }

  return { rows, skipped };
}
