# OpenUsage Performance Pass — December 19, 2026

Measured on Linux (CachyOS, Wayland, WebKitGTK `2.54.5`, pinned Rust `1.99.1`, `openusage-ccusage` `20.0.48-openusage.2` SHA-256 `86d6ccf6...`).
Tools used: `/proc/<pid>/{status,smaps_rollup,stat,fd,task/*/status}`, `taskset -c 0,1 systemd-run --user --scope -p CPUQuota=30% -p MemoryHigh=4G` (simulated old PC), Playwright + Chromium CDP (`PerformanceObserver` longtasks/paints, `Emulation.setCPUThrottlingRate(4)`). Note: `perf`, `heaptrack`, `valgrind`, `powertop`, `cargo-bloat`, `cpulimit`, `strace`, and `bpftrace` are not installed on this host, so wakeups/sec are measured via summed per-thread `voluntary_ctxt_switches/s`.

## Baseline (before optimizations)

### Binary & Bundle Sizes

| Artifact | Baseline bytes |
|---|---:|
| `.tools/build-target/release/openusage-desktop` | `45,278,168` (`43.2 MiB`) |
| `desktop/dist/assets/main-*.js` | `1,394,976` (`1.33 MiB`) |
| `desktop/dist/assets/main-*.css` | `330,461` (`322.7 KiB`) |
| `desktop/dist/assets/openusage-logo-*.png` | `939,273` (`917.3 KiB`, `1448×1086` cropped into `128×32`) |
| Initial bundle sum (`main.js + main.css + logo`) | `2,664,710` (`2.54 MiB`) |
| `desktop/dist/fonts/` | `1.0 MiB` (uncompressed variable TTFs + `InterVariable.woff2`) |
| `desktop/dist/licenses/` | `1.9 MiB` (`rust-dependencies.txt` `1.1 MiB` + `.json` `497 KiB`) |

### Tray-Only Idle & Startup Scan (`--background`)

| Scenario | Duration | Peak RSS | Idle Avg RSS | Idle Avg PSS | Idle Avg Anon | Idle CPU % | Vol ctx/s (wakeups/s) | Threads | FDs | WebKit procs | Child CPU s | Peak Scanner RSS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Normal laptop | `600 s` | `80.48 MiB` | `15.76 MiB` | `7.95 MiB` | `2.95 MiB` | `0.02%` | **`4.52/s`** | **`34`** | `30` | `0` | **`61.68 s`** | **`376.4 MiB`** |
| Simulated old PC (`2` cores, `30%`, `4G`) | `60 s` | `76.70 MiB` | **`75.54 MiB`** | **`60.89 MiB`** | `20.18 MiB` | `0.03%` | **`45.80/s`** | `15` | `31` | `0` | `10.39 s` | `197.79 MiB` |

(On the 60 s old-PC run, the unconditional startup scan stayed active for `34/35` samples.)

### Scanner (`openusage-ccusage` direct benchmark)

| Benchmark | Wall s | CPU s | Avg cores | Peak RSS |
|---|---:|---:|---:|---:|
| `agy_daily_normal` | `0.319 s` | `0.181 s` | `0.57` | `26.41 MiB` |
| `agy_daily_oldpc` | `0.436 s` | `0.144 s` | `0.33` | `26.50 MiB` |
| `agy_daily_1thread_nice19` | `0.151 s` | `0.149 s` | `0.98` | `26.37 MiB` |
| `all_daily_normal` | `2.930 s` | **`36.717 s`** | **`12.53`** | **`463.58 MiB`** |
| `all_daily_oldpc` | **`34.806 s`** | `10.448 s` | `0.30` | `249.35 MiB` |

### UI Cold Load, Page Switches & Long Tasks (`desktop/dist`, `1280×850`, 365-day dataset)

| Metric | Normal | Old PC (`4×` CPU throttle) |
|---|---:|---:|
| First paint / FCP | `52 ms` | `68 ms` |
| Cold open → interactive | `264 ms` | `673 ms` |
| Initial IPC calls (3 profiles) | `28` (`6×` each for `activity`/`quota`/`plan`) | `28` |
| Switch → `Left` | `91 ms` (`6× load_workbench`) | `264 ms` |
| Switch → `Accounts` | **`108 ms`** | `209 ms` |
| Switch → `Rank` | `82 ms` | `130 ms` |
| Switch → `Settings` | `96 ms` | `198 ms` |
| Switch → `Overview` | `81 ms` (`19` IPCs) | `149 ms` |
| Scroll/hover frame p50 / p95 / max | `16.6 / 16.8 / 16.8 ms` | `16.7 / 17.1 / 17.2 ms` |
| Long tasks > 50 ms (count / max) | **`2 / 61 ms`** | **`8 / 191 ms`** |

## Top Root Causes Identified

1. **`openusage-logo.png` (`939 KB`, `1448×1086`)** cropped into a `128×32` header box.
2. **No `[profile.release]` tuning in `Cargo.toml`** (`45.3 MB` binary, larger cold page-fault footprint).
3. **`monitoring.rs` `250 ms` idle polling loop** (`4.52` wakeups/s on idle tray, locking `Workspace` 4×/s forever) + default Tokio worker pool spawning `num_cpus` threads (`34` threads on laptop vs `15` on 2 cores).
4. **Unconditional `openusage-ccusage` full scans** (`local_logs.rs` lacks metadata directory fingerprint skip; `runner.rs` re-hashes the 5 MB binary on every invocation and does not pass `RAYON_NUM_THREADS=1` / `TOKIO_WORKER_THREADS=1` → `12.53` cores, `36.7 s` CPU, `463.6 MiB` RSS, `34.8 s` on old PC).
5. **HTTP clients disable reuse & HTTP/2** (`http1_only()` + `pool_max_idle_per_host(0)` in both `openusage-sync` and `openusage-board`).
6. **Frontend 15 s SQLCipher polling & duplicate IPC bursts** (`range.ts` and `local-usage.tsx` poll every 15 s despite `openusage:scanned`; `useAccountReadings` and `useCapacity` double-fetch `6×` for `3` profiles; `facts.ts` fires per-day/per-week IPC storms and a `160 ms` `setInterval`).
7. **Eager single-chunk JS bundle (`1.4 MB`)** with `Rank` and heavy views parsed on cold start, causing long tasks (`61 ms` normal, `191 ms` on 4× throttle).

## Before / After Comparison

(Pending final measurement after optimizations.)
