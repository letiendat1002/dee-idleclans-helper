# Deferred work — ledger và trigger để quay lại

Who reads this: an agent deciding whether a known problem can wait, or picking up a parked item — when: before re-opening one, and before planning the next phase.
Neighbours: [ROADMAP.md](ROADMAP.md) · [CONVENTIONS.md](CONVENTIONS.md) · [MARKETING-COPY.md](MARKETING-COPY.md) · [DISCORD-TESTING.md](DISCORD-TESTING.md).

Cập nhật 2026-11-29. Đây là **nơi duy nhất** liệt kê những việc đã cố ý hoãn, để một phase sau
không phải dựng lại lý do từ đầu. Không có việc nào ở đây là "quên": mỗi mục ghi rõ vì sao hoãn,
điều kiện mở, cách chạy, và một prompt dán-là-chạy ở §5.

Quy ước: khi một mục xong, xoá nó khỏi file này và thêm một dòng vào changelog
`docs/ROADMAP.md` §5. Không để hai nguồn sự thật.

## 1. Blocker — chỉ owner làm được

| # | Việc | Vì sao hoãn | Mở khi |
|---|---|---|---|
| B2 | ~~`deploy.timer` bật chờ release đầu~~ — **đóng 2026-11-23** | timer tự deploy `9b502dc` lúc 11:08 ngay sau khi publish, trước khi có tag: đúng cái ADR-2 loại bỏ | đã `disable --now`; release chạy tay theo `CONVENTIONS.md` §8.3. Không bật lại |
| B3 | ~~Discord/Horde: tạo category bot (announcements, feedback)~~ — **đóng 2026-11-25** | category `DIH` sống trên Horde: `dih-announcements`, `dih-updates` (webhook tự động), `dih-roles`, `dih-suggestion`, `dih-bug-reports` (forum), `bot-archive`; kênh dùng chung `idle-market` (digest), `idle-bots`, `idle-vault` (`/vault` clan `DeeCorp`) | đóng — bản đồ channel + quyền trong `docs-private/HORDE-SERVER.md` |
| B4 | ~~Donation rails: Ko-fi handle~~ — **đóng 2026-11-25** (VietQR **đã chốt bỏ** 2026-11-21) | `ko-fi.com/letiendat1002` sống (HTTP 200, "Support HRDDee", PayPal đã liên kết); `/help` trỏ Ko-fi từ `1.5.1`, README + `FUNDING.yml` có cả hai kênh; bio Ko-fi đã viết | đóng — còn owner: lần nhận tiền thật đầu tiên (payout) |
| B5 | ~~Bật GitHub Sponsors~~ — **đóng (profile) 2026-11-25** | profile công khai `github.com/sponsors/letiendat1002` (tier tháng + one-time + custom, verified 200); `FUNDING.yml` trỏ đúng handle | còn owner: Stripe onboarding/payout và lần nhận tiền thật đầu tiên |
| B7 | ~~Discord App Verification~~ — **đóng 2026-11-25, Discord duyệt** | code: `site/privacy.md`, `site/terms.md`, Pages build từ `production`, footer `/help` có 2 link (PR #55). Portal: 2 URL đã lưu và đọc lại sau reload, description + 5 tag + install link có sẵn; app thuộc Team, owner qua Identity Verification, dev email verified + 2FA, 2 affirmation | **owner xác nhận app đã verify** — trần 100 server của bot chưa verify không còn áp dụng. Còn lại là việc App Directory: bật Community cho support server rồi submit listing |
| B6 | ~~Rotate token của **DIH Dev**~~ — **đóng 2026-11-25, không làm** | owner quyết bỏ: token chỉ nằm trong `.env.dev` (untracked) và app dev chỉ ở guild test; đổi token không mua thêm gì cho một app không phục vụ ai | đã xoá runbook riêng trong ops notes; nếu sau này app dev được mời vào server thật thì mở lại mục này |

Việc rotate credential đã bị owner bỏ (2026-11-25); checklist release riêng của operator không còn bước
rotate, và không tạo mục riêng cho nó ở đây.

## 2. Gap — đã kiểm nhưng chưa chứng minh trên đường thật

| # | Gap | Trạng thái 2026-11-17 | Cách đóng |
|---|---|---|---|
| G1 | ~~`deploy.sh` chưa từng deploy thật~~ — **đóng 2026-11-23** | hai lần chạy thật: 11:09 (timer, `9b502dc`) và 12:28 (tay, `d853c69`); health + schema + smoke Discord đều qua; backup trước deploy chạy; nhánh rollback vẫn chưa kích hoạt lần nào | đóng; lần đầu rollback xảy ra thì ghi vào đây |
| G2 | 2 nhánh live của control | **đã chạy xong 2026-11-17**: bucket 5/phút trả `Slow down. Try again in 37s.`; deny `Send Messages` trả `I need Send Messages in this channel to post there.` | đóng; chi tiết `DISCORD-TESTING.md` §6 |
| G3 | 6 invocation **hợp lệ** trong 1 phút (bucket) | **đóng 2026-11-21**: probe trong container gọi limiter 6 lần — 5 pass, lần 6 trả `Slow down` kèm log `[RATE]`; cùng nhánh được phủ trong `RateLimiter.test.ts` | — |
| G4 | CI ≠ docker image (alpine/Dockerfile drift) | **đóng 2026-11-21**: image tự compile từ `src` (multi-stage), không còn đường ship `dist` cũ của host | smoke sau G1 vẫn nên chạy `docker compose build bot` |
| G5 | ~~Migration chạy trong bot lúc boot, lỗi chỉ ghi log~~ — **đóng 2026-11-28 (v1.7.1)** | health gate không thấy migration fail | `deploy.sh` so migration mới nhất trên đĩa với `schema_migrations` và rollback khi lệch. Chạy thật hôm nay: `015` → boot áp `016_insight_deliveries`, gate đọc đúng `016_insight_deliveries` rồi mới ghi `.deployed-sha` = `a69401ee`. Process vẫn sống để log/heartbeat thấy (chủ đích, `ARCHITECTURE.md` §3); gate ở tầng deploy là thứ bù lại |
| G7 | ~~`scripts/backup-db.sh` không có test tự động~~ — **đóng 2026-11-28 (PR #130)** | 8 ca chạy bằng stub `docker`/`rclone`/`curl` trong `scripts/backup-db.test.sh`: dump lỗi không để lại file hay `.part`, cửa sổ `KEEP` giữ đúng 7, archive tháng chỉ ghi một lần, thiếu rclone thì WARN và vẫn exit 0, có rclone thì copy + prune 30 ngày, ping chết thì WARN, ping sống thì báo; CI chạy cạnh `deploy.failure.test.sh` và `dev-stack.test.sh` | đóng — mở lại nếu `backup-db.sh` đổi cách dump (ví dụ chuyển sang `pg_dump -Fc`) |
| G8 | ~~Chưa có 24 h phủ đủ nhịp poll~~ — **đóng 2026-11-25** | **đo lại trên host:** 453 458 dòng trong 24.0 h (11-24 03:10Z → 11-25 03:08Z), **0 khoảng trống > 20 phút**, gap lớn nhất **6 phút** (đúng cửa sổ deploy 1.3.0). Trước đó trên laptop: 45% nhịp 2 phút, 5 gap > 20 phút | số đã ghi `ROADMAP.md` §2; không cần mở lại trừ khi host ngủ/đổi lịch |

| G9 | Dev stack đã được bấm thử lệnh thật | **đóng 2026-11-22**: `/help` trả embed Commands (Market `/price`, `/graph`), `/price Spruce log` trả `27g · 27,334 units` / buy `25g · 4,182 units` / `snapshot 13:41 UTC`, `/graph` 24h → menu 7 days → về 24h đổi tại chỗ | — |

| G10 | Restore trên **máy trắng** (kịch bản mất host) | **đóng 2026-11-24**: drill trên laptop từ object B2 thật — tải 24 MB (5 s), postgres mới (3 s), `psql` restore 1,83 M snapshot + 5 677 `price_daily` + 1 009 item (9 s, 0 lỗi), `npm run migrate` báo skip đủ 11 migration, spot-check `Teak log` = 64g @ 04:59:37Z với 1 801 dòng 7 ngày. Không đăng nhập Discord (tránh đá session bot dev đang chạy). Tổng ~17 s + verify | đóng; stamp `.last-drill` trên host **không** đổi vì drill chạy trên máy khác — lần drill *trên host* kế tiếp vẫn theo lịch tuần |
| G11 | ~~Insight findings claimed by the first channel that posts~~ — **đóng 2026-11-28 (v1.7.1)** | `claim` cũ chạy `UPDATE insights SET status='sent', channel_id=$1` nên finding thuộc về **một** channel; đo trên Postgres rời: A nhận 3, B nhận 0, và A luôn đi trước vì `listSubscriptions` sắp theo `created_at` | migration `016_insight_deliveries.sql` + `undeliveredFor` lọc `NOT EXISTS` delivery của chính channel, `markDelivered` ghi **sau** khi post thành công (post bị từ chối thì tick sau gửi lại); `expire` giữ row `sent` tới hết cooldown 72h. Đo trên Postgres 16 rời: A và B cùng nhận 3, A gọi lần hai 0, row sent 48h còn / 96h bị xoá / queued 30h bị xoá |
| ~~G12~~ | ~~Insight có thể post finding cũ tới ~24h~~ — **đóng 2026-11-29** | `undeliveredFor` lấy mọi finding còn trong TTL 24h nên channel vừa subscribe có thể nhận trạng thái từ hôm qua | Đã thêm `i.fired_at >= (SELECT created_at FROM insight_channels WHERE channel_id = $1::bigint)`: finding sinh ra trước channel bị bỏ, test trong `InsightStore.test.ts`. Không rút `QUEUE_TTL` vì channel interval 12–24h sẽ đói |

## 3. Tech debt

| # | Debt | Mức | Ghi chú |
|---|---|---|---|
| D1 | Rate window (Redis) + cooldown share (RAM) giả định **một process** | trung bình | lên multi-instance thì chuyển cả hai sang Redis; luật đã ghi `CONVENTIONS.md` §6.5 |
| ~~D3~~ | ~~`statement_timeout` 15s chưa đo với backfill lớn~~ — **đóng 2026-11-29 sau khi đo** | — | Postgres 16 rời, **13,6M dòng** `price_snapshots` (630 item × 30 ngày × poll/2 phút): rollup 30 ngày **một câu = 28,5 s** ⇒ bị cancel ở 15 s; 7 ngày = 8,8 s; 1 ngày = 1,3 s. Book rollup 720h một câu ≈ 44 s (48h = 2,9 s). Sửa: rollup **1 ngày/câu** (41 s tổng, mỗi câu 1,4 s) và book rollup **48h/câu** (44 s tổng, mỗi câu 2,9 s); re-run khi đã rollup = 0 dòng. Guard: test đếm 30 câu và 15 chunk. |
| D4 | ~~CI không chạy `npm run coverage`~~ — **đóng 2026-11-24 (v1.0.3)** | thấp | CI chạy `npm run coverage` và `vitest.config.ts` giữ ngưỡng 84/71/85/85, đặt dưới mức thực tế để chặn tụt chứ không phải mục tiêu |
| D5 | `.env` nằm ở nhiều chỗ: checkout workspace (stack đang chạy), checkout deploy riêng (chép tay mode 600), và `.env.dev` cho app dev | thấp, dễ sai | mỗi lần rotate phải sửa đúng file của stack đang chạy; `.env.dev` là app khác nên token khác. Kiểm bằng token prefix khi nghi ngờ (không chép prefix vào repo) |
| ~~D6~~ | ~~T4 "docs consolidation" queued (11 docs)~~ — **đóng 2026-11-29 sau khi soát** | — | 11 doc đã soát: mỗi file có "Who reads this" riêng và không lặp luật; `AGENTS.md` là bản đồ, `CONVENTIONS.md` §9 giữ đúng 2 sự thật không có trong file này (deploy checkout, CI ≠ image host). Không còn đoạn nào đáng gộp — gộp thêm chỉ là đổi chỗ |
| D7 | ~~`systemError` là export không dùng~~ — **đóng 2026-11-24** | trivial | không còn trong `src/`; oxlint (`no-unused-vars`) giữ loại này khỏi quay lại |
| ~~D8~~ | ~~Depth strip cho chart (dải low/high mỗi cột)~~ — **đóng 2026-11-29** | — | Vẽ ribbon low–high mỗi bucket ở alpha 14% **sau** wash và **trước** line, nội suy giữa 2 bucket để không bị bậc; scale giá giờ lấy cả low/high nên ribbon không thể rơi ra ngoài plot. Không phải candlestick: không có open/close. Ảnh kiểm: `/tmp/opencode/chart-band.png` lúc làm, test `chartHistory.test.ts` đếm cột ribbon |

| ~~D17~~ | ~~Prettier chưa áp dụng~~ — **đóng 2026-11-29: PR #138** | — | Cấu hình `prettier` nằm trong `package.json` (single quote, 100 cột); 69 file reformat trong một commit riêng; `npm run format:check` chạy sau `lint` trong CI. Không đổi logic: typecheck, 531 test, lint, build đều xanh |
| ~~D18~~ | ~~Bảng subscription không có cột phân biệt bot (`app_id`)~~ — **đóng 2026-11-29: won't do** | — | Cột này chỉ tách được hai bot **dùng chung một DB**; hai bot theo topology đã ghi (`docs/ENVIRONMENTS.md`: prod và dev có DB riêng) vẫn đăng trùng vì mỗi DB có row riêng — sự cố 2026-11-24 là dev trỏ vào DB prod (D5), không phải thiếu cột. Giữ ràng buộc "1 bot / guild" ở `DISCORD-TESTING.md`; mở lại chỉ khi thật sự chạy 2 bot trên 1 DB |
| D19 | ~~`docs-private/` nằm ngoài git (không versioned)~~ **đóng 2026-11-24** | — | đã tạo repo private `letiendat1002/dee-idleclans-private` chứa `docs-private/`, `tasks/`, `ops/`; có hook chặn token/mật khẩu trước commit. Host path/ID vẫn chỉ sống ở đó |
| ~~D20~~ | ~~**Track Market Insights (T11) parked**~~ — **đóng 2026-11-27: đã ship `v1.7.0`** | — | Bốn câu chốt trước khi code đã có đáp án trong bản ship: interval mặc định **240 phút**, floor **60**; retention raw **30 ngày** (`MarketService.RETENTION_DAYS`) và `book_hourly` giữ vĩnh viễn; seasonality gate **không cần** vì chỉ một pattern (dry sell side) sống qua gate 94%; **tạo channel mới** `「💡」idle-market-insight` thay vì rename. Bằng chứng: deploy `b212b2e5`, tag `v1.7.0`, card thật `1575879924399472812`; PR2 trade side đóng bằng số đo (D22) |
| ~~D21~~ | ~~**Market Insights: `book_flipped` và `pinned_at_edge` không ship**~~ — **đóng 2026-11-29: won't ship** | — | Replay 8 ngày production (638 item, 125 853 giờ): persistence +6h của flip **81%**, pinned **78%**, gate ≥90% mỗi pattern; đã tune hết đường (|I| ≥ 0,65; move ≥ 40%; width ≥ 1,2; cửa sổ 6h) và đo lại bằng đúng đại lượng card. Chỉ mở lại nếu có định nghĩa persistence khác ("7-day high vẫn đứng"), horizon ≠ +6h, hoặc owner **chấp nhận** 1/5 card cũ. Code cũ ở PR #102; tái lập: `npx tsx scripts/insight-replay.ts <export> --days 8` |
| ~~D22~~ | ~~**Market Insights PR2 — trade side**~~ — **đóng 2026-11-27 sau khi đo** | — | Đo trên **150 item thanh khoản nhất** từ trade history 7 ngày của game (bucket 6 giờ, không cần ingestion): **volume spike** (≥5× median, ≥50 units) = **34,4 firings/ngày**, chỉ **45%** còn bận ở bucket kế tiếp; **price move** (|Δ| ≥ 30%, ≥30 units hai bucket) = **23,1 firings/ngày**, chỉ **66%** giữ được ≥ một nửa move sau 6 giờ. Cả hai dưới ngưỡng 90%; 101/120 item có ít nhất một firing ⇒ nhiễu, không phải tin | Đóng: không pattern trade nào qua gate, không ship gì. Ghi chú cho lần sau: volume spike là **fact** chứ không phải **state** (card "đã giao dịch N units" luôn đúng nên "persistence" không áp dụng), và 34/ngày là quá nhiều cho cap 4 giờ — muốn mở lại phải có tiêu chí khác, không phải nới ngưỡng. Cách đo tái lập: `getTradeHistory(id,'7d')` + median volume + so bucket kế |
| ~~D23~~ | ~~**7 command còn ACK sau `rateLimiter.check`**~~ — **đóng 2026-11-27** | — | đã ACK trước mọi I/O ở `/price`, `/graph`, `/unwatch`, `/watchlist`, `/digest`, `/vault` và nút share (PR #110); range menu `deferUpdate` trước rồi báo từ chối bằng follow-up nên không xoá chart. `/watch` là ngoại lệ có lý do: nó mở modal, mà một interaction đã defer thì Discord không cho mở modal — rủi ro còn lại chỉ ở riêng lệnh này |
| ~~D9~~ | ~~`vault_events` ghi **trước** khi post: một batch lỗi Discord là mất luôn~~ — **đóng 2026-11-25** | — | Bảng `vault_deliveries` (migration 012) ghi `(clan, event_key, channel_id)` **sau** khi channel nhận message; tick sau đọc `undeliveredFor` nên post bị từ chối được thử lại, không mất. Prune dọn delivery khi event bị prune. Test: `retries an event the channel refused instead of losing it` |
| ~~D10~~ | ~~`price_daily` có ngày dựng từ một poll; card daily không in `samples`~~ — **đóng 2026-11-29: không còn card daily** | — | Chart v3 đọc bucket history của vendor (`getTradeHistoryCached`), nên footer `samples` không có card nào để gắn. `SnapshotStore.dailyHistory()` đã **xoá 2026-11-29** (không caller). Bảng `price_daily` **giữ**: `SnapshotStore.pruneOlderThan` đọc nó để chỉ xoá ngày đã rollup, nên xoá bảng là mất luôn cổng an toàn đó. Khi thêm range cần nó thì viết lại reader kèm footer samples |
| ~~D12~~ | ~~Budget 5/phút cho lệnh lệch chi phí~~ — **đóng 2026-11-29: không đổi** | — | Mỗi lệnh đã có bucket **riêng** (`dee:ratelimit:<command>:<user>`), nên `/graph` không ăn budget của `/price`. Đo trên production: `docker logs --since 168h` có **0** dòng `rate limited` trong 7 ngày ⇒ chưa ai chạm 5/phút, hạ `/graph` xuống 3 chỉ là rủi ro không có bằng chứng. Mở lại khi log `[RATE]` có `graph` |
| ~~D13~~ | ~~`autocomplete` của `/digest` và `/vault` không kiểm tra quyền~~ — **đóng 2026-11-29: giữ nguyên** | — | Chúng chỉ liệt kê kênh/clan của chính server, thứ mọi member đã thấy trong danh sách kênh; thêm một lần gọi quyền mỗi lần gõ không bảo vệ thêm gì |
| ~~D29~~ | ~~Chart daily chỉ có 6–7 ngày~~ | **đóng 2026-11-23** | Panel traded riêng đã có: `/graph` v3 vẽ đúng series history (avg traded price + volume), 4 range 24h/7d/30d/1y, nhãn `traded` — không trộn trục ask. Luật cũ vẫn giữ: **không backfill `price_daily`** từ endpoint này (giá khớp ≠ ask); `price_daily` chỉ phục vụ alert/digest. Chi tiết bucket + giới hạn ở `CHART.md` |
| ~~D15~~ | ~~`price_snapshots` giữ 30 ngày rồi prune, **không archive**~~ — **đóng 2026-11-29: giữ 30 ngày (a)** | — | Trần ~13,6 M dòng ≈ **2,0 GB**, churn ~24 GB/năm trên đĩa còn 206 GB; prune chỉ xoá ngày **đã có** dòng trong `price_daily` nên không mất dữ liệu chưa rollup. Archive B2 và hạ 14 ngày không mua gì ngoài việc mất 16 ngày audit. Mở lại khi DB > 1 GB hoặc dump > 64 MB |
| D16 | ~~Collector tách khỏi Discord bot~~ — **đóng 2026-11-25** | Bước 1 xong 2026-11-22 (`src/collector.ts` + service `collector`). **Bước 2 xong 2026-11-23**: stack production chạy trên host (bot + collector + postgres + redis, `restart: unless-stopped`), 3 timer ops, rclone B2; deploy theo §8.3, `.deployed-sha` làm bằng chứng. G8 đóng bằng số đo 24 h trên host | — |
| ~~D25~~ | ~~Mẫu giá ngoài domain bị vẽ dính mép~~ | **đóng 2026-11-22** | Chọn (a): mẫu nằm **hoàn toàn** ngoài domain không vẽ nữa (đường đứt tại đó, caption giữ số mẫu bị cắt), mẫu lấn một phần vẫn vẽ + clamp, dot "giá mới nhất" mất khi chính nó ngoài thang. Chestnut log 24h kiểm lại: 93 mẫu dưới `100g` không còn vẽ thành đường phẳng ở `100g`. Luật ghi ở `CHART.md` §Reading the line + `UI-DESIGN.md` |
| ~~D11~~ | ~~Reboot không tự lên~~ — **đóng 2026-11-25** | — | Không còn áp dụng: stack rời laptop sang host 2026-11-23. Host chạy native Docker (`systemctl is-enabled docker` → `enabled`) và cả 4 container khai `restart: unless-stopped`. **Chưa reboot-test trên host** — hạng mục này chỉ đóng hẳn khi có một lần reboot thật |
| ~~D27~~ | ~~Chỉ tự lên không cần đăng nhập thì cần native Docker engine~~ — **đóng 2026-11-25** | — | Đã xảy ra cùng lúc với việc dời host: production chạy Docker engine native trên server (`docker.service` enabled), không còn Docker Desktop/`graphical-session.target` |
| ~~D28~~ | ~~Ops script chạy từ **dev tree**, deploy chạy từ checkout deploy~~ | **đóng 2026-11-23** | `DEPLOY_DIR` của các unit ops đã trỏ vào checkout deploy thay vì cây dev, nên `git switch` ở cây dev không còn đổi script mà backup/watchdog/drill chạy; code đổi chỉ có hiệu lực từ release kế tiếp. Chứng minh: `dee-idleclans-backup.service` chạy 22:07:39 upload OK từ checkout đó, `dee-idleclans-drill.service` chạy 22:08:51 ghi marker `items=1009 price_snapshots=1568238` |
| ~~D26~~ | ~~Restore drill chưa có lịch~~ | **đóng 2026-11-23** | `deploy/dee-idleclans-drill.{service,timer}` chạy `restore-drill.sh` ngày 1 mỗi tháng (`Persistent=true`); lượt pass ghi `$BACKUP_DIR/.last-drill`, và `watchdog.sh` DM khi marker cũ hơn 45 ngày — drill ngừng chạy cũng bị bắt. Lượt chạy thật qua systemd 2026-11-23 22:08:51: `items=1009 price_snapshots=1568238 schema_migrations=10` |
| D30 | **`dry_sell_side` không thể vừa hữu ích vừa bền** — đo 2026-11-29, số ở dưới | trung bình | Đo trên `book_hourly` production 8 ngày (638 item, 155 230 giờ-item): pool thanh khoản rank 101–300 theo ask volume 7 ngày (sàn **1 285 unit**) có **9** lần sell side trống ngay sau một giờ có offer, chỉ **1/8 = 12,5%** còn trống sau 6 giờ (gate 90%, cùng kiểu fail như D21); pool top-100 (sàn **2 040 856 unit**) **0** giờ trống trong 17 500 giờ-item. Ngược lại chỉ **17** item có đợt trống ≥24h trong 8 ngày, và chỉ **1** đạt sàn thanh khoản — card thật 2026-11-29 là `Elite secateurs`, **140 unit/tuần**. Kết luận: pattern chỉ bền khi item **không ai mua**. Đã làm: sàn `MIN_ASK_VOLUME` 20 → **1 000** (dòng top-300), copy bỏ "ranked by market volume" và chuyển cadence xuống footer. **Chốt hướng 2026-11-29 (design, chưa code):** giữ `/insight` nhưng đổi **nguồn sự thật sang lịch sử giá** (price-history engine: percentile/range/MAD trên bucket, residual so với chợ) — plan of record: `tasks/market-insights-v2/IMPLEMENTATION_PLAN.md`. Biến thể **book-state feed** (depth hai phía) **đã bị loại** vì nó chỉ mô tả lại `book_hourly`, không phải lịch sử giá, và trùng việc `/graph` đã làm. Các **luật UX** của bản review vẫn áp dụng: universe count trên scope line, state-vs-event, `/insight preview` làm liveness proof, không xoá subscription âm thầm. Mức 3 để sau; nếu replay production fail hết gate thì chuyển Mức 2 (xoá `/insight`). Đo trên dev 2026-11-29 (là lý do đổi): 295 item đạt sàn, **0** item trong số đó khô 24h |
| D31 | **Gate đo trên lịch sử giá thật: không pattern nào qua** — đo 2026-11-30 | chặn bật posting | `scripts/insight-measure.ts` replay 30 ngày trên dev (630 item có bucket, 16 365 bucket `30d`; chỉ **18/30 ngày** đo được vì feature cần 14 bucket): `history_position` 1 585 findings / **59 %** (gate 0.80) · `isolated_move` 35 / 9 % · `volume_regime` 2 firings (cần ≥ 20) · `timeline_event` 1 179 / 52 % (gate 0.70). ~155 findings/ngày so với cap 2 ⇒ cap luôn kín trên ngày đo được. Đã làm: Task 0–12 merge (PR #150–#153), posting **không bật**, `/insight preview` để soi. Số đầy đủ + cách đọc: `tasks/market-insights-v2/MEASURE-RESULTS.md`. **Owner quyết ở Task 13:** (1) chỉ ship state và hạ gate/làm rộng decile, (2) tách gate cho event — đo "độ lớn còn giữ" thay vì "sự kiện lặp lại", metric mới phải ghi vào `docs/MARKET-INSIGHTS.md` trước khi dùng (§2.3), (3) ship cơ chế, giữ posting tắt (hiện tại). Gate "claim còn đúng ở lần quan sát sau" đúng cho state nhưng **sai bản chất cho event**: isolated move *định nghĩa* là không lặp, new low *phải* bật lại. Ba lỗ phát hiện khi rà doc, phải đóng trước khi bật: `InsightStore.featuresFor` **không** lọc `scan.PERIODS = ['30d']` nên row `1y` cũng được detect; `suppressEchoes` có hàm nhưng **không được gọi** trong pass; `TradeIngest` **không** được `src/index.ts` khởi động (chỉ backfill CLI chạy) ⇒ prod không tự làm mới `trade_buckets` |

### Đã soát 2026-11-25 — quyết định cho từng mục (không làm mục nào trong lượt này)

Lý do soát: owner yêu cầu xử lý debt "properly". Kết luận là **không mục nào đáng một đợt code
riêng**; mỗi mục có trigger rõ để quay lại, và số đo đủ để không phải suy lại.

| # | Quyết định 2026-11-25 | Mở lại khi |
|---|---|---|
| ↳ D1 | Giữ một process. Multi-instance là thay đổi thiết kế (rate window + cooldown sang Redis), không phải fix | có nhu cầu chạy ≥2 instance |
| ↳ D3 | ~~`statement_timeout` 15 s giữ nguyên~~ — **đóng 2026-11-29** | — | Không nâng timeout: chia câu lệnh cho vừa ngưỡng (bảng tech debt D3). Log `canceling statement due to statement timeout` không còn là đường fail của rollup |
| ↳ D5 | Giữ 3 chỗ `.env`; bản đồ file nào thuộc stack nào đã ở `OPERATIONS.md` §1. Không gộp: gộp dễ làm dev trỏ nhầm DB production | rotate credential lần tới |
| ↳ D8 | ~~Không thêm dải low/high~~ — **đóng 2026-11-29: đã vẽ ribbon** | — | Owner yêu cầu thấy độ rộng giá trong một bucket; ribbon low–high nay ở `chartHistory.ts`, `CHART.md` ghi quyết định |
| ↳ D10 | ~~Không thêm `samples` vào footer~~ — **đóng 2026-11-29: obsolete** | — | Không còn card daily để gắn footer; chart v3 đọc history của vendor. `dailyHistory()` chưa có caller |
| ↳ D12 | ~~Giữ budget 5/phút chung~~ — **đóng 2026-11-29: 0 refusal/7 ngày** | log `[RATE]` có `graph` | Budget vốn đã per-command; không có bằng chứng cần siết |
| ↳ D6 | ~~T4 docs consolidation~~ — **đóng 2026-11-29** | — | 11 doc đã soát; mỗi doc một reader, không lặp luật. Không gộp thêm |
| ↳ D13 | ~~autocomplete không kiểm quyền~~ — **đóng 2026-11-29: giữ nguyên** | — | Không bảo vệ thêm gì: chỉ liệt kê thứ member đã thấy |
| ↳ D21 | ~~2 pattern Market Insights~~ — **đóng 2026-11-29: won't ship** | định nghĩa persistence khác, horizon ≠ +6h, hoặc owner chấp nhận 1/5 card cũ | Đo 8 ngày prod: flip 81%, pinned 78% < gate 90%, đã tune hết đường |
| cap | **Một channel/server cho digest và insight** — chốt 2026-11-29, owner **từ chối** nâng | owner đổi ý | `MAX_CHANNELS_PER_GUILD = 1` ở cả `DigestSettings` và `InsightSettings`; không có kế hoạch nâng |
| ↳ D15 | ~~Giữ 30 ngày (a)~~ — **đóng 2026-11-29** | DB > 1 GB hoặc dump > 64 MB | Đo 2026-11-25: 2 393 710 dòng, 353 MB (80 B/dòng heap), 452 458 dòng/ngày ≈ 67 MB/ngày ⇒ trần ~2,0 GB, churn ~24 GB/năm trên đĩa còn 206 GB |
| ↳ D17 | ~~Không áp Prettier~~ — **đóng 2026-11-29: PR #138** | — | Reformat 69 file trong một commit riêng + `format:check` trong CI, đúng như điều kiện đã ghi |
| ↳ D18 | ~~Không thêm `app_id`~~ — **đóng 2026-11-29: won't do** | hai bot chạy chung **một** DB | Hai bot hai DB vẫn trùng bài; sự cố cũ là dev trỏ DB prod (D5) |
| ~~D24~~ | ~~**Insight báo cả item mỏng**~~ — **đóng 2026-11-28: sàn `ask_volume` 7 ngày ≥ 20 đã ship ở `v1.7.1`** | — | Vấn đề đo trên card thật: `Refined scimitar` **2g** (6 unit ask/7 ngày), `Refined heavy hammer` (2 unit), `Superior club` (12 unit) trong khi `Elite hammer` 64 unit và `Otherworldly Secateurs` 113 unit ⇒ **3/6 stanza là item gần như không ai mua** (kết luận trước đó "card toàn item có giao dịch thật" sai). Đo lại bằng replay 8 ngày production (`scripts/insight-replay.ts --days 8`, 637 item, 155 giờ đóng) **trước và sau khi thêm `--min-ask-volume 20`**: không sàn 1,38 accepted/ngày, persistence 94% (313/344); có sàn **0,63 accepted/ngày**, **92%** (147/160) — vẫn qua gate 90%, và card đã post giữ 100% trong mẫu nhỏ. Nên ship đúng ngưỡng 20 trong `InsightStore.produce` (`MIN_ASK_VOLUME`). Lọc đúng hơn bằng trade volume thật vẫn cần bảng `trade_daily` + collector (`price_daily` chỉ có OHLC + samples; `getTradeHistory` là HTTP, không dùng được trong `produce`) |

Đã đóng trong đợt 2026-11-17 (giữ lại để không mở lại): v1 tables (migration 010, cả hai DB),
`dist` cũ ship nhầm (build xoá `dist` trước), 4 bản copy permission check → `canPost`, pool thiếu
timeout/listener, 2 bản shutdown, copy slow-down sai `0/5`, `AGENTS.md` mô tả thiếu `/price`,
`/graph`, `/vault`, `ROADMAP` nói sai `/buy-or-craft` chưa có nút.

Đã đóng 2026-11-21: **`dist` cũ ship nhầm theo đường `docker compose build`** (image tự compile —
mục 2026-11-17 chỉ xoá `dist` trước `tsc` của host, không chạm đường Docker; đo được bằng probe chạy
`max = 10` cũ và pass 6/6), thẻ daily gọi close là `now`, `trade avg 0g` cho item chưa giao dịch,
`AGENTS.md` liệt kê `/price-list`. Rà lại 6 finding bảo mật cũ: threshold `/watch` đã chặn bằng
`/^\d+$/` (sửa trước đó), cap `VaultLog` đếm đúng `Set(channelId)`, `VaultNotifier` gửi
`SUPPRESS_NOTIFICATIONS` và nội dung nằm trong embed (Discord không parse mention trong embed) —
không còn lỗi; autocomplete thiếu gate ghi thành D13.

## 4. Marketing / owner-side (đã archive chi tiết)

Nguồn: `docs/MARKETING-COPY.md` §7 (câu hỏi mở) và §8 (bảng việc + prompt). Tóm tắt: top.gg
listing (chờ B1 + bot trong Horde), test invite link trong server sạch, trim Portal description,
retake ảnh showcase (giữ ngoài repo), tạo category bot.

**Monetisation** cũng nằm đây, không phải việc code: ba ghi chú pháp lý (giữ ngoài repo; thanh toán,
thuế, go/no-go) kết luận **không thu phí ở Phase 1**; mở lại khi có quyết định kinh doanh, và đọc lại
điều khoản trước khi dựa vào (ghi chú ngày 2026-11-10).

**Đã chốt 2026-11-21:** bỏ hẳn mô hình premium/rate-limit — bot **miễn phí 100%** + donation **không kèm
quyền lợi**. Phân tích và điều kiện mở lại: ghi chú pháp lý riêng (§2 lý do, §3 thuế, §7 chính
sách Discord, §8 điều kiện mở lại). Không còn việc code nào cho monetisation; chỉ còn đặt link ủng hộ ở
`/help`/README khi quyết định công khai.

## 5. Trigger prompts

Dán nguyên khối, chạy trong repo này.

**Release (mở G1, G4; đóng B1):**

```
Run the release checklist kept outside this repository, in order. Start at §0 and read it fully.
Stop and report before §3 if any gate in §1 fails. §2 is mine to execute: walk me through each
row and wait for me before moving on. After the merge, watch ~/deploy/deploy.log on its first
run, then do §4 and report each smoke step as pass/fail with the observed string.
```

**Kiểm chứng lại sau release (đóng G2/G3 nếu cần số liệu mới):**

```
Re-run docs/DISCORD-TESTING.md §6 checks against DeeLY's test server and report pass/fail
with the exact strings. Undo (channel sync, test messages) afterwards and say what is left.
```

**Tech debt đợt sau (mở D1-D7):**

```
Work the tech-debt table in docs/DEFERRED.md §3 top to bottom, one item per commit, tests
before/after, and move each finished row into the ROADMAP changelog. Start with D1 if we are
planning more than one bot instance, otherwise D6 or D8.
```

**Market Insights (mở T11/D20):**

```
Resume the Market Insights track. Read the private ledger for it first — it holds the decisions,
the measured production numbers, the copy standard and the open questions — then read the spec it
points to. Do not re-measure and do not re-open the research; ask me only the four open items:
interval default and floor, retention, the seasonality gate, and whether the existing channel is
renamed or replaced. Then write the implementation plan and stop before any code.
```

**Marketing (mở §4):**

```
Resume the marketing phase: read docs/MARKETING-COPY.md in full, check the §8 table for what is
unblocked now, then do only the unblocked rows and stop before publishing. I fill the Portal and
top.gg fields myself.
```
