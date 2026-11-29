# Market insights: trade averages, and the claims they refuse

Who reads this: an agent changing the insight detector, the insight card or `/insight` — when: before editing `src/services/insight/*`, `src/jobs/MarketInsights.ts`, `src/services/InsightStore.ts` or `src/commands/insight.ts`.
Neighbours: [VOICE.md](VOICE.md) · [UI-DESIGN.md](UI-DESIGN.md) · [CHART.md](CHART.md) · [DATA-PROVENANCE.md](DATA-PROVENANCE.md) · [CONVENTIONS.md](CONVENTIONS.md).

## What this is and what it refuses to claim

A price-history analyst, not a book monitor: it reads the vendor's trade history and, once the gate
allows posting, posts at most a couple of cards a day, each a fact about one named item and one
completed UTC day.

- Prices are **trade averages** from `trade_buckets`: the mean of prices that traded. An ask never
  enters a feature or a card (`CONVENTIONS.md` §2.2).
- A bucket with no average is **no trade**, not a zero. Gaps stay gaps: every return is measured
  between two observed buckets, so a week without trades cannot become a 100% drop.
- A card states a fact about a named item and a completed day. It carries no advice, no forecast and
  no undisclosed formula. Every derived row is `method_version = 'v2'`, so two methods cannot mix.

## Where the numbers come from

| Table                | Holds                                                             | Written by                                  | Read by                                                            |
| -------------------- | ----------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------ |
| `trade_buckets`      | one average, low, high and unit count per item, period and bucket | `TradeIngest.ingestSlice` → `upsertBuckets` | `readBuckets` → `buildFeatures`, `MarketIndex`                     |
| `market_index_daily` | the median return of trusted items for one UTC day                | `MarketIndex.buildIndex`                    | `FeatureBuild.buildAll`                                            |
| `item_features`      | one feature row per item, period and day (`v2`)                   | `FeatureBuild.buildAll`                     | `InsightStore.featuresFor`, `/insight preview`, the measure script |

`trade_buckets` columns are nullable on purpose: a null `avg`, `low`, `high` or `units` means the
bucket traded nothing. `upsertBuckets` writes only a changed row (`IS DISTINCT FROM`), so a second
run over the same window reports zero.

**Ingest budget and off-peak guard.** `IdleClansApi` caps the cached history path at
`HISTORY_CALLS_PER_MINUTE = 10` (`/graph`). `scripts/backfill-trades.ts` paces its own calls at
`CALL_INTERVAL_MS = 6_000` (ten a minute) against the same upstream budget, pauses `SLICE_PAUSE_MS = 60_000` between slices, retries
with backoff from `BACKOFF_START_MS = 2_000` to `BACKOFF_CAP_MS = 60_000`, and refuses to run between
`BUSY_FROM_HOUR = 6` and `BUSY_TO_HOUR = 22` UTC unless `--force`. A pair is work when its newest
bucket is older than `DEFAULT_THRESHOLD_HOURS = 36`. `TradeIngest` asks no clock; the caller passes
`now`, which is what makes the ingest testable.

`market_index_daily` is the median return of each item's last two observed `30d` buckets, after
dropping a missing or non-positive price and anything with `trust < MIN_TRUST = 0.5`. It needs
`MIN_CONTRIBUTORS = 10` contributors and writes `method_version = 'v2'`. `FeatureBuild` reads it for
`30d` only: `marketReturnFor` returns `null` for `1y`.

`item_features` is built for `PERIODS = ['30d', '1y']`, and a window below `MIN_BUCKETS_ANY = 14`
stores no row. `scan.ts` names `PERIODS: Period[] = ['30d']` as the claim window. A `1y` row has no
market return, so its `beta`, `residual`, `multiple` and `fluctuation` are null and `isolated_move`
cannot fire from it. The job's feature query loads every stored period for the day; the `30d`
constant is not applied as a query filter in `InsightStore.featuresFor`.

## The four patterns and the eight claim kinds

Every pattern is read only when `buckets >= MIN_BUCKETS_ANY` (`14`), `trust >= TRUST_MIN` (`0.5`)
and `price !== null`; otherwise `detect` returns no claim. A row carries at most one claim per
pattern, in the order below.

| Pattern            | Shape | Rule in `patterns.ts`                                                                                                    | Constant               | Claim kinds                             |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------- | --------------------------------------- |
| `history_position` | state | `rangePos <= EXTREME` → low; `rangePos >= 1 - EXTREME` → high; else `pctRank <= EXTREME` → percentile. First match wins. | `EXTREME = 0.1`        | `range_low`, `range_high`, `percentile` |
| `isolated_move`    | event | `multiple >= MULTIPLE_MIN`, with `multiple` and `residual` non-null                                                      | `MULTIPLE_MIN = 2`     | `isolated`                              |
| `volume_regime`    | event | `volumeRatio >= VOLUME_RATIO_MIN` and `scale > 0` and `abs(ret) >= scale`, with `ret` and `unitsPerHour` non-null        | `VOLUME_RATIO_MIN = 3` | `volume`                                |
| `timeline_event`   | event | `price === events.low.value` → low; `price === events.high.value` → high; else `abs(streak) >= STREAK_MIN`               | `STREAK_MIN = 3`       | `new_low`, `new_high`, `streak`         |

`significance` is `clamp(|robustZ| / 4, 0, 1)`, except `isolated` which uses
`clamp(|multiple| / 4, 0, 1)` (`SIGNIFICANCE_SCALE = 4`).

The card is a title, a two-line description and a footer. `renderPublic` sets the title
`Market Insights — <day>`, puts the fact and the evidence in the description, and keeps provenance in
the footer. `renderDm` carries the same three lines with no embed. A state claim leads with its
duration; an event claim leads with the move. A `1y` window would print weeks (`windowUnit`) and
append ` · weekly buckets` (`bucketUnit`); the gate covers `30d` only.

State claim (`range_low`, `rangePos = 0.04`):

```text
Lowest in 37 days · Iron ore
48g · 29 Nov · 4% of its 37-day range
37d window · 37 buckets · method v2
```

Event claim (`isolated`, `multiple = 2.4`, `ret < 0`):

```text
Trade average fell to 48g · Iron ore
29 Nov · 2.4× its usual move
37d window · 37 buckets · method v2
```

## Selection

- **`score`** is `significance × volumePercentile × min(1, 3 / firingsPerDay)` when
  `firingsPerDay > 0`, else `1`. A pattern firing 3 times a day keeps full weight; 6 times a day
  halves it; 10 times a day keeps 0.3. The live scan passes `firingsPerDay: 0`, so the shipped order
  is `significance × volumePercentile`.
- **One card per item.** Cooldown survivors collapse to one finding per item (highest score, tie by
  lower item id), then the picker takes one per pattern per round in `PATTERN_ORDER` until `max`.
- **Echo suppression.** `suppressEchoes` drops a finding the daily digest moved the same way on the
  same UTC day; `volume` carries no direction and is never dropped. The function has no caller: the
  shipped pass does not invoke it.
- **Cooldowns** are `DEFAULT_COOLDOWN_MS = { state: 72 h, event: 24 h }` for `history_position` and an
  event, enforced twice: in `choose` and in the insert (`STATE_COOLDOWN_MS` / `EVENT_COOLDOWN_MS`).
- **Daily cap** is `max_cards_per_day`, default `DEFAULT_MAX_CARDS_PER_DAY = 2`, bounds
  `MIN_CARDS_PER_DAY = 0` to `MAX_CARDS_PER_DAY = 5` (migration 018). `deliveryState` counts deliveries
  since 00:00 UTC, and `quota = cap - postedToday`. No `/insight` subcommand sets the cap today;
  `InsightSettings.setMaxCardsPerDay` exists.
- **Rate cap** is `interval_min`, `DEFAULT_INTERVAL_MIN = 240`, `MIN_INTERVAL_MIN = 60`,
  `MAX_INTERVAL_MIN = 1440`. A channel is due when `lastSentAt` is null or elapsed time is at least
  `intervalMin × 60_000`.
- **Zero cards is a valid day.** `choose` returns `[]` at `max <= 0`; an empty list posts nothing.
- Queued claims older than `QUEUE_TTL = '24 hours'` expire; sent rows older than the 72 h state
  cooldown expire with their deliveries.

## The commands

| Subcommand                | Behaviour                                                                                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `/insight add channel`    | subscribe one text or announcement channel; checks `canPost`; replaces an off row; one channel per guild (`MAX_CHANNELS_PER_GUILD = 1`) |
| `/insight remove channel` | unsubscribe; succeeds only for a channel that has a row                                                                                 |
| `/insight list`           | per channel: cadence, last post or `no insight sent yet`, `· N findings waiting`, or the off line                                       |
| `/insight interval hours` | set the rate cap; choices 1, 2, 4, 6, 12, 24                                                                                            |
| `/insight preview [item]` | show what the channel would post today; reads only                                                                                      |

`preview` is the liveness proof and the threshold tool: `InsightStore.scan` → `choose` →
`renderPublic` against `lastCompletedDay(now)`. It inserts no row, writes no delivery and does not
stamp `last_sent_at`. Unbuilt features answer so; an empty result says
`No item cleared the thresholds today.`

A channel the bot can no longer post in keeps its row. `/insight list` prints
`#name — off — I can no longer post there`; `/insight add` removes the off row before storing the new
channel. The job deletes a row only when the channel is missing from the guild cache.

## States and failures

| State                   | Behaviour                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Empty day               | no candidate, no post; zero cards is valid                                                                                                                         |
| Features missing        | `ensureFeatures` calls `buildAll`; a thrown build logs and `publish` returns before producing or posting                                                           |
| No channel              | `listSubscriptions()` is empty, so `publish` returns before any feature work                                                                                       |
| Permission lost or gone | lost permission keeps the row and shows `off`; a channel missing from the cache is removed                                                                         |
| Cold member cache       | `guild.members.me` is null, so one pass is skipped; the row stays                                                                                                  |
| Send fails              | caught and `break`; the claim is not marked delivered, so the next tick retries it                                                                                 |
| Delivered or late       | `insight_deliveries` holds the (claim, channel) pair, so a second tick posts nothing; a claim older than `insight_channels.created_at` is skipped for that channel |

## The gate, measured

Measured 2026-11-30 ~20:35 UTC on dev `idleclans_dev`, `30d`, 30 days, read-only. The exact stdout:

```text
30d · window 2026-10-31 .. 2026-11-29 · 30 days · 630 items with buckets
items taking part/day  min 0 · median 473.0 · max 543 · trust >= 0.5 on 47% of item-days

pattern           shape  findings firings/day persistence  share  gate
----------------------------------------------------------------------------------------
history_position  state      1585       52.83         59%    57%  FAIL
isolated_move     event        35        1.17          9%     1%  FAIL
volume_regime     event         2        0.07        100%     0%  too few firings
timeline_event    event      1179       39.30         52%    42%  FAIL

cards/day  min 0 · median 2 · max 2 · 12 of 30 days produced 0 cards
```

- **18 of 30 days are measurable.** The `30d` history starts 2026-10-30 and a feature needs
  `MIN_BUCKETS_ANY = 14`, so 2026-10-31..11-11 builds no feature (`min 0` items). On the measurable
  days the rates are about 88.1 / 1.9 / 0.1 / 65.5 firings/day, about 155 findings a day against a
  cap of 2: the cap is saturated on every measurable day.
- **Only 47% of item-days clear `trust >= 0.5`.**
- **Persistence means the claim still holds at the next observation.** A price claim holds while the
  price stays in the same tenth of the window; a move claim holds while the next day's same quantity
  keeps its sign and at least half its size; no next observation counts as not held. The last
  measurable day contributes all-false samples, so each figure is understated by roughly 5%.
- **The event patterns fail by the metric's construction.** An isolated move is defined as not
  repeating (9%), and a new low should bounce (52%). "Did the event recur tomorrow" is not what the
  card claims: it claims that this happened, on this date, at this size.
- **Gate:** `GATE = { state: 0.8, event: 0.7 }`, and a pattern needs `MIN_FIRINGS = 20` before its rate
  counts (`scripts/insight-measure.ts`). `history_position` at 59% misses the 0.80 state gate.

The decision is still open. Option 1 ships state only, which still fails 0.80 without a threshold or
decile change (both are decisions). Option 2 separates the event gate, which is a new metric and must
be written into this file before use (§2.3: no undisclosed formula). Option 3 ships the mechanism and
holds posting. The code matches option 3: **posting is not enabled anywhere**, and no card claims
something the gate has not measured.

## What this does not do

- **`1y` claims are not measured or gated.** `marketReturnFor` returns `null` for `1y`, so the event
  patterns cannot be judged there; the gate covers `30d` only.
- **Per-item subscriptions.** Cut from v1: no `insight_watches` table and no three subcommands.
  `/insight item <name>` is phase 2.
- **No app-side book or vendor work.** `BookRollup.run(now)` still runs on every
  `MarketInsights.tick` and no insight code reads `book_hourly`; `MarketInsights` never calls the
  vendor, and `TradeIngest` is driven by `scripts/backfill-trades.ts` only.
- **One daily price source.** `price_daily` and `trade_buckets` both hold daily prices; rows for the
  removed detector may remain in `insights`, and neither is merged or cleaned (Tech debt 1 and 2).
- **A daily market brief and its retention config** (phase 2), derived weekly history beyond one year
  (YAGNI), and `simple-statistics` as a dependency (the statistics are hand-written in `stats.ts`).

An earlier version of this file specified a book-state detector: it read order-book depth on both
sides and claimed a `dry_sell_side` state. It was rejected because listed depth is not trade
(`VOICE.md`: "Listed depth is not trade"), it could not be measured against trade history, and the
design review that rejected it adopted only its UX rules. The detector, its tests and its copy were
removed; this file describes only the trade-average system that runs.
