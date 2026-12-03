import { query } from '../db/pool.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('STATS');

/** The UTC day a write belongs to, as `YYYY-MM-DD`. */
function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Store today's guild count, replacing an earlier reading of the same day.
 *
 * Called when the bot is ready and whenever it joins or leaves a guild, which is
 * also the value posted to top.gg.
 */
export async function recordGuilds(guilds: number, now: Date = new Date()): Promise<void> {
  await query(
    `INSERT INTO bot_daily (day, guilds) VALUES ($1, $2)
     ON CONFLICT (day) DO UPDATE SET guilds = excluded.guilds`,
    [utcDay(now), guilds],
  );
}

/**
 * Add one to today's command count.
 *
 * Deliberately not awaited: a statistics write must never delay or fail a user's
 * answer, and one lost increment costs nothing at this scale.
 */
export function recordCommand(now: Date = new Date()): void {
  query(
    `INSERT INTO bot_daily (day, commands) VALUES ($1, 1)
     ON CONFLICT (day) DO UPDATE SET commands = bot_daily.commands + 1`,
    [utcDay(now)],
  ).catch((err: Error) => logger.warn('Command not counted', { error: err.message }));
}
