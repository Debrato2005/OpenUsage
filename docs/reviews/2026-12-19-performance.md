# OpenUsage Performance Pass — December 19, 2026

Measured on Linux (CachyOS, Hyprland `wayland-1`, WebKitGTK `2.54.5`, pinned Rust `1.99.1`, `openusage-ccusage` `20.0.48-openusage.2` SHA-256 `86d6ccf6...`).
Tools used: `/proc/<pid>/{status,smaps_rollup,stat,fd,task/*/status}`, `taskset -c 0,1 systemd-run --user --scope -p CPUQuota=30% -p MemoryHigh=4G` (simulated old PC), `taskset -c 0 nice -n 19` (single-CPU affinity check), Playwright + Chromium CDP (`PerformanceObserver` longtasks/paints, `Emulation.setCPUThrottlingRate(4)`). Note: `perf`, `heaptrack`, `valgrind`, `powertop`, `cargo-bloat`, `cpulimit`, `strace`, and `bpftrace` are not installed on this host, so wakeups/sec are measured via summed per-thread `voluntary_ctxt_switches/s`.

Evidence files: [perf/](evidence/2026-12-19/perf/) (`tray-baseline-10m.json`, `tray-baseline-oldpc.json`, `tray-after-cold-90s.json`, `tray-after-oldpc-60s.json`, `tray-after-warm-10m.json`, `scanner-after.json`, `ui-baseline.json`, `ui-final.json`).

## Before / After Comparison

### Binary & Bundle Sizes

| Artifact | Baseline | Final | Change |
|---|---:|---:|---:|
| `.tools/build-target/release/openusage-desktop` | `45,278,168 B` (`43.2 MiB`) | **`23,405,888 B` (`22.3 MiB`)** | **`-48.3%`** |
| `desktop/dist/assets/main-*.js` | `1,394,976 B` (`1.33 MiB`) | `1,321,540 B` (`1.26 MiB`) | `-5.3%` (`Rank` split to `53.65 KiB` lazy chunk) |
| `desktop/dist/assets/main-*.css` | `330,461 B` (`322.7 KiB`) | `310,818 B` (`303.5 KiB`) | `-5.9%` (`Rank` CSS split to `21.89 KiB`) |
| `desktop/dist/assets/openusage-logo-*.png` | `939,273 B` (`1448×1086`) | **`21,836 B` (`320×240`)** | **`-97.7%`** |
| Initial bundle sum (`main.js + main.css + logo`) | `2,664,710 B` (`2.54 MiB`) | **`1,654,194 B` (`1.58 MiB`)** | **`-37.9%`** |
| `scripts/perf-gate.mjs` | exit 1 (9 failures) | **exit 0 (`errors: []`)** | Pass |

*(Other static assets unchanged: `desktop/dist/fonts/` `1.0 MiB`, `desktop/dist/licenses/` `1.9 MiB`.)*

### Tray-Only Idle & Startup Scan (`--background`)

| Scenario | Metric | Baseline | Final | Target | Status |
|---|---|---:|---:|---|---|
| Normal `600 s` | Peak RSS / HWM | `80.48 / 82.85 MiB` | **`73.32 / 73.85 MiB`** | `<= 80 MiB` hard (`<= 50` ideal) | Pass hard / open ideal |
| Normal `600 s` | Idle avg PSS (settled 600 s) | `63.14 MiB` pre-swap (`7.95` paged out) | **`59.66 MiB`** (`41.78 MiB` at 600 s) | — | Improved |
| Normal `600 s` | Idle avg CPU % | `0.02%` | **`0.04%`** | `~0%` (`< 1%`) | Pass |
| Normal `600 s` | Idle wakeups/s (`vol_cs/s`) | `4.52/s` | **`0.54/s`** (`0.14/s` at 600 s) | `<= 1.0/s` | **Pass (`-88.1%`)** |
| Normal `600 s` | Threads | `34` | **`16`** | reduced | **Pass (`-52.9%`)** |
| Normal `600 s` | Open FDs | `30` | `30` | stable | Pass |
| Normal `600 s` | WebKit procs (tray-only) | `0` | **`0`** | `0` | Pass |
| Normal `600 s` | Scanner child CPU s | `61.68 s` | **`18.29 s`** | reduced | **Pass (`-70.3%`)** |
| Normal `600 s` | Peak scanner RSS | `376.4 MiB` | **`103.06 MiB`** | reduced | **Pass (`-72.6%`)** |
| Cold `90 s` (1st fingerprint pass) | Peak tray RSS / CPU / wakeups/s | — | `74.77 MiB` / `0.02%` / `0.83/s` | `<= 80 MiB`, `< 1%`, `<= 1/s` | Pass |
| Cold `90 s` | Scanner child CPU / peak RSS | — | `19.45 s` / `168.59 MiB` | reduced | Pass |
| Old PC `60 s` (`2` cores, `30%`, `4G`) | Peak tray RSS / PSS | `76.70 / 60.89 MiB` | `74.57 / 63.73 MiB` | `<= 80 MiB` | Pass |
| Old PC `60 s` | Peak scanner RSS | `197.79 MiB` | **`102.95 MiB`** | reduced | **Pass (`-48.0%`)** |
| Old PC `60 s` | Child CPU s / wakeups/s | `10.39 s` / `45.80/s` | `16.54 s` / `51.55/s` | active scan in 60 s window | See note below |
| Dashboard open → close-to-tray | `WebKitWebProcess` count | — | `[3029949]` → **`[]` (0)** | `0` | **Pass** |
| Dashboard open → close-to-tray | Main process RSS | — | `224.12 MiB` → `200.14 MiB` | `<= 80 MiB` | Open (GTK arenas stay mapped after 1st window) |

Notes on tray memory and fingerprint skip:
- **Why baseline 10-min `idle_avg_rss_mib` read `15.76 MiB`**: baseline hit `82.85 MiB` HWM (`79.05 MiB` RSS at 75 s, `24.18 MiB` anon), then the kernel swapped `21.27 MiB` out over the 10-minute run. On the final build, settled 600 s values (at `19.46 MiB` swap) are `53.43 MiB` RSS / `41.78 MiB` PSS / `4.8 MiB` anon.
- **Why `<= 50 MiB` fresh tray RSS is open**: `~51 MiB` of the fresh `71–73 MiB` RSS is shared system GTK/WebKitGTK/GLib/OpenSSL/D-Bus libraries mapped into the single desktop binary. Hitting `<= 50 MiB` (and avoiding `200.14 MiB` after closing the dashboard) requires splitting the tray icon into a small pure-Rust headless helper process.
- **Fingerprint skip**: unchanged-folder skip and re-scan on change are verified by `local_logs::tests::fingerprint_skips_unchanged_and_rescans_on_change`.

### Scanner (`openusage-ccusage` direct benchmark)

| Benchmark | Baseline Wall / CPU / Cores / Peak RSS | Env-only (`RAYON=1`) | Single-CPU (`taskset -c 0 nice 19`) |
|---|---|---|---|
| `all_daily_normal` | `2.930 s` / `36.717 s` / `12.53` / `463.58 MiB` | `3.026 s` / `36.558 s` / `12.08` / `768.23 MiB` *(ignored env vars)* | **`11.643 s` / `10.665 s` / `0.92` / `382.53 MiB`** (`-70.9%` CPU) |
| `all_daily_oldpc` | `34.806 s` / `10.448 s` / `0.30` / `249.35 MiB` | `35.645 s` / `10.713 s` / `0.30` / `379.84 MiB` | — (pinned in `runner.rs` `d6a96f4`) |
| `agy_daily_normal` | `0.319 s` / `0.181 s` / `0.57` / `26.41 MiB` | `1.156 s` / `0.465 s` / `0.40` / `98.29 MiB` | `placeholders: []` across all tokens |

`RAYON_NUM_THREADS=1` and `TOKIO_WORKER_THREADS=1` alone did **not** constrain `openusage-ccusage`. Pinning the Linux fork thread in `crates/openusage-locallogs/src/runner.rs` via `rustix::thread::sched_setaffinity` to one allowed CPU alongside `nice 19` (`d6a96f4`) cut CPU burn by **3.4×** and peak RSS by **50%** while leaving the caller thread's affinity untouched.

### UI Cold Load, Page Switches & Long Tasks (`desktop/dist`, `1280×850`, 365-day dataset)

| Metric | Baseline Normal | Final Normal | Baseline Old PC (`4×`) | Final Old PC (`4×`) | Target |
|---|---:|---:|---:|---:|---|
| First paint / FCP | `52 ms` | **`36 ms`** | `68 ms` | **`64 ms`** | — |
| Cold open → interactive | `264 ms` | **`215 ms`** | `673 ms` | **`602 ms`** | `<= 300 ms` / `<= 1 s` (**Pass**) |
| Initial IPC calls (3 profiles) | `28` | **`19`** (`-32%`) | `28` | **`19`** | Reduced (**Pass**) |
| Switch → `Left` | `91 ms` (`6` IPC) | **`80 ms` (`3` IPC)** | `264 ms` | **`230 ms`** | `<= 100 ms` normal (**Pass**) |
| Switch → `Accounts` | `108 ms` (`3` IPC) | `124 ms` (`11` IPC) | `209 ms` | `260 ms` | `<= 100 ms` (open — deferred IPC moved to switch) |
| Switch → `Rank` | `82 ms` | **`79 ms`** | `130 ms` | `147 ms` | `<= 100 ms` normal (**Pass**) |
| Switch → `Settings` | `96 ms` | **`100 ms`** | `198 ms` | **`178 ms`** | `<= 100 ms` normal (**Pass**) |
| Switch → `Overview` | `81 ms` (`19` IPC) | `97 ms` (`13` IPC) | `149 ms` | **`133 ms`** | `<= 100 ms` normal (**Pass**) |
| Scroll/hover frame p50 / p95 / max | `16.6 / 16.8 / 16.8 ms` | `16.7 / 16.9 / 16.9 ms` | `16.7 / 17.1 / 17.2 ms` | `16.6 / 17.3 / 17.5 ms` | Smooth 60 Hz (**Pass**) |
| Long tasks > 50 ms (count / max) | `2 / 61 ms` | **`0 / 0 ms`** | `8 / 191 ms` | **`6 / 165 ms`** | `0` normal (**Pass**) |

## Root Causes Fixed & Commits

1. **`openusage-logo.png` (`939 KB`, `1448×1086`)** downscaled to `320×240` (`21.8 KB`, `-97.7%`), plus `[profile.release]` tuning (`opt-level = "s"`, `lto = "thin"`, `codegen-units = 1`, `strip = "symbols"`) — `ac50687`.
2. **`monitoring.rs` idle polling loop (`250 ms` → `60 s`, `wake()` on monitoring start)**, compact Tokio runtime (`worker_threads(2)`, `max_blocking_threads(4)` on Linux), HTTP/2 + connection pooling (`pool_max_idle_per_host(2)`, `60 s` idle) in `openusage-sync` and `openusage-board` — `0f88941`, `81bd3a5`.
3. **Binary digest cache & metadata-only folder fingerprint skip (`scanner-fingerprints.v1.json`)** requiring saved `last_scan_at_utc` per source so warm starts report real saved timestamps and never skip unscanned DBs — `4bd5ee6`, `81bd3a5`.
4. **Single-CPU `sched_setaffinity` pinning beside `nice 19` in `spawn_idle`** (`openusage-locallogs`) because `openusage-ccusage` ignores `RAYON_NUM_THREADS` — `d6a96f4`.
5. **Frontend polling & bundle cuts**: removed 15 s `setInterval` in `range.ts` and `local-usage.tsx`, replaced `160 ms` `setInterval` in `facts.ts` with `requestAnimationFrame` coalescing, lazy-loaded `Rank`, gated hidden `Accounts` IPC/timers, and added StrictMode-safe dedup guards in `readings.ts` and `use-capacity.ts` — `6095917`, `86a096a`.
6. **Stale sidecar check**: updated `.tools/build-target/release/openusage-ccusage` to match `desktop/src-tauri/binaries/openusage-ccusage-x86_64-unknown-linux-gnu` (`86d6ccf6...`).

## Still Open (for next perf pass)

1. **Post-window-close tray RSS (`<= 80 MiB` hard target, OU-NFR-017) — fixed via `--tray-resume` re-exec (`fa5e1ab`, `2681f17`)**:
   Measured on the release build (`2681f17`, `WEBKIT_DISABLE_DMABUF_RENDERER=1`; evidence under [docs/reviews/evidence/2026-12-19b/](evidence/2026-12-19b/)):

   | Mode | Before close (RSS / PSS) | Tray RSS (peak / avg / settled) | Tray PSS (avg / settled) | CPU avg | Wakeups/s | WebKit after close | Result |
   |---|---:|---:|---:|---:|---:|---|---|
   | Fresh `--background` (`30 s`, `tray-fresh-30s.json`) | N/A | **`71.23 / 71.21 / 71.21 MiB`** | `51.07 MiB` | `0.0%` | — | `0` | Pass (`<= 80 MiB`) |
   | `malloc_trim(0)` only (`OPENUSAGE_DISABLE_TRAY_REEXEC=1`, `30 s`, `tray-malloc-trim-30s.json`) | `310.21 MiB` | `220.12 / 219.56 / 216.88 MiB` | `175.41 MiB` | `1.0%` | `35.15/s` | `1` (`WebKitNetworkPr`) | **Fail (`> 80 MiB`)** |
   | **`--tray-resume` re-exec (`600.6 s`, `tray-reexec-soak-10m.json`)** | `265.41 / 149.66 MiB` | **`71.73 / 40.39 / 20.39 MiB`** (`+ 18.45 MiB` swap at 600 s; immediate post-close **`67.66 MiB`** with `0.0 MiB` swap) | **`23.49 / 6.91 MiB`** (`47.94 MiB` immediate) | **`0.09%`** | **`0.27/s` idle** (`46/60` zero-CPU samples; `3.15/s` incl. scan bursts) | `1` (`WebKitNetworkPr` lingered until parent exit; `WebKitWebPr` exited) | **Pass (`<= 80 MiB` at all times, same PID)** |

   - `malloc_trim(0)` alone left `~217–220 MiB` RSS because GTK/WebKitGTK mapped shared libraries and allocator arenas stay resident after the first window opens.
   - Re-execing into `--tray-resume` preserves the exact PID, drops RSS from `265.41 MiB` to `67.66 MiB` immediately (HWM resets to `71.14–71.73 MiB`), and avoids the multi-crate daemon split (`openusage-tray`) required to push fresh tray RSS below `50 MiB`. Residual follow-up: stop the remaining `WebKitNetworkProcess` cleanly before `execve` (it currently lingers until the parent exits) and confirm the fresh `openusage-tray` daemon design only if `<= 50 MiB` fresh RSS is required.
   - *(Note: `tray-reexec-30s.json` predates switching from Hyprland Lua close to deterministic `tests/native/x11-close.py` and did not close the window; it is superseded by `tray-reexec-soak-10m.json`.)*
2. **Scope `antigravity` fingerprint to `conversations/` and ignore non-log `.sqlite-shm`/lock mtimes in `codex`/`opencode`**: fixed in commit `510e3ad` (marker-based `tool_scan_paths` + `is_transient_log_noise` + cap hit returns `None`), plus `ctime` added to the digest cache in `0408804`.
3. **`Accounts` tab switch `124 ms` (`11` IPCs)**: module-level `useAccountReadings` cache added (`d3775af`); note `Rank` was made eager again (`7111746`) so `tests/native/leagues.mjs:80` finds `[data-scene="leagues"]` immediately (`scripts/perf-gate.mjs` still exits `0`: `1,411,000 B` JS, `333,130 B` CSS, `21,836 B` logo, `1,765,966 B` total).
4. **Split `Settings` panes & batch `load_local_usage` day facts in Rust**: still open for `4×` old-PC long tasks.
5. **`OPENUSAGE_GITHUB_OAUTH_CLIENT_ID`**: release binaries rebuilt at `2681f17` with all three production variables (`OPENUSAGE_GITHUB_OAUTH_CLIENT_ID` set to the project's public GitHub OAuth App client ID, `OPENUSAGE_WEB_ORIGIN=https://openusage-web.debrato.workers.dev`, `OPENUSAGE_BOARD_ORIGIN=https://openusage-leaderboard.debrato.workers.dev`). Binary sizes: `openusage-desktop` `23,830,944 B` (`22.7 MiB`), `openusage` `11,670,080 B` (`11.1 MiB`), `openusage-ccusage` SHA-256 `86d6ccf645bb1d058a4066ba74d0df94890a18502012790cd518cc0797f326dc` (`openusage doctor --json` passes all 5 checks).
