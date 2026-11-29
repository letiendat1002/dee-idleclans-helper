/**
 * Measure the four price patterns against the real trade history, before anything posts.
 *
 * A dev-only tool, run from the repo root with the dev database exported:
 *
 *   npx tsx scripts/insight-measure.ts --periods 30d [--days 30] [--max-cards 2] [--extreme 0.10,0.05]
 *
 * It replays one UTC day at a time -- `buildFeatures`, `detect` and `choose`
 * exactly as the daily job would -- and prints what the thresholds would have
 * produced: firings per day, what each claim left behind at the observations
 * after it, and how many cards a day the cap would post, each held to the gate
 * (a state claim 0.80, an event claim 0.70, and no verdict below 20 firings).
 *
 * The `--extreme` sweep reads the same history at several bars of the same
 * claim. The features are built once and replayed per bar, so a sweep of any
 * number of bars costs one database read. The bars are the ones a claim is
 * read against; the other bars of the shipped detector stay where they are.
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
import {
  heldAt,
  persistence,
  reversion,
  retention,
  type PersistenceSample,
} from '../src/services/insight/measure.js';
import {
  detect,
  DEFAULT_THRESHOLDS,
  MIN_BUCKETS_ANY,
  TRUST_MIN,
  type Claim,
  type Finding,
  type PricePattern,
  type Thresholds,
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

/** How many observations after a finding the sweep reads. */
const LATER_OBSERVATIONS = 7;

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
  extremes: number[];
}

/** What one pattern did at one set of bars. */
interface PatternStat {
  findings: number;
  samples: PersistenceSample[];
  held: Array<Array<boolean | null>>;
  retentions: number[];
  reversions: number[];
}

/** One bar's reading of the whole replay. */
interface ThresholdStat {
  stats: Map<PricePattern, PatternStat>;
  cardsPerDay: number[];
}

/** One day of the replay: the windows read before it and the features they built. */
interface DayPass {
  day: Date;
  end: number;
  windows: Map<number, TradeBucket[]>;
  features: Map<number, FeatureRow>;
}

/** The whole history, replayed once: the days, the features and the item-days. */
interface Replay {
  period: Period;
  items: number;
  days: Date[];
  passes: DayPass[];
  itemsPerDay: number[];
  itemDays: number;
  trustedItemDays: number;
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

  const rawExtremes = (flagValue(argv, '--extreme') ?? '0.10')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');

  const extremes: number[] = [];
  for (const raw of rawExtremes) {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || value >= 1) {
      throw new UsageError(`--extreme needs a share between 0 and 1, not "${raw}"`);
    }
    extremes.push(value);
  }
  if (extremes.length === 0) throw new UsageError('--extreme needs at least one share');

  return { periods, days, maxCards, extremes };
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
  for (const pattern of PATTERNS) {
    stats.set(pattern, { findings: 0, samples: [], held: [], retentions: [], reversions: [] });
  }
  return stats;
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
 * The item's features at the days after a finding, up to `count` of them.
 *
 * A day the item holds no feature on answers null: the observation does not
 * exist, and an observation that has not happened yet is not evidence against
 * the claim that was made on the day before it.
 */
function laterFeatures(
  passes: DayPass[],
  index: number,
  itemId: number,
  count: number,
): Array<FeatureRow | null> {
  const later: Array<FeatureRow | null> = [];
  for (let step = 1; step <= count; step += 1) {
    const pass = passes[index + step];
    later.push(pass === undefined ? null : (pass.features.get(itemId) ?? null));
  }
  return later;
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
 * The quantity a claim is about, at one observation.
 *
 * A price claim is read on the price, an isolated move on the residual, a
 * volume regime on the rate, and a run of moves on the direction it points --
 * the same quantity its own kind is measured on.
 */
function quantityOf(kind: Claim['kind'], feature: FeatureRow): number | null {
  if (kind === 'isolated') return feature.residual;
  if (kind === 'volume') return feature.unitsPerHour;
  if (kind === 'streak') return feature.ret === null ? null : Math.sign(feature.ret);
  return feature.price;
}

/**
 * The value a claim is held against.
 *
 * A run of moves is a count and not a magnitude, so it is held against the
 * direction it points -- the same rule the gate reads it by.
 */
function claimValueOf(claim: Claim, feature: FeatureRow): number {
  if (claim.kind === 'streak') return feature.ret === null ? 0 : Math.sign(feature.ret);
  return claim.value;
}

/**
 * Replay one period's history, one UTC day at a time.
 *
 * The window is the `days` most recent UTC days that hold a bucket, derived from
 * the newest one. Each day reads every item's last buckets that closed before
 * it, replays the market index from those same buckets, and runs the shipped
 * analysis. The features do not depend on the bars a claim is read against, so
 * they are built once here and replayed per bar afterwards.
 */
function buildReplay(period: Period, byItem: Map<number, TradeBucket[]>, days: number): Replay {
  const dayKeys = [
    ...new Set(
      [...byItem.values()].flatMap((series) => series.map((bucket) => dayKey(bucket.bucketAt))),
    ),
  ]
    .sort()
    .slice(-days);
  const measuredDays = dayKeys.map((key) => new Date(`${key}T00:00:00.000Z`));

  const passes: DayPass[] = [];
  const itemsPerDay: number[] = [];
  let itemDays = 0;
  let trustedItemDays = 0;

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

    let participants = 0;
    let trusted = 0;
    for (const feature of features.values()) {
      participants += 1;
      if (feature.trust >= TRUST_MIN) trusted += 1;
    }
    itemsPerDay.push(participants);
    itemDays += participants;
    trustedItemDays += trusted;
  }

  return {
    period,
    items: byItem.size,
    days: measuredDays,
    passes,
    itemsPerDay,
    itemDays,
    trustedItemDays,
  };
}

/**
 * Read the replay at one set of bars.
 *
 * Every finding carries the observations after it, the window it was made
 * about, the price before the move and the price the claim is about, so the
 * readings that ask "did it hold", "how much of it survived" and "how much of
 * it was given back" are all read from the same replay.
 */
function measureThreshold(
  replay: Replay,
  byItem: Map<number, TradeBucket[]>,
  thresholds: Thresholds,
  maxCards: number,
): ThresholdStat {
  const stats = newStats();
  const cardsPerDay: number[] = [];

  for (let index = 0; index < replay.passes.length; index += 1) {
    const pass = replay.passes[index];
    const dayFindings: Finding[] = [];

    for (const [itemId, feature] of pass.features) {
      const claims = detect(feature, thresholds);
      if (claims.length === 0) continue;

      const window = pass.windows.get(itemId) ?? [];
      const windowAvgs = pricedAvgs(window);
      const nextPrice = nextObservation(byItem.get(itemId) ?? [], pass.end);
      const later = featureAfter(replay.passes, index, itemId);
      const after = laterFeatures(replay.passes, index, itemId, LATER_OBSERVATIONS);

      // The price the claim is about is the price of the day it was made on;
      // the price before the move is the one before it.
      const claimPrice = windowAvgs.length > 0 ? windowAvgs[windowAvgs.length - 1] : null;
      const before = windowAvgs.length > 1 ? windowAvgs[windowAvgs.length - 2] : null;

      for (const claim of claims) {
        // The replay has no volume percentile, so the score is the significance
        // it does have. Only the ranking reaches `choose`, and cards/day is what
        // this measures; the real score changes which item is picked, not how many.
        dayFindings.push({ ...claim, foundAt: pass.day, score: claim.significance });

        const stat = stats.get(claim.pattern);
        if (stat === undefined) continue;
        stat.findings += 1;
        stat.samples.push(sampleFor(claim.claim, feature, later, nextPrice, windowAvgs));

        const laterValues = after.map((entry) =>
          entry === null ? null : quantityOf(claim.claim.kind, entry),
        );
        stat.held.push(
          heldAt(claim.claim.kind, claimValueOf(claim.claim, feature), laterValues, windowAvgs),
        );

        // A run of moves is a count of moves, not a size a later observation
        // can be compared with, so it takes no part in the retention.
        if (claim.claim.kind !== 'streak') {
          const kept = retention(claim.claim.value, laterValues[0] ?? null);
          if (kept !== null) stat.retentions.push(kept);
        }

        const gave =
          before === null || claimPrice === null
            ? null
            : reversion(before, claimPrice, after[2]?.price ?? null);
        if (gave !== null) stat.reversions.push(gave);
      }
    }

    cardsPerDay.push(choose(dayFindings, maxCards, new Map(), pass.day).length);
  }

  return { stats, cardsPerDay };
}

/** The gate a pattern is held to, by the shape of its claim. */
function gateOf(pattern: PricePattern): number {
  return STATE_PATTERNS.has(pattern) ? GATE.state : GATE.event;
}

/** A pattern's verdict against its gate, as the cell of the table reads it. */
function gateCell(pattern: PricePattern, stat: PatternStat): string {
  if (stat.findings < MIN_FIRINGS) {
    return `too few firings (${stat.findings}<${MIN_FIRINGS})`;
  }

  const gate = gateOf(pattern);
  const held = persistence(stat.samples);
  const passed = held >= gate;
  return `${passed ? 'PASS' : 'FAIL'} (${held.toFixed(2)}${passed ? '>=' : '<'}${gate.toFixed(2)})`;
}

/** A share as a whole percent. */
function pct(share: number): string {
  return `${(share * 100).toFixed(0)}%`;
}

/** The share of the findings that held at the n-th observation, and how many were read. */
function heldShare(
  held: Array<Array<boolean | null>>,
  step: number,
): { share: number | null; count: number } {
  let heldCount = 0;
  let counted = 0;

  for (const entry of held) {
    const value = entry[step];
    if (value === null || value === undefined) continue;
    counted += 1;
    if (value) heldCount += 1;
  }

  return { share: counted === 0 ? null : heldCount / counted, count: counted };
}

/** A number, or the word that says there is none. */
function num2(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(2);
}

/** The largest of a series, or zero when there is none. */
function maxOf(values: number[]): number {
  return values.length === 0 ? 0 : Math.max(...values);
}

/** A share, or the word that says there is none. */
function shareText(share: number | null): string {
  return share === null ? 'n/a' : pct(share);
}

/** Print one bar's reading of the replay, plain text. */
function printThreshold(
  replay: Replay,
  stat: ThresholdStat,
  extreme: number,
  measurableDays: number,
): void {
  const meanItems = measurableDays === 0 ? 0 : replay.itemDays / measurableDays;
  const history = stat.stats.get('history_position');
  const historyFires = measurableDays === 0 ? 0 : (history?.findings ?? 0) / measurableDays;

  console.log(`extreme ${extreme.toFixed(2)} · history_position ${historyFires.toFixed(1)} f/day`);
  console.log(
    `  cards/day median ${median(stat.cardsPerDay)} · max ${maxOf(stat.cardsPerDay)} · ` +
      `${stat.cardsPerDay.filter((count) => count === 0).length} of ${replay.days.length} days produced 0 cards`,
  );
  console.log('');

  console.log(
    'pattern'.padEnd(18) +
      'fires/day'.padStart(11) +
      'fires/item/month'.padStart(17) +
      'held@1'.padStart(8) +
      'held@3'.padStart(8) +
      'held@7'.padStart(8) +
      'lift@1'.padStart(9) +
      'median retention'.padStart(17) +
      'median reversion@3'.padStart(19) +
      '  gate',
  );
  console.log('-'.repeat(112));

  for (const pattern of PATTERNS) {
    const patternStat = stat.stats.get(pattern) ?? {
      findings: 0,
      samples: [],
      held: [],
      retentions: [],
      reversions: [],
    };

    const fires = measurableDays === 0 ? 0 : patternStat.findings / measurableDays;
    const perItemMonth = meanItems === 0 ? 0 : (fires / meanItems) * 30;
    const at1 = heldShare(patternStat.held, 0);
    const at3 = heldShare(patternStat.held, 2);
    const at7 = heldShare(patternStat.held, 6);
    const baseRate = replay.itemDays === 0 ? 0 : patternStat.findings / replay.itemDays;
    const lift = at1.share === null || baseRate === 0 ? null : at1.share / baseRate;

    console.log(
      pattern.padEnd(18) +
        fires.toFixed(2).padStart(11) +
        perItemMonth.toFixed(2).padStart(17) +
        shareText(at1.share).padStart(8) +
        shareText(at3.share).padStart(8) +
        shareText(at7.share).padStart(8) +
        (lift === null ? 'n/a' : `${lift.toFixed(2)}x`).padStart(9) +
        num2(patternStat.retentions.length === 0 ? null : median(patternStat.retentions)).padStart(
          17,
        ) +
        num2(patternStat.reversions.length === 0 ? null : median(patternStat.reversions)).padStart(
          19,
        ) +
        `  ${gateCell(pattern, patternStat)}`,
    );
  }

  console.log('');
  console.log('  observations behind the readings');
  console.log(
    '  pattern'.padEnd(20) +
      'held@1'.padStart(8) +
      'held@3'.padStart(8) +
      'held@7'.padStart(8) +
      'retention'.padStart(11) +
      'reversion@3'.padStart(12) +
      'base rate'.padStart(11) +
      'firings'.padStart(9),
  );

  for (const pattern of PATTERNS) {
    const patternStat = stat.stats.get(pattern) ?? {
      findings: 0,
      samples: [],
      held: [],
      retentions: [],
      reversions: [],
    };

    const at1 = heldShare(patternStat.held, 0);
    const at3 = heldShare(patternStat.held, 2);
    const at7 = heldShare(patternStat.held, 6);
    const baseRate = replay.itemDays === 0 ? 0 : patternStat.findings / replay.itemDays;

    console.log(
      `  ${pattern}`.padEnd(20) +
        String(at1.count).padStart(8) +
        String(at3.count).padStart(8) +
        String(at7.count).padStart(8) +
        String(patternStat.retentions.length).padStart(11) +
        String(patternStat.reversions.length).padStart(12) +
        `${(baseRate * 100).toFixed(2)}%`.padStart(11) +
        String(patternStat.findings).padStart(9),
    );
  }

  console.log('');
}

/** Print one period's measurement to stdout, plain text. */
function printReplay(replay: Replay): void {
  const { period, items, days, itemsPerDay } = replay;
  const dayCount = days.length;
  const trustedShare = replay.itemDays === 0 ? 0 : replay.trustedItemDays / replay.itemDays;
  const measurableDays = itemsPerDay.filter((count) => count > 0).length;

  console.log(
    `${period} · window ${dayKey(days[0])} .. ${dayKey(days[dayCount - 1])} · ` +
      `${dayCount} days · ${items} items with buckets`,
  );
  console.log(
    `items taking part/day  min ${Math.min(...itemsPerDay)} · ` +
      `median ${median(itemsPerDay).toFixed(1)} · max ${Math.max(...itemsPerDay)} · ` +
      `mean ${(dayCount === 0 ? 0 : replay.itemDays / dayCount).toFixed(1)} · ` +
      `trust >= ${TRUST_MIN} on ${pct(trustedShare)} of item-days`,
  );
  console.log(
    `measurable  ${measurableDays} of ${dayCount} days held a feature · ` +
      `${replay.itemDays} eligible item-days · ` +
      `${(measurableDays === 0 ? 0 : replay.itemDays / measurableDays).toFixed(1)} items took part per measurable day`,
  );
  console.log('');
}

/** Measure the periods the command line names; the exit code says whether it worked. */
async function main(): Promise<number> {
  let options: Options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(
        `${error.message}\nusage: npx tsx scripts/insight-measure.ts --periods 30d ` +
          `[--days 30] [--max-cards 2] [--extreme 0.10,0.05]`,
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

    const replay = buildReplay(period, byItem, options.days);
    printReplay(replay);

    const measurableDays = replay.itemsPerDay.filter((count) => count > 0).length;
    for (const extreme of options.extremes) {
      const thresholds: Thresholds = { ...DEFAULT_THRESHOLDS, extreme };
      printThreshold(
        replay,
        measureThreshold(replay, byItem, thresholds, options.maxCards),
        extreme,
        measurableDays,
      );
    }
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
