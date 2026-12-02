# Marketing copy — the listing, surface by surface

Who reads this: whoever writes or edits a listing surface (top.gg, Developer Portal) — when: before publishing copy, and before re-researching anything here.
Neighbours: [VOICE.md](VOICE.md) · [PRODUCT.md](../PRODUCT.md) · [DEFERRED.md](DEFERRED.md) · [ROADMAP.md](ROADMAP.md).

Status: **DECIDED** (owner, 2026-11-16). The recommended strings in §3 are the ones to paste; what
is left is owner-side work in the listing UI (§7). Everything a future session needs is here: the
surfaces and their limits, the chosen strings, the alternatives with character counts, the evidence
the pattern came from, and the drafts that were rejected with the reason.

Do not re-research top.gg before reading §4; do not re-litigate §6.

## 1. Surfaces and their limits

| Surface | Where it renders | Limit | Links? | Emoji? |
| --- | --- | --- | --- | --- |
| Short description | top.gg card and detail header | 200 chars | no, renders as raw text | no |
| Tagline | our own docs, server nickname, `/help` | ~60 | no | no |
| Portal description | Discord Developer Portal → Bot → Description | 400 chars | no, raw text | no |
| Long description | top.gg detail body | no limit, markdown | yes, clickable | no |

Two links never belong in the short description: top.gg already renders an **Invite** button and
reads the **Support Server** field under Socials. Put the invite in the long description and the
community URL in that field.

## 2. Locked facts (copy these, do not retype)

- Support server: `https://discord.gg/fepAZKG2Ss` -- **the Horde server**, an Idle Clans clan
  server, not a bot support server. The in-game clan is `DeeCorp` today and is due a rename, so no
  user-facing string names the clan: the showcase button and the `/help` links field both say
  `Community server`. There is no dedicated DIH server yet; the bot gets a category inside that server.
  Rendered in three places, all from this one fact: the top.gg Support Server field, the
  `Community server` button on the `@mention` showcase (`src/events/MessageHandler.ts`), and the
  `/help` links field (`src/commands/help.ts`)
- Invite: built by the bot itself in `src/commands/help.ts` and `src/events/MessageHandler.ts`:

  ```
  https://discord.com/oauth2/authorize?client_id=1569644838012325968&scope=bot+applications.commands&permissions=2147535872
  ```

  `2147535872` = `USE_APPLICATION_COMMANDS` + `VIEW_CHANNEL` + `SEND_MESSAGES` + `EMBED_LINKS` +
  `ATTACH_FILES`. `ATTACH_FILES` is load-bearing: `/graph` uploads its PNG, and without the bit the
  card answers with a missing-permission line instead of an image. An earlier copy of this note
  decoded the old `2147502080` as including `ATTACH_FILES`; it was `EMBED_LINKS` instead. The one bit a pasted link must never lose is `applications.commands` in
  `scope`: without it the slash commands do not register in the server a player just added the bot to.

## 3. Recommended strings

Refined 2026-11-16 against `PRODUCT.md` (positioning: facts, not forecasts; the database is the
only long-term price record) and `docs/VOICE.md`. Every line below is measured, not estimated.

**top.gg short description (133/200):**

```
Idle Clans market data in Discord: sell price, buy order, 24h/7d/30d/1y charts and DM price alerts, all from the same 2-minute snapshot.
```

**Tagline (44):**

```
Idle Clans prices, one snapshot, in Discord.
```

**Portal description (261/400):**

```
Idle Clans market data in Discord: sell price, buy order, 24h/7d/30d/1y charts and DM price alerts, all from the same 2-minute snapshot. Two players comparing notes in the same minute see the same number, and every snapshot is stored, so past prices stay readable.
```

**Setup note (README section / top.gg long-description tail, 337):**

```
Permissions are managed by Discord, not the bot. Keep View Channel, Send Messages, Embed Links,
Attach Files and Use Application Commands checked on the authorize screen. Server Settings >
Integrations decides which roles and channels may use each command; Server Settings > Roles (or a
channel overwrite) decides where the bot may post.
```

Why this note and not an "assume owners know": the authorize screen is the one place a user can
silently uncheck the permissions the bot needs, and that step is Discord's UI, not ours. The
Integrations step is genuinely optional, so it is phrased as optional. Discord documents no
prescribed missing-permission UX for apps (checked 2026-11-17), so the bot's own "names the
missing permission" reply is a house choice, not a Discord requirement.

**Showcase line (Discord, `@mention`):** `Every answer comes from the same 2-minute snapshot, so
two players quoting a price in the same minute see the same number.`
-- `Free ·` was dropped on 2026-11-21: the model is donations without perks, so price is not the
claim, and opening with it invites "why is it free" instead of answering it. The line now carries
the differentiator §4 shows no competitor description can claim. The earlier `never stores your
game data` was replaced for the same reason it fails here: the database stores every snapshot, so
the line contradicted both the product and this page.

**top.gg long description:**

```markdown
# Dee IdleClans Helper

Market intel for Idle Clans. Ask for any quoted item and get the sell price, the buy order
and the trend over 24 hours, 7 days, 30 days or a year. Every answer comes from the same 2-minute
snapshot, so two players comparing notes see the same number. Each snapshot is stored, so a
price stays readable after it scrolls out of the live market.

## Commands

`/price <item>` sell price, buy order and the game's trade averages
`/graph item <item> [range]` a price chart over 24h, 7d, 30d or 1y
`/watch <item>` a DM when a price crosses your line
`/watchlist` the items you watch and their current sell price
`/digest add #channel` a market digest on a schedule; `/digest interval` sets it
`/vault add <clan> #channel` follow a clan's public log
`/help` every command, in one message

Facts, not forecasts.

## Links

- Community server: https://discord.gg/fepAZKG2Ss
- Invite: https://discord.com/oauth2/authorize?client_id=1569644838012325968&scope=bot+applications.commands&permissions=2147535872
```

## 4. The evidence the pattern came from

Real top.gg descriptions, captured 2026-11-15 (top.gg blocks direct fetches with 403; these came
through search snippets and the listing pages):

| Bot | Description on top.gg | Chars |
| --- | --- | --- |
| Flopper (OSRS market) | "Oldschool runescape market utilities / Get the live prices of items, generate graphs of the price history and view the top margins!" | ~140 |
| Tarkov Market | "Prices of items at the flea market with the calculation of the commission in the game Escape from Tarkov" | 107 |
| Game Deals | "Get the best price on any game with custom alerts and historical price data for any game, dlc, or bundle." | 111 |
| JJI Value (Jujutsu Infinite) | "Stop taking bad trades in Jujutsu Infinite. This bot shows real values, demand, and trade comparisons so you never lose or overpay." | ~135 |
| UnbelievaBoat (2.6M servers) | "Discord economy bot in 2.6M+ servers: custom currency, role shops, salaries, blackjack, roulette, slots, leaderboards and moderation." | 155 |
| Lootium | "Customizable Economy \| Store \| Gacha \| Gambling \| Trading \| Custom Currencies \| Items \| Minigames" | pipe list |
| Conquest | "The #1 RPG game bot. Explore, gamble - blackjack slots, craft crazy gear, enter dungeons, rob players for their money" | ~112 |

What they have in common, in the order it matters:

1. **The game name opens the line.** top.gg search matches the description text, so "Oldschool
   runescape", "Jujutsu Infinite", "Escape from Tarkov" are the keywords players type.
2. **One sentence, 100-160 characters.** None of the market or economy bots above write three or
   four sentences in the short description.
3. **Shape:** `game + the data you get + concrete verbs` (Flopper, Tarkov, UnbelievaBoat), or
   `pain + outcome` (JJI Value's "Stop taking bad trades").
4. **A number as proof** when it is impressive: "2.6M+ servers", "180,000 anime cards".
5. **No emoji on utility and market bots.** Flopper, Tarkov Market, Game Deals and JJI Value use
   none; emoji is the register of gacha and anime bots (Karuta, Lumina, Suicaptor).
6. A pipe list reads fast when the features do not connect into a sentence (Lootium).

## 5. Alternatives that were weighed

Short description:

| | Chars | Line |
| --- | --- | --- |
| **A (recommended)** | 112 | Idle Clans market intel. Live sell price, buy order, 24h/7d/30d/1y charts, and a DM when a price crosses your line. |
| B (pain) | 111 | Know the price before you trade. Idle Clans sell prices, buy orders, trend charts and price alerts, in Discord. |
| C (pipe list) | 100 | Idle Clans market data \| sell price \| buy order \| 24h/7d/30d/1y charts \| DM price alerts \| craft or buy |
| D (number) | 112 | All 628 Idle Clans items, priced. Sell price, buy order, trend charts and DM alerts, from one 2-minute snapshot. |

A wins on the shape of the two best bots in this niche. B fails the swap test: any market bot can
write "Know the price before you trade". D spends its punch on `628`, which drifts with every game
patch, and "All ... items, priced" overclaims: only items with a live quote are priced.

Tagline:

| | Chars | Line |
| --- | --- | --- |
| **T5 (recommended)** | 44 | Idle Clans prices, one snapshot, in Discord. |
| T2 (was recommended) | 53 | Sell price, buy order, trend. Idle Clans, in Discord. |
| T1 | 47 | Idle Clans prices, charts and alerts in Discord |
| T3 | 40 | Idle Clans market data, one command away |
| T4 | 26 | The price before you trade |

T4 is the punchiest and the weakest: no product noun, so search cannot match it. T2 was the first
pick and is now demoted: `Sell price, buy order, trend.` is a three-part fragment list, which
`docs/VOICE.md` §Banned shapes names as a tell, and the line spends its characters on nouns a
player already knows. T5 keeps the game keyword first and carries the differentiator (one
snapshot) that no competitor description in §4 can claim.

## 6. Rejected drafts, with the reason

- **The 344-char v1 description** (bullets "628 quoted items ... Facts, not forecasts: the market
  is yours to read"): three sentences for a 200-char box, and its best line sat last, below the
  fold of every card. "Facts, not forecasts" survives as the closing line of a long description,
  not as the opening of a short one.
- **Owner draft, 2026-11-15** (228 chars, three lines: name line, `👉 Community server:`, `👉 Bot
  invitation:`): over the 200-char limit, links in text that top.gg already renders as buttons,
  emoji against the register of every market bot in the niche, and the only product words left are
  "market intel". Its first line was kept for the portal description.
  **Re-read 2026-11-17, for the Developer Portal field instead of top.gg.** The rejection does not
  transfer: the Portal box is 400 chars, its links are not clickable and there is no Support Server
  field beside it, so a raw URL there is the only way to carry the server (`VOICE.md` §Attribution
  now records that exception). Two `👉` markers still say nothing the words do not, and the second
  link duplicates the install button the profile already shows. Advice, owner's call: keep line 1,
  keep one link line, drop the second marker and the invite line --
  `Idle Clans market intel -- sell price, buy order, 24h/7d/30d/1y charts, DM price alerts from one
  2-minute snapshot.` + `Horde server: discord.gg/fepAZKG2Ss`.
- **"Start making profit like a bandit!"**: promises earnings the bot never computes.
- **"Welcome to the Intel Continental"**: a slogan with no product noun is invisible to search.
  Keep it as server-nickname branding, where it costs nothing.

## 7. Open questions for the next phase

1. ~~Pick the short description and tagline~~ -- decided 2026-11-16: the strings in §3, with T5 as
   the tagline (T2 was replaced on a voice rule, see §5).
2. ~~Rename the Discord application~~ -- done 2026-11-17, owner side: name `Dee IdleClans Helper`,
   description `Idle Clans market intel` + `👉 Community server:` + `👉 Bot invitation:`, tags
   `IdleClans | Market | Trend | Chart | Intel`. Advice on trimming that description: §6.
   The tags given are the Portal's; the top.gg set (`economy`, `game`, `utility`, `idle`) is filled
   in step 3, when top.gg is written.
3. Fill top.gg: short description, long description, Support Server field, and the tags
   (`economy`, `game`, `utility`, `idle`). **Deferred 2026-11-17 by the owner** until after the
   first release of the PRD and the bot is hosted in the Horde server: an empty listing behind a
   server with no bot category is a worse first impression than none.
4. The health of the invite link: `scope` must keep `applications.commands`; test it once in a
   clean server with no roles, and confirm the nine commands register within a few minutes.
5. ~~Confirm the community server name~~ -- answered 2026-11-17: it is the **Horde** clan server,
   the clan is `DeeCorp` today and will be renamed. Nothing user-facing names the clan any more
   (the `/help` links field and the showcase button both say `Community server`), so the rename costs
   no code change. Open instead: the bot category (announcements, feedback) does not exist yet.

## 8. Phase archive -- resume trigger

The listing copy work is **paused 2026-11-17 by the owner**, not finished. Everything decided so
far is in §1-§6 and needs no re-research: the surfaces and their limits, the locked facts, the
recommended long description, the Portal description advice, the rejected drafts with reasons, and
the top.gg tag set (`economy`, `game`, `utility`, `idle`).

**Status 2026-12-02:** rows 1 and 5 are no longer blocked -- `v1.8.4` is live and the `DIH`
category exists. The complete marketing ledger (blockers, gaps, debt, open questions), which
also carries items this table never knew about, is `DEFERRED.md` §4; this table stays the
copy-specific subset.

What is **not** done, in the order it becomes possible:

| # | Item | Blocked on |
|---|---|---|
| 1 | top.gg listing (short + long description, Support Server field, tags) | **unblocked 2026-12-02** -- it is now an owner decision, not a dependency |
| 2 | Invite-link health test in a clean server (`scope` keeps `applications.commands`, nine commands register) | nothing -- can run any time |
| 3 | Portal description trim to the 400-char, no-clickable-link shape advised in §6 | owner edit in the Developer Portal |
| 4 | Showcase screenshot retake (current capture shows a raw OAuth URL twice and a "kick then re-invite" line) | the hosted bot in a clean channel |
| 5 | Bot category in the Horde server (announcements, feedback) | **done 2026-11-25** (`DIH` category, B3) |

**Trigger prompt for the next session** (paste as-is, in this repo):

```
Resume the marketing phase for Dee IdleClans Helper.

Read docs/MARKETING-COPY.md in full (it is the record: §1 surfaces, §2 locked facts, §3 the
decided strings, §6 rejected drafts + Portal trim advice, §7 open questions, §8 this trigger),
then docs/VOICE.md and PRODUCT.md for tone and positioning. Do not re-research the listing copy
that is already decided.

Check the §8 table first and tell me which rows are unblocked now (release shipped? bot in the
Horde server? bot category created?). Then do only the unblocked rows, in that order, and stop
before publishing anything -- I fill the Portal and top.gg fields myself. Report what you wrote,
where it goes, and what is still blocked and why.
```

## 9. Channel research and ready-to-post ads (2026-12-02)

Owner picked two channels: **top.gg** and the **official Idle Clans server, forum `3rd-party-tools`**
(`discord.com/channels/926047380263030804/1353606160892297216`, guild `926047380263030804`).
This section records what the forum actually rewards, and the copy that is ready to post. Nothing
here has been posted.

### 9.1 What the forum channel already contains

Six posts exist (read 2026-12-02, counts move). The forum card renders the whole opening post, so
these are the real openers, not summaries:

| Post | Replies | Reactions | Opening move | Visual |
| --- | --- | --- | --- | --- |
| `Idle Clans Sentinel` | 194 | 7 | `A desktop tool for tracking players and clans and personal account growth in Idle Clans.` then `Download` / `What can it do?` / `Privacy & Updates` headings | light UI screenshot |
| `Sentinel Loadouts` | 0 | 1 | terse: what it is, then install steps for BepInEx | dark UI screenshot |
| `Golem Tracker Discord Bot` | 40 | 6 | one line: `looking for some feedback on my golem tracker bot … let me know what you think any features to add?` | dark UI screenshot |
| `Clan Tracker \| Golem drops, shares & Discord updates` | 9 | 3 | problem first: `It started because I wanted our gem and frag tracking out of spreadsheets.` then `What it does`, `Try it here:`, then an explicit limits paragraph and `unofficial community tool` | dark UI screenshot |
| `Idle Clans Skilling Profit Calculator` | 49 | 18 | bullets of what it computes, then `Make the most of your time and become rich!` | UI screenshot |
| `Profit Radar` | 10 | — | opening post deleted; only replies remain | — |

What the channel rewards, in order of strength:

1. **A problem removed, stated in the first line.** The two posts with the most reactions both open
   with the user's situation (spreadsheets, "tracking … growth"), not a feature list.
2. **One wide screenshot of the real UI.** Every post has exactly one thumbnail, 16:9-ish, dark,
   containing actual output. None uses a logo, banner, mockup or carousel.
3. **Honest limits at the end.** The Clan Tracker and the Skilling Calculator both name what the
   tool cannot do; that paragraph is what makes the rest believable.
4. **The thread as a changelog.** Sentinel's 194 replies are mostly the author posting updates.
   The post is not a one-shot ad; it is the tool's home.
5. **A question at the end.** Golem Tracker asked for feedback in one sentence and collected 40
   replies with a single screenshot.

What not to copy: profit framing (`become rich`) — `VOICE.md` §Claims forbids it, and DIH's
differentiator is a number you can check, not a promise. Hype without a screenshot (Profit Radar)
left 10 replies with no original post.

### 9.2 Ready-to-post forum ad (final, awaiting owner review)

Status 2026-12-02: **not posted.** Owner reviews this text first. The post goes in
`3rd-party-tools` (server Idle Clans chính thức, guild `926047380263030804`, channel
`1353606160892297216`) as a **forum post**, so the thread becomes the tool's home.

Why this version and not the earlier draft:

- The forum card shows only the first ~250 characters, so the first sentence now carries the whole
  differentiator instead of setting up a problem. It also drops the "X answers A; it does not answer
  B" shape, which `VOICE.md` §Banned shapes would flag.
- One image (the channel shows exactly one per post), one invite, one source link. The site link is
  left out: `/help` already carries it, and three links in one post reads as an ad.
- The limits paragraph stays: 4 of the 6 posts that got replies have one.
- The "Unofficial community tool" line is last, because the post sits in the game's own server.

**Title** (fits the channel's `Name | what it does` pattern):

```
Dee IdleClans Helper | prices, charts and DM alerts
```

**Body** — paste as-is, then attach image 1 from §9.3:

```
I keep every Idle Clans market snapshot in a database and put it back in Discord, so /graph can draw the last year instead of only today's price.

/price returns the current sell price, the buy order and the 24-hour change.
/graph draws a PNG chart for 24h, 7d, 30d or 1y, with the sell side and the buy side on the same axes.
/watch sends a DM when an item crosses a price you set.
/digest posts your chosen items once a day.

Every answer is cut from the same two-minute snapshot, so two players asking in the same minute get the same number, and a chart posted in chat is the chart everyone else sees.

Add it: https://discord.com/oauth2/authorize?client_id=1569644838012325968&permissions=2147535872&scope=bot%20applications.commands

The invite asks for five permissions, none of them administrative: View Channel, Send Messages, Embed Links, Attach Files, Use Application Commands. It requests no Message Content intent, keeps no message and stores no player data. Source: https://github.com/letiendat1002/dee-idleclans-helper

Where it falls short: the archive only holds the days the bot was polling, so an outage is a gap in the line, and an item added to the market recently has a short chart. Prices are sell prices from the public API, not a forecast.

If you keep a spreadsheet for one item, tell me the item and the columns you track. That tells me what the digest should print first.

Unofficial community tool, not affiliated with Isam Games.
```

**Image 1 (the only attachment).** Screenshot the `/graph` answer for a high-volume item (Coal ore
reads best) in a clean channel: the slash-command line plus the embed with the chart, dark theme, no
other people's names or avatars in frame, cropped to the message. A raw 900×260 PNG alone is too thin
for the forum card; the message screenshot is what every post in that channel uses.

**First replies, in order** (the thread is the asset, not the post):

**First replies, in order** (the thread is the asset):

1. A second screenshot showing `/watch` and `/digest` output.
2. A short "what changed" reply after the next release that touches a command the thread mentions.
3. Answer every "does it track X" question with the actual command output, not a promise.

### 9.3 top.gg listing pack

Rules that shaped this (checked 2026-12-02): short description 3–140 characters (cap at 139 to
satisfy the older "under 140" wording); long description 300–50,000, Markdown and HTML allowed;
up to 12 categories; no native screenshot or video field in the submission flow, so images are
Markdown embeds from a stable HTTPS host; no `/bump` command exists — the recurring action is the
**12-hour vote**, weekends count double; paid auction placement starts at $1 CPM for 1,000
impressions. Sources: top.gg add-bot guide, v1 project schema, the top.gg bot's own "no bump"
notice, and the auctions page.

**Short description (136/139, the §3 string unchanged):**

```
Idle Clans market data in Discord: sell price, buy order, 24h/7d/30d/1y charts and DM price alerts, all from the same 2-minute snapshot.
```

**Categories.** The picker turned out to be a searchable free-text list, not the fixed ten in the
nav; typing a name that does not exist offers `Create category "<name>"`. Submitted set (5):

```
Idle Game, Idle Clans, Game, Utility, stats
```

`Idle Clans` did not exist and was created by the submission, so the tag page leads anywhere for the
next bot that uses it. `Economy` and `Stock Market` were skipped: they pull Discord-currency and
finance bots, not game markets.

**Long description** (start at ~900 characters, not the 50,000 ceiling; links stay in the listing's
own fields per `VOICE.md` §Attribution):

```
Idle Clans prices without opening the game. /price gives the current sell price, the buy order and
the 24-hour change; /graph draws the history as a PNG you can post; /watch DMs you when an item
crosses your price; /digest posts the items you picked, once a day.

## Start in thirty seconds
1. Add the bot. The invite asks for View Channel, Send Messages, Embed Links, Attach Files and Use
   Application Commands.
2. Type /price and pick an item from the list.
3. Type /watch and set the price you care about, or /digest to get one post a day.

## The same number for everyone
Every answer is cut from the same two-minute market snapshot. Two players asking in the same minute
see the same price, and a chart posted in one channel is the chart everyone else sees.

## What the data is
Sell prices from the public Idle Clans market API, archived so the history survives the API's short
window. A day the bot was down has no rows. An item added to the market recently has a shorter line.
Nothing here is a forecast.

## Free, and what that means
The bot is free and takes donations without perks. It is MIT-licensed, requests no Message Content
intent and stores no player data. Source and issues are in the links.
```

### 9.3a What was actually submitted (2026-12-02)

The form is four steps: Application ID, Bot Details, Review, Verification. What went in:

| Field | Value |
| --- | --- |
| Headline | the 136-character §3 string, unchanged |
| Long description | the draft above, 1 227 characters, Markdown headings |
| Categories | `Idle Game`, `Idle Clans` (created), `Game`, `Utility`, `stats` |
| Languages | English |
| Invite URL | `...client_id=1569644838012325968&permissions=2147535872&scope=bot%20applications.commands` (the form's default is `permissions=0`, which would leave `/graph` unable to attach its PNG) |
| Repository | `letiendat1002/dee-idleclans-helper` (the field takes the path, prefix is fixed) |
| Support URL | `fepAZKG2Ss` (the field is a `discord.gg/` invite prefix, so GitHub issues cannot go here) |
| Website | `https://letiendat1002.github.io/dee-idleclans-helper/` |
| Note for reviewer | empty |

One claim was wrong in the submitted text and must be fixed on the page (edit is allowed while in
queue): it said "reads no message content", but the bot holds `GuildMessages` and reads the content
of a message that mentions it (Discord delivers that without the privileged intent). Correct wording:
"requests no Message Content intent and stores no player data".

Status: **in the verification queue**, 1-2 weeks, page 404s until approved. The draft card already
renders the new headline, so the save took.

Two form behaviours worth knowing: a re-render (opening the category picker) restores the **saved**
values over anything typed with a script, so text must be typed through real key events; and the
"Please fix the following issues" list renders even when the four items are satisfied. The only real
blocker was the unchecked "my bot needs to be online to pass review" box.

**Screenshots, in this order** (3 PNGs, embedded with Markdown after the first paragraph; host on the
site, not Discord CDN):

1. `/graph` output for a high-volume item, full chart with both sides visible.
2. `/price` response, readable at mobile width.
3. `/watch` DM and `/digest` post in one frame.

No video: the submission flow documents no video field, and the chart PNG is the demo.

**Votes:** no vote rewards at launch — a read-only price utility has nothing to gate, and gating core
commands would contradict the promise. Put the Vote link in the listing, mention the 12-hour window
in the post-release forum reply only, and never reward reviews (top.gg forbids it).

**Paid:** skip. The $1 CPM floor needs 1,000 impressions before it does anything.

**Server count:** top.gg only shows what the bot posts; the docs say fresh stats help ranking and
publish no weight. Needs a small autoposter (startup + `guildCreate`/`guildDelete`, daily heartbeat)
and a token from the owner — tracked as `DEFERRED.md` §4 MK-B5.

### 9.4 Checklist before either post

- [ ] Screenshot 1 is the real `/graph` output, 1200–1600 px wide, dark UI, no cursor, no personal data.
- [ ] Invite link in the post decodes to five permissions and `scope=bot applications.commands`.
- [ ] Forum post: confirm the account can create a post in `3rd-party-tools` (no staff approval seen, but the six existing posts do not prove who may post).
- [ ] top.gg: bot is public, online, responds to `/help`, and the reviewer note lists one valid item name per command.
- [ ] Nothing in either text promises profit, and neither leads with "free".


### 9.5 Targets and the proof bar (agreed 2026-12-02)

Baseline measured that day: **1 guild** (the Horde server), **0** top.gg listing, **0** forum replies,
headline 136/140. The channel's six posts sat at 194 / 49 / 40 / 10 / 9 / 0 replies.

Target for 30 days, one axis only (reach, not features):

| Metric | Target | Where it comes from |
| --- | --- | --- |
| Guilds outside Horde | **25** (25× baseline) | `bot_daily.guilds` (migration `021`), also the number posted to top.gg |
| Activation | **≥60%** of new guilds run ≥1 command within 7 days | `bot_daily.commands` is per-day total only, so per-guild activation needs one more column later; treat this row as open |
| Forum thread replies | **≥40** | count in the thread |
| top.gg | accepted on the first submission, no rejection | queue status |
| Claims | **0** that cannot be reproduced by a command or a query | the table below |

Claim to evidence, for every number that appears in an ad or the listing:

| Claim | Proof |
| --- | --- |
| same 2-minute snapshot | `price_snapshots.captured_at` gap check (largest gap 6 min over 24 h, 2026-11-25) |
| history beyond the API window | `SELECT min(captured_at) FROM price_snapshots` |
| a day the bot was down has no rows | `SELECT day FROM bot_daily` plus the snapshot gap query |
| no Message Content intent, mentions only | `GatewayIntentBits` = `Guilds` + `GuildMessages` in `src/index.ts`; Discord delivers a mention's content without the privileged intent, and `privacy.md` states no content is stored. Do **not** write "never reads message content": it reads the message that mentions it |
| five permissions | decode `permissions=2147535872` |
| free, MIT | `LICENSE`, no paywall code |

Invariants that may not be traded for a number: no fake stats, no profit claims (`VOICE.md`), no
review incentives, no vote-gated core commands, no paid placement, no bulk DMs, free + MIT + read-only,
and the trailing "unofficial" line when posting inside the official server.

If 25 is not reached, the honest floor is the funnel: listing/thread views → installs → activated
guilds. Install/view below 2% means the offer is wrong, so fix the ad before buying reach.
