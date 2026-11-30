/**
 * The `insights` queue: the price claims of a day, and the delivery of them.
 *
 * The producer reads the features of the last completed day and queues the
 * claims those features make; the consumer hands the queued claims to the
 * channels that want them and records what each channel received. The producer
 * never posts and the consumer never computes, so a Discord outage cannot lose
 * a claim and a database outage cannot break a post.
 *
 * Every claim is a fact about a trade average: an ask never enters it
 * (`docs/CONVENTIONS.md` §2.2), and the numbers the card prints are stored with
 * the claim, so a card can always be checked against the data it came from.
 */
import { query } from '../db/pool.js';
import {
  findingsOf,
  lastCompletedDay,
  utcDay,
  PERIODS,
  type ScannedFinding,
  type ScannedItem,
} from './insight/scan.js';
import type { FeatureRow } from './insight/features.js';
import { LEVEL_PATTERNS } from './insight/measure.js';
import type { Claim, PricePattern } from './insight/patterns.js';
import type { InsightSubject } from './insight/render.js';
import type { Period } from './TradeBuckets.js';

/**
 * How long a claim may not repeat, by the shape of the claim.
 *
 * A state that keeps being true may repeat after three days, a one-off move
 * only after a day. The picker holds a claim to the same two windows
 * (`insight/select.ts`); these are the windows the queue holds a claim back
 * for, so a claim that was already posted is not queued again while it is
 * still fresh.
 */
const STATE_COOLDOWN_MS = 72 * 3_600_000;
const EVENT_COOLDOWN_MS = 24 * 3_600_000;

/** A queued claim that never earned a slot in a day is not news any more. */
const QUEUE_TTL = '24 hours';

/**
 * The claim about a level fact, and the claim about a one-off move.
 *
 * A level fact is one the measurement showed can still be true three days
 * later (`LEVEL_PATTERNS`, `docs/MARKET-INSIGHTS.md`), so it waits the long
 * window; a move is news for a day.
 */
export function cooldownMs(pattern: PricePattern): number {
  return LEVEL_PATTERNS.has(pattern) ? STATE_COOLDOWN_MS : EVENT_COOLDOWN_MS;
}

/** What a queued row carries: the numbers the renderer prints and the claim it makes. */
interface InsightBody {
  subject: InsightSubject;
  claim: Claim;
  significance: number;
}

/** A queued claim with its row id. */
export interface QueuedInsight extends ScannedFinding {
  id: string;
}

/** A row of `item_features` as Postgres returns it: numeric columns come back as strings. */
interface FeatureDbRow {
  item_id: string | number;
  period: string;
  as_of: Date | string;
  buckets: string | number;
  price: string | number | null;
  pct_rank: string | number | null;
  range_pos: string | number | null;
  robust_z: string | number | null;
  ret: string | number | null;
  beta: string | number | null;
  residual: string | number | null;
  fluctuation: string | number | null;
  multiple: string | number | null;
  units_per_hour: string | number | null;
  volume_ratio: string | number | null;
  scale: string | number | null;
  span_days: string | number | null;
  trust: string | number;
  events: EventsBody | string;
  name: string;
}

/** The `events` column: the extremes of the window and the run of moves. */
interface EventsBody {
  low: { value: number; at: string } | null;
  high: { value: number; at: string } | null;
  streak: number;
}

/** A queued row as Postgres returns it. */
interface QueuedRow {
  id: string | number;
  item_id: string | number;
  pattern: string;
  score: string | number;
  body: InsightBody | string;
  fired_at: Date | string;
}

/** Numbers arrive as strings from pg for numeric columns. */
function num(value: string | number | null | undefined): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/** The events of a row, whether Postgres handed them over as an object or as text. */
function toEvents(raw: EventsBody | string): EventsBody {
  return typeof raw === 'string' ? (JSON.parse(raw) as EventsBody) : raw;
}

/** One extreme of the window, with the day it was reached. */
function toExtreme(raw: { value: number; at: string } | null): { value: number; at: Date } | null {
  if (raw === null) return null;
  return { value: Number(raw.value), at: new Date(raw.at) };
}

/** Turn a stored row into the features the patterns read. */
function toFeature(row: FeatureDbRow): FeatureRow {
  const events = toEvents(row.events);

  return {
    itemId: Number(row.item_id),
    period: row.period as Period,
    asOf: new Date(row.as_of as string | Date),
    buckets: Number(row.buckets),
    price: num(row.price),
    pctRank: num(row.pct_rank),
    rangePos: num(row.range_pos),
    robustZ: num(row.robust_z),
    ret: num(row.ret),
    beta: num(row.beta),
    residual: num(row.residual),
    fluctuation: num(row.fluctuation),
    multiple: num(row.multiple),
    unitsPerHour: num(row.units_per_hour),
    volumeRatio: num(row.volume_ratio),
    scale: num(row.scale) ?? 0,
    spanDays: num(row.span_days) ?? 0,
    trust: Number(row.trust),
    events: {
      low: toExtreme(events.low),
      high: toExtreme(events.high),
      streak: Number(events.streak),
    },
    methodVersion: 'v2',
  };
}

/** Turn a queued row into the claim the renderer prints. */
function toQueued(row: QueuedRow): QueuedInsight {
  const body = typeof row.body === 'string' ? (JSON.parse(row.body) as InsightBody) : row.body;

  return {
    id: String(row.id),
    itemId: Number(row.item_id),
    pattern: row.pattern as PricePattern,
    significance: body.significance,
    claim: body.claim,
    foundAt: new Date(row.fired_at as string | Date),
    score: Number(row.score),
    subject: body.subject,
  };
}

/** The first moment of the UTC day a moment falls on. */
function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export class InsightStore {
  /** The newest day this process has already queued, so a tick does not queue it twice. */
  private static scannedDay: string | null = null;

  /**
   * Queue the claims the features of the last completed day make.
   *
   * The day is the newest one whose numbers are all in: today is still
   * running, so a claim about it would describe a market in motion. A day
   * this process already queued is skipped -- the queue holds one claim per
   * item and pattern, so a second pass would find nothing to add.
   *
   * Returns `{ scanned: false }` when the day was already queued.
   */
  static async produce(now = new Date()): Promise<{ scanned: boolean; queued: number }> {
    const asOf = lastCompletedDay(now);
    const day = utcDay(asOf);
    if (InsightStore.scannedDay === day) return { scanned: false, queued: 0 };
    InsightStore.scannedDay = day;

    const findings = await InsightStore.scan(asOf);

    let queued = 0;
    for (const finding of findings) {
      if (await InsightStore.insert(finding, now)) queued += 1;
    }

    return { scanned: true, queued };
  }

  /**
   * The claims the features of a day make, without queueing any of them.
   *
   * This is the read-only half of `produce`: the preview runs it to show what
   * the channel would post, and it writes nothing.
   */
  static async scan(asOf: Date): Promise<ScannedFinding[]> {
    const items = await InsightStore.featuresFor(asOf);
    if (items.length === 0) return [];
    return findingsOf(items);
  }

  /**
   * The features of one day, with the name of every item they belong to.
   *
   * Only the periods a card may claim about are read. A weekly row carries a
   * window and a span of its own, so a claim built from it describes a series
   * the daily queue never saw.
   */
  private static async featuresFor(
    asOf: Date,
    periods: Period[] = PERIODS,
  ): Promise<ScannedItem[]> {
    const res = await query<FeatureDbRow>(
      `SELECT f.item_id, f.period, f.as_of, f.buckets, f.price, f.pct_rank, f.range_pos,
              f.robust_z, f.ret, f.beta, f.residual, f.fluctuation, f.multiple,
              f.units_per_hour, f.volume_ratio, f.scale, f.span_days, f.trust, f.events,
              i.name
       FROM item_features f
       JOIN items i ON i.item_id = f.item_id
       WHERE f.as_of = $1 AND f.method_version = 'v2' AND f.period = ANY($2::text[])
       ORDER BY f.item_id, f.period`,
      [utcDay(asOf), periods],
    );

    return res.rows.map((row) => ({ feature: toFeature(row), name: row.name }));
  }

  /**
   * Whether the features of one day are stored.
   *
   * The day counts as built when it holds a row of a period a card may claim
   * about: a day that only holds the weekly window has no daily row to read,
   * so the queue would find nothing where the day is really missing.
   */
  static async hasFeatureDay(asOf: Date, periods: Period[] = PERIODS): Promise<boolean> {
    const res = await query<{ day: string }>(
      `SELECT 1 AS day FROM item_features
       WHERE as_of = $1 AND method_version = 'v2' AND period = ANY($2::text[]) LIMIT 1`,
      [utcDay(asOf), periods],
    );
    return res.rows.length > 0;
  }

  /**
   * Queue one claim unless the item is still cooling down for this pattern.
   *
   * The partial unique index keeps one pending row per item and pattern, and
   * the cooldown keeps a claim that was already posted out of the queue while
   * it is still fresh.
   */
  private static async insert(finding: ScannedFinding, now: Date): Promise<boolean> {
    const body: InsightBody = {
      subject: finding.subject,
      claim: finding.claim,
      significance: finding.significance,
    };

    const res = await query(
      `INSERT INTO insights (item_id, pattern, state, score, body, fired_at, window_end)
       SELECT $1, $2, $3, $4, $5::jsonb, $6, $7
       WHERE NOT EXISTS (
         SELECT 1 FROM insights
         WHERE item_id = $1 AND pattern = $2 AND status = 'sent'
           AND sent_at > NOW() - make_interval(secs => $8::double precision / 1000)
       )
       ON CONFLICT (pattern, item_id) WHERE status = 'queued' DO NOTHING`,
      [
        finding.itemId,
        finding.pattern,
        finding.claim.kind,
        finding.score,
        JSON.stringify(body),
        now,
        finding.foundAt,
        cooldownMs(finding.pattern),
      ],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * The claims this channel has not received yet.
   *
   * A claim older than the channel itself is skipped, so a server that
   * subscribes at noon never receives the market state of the previous evening.
   * A post that fails is retried: the delivery table records success.
   */
  static async undeliveredFor(channelId: string): Promise<QueuedInsight[]> {
    const res = await query<QueuedRow>(
      `SELECT i.id, i.item_id, i.pattern, i.score, i.body, i.fired_at
       FROM insights i
       WHERE i.fired_at > NOW() - INTERVAL '${QUEUE_TTL}'
         AND i.fired_at >= (
           SELECT ic.created_at FROM insight_channels ic WHERE ic.channel_id = $1::bigint
         )
         AND NOT EXISTS (
           SELECT 1 FROM insight_deliveries d
           WHERE d.insight_id = i.id AND d.channel_id = $1
         )
       ORDER BY i.score DESC, i.fired_at`,
      [channelId],
    );

    return res.rows.map(toQueued);
  }

  /**
   * The digest signals of a guild that landed on the days these claims describe.
   *
   * The digest and the insight channel share a reader, so a card must not repeat
   * a move the digest announced about the same day. The window is exactly the
   * UTC days of the claims: a signal from another day describes another day.
   */
  static async digestEchoes(
    guildId: string,
    findings: Array<{ itemId: number; foundAt: Date }>,
  ): Promise<Array<{ itemId: number; direction: 'up' | 'down'; day: Date }>> {
    if (findings.length === 0) return [];

    const DAY = 24 * 60 * 60 * 1000;
    const days = findings.map((finding) => {
      const at = finding.foundAt;
      return Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
    });
    const from = new Date(Math.min(...days));
    const to = new Date(Math.max(...days) + DAY);

    const res = await query<{ item_id: number; direction: 'up' | 'down'; last_signal_at: Date }>(
      `SELECT item_id, direction, last_signal_at FROM alert_cooldowns
       WHERE guild_id = $1::bigint AND direction IN ('up', 'down')
         AND last_signal_at >= $2 AND last_signal_at < $3`,
      [guildId, from, to],
    );

    return res.rows.map((row) => ({
      itemId: row.item_id,
      direction: row.direction,
      day: row.last_signal_at,
    }));
  }

  /**
   * Record that a channel accepted these claims, so its next tick skips them.
   *
   * Written after a successful post, like `vault_deliveries`: a refused post is
   * retried instead of lost. `status` flips on the first delivery, which keeps
   * one pending row per item and pattern and keeps the cooldown honest.
   */
  static async markDelivered(channelId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    await query(
      `INSERT INTO insight_deliveries (insight_id, channel_id)
       SELECT unnest($1::bigint[]), $2
       ON CONFLICT DO NOTHING`,
      [ids, channelId],
    );
    await query(
      `UPDATE insights SET status = 'sent', sent_at = COALESCE(sent_at, NOW()), channel_id = COALESCE(channel_id, $1)
       WHERE id = ANY($2::bigint[]) AND status = 'queued'`,
      [channelId, ids],
    );
  }

  /**
   * What this channel has received: when it last heard about an item, and how
   * many cards it already has today.
   *
   * The first map is the cooldown of every item: the picker holds a claim back
   * while the item is still fresh. The count is the day's quota already spent,
   * so the second card of the day does not become a third.
   */
  static async deliveryState(
    channelId: string,
    now: Date,
  ): Promise<{ lastSentByItem: Map<number, Date>; postedToday: number }> {
    const res = await query<{
      item_id: string | number;
      last_delivered: Date | string;
      delivered_today: string | number;
    }>(
      `SELECT i.item_id,
              max(d.delivered_at) AS last_delivered,
              count(*) FILTER (WHERE d.delivered_at >= $2) AS delivered_today
       FROM insight_deliveries d
       JOIN insights i ON i.id = d.insight_id
       WHERE d.channel_id = $1
       GROUP BY i.item_id`,
      [channelId, startOfUtcDay(now)],
    );

    const lastSentByItem = new Map<number, Date>();
    let postedToday = 0;

    for (const row of res.rows) {
      lastSentByItem.set(Number(row.item_id), new Date(row.last_delivered));
      postedToday += Number(row.delivered_today);
    }

    return { lastSentByItem, postedToday };
  }

  /**
   * Drop claims past the news horizon, and sent rows once the cooldown that
   * reads them has passed. Their deliveries go with them.
   */
  static async expire(): Promise<number> {
    const queued = await query(
      `DELETE FROM insights WHERE status = 'queued' AND fired_at < NOW() - INTERVAL '${QUEUE_TTL}'`,
    );
    const sent = await query(
      `DELETE FROM insights WHERE status = 'sent' AND sent_at < NOW() - make_interval(secs => ${STATE_COOLDOWN_MS / 1000})`,
    );
    return (queued.rowCount ?? 0) + (sent.rowCount ?? 0);
  }

  /** The claims this channel has not received yet, for its list line. */
  static async pendingCount(channelId: string): Promise<number> {
    const res = await query<{ count: string }>(
      `SELECT count(*) AS count FROM insights i
       WHERE i.fired_at > NOW() - INTERVAL '${QUEUE_TTL}'
         AND i.fired_at >= (
           SELECT ic.created_at FROM insight_channels ic WHERE ic.channel_id = $1::bigint
         )
         AND NOT EXISTS (
           SELECT 1 FROM insight_deliveries d
           WHERE d.insight_id = i.id AND d.channel_id = $1
         )`,
      [channelId],
    );
    return Number(res.rows[0]?.count ?? 0);
  }
}
