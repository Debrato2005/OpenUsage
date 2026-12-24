//! How this program gives the process to `openusage-background` when no window is left (SC-063).
use crate::{WorkspaceService, windows};
use openusage_desktop::{
    handover::{
        self, BACKGROUND_PROGRAM, Start, State, WINDOW_PROGRAM, collect_inherited_children,
    },
    instance::{Instance, Request},
    tray::{Action, TrayService},
};
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager};

/// How long to wait before each look at what still runs.
const BUSY_WAIT: Duration = Duration::from_millis(250);

/// None when another process has the request or when no window is wanted.
pub(crate) fn start() -> Option<Start> {
    let start = handover::start()?;
    if start.continued {
        collect_inherited_children();
    } else if start.request == Request::Background
        && let Some(background) = handover::program(BACKGROUND_PROGRAM)
    {
        let error = handover::replace(&background, &start.instance, &start.state);
        eprintln!("OpenUsage could not start {BACKGROUND_PROGRAM}: {error}");
    }
    Some(start)
}

#[derive(Default)]
struct Leaving {
    /// The hand-over began, so this program opens no window any more.
    begun: bool,
    /// What the person asked for since then. The next program does it.
    wanted: Option<Action>,
}

struct Program {
    instance: Instance,
    leaving: Mutex<Leaving>,
}

pub(crate) fn serve(app: &AppHandle, instance: Instance) {
    app.manage(Program {
        instance,
        leaving: Mutex::default(),
    });
    let taker = app.clone();
    app.state::<Program>()
        .instance
        .serve(move |request| match request {
            Request::Dashboard => act(&taker, Action::Dashboard),
            Request::Panel => act(&taker, Action::Panel),
            Request::Background => {}
        });
}

pub(crate) fn act(app: &AppHandle, action: Action) {
    let program = app.state::<Program>();
    let mut leaving = program.leaving.lock().unwrap_or_else(|p| p.into_inner());
    if leaving.begun {
        leaving.wanted = Some(action);
    } else {
        crate::act(app, action);
    }
}

pub(crate) fn refuse_launches(app: &AppHandle) {
    app.state::<Program>().instance.refuse();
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
        let program = app.state::<Program>();
        loop {
            std::thread::sleep(BUSY_WAIT);
            if service.idle() {
                let mut leaving = program.leaving.lock().unwrap_or_else(|p| p.into_inner());
                if !windows::none(&app) || !tray.keeps_running() {
                    return;
                }
                leaving.begun = true;
                break;
            }
            if !windows::none(&app) {
                return;
            }
        }
        tray.request_stop();
        let mut state = State {
            memory: service.hand_over(),
            tray: tray.shown(),
            ..State::default()
        };
        handover::terminate_owned_webkit_children();
        let wanted = program.leaving.lock().unwrap_or_else(|p| p.into_inner());
        state.open = wanted.wanted;
        let error = handover::replace(&background, &program.instance, &state);
        eprintln!("OpenUsage could not start {BACKGROUND_PROGRAM}: {error}");
        // The workers have ended, so only a new start of this program can keep the tray.
        if let Some(own) = handover::program(WINDOW_PROGRAM) {
            handover::replace(&own, &program.instance, &state);
        }
        handover::end(1);
    });
}
