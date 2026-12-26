//! How this program gives the process to `openusage-background` when no window is left (SC-063).
use crate::{WorkspaceService, windows};
use openusage_desktop::{
    handover::{
        self, BACKGROUND_PROGRAM, Start, State, Turn, WINDOW_PROGRAM, collect_inherited_children,
    },
    instance::{Instance, Request},
    tray::{Action, TrayService},
};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager};

/// How long to wait before each look at what still runs.
const BUSY_WAIT: Duration = Duration::from_millis(250);

/// None when another process has the request or when no window is wanted.
pub(crate) fn start() -> Option<Start> {
    let mut start = handover::start()?;
    if start.continued {
        let actions = &mut start.state.actions;
        let window = |action: &Action| *action != Action::Quit;
        if let Some(first) = actions.iter().position(window) {
            start.request = match actions.remove(first) {
                Action::Panel => Request::Panel,
                Action::Widget(id) => Request::Widget(id),
                Action::Dashboard | Action::Quit => Request::Dashboard,
            };
        }
    } else if start.request == Request::Background
        && let Some(background) = handover::program(BACKGROUND_PROGRAM)
    {
        let error = handover::replace(&background, &start.instance, &start.state);
        eprintln!("OpenUsage could not start {BACKGROUND_PROGRAM}: {error}");
    }
    if start.request != Request::Background && crate::renderer::needs_fallback() {
        // SAFETY: instance routing is synchronous. Start child collectors and GTK only afterwards.
        unsafe { handover::use_renderer_fallback() };
    }
    if start.continued {
        collect_inherited_children();
    }
    Some(start)
}

/// `actions` came with the process from the last program.
pub(crate) fn serve(app: &AppHandle, instance: Instance, actions: Vec<Action>) {
    let turn = Turn::new(instance);
    app.manage(turn.clone());
    let taker = app.clone();
    turn.serve(move |action| crate::act(&taker, action));
    let app = app.clone();
    std::thread::spawn(move || {
        for action in actions {
            act(&app, action);
        }
    });
}

/// Never call this on the main thread. It can hold the lock while it waits for that thread.
pub(crate) fn act(app: &AppHandle, action: Action) {
    app.state::<Arc<Turn>>()
        .accept(action, |action| crate::act(app, action));
}

/// False when the change of the program began first. That change then ends the process.
pub(crate) fn quit(app: &AppHandle) -> bool {
    app.state::<Arc<Turn>>().quit()
}

/// Changes the program as soon as nothing runs that the change would interrupt.
pub(crate) fn leave_when_idle(app: &AppHandle) {
    static WAITING: Mutex<()> = Mutex::new(());
    let Some(background) = handover::program(BACKGROUND_PROGRAM) else {
        return;
    };
    let app = app.clone();
    std::thread::spawn(move || {
        let _one = WAITING.lock().unwrap_or_else(|p| p.into_inner());
        let service = app.state::<WorkspaceService>();
        let tray = app.state::<TrayService>();
        let turn = app.state::<Arc<Turn>>();
        loop {
            std::thread::sleep(BUSY_WAIT);
            if service.idle() {
                break;
            }
            if !windows::none(&app) {
                return;
            }
        }
        if !turn.leave(|| (windows::none(&app) && tray.keeps_running()).then(Vec::new)) {
            return;
        }
        tray.request_stop();
        let state = State {
            memory: service.hand_over(),
            tray: tray.shown(),
            ..State::default()
        };
        handover::terminate_owned_webkit_children();
        tray.close();
        turn.replace(&background, WINDOW_PROGRAM, state);
    });
}
