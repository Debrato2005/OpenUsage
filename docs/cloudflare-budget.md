# Cloudflare Request Budget (`OU-SYNC-021` / `V25`)

Supersedes the rough idle-only estimate in [2026-11-26-private-sync-service.md](decisions/2026-11-26-private-sync-service.md#capacity-and-cost). All numbers below are derived from source constants and synthetic profiles; no account data is included.

## Source Constants & Endpoints

- **Private Sync Worker (`openusage-web`, [wrangler.toml](../website/private-sync/wrangler.toml)):** `run_worker_first = ["/api/*"]` (line 14; static SPA assets and non-`/api/*` 404s cost 0 Worker requests), `BOARD` service binding (line 19), SQLite Durable Object `PrivateWorkspace` (lines 24, 28). Cold wake runs one indexed read (`SELECT version FROM schema_meta WHERE id = 1`, [snapshots.mjs](../website/private-sync/src/snapshots.mjs#L83)) with zero write transactions; `openBrowserCount` runs one indexed query ([snapshots.mjs](../website/private-sync/src/snapshots.mjs#L411-L425)).
- **Desktop intervals ([private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L28-L36)):**
  - `UPLOAD_INTERVAL = 300 s`, `UPLOAD_KEEPALIVE_MS = 7 d` ([private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L177)) -> unchanged snapshot = `1/7 ≈ 0.14` `PUT /api/desktops/:id/snapshot` requests/day (v1; multiply by part count `k` for v2 multipart).
  - `IDLE_STATE_POLL`: `120 s -> 180 s -> 240 s` cap (15 req/hr, [private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L1095-L1114)): sent only when a browser is linked and `open_browsers == 0` (`360/day` always-on; `120/day` for 8 h workday). When `browsers == []` and no link offer is active: 0 `/state` requests/day.
  - `REFRESH_POLL = 30 s` (120 req/hr, window open) / `CLOSED_REFRESH_POLL = 60 s` (60 req/hr, tray/background only; [private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L444-L446)): sent only when `open_browsers >= 1`.
  - **League reads ([private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L817-L924)):** `run_upload` reuses `last_leagues` on idle ticks (`idle_no_browsers && !forced && !past_keepalive`, only `1/7` keepalive = `0.29` req/day for 1 league), but while a browser tab is open every 300 s upload pass calls `GET /v1/leagues` + `GET /v1/leagues/:h` even when usage is unchanged (`192` Board requests and `~21,600` D1 row reads per 8 h active desktop/day). A 30–60 min active cache TTL cuts those D1 reads roughly 10×.
- **Leaderboard Worker (`openusage-leaderboard`, [worker.mjs](../website/leaderboard/src/worker.mjs), [wrangler.toml](../website/leaderboard/wrangler.toml)):**
  - Rank `POST /v1/sync` is user-confirmed only (no background timer in [leaderboard.rs](../desktop/src-tauri/src/leaderboard.rs)): ~1 sync/day assumed (20 rows, 3 changed -> 66 D1 reads, 14 D1 writes including secondary indexes; identical replay skips `days`/`board_meta` writes -> ~4 writes).
  - Weather `POST /v1/weather` ([weather.rs](../desktop/src-tauri/src/weather.rs#L19), [weather.rs](../desktop/src-tauri/src/weather.rs#L295-L365)): deduplicated per `(group, 3h UTC block, answer)` -> max 8 blocks/day (`4` avg idle, `8` active; `5` D1 reads, `4` D1 writes per call for 1 group).
  - Cron `0 * * * *` ([wrangler.toml](../website/leaderboard/wrangler.toml#L8)): **24 scheduled Worker invocations/day** fixed.
  - Public cached reads (`GET /api/public/leaderboard`, `/api/public/weather`) hit `caches.default` keyed by `board_meta.version` (`PUBLIC_CACHE = public, max-age=60, s-maxage=300`, [worker.mjs](../website/leaderboard/src/worker.mjs#L13)); excluded from the per-desktop baseline below.

## Per-Desktop Daily Footprint

| Profile | Private-Sync Worker req/d | Board Worker req/d | Total Worker req/d | DO req/d *(incl. WS/20)* | DO GB-s/d *(5 ms @ 128 MB)* | D1 rows read/d | D1 rows written/d | Max desktops on CF Free *(binding limit)* |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Idle, 0 linked browsers (24 h) | 0.14 | 5.29 | 5.43 | 0.14 | 0.0001 | 118 | 30 | **2,631** *(D1 W)* |
| Idle, linked browser closed (8 h/d) | 120.14 | 5.29 | 125.43 | 120.14 | 0.075 | 118 | 30 | **797** *(Workers)* |
| Idle, linked browser closed (24 h) | 360.14 | 5.29 | 365.43 | 360.14 | 0.225 | 118 | 30 | **273** *(Workers)* |
| Active tab 8 h (tray closed) + 16 h idle | 818.00 | 201.00 | 1,019.00 | 820.40 | 0.513 | 21,706 | 46 | **98** *(Workers)* |
| Active tab 8 h (window open) + 16 h idle | 1,298.00 | 201.00 | 1,499.00 | 1,300.40 | 0.813 | 21,706 | 46 | **66** *(Workers)* |
| Always-on 24 h open window + open tab | 3,458.00 | 585.00 | 4,043.00 | 3,472.40 | 2.170 | 64,906 | 46 | **24** *(Workers)* |
| **Blended (80% idle 24 h / 20% active 8 h)** | **547.71** | **44.43** | **592.14** | **548.19** | **0.343** | **4,436** | **33.2** | **168** *(Workers)* |

## Scale vs. Cloudflare Limits

Limits (verified 2026-12-26; fixed 24 cron invocations/day + hourly fold/delete included; 0 public reads):

- **Free Tier (daily hard caps, 00:00 UTC reset):** `100,000` Worker req/day · `100,000` DO req/day · `13,000` DO GB-s/day · `5,000,000` D1 rows read/day · `100,000` D1 rows written/day.
- **Workers Paid ($5/mo base, monthly included / overage):** `10M` Worker req (`+$0.30/M`) · `1M` DO req (`+$0.15/M`) · `400k` DO GB-s (`+$12.50/M`) · `25B` D1 rows read (`+$0.001/M`) · `50M` D1 rows written (`+$1.00/M`).

| Active desktops (`N`) | Scenario | Worker req/d | DO req/d | DO GB-s/d | D1 rows read/d | D1 rows written/d | CF Free status | Workers Paid est./mo |
|---:|---|---:|---:|---:|---:|---:|---|---:|
| **10** | Idle 24 h | 3,678 | 3,601 | 2.3 | 1,221 | 340 | Free (3.7%) | $5.00 |
| **10** | Blended 80/20 | 5,945 | 5,482 | 3.4 | 44,405 | 380 | Free (5.9%) | $5.00 |
| **10** | Active 8 h open | 15,014 | 13,004 | 8.1 | 217,140 | 540 | Free (15.0%) | $5.00 |
| **100** | Idle 24 h | 36,567 | 36,014 | 22.5 | 12,214 | 3,400 | Free (36.6%) | $5.01 *(DO +$0.01)* |
| **100** | Blended 80/20 | 59,238 | 54,819 | 34.3 | 444,051 | 3,800 | Free (59.2%) | $5.10 *(DO +$0.10)* |
| **100** | Active 8 h open | 149,924 | 130,040 | 81.3 | 2,171,400 | 5,400 | Over Workers/DO | $5.44 *(DO +$0.44)* |
| **1,000** | Idle 24 h | 365,453 | 360,143 | 225.1 | 122,143 | 34,000 | Over Workers/DO | $6.76 *(W +$0.29, DO +$1.47)* |
| **1,000** | Blended 80/20 | 592,167 | 548,194 | 342.6 | 4,440,514 | 38,000 | Over Workers/DO | **$9.65** *(W +$2.33, DO +$2.32)* |
| **1,000** | Active 8 h open | 1,499,024 | 1,300,400 | 812.8 | 21,714,000 | 54,000 | Over W/DO/D1-R | $21.19 *(W +$10.49, DO +$5.70)* |
| **10,000** | Idle 24 h | 3,654,310 | 3,601,429 | 2,250.9 | 1,221,429 | 340,000 | Over W/DO/D1-W | $50.95 *(W +$29.89, DO +$16.06)* |
| **10,000** | Blended 80/20 | 5,921,453 | 5,481,943 | 3,426.2 | 44,405,143 | 380,000 | Over all except GB-s | **$79.81** *(W +$50.29, DO +$24.52)* |
| **10,000** | Active 8 h open | 14,990,024 | 13,004,000 | 8,127.5 | 217,140,000 | 540,000 | Over all except GB-s | $195.28 *(W +$131.91, DO +$58.37)* |

*Note:* Worker-to-Worker `BOARD` service-binding subrequests are counted conservatively as separate Worker invocations (worst-case). D1 and DO GB-s remain within the Workers Paid base allowance even at `10,000` blended desktops.

## Recommendation

Free Tier fits closed beta up to ~100 blended desktops (~66 active 8 h desktops with zero public traffic headroom). Move to **Workers Paid ($5/mo)** for public launch to avoid hard 00:00 UTC outages on spikes.
