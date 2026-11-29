/**
 * Measure the four price patterns against the real trade history, before anything posts.
 *
 * A dev-only tool, run from the repo root with the dev database exported:
 *
 *   npx tsx scripts/insight-measure.ts --periods 30d [--days 30] [--max-cards 2]
 *
 * It replays one UTC day at a time -- `buildFeatures`, `detect` and `choose`
 * exactly as the daily job would -- and prints what the thresholds would have
 * produced: firings per day, the share of claims that still held at the next
 * observation, and how many cards a day the cap would post, each held to the
 * gate (a state claim 0.80, an event claim 0.70, and no verdict below 20
 * firings).
 *
 * Read-only by construction: one `SELECT` per period, no transaction, no lock,
 * no write of any kind, so it is safe while a backfill is filling the same
 * table. The repo `.env` points at production, so `DATABASE_URL` must be
 * exported by the caller before this runs.
 */
import { closePool, query } from '../src/db/pool.js';
import { medianReturn } from '../src/services/MarketIndex.js';
import type { Period, TradeBucket } from '../src/services/TradeBuckets.js';
import { buildFeatures, type FeatureRow } from '../src/services/insight/features.js';
import { persistence, type PersistenceSample } from '../src/services/insight/measure.js';
import {
  detect,
  MIN_BUCKETS_ANY,
  TRUST_MIN,
  type Claim,
  type Finding,
  type PricePattern,
} from '../src/services/insight/patterns.js';
import { choose } from '../src/services/insight/select.js';
import { median, trust } from '../src/services/insight/stats.js';
import { createLogger } from '../src/utils/logger.js';

const logger = createLogger('MEASURE');

/** The windows the vendor serves. */
const PERIODS: Period[] = ['1d', '7d', '30d', '1y'];

/** The patterns in the order the table prints them. */
const PATTERNS: PricePattern[] = [
  'history_position',
  'isolated_move',
  'volume_regime',
  'timeline_event',
];

/** The patterns whose claim is a state, and so held to the stricter gate. */
const STATE_PATTERNS: ReadonlySet<PricePattern> = new Set(['history_position']);

/** The gate: a state has to hold 80% of the time, an event 70%. */
const GATE = { state: 0.8, event: 0.7 };

/** Below this many firings a pattern's persistence is noise, not a verdict. */
const MIN_FIRINGS = 20;

/** How many of an item's last buckets one measured day reads. */
const WINDOW_BUCKETS = 40;

/** One day in milliseconds. */
const DAY_MS = 86_400_000;

/** One hour in milliseconds -- the unit the index reads a volume rate in. */
const HOUR_MS = 3_600_000;

/** A `trade_buckets` row as Postgres returns it: numeric columns come back as strings. */
interface BucketRow {
  item_id: number | string;
  bucket_at: Date | string;
  avg: string | number | null;
  low: string | number | null;
  high: string | number | null;
  units: string | number | null;
}

/** What the command line asked for. */
interface Options {
  periods: Period[];
  days: number;
  maxCards: number;
}

/** What one pattern did over the measured days. */
interface PatternStat {
  findings: number;
  samples: PersistenceSample[];
}

/** Everything one period's replay produced. */
interface Measurement {
  period: Period;
  items: number;
  days: Date[];
  itemsPerDay: number[];
  trustedItemDays: number;
  itemDays: number;
  cardsPerDay: number[];
  stats: Map<PricePattern, PatternStat>;
}

/** A command line the tool cannot work with. */
class UsageError extends Error {}

/** The value of a flag, or null when the flag is not there. */
function flagValue(argv: string[], flag: string): string | null {
  const at = argv.indexOf(flag);
  if (at === -1) return null;
  const value = argv[at + 1];
  return value === undefined || value.startsWith('--') ? null : value;
}

/** Whether a string names one of the windows the vendor serves. */
function isPeriod(value: string): value is Period {
  return PERIODS.some((period) => period === value);
}

/** Read the command line. */
function parseArgs(argv: string[]): Options {
  const rawPeriods = (flagValue(argv, '--periods') ?? '30d')
    .split(',')
    .map((period) => period.trim())
    .filter((period) => period !== '');

  const periods: Period[] = [];
  for (const period of rawPeriods) {
    if (!isPeriod(period)) {
      throw new UsageError(`unknown period "${period}": pick from ${PERIODS.join(', ')}`);
    }
    periods.push(period);
  }
  if (periods.length === 0) throw new UsageError('--periods needs at least one period');

  const days = Number(flagValue(argv, '--days') ?? '30');
  if (!Number.isInteger(days) || days < 1) {
    throw new UsageError('--days needs a whole number of days, at least 1');
  }

  const maxCards = Number(flagValue(argv, '--max-cards') ?? '2');
  if (!Number.isInteger(maxCards) || maxCards < 0) {
    throw new UsageError('--max-cards needs a whole number, at least 0');
  }

  return { periods, days, maxCards };
}

/** Convert a stored number to a number, keeping a missing value null. */
function num(value: string | number | null): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/** Turn a stored row into the bucket the analysis reads. */
function toBucket(row: BucketRow, period: Period): TradeBucket {
  return {
    itemId: Number(row.item_id),
    period,
    bucketAt: new Date(row.bucket_at),
    avg: num(row.avg),
    low: num(row.low),
    high: num(row.high),
    units: num(row.units),
    source: 'vendor',
  };
}

/**
 * The period's whole history, one ascending series per item.
 *
 * One statement reads every item at once: the measurement is a replay, not a
 * per-item query, so the database sees a single read whatever the item count.
 */
async function readSeries(period: Period): Promise<Map<number, TradeBucket[]>> {
  const res = await query<BucketRow>(
    `SELECT item_id, bucket_at, avg, low, high, units
       FROM trade_buckets
      WHERE period = $1
      ORDER BY item_id, bucket_at`,
    [period],
  );

  const byItem = new Map<number, TradeBucket[]>();
  for (const row of res.rows) {
    const bucket = toBucket(row, period);
    const series = byItem.get(bucket.itemId);
    if (series) series.push(bucket);
    else byItem.set(bucket.itemId, [bucket]);
  }
  return byItem;
}

/** The UTC calendar day of a moment, as `YYYY-MM-DD`. */
function dayKey(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** An item's last buckets that closed before the day ended. */
function windowOf(series: TradeBucket[], end: number): TradeBucket[] {
  return series.filter((bucket) => bucket.bucketAt.getTime() < end).slice(-WINDOW_BUCKETS);
}

/** The trade averages of a window, in the order they were observed. */
function pricedAvgs(buckets: TradeBucket[]): number[] {
  const avgs: number[] = [];
  for (const bucket of buckets) {
    if (bucket.avg !== null && bucket.avg > 0) avgs.push(bucket.avg);
  }
  return avgs;
}

/** The item's first observed average after the day, or null when the history ends there. */
function nextObservation(series: TradeBucket[], end: number): number | null {
  for (const bucket of series) {
    if (bucket.bucketAt.getTime() < end) continue;
    if (bucket.avg !== null && bucket.avg > 0) return bucket.avg;
  }
  return null;
}

/**
 * What each item contributes to the market index of the day.
 *
 * A return needs two observed buckets; the volume behind the return is the
 * trust `medianReturn` filters on. The last two observed buckets are the
 * window, so a gap stretches the return instead of inventing one.
 */
function marketRows(
  windows: Map<number, TradeBucket[]>,
): Array<{ itemId: number; ret: number | null; trust: number }> {
  const rows: Array<{ itemId: number; ret: number | null; trust: number }> = [];

  for (const [itemId, window] of windows) {
    const observed = window.filter((bucket) => bucket.avg !== null && bucket.avg > 0);
    if (observed.length < 2) continue;

    const older = observed[observed.length - 2];
    const newer = observed[observed.length - 1];
    if (older.avg === null || newer.avg === null || older.avg <= 0 || newer.avg <= 0) continue;

    const hours = (newer.bucketAt.getTime() - older.bucketAt.getTime()) / HOUR_MS;
    if (hours <= 0) continue;

    const unitsPerHour = ((older.units ?? 0) + (newer.units ?? 0)) / hours;
    rows.push({ itemId, ret: newer.avg / older.avg - 1, trust: trust(unitsPerHour) });
  }

  return rows;
}

/** A zeroed stat for every pattern. */
function newStats(): Map<PricePattern, PatternStat> {
  const stats = new Map<PricePattern, PatternStat>();
  for (const pattern of PATTERNS) stats.set(pattern, { findings: 0, samples: [] });
  return stats;
}

/** One day of the replay: the windows read before it and the features they built. */
interface DayPass {
  day: Date;
  end: number;
  windows: Map<number, TradeBucket[]>;
  features: Map<number, FeatureRow>;
}

/** The item's first feature built after this day, or null when the replay ends first. */
function featureAfter(passes: DayPass[], index: number, itemId: number): FeatureRow | null {
  for (let later = index + 1; later < passes.length; later += 1) {
    const feature = passes[later].features.get(itemId);
    if (feature !== undefined) return feature;
  }
  return null;
}

/**
 * What a claim is measured against at its next observation.
 *
 * A price claim is measured against the next price; a move claim against the
 * same move on the next day, because a price and a residual share no scale. A
 * run of days reduces both sides to a direction: the count has nothing to
 * halve, and the claim is that the run went on.
 */
function sampleFor(
  claim: Claim,
  feature: FeatureRow,
  later: FeatureRow | null,
  nextPrice: number | null,
  window: number[],
): PersistenceSample {
  const kind = claim.kind;
  if (kind === 'streak') {
    return {
      kind,
      value: Math.sign(feature.ret ?? 0),
      next: later?.ret == null ? null : Math.sign(later.ret),
      window,
    };
  }
  if (kind === 'isolated')
    return { kind, value: claim.value, next: later?.residual ?? null, window };
  if (kind === 'volume')
    return { kind, value: claim.value, next: later?.unitsPerHour ?? null, window };
  return { kind, value: claim.value, next: nextPrice, window };
}

/**
 * Replay one period's history, one UTC day at a time.
 *
 * The window is the `days` most recent UTC days that hold a bucket, derived from
 * the newest one. Each day reads every item's last buckets that closed before
 * it, replays the market index from those same buckets, and runs the shipped
 * analysis. A second pass measures each claim against the next day that holds a
 * feature for that item, and counts the cards the picker would have posted. A
 * day without an eligible item or without a finding simply contributes nothing.
 */
function measure(
  period: Period,
  byItem: Map<number, TradeBucket[]>,
  days: number,
  maxCards: number,
): Measurement {
  const dayKeys = [
    ...new Set(
      [...byItem.values()].flatMap((series) => series.map((bucket) => dayKey(bucket.bucketAt))),
    ),
  ]
    .sort()
    .slice(-days);
  const measuredDays = dayKeys.map((key) => new Date(`${key}T00:00:00.000Z`));

  const passes: DayPass[] = [];
  for (const day of measuredDays) {
    const end = day.getTime() + DAY_MS;

    const windows = new Map<number, TradeBucket[]>();
    for (const [itemId, series] of byItem) {
      const window = windowOf(series, end);
      if (window.length > 0) windows.set(itemId, window);
    }

    const marketRet = medianReturn(marketRows(windows));
    const features = new Map<number, FeatureRow>();
    for (const [itemId, window] of windows) {
      if (window.length < MIN_BUCKETS_ANY) continue;

      const feature = buildFeatures({
        itemId,
        period,
        asOf: day,
        buckets: window,
        marketRet,
        minBuckets: MIN_BUCKETS_ANY,
      });
      if (feature !== null) features.set(itemId, feature);
    }

    passes.push({ day, end, windows, features });
  }

  const stats = newStats();
  const itemsPerDay: number[] = [];
  const cardsPerDay: number[] = [];
  let itemDays = 0;
  let trustedItemDays = 0;

  for (let index = 0; index < passes.length; index += 1) {
    const pass = passes[index];
    const dayFindings: Finding[] = [];
    let participants = 0;
    let trusted = 0;

    for (const [itemId, feature] of pass.features) {
      participants += 1;
      if (feature.trust >= TRUST_MIN) trusted += 1;

      const claims = detect(feature);
      if (claims.length === 0) continue;

      const window = pass.windows.get(itemId) ?? [];
      const windowAvgs = pricedAvgs(window);
      const nextPrice = nextObservation(byItem.get(itemId) ?? [], pass.end);
      const later = featureAfter(passes, index, itemId);

      for (const claim of claims) {
        // The replay has no volume percentile, so the score is the significance
        // it does have. Only the ranking reaches `choose`, and cards/day is what
        // this measures; the real score changes which item is picked, not how many.
        dayFindings.push({ ...claim, foundAt: pass.day, score: claim.significance });

        const stat = stats.get(claim.pattern);
        if (stat === undefined) continue;
        stat.findings += 1;
        stat.samples.push(sampleFor(claim.claim, feature, later, nextPrice, windowAvgs));
      }
    }

    itemsPerDay.push(participants);
    itemDays += participants;
    trustedItemDays += trusted;
    cardsPerDay.push(choose(dayFindings, maxCards, new Map(), pass.day).length);
  }

  return {
    period,
    items: byItem.size,
    days: measuredDays,
    itemsPerDay,
    trustedItemDays,
    itemDays,
    cardsPerDay,
    stats,
  };
}

/** The gate a pattern is held to, by the shape of its claim. */
function gateOf(pattern: PricePattern): number {
  return STATE_PATTERNS.has(pattern) ? GATE.state : GATE.event;
}

/** A pattern's verdict against its gate, with the number behind it. */
function verdictOf(
  pattern: PricePattern,
  stat: PatternStat,
): { label: string; detail: string; held: number } {
  const gate = gateOf(pattern);
  const held = persistence(stat.samples);

  if (stat.findings < MIN_FIRINGS) {
    return { label: 'too few firings', detail: `${stat.findings} < ${MIN_FIRINGS} firings`, held };
  }

  const passed = held >= gate;
  return {
    label: passed ? 'PASS' : 'FAIL',
    detail: `${held.toFixed(2)} ${passed ? '>=' : '<'} ${gate.toFixed(2)} over ${stat.findings} firings`,
    held,
  };
}

/** A share as a whole percent. */
function pct(share: number): string {
  return `${(share * 100).toFixed(0)}%`;
}

/** Print one period's measurement to stdout, plain text. */
function printMeasurement(measurement: Measurement): void {
  const { period, items, days, itemsPerDay, cardsPerDay, stats } = measurement;
  const dayCount = days.length;
  const totalFindings = [...stats.values()].reduce((sum, stat) => sum + stat.findings, 0);
  const trustedShare =
    measurement.itemDays === 0 ? 0 : measurement.trustedItemDays / measurement.itemDays;

  console.log(
    `${period} · window ${dayKey(days[0])} .. ${dayKey(days[dayCount - 1])} · ` +
      `${dayCount} days · ${items} items with buckets`,
  );
  console.log(
    `items taking part/day  min ${Math.min(...itemsPerDay)} · ` +
      `median ${median(itemsPerDay).toFixed(1)} · max ${Math.max(...itemsPerDay)} · ` +
      `trust >= ${TRUST_MIN} on ${pct(trustedShare)} of item-days`,
  );
  console.log('');
  console.log(
    'pattern'.padEnd(18) +
      'shape'.padEnd(6) +
      'findings'.padStart(9) +
      'firings/day'.padStart(12) +
      'persistence'.padStart(12) +
      'share'.padStart(7) +
      '  gate',
  );
  console.log('-'.repeat(88));

  for (const pattern of PATTERNS) {
    const stat = stats.get(pattern) ?? { findings: 0, samples: [] };
    const shape = STATE_PATTERNS.has(pattern) ? 'state' : 'event';
    const share = totalFindings === 0 ? 0 : stat.findings / totalFindings;
    const { label, held } = verdictOf(pattern, stat);
    const heldText = stat.findings === 0 ? 'n/a' : pct(held);

    console.log(
      pattern.padEnd(18) +
        shape.padEnd(6) +
        String(stat.findings).padStart(9) +
        (stat.findings / dayCount).toFixed(2).padStart(12) +
        heldText.padStart(12) +
        pct(share).padStart(7) +
        `  ${label}`,
    );
  }

  console.log('');
  console.log(
    `cards/day  min ${Math.min(...cardsPerDay)} · median ${median(cardsPerDay)} · ` +
      `max ${Math.max(...cardsPerDay)} · ` +
      `${cardsPerDay.filter((count) => count === 0).length} of ${dayCount} days produced 0 cards`,
  );
  console.log('');
  console.log('GATE:');
  for (const pattern of PATTERNS) {
    const stat = stats.get(pattern) ?? { findings: 0, samples: [] };
    const { label, detail } = verdictOf(pattern, stat);
    console.log(`  ${pattern.padEnd(18)}${label.padEnd(17)}${detail}`);
  }
}

/** Measure the periods the command line names; the exit code says whether it worked. */
async function main(): Promise<number> {
  let options: Options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(
        `${error.message}\nusage: npx tsx scripts/insight-measure.ts --periods 30d [--days 30] [--max-cards 2]`,
      );
      return 2;
    }
    throw error;
  }

  for (const [index, period] of options.periods.entries()) {
    const byItem = await readSeries(period);
    if (index > 0) console.log('');

    if (byItem.size === 0) {
      console.log(`no trade buckets for ${period} in this database`);
      continue;
    }

    printMeasurement(measure(period, byItem, options.days, options.maxCards));
  }

  return 0;
}

/** Run the measurement and leave the exit code to the shell. */
async function run(): Promise<void> {
  let code = 1;
  try {
    code = await main();
  } catch (error) {
    logger.error('the measurement stopped', {
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    try {
      await closePool();
    } catch (error) {
      logger.warn('the database connection did not close cleanly', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  process.exitCode = code;
}

void run();
