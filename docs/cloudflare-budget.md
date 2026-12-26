# Cloudflare Request Budget (`OU-SYNC-021` / `V25`)

Supersedes the rough idle-only estimate in [2026-11-26-private-sync-service.md](decisions/2026-11-26-private-sync-service.md#capacity-and-cost). Source constants and endpoint mechanics are separated below from synthetic workload assumptions; no account data is included.

## Source Constants & Endpoint Behavior

- **Private Sync Worker (`openusage-web`, [wrangler.toml](../website/private-sync/wrangler.toml)):** `run_worker_first = ["/api/*"]` (line 14; static SPA assets and non-`/api/*` 404s cost 0 Worker requests), `BOARD` service binding (line 19), SQLite Durable Object `PrivateWorkspace` (lines 24, 28). Cold wake runs one indexed read (`SELECT version FROM schema_meta WHERE id = 1`, [snapshots.mjs](../website/private-sync/src/snapshots.mjs#L83)) with zero write transactions; `openBrowserCount` runs one indexed query ([snapshots.mjs](../website/private-sync/src/snapshots.mjs#L411-L425)).
- **Desktop intervals ([private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L28-L36)):**
  - `UPLOAD_INTERVAL = 300 s` (`12` passes/hr), `UPLOAD_KEEPALIVE_MS = 7 d` ([private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L177)) -> unchanged snapshot sends `1/7 ≈ 0.14` duplicate `PUT /api/desktops/:id/snapshot` requests/day (v1; multiply by part count `k` for v2 multipart). Duplicate uploads do not call `#notify` ([worker.mjs](../website/private-sync/src/worker.mjs#L569-L572)).
  - `IDLE_STATE_POLL`: `120 s -> 180 s -> 240 s` cap (`15` req/hr, [private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L1094-L1114)). In steady state (known `browsers`, known `open_browsers` from an `open-browsers`-capable service, and no active link offer), `/state` is sent only when a browser is linked (`browsers` non-empty) and `open_browsers == Some(0)` (`360/day` always-on; `120/day` for 8 h), and `0` `/state` requests/day when `browsers == Some([])` and `link_expires_at_ms` is `None`. Outside steady state, `/state` is also sent when `browsers` is `None` (unknown presence) or when `browsers == Some([])` while a link offer is active.
  - `REFRESH_POLL = 30 s` (`120` req/hr, window open) / `CLOSED_REFRESH_POLL = 60 s` (`60` req/hr, tray/background only; [private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L443-L447)): sent when `browsers` is non-empty and `open_browsers != Some(0)` ([private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L1115-L1121)) — i.e., `open_browsers >= 1` in steady state (or `None` against a legacy peer without `open-browsers`).
  - **League reads ([private_sync.rs](../desktop/src-tauri/src/private_sync.rs#L817-L925)):** In steady state (warm `last_leagues`), `run_upload` reuses cached standings on idle ticks (`idle_no_browsers && !forced && !past_keepalive`, only `1/7` keepalive = `0.29` Board req/day for 1 league), but while a browser tab is open every 300 s upload pass calls `GET /v1/leagues` + `GET /v1/leagues/:h` even when usage is unchanged (`192` Board req/d for 8 h active; `576` for 24 h). A 30–60 min active cache TTL cuts those D1 reads roughly 10×.
- **Browser HTTP & WebSocket flow ([main.tsx](../apps/web/src/main.tsx#L102-L162), [sync.ts](../apps/web/src/sync.ts#L127-L202), [worker.mjs](../website/private-sync/src/worker.mjs#L453-L483)):**
  - **Tab open (1 linked desktop, existing v1 snapshot, unchanged during open):** `useWorkspace` calls `refresh()` -> `GET /api/browsers/session` ([main.tsx](../apps/web/src/main.tsx#L162), [sync.ts](../apps/web/src/sync.ts#L146)) + `GET /api/desktops/:id/snapshot` ([sync.ts](../apps/web/src/sync.ts#L127), [sync.ts](../apps/web/src/sync.ts#L168)), then opens `GET /api/browsers/updates` WS upgrade ([main.tsx](../apps/web/src/main.tsx#L110), [sync.ts](../apps/web/src/sync.ts#L198-L202)), and `socket.onopen` calls `refresh()` again ([main.tsx](../apps/web/src/main.tsx#L111)) issuing one more `GET /api/browsers/session` (snapshot GET is skipped when `past.revision === desktop.revision`, [sync.ts](../apps/web/src/sync.ts#L165)). Total: **4 Worker reqs + 4 DO reqs** per open.
  - **Distinct visible v1 snapshot change (no coalescing):** `PUT /api/desktops/:id/snapshot` commits `status === 'stored'` and calls `#notify` -> sends `'changed'` frame ([worker.mjs](../website/private-sync/src/worker.mjs#L569-L571), [worker.mjs](../website/private-sync/src/worker.mjs#L679)); browser `onmessage` runs `refresh()` -> `GET /api/browsers/session` + `GET /api/desktops/:id/snapshot` ([main.tsx](../apps/web/src/main.tsx#L112-L113), [main.tsx](../apps/web/src/main.tsx#L134), [sync.ts](../apps/web/src/sync.ts#L146), [sync.ts](../apps/web/src/sync.ts#L159-L168)). Total: **3 Worker reqs + 3 DO reqs + 1 server→client WS frame** per change. (For v2 multipart: `k` part PUTs, plus manifest GET + `k` part GETs.)
  - **Coalescing:** `busy`/`pending` ([main.tsx](../apps/web/src/main.tsx#L131), [main.tsx](../apps/web/src/main.tsx#L151)) merges overlapping `'changed'` events arriving during one in-flight `refresh()` into a single trailing `refresh()`. Visibility changes (`document.hidden` closes socket; visible re-runs `refresh()`), `online`, close `1008`, and backoff reconnects ([main.tsx](../apps/web/src/main.tsx#L102-L127), [main.tsx](../apps/web/src/main.tsx#L154-L160)) add extra `refresh()`/upgrade cycles when they occur.
  - **WebSocket direction & billing:** `/api/browsers/updates` is strictly **server→client** (`'changed'` / `'ended'`, [worker.mjs](../website/private-sync/src/worker.mjs#L676-L679)); [main.tsx](../apps/web/src/main.tsx#L108-L128) never calls `socket.send(...)`. Under Cloudflare Durable Objects WebSocket Hibernation billing, incoming client→server messages bill at 20:1 while outgoing server→client messages bill at **0 DO requests** (and incoming protocol pings are free).
- **Leaderboard Worker (`openusage-leaderboard`, [worker.mjs](../website/leaderboard/src/worker.mjs), [wrangler.toml](../website/leaderboard/wrangler.toml)):**
  - Rank `POST /v1/sync` is user-confirmed only (no background timer in [leaderboard.rs](../desktop/src-tauri/src/leaderboard.rs)).
  - Weather `POST /v1/weather` ([weather.rs](../desktop/src-tauri/src/weather.rs#L19), [weather.rs](../desktop/src-tauri/src/weather.rs#L295-L365)) deduplicates per `(group, 3h UTC block, answer)` -> max `8` blocks/day per group.
  - Cron `0 * * * *` ([wrangler.toml](../website/leaderboard/wrangler.toml#L8), [worker.mjs](../website/leaderboard/src/worker.mjs#L1022-L1034)): **24 scheduled Worker invocations/day** fixed. Hourly: `pruneLimits` ([common.mjs](../website/leaderboard/src/common.mjs#L78-L81)), `pruneLeagues` ([leagues.mjs](../website/leaderboard/src/leagues.mjs#L349-L355)), `foldWeather` ([worker.mjs](../website/leaderboard/src/worker.mjs#L744-L755)). Daily at `00:00 UTC`: `deleteIdleAccounts` ([worker.mjs](../website/leaderboard/src/worker.mjs#L882-L898)) and `foldMonthlyDays` ([worker.mjs](../website/leaderboard/src/worker.mjs#L901-L1019)).
  - **Public cached reads (excluded from per-desktop baseline):**
    - Leaderboard (`GET /api/public/leaderboard` -> `/v1/leaderboard`): `openusage-web` proxies to `BOARD` and forwards upstream `cache-control` ([private-sync/src/worker.mjs](../website/private-sync/src/worker.mjs#L366-L382)); `openusage-leaderboard` caches in `caches.default` keyed by `board_meta.version` + UTC `day` + `period` + `metric` and stores/returns `PUBLIC_CACHE = public, max-age=60, s-maxage=300` ([leaderboard/src/worker.mjs](../website/leaderboard/src/worker.mjs#L13), [leaderboard/src/worker.mjs](../website/leaderboard/src/worker.mjs#L768-L796)).
    - Weather (`GET /api/public/weather` -> `/v1/weather`): differs from leaderboard in both Workers. `openusage-web` keys `caches.default` by 1-minute bucket `Math.floor(now / 60_000)` + `provider`/`plan`/`minutes` (not `board_meta.version`), stores internally with `public, max-age=60`, and returns `RESPONSE_HEADERS` (`cache-control: no-store`) on hits and misses ([private-sync/src/worker.mjs](../website/private-sync/src/worker.mjs#L27-L31), [private-sync/src/worker.mjs](../website/private-sync/src/worker.mjs#L415-L450)). `openusage-leaderboard` keys `caches.default` by `board_meta.version` + 3h `weatherBlock(now)` + `provider`/`plan`/`minutes`, stores internally with `public, max-age=60`, and returns `cache-control: no-store` on both cache hits and misses ([leaderboard/src/worker.mjs](../website/leaderboard/src/worker.mjs#L676-L715), [leaderboard/src/worker.mjs](../website/leaderboard/src/worker.mjs#L728-L740), [common.mjs](../website/leaderboard/src/common.mjs#L9)) — not `PUBLIC_CACHE`.

## Synthetic Workload Assumptions

All per-desktop and scale rows below use these synthetic assumptions (v1 single-part snapshot, 1 linked desktop, 1 league, 1 weather group, steady state with warm `last_leagues`, known presence, and no active link offer):

- **Browser session:** `1` tab open/day (`4` PS Worker/DO reqs), continuous visibility, `0` reconnects/visibility toggles/manual refreshes, and `0` coalescing (distinct changes spaced minutes apart).
- **Changed-revision frequency:** `0` changed snapshots during idle hours (only the `1/7 ≈ 0.14` duplicate keepalive `PUT`, `0` WS frames). During active hours, **50% of 300 s upload passes (`6/hr`, every 10 min)** produce a distinct v1 digest -> **`48` changes in 8 h active** (`0` keepalive `PUT` on active days) and **`144` changes in 24 h always-on**. (At the 100% ceiling of `12/hr`: `96` in 8 h = `+144` PS Worker/DO reqs, `288` in 24 h = `+432` PS Worker/DO reqs.)
- **Idle 8 h/d profile:** desktop runs `8 h/d` and sleeps/is off `16 h/d`. **Active 8 h + 16 h idle:** desktop stays on with tab closed for `16 h` (`240` `/state` polls).
- **WebSocket billing:** `0` DO reqs billed for server→client `'changed'` frames (matching Cloudflare's WS Hibernation pricing). A hypothetical conservative 20:1 charge would add `+2.4` DO req/d for 48 frames (`+7.2` for 144; `+14.4` for 288).
- **Leaderboard D1 cost per desktop:** `1` Rank `POST /v1/sync`/day (`20` rows, `3` changed -> `66` D1 reads, `14` D1 writes incl. secondary indexes; identical replay -> `~4` writes). Weather `POST /v1/weather`: `4`/day idle, `8`/day active (`5` D1 reads, `4` D1 writes per call). League read pair (`GET /v1/leagues` + `GET /v1/leagues/:h`): `225` D1 reads/pair (`32` R/d on idle `1/7` keepalive; `21,600` R/d on 96 active 8 h passes; `64,800` R/d on 288 active 24 h passes).
- **Cron D1 overhead (baseline model):** `+1` D1 read and `+1` D1 write per raw weather vote for `foldWeather` deletion (**`+4` R/W per idle desktop**, **`+8` R/W per active desktop**, **`+4.8` R/W blended**), with `0` amortized steady-state rows for `weather_blocks`, `pruneLeagues`, `deleteIdleAccounts`, and `foldMonthlyDays`. *(Caveat: D1 counts secondary-index mutations on `DELETE`, so `weather_votes_by_block` and `limits_by_hour` deletions in `foldWeather`/`pruneLimits` plus `1/day` `fold_state` can push real cleanup writes higher — measure `meta.rows_written` in staging. Even at 4× cleanup writes, `10,000` blended desktops stay under Workers Paid's `50M/mo` D1 write allowance.)*
- **Compute & service bindings:** `5 ms` DO active duration per DO request at `128 MB = 0.125 GB` (`0.000625 GB-s/req`). Worker-to-Worker `BOARD` service-binding subrequests are counted conservatively as separate Worker invocations.

## Per-Desktop Daily Footprint

Cron fixed `24` Worker req/d is excluded from per-desktop columns and included in `Max desktops on CF Free`; per-desktop cron D1 fold/delete rows are shown in parentheses and included in Free caps.

| Profile | Private-Sync Worker req/d | Board Worker req/d | Total Worker req/d | DO req/d *(0 WS out)* | DO GB-s/d *(5 ms @ 128 MB)* | D1 rows read/d *(+cron)* | D1 rows written/d *(+cron)* | Max desktops on CF Free *(binding limit)* |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Idle, 0 linked browsers (24 h) | 0.14 | 5.29 | 5.43 | 0.14 | 0.0001 | 118 *(+4)* | 30.0 *(+4)* | **2,941** *(D1 W)* |
| Idle, linked browser closed (8 h/d) | 120.14 | 5.29 | 125.43 | 120.14 | 0.0751 | 118 *(+4)* | 30.0 *(+4)* | **797** *(Workers)* |
| Idle, linked browser closed (24 h) | 360.14 | 5.29 | 365.43 | 360.14 | 0.2251 | 118 *(+4)* | 30.0 *(+4)* | **273** *(Workers)* |
| Active tab 8 h (tray closed) + 16 h idle | 868.00 | 201.00 | 1,069.00 | 868.00 | 0.5425 | 21,706 *(+8)* | 46.0 *(+8)* | **93** *(Workers)* |
| Active tab 8 h (window open) + 16 h idle | 1,348.00 | 201.00 | 1,549.00 | 1,348.00 | 0.8425 | 21,706 *(+8)* | 46.0 *(+8)* | **64** *(Workers)* |
| Always-on 24 h open window + open tab | 3,316.00 | 585.00 | 3,901.00 | 3,316.00 | 2.0725 | 64,906 *(+8)* | 46.0 *(+8)* | **25** *(Workers)* |
| **Blended (80% idle 24 h / 20% active 8 h open)** | **557.71** | **44.43** | **602.14** | **557.71** | **0.3486** | **4,436 *(+4.8)*** | **33.2 *(+4.8)*** | **166** *(Workers)* |

*Breakdown of Private-Sync Worker req/d:*
- Active 8 h tray closed: `240` `/state` + `480` `/refresh/claim` + `4` tab open + `3 × 48` changes = `868`.
- Active 8 h window open: `240` `/state` + `960` `/refresh/claim` + `4` tab open + `3 × 48` changes = `1,348` (`1,492` at `12/hr` ceiling -> `59` Free cap).
- Always-on 24 h open: `2,880` `/refresh/claim` + `4` tab open + `3 × 144` changes = `3,316` (`3,748` at `12/hr` ceiling -> `23` Free cap).
- Idle 0 linked Free D1 W cap: `floor(100,000 / (30 + 4)) = 2,941` (`38.0` is blended `33.2 + 4.8`, whose D1 W cap is `floor(100,000 / 38) = 2,631`, well above Workers' `166`).

## Scale vs. Cloudflare Limits

Limits (verified 2026-12-26; fixed `24` cron invocations/day + per-desktop cron fold/delete D1 rows included; `0` public reads; Paid monthly estimate = `30` days):

- **Free Tier (daily hard caps, 00:00 UTC reset):** `100,000` Worker req/day · `100,000` DO req/day · `13,000` DO GB-s/day · `5,000,000` D1 rows read/day · `100,000` D1 rows written/day.
- **Workers Paid ($5/mo base, monthly included / overage):** `10M` Worker req (`+$0.30/M`) · `1M` DO req (`+$0.15/M`) · `400k` DO GB-s (`+$12.50/M`) · `25B` D1 rows read (`+$0.001/M`) · `50M` D1 rows written (`+$1.00/M`).

| Active desktops (`N`) | Scenario | Worker req/d | DO req/d | DO GB-s/d | D1 rows read/d | D1 rows written/d | CF Free status | Workers Paid est./mo *(30 d)* |
|---:|---|---:|---:|---:|---:|---:|---|---:|
| **10** | Idle 24 h | 3,678 | 3,601 | 2.3 | 1,221 | 340 | Free (3.7%) | $5.00 |
| **10** | Blended 80/20 | 6,045 | 5,577 | 3.5 | 44,405 | 380 | Free (6.0%) | $5.00 |
| **10** | Active 8 h open | 15,514 | 13,480 | 8.4 | 217,140 | 540 | Free (15.5%) | $5.00 |
| **100** | Idle 24 h | 36,567 | 36,014 | 22.5 | 12,214 | 3,400 | Free (36.6%) | $5.01 *(DO +$0.01)* |
| **100** | Blended 80/20 | 60,238 | 55,771 | 34.9 | 444,051 | 3,800 | Free (60.2%) | $5.10 *(DO +$0.10)* |
| **100** | Active 8 h open | 154,924 | 134,800 | 84.3 | 2,171,400 | 5,400 | Over W/DO | $5.46 *(DO +$0.46)* |
| **1,000** | Idle 24 h | 365,453 | 360,143 | 225.1 | 122,143 | 34,000 | Over W/DO | $6.76 *(W +$0.29, DO +$1.47)* |
| **1,000** | Blended 80/20 | 602,167 | 557,714 | 348.6 | 4,440,514 | 38,000 | Over W/DO | **$9.78** *(W +$2.42, DO +$2.36)* |
| **1,000** | Active 8 h open | 1,549,024 | 1,348,000 | 842.5 | 21,714,000 | 54,000 | Over W/DO/D1-R | $21.86 *(W +$10.94, DO +$5.92)* |
| **10,000** | Idle 24 h | 3,654,310 | 3,601,429 | 2,250.9 | 1,221,429 | 340,000 | Over W/DO/D1-W | $50.95 *(W +$29.89, DO +$16.06)* |
| **10,000** | Blended 80/20 | 6,021,453 | 5,577,143 | 3,485.7 | 44,405,143 | 380,000 | Over all except GB-s | **$81.14** *(W +$51.19, DO +$24.95)* |
| **10,000** | Active 8 h open | 15,490,024 | 13,480,000 | 8,425.0 | 217,140,000 | 540,000 | Over all except GB-s | $201.92 *(W +$136.41, DO +$60.51)* |

*Note:* D1 and DO GB-s remain within the Workers Paid base allowance even at `10,000` blended desktops (`1.33B` D1 R/mo < `25B`; `11.4M` D1 W/mo < `50M`; `104.6k` GB-s/mo < `400k`). At the `12/hr` (`96` changes) ceiling, `10,000` active 8 h open desktops cost `$221.36/mo` (`16.93M` W/d, `14.92M` DO/d). A hypothetical 20:1 charge on outgoing WS frames would add `+$0.11/mo` at `10,000` active 8 h open desktops.

## Recommendation

Free Tier fits closed beta up to ~100 blended desktops with spike/public-read headroom (`166` blended / `64` active 8 h open at `6 chg/hr` / `59` at `12 chg/hr` with zero public traffic headroom). Move to **Workers Paid ($5/mo)** for public launch to avoid hard 00:00 UTC outages on spikes.
