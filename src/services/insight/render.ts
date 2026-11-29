/**
 * One finding, one body, two transports.
 *
 * A finding says what the market did; it carries no price, no item name and no
 * window, so the caller builds an `InsightSubject` from `item_features` and the
 * catalogue and hands it in. The body is always three lines: the fact shaped by
 * the claim, the evidence behind it, and the provenance footer. The public card
 * and the DM both carry that same text, so a reader cannot see one without the
 * other saying the same thing.
 *
 * The module is pure: no clock, no database, no network. Every number it prints
 * is one the subject already carries, so no line invents a share or a window.
 */
import { EmbedBuilder } from 'discord.js';

import { COLORS, brandAuthor, formatUtcDayMonth } from '../../ui/theme.js';
import type { Period } from '../TradeBuckets.js';
import type { Claim, Finding } from './patterns.js';

/**
 * What the renderer may print about the item a finding is about.
 *
 * `rangePos` and `pctRank` are optional because a caller that only has the
 * eight fields the plan lists can still render every line; without them the
 * range and percentile shares are left out rather than invented.
 */
export interface InsightSubject {
  name: string;
  period: Period;
  buckets: number;
  windowDays: number;
  price: number | null;
  ret: number | null;
  multiple: number | null;
  unitsPerHour: number | null;
  /** Where the price sits in its own window, 0 at the low and 1 at the high. */
  rangePos?: number | null;
  /** Share of the window at or below the price. */
  pctRank?: number | null;
}

/** Gold and counts, grouped the way the game writes them: `1,234.5`. */
const NUMBER = new Intl.NumberFormat('en-GB');

/** A multiple the reader reads as a multiple, not a division: `2.4`. */
const MULTIPLE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });

/** Hours in a day, to turn an hourly rate into the daily rate line 2 prints. */
const HOURS_PER_DAY = 24;

/** Days in a week, to read a weekly window as weeks instead of days. */
const DAYS_PER_WEEK = 7;

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
] as const;

/** `six days`, because the volume baseline reads as prose, not a figure. */
function numberWord(value: number): string {
  const rounded = Math.round(value);
  return rounded >= 0 && rounded < NUMBER_WORDS.length ? NUMBER_WORDS[rounded] : String(rounded);
}

/**
 * A gold amount: `48g`, `1,234.5g`, never `0 g`.
 *
 * A trade average is a mean of whole-price trades, so it is often fractional;
 * `formatMoney` rounds by design because it formats a price a player can type,
 * and the plan pins the fraction (`1,234.5g`). This path keeps it.
 */
function gold(value: number): string {
  return NUMBER.format(value) + 'g';
}

/** `1 day`, `37 days`: the window in its own unit, never a bare number. */
function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * The window in the unit its buckets are actually measured in.
 *
 * A `1y` window is thirteen weekly buckets, so it reads as twelve weeks rather
 * than as 84 days that could be mistaken for daily points (Review Focus 4).
 */
function windowUnit(subject: InsightSubject): {
  count: number;
  one: 'day' | 'week';
  many: 'days' | 'weeks';
} {
  if (subject.period === '1y') {
    return { count: Math.round(subject.windowDays / DAYS_PER_WEEK), one: 'week', many: 'weeks' };
  }
  return { count: Math.round(subject.windowDays), one: 'day', many: 'days' };
}

/** A share of a range or a history, rounded to a whole percent. */
function percent(share: number): number {
  return Math.round(share * 100);
}

/** The direction of the last move, as the past tense an event is written in. */
function direction(ret: number | null): 'rose' | 'fell' | 'moved' {
  if (ret === null || ret === 0) return 'moved';
  return ret > 0 ? 'rose' : 'fell';
}

/**
 * The weekly-bucket note.
 *
 * A `1y` window is thirteen weekly buckets, so the copy says weekly and never
 * claims the daily unit the buckets do not have (Review Focus 4).
 */
function bucketUnit(period: Period): string {
  return period === '1y' ? ' · weekly buckets' : '';
}

/** Line 1: the fact, shaped by the claim. A state leads with its duration, an event with its move. */
function headline(finding: Finding, subject: InsightSubject): string {
  const { kind } = finding.claim;
  const name = subject.name;
  const { count, one, many } = windowUnit(subject);
  const price = subject.price === null ? null : gold(subject.price);

  switch (kind) {
    case 'range_low':
      return `Lowest in ${countLabel(count, one, many)} · ${name}`;
    case 'range_high':
      return `Highest in ${countLabel(count, one, many)} · ${name}`;
    case 'percentile':
      return `Lowest 10% in ${countLabel(count, one, many)} · ${name}`;
    case 'new_low':
      return price === null
        ? `Trade average reached its ${count}-${one} low · ${name}`
        : `Trade average reached its ${count}-${one} low of ${price} · ${name}`;
    case 'new_high':
      return price === null
        ? `Trade average reached its ${count}-${one} high · ${name}`
        : `Trade average reached its ${count}-${one} high of ${price} · ${name}`;
    case 'streak': {
      const run = Math.abs(Math.round(finding.claim.value));
      const verb = finding.claim.value < 0 ? 'fell' : 'rose';
      const tail = `${verb} ${countLabel(run, one, many)} in a row`;
      return price === null
        ? `Trade average ${tail} · ${name}`
        : `Trade average ${tail} to ${price} · ${name}`;
    }
    case 'isolated':
    case 'volume': {
      const verb = direction(subject.ret);
      return price === null
        ? `Trade average ${verb} · ${name}`
        : `Trade average ${verb} to ${price} · ${name}`;
    }
  }
}

/** The share of the window's range the price sits above, or null when it is unknown. */
function rangeShare(subject: InsightSubject): string | null {
  if (subject.rangePos === null || subject.rangePos === undefined) return null;
  const { count, one } = windowUnit(subject);
  return `${percent(subject.rangePos)}% of its ${count}-${one} range`;
}

/**
 * Whether the headline already printed the price.
 *
 * Every event headline ends in `… to 48g`, so repeating the price on the line
 * below it reads as two facts. The state headlines carry no price at all, and
 * the line below is where the reader first meets it.
 */
function headlineCarriesPrice(kind: Claim['kind']): boolean {
  return kind !== 'range_low' && kind !== 'range_high' && kind !== 'percentile';
}

/**
 * Line 2: the evidence behind the fact -- the price and its date, then the
 * share or multiple, or the volume baseline an event was measured against.
 */
function evidence(finding: Finding, subject: InsightSubject): string {
  const { kind } = finding.claim;
  const date = formatUtcDayMonth(finding.foundAt);
  const { count, one, many } = windowUnit(subject);

  if (kind === 'volume') {
    const rate =
      subject.unitsPerHour === null
        ? null
        : `${NUMBER.format(subject.unitsPerHour * HOURS_PER_DAY)} a day`;
    const span = `over the previous ${numberWord(count)} ${count === 1 ? one : many}`;
    return (
      [rate, span].filter((part): part is string => part !== null).join(' ') +
      bucketUnit(subject.period)
    );
  }

  const parts: string[] = [];
  if (subject.price !== null && !headlineCarriesPrice(kind)) parts.push(gold(subject.price));
  parts.push(date);

  if (kind === 'percentile') {
    if (subject.pctRank !== null && subject.pctRank !== undefined) {
      parts.push(`${percent(1 - subject.pctRank)}% of its ${count}-${one} prices were higher`);
    }
  } else if (kind === 'isolated') {
    if (subject.multiple !== null)
      parts.push(`${MULTIPLE.format(subject.multiple)}× its usual move`);
  } else {
    const share = rangeShare(subject);
    if (share !== null) parts.push(share);
  }

  return parts.join(' · ') + bucketUnit(subject.period);
}

/** Line 3: provenance only -- the window, its buckets, and the method. */
function footer(subject: InsightSubject): string {
  return `${Math.round(subject.windowDays)}d window · ${Math.round(subject.buckets)} buckets · method v2`;
}

/** The three body lines, so both transports share one construction. */
function bodyLines(
  finding: Finding,
  subject: InsightSubject,
): {
  fact: string;
  evidence: string;
  footer: string;
} {
  return {
    fact: headline(finding, subject),
    evidence: evidence(finding, subject),
    footer: footer(subject),
  };
}

/** The finding as three lines: the fact, its evidence, and the method footer. */
export function renderBody(finding: Finding, subject: InsightSubject): string {
  const lines = bodyLines(finding, subject);
  return [lines.fact, lines.evidence, lines.footer].join('\n');
}

/** The finding as one public embed: the fact and its evidence, the footer as provenance. */
export function renderPublic(
  finding: Finding,
  subject: InsightSubject,
): { embeds: EmbedBuilder[] } {
  const lines = bodyLines(finding, subject);

  const embed = new EmbedBuilder()
    .setColor(COLORS.brand)
    .setAuthor(brandAuthor(null))
    .setTitle(`Market Insights — ${formatUtcDayMonth(finding.foundAt)}`)
    .setDescription(`${lines.fact}\n${lines.evidence}`)
    .setFooter({ text: lines.footer });

  return { embeds: [embed] };
}

/** The finding as a DM: the same body text, with no embed chrome. */
export function renderDm(finding: Finding, subject: InsightSubject): { content: string } {
  return { content: renderBody(finding, subject) };
}
