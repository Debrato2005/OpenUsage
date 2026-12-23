#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod application_export;
mod autostart;
mod backup;
mod backup_inspection;
mod clock;
mod display_scale;
mod instance;
mod keyvault;
mod leaderboard;
mod leaderboard_credentials;
mod leagues;
mod local_logs;
mod local_usage;
mod monitoring;
mod notifications;
mod private_sync;
mod projects;
mod provider;
mod provider_credentials;
mod readings_export;
mod restore;
mod share;
mod shutdown;
mod subscriptions;
#[cfg(all(test, unix))]
#[path = "../../../crates/openusage-codex/src/test_executable.rs"]
mod test_executable;
mod time_zone;
mod tray;
mod weather;
mod window_chrome;
mod workspace;

use keyvault::{KeyVault, OsVault};
use openusage_storage::Theme;
use serde::{Deserialize, Deserializer};
use std::sync::{Arc, Mutex};
use tauri::{
    AppHandle, Manager, State, WebviewWindowBuilder, ipc::InvokeBody, webview::NewWindowResponse,
};
use workspace::{Bootstrap, CommandError, ProfileView, Workspace};
use zeroize::Zeroizing;

struct WorkspaceService(
    Arc<Mutex<Option<Workspace>>>,
    restore::RestoreCache,
    provider::ProviderCoordinator,
    monitoring::MonitoringWorker,
    Arc<local_logs::LocalLogWorker>,
    Arc<leaderboard::Worker>,
    Arc<private_sync::Worker>,
    #[allow(dead_code)] // Held for its Drop impl to stop the background Weather sender on exit.
    weather::Sender,
);
impl Default for WorkspaceService {
    fn default() -> Self {
        let workspace = Arc::new(Mutex::new(None));
        let provider = provider::ProviderCoordinator::default();
        let worker = monitoring::MonitoringWorker::start(workspace.clone(), provider.clone());
        let local_logs = Arc::new(local_logs::LocalLogWorker::start(workspace.clone()));
        let leaderboard = Arc::new(leaderboard::Worker::start(workspace.clone()));
        let private_sync = Arc::new(private_sync::Worker::start_with_wake(
            workspace.clone(),
            local_logs.clone(),
            worker.waker(),
        ));
        let weather = weather::Sender::start(workspace.clone());
        Self(
            workspace,
            restore::RestoreCache::default(),
            provider,
            worker,
            local_logs,
            leaderboard,
            private_sync,
            weather,
        )
    }
}

struct Passphrase(Zeroizing<String>);

impl<'de> Deserialize<'de> for Passphrase {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        String::deserialize(deserializer).map(|value| Self(Zeroizing::new(value)))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SetupArgs {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DeleteLocalDataArgs {
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SignOutArgs {
    profile_id: String,
    approval_id: String,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum DisconnectArgs {
    Codex(SignOutArgs),
    Other(ProviderDisconnect),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProviderDisconnect {
    profile_id: String,
    provider: String,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExportApplicationArgs {
    confirmed: bool,
    #[serde(default)]
    include_project_names: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ResetNotificationPreferencesArgs {
    preferences: workspace::ResetNotificationPreferences,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NotificationPreferencesArgs {
    preferences: workspace::NotificationPreferences,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BackupArgs {
    password: Passphrase,
    #[serde(default)]
    include_project_names: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExportReadingsArgs {
    profile_ids: Vec<String>,
    format: readings_export::ExportFormat,
    include_identifiers: bool,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExportHistoryArgs {
    profile_id: String,
    format: readings_export::ExportFormat,
    include_identifiers: bool,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct InspectBackupArgs {
    file_name: String,
    password: Passphrase,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CancelRestorePreviewArgs {
    preview_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApplyRestoreArgs {
    preview_id: String,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CheckpointPreviewArgs {
    checkpoint_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InspectProviderArgs {
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApproveProviderArgs {
    candidate_id: String,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfileCheckArgs {
    profile_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CombinedHeatmapArgs {
    profile_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ActivityDashboardArgs {
    profile_ids: Vec<String>,
    view: String,
    mode: String,
    start_date: String,
    end_date: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfileHeatmapArgs {
    profile_id: String,
    mode: String,
    period_days: u16,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfileHistoryArgs {
    profile_id: String,
    #[serde(deserialize_with = "Option::deserialize")]
    before_run_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadingEvidenceArgs {
    profile_id: String,
    run_id: String,
    method: openusage_storage::EvidenceMethod,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DisplayScaleArgs {
    percent: u16,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfilePlanArgs {
    profile_id: String,
    binding_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum LoginFlowChoice {
    DeviceCode,
    Browser,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BeginLoginArgs {
    profile_id: String,
    approval_id: String,
    flow: LoginFlowChoice,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoginAttemptArgs {
    profile_id: String,
    attempt_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StartMonitoringArgs {
    profile_id: String,
    approval_id: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BeginReadArgs {
    profile_id: String,
    approval_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ActivityReassociationArgs {
    profile_id: String,
    approval_id: String,
    review_id: String,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfileReadArgs {
    profile_id: String,
    request_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ThemeArgs {
    theme: ThemeChoice,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ListProfilesArgs {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateProfileArgs {
    label: String,
    #[serde(default)]
    provider: Option<String>,
    #[serde(default)]
    auth_mode: Option<String>,
    api_key: Option<Passphrase>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RenameProfileArgs {
    id: String,
    label: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ArchiveProfileArgs {
    id: String,
    archived: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PrepareProfileRemovalArgs {
    profile_id: String,
    history: workspace::ProfileHistoryChoice,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApplyProfileRemovalArgs {
    approval_id: String,
    profile_id: String,
    history: workspace::ProfileHistoryChoice,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CancelProfileRemovalArgs {
    approval_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum ThemeChoice {
    System,
    Light,
    Dark,
}

enum Operation {
    Bootstrap,
    Setup,
    SetTheme(Theme),
}

enum ProfileOperation {
    List,
    Create(
        String,
        openusage_storage::ProfileProvider,
        openusage_storage::ProfileAuthMode,
    ),
    Rename(String, String),
    SetArchived(String, bool),
    Remove(ApplyProfileRemovalArgs),
}

fn arguments<'a, T: Deserialize<'a>>(
    request: &'a tauri::ipc::Request<'_>,
) -> Result<T, CommandError> {
    match request.body() {
        InvokeBody::Json(body) if body.is_object() => {
            T::deserialize(body).map_err(|_| CommandError::InvalidArguments)
        }
        _ => Err(CommandError::InvalidArguments),
    }
}

fn cancel_revoked_scheduled(
    service: &Arc<Mutex<Option<Workspace>>>,
    provider: &provider::ProviderCoordinator,
) -> Result<(), CommandError> {
    let requests = service
        .lock()
        .map_err(|_| CommandError::ProviderUnavailable)?
        .as_ref()
        .map_or_else(Vec::new, Workspace::scheduled_cancellations);
    for (id, request) in requests {
        provider.cancel_collection(&id, &request)?;
        if let Some(workspace) = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
        {
            workspace.cancelled_scheduled_read(&id, &request);
        }
    }
    Ok(())
}
fn revoke_scheduled(
    service: &Arc<Mutex<Option<Workspace>>>,
    provider: &provider::ProviderCoordinator,
    id: Option<&str>,
    issue: workspace::MonitoringIssue,
) -> Result<(), CommandError> {
    if let Some(workspace) = service
        .lock()
        .map_err(|_| CommandError::ProviderUnavailable)?
        .as_mut()
    {
        if let Some(id) = id {
            workspace.revoke_monitoring_profile(id, issue);
        } else {
            workspace.revoke_all_monitoring(issue);
        }
    }
    cancel_revoked_scheduled(service, provider)
}

type DashboardHandler = fn(tauri::ipc::Invoke<tauri::Wry>) -> bool;

fn dashboard_handler(
    dashboard: DashboardHandler,
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool {
    let clock: Option<DashboardHandler> = if cfg!(feature = "native-test") {
        Some(tauri::generate_handler![native_test_step])
    } else {
        None
    };
    move |invoke| match clock {
        Some(step) if invoke.message.command() == "native_test_step" => step(invoke),
        _ => dashboard(invoke),
    }
}

#[tauri::command]
fn native_test_step(
    input: serde_json::Value,
    service: State<'_, WorkspaceService>,
    window: tauri::WebviewWindow,
) -> Result<serde_json::Value, CommandError> {
    use tauri::Emitter;
    let lock = || {
        service
            .0
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)
    };
    let mut guard = lock()?;
    // A started read runs without the lock, so settle waits for its result.
    while input["op"] == "settle" && guard.as_ref().is_some_and(|ws| ws.direct_read_running()) {
        drop(guard);
        std::thread::sleep(std::time::Duration::from_millis(5));
        guard = lock()?;
    }
    let ws = guard.as_mut().ok_or(CommandError::WorkspaceLocked)?;
    let reset = input["op"] == "setup";
    let result = ws.native_step(input)?;
    let dirty = ws.take_weather_dirty();
    let state = ws.load_monitoring()?;
    let view = ws.list_profiles()?;
    let readings = if reset {
        view.profiles
            .iter()
            .map(|p| ws.load_profile_quota(&p.id))
            .collect::<Result<Vec<_>, _>>()?
    } else {
        Vec::new()
    };
    let snapshot = serde_json::json!({"monitoring":state, "view":view, "readings":readings,"routes":ws.available_routes()});
    drop(guard);
    if reset {
        weather::invalidate();
    } else if dirty {
        weather::send_now(&service.0);
    }
    window
        .emit("openusage:monitoring", snapshot)
        .map_err(|_| CommandError::ProviderUnavailable)?;
    Ok(result)
}

#[tauri::command]
async fn load_monitoring(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::MonitoringStatus, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let provider = service.2.clone();
    let service = service.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_monitoring()?;
        cancel_revoked_scheduled(&service, &provider)?;
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_monitoring()
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}
#[tauri::command]
async fn start_profile_monitoring(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::MonitoringStatus, CommandError> {
    let _tray = tray::Changed;
    let args: StartMonitoringArgs = arguments(&request)?;
    let workspace = service.0.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut state = workspace
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let approval = match args.approval_id {
            Some(approval) => approval,
            None => workspace.monitoring_approval(&args.profile_id)?,
        };
        workspace.start_profile_monitoring(&args.profile_id, &approval)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?;
    service.3.wake();
    result
}
#[tauri::command]
async fn pause_profile_monitoring(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::MonitoringStatus, CommandError> {
    let _tray = tray::Changed;
    let args: ProfileCheckArgs = arguments(&request)?;
    let provider = service.2.clone();
    let service = service.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let request = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .pause_profile_monitoring(&args.profile_id)?;
        if let Some(request) = request {
            provider.cancel_collection(&args.profile_id, &request)?;
            service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .cancelled_scheduled_read(&args.profile_id, &request);
        }
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_monitoring()
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

async fn run_workspace(
    app: AppHandle,
    service: Arc<Mutex<Option<Workspace>>>,
    operation: Operation,
) -> Result<Bootstrap, CommandError> {
    let native_app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?;
        if state.is_none() {
            let directory = app
                .path()
                .app_local_data_dir()
                .map_err(|_| CommandError::StorageUnavailable)?
                .join("workspace");
            match Workspace::with_services(
                directory,
                app.state::<WorkspaceService>().1.clone(),
                app.state::<WorkspaceService>().2.clone(),
            ) {
                Ok(workspace) => *state = Some(workspace),
                Err(error) if matches!(operation, Operation::Bootstrap) => {
                    return Ok(Bootstrap::blocked(error));
                }
                Err(error) => return Err(error),
            }
        }
        let workspace = state.as_mut().ok_or(CommandError::StorageUnavailable)?;
        let was_open = workspace.is_open();
        let result = match operation {
            Operation::Bootstrap => Ok(workspace.bootstrap_with_key(|| OsVault::new()?.load())),
            Operation::Setup => {
                let vault = OsVault::new();
                workspace.setup(vault.as_ref().map_err(|error| *error))
            }
            Operation::SetTheme(theme) => workspace.set_theme(theme),
        };
        if let Ok(bootstrap) = &result
            && bootstrap.storage == workspace::StorageState::Ready
        {
            native_app.state::<tray::TrayService>().wake();
            if !was_open {
                resume_codex(app.clone());
            }
            // Queue native appearance in commit order. Unsupported decoration styling is cosmetic.
            native_app.set_theme(match bootstrap.theme {
                "light" => Some(tauri::Theme::Light),
                "dark" => Some(tauri::Theme::Dark),
                _ => None,
            });
        }
        result
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn bootstrap(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<Bootstrap, CommandError> {
    match request.body() {
        InvokeBody::Json(body) if body.as_object().is_some_and(|args| args.is_empty()) => {}
        _ => return Err(CommandError::InvalidArguments),
    }
    run_workspace(app, Arc::clone(&service.0), Operation::Bootstrap).await
}

#[tauri::command]
async fn get_display_scale(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, display_scale::DisplayScaleService>,
) -> Result<display_scale::DisplayScale, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    display_scale::run(app, Arc::clone(&service.0), None).await
}

#[tauri::command]
async fn set_display_scale(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, display_scale::DisplayScaleService>,
) -> Result<display_scale::DisplayScale, CommandError> {
    let args: DisplayScaleArgs = arguments(&request)?;
    display_scale::validate(args.percent)?;
    display_scale::run(app, Arc::clone(&service.0), Some(args.percent)).await
}

#[tauri::command]
async fn load_profile_plan(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::SavedProfilePlan, CommandError> {
    let args: ProfilePlanArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    restore::validate_preview_id(&args.binding_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_plan(&args.profile_id, &args.binding_id)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn setup_workspace(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<Bootstrap, CommandError> {
    let _: SetupArgs = arguments(&request)?;
    run_workspace(app, Arc::clone(&service.0), Operation::Setup).await
}

#[tauri::command]
async fn set_theme(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<Bootstrap, CommandError> {
    let args: ThemeArgs = arguments(&request)?;
    let theme = match args.theme {
        ThemeChoice::System => Theme::System,
        ThemeChoice::Light => Theme::Light,
        ThemeChoice::Dark => Theme::Dark,
    };
    run_workspace(app, Arc::clone(&service.0), Operation::SetTheme(theme)).await
}

#[tauri::command]
async fn delete_all_local_data(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Bootstrap, CommandError> {
    let _tray = tray::Changed;
    let args: DeleteLocalDataArgs = arguments(&request)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let leaderboard = Arc::clone(&service.5);
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut leaderboard_deletion =
            leaderboard.local_deletion().map_err(|issue| match issue {
                leaderboard::Issue::Busy | leaderboard::Issue::Stopped => {
                    CommandError::LocalDeletionBusy
                }
                _ => CommandError::LocalDeletionFailed,
            })?;
        let mut state = service
            .lock()
            .map_err(|_| CommandError::LocalDeletionFailed)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        #[cfg(all(target_os = "linux", feature = "native-test"))]
        openusage_keys::private_keyring_fixture().map_err(|_| CommandError::LocalDeletionUnsafe)?;
        let vault = OsVault::new();
        let hooks = workspace.agent_activity_folder();
        let deleted = workspace.delete_all_local_data(
            vault.as_ref().map_err(|error| *error),
            true,
            || {
                let erasure = leaderboard_credentials::prepare()?;
                // A preflight refusal leaves the cached receipt intact. Later failures may
                // follow workspace changes, so clear the cache even during unwinding.
                leaderboard_deletion.invalidate_cache();
                Ok(erasure)
            },
        )?;
        // The hooks already write nothing. Settings that cannot change now do not undo the deletion.
        if let Some(folder) = hooks {
            let _ = openusage_storage::agent_activity::restore_settings(&folder);
        }
        Ok(deleted)
    })
    .await
    .map_err(|_| CommandError::LocalDeletionFailed)?
}

enum ExportSelection {
    Latest(Vec<String>),
    QuotaHistory(String),
    ActivityHistory(String),
}

async fn save_readings_export(
    app: AppHandle,
    service: Arc<Mutex<Option<Workspace>>>,
    selection: ExportSelection,
    format: readings_export::ExportFormat,
    include_identifiers: bool,
    confirmed: bool,
) -> Result<readings_export::ExportReceipt, CommandError> {
    if !confirmed {
        return Err(CommandError::InvalidArguments);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ExportUnavailable)?;
        let (snapshot, when) = {
            let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
            let snapshot = match selection {
                ExportSelection::Latest(ids) => {
                    workspace.readings_export(&ids, include_identifiers)?
                }
                ExportSelection::QuotaHistory(id) => {
                    workspace.quota_history_export(&id, include_identifiers)?
                }
                ExportSelection::ActivityHistory(id) => {
                    workspace.activity_history_export(&id, include_identifiers)?
                }
            };
            let when = restore::timestamp(std::time::SystemTime::now())
                .ok_or(CommandError::ExportUnavailable)?;
            (snapshot, when)
        };
        let directory = app
            .path()
            .download_dir()
            .map_err(|_| CommandError::ExportUnavailable)?
            .join("OpenUsage");
        readings_export::create(&directory, snapshot, format, include_identifiers, when)
    })
    .await
    .map_err(|_| CommandError::ExportUnavailable)?
}

#[tauri::command]
async fn export_saved_readings(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<readings_export::ExportReceipt, CommandError> {
    let args: ExportReadingsArgs = arguments(&request)?;
    save_readings_export(
        app,
        Arc::clone(&service.0),
        ExportSelection::Latest(args.profile_ids),
        args.format,
        args.include_identifiers,
        args.confirmed,
    )
    .await
}

#[tauri::command]
async fn export_application_data(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<application_export::ApplicationExportReceipt, CommandError> {
    let args: ExportApplicationArgs = arguments(&request)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ExportUnavailable)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let when = restore::timestamp(std::time::SystemTime::now())
            .ok_or(CommandError::ExportUnavailable)?;
        let directory = app
            .path()
            .download_dir()
            .map_err(|_| CommandError::ExportUnavailable)?
            .join("OpenUsage");
        application_export::create(&directory, workspace, when, args.include_project_names)
    })
    .await
    .map_err(|_| CommandError::ExportUnavailable)?
}

#[tauri::command]
async fn export_quota_history(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<readings_export::ExportReceipt, CommandError> {
    let args: ExportHistoryArgs = arguments(&request)?;
    save_readings_export(
        app,
        Arc::clone(&service.0),
        ExportSelection::QuotaHistory(args.profile_id),
        args.format,
        args.include_identifiers,
        args.confirmed,
    )
    .await
}

#[tauri::command]
async fn export_activity_history(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<readings_export::ExportReceipt, CommandError> {
    let args: ExportHistoryArgs = arguments(&request)?;
    save_readings_export(
        app,
        Arc::clone(&service.0),
        ExportSelection::ActivityHistory(args.profile_id),
        args.format,
        args.include_identifiers,
        args.confirmed,
    )
    .await
}

#[tauri::command]
async fn create_backup(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<backup::BackupDestination, CommandError> {
    let args: BackupArgs = arguments(&request)?;
    workspace::validate_passphrase(&args.password.0)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::BackupUnavailable)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let snapshot = if args.include_project_names {
            workspace.backup_snapshot_with_names()?
        } else {
            workspace.backup_snapshot()?
        };
        let directory = app
            .path()
            .download_dir()
            .map_err(|_| CommandError::BackupUnavailable)?
            .join("OpenUsage");
        backup::create(&directory, snapshot, args.password.0)
    })
    .await
    .map_err(|_| CommandError::BackupUnavailable)?
}

async fn run_profiles(
    service: Arc<Mutex<Option<Workspace>>>,
    operation: ProfileOperation,
) -> Result<ProfileView, CommandError> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProfileUnavailable)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        match operation {
            ProfileOperation::List => workspace.list_profiles(),
            ProfileOperation::Create(label, provider, auth_mode) => {
                workspace.create_profile_for(&label, provider, auth_mode)
            }
            ProfileOperation::Rename(id, label) => workspace.rename_profile(&id, &label),
            ProfileOperation::SetArchived(id, archived) => {
                workspace.set_profile_archived(&id, archived)
            }
            ProfileOperation::Remove(args) => workspace.apply_profile_removal(
                &args.approval_id,
                &args.profile_id,
                args.history,
                args.confirmed,
            ),
        }
    })
    .await
    .map_err(|_| CommandError::ProfileUnavailable)?
}

#[tauri::command]
async fn list_profiles(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProfileView, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    run_profiles(Arc::clone(&service.0), ProfileOperation::List).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetAdapterEnabledArgs {
    adapter_id: String,
    enabled: bool,
}

#[tauri::command]
async fn load_capabilities(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<serde_json::Value, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_capabilities_state()
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn set_adapter_enabled(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<serde_json::Value, CommandError> {
    let args: SetAdapterEnabledArgs = arguments(&request)?;
    tauri::async_runtime::spawn_blocking(move || {
        let service = app.state::<WorkspaceService>();
        let result = service
            .0
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .set_adapter_enabled(&args.adapter_id, args.enabled);
        if args.enabled && result.is_ok() {
            service.3.wake();
            let codex = openusage_locallogs::capabilities::provider_adapter(
                openusage_storage::ProfileProvider::Codex.as_str(),
            );
            if codex.is_some_and(|codex| codex.id == args.adapter_id) {
                resume_codex(app.clone());
            }
        }
        result
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_profile_balance(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Option<openusage_storage::ProfileBalanceRecord>, CommandError> {
    let args: CliProfileIdArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_balance(&args.profile_id)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_adapter_changes(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<serde_json::Value, CommandError> {
    let args: CliProfileIdArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_adapter_changes(&args.profile_id)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn create_profile(
    request: tauri::ipc::Request<'_>,
    window: tauri::WebviewWindow,
    service: State<'_, WorkspaceService>,
) -> Result<ProfileView, CommandError> {
    use tauri::Emitter;
    let view = create_profile_view(request, service).await?;
    // Creation has committed even if the window closes before it receives the roster.
    let _ = window.emit("openusage:profiles-created", &view);
    Ok(view)
}

async fn create_profile_view(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProfileView, CommandError> {
    let _tray = tray::Changed;
    let args: CreateProfileArgs = arguments(&request)?;
    workspace::validate_profile_label(&args.label)?;
    let provider = match args.provider.as_deref() {
        None => openusage_storage::ProfileProvider::Codex,
        Some(raw) => {
            openusage_storage::ProfileProvider::parse(raw).ok_or(CommandError::InvalidArguments)?
        }
    };
    if let Some(key) = args.api_key {
        let workspace = service.0.clone();
        if provider == openusage_storage::ProfileProvider::FixtureApi {
            return tauri::async_runtime::spawn_blocking(move || {
                workspace::connections::add_key_account(
                    &workspace,
                    &args.label,
                    Zeroizing::new(key.0.as_bytes().to_vec()),
                )
            })
            .await
            .map_err(|_| CommandError::ProviderUnavailable)?;
        }
        if workspace::connections::is_user_key_provider(provider) {
            return tauri::async_runtime::spawn_blocking(move || {
                workspace
                    .lock()
                    .map_err(|_| CommandError::StorageUnavailable)?
                    .as_mut()
                    .ok_or(CommandError::WorkspaceLocked)?
                    .add_adapter_key_profile(
                        provider,
                        &args.label,
                        Zeroizing::new(key.0.as_bytes().to_vec()),
                    )
            })
            .await
            .map_err(|_| CommandError::ProviderUnavailable)?;
        }
        return Err(CommandError::InvalidArguments);
    }
    if provider == openusage_storage::ProfileProvider::FixtureApi
        || workspace::connections::is_user_key_provider(provider)
    {
        return Err(CommandError::InvalidArguments);
    }
    let auth_mode = match args.auth_mode.as_deref() {
        None => match provider {
            openusage_storage::ProfileProvider::FixtureApi => {
                return Err(CommandError::InvalidArguments);
            }
            openusage_storage::ProfileProvider::FixtureDevice
            | openusage_storage::ProfileProvider::Codex
            | openusage_storage::ProfileProvider::GithubCopilot => {
                openusage_storage::ProfileAuthMode::DeviceCode
            }
            openusage_storage::ProfileProvider::Claude => {
                openusage_storage::ProfileAuthMode::StatusLine
            }
            openusage_storage::ProfileProvider::Antigravity
            | openusage_storage::ProfileProvider::Kiro => openusage_storage::ProfileAuthMode::Cli,
            openusage_storage::ProfileProvider::Gemini => {
                openusage_storage::ProfileAuthMode::LocalOnly
            }
            _ => return Err(CommandError::InvalidArguments),
        },
        Some(raw) => {
            openusage_storage::ProfileAuthMode::parse(raw).ok_or(CommandError::InvalidArguments)?
        }
    };
    run_profiles(
        Arc::clone(&service.0),
        ProfileOperation::Create(args.label, provider, auth_mode),
    )
    .await
}

#[tauri::command]
async fn rename_profile(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProfileView, CommandError> {
    let _tray = tray::Changed;
    let args: RenameProfileArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.id)?;
    workspace::validate_profile_label(&args.label)?;
    run_profiles(
        Arc::clone(&service.0),
        ProfileOperation::Rename(args.id, args.label),
    )
    .await
}

#[tauri::command]
async fn set_profile_archived(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProfileView, CommandError> {
    let _tray = tray::Changed;
    let args: ArchiveProfileArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.id)?;
    run_profiles(
        Arc::clone(&service.0),
        ProfileOperation::SetArchived(args.id, args.archived),
    )
    .await
}

#[tauri::command]
async fn prepare_profile_removal(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ProfileRemovalPreview, CommandError> {
    let args: PrepareProfileRemovalArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProfileRemovalFailed)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .prepare_profile_removal(&args.profile_id, args.history)
    })
    .await
    .map_err(|_| CommandError::ProfileRemovalFailed)?
}

#[tauri::command]
async fn apply_profile_removal(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProfileView, CommandError> {
    let _tray = tray::Changed;
    let args: ApplyProfileRemovalArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    run_profiles(Arc::clone(&service.0), ProfileOperation::Remove(args)).await
}

#[tauri::command]
async fn cancel_profile_removal(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<restore::Cancelled, CommandError> {
    let args: CancelProfileRemovalArgs = arguments(&request)?;
    restore::validate_preview_id(&args.approval_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProfileRemovalFailed)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .cancel_profile_removal(&args.approval_id)
    })
    .await
    .map_err(|_| CommandError::ProfileRemovalFailed)?
}

#[tauri::command]
async fn list_backups(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<backup_inspection::BackupList, CommandError> {
    match request.body() {
        InvokeBody::Json(body) if body.as_object().is_some_and(|args| args.is_empty()) => {}
        _ => return Err(CommandError::InvalidArguments),
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let state = service
            .lock()
            .map_err(|_| CommandError::BackupUnavailable)?;
        state
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .backup_inspection_directory()?;
        let directory = app
            .path()
            .download_dir()
            .map_err(|_| CommandError::BackupUnavailable)?
            .join("OpenUsage");
        backup_inspection::list(&directory)
    })
    .await
    .map_err(|_| CommandError::BackupUnavailable)?
}

#[tauri::command]
async fn inspect_backup(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<backup_inspection::BackupInspection, CommandError> {
    let args: InspectBackupArgs = arguments(&request)?;
    backup_inspection::validate_file_name(&args.file_name)?;
    workspace::validate_unlock_passphrase(&args.password.0)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let state = service
            .lock()
            .map_err(|_| CommandError::BackupUnavailable)?;
        let staging = state
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .backup_inspection_directory()?;
        let directory = app
            .path()
            .download_dir()
            .map_err(|_| CommandError::BackupUnavailable)?
            .join("OpenUsage");
        backup_inspection::inspect(&directory, &staging, &args.file_name, args.password.0)
    })
    .await
    .map_err(|_| CommandError::BackupUnavailable)?
}

#[tauri::command]
async fn prepare_restore_preview(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
    service: State<'_, WorkspaceService>,
) -> Result<restore::RestorePreview, CommandError> {
    let args: InspectBackupArgs = arguments(&request)?;
    backup_inspection::validate_file_name(&args.file_name)?;
    workspace::validate_unlock_passphrase(&args.password.0)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::BackupUnavailable)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let directory = app
            .path()
            .download_dir()
            .map_err(|_| CommandError::BackupUnavailable)?
            .join("OpenUsage");
        workspace.prepare_restore_preview(&directory, &args.file_name, args.password.0)
    })
    .await
    .map_err(|_| CommandError::BackupUnavailable)?
}

#[tauri::command]
async fn cancel_restore_preview(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<restore::Cancelled, CommandError> {
    let args: CancelRestorePreviewArgs = arguments(&request)?;
    restore::validate_preview_id(&args.preview_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::BackupUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .cancel_restore_preview(&args.preview_id)
    })
    .await
    .map_err(|_| CommandError::BackupUnavailable)?
}

#[tauri::command]
async fn apply_restore(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<restore::Applied, CommandError> {
    let _tray = tray::Changed;
    let args: ApplyRestoreArgs = arguments(&request)?;
    restore::validate_preview_id(&args.preview_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service.lock().map_err(|_| CommandError::RestoreFailed)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .apply_restore(&args.preview_id, args.confirmed)
    })
    .await
    .map_err(|_| CommandError::RestoreFailed)?
}

#[tauri::command]
async fn load_notification_preferences(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::NotificationPreferences, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_notification_preferences()
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn save_notification_preferences(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::NotificationPreferences, CommandError> {
    let args: NotificationPreferencesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .save_notification_preferences(args.preferences)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_reset_notification_preferences(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ResetNotificationPreferences, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_reset_notification_preferences()
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn save_reset_notification_preferences(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ResetNotificationPreferences, CommandError> {
    let args: ResetNotificationPreferencesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .save_reset_notification_preferences(args.preferences)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_alert_history(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::SavedAlertHistory, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_alert_history()
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn list_restore_checkpoints(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<restore::CheckpointList, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let state = service
            .lock()
            .map_err(|_| CommandError::RestoreCheckpointFailed)?;
        state
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .list_restore_checkpoints()
    })
    .await
    .map_err(|_| CommandError::RestoreCheckpointFailed)?
}

#[tauri::command]
async fn prepare_checkpoint_restore_preview(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<restore::CheckpointRestorePreview, CommandError> {
    let args: CheckpointPreviewArgs = arguments(&request)?;
    restore::validate_preview_id(&args.checkpoint_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::RestoreCheckpointFailed)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .prepare_checkpoint_restore_preview(&args.checkpoint_id)
    })
    .await
    .map_err(|_| CommandError::RestoreCheckpointFailed)?
}

fn codex_companion() -> Result<std::path::PathBuf, CommandError> {
    let executable = std::env::current_exe().map_err(|_| CommandError::ProviderSetupUnavailable)?;
    Ok(executable
        .parent()
        .ok_or(CommandError::ProviderSetupUnavailable)?
        .join(if cfg!(windows) {
            "openusage-codex.exe"
        } else {
            "openusage-codex"
        }))
}

/// Prepares the reviewed Codex program for the connected accounts and starts their reads (SC-057).
/// The program is read without the workspace lock. Without one, the saved readings stay.
fn resume_codex(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        let service = app.state::<WorkspaceService>();
        let profiles = service.0.lock().ok().and_then(|state| {
            let workspace = state.as_ref()?;
            workspace
                .has_codex_to_resume()
                .then(|| workspace.provider_discovery_profiles().ok())?
        });
        let (Some(profiles), Ok(companion)) = (profiles, codex_companion()) else {
            return;
        };
        let Ok(approval) = service.2.prepare_saved_connections(&companion, &profiles) else {
            return;
        };
        if let Ok(mut state) = service.0.lock()
            && let Some(workspace) = state.as_mut()
        {
            workspace.resume_codex(&approval.approval_id);
        }
        service.3.wake();
        tray::changed();
    });
}

#[tauri::command]
async fn prepare_provider_connection(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ExecutableApproval, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let companion = codex_companion()?;
    let provider = service.2.clone();
    let workspace = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let state = workspace
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        let profiles = state
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .provider_discovery_profiles()?;
        provider.prepare_connection(&companion, &profiles)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn inspect_provider_executable(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ExecutableCandidate, CommandError> {
    let args: InspectProviderArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .inspect_provider_executable(&args.path)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn approve_provider_executable(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ExecutableApproval, CommandError> {
    let args: ApproveProviderArgs = arguments(&request)?;
    crate::restore::validate_preview_id(&args.candidate_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let provider = service.2.clone();
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        revoke_scheduled(
            &service,
            &provider,
            None,
            workspace::MonitoringIssue::SourceChanged,
        )?;
        let state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .approve_provider_executable(&args.candidate_id, args.confirmed)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn check_profile_connection(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ConnectionDiagnostic, CommandError> {
    let args: ProfileCheckArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let pending = {
            let mut state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .start_profile_check(&args.profile_id)?
        };
        let joined = pending.wait()?;
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .finish_profile_check(joined)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn cancel_profile_check(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::Cancelled, CommandError> {
    let args: ProfileCheckArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let provider = service.2.clone();
    // Cancellation needs no Workspace lock and can interrupt a check while another operation waits.
    tauri::async_runtime::spawn_blocking(move || provider.cancel(&args.profile_id))
        .await
        .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn sign_out_profile(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<ProfileView, CommandError> {
    let _tray = tray::Changed;
    let args: DisconnectArgs = arguments(&request)?;
    let id = match &args {
        DisconnectArgs::Codex(a) if a.confirmed => &a.profile_id,
        DisconnectArgs::Other(a) if a.confirmed => &a.profile_id,
        _ => return Err(CommandError::InvalidArguments),
    };
    workspace::validate_profile_id(id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let pending = {
            let mut state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            let ws = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
            match args {
                DisconnectArgs::Codex(a) => {
                    ws.begin_profile_sign_out(&a.profile_id, &a.approval_id)?
                }
                DisconnectArgs::Other(a) => {
                    if ws.cli_profile_context(&a.profile_id)?.0.as_str() != a.provider {
                        return Err(CommandError::InvalidArguments);
                    }
                    return ws.disconnect_provider(&a.profile_id);
                }
            }
        };
        let joined = pending.wait()?;
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .finish_profile_sign_out(joined)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn discover_provider_executables(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ExecutableDiscovery, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let profiles = {
            let state = service
                .lock()
                .map_err(|_| CommandError::ProviderDiscoveryUnavailable)?;
            state
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .provider_discovery_profiles()?
        };
        provider::discover(&profiles)
    })
    .await
    .map_err(|_| CommandError::ProviderDiscoveryUnavailable)?
}

#[tauri::command]
async fn begin_profile_login(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::LoginReceipt, CommandError> {
    let args: BeginLoginArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let provider = service.2.clone();
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        revoke_scheduled(
            &service,
            &provider,
            Some(&args.profile_id),
            workspace::MonitoringIssue::SignInRequired,
        )?;
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        match args.flow {
            LoginFlowChoice::DeviceCode => state
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .begin_profile_login(&args.profile_id, &args.approval_id, args.confirmed),
            LoginFlowChoice::Browser => state
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .begin_profile_browser_login(&args.profile_id, &args.approval_id, args.confirmed),
        }
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn await_profile_login_prompt(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::LoginPromptReceipt, CommandError> {
    let args: LoginAttemptArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let pending = {
            let state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .await_profile_login_prompt(&args.profile_id, &args.attempt_id)?
        };
        let ready = pending.wait()?;
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .finish_profile_login_prompt(ready)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

const REPOSITORY_PAGE: &str = "https://github.com/Debrato2005/OpenUsage";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArguments {}

// The page is fixed here, so the renderer cannot ask the OS opener for any other address.
#[tauri::command]
fn notification_dispatch_passes() -> u64 {
    #[cfg(feature = "native-test")]
    {
        monitoring::dispatch_passes()
    }
    #[cfg(not(feature = "native-test"))]
    {
        0
    }
}

#[tauri::command]
async fn open_repository_page(request: tauri::ipc::Request<'_>) -> Result<(), CommandError> {
    let _: NoArguments = arguments(&request)?;
    tauri::async_runtime::spawn_blocking(|| {
        open::that_detached(REPOSITORY_PAGE).map_err(|_| CommandError::ProviderBrowserUnavailable)
    })
    .await
    .map_err(|_| CommandError::ProviderBrowserUnavailable)?
}

#[tauri::command]
async fn open_profile_login_page(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<(), CommandError> {
    let args: LoginAttemptArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .open_profile_login_page(&args.profile_id, &args.attempt_id, |url| {
                // Only the validated fixed sign-in page reaches the OS opener.
                open::that_detached(url).map_err(|_| CommandError::ProviderBrowserUnavailable)
            })
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn complete_profile_login(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::LoginOutcome, CommandError> {
    let _tray = tray::Changed;
    let args: LoginAttemptArgs = arguments(&request)?;
    let wake = service.3.waker();
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let pending = {
            let state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .complete_profile_login(&args.profile_id, &args.attempt_id)?
        };
        let completed = pending.wait()?;
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let outcome = workspace.finish_profile_login(completed)?;
        workspace.request_sign_in_reading(&args.profile_id);
        drop(state);
        wake();
        Ok(outcome)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CliProfileIdArgs {
    profile_id: String,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Deserialize)]
#[serde(rename_all = "snake_case")]
enum CliLoginMode {
    #[default]
    Browser,
    NoBrowser,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StartCliLoginArgs {
    profile_id: String,
    #[serde(default)]
    mode: CliLoginMode,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SubmitCliCodeArgs {
    profile_id: String,
    code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetAgentActivityArgs {
    enabled: bool,
    confirmed: bool,
}

/// Runs off the main thread, because the switch and the list read files.
async fn with_agent_activity<T: Send + 'static>(
    service: State<'_, WorkspaceService>,
    read: impl FnOnce(&Workspace) -> Result<T, CommandError> + Send + 'static,
) -> Result<T, CommandError> {
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let state = service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?;
        read(state.as_ref().ok_or(CommandError::WorkspaceLocked)?)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

fn agent_activity_paths() -> Result<(std::path::PathBuf, std::path::PathBuf), CommandError> {
    let cli = provider::multi::find_cli("openusage").ok_or(CommandError::ToolCommandMissing)?;
    let folder =
        provider::multi::default_claude_config_dir().ok_or(CommandError::ToolSettingsUnreadable)?;
    Ok((folder, cli))
}

#[tauri::command]
async fn load_agent_activity(
    service: State<'_, WorkspaceService>,
) -> Result<workspace::agent_activity::AgentActivityView, CommandError> {
    with_agent_activity(service, |workspace| Ok(workspace.agent_activity())).await
}

/// The exact settings change, shown before consent (OU-SRC-012).
#[tauri::command]
async fn preview_agent_activity(
    service: State<'_, WorkspaceService>,
) -> Result<openusage_storage::agent_activity::SettingsChange, CommandError> {
    with_agent_activity(service, |_| {
        let (folder, cli) = agent_activity_paths()?;
        workspace::agent_activity::preview_agent_activity(&folder, &cli)
    })
    .await
}

#[tauri::command]
async fn set_agent_activity(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::agent_activity::AgentActivityView, CommandError> {
    let args: SetAgentActivityArgs = arguments(&request)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    with_agent_activity(service, move |workspace| {
        if !args.enabled {
            return workspace.turn_off_agent_activity();
        }
        let (folder, cli) = agent_activity_paths()?;
        workspace.turn_on_agent_activity(&folder, &cli)
    })
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct InstallClaudeHookArgs {
    profile_id: String,
    confirmed: bool,
    #[serde(default)]
    scope: Option<String>,
}

#[tauri::command]
async fn load_provider_status(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::multi::ProviderCliStatus, CommandError> {
    let args: CliProfileIdArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_cli_provider_status(&args.profile_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn start_provider_cli_login(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::multi::ProviderCliLoginResult, CommandError> {
    let args: StartCliLoginArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let login_coordinator = service.2.clone();
    let service = Arc::clone(&service.0);
    let provider = {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        let workspace = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        let provider = workspace.cli_profile_context(&args.profile_id)?.0;
        if provider == openusage_storage::ProfileProvider::FixtureDevice {
            return workspace.start_device(&args.profile_id);
        }
        if provider == openusage_storage::ProfileProvider::GithubCopilot {
            return workspace.start_adapter_device_flow(&args.profile_id);
        }
        provider
    };
    tauri::async_runtime::spawn_blocking(move || {
        let Some(plan) = provider::multi::resolve_cli_login_plan(
            provider,
            args.mode == CliLoginMode::NoBrowser,
        )?
        else {
            return Ok(provider::multi::ProviderCliLoginResult {
                profile_id: args.profile_id,
                provider: provider.as_str(),
                started: false,
                launched_in_terminal: false,
                auth_url: None,
                message: "No terminal emulator found. Run the sign-in command shown below.".into(),
            });
        };
        let (home, lease) = {
            let mut state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            let (provider_now, home, _, _) = state
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .cli_profile_context(&args.profile_id)?;
            if provider_now != provider {
                return Err(CommandError::InvalidArguments);
            }
            let lease = login_coordinator.reserve_cli_login(&args.profile_id)?;
            (home, lease)
        };
        provider::multi::run_cli_login(lease, plan, &args.profile_id, provider, &home)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn submit_provider_cli_code(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::multi::ProviderCliCodeResult, CommandError> {
    let args: SubmitCliCodeArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let accepted = service.2.submit_cli_code(&args.profile_id, &args.code)?;
    Ok(provider::multi::ProviderCliCodeResult {
        profile_id: args.profile_id,
        accepted,
        message: if accepted {
            "Authorization code sent.".into()
        } else {
            "No sign-in is waiting for a code.".into()
        },
    })
}

#[tauri::command]
async fn cancel_provider_cli_login(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<restore::Cancelled, CommandError> {
    let args: CliProfileIdArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let provider = service.2.clone();
    tauri::async_runtime::spawn_blocking(move || {
        Ok(restore::Cancelled {
            cancelled: provider.cancel_cli_login(&args.profile_id)?,
        })
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn refresh_provider_quota(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::multi_provider::ProviderRefreshResult, CommandError> {
    let _tray = tray::Changed;
    let args: CliProfileIdArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let workspace = Arc::clone(&service.0);
    let result = tauri::async_runtime::spawn_blocking(move || {
        let service = workspace;
        use openusage_storage::{ProfileConnectionState as C, ProfileProvider as P};
        let (provider, home, ws_dir, home_ref) = {
            let mut state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .cli_profile_context(&args.profile_id)?
        };
        if matches!(provider, P::FixtureApi | P::Antigravity)
            || workspace::connections::is_live_adapter_provider(provider)
        {
            return workspace::connections::refresh_direct(&service, &args.profile_id, provider);
        }
        let _slot = {
            let guard = service.lock().map_err(|_| CommandError::ProviderUnavailable)?;
            guard.as_ref().ok_or(CommandError::WorkspaceLocked)?.reserve_adapter(&args.profile_id)?
        };
        match provider {
            P::Codex | P::FixtureApi | P::FixtureDevice => Err(CommandError::InvalidArguments),
            P::GithubCopilot
            | P::Kiro
            | P::OpenRouter
            | P::Glm
            | P::DeepSeek
            | P::Kimi
            | P::MiniMax
            | P::Cline => Err(CommandError::InvalidArguments),
            P::Gemini => Ok(workspace::multi_provider::ProviderRefreshResult {
                profile_id: args.profile_id,
                provider: provider.as_str(),
                status: "not_available",
                message: "Gemini CLI does not expose non-interactive quota yet.".into(),
                quota: None,
            }),
            P::Claude => {
                // Check auth in the directory that owns this profile's hook so default-target
                // hooks (SC-045) are checked against ~/.claude while isolated hooks stay isolated.
                let (isolated_hook, _, _) =
                    provider::multi::claude_hook_status_for(&home, &args.profile_id);
                let default_dir = (!isolated_hook)
                    .then(provider::multi::default_claude_config_dir)
                    .flatten()
                    .filter(|dir| {
                        *dir != home
                            && provider::multi::claude_hook_status_for(dir, &args.profile_id).0
                    });
                let auth_dir = default_dir.as_deref().unwrap_or(&home);
                let Some((logged_in, plan)) = provider::multi::check_claude_logged_in(auth_dir)
                else {
                    // Missing CLI, timeout, or invalid status JSON is unknown auth, not signed out.
                    return Err(CommandError::ProviderUnavailable);
                };
                if !logged_in {
                    let mut state = service
                        .lock()
                        .map_err(|_| CommandError::ProviderUnavailable)?;
                    let ws = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
                    ws.commit_cli_connection_state(
                        &args.profile_id,
                        &home_ref,
                        C::AuthenticationRequired,
                    )?;
                    return Ok(workspace::multi_provider::ProviderRefreshResult {
                        profile_id: args.profile_id,
                        provider: provider.as_str(),
                        status: "auth_required",
                        message: if default_dir.is_some() {
                            "Sign in with Claude Code in the folder used by this profile's statusLine hook."
                                .into()
                        } else {
                            "Sign in with Claude Code using this profile's isolated folder.".into()
                        },
                        quota: None,
                    });
                }
                let capture = provider::multi::read_claude_capture(&ws_dir, &args.profile_id)?;
                let mut state = service
                    .lock()
                    .map_err(|_| CommandError::ProviderUnavailable)?;
                let ws = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
                if let Some(parsed) = capture.filter(|p| !p.limits.is_empty()) {
                    let quota =
                        ws.commit_cli_quota(&args.profile_id, provider, &home_ref, parsed, plan)?;
                    return Ok(workspace::multi_provider::ProviderRefreshResult {
                        profile_id: args.profile_id,
                        provider: provider.as_str(),
                        status: "saved",
                        message: "Quota updated from statusLine capture.".into(),
                        quota,
                    });
                }
                ws.commit_cli_connection_state(&args.profile_id, &home_ref, C::Connected)?;
                Ok(workspace::multi_provider::ProviderRefreshResult {
                    profile_id: args.profile_id,
                    provider: provider.as_str(),
                    status: "no_capture",
                    message: "Signed in. Enable the statusLine hook and send one turn in Claude Code to capture limits.".into(),
                    quota: None,
                })
            }
            P::Antigravity => {
                let now = jiff::Timestamp::now()
                    .strftime("%Y-%m-%dT%H:%M:%S%.3fZ")
                    .to_string();
                match provider::multi::fetch_antigravity_usage(&home, now) {
                    Ok(parsed) => {
                        let mut state = service
                            .lock()
                            .map_err(|_| CommandError::ProviderUnavailable)?;
                        let ws = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
                        let quota = ws.commit_cli_quota(&args.profile_id, provider, &home_ref, parsed, None)?;
                        Ok(workspace::multi_provider::ProviderRefreshResult {
                            profile_id: args.profile_id,
                            provider: provider.as_str(),
                            status: "saved",
                            message: "Quota updated from agy /usage.".into(),
                            quota,
                        })
                    }
                    Err(CommandError::ProviderAuthenticationRequired) => {
                        let mut state = service
                            .lock()
                            .map_err(|_| CommandError::ProviderUnavailable)?;
                        let ws = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
                        ws.commit_cli_connection_state(&args.profile_id, &home_ref, C::AuthenticationRequired)?;
                        Ok(workspace::multi_provider::ProviderRefreshResult {
                            profile_id: args.profile_id,
                            provider: provider.as_str(),
                            status: "auth_required",
                            message: "Sign in with Antigravity first, then click Refresh usage.".into(),
                            quota: None,
                        })
                    }
                    Err(err) => Err(err),
                }
            }
        }
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?;
    // The read held a slot, so a scheduled read can be due now.
    service.3.wake();
    result
}

#[tauri::command]
async fn install_claude_statusline_hook(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::multi::ClaudeHookResult, CommandError> {
    let args: InstallClaudeHookArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let (provider, home, _, home_ref) = {
            let mut state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .cli_profile_context(&args.profile_id)?
        };
        if provider != openusage_storage::ProfileProvider::Claude {
            return Err(CommandError::InvalidArguments);
        }
        let Some(openusage_cli) = provider::multi::find_cli("openusage") else {
            return Ok(provider::multi::ClaudeHookResult {
                profile_id: args.profile_id,
                hook_installed: false,
                hook_chained: false,
                hook_blocked_reason: Some(
                    "Install the openusage CLI on PATH (or beside the desktop binary) before enabling the statusLine hook.".into(),
                ),
            });
        };
        let target = match args.scope.as_deref() {
            Some("isolated") => home,
            Some("default") => {
                let default_dir = provider::multi::default_claude_config_dir()
                    .ok_or(CommandError::ProviderUnavailable)?;
                std::fs::create_dir_all(&default_dir)
                    .map_err(|_| CommandError::ProviderUnavailable)?;
                default_dir
            }
            None => {
                if let Some(default_dir) = provider::multi::default_claude_config_dir() {
                    std::fs::create_dir_all(&default_dir)
                        .map_err(|_| CommandError::ProviderUnavailable)?;
                    default_dir
                } else {
                    home
                }
            }
            Some(_) => return Err(CommandError::InvalidArguments),
        };
        if !matches!(provider::multi::check_claude_logged_in(&target), Some((true, _))) {
            return Err(CommandError::ProviderAuthenticationRequired);
        }
        let mut state = service.lock().map_err(|_| CommandError::ProviderUnavailable)?;
        let ws = state.as_mut().ok_or(CommandError::WorkspaceLocked)?;
        if ws.cli_profile_context(&args.profile_id)?.3 != home_ref {
            return Err(CommandError::ProfileUnavailable);
        }
        let result = provider::multi::install_claude_hook(&target, &args.profile_id, &openusage_cli, true)?;
        if result.hook_installed {
            ws.commit_cli_connection_state(&args.profile_id, &home_ref, openusage_storage::ProfileConnectionState::Connected)?;
        }
        Ok(result)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn uninstall_claude_statusline_hook(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::multi::ClaudeHookResult, CommandError> {
    let args: CliProfileIdArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let (provider, home, ws_dir, _) = {
            let mut state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_mut()
                .ok_or(CommandError::WorkspaceLocked)?
                .cli_profile_context(&args.profile_id)?
        };
        if provider != openusage_storage::ProfileProvider::Claude {
            return Err(CommandError::InvalidArguments);
        }
        let default_res = if let Some(default_dir) = provider::multi::default_claude_config_dir()
            && default_dir != home
        {
            let owned = provider::multi::claude_hook_status_for(&default_dir, &args.profile_id).0;
            match provider::multi::uninstall_claude_hook(&default_dir, &ws_dir, &args.profile_id) {
                Ok(res) => Some(Ok(res)),
                Err(err) if owned => Some(Err(err)),
                Err(_) => None,
            }
        } else {
            None
        };
        if let Some(Err(err)) = default_res {
            return Err(err);
        }
        provider::multi::uninstall_claude_hook(&home, &ws_dir, &args.profile_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn cancel_profile_login(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::Cancelled, CommandError> {
    let args: LoginAttemptArgs = arguments(&request)?;
    let provider = service.2.clone();
    tauri::async_runtime::spawn_blocking(move || {
        provider.cancel_login(&args.profile_id, &args.attempt_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn load_profile_refresh_status(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ProfileRefreshStatus, CommandError> {
    let args: ProfileCheckArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_refresh_status(&args.profile_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn begin_profile_collection_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::CollectionReceipt, CommandError> {
    let args: BeginReadArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .begin_profile_collection_read(&args.profile_id, &args.approval_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn complete_profile_collection_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::CollectionOutcome, CommandError> {
    let _tray = tray::Changed;
    let args: ProfileReadArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let pending = {
            let state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .complete_profile_collection_read(&args.profile_id, &args.request_id)?
        };
        let completed = match pending.wait_with_failure() {
            Ok(completed) => completed,
            Err(joined) => {
                let error = joined.error;
                if let Ok(mut state) = service.lock()
                    && let Some(workspace) = state.as_mut()
                {
                    let recorded = joined.failure.map_or(Ok(()), |failure| {
                        workspace.record_profile_read_failure(failure)
                    });
                    workspace.note_collection_failure(&args.profile_id, &args.request_id);
                    workspace.note_monitoring_read_error(&args.profile_id, &args.request_id, error);
                    recorded?;
                }
                return Err(error);
            }
        };
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .finish_profile_collection_read(completed)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn cancel_profile_collection_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::Cancelled, CommandError> {
    let args: ProfileReadArgs = arguments(&request)?;
    let provider = service.2.clone();
    tauri::async_runtime::spawn_blocking(move || {
        provider.cancel_collection(&args.profile_id, &args.request_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn review_profile_collection_association(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ReadAssociationReview, CommandError> {
    let args: BeginReadArgs = arguments(&request)?;
    restore::validate_preview_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .review_profile_collection_association(&args.profile_id, &args.approval_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn begin_profile_collection_reassociation(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::CollectionReceipt, CommandError> {
    let args: ActivityReassociationArgs = arguments(&request)?;
    restore::validate_preview_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    restore::validate_preview_id(&args.review_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .begin_profile_collection_reassociation(
                &args.profile_id,
                &args.approval_id,
                &args.review_id,
                args.confirmed,
            )
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn begin_profile_quota_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::QuotaReceipt, CommandError> {
    let args: BeginReadArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .begin_profile_quota_read(&args.profile_id, &args.approval_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn complete_profile_quota_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::QuotaOutcome, CommandError> {
    let _tray = tray::Changed;
    let args: ProfileReadArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let pending = {
            let state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .complete_profile_quota_read(&args.profile_id, &args.request_id)?
        };
        let completed = match pending.wait_with_failure() {
            Ok(completed) => completed,
            Err(joined) => {
                let error = joined.error;
                if let Ok(mut state) = service.lock()
                    && let Some(workspace) = state.as_mut()
                {
                    let recorded = joined.failure.map_or(Ok(()), |failure| {
                        workspace.record_profile_read_failure(failure)
                    });
                    workspace.note_quota_failure(&args.profile_id, &args.request_id);
                    workspace.note_monitoring_read_error(&args.profile_id, &args.request_id, error);
                    recorded?;
                }
                return Err(error);
            }
        };
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .finish_profile_quota_read(completed)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn cancel_profile_quota_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::Cancelled, CommandError> {
    let args: ProfileReadArgs = arguments(&request)?;
    let provider = service.2.clone();
    tauri::async_runtime::spawn_blocking(move || {
        provider.cancel_quota(&args.profile_id, &args.request_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RosterLayoutArgs {
    layout: Option<workspace::RosterLayout>,
}

#[tauri::command]
async fn load_account_identities(
    service: State<'_, WorkspaceService>,
) -> Result<workspace::AccountIdentitiesView, CommandError> {
    let service = service.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_account_identities()
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_roster_layout(
    service: State<'_, WorkspaceService>,
) -> Result<Option<workspace::RosterLayout>, CommandError> {
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_roster_layout()
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn save_roster_layout(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Option<workspace::RosterLayout>, CommandError> {
    let args: RosterLayoutArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .save_roster_layout(args.layout)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_profile_quota(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Option<workspace::SavedProfileQuota>, CommandError> {
    let args: ProfileCheckArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_quota(&args.profile_id)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_profile_quota_history(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ProfileQuotaHistory, CommandError> {
    let args: ProfileHistoryArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    if let Some(cursor) = &args.before_run_id {
        restore::validate_preview_id(cursor)?;
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_quota_history(&args.profile_id, args.before_run_id.as_deref())
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_profile_activity_history(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ProfileActivityHistory, CommandError> {
    let args: ProfileHistoryArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    if let Some(cursor) = &args.before_run_id {
        restore::validate_preview_id(cursor)?;
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_activity_history(&args.profile_id, args.before_run_id.as_deref())
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_activity_dashboard(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ActivityDashboard, CommandError> {
    let args: ActivityDashboardArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_activity_dashboard(
                &args.profile_ids,
                &args.view,
                &args.mode,
                &args.start_date,
                &args.end_date,
            )
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_combined_heatmap(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::CombinedHeatmapEligibility, CommandError> {
    let args: CombinedHeatmapArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_combined_heatmap(&args.profile_ids)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_profile_heatmap(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Option<workspace::ProfileHeatmap>, CommandError> {
    let args: ProfileHeatmapArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_heatmap(&args.profile_id, &args.mode, args.period_days)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_profile_reading_evidence(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Option<workspace::ProfileReadingEvidence>, CommandError> {
    let args: ReadingEvidenceArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    workspace::validate_profile_id(&args.run_id).map_err(|_| CommandError::InvalidArguments)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_reading_evidence(&args.profile_id, args.method, &args.run_id)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn load_profile_activity(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<Option<workspace::SavedProfileActivity>, CommandError> {
    let args: ProfileCheckArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?
            .as_ref()
            .ok_or(CommandError::WorkspaceLocked)?
            .load_profile_activity(&args.profile_id)
    })
    .await
    .map_err(|_| CommandError::StorageUnavailable)?
}

#[tauri::command]
async fn begin_profile_activity_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ActivityReceipt, CommandError> {
    let args: BeginReadArgs = arguments(&request)?;
    workspace::validate_profile_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .begin_profile_activity_read(&args.profile_id, &args.approval_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn review_profile_quota_association(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ReadAssociationReview, CommandError> {
    let args: BeginReadArgs = arguments(&request)?;
    restore::validate_preview_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .review_profile_quota_association(&args.profile_id, &args.approval_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn begin_profile_quota_reassociation(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::QuotaReceipt, CommandError> {
    let args: ActivityReassociationArgs = arguments(&request)?;
    restore::validate_preview_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    restore::validate_preview_id(&args.review_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .begin_profile_quota_reassociation(
                &args.profile_id,
                &args.approval_id,
                &args.review_id,
                args.confirmed,
            )
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn review_profile_activity_association(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<workspace::ReadAssociationReview, CommandError> {
    let args: BeginReadArgs = arguments(&request)?;
    restore::validate_preview_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .review_profile_activity_association(&args.profile_id, &args.approval_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn begin_profile_activity_reassociation(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ActivityReceipt, CommandError> {
    let args: ActivityReassociationArgs = arguments(&request)?;
    restore::validate_preview_id(&args.profile_id)?;
    restore::validate_preview_id(&args.approval_id)?;
    restore::validate_preview_id(&args.review_id)?;
    if !args.confirmed {
        return Err(CommandError::InvalidArguments);
    }
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .begin_profile_activity_reassociation(
                &args.profile_id,
                &args.approval_id,
                &args.review_id,
                args.confirmed,
            )
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn complete_profile_activity_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::ActivityOutcome, CommandError> {
    let _tray = tray::Changed;
    let args: ProfileReadArgs = arguments(&request)?;
    let service = Arc::clone(&service.0);
    tauri::async_runtime::spawn_blocking(move || {
        let pending = {
            let state = service
                .lock()
                .map_err(|_| CommandError::ProviderUnavailable)?;
            state
                .as_ref()
                .ok_or(CommandError::WorkspaceLocked)?
                .complete_profile_activity_read(&args.profile_id, &args.request_id)?
        };
        let completed = match pending.wait_with_failure() {
            Ok(completed) => completed,
            Err(joined) => {
                let error = joined.error;
                if let Ok(mut state) = service.lock()
                    && let Some(workspace) = state.as_mut()
                {
                    let recorded = joined.failure.map_or(Ok(()), |failure| {
                        workspace.record_profile_read_failure(failure)
                    });
                    workspace.note_activity_failure(&args.profile_id, &args.request_id);
                    workspace.note_monitoring_read_error(&args.profile_id, &args.request_id, error);
                    recorded?;
                }
                return Err(error);
            }
        };
        let mut state = service
            .lock()
            .map_err(|_| CommandError::ProviderUnavailable)?;
        state
            .as_mut()
            .ok_or(CommandError::WorkspaceLocked)?
            .finish_profile_activity_read(completed)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

#[tauri::command]
async fn cancel_profile_activity_read(
    request: tauri::ipc::Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<provider::Cancelled, CommandError> {
    let args: ProfileReadArgs = arguments(&request)?;
    let provider = service.2.clone();
    tauri::async_runtime::spawn_blocking(move || {
        provider.cancel_activity(&args.profile_id, &args.request_id)
    })
    .await
    .map_err(|_| CommandError::ProviderUnavailable)?
}

fn is_bundled_url(url: &tauri::Url) -> bool {
    url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && ((url.scheme() == "tauri" && url.host_str() == Some("localhost"))
            || (url.scheme() == "http" && url.host_str() == Some("tauri.localhost")))
}

async fn tokio_sleep(duration: std::time::Duration) {
    #[cfg(target_os = "linux")]
    tokio::time::sleep(duration).await;
    #[cfg(not(target_os = "linux"))]
    std::thread::sleep(duration);
}

fn build_main(app: &AppHandle) -> Result<tauri::WebviewWindow, Box<dyn std::error::Error>> {
    let window = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or("missing main window configuration")?;
    let native = WebviewWindowBuilder::from_config(app, &window)?
        .visible(false)
        .title(if cfg!(feature = "native-test") {
            "OpenUsage — Test workspace"
        } else {
            "OpenUsage"
        })
        .on_navigation(is_bundled_url)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    #[cfg(target_os = "linux")]
    {
        window_chrome::install(&native)?;
        tray::terminate_webview_on_destroy(&native);
    }
    native.show()?;
    Ok(native)
}

/// Shows the dashboard, building its web view again if the window was closed to the tray.
pub(crate) fn open_dashboard(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    let app = app.clone();
    let main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if build_main(&main).is_err() {
            eprintln!("OpenUsage could not open the dashboard.");
        }
    });
}

#[tauri::command]
fn load_tray(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<tray::TrayState, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    Ok(app.state::<tray::TrayService>().state(&app))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TrayPreferencesArgs {
    preferences: tray::TrayPreferences,
}

#[tauri::command]
fn save_tray_preferences(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<tray::TrayState, CommandError> {
    let args: TrayPreferencesArgs = arguments(&request)?;
    app.state::<tray::TrayService>()
        .save(&app, args.preferences)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StartAtLoginArgs {
    enabled: bool,
}

#[tauri::command]
fn set_start_at_login(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<tray::TrayState, CommandError> {
    let args: StartAtLoginArgs = arguments(&request)?;
    autostart::set(&app, args.enabled)?;
    Ok(app.state::<tray::TrayService>().state(&app))
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum TrayActionKind {
    Dashboard,
    Panel,
    Refresh,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TrayActionArgs {
    action: TrayActionKind,
}

#[tauri::command]
fn tray_action(request: tauri::ipc::Request<'_>, app: AppHandle) -> Result<(), CommandError> {
    let args: TrayActionArgs = arguments(&request)?;
    match args.action {
        TrayActionKind::Dashboard => open_dashboard(&app),
        TrayActionKind::Panel => tray::open_panel(&app),
        TrayActionKind::Refresh => tray::refresh_now(&app),
    }
    Ok(())
}

fn main() {
    // OU-PLAT-011: on Wayland with NVIDIA, disable WebKitGTK DMABUF automatically unless the user
    // already configured the variable. Runs before any thread or GTK initialization.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WAYLAND_DISPLAY").is_some()
        && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
        && (std::path::Path::new("/dev/nvidia0").exists()
            || std::path::Path::new("/sys/module/nvidia").exists())
    {
        // SAFETY: called at process start before any threads or GTK initialize.
        unsafe {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
    let request = instance::Request::from_args(std::env::args().skip(1));
    if instance::forward(request) {
        return;
    }
    #[cfg(target_os = "linux")]
    if request == instance::Request::TrayResume {
        tray::collect_inherited_children();
    }
    if request == instance::Request::Background {
        local_logs::defer_initial_scan_for_login();
    }
    // Keep the async pool compact for an idle tray app instead of spawning one thread per CPU core.
    #[cfg(target_os = "linux")]
    let _runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(16)
        .enable_all()
        .build()
        .ok()
        .inspect(|rt| tauri::async_runtime::set(rt.handle().clone()));
    tauri::Builder::default()
        .manage(tray::TrayService::default())
        .manage(WorkspaceService::default())
        .manage(shutdown::Shutdown::default())
        .manage(display_scale::DisplayScaleService::default())
        .invoke_handler(dashboard_handler(tauri::generate_handler![
            load_tray,
            load_capabilities,
            set_adapter_enabled,
            load_profile_balance,
            load_adapter_changes,
            save_tray_preferences,
            set_start_at_login,
            tray_action,
            open_repository_page,
            notification_dispatch_passes,
            leaderboard::load_leaderboard,
            private_sync::load_private_sync,
            private_sync::begin_private_sync_link,
            private_sync::cancel_private_sync_link,
            private_sync::open_private_sync_login_page,
            private_sync::sync_private_now,
            private_sync::set_private_sync_paused,
            private_sync::set_private_sync_sharing,
            private_sync::load_private_sync_browsers,
            private_sync::revoke_private_sync_browser,
            private_sync::unlink_private_sync,
            private_sync::show_private_sync_qr,
            private_sync::copy_private_sync_link,
            leaderboard::load_leaderboard_rank,
            weather::exchange_weather,
            leaderboard::refresh_leaderboard,
            leaderboard::confirm_leaderboard_sync,
            leaderboard::begin_leaderboard,
            leaderboard::cancel_leaderboard,
            leaderboard::open_leaderboard_login_page,
            leagues::league_request,
            subscriptions::list_subscriptions,
            subscriptions::create_subscription,
            subscriptions::update_subscription,
            subscriptions::set_subscription_archived,
            subscriptions::delete_subscription,
            local_logs::load_local_logs,
            local_logs::load_local_log_tool_status,
            local_logs::scan_local_logs,
            local_logs::save_local_log_consent,
            projects::load_project_switches,
            projects::save_project_switch,
            projects::delete_project_names,
            local_usage::projects::load_projects,
            local_usage::projects::load_project,
            local_usage::projects::rename_project,
            local_usage::projects::link_projects,
            local_usage::projects::unlink_project,
            local_usage::projects::export_projects,
            local_usage::load_local_usage,
            share::load_share_image,
            share::save_share_image,
            bootstrap,
            get_display_scale,
            set_display_scale,
            load_profile_plan,
            setup_workspace,
            set_theme,
            time_zone::load_time_zone,
            time_zone::set_time_zone,
            create_backup,
            export_saved_readings,
            export_quota_history,
            export_activity_history,
            export_application_data,
            delete_all_local_data,
            list_profiles,
            create_profile,
            rename_profile,
            set_profile_archived,
            prepare_profile_removal,
            apply_profile_removal,
            cancel_profile_removal,
            list_backups,
            inspect_backup,
            prepare_restore_preview,
            cancel_restore_preview,
            apply_restore,
            list_restore_checkpoints,
            prepare_checkpoint_restore_preview,
            prepare_provider_connection,
            inspect_provider_executable,
            approve_provider_executable,
            check_profile_connection,
            sign_out_profile,
            cancel_profile_check,
            begin_profile_login,
            await_profile_login_prompt,
            open_profile_login_page,
            complete_profile_login,
            cancel_profile_login,
            load_provider_status,
            start_provider_cli_login,
            submit_provider_cli_code,
            cancel_provider_cli_login,
            refresh_provider_quota,
            install_claude_statusline_hook,
            uninstall_claude_statusline_hook,
            load_agent_activity,
            preview_agent_activity,
            set_agent_activity,
            discover_provider_executables,
            load_monitoring,
            start_profile_monitoring,
            pause_profile_monitoring,
            load_profile_refresh_status,
            begin_profile_collection_read,
            complete_profile_collection_read,
            cancel_profile_collection_read,
            review_profile_collection_association,
            begin_profile_collection_reassociation,
            begin_profile_quota_read,
            complete_profile_quota_read,
            cancel_profile_quota_read,
            workspace::workbench::load_workbench,
            workspace::workbench::change_workbench,
            workspace::workbench::subscription_coverage,
            load_profile_quota,
            load_account_identities,
            load_roster_layout,
            save_roster_layout,
            load_profile_quota_history,
            load_profile_activity_history,
            load_alert_history,
            load_notification_preferences,
            save_notification_preferences,
            load_reset_notification_preferences,
            save_reset_notification_preferences,
            review_profile_quota_association,
            begin_profile_quota_reassociation,
            load_profile_activity,
            load_profile_reading_evidence,
            load_profile_heatmap,
            load_combined_heatmap,
            load_activity_dashboard,
            begin_profile_activity_read,
            begin_profile_activity_reassociation,
            review_profile_activity_association,
            complete_profile_activity_read,
            cancel_profile_activity_read
        ]))
        .setup(move |app| {
            let handle = app.handle().clone();
            local_logs::set_app_handle(handle.clone());
            autostart::ensure_launcher_entry(&handle);
            app.state::<tray::TrayService>().start(&handle);
            instance::listen(handle.clone());
            match request {
                instance::Request::Dashboard => {
                    build_main(&handle)?;
                }
                instance::Request::Panel
                | instance::Request::Background
                | instance::Request::TrayResume => {
                    // No window yet: open the workspace here so the tray and alerts work.
                    let service = Arc::clone(&app.state::<WorkspaceService>().0);
                    let background = handle.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ =
                            run_workspace(background.clone(), service, Operation::Bootstrap).await;
                        background.state::<tray::TrayService>().wake();
                        if request == instance::Request::Panel {
                            tray::open_panel(&background);
                            return;
                        }
                        if request == instance::Request::TrayResume {
                            return;
                        }
                        // A login start with no tray host would leave nothing to see or quit.
                        tokio_sleep(std::time::Duration::from_secs(20)).await;
                        if !background.state::<tray::TrayService>().hosted()
                            && background.webview_windows().is_empty()
                        {
                            open_dashboard(&background);
                        }
                    });
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Failed to start OpenUsage")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                // Closing the last window leaves OpenUsage in a visible tray. Quit passes a code.
                if code.is_none() && app.state::<tray::TrayService>().keeps_running() {
                    api.prevent_exit();
                    #[cfg(target_os = "linux")]
                    if std::env::var_os("OPENUSAGE_DISABLE_TRAY_REEXEC").is_none() {
                        tray::schedule_reexec_when_idle(app);
                    }
                    return;
                }
                shutdown::Shutdown::request(app, &api, code);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{ApplyProfileRemovalArgs, CancelProfileRemovalArgs, PrepareProfileRemovalArgs};
    use super::{
        ApplyRestoreArgs, ApproveProviderArgs, ArchiveProfileArgs, BackupArgs, BeginLoginArgs,
        BeginReadArgs, CancelRestorePreviewArgs, CheckpointPreviewArgs, CreateProfileArgs,
        DeleteLocalDataArgs, DisplayScaleArgs, ExportApplicationArgs, ExportHistoryArgs,
        InspectBackupArgs, InspectProviderArgs, ListProfilesArgs, LoginAttemptArgs,
        ProfileCheckArgs, ProfileHistoryArgs, ProfilePlanArgs, ProfileReadArgs, RenameProfileArgs,
        SetupArgs, SignOutArgs, ThemeArgs, is_bundled_url,
    };

    #[test]
    fn profile_removal_arguments_require_exact_typed_consent_without_private_fields() {
        let profile = "11111111-1111-4111-8111-111111111111";
        let approval = "22222222-2222-4222-8222-222222222222";
        let prepare = serde_json::json!({"profileId":profile,"history":"delete"});
        assert!(serde_json::from_value::<PrepareProfileRemovalArgs>(prepare.clone()).is_ok());
        for (field, value) in [
            ("history", serde_json::json!("erase")),
            ("history", serde_json::json!(null)),
            ("profileId", serde_json::json!([])),
            ("home", serde_json::json!("/synthetic/private")),
            ("revision", serde_json::json!(1)),
            ("allProfiles", serde_json::json!(true)),
        ] {
            let mut invalid = prepare.clone();
            invalid[field] = value;
            assert!(serde_json::from_value::<PrepareProfileRemovalArgs>(invalid).is_err());
        }
        let apply = serde_json::json!({"profileId":profile,"approvalId":approval,"history":"archive","confirmed":true});
        assert!(serde_json::from_value::<ApplyProfileRemovalArgs>(apply.clone()).is_ok());
        for field in ["profileId", "approvalId", "history", "confirmed"] {
            let mut invalid = apply.clone();
            invalid.as_object_mut().unwrap().remove(field);
            assert!(serde_json::from_value::<ApplyProfileRemovalArgs>(invalid).is_err());
        }
        for (field, value) in [
            ("confirmed", serde_json::json!("true")),
            ("confirmed", serde_json::json!(null)),
            ("history", serde_json::json!(["delete"])),
            ("profileIds", serde_json::json!([profile])),
            ("path", serde_json::json!("/synthetic/private")),
        ] {
            let mut invalid = apply.clone();
            invalid[field] = value;
            assert!(serde_json::from_value::<ApplyProfileRemovalArgs>(invalid).is_err());
        }
        assert!(
            serde_json::from_value::<CancelProfileRemovalArgs>(
                serde_json::json!({"approvalId":approval})
            )
            .is_ok()
        );
        assert!(
            serde_json::from_value::<CancelProfileRemovalArgs>(
                serde_json::json!({"approvalId":approval,"all":true})
            )
            .is_err()
        );
    }

    #[test]
    fn sign_out_requires_selected_approval_explicit_consent_and_no_injected_scope() {
        let value =
            serde_json::json!({"profileId":"selected", "approvalId":"reviewed", "confirmed":true});
        assert!(
            serde_json::from_value::<SignOutArgs>(value.clone())
                .unwrap()
                .confirmed
        );
        for field in ["profileId", "approvalId", "confirmed"] {
            let mut invalid = value.clone();
            invalid.as_object_mut().unwrap().remove(field);
            assert!(serde_json::from_value::<SignOutArgs>(invalid).is_err());
        }
        for (field, content) in [
            ("path", serde_json::json!("/external")),
            ("allProfiles", serde_json::json!(true)),
            ("confirmed", serde_json::json!("true")),
        ] {
            let mut invalid = value.clone();
            invalid[field] = content;
            assert!(serde_json::from_value::<SignOutArgs>(invalid).is_err());
        }
    }

    #[test]
    fn deletion_arguments_require_boolean_consent_and_refuse_caller_paths() {
        for invalid in [
            r#"{}"#,
            r#"{"confirmed":"true"}"#,
            r#"{"confirmed":null}"#,
            r#"{"confirmed":true,"path":"/external"}"#,
            r#"{"confirmed":true,"profileIds":[]}"#,
        ] {
            assert!(serde_json::from_str::<DeleteLocalDataArgs>(invalid).is_err());
        }
        assert!(
            serde_json::from_str::<DeleteLocalDataArgs>(r#"{"confirmed":true}"#)
                .unwrap()
                .confirmed
        );
        assert!(
            !serde_json::from_str::<DeleteLocalDataArgs>(r#"{"confirmed":false}"#)
                .unwrap()
                .confirmed
        );
    }

    #[test]
    fn history_export_requires_explicit_typed_consent_and_no_caller_path_or_limit() {
        let valid = serde_json::json!({"profileId":"11111111-1111-4111-8111-111111111111", "format":"csv", "includeIdentifiers":false, "confirmed":true});
        assert!(serde_json::from_value::<ExportHistoryArgs>(valid.clone()).is_ok());
        for field in ["profileId", "format", "includeIdentifiers", "confirmed"] {
            let mut missing = valid.clone();
            missing.as_object_mut().unwrap().remove(field);
            assert!(serde_json::from_value::<ExportHistoryArgs>(missing).is_err());
        }
        for (field, value) in [
            ("path", serde_json::json!("/external")),
            ("limit", serde_json::json!(20)),
            ("confirmed", serde_json::json!("true")),
            ("format", serde_json::json!("xml")),
        ] {
            let mut invalid = valid.clone();
            invalid[field] = value;
            assert!(serde_json::from_value::<ExportHistoryArgs>(invalid).is_err());
        }
    }

    #[test]
    fn full_application_export_requires_consent_and_rejects_caller_scope() {
        assert!(
            serde_json::from_str::<ExportApplicationArgs>(r#"{"confirmed":true}"#)
                .unwrap()
                .confirmed
        );
        assert!(
            !serde_json::from_str::<ExportApplicationArgs>(r#"{"confirmed":false}"#)
                .unwrap()
                .confirmed
        );
        for invalid in [
            r#"{}"#,
            r#"{"confirmed":"true"}"#,
            r#"{"confirmed":true,"path":"/external"}"#,
            r#"{"confirmed":true,"format":"csv"}"#,
            r#"{"confirmed":true,"profileIds":[]}"#,
            r#"{"confirmed":true,"limit":10}"#,
        ] {
            assert!(serde_json::from_str::<ExportApplicationArgs>(invalid).is_err());
        }
    }

    #[test]
    fn display_and_plan_commands_reject_paths_and_incorrect_types() {
        for invalid in [
            r#"{}"#,
            r#"{"percent":"125"}"#,
            r#"{"percent":125.5}"#,
            r#"{"percent":-1}"#,
            r#"{"percent":125,"path":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<DisplayScaleArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"profileId":"synthetic"}"#,
            r#"{"profileId":"synthetic","bindingId":null}"#,
            r#"{"profileId":"synthetic","bindingId":"synthetic","email":"private"}"#,
        ] {
            assert!(serde_json::from_str::<ProfilePlanArgs>(invalid).is_err());
        }
    }

    #[test]
    fn quota_history_command_requires_nullable_cursor_and_refuses_extra_scope() {
        for invalid in [
            r#"{}"#,
            r#"{"profileId":"synthetic"}"#,
            r#"{"profileId":"synthetic","beforeRunId":1}"#,
            r#"{"profileId":"synthetic","beforeRunId":null,"limit":1000}"#,
            r#"{"profileId":"synthetic","beforeRunId":null,"bindingId":"injected"}"#,
        ] {
            assert!(serde_json::from_str::<ProfileHistoryArgs>(invalid).is_err());
        }
        assert!(
            serde_json::from_str::<ProfileHistoryArgs>(
                r#"{"profileId":"synthetic","beforeRunId":null}"#
            )
            .is_ok()
        );
    }

    #[test]
    fn storage_commands_reject_unexpected_fields_and_incorrect_value_types() {
        for invalid in [
            r#"{}"#,
            r#"{"profileId":"synthetic"}"#,
            r#"{"profileId":"synthetic","approvalId":null}"#,
            r#"{"profileId":"synthetic","approvalId":"synthetic","home":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<BeginReadArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"profileId":"synthetic"}"#,
            r#"{"profileId":"synthetic","requestId":null}"#,
            r#"{"profileId":"synthetic","requestId":"synthetic","accountId":"injected"}"#,
        ] {
            assert!(serde_json::from_str::<ProfileReadArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"profileId":"synthetic","flow":"device_code","confirmed":true}"#,
            r#"{"profileId":"synthetic","approvalId":"synthetic","flow":"api_key","confirmed":true}"#,
            r#"{"profileId":"synthetic","approvalId":"synthetic","flow":"device_code","confirmed":"true"}"#,
            r#"{"profileId":"synthetic","approvalId":"synthetic","flow":"device_code","confirmed":true,"url":"https://external.invalid"}"#,
        ] {
            assert!(serde_json::from_str::<BeginLoginArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"profileId":"synthetic"}"#,
            r#"{"profileId":"synthetic","attemptId":null}"#,
            r#"{"profileId":"synthetic","attemptId":"synthetic","providerLoginId":"injected"}"#,
        ] {
            assert!(serde_json::from_str::<LoginAttemptArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"path":null}"#,
            r#"{"path":"/synthetic","args":["exec"]}"#,
        ] {
            assert!(serde_json::from_str::<InspectProviderArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"candidateId":"synthetic"}"#,
            r#"{"candidateId":"synthetic","confirmed":"true"}"#,
            r#"{"candidateId":"synthetic","confirmed":true,"sha256":"caller-controlled"}"#,
        ] {
            assert!(serde_json::from_str::<ApproveProviderArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"profileId":null}"#,
            r#"{"profileId":"synthetic","home":"/external"}"#,
            r#"{"profileId":"synthetic","timeout":1}"#,
        ] {
            assert!(serde_json::from_str::<ProfileCheckArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"checkpointId":null}"#,
            r#"{"checkpointId":"synthetic","path":"/external"}"#,
            r#"{"checkpointId":"synthetic","password":"unnecessary"}"#,
        ] {
            assert!(serde_json::from_str::<CheckpointPreviewArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"previewId":"synthetic"}"#,
            r#"{"previewId":"synthetic","confirmed":"true"}"#,
            r#"{"previewId":"synthetic","confirmed":true,"path":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<ApplyRestoreArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"previewId":null}"#,
            r#"{"previewId":[]}"#,
            r#"{"previewId":"synthetic","path":"/external"}"#,
            r#"{"previewId":"synthetic","apply":true}"#,
        ] {
            assert!(serde_json::from_str::<CancelRestorePreviewArgs>(invalid).is_err());
        }
        assert!(serde_json::from_str::<ListProfilesArgs>(r#"{"home":"/external"}"#).is_err());
        for invalid in [
            r#"{}"#,
            r#"{"label":null}"#,
            r#"{"label":[]}"#,
            r#"{"label":"Synthetic","id":"caller-selected"}"#,
            r#"{"label":"Synthetic","environment":"wsl"}"#,
            r#"{"label":"Synthetic","home":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<CreateProfileArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{"label":"Synthetic"}"#,
            r#"{"id":[],"label":"Synthetic"}"#,
            r#"{"id":"synthetic","label":"Synthetic","extra":true}"#,
        ] {
            assert!(serde_json::from_str::<RenameProfileArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{"id":"synthetic"}"#,
            r#"{"id":"synthetic","archived":"true"}"#,
            r#"{"id":"synthetic","archived":1}"#,
            r#"{"id":"synthetic","archived":true,"deleteHistory":true}"#,
        ] {
            assert!(serde_json::from_str::<ArchiveProfileArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"fileName":null,"password":"synthetic"}"#,
            r#"{"fileName":"archive","password":null}"#,
            r#"{"fileName":"archive","password":[]}"#,
            r#"{"fileName":"archive","password":"synthetic","path":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<InspectBackupArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{}"#,
            r#"{"password":null}"#,
            r#"{"password":[]}"#,
            r#"{"password":"synthetic password","path":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<BackupArgs>(invalid).is_err());
        }
        assert!(serde_json::from_str::<SetupArgs>(r#"{}"#).is_ok());
        for invalid in [
            r#"{"passphrase":null}"#,
            r#"{"passphrase":"synthetic secret"}"#,
            r#"{"path":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<SetupArgs>(invalid).is_err());
        }
        for invalid in [
            r#"{"theme":["dark"]}"#,
            r#"{"theme":"unknown"}"#,
            r#"{"theme":"dark","path":"/external"}"#,
        ] {
            assert!(serde_json::from_str::<ThemeArgs>(invalid).is_err());
        }
    }

    #[test]
    fn navigation_rejects_external_content_and_disguised_local_origins() {
        for url in [
            "https://example.com/",
            "http://127.0.0.1/",
            "http://tauri.localhost.example.com/",
            "http://tauri.localhost:1420/",
            "http://user@tauri.localhost/",
            "tauri://example.com/",
            "file:///tmp/index.html",
            "data:text/html,hello",
        ] {
            assert!(!is_bundled_url(&url.parse().unwrap()), "{url}");
        }
        for url in [
            "tauri://localhost/index.html",
            "tauri://localhost/index.html#main",
            "http://tauri.localhost/index.html",
        ] {
            assert!(is_bundled_url(&url.parse().unwrap()), "{url}");
        }
    }
}
