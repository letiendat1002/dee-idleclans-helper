/**
 * The claims one day's features make.
 *
 * A feature row says what an item's history looks like; this module turns those
 * rows into the claims a card may make and gives every claim the score the
 * picker ranks by. It is pure: no clock, no database, no network. The rows it
 * reads are the ones the feature build stored or the ones a caller built in
 * memory -- the claims are the same either way.
 */
import type { Period } from '../TradeBuckets.js';
import type { FeatureRow } from './features.js';
import { detect, type Finding } from './patterns.js';
import { score } from './select.js';
import type { InsightSubject } from './render.js';

/**
 * The window a card may claim about.
 *
 * The daily window is the one that carries claims: the weekly window holds
 * fewer buckets than a claim needs (`MIN_BUCKETS_ANY`), so it never reaches
 * one.
 */
export const PERIODS: Period[] = ['30d'];

/** One item's features, with the name the card prints. */
export interface ScannedItem {
  feature: FeatureRow;
  name: string;
}

/** A claim, with the numbers the renderer prints about the item it is about. */
export interface ScannedFinding extends Finding {
  subject: InsightSubject;
}

/** The UTC calendar day of a date, as `YYYY-MM-DD`. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * The last UTC day that has finished.
 *
 * Today is never complete, so the newest day whose numbers are all in is
 * yesterday. A card may only claim about that day: a day still running would
 * let a price move look like a fact.
 */
export function lastCompletedDay(now: Date): Date {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  day.setUTCDate(day.getUTCDate() - 1);
  return day;
}

/**
 * The share of the scanned items that trade less than this one.
 *
 * A heavily traded item is the one a reader cares about, so the weight of a
 * claim grows with the volume behind it. An item without a rate cannot be
 * ranked against the others and carries no weight at all.
 */
function volumePercentile(items: ScannedItem[], item: ScannedItem): number {
  const rate = item.feature.unitsPerHour;
  if (rate === null) return 0;

  let ranked = 0;
  let below = 0;
  for (const other of items) {
    const otherRate = other.feature.unitsPerHour;
    if (otherRate === null) continue;
    ranked += 1;
    if (otherRate <= rate) below += 1;
  }

  return ranked === 0 ? 0 : below / ranked;
}

/** The numbers the renderer prints about the item a claim is about. */
function subjectOf(item: ScannedItem): InsightSubject {
  const feature = item.feature;
  return {
    name: item.name,
    period: feature.period,
    buckets: feature.buckets,
    windowDays: Math.round(feature.spanDays),
    price: feature.price,
    ret: feature.ret,
    multiple: feature.multiple,
    unitsPerHour: feature.unitsPerHour,
    rangePos: feature.rangePos,
    pctRank: feature.pctRank,
  };
}

/**
 * The claims the scanned features make, with the score the picker ranks by.
 *
 * Every row is read on its own: a row that carries no claim contributes
 * nothing, and a row that carries several contributes each of them. The score
 * weighs the significance of the claim against the volume of the item. The
 * dampening of the picker stays out: the queue holds one finding per item and
 * pattern, so a claim cannot fire often enough for it to bite.
 */
export function findingsOf(items: ScannedItem[]): ScannedFinding[] {
  const findings: ScannedFinding[] = [];

  for (const item of items) {
    const percentile = volumePercentile(items, item);
    const subject = subjectOf(item);

    for (const detection of detect(item.feature)) {
      findings.push({
        itemId: detection.itemId,
        pattern: detection.pattern,
        significance: detection.significance,
        claim: detection.claim,
        foundAt: item.feature.asOf,
        score: score({
          significance: detection.significance,
          volumePercentile: percentile,
          firingsPerDay: 0,
        }),
        subject,
      });
    }
  }

  return findings;
}
