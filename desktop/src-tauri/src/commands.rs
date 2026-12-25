//! The commands whose work lives in the shared library. Each one runs outside the window thread.
use openusage_desktop::{
    Request, WorkspaceService, leaderboard, leagues, local_logs,
    local_usage::{self, projects as project_usage},
    local_usage_export, mcp_settings, private_sync, projects, share, sharing, subscriptions,
    time_zone, weather,
    workspace::{CommandError, workbench},
};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{
    AppHandle, Manager,
    ipc::{InvokeBody, Response},
};
use zeroize::Zeroizing;

async fn run<T: Serialize, E: Send + 'static>(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
    stopped: fn() -> E,
    work: impl FnOnce(Request<'_>, &WorkspaceService) -> Result<T, E> + Send + 'static,
) -> Result<Response, E> {
    let body = match request.body() {
        InvokeBody::Json(body) => Some(body.clone()),
        InvokeBody::Raw(_) => None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        let view = work(body.as_ref(), &app.state::<WorkspaceService>())?;
        serde_json::to_string(&view)
            .map(Response::new)
            .map_err(|_| stopped())
    })
    .await
    .unwrap_or_else(|_| Err(stopped()))
}

macro_rules! commands {
    ($($error:ty: $stopped:expr => $($module:ident :: $name:ident),+;)+) => {$($(
        #[tauri::command]
        pub(crate) async fn $name(
            request: tauri::ipc::Request<'_>,
            app: AppHandle,
        ) -> Result<Response, $error> {
            run(app, request, || $stopped, $module::$name).await
        }
    )+)+};
}

commands! {
    leaderboard::Issue: leaderboard::Issue::Unavailable =>
        leaderboard::load_leaderboard,
        leaderboard::load_leaderboard_rank,
        leaderboard::refresh_leaderboard,
        leaderboard::begin_leaderboard,
        leaderboard::cancel_leaderboard,
        leaderboard::open_leaderboard_login_page,
        leaderboard::confirm_leaderboard_sync,
        leagues::league_request,
        sharing::load_public_profile,
        sharing::set_public_profile;
    private_sync::Issue: private_sync::Issue::Unavailable =>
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
        private_sync::show_private_sync_qr;
    CommandError: CommandError::StorageUnavailable =>
        weather::exchange_weather,
        local_logs::load_local_logs,
        local_logs::load_local_log_tool_status,
        local_logs::scan_local_logs,
        local_logs::save_local_log_consent,
        local_usage::load_local_usage,
        mcp_settings::load_mcp_settings,
        mcp_settings::save_mcp_settings,
        projects::load_project_switches,
        projects::save_project_switch,
        projects::delete_project_names,
        project_usage::load_projects,
        project_usage::load_project,
        project_usage::rename_project,
        project_usage::link_projects,
        project_usage::unlink_project,
        share::load_share_image,
        subscriptions::list_subscriptions,
        subscriptions::create_subscription,
        subscriptions::update_subscription,
        subscriptions::set_subscription_archived,
        subscriptions::delete_subscription,
        time_zone::load_time_zone,
        time_zone::set_time_zone,
        workbench::load_workbench,
        workbench::change_workbench,
        workbench::subscription_coverage,
        sharing::load_sharing_overview,
        sharing::stop_all_sharing;
}

fn exports(app: &AppHandle) -> Result<PathBuf, CommandError> {
    Ok(app
        .path()
        .download_dir()
        .map_err(|_| CommandError::ExportUnavailable)?
        .join("OpenUsage"))
}

#[tauri::command]
pub(crate) async fn save_share_image(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<Response, CommandError> {
    let directory = exports(&app)?;
    let stopped = || CommandError::ExportUnavailable;
    run(app, request, stopped, move |request, service| {
        share::save_share_image(request, service, &directory)
    })
    .await
}

#[tauri::command]
pub(crate) async fn export_projects(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<Response, CommandError> {
    let directory = exports(&app)?;
    let stopped = || CommandError::StorageUnavailable;
    run(app, request, stopped, move |request, service| {
        project_usage::export_projects(request, service, &directory)
    })
    .await
}

#[tauri::command]
pub(crate) async fn export_local_usage(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<Response, CommandError> {
    let directory = exports(&app)?;
    let stopped = || CommandError::ExportUnavailable;
    run(app, request, stopped, move |request, service| {
        local_usage_export::export_local_usage(request, service, &directory)
    })
    .await
}

#[tauri::command]
pub(crate) async fn copy_private_sync_link(
    request: tauri::ipc::Request<'_>,
    app: AppHandle,
) -> Result<Response, private_sync::Issue> {
    let stopped = || private_sync::Issue::Unavailable;
    let window = app.clone();
    run(app, request, stopped, move |request, service| {
        private_sync::copy_private_sync_link(request, service, |link| {
            copy_to_clipboard(&window, link)
        })
    })
    .await
}

#[cfg(target_os = "linux")]
fn copy_to_clipboard(app: &AppHandle, text: Zeroizing<String>) -> Result<(), private_sync::Issue> {
    let (send, receive) = std::sync::mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
        clipboard.set_text(&text);
        let _ = send.send(());
    })
    .map_err(|_| private_sync::Issue::Unavailable)?;
    receive
        .recv_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| private_sync::Issue::Unavailable)
}

#[cfg(not(target_os = "linux"))]
fn copy_to_clipboard(_: &AppHandle, _: Zeroizing<String>) -> Result<(), private_sync::Issue> {
    Err(private_sync::Issue::Unsupported)
}
