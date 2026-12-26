# Saved project reads at d028556c

OU-PROJ-001–003, OU-LOG-010 and SC-060. Paths start at `desktop/src` for the renderer and `desktop/src-tauri/src` for native code. Tests in `saved_projects.rs` enter at the Rust commands or storage. Renderer entries below are traced in source.

| Entry | Route and gate | Evidence |
| --- | --- | --- |
| Startup and Overview | `start.ts` preloads combined days. `stage/range.ts` reuses or requests them. `overview-usage.ts` selects source, year and previous ranges through `useLocalUsage`. | Combined and scoped daily replies, adjacent periods |
| Rank, Ledger, This device and reports | `rank/rank.tsx` reads 7 and 30 days. `ledger/ledger.tsx`, `local-usage.tsx`, `report/{year-heatmap,monthly,day-clock,rhythm}.tsx` use the same hook for selected periods, including hourly. | Daily and hourly command replies around spring forward |
| Overview facts, Model River, Tools | `overview.tsx` → `stage/facts.ts` reads missing populated dates and hourly windows. `report/model-river.tsx` requests missing ranges. `settings/tools.tsx` reads 30 days. | Same command as above |
| All preceding reads | `load_local_usage` → `WorkspaceService::access` → `scopes::load_view` → `load_selected_view`. Sessions, available scope and dated data are required. Unplaced or incompatible combined views skip attribution. | Scale cases compare entire replies. Workspace switch and missing grant table exercise fresh reads and errors. |
| Project list and drill-down | `projects/table.tsx` → `load_projects` or `load_project` → `Report::load` → `scopes::load_projects` → `load_selected_view` for selected and preceding equal calendar periods when representable. | Legacy by-day counts, grouped models, incomplete sessions, linked totals, Unknown and unavailable detail |
| Local project export | `export_projects` checks for consent before the same `Report::load`. Backup and application export use separate storage copy filters. | Shared report logic here, export behavior in `tests/native/projects.mjs` |
| Share preview and save | On a fresh read `share.rs` → `share_view` → `load_share_view` disables sessions and passes a share range. Both gates exclude project lookup. | Cold preview with a visible local alias and SQL trace, existing `stale_portrait` covers save |
| Storage | The sole production call in `local_usage/scopes.rs` → `Storage::saved_projects` → `attribute` → `describe`. Only granted tools supply aliases, days, sessions and models. | Measure all VM steps of the isolated lookup at 0, 500 and 5,000 unrelated grouped sessions. Allow 1,000 extra steps over the empty baseline at either size for fixed overhead. No elapsed time or query plan requirement. |
