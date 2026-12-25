//! What the app and the background program share: storage, provider reads, scans, alerts, sync and
//! the tray. Nothing here links a web view (OU-NFR-018).
pub mod application_export;
pub mod backup;
pub mod backup_inspection;
mod clock;
#[cfg(target_os = "linux")]
pub mod handover;
pub mod instance;
pub mod keyvault;
pub mod leaderboard;
pub mod leaderboard_credentials;
pub mod leagues;
pub mod local_logs;
pub mod local_usage;
pub mod local_usage_export;
pub mod mcp_settings;
// Only native tests count the checks, through `alert_checks`.
#[allow(dead_code)]
pub mod monitoring;
pub mod notifications;
mod private_file;
pub mod private_sync;
pub mod projects;
pub mod provider;
mod provider_credentials;
pub mod readings_export;
pub mod restore;
#[cfg(target_os = "linux")]
pub mod runtime;
pub mod service;
pub mod share;
pub mod sharing;
pub mod snooze;
#[cfg(target_os = "linux")]
pub mod status_icon;
pub mod subscriptions;
pub mod surfaces;
// The unit tests of these modules write their synthetic programs with it.
#[cfg(all(test, unix))]
#[path = "../../../crates/openusage-codex/src/test_executable.rs"]
mod test_executable;
pub mod time_zone;
pub mod tray;
pub mod weather;
pub mod workspace;

pub(crate) use service::NoArgs;
pub use service::{Request, WorkspaceService, arguments};
