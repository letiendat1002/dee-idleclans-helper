/**
 * Backfill the vendor's trade history into `trade_buckets`.
 *
 * A dev-only tool. It runs on a machine that has the dev dependencies:
 *
 *   npx tsx scripts/backfill-trades.ts --periods 30d,1y --slice 100 [--since-days N] [--force]
 *
 * It never ships to production. The production image carries `dist/` only --
 * `tsconfig.json` has `rootDir: src` and includes nothing but the sources under
 * `src`, the Dockerfile copies `dist/` -- so there is no `scripts/` and no `tsx`
 * there; on production the same `TradeIngest` fills the history from inside the
 * app.
 *
 * The cursor is the data: a pair (item, period) is work when it has no bucket
 * or its newest bucket is older than the threshold, so an interrupted run
 * resumes exactly where the buckets stop and no state table can drift from
 * reality (`docs/CONVENTIONS.md` §3).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { redis } from '../src/cache/CacheService.js';
import { closePool, query } from '../src/db/pool.js';
import { ingestSlice, planSlices, type TradeSlice } from '../src/jobs/TradeIngest.js';
import { getTradeHistory, type TradeHistoryRow } from '../src/services/IdleClansApi.js';
import type { Period } from '../src/services/TradeBuckets.js';
import { createLogger } from '../src/utils/logger.js';

const logger = createLogger('BACKFILL');

/** The windows the vendor serves. */
const PERIODS: Period[] = ['1d', '7d', '30d', '1y'];

/** How old a bucket may be before the pair counts as work again. */
const DEFAULT_THRESHOLD_HOURS = 36;

/** The gap between two upstream calls: ten a minute, the vendor's share with `/graph`. */
const CALL_INTERVAL_MS = 6_000;

/** The pause between two slices. */
const SLICE_PAUSE_MS = 60_000;

/** The first backoff after a thrown call, doubled up to the cap. */
const BACKOFF_START_MS = 2_000;
const BACKOFF_CAP_MS = 60_000;

/** How many times one upstream call is tried before the item is given up on. */
const MAX_ATTEMPTS = 6;

/** The UTC hours the vendor's budget belongs to the bot. */
const BUSY_FROM_HOUR = 6;
const BUSY_TO_HOUR = 22;

/** A command line the tool cannot work with. */
class UsageError extends Error {}

/** What the command line asked for. */
interface Options {
  /** The windows to fill. */
  periods: Period[];
  /** How many items one slice holds. */
  sliceSize: number;
  /** How old a bucket may be, in days; null keeps the 36 hour default. */
  sinceDays: number | null;
  /** Run even inside the hours the bot owns the vendor's budget. */
  force: boolean;
}

/** Whether a string names one of the windows the vendor serves. */
function isPeriod(value: string): value is Period {
  return PERIODS.some((period) => period === value);
}

/** The value of a flag, or null when the flag is not there. */
function flagValue(argv: string[], flag: string): string | null {
  const at = argv.indexOf(flag);
  if (at === -1) return null;
  const value = argv[at + 1];
  return value === undefined || value.startsWith('--') ? null : value;
}

/** Read the command line. */
function parseArgs(argv: string[]): Options {
  const rawPeriods = (flagValue(argv, '--periods') ?? '30d,1y')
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

  const sliceSize = Number(flagValue(argv, '--slice') ?? '100');
  if (!Number.isInteger(sliceSize) || sliceSize < 1) {
    throw new UsageError('--slice needs a whole number of items, at least 1');
  }

  const rawSince = flagValue(argv, '--since-days');
  const sinceDays = rawSince === null ? null : Number(rawSince);
  if (sinceDays !== null && (!Number.isFinite(sinceDays) || sinceDays <= 0)) {
    throw new UsageError('--since-days needs a positive number of days');
  }

  return { periods, sliceSize, sinceDays, force: argv.includes('--force') };
}

/** Wait for a while. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The repository root: the script lives in `scripts/`. */
function repoRoot(): string {
  return path.resolve(__dirname, '..');
}

/**
 * The tradeable items of the catalogue.
 *
 * `items.tradeable` is where tradeability lives (`docs/CONVENTIONS.md` §3), so
 * the backfill asks the catalogue table instead of guessing from quotes.
 */
async function tradeableItems(): Promise<number[]> {
  const res = await query<{ item_id: number }>(
    'SELECT DISTINCT item_id FROM items WHERE tradeable = TRUE ORDER BY item_id',
  );
  return res.rows.map((row) => row.item_id);
}

/** The newest bucket of every (item, period) pair we hold: the cursor of the run. */
async function newestBuckets(): Promise<Map<string, Date>> {
  const res = await query<{ item_id: number; period: string; newest: Date | null }>(
    'SELECT item_id, period, max(bucket_at) AS newest FROM trade_buckets GROUP BY 1, 2',
  );

  const newest = new Map<string, Date>();
  for (const row of res.rows) {
    if (row.newest === null) continue;
    newest.set(`${row.item_id}|${row.period}`, new Date(row.newest));
  }
  return newest;
}

/**
 * How old a period's newest bucket may be before that period counts as stale.
 *
 * A weekly window only gets a new bucket once a week, so holding it to the
 * daily threshold would call every run stale and page the owner for nothing.
 */
function staleLimitMs(period: Period, thresholdMs: number): number {
  return period === '1y' ? 8 * 86_400_000 : thresholdMs;
}

/**
 * The periods whose newest bucket is older than their own window allows.
 *
 * A period with no bucket at all is not stale: the run has not reached it yet,
 * and calling that stale would page the owner on the first ever backfill.
 */
async function stalePeriods(periods: Period[], thresholdMs: number): Promise<Period[]> {
  const stale: Period[] = [];
  const res = await query<{ period: string; newest: Date | null }>(
    'SELECT period, max(bucket_at) AS newest FROM trade_buckets WHERE period = ANY($1::text[]) GROUP BY period',
    [periods],
  );

  const newest = new Map(
    res.rows.map((row) => [row.period, row.newest === null ? null : new Date(row.newest)]),
  );
  const now = Date.now();

  for (const period of periods) {
    const at = newest.get(period);
    if (at === undefined || at === null) continue;
    if (now - at.getTime() > staleLimitMs(period, thresholdMs)) stale.push(period);
  }
  return stale;
}

/** The moment the last upstream call went out. */
let lastCallAt = 0;

/** Keep the upstream calls one per `CALL_INTERVAL_MS`. */
async function pace(): Promise<void> {
  const wait = lastCallAt + CALL_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}

/**
 * Fetch one item's history, waiting its turn and backing off a thrown call.
 *
 * The cache of the bot is not touched: its budget belongs to `/graph`, and a
 * backfill that used it would starve the surface that serves players.
 */
async function fetchHistory(itemId: number, period: Period): Promise<TradeHistoryRow[] | null> {
  await pace();

  let delay = BACKOFF_START_MS;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await getTradeHistory(itemId, period);
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS) throw error;
      logger.warn('trade history call failed, retrying', {
        itemId,
        period,
        attempt,
        waitMs: delay,
        error: error instanceof Error ? error.message : String(error),
      });
      await sleep(delay);
      delay = Math.min(delay * 2, BACKOFF_CAP_MS);
    }
  }
}

/** Run one slice; a slice that cannot be written fails its items, not the run. */
async function runSlice(slice: TradeSlice): Promise<{ written: number; failed: number[] }> {
  try {
    return await ingestSlice(slice, fetchHistory, new Date());
  } catch (error) {
    logger.error('trade slice failed', {
      period: slice.period,
      items: slice.itemIds.length,
      error: error instanceof Error ? error.message : String(error),
    });
    return { written: 0, failed: [...slice.itemIds] };
  }
}

/** The alert target file: the watchdog's own. */
function alertEnvPath(): string {
  return process.env.ALERT_ENV ?? path.join(os.homedir(), '.config/idleclans/watchdog-alert.env');
}

/** One value of a `KEY=value` file, or null when the file or the key is missing. */
function readEnvValue(file: string, key: string): string | null {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    // the file belongs to the operator, not to the repo: it may not exist here
    return null;
  }

  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(`${key}=`)) continue;
    const value = trimmed
      .slice(key.length + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
    return value === '' ? null : value;
  }
  return null;
}

/**
 * Tell the owner, in a DM, that the history is not fresh.
 *
 * The target is the watchdog's: `ALERT_DISCORD_USER` in the alert env file, the
 * token in the repo `.env`, the same two posts `scripts/watchdog.sh` makes. A
 * missing target or a refused post is a warning and never a crash: a backfill
 * must not die because the owner is unreachable.
 */
async function alertOwner(text: string): Promise<void> {
  const envFile = alertEnvPath();
  const userId = readEnvValue(envFile, 'ALERT_DISCORD_USER');
  const token = readEnvValue(path.join(repoRoot(), '.env'), 'DISCORD_TOKEN');
  if (userId === null || token === null) {
    logger.warn('trade history alert not sent: no alert target configured', {
      alertEnv: envFile,
      hasUser: userId !== null,
      hasToken: token !== null,
    });
    return;
  }

  try {
    const channelRes = await fetch('https://discord.com/api/v10/users/@me/channels', {
      method: 'POST',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient_id: userId }),
    });
    if (!channelRes.ok) {
      logger.warn('trade history alert not sent: the DM channel was refused', {
        status: channelRes.status,
      });
      return;
    }

    const channel = (await channelRes.json()) as { id?: string };
    if (channel.id === undefined) {
      logger.warn('trade history alert not sent: the DM channel carried no id');
      return;
    }

    const messageRes = await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text }),
    });
    if (!messageRes.ok) {
      logger.warn('trade history alert not sent: the message was refused', {
        status: messageRes.status,
      });
      return;
    }

    logger.info('trade history alert sent', { userId });
  } catch (error) {
    logger.warn('trade history alert not sent', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Fill the history the thresholds ask for; the exit code says whether it worked. */
async function main(): Promise<number> {
  let options: Options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(
        `${error.message}\nusage: npx tsx scripts/backfill-trades.ts --periods 30d,1y --slice 100 [--since-days N] [--force]`,
      );
      return 2;
    }
    throw error;
  }

  const hour = new Date().getUTCHours();
  if (!options.force && hour >= BUSY_FROM_HOUR && hour < BUSY_TO_HOUR) {
    console.error(
      `refusing to run at ${hour}:00 UTC: the vendor's budget is shared with /graph ` +
        `(busy ${BUSY_FROM_HOUR}:00-${BUSY_TO_HOUR}:00 UTC). Run off-peak or pass --force.`,
    );
    return 2;
  }

  const thresholdMs =
    options.sinceDays === null
      ? DEFAULT_THRESHOLD_HOURS * 3_600_000
      : options.sinceDays * 24 * 3_600_000;

  const items = await tradeableItems();
  const newest = await newestBuckets();
  const now = Date.now();

  const slices = options.periods.flatMap((period) => {
    const stale = items.filter((itemId) => {
      const at = newest.get(`${itemId}|${period}`);
      return at === undefined || now - at.getTime() > thresholdMs;
    });
    return planSlices(stale, [period], options.sliceSize);
  });

  console.log(
    `${items.length} tradeable items · ${slices.length} slices · ` +
      `threshold ${Math.round(thresholdMs / 3_600_000)}h · ${options.periods.join(', ')}`,
  );

  let failed = 0;
  let alerted = false;

  for (const [index, slice] of slices.entries()) {
    const result = await runSlice(slice);
    failed += result.failed.length;
    console.log(
      `done ${index + 1}/${slices.length} · ${slice.period} · ${slice.itemIds.length} items · ` +
        `${result.written} buckets written` +
        (result.failed.length > 0 ? ` · ${result.failed.length} failed` : ''),
    );

    const stale = await stalePeriods(options.periods, thresholdMs);
    if (!alerted && stale.length > 0) {
      alerted = true;
      const detail = stale
        .map(
          (period) => `${period} (${Math.round(staleLimitMs(period, thresholdMs) / 3_600_000)}h)`,
        )
        .join(', ');
      await alertOwner(
        `Trade history is stale for ${detail}: the newest bucket is older than that, ` +
          `so the backfill is not keeping the history fresh.`,
      );
    }

    if (index < slices.length - 1) await sleep(SLICE_PAUSE_MS);
  }

  if (failed > 0) {
    console.error(`${failed} items failed to fetch`);
    return 1;
  }
  return 0;
}

/** Run the backfill and leave the exit code to the shell. */
async function run(): Promise<void> {
  let code = 1;
  try {
    code = await main();
  } catch (error) {
    logger.error('the backfill stopped', {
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
    redis.disconnect();
  }
  process.exitCode = code;
}

void run();
