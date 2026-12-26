//! The commands of the compact surfaces, the snooze and the Overview layout (SC-067).
use crate::{ListProfilesArgs, WorkspaceService, arguments, tray, widgets};
use openusage_desktop::{
    notifications, snooze,
    surfaces::{self, OverviewLayout, PreviewState, Surface, SurfacePreview, SurfacesState},
    workspace::CommandError,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State, ipc::Request};

type Tray<'a> = State<'a, tray::TrayService>;

#[tauri::command(async)]
pub(crate) fn load_surfaces(
    request: Request<'_>,
    tray: Tray<'_>,
) -> Result<SurfacesState, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    Ok(tray.surfaces_state())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SurfaceArgs {
    surface: Surface,
}

#[tauri::command(async)]
pub(crate) fn save_surface_preferences(
    request: Request<'_>,
    app: AppHandle,
    tray: Tray<'_>,
) -> Result<SurfacesState, CommandError> {
    let SurfaceArgs { surface } = arguments(&request)?;
    let id = surface.id.clone();
    let open = id != surfaces::PANEL && widgets::is_open(&app, &id);
    let moved = open && tray.widget(&id)?.monitor != surface.monitor;
    tray.save_surface(surface, open)?;
    if open {
        widgets::update(&app, &id, moved);
    }
    widgets::changed(&app);
    Ok(tray.surfaces_state())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SurfaceId {
    id: String,
}

#[tauri::command(async)]
pub(crate) fn remove_surface_instance(
    request: Request<'_>,
    app: AppHandle,
    tray: Tray<'_>,
) -> Result<SurfacesState, CommandError> {
    let SurfaceId { id } = arguments(&request)?;
    tray.remove_surface(&id)?;
    widgets::close(&app, &id);
    Ok(tray.surfaces_state())
}

#[tauri::command(async)]
pub(crate) fn reset_surface_preferences(
    request: Request<'_>,
    app: AppHandle,
    tray: Tray<'_>,
) -> Result<SurfacesState, CommandError> {
    let SurfaceId { id } = arguments(&request)?;
    tray.reset_surface(&id)?;
    widgets::changed(&app);
    Ok(tray.surfaces_state())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PreviewArgs {
    state: PreviewState,
}

#[tauri::command]
pub(crate) fn load_surface_preview(request: Request<'_>) -> Result<SurfacePreview, CommandError> {
    let args: PreviewArgs = arguments(&request)?;
    Ok(surfaces::preview(args.state))
}

#[tauri::command(async)]
pub(crate) fn load_presentation_mode(
    request: Request<'_>,
    tray: Tray<'_>,
) -> Result<bool, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    Ok(tray.presentation_mode())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PresentationArgs {
    enabled: bool,
}

#[tauri::command(async)]
pub(crate) fn set_presentation_mode(
    request: Request<'_>,
    app: AppHandle,
    tray: Tray<'_>,
) -> Result<SurfacesState, CommandError> {
    let args: PresentationArgs = arguments(&request)?;
    tray.set_presentation_mode(args.enabled)?;
    widgets::changed(&app);
    Ok(tray.surfaces_state())
}

#[tauri::command(async)]
pub(crate) fn load_overview_layout(
    request: Request<'_>,
    tray: Tray<'_>,
) -> Result<Option<OverviewLayout>, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    Ok(surfaces::read_layout(tray.directory()))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LayoutArgs {
    layout: Option<OverviewLayout>,
}

#[tauri::command(async)]
pub(crate) fn save_overview_layout(
    request: Request<'_>,
    tray: Tray<'_>,
) -> Result<Option<OverviewLayout>, CommandError> {
    let LayoutArgs { layout } = arguments(&request)?;
    surfaces::save_layout(tray.directory(), layout)
}

#[tauri::command(async)]
pub(crate) fn load_notification_snooze(
    request: Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<snooze::Snooze, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    snooze::load(&service)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SnoozeArgs {
    duration: snooze::Duration,
}

#[tauri::command(async)]
pub(crate) fn set_notification_snooze(
    request: Request<'_>,
    service: State<'_, WorkspaceService>,
) -> Result<snooze::Snooze, CommandError> {
    let args: SnoozeArgs = arguments(&request)?;
    snooze::set(&service, args.duration)
}

#[derive(Serialize)]
pub(crate) struct TestNotification {
    outcome: &'static str,
}

#[tauri::command]
pub(crate) async fn send_test_notification(
    request: Request<'_>,
) -> Result<TestNotification, CommandError> {
    let _: ListProfilesArgs = arguments(&request)?;
    // The delivery waits for the desktop, and it may not wait on a thread of the async runtime.
    let outcome = tauri::async_runtime::spawn_blocking(notifications::send_test)
        .await
        .unwrap_or("uncertain");
    Ok(TestNotification { outcome })
}
