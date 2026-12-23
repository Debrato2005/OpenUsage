//! Local log totals from the pinned ccusage binary (SRS Section 5C).
//! Rust checks the binary, runs it with fixed arguments and parses its report strictly.

pub mod agent_period;
pub mod agent_report;
mod agent_snapshot;
pub mod capabilities;
mod codex_snapshot;
pub mod detect;
pub mod grouped;
pub mod hours;
pub mod pricing;
pub mod projects;
pub mod report;
pub mod runner;
pub mod session;
pub mod tools;

pub use agent_period::{AgentPeriod, AgentPeriodReport, UsagePeriod, parse_agent_periods};
pub use agent_report::{
    AgentSession, AgentSessionReport, ModelDetail, TokenDetails, parse_agent_sessions,
};
pub use codex_snapshot::parse_codex_snapshot;
pub use detect::{Detected, detect};
pub use grouped::{
    GroupedScanRequest, GroupedScanResult, scan_grouped, scan_grouped_with_cancellation,
    scan_grouped_with_check,
};
pub use hours::{HourRow, parse_hours};
pub use projects::{ProjectDayRow, SessionEntry, project_folder, unclear_sessions};
pub use report::{ReportError, UsageRow, parse_daily_by_agent};
pub use runner::{
    BINARY_NAME, CCUSAGE_VERSION, DEFAULT_MAX_OUTPUT, DEFAULT_MAX_RSS_BYTES, DEFAULT_TIMEOUT,
    ScanCancellation, ScanError, ScanRequest, pinned_sha256, pinned_sha256_here, scan,
    scan_codex_with_missing_input, scan_daily_roots, scan_hours, scan_hours_with_cancellation,
    scan_project_days, scan_session_entries, scan_sessions, scan_sessions_with_cancellation,
    scan_with_cancellation, sha256_hex, valid_resolved_folder,
};
pub use session::{SessionRow, parse_sessions};
pub use tools::{
    MarkerKind, ProviderConnection, SessionShape, Tool, enabled_tools, hour_tools, tool, tools,
};
