/**
 * Market Insights: the scheduler that produces findings and posts the best
 * three to each subscribed channel.
 *
 * Three phases, in order, so a failure in one cannot break the next:
 * roll the closed hours up, run the detectors into the queue, then post to the
 * channels whose rate cap has elapsed. A channel with an empty queue gets no
 * post at all -- silence is a valid answer.
 */
import { EmbedBuilder, type Client, type SendableChannels } from 'discord.js';
import { createLogger } from '../utils/logger.js';
import { canPost } from '../ui/channel.js';
import {
  COLORS,
  brandAuthor,
  formatMoney,
  formatNumber,
  formatUtcClock,
  formatUtcDateTime,
  formatUtcDayMonth,
} from '../ui/theme.js';
import { SnapshotStore } from '../services/SnapshotStore.js';
import { BookRollup } from '../services/BookRollup.js';
import { InsightSettings, type InsightChannel } from '../services/InsightSettings.js';
import { InsightStore, type Insight } from '../services/InsightStore.js';

const logger = createLogger('INSIGHTS');

/** How often the scheduler looks at the clock: a post is due within five minutes of its time. */
const DEFAULT_INTERVAL_MS = 5 * 60_000;

/** How old the newest snapshot may be before a post refuses to claim freshness. */
const MAX_STALE_MS = 10 * 60_000;

/** `MessageFlags.SuppressNotifications`: insights must never push a notification. */
const SUPPRESS_NOTIFICATIONS = 4096;

/** The most findings one post carries. */
const MAX_STANZAS = 3;

/** `1 hour`, `4 hours`, `24 hours`: a footer must not say `1 hours`. */
function cadence(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/** `25 hours`, `4 days`: a duration the reader does not have to divide. */
function duration(hours: number): string {
  if (hours < 48) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** One finding: the fact as its headline, then the item and its last sell order. */
export function stanza(insight: Insight): string {
  const body = insight.body;
  const head = body.hours
    ? `**No sell orders for ${duration(body.hours)}** · ${body.name}`
    : `**No sell orders** · ${body.name}`;

  const parts: string[] = [];
  if (body.ask !== null && body.ask !== undefined)
    parts.push(`last sell order ${formatMoney(body.ask)}`);
  if (body.lastOfferVolume) parts.push(`${formatNumber(body.lastOfferVolume)} units`);
  if (body.lastOfferAt) parts.push(formatUtcDateTime(body.lastOfferAt));

  return parts.length > 0 ? [head, `-# ${parts.join(' · ')}`].join('\n') : head;
}

/** Build the one embed of a post. */
export function buildEmbed(
  insights: Insight[],
  intervalMin: number,
  snapshotAt: Date,
  avatarUrl: string | null,
): EmbedBuilder {
  // The reader asked a market question, not how the filter works: no hour count,
  // no "ranked by", and the cadence stays in the footer where provenance lives.
  const scope = ['Nothing on sale for a day or more', 'items that actually trade'].join(' · ');

  return new EmbedBuilder()
    .setColor(COLORS.brand)
    .setAuthor(brandAuthor(avatarUrl))
    .setTitle(`Market Insight — ${formatUtcDayMonth(snapshotAt)}`)
    .setDescription(`-# ${scope}\n\n${insights.map(stanza).join('\n\n')}`)
    .setFooter({
      text:
        `Sell prices · hourly book · at most every ${cadence(intervalMin)} · ` +
        `snapshot ${formatUtcClock(snapshotAt)} UTC`,
    });
}

export class MarketInsights {
  private static timer: NodeJS.Timeout | null = null;
  private static ticking = false;

  /** Start the scheduler: one pass now, then one per interval. */
  static async start(client: Client, intervalMs = DEFAULT_INTERVAL_MS): Promise<void> {
    MarketInsights.clearTimer();
    MarketInsights.timer = setInterval(() => {
      void MarketInsights.tick(client);
    }, intervalMs);
    void MarketInsights.tick(client);
    logger.info(`market insights scheduler started, interval ${intervalMs / 1000}s`);
  }

  /** Stop the scheduler. */
  static async stop(): Promise<void> {
    MarketInsights.clearTimer();
  }

  private static clearTimer(): void {
    if (MarketInsights.timer) {
      clearInterval(MarketInsights.timer);
      MarketInsights.timer = null;
    }
  }

  /** One pass: rollup, produce, expire, post. Never re-entered. */
  static async tick(client: Client, now = new Date()): Promise<void> {
    if (MarketInsights.ticking) return;
    MarketInsights.ticking = true;
    try {
      await BookRollup.run(now);
      const produced = await InsightStore.produce(now);
      await InsightStore.expire();
      if (produced.queued > 0) {
        logger.info('insights queued', { queued: produced.queued, hour: now.toISOString() });
      }
      await MarketInsights.publish(client, now);
    } catch (err) {
      logger.error('market insights pass failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      MarketInsights.ticking = false;
    }
  }

  /** Post to every channel whose rate cap has elapsed. */
  private static async publish(client: Client, now: Date): Promise<void> {
    const subscriptions = await InsightSettings.listSubscriptions();
    if (subscriptions.length === 0) return;

    const snapshotAt = await SnapshotStore.latestSnapshotAt();
    if (snapshotAt === null || now.getTime() - snapshotAt.getTime() > MAX_STALE_MS) {
      logger.warn('insights skipped: the snapshot is stale', {
        capturedAt: snapshotAt?.toISOString() ?? null,
      });
      return;
    }

    const avatarUrl = client.user?.displayAvatarURL({ size: 128 }) ?? null;

    for (const subscription of subscriptions) {
      const due =
        subscription.lastSentAt === null ||
        now.getTime() - subscription.lastSentAt.getTime() >= subscription.intervalMin * 60_000;
      if (!due) continue;

      const channel = await MarketInsights.postableChannel(client, subscription);
      if (!channel) continue;

      const insights = await InsightStore.undeliveredFor(subscription.channelId, MAX_STANZAS);
      if (insights.length === 0) continue;

      try {
        await channel.send({
          embeds: [buildEmbed(insights, subscription.intervalMin, snapshotAt, avatarUrl)],
          flags: SUPPRESS_NOTIFICATIONS,
        });
      } catch (err) {
        logger.error('insight post failed for a channel', {
          channelId: subscription.channelId,
          error: err instanceof Error ? err.message : String(err),
        });
        continue;
      }

      await InsightStore.markDelivered(
        subscription.channelId,
        insights.map((row) => row.id),
      );
      await InsightSettings.markSent(subscription.guildId, subscription.channelId);
      logger.info('insight posted', {
        channelId: subscription.channelId,
        posted: insights.length,
        ids: insights.map((row) => row.id),
      });
    }
  }

  /**
   * Resolve a channel the bot may post in, dropping a subscription that can
   * never fire again.
   */
  private static async postableChannel(
    client: Client,
    subscription: InsightChannel,
  ): Promise<SendableChannels | null> {
    const guild = client.guilds.cache.get(subscription.guildId);
    if (!guild) return null;

    const channel = guild.channels.cache.get(subscription.channelId);
    const me = guild.members.me;
    if (!channel || !me) {
      await InsightSettings.removeChannel(subscription.guildId, subscription.channelId);
      return null;
    }

    if (!canPost(channel, me) || !('send' in channel)) {
      await InsightSettings.removeChannel(subscription.guildId, subscription.channelId);
      return null;
    }

    return channel;
  }
}
