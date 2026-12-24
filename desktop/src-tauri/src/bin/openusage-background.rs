//! OpenUsage while no window is open (SC-063). It keeps the tray, the automatic reads, the log
//! scans, the alerts and the sync without a web view. When the person opens a window, the process
//! changes its program to `openusage-desktop`.

#[cfg(target_os = "linux")]
fn main() {
    linux::run();
}

/// The other systems keep the app itself in the tray.
#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("Start openusage-desktop instead.");
    std::process::exit(1);
}

#[cfg(target_os = "linux")]
mod linux {
    use openusage_desktop::{
        WorkspaceService,
        handover::{
            self, BACKGROUND_PROGRAM, State, WINDOW_PROGRAM, collect_inherited_children,
            config_folder, data_folder,
        },
        instance::{Instance, Request},
        service::Operation,
        status_icon::{self, StatusIcon},
        tray::{Action, TrayService},
    };
    use std::{sync::mpsc, time::Duration};

    /// A start at login with no tray host would leave nothing to see or quit.
    const HOST_WAIT: Duration = Duration::from_secs(20);

    pub(super) fn run() {
        let Some(start) = handover::start() else {
            return;
        };
        collect_inherited_children();
        let State {
            open,
            login,
            memory,
            tray,
        } = start.state;
        let instance = start.instance;
        let service = WorkspaceService::start(memory, true);
        let (send, actions) = mpsc::channel();
        if let Some(action) = open {
            let _ = send.send(action);
        }
        let icon = {
            let send = send.clone();
            StatusIcon::start(status_icon::folder(), move |action| {
                let _ = send.send(action);
            })
        };
        let tray = TrayService::start(
            service.clone(),
            config_folder(),
            Some(Box::new(icon)),
            tray,
            true,
        );
        {
            let send = send.clone();
            instance.serve(move |request| {
                let _ = match request {
                    Request::Dashboard => send.send(Action::Dashboard),
                    Request::Panel => send.send(Action::Panel),
                    Request::Background => Ok(()),
                };
            });
        }
        {
            let service = service.clone();
            std::thread::spawn(move || {
                let _ = service.run(&data_folder(), Operation::Bootstrap, |_| {});
            });
        }
        if login || !start.continued {
            let tray = tray.clone();
            std::thread::spawn(move || {
                std::thread::sleep(HOST_WAIT);
                if !tray.hosted() {
                    let _ = send.send(Action::Dashboard);
                }
            });
        }
        for action in actions {
            match action {
                Action::Refresh => service.refresh_now(),
                Action::Quit => {
                    instance.refuse();
                    tray.request_stop();
                    let clean = service.quit();
                    if !clean {
                        // No provider frames, credentials, process arguments, or paths here.
                        eprintln!("OpenUsage could not complete owned worker cleanup.");
                    }
                    handover::end(i32::from(!clean));
                }
                Action::Dashboard | Action::Panel => {
                    open_window(action, &instance, &service, &tray)
                }
            }
        }
    }

    fn open_window(
        action: Action,
        instance: &Instance,
        service: &WorkspaceService,
        tray: &TrayService,
    ) {
        let Some(window) = handover::program(WINDOW_PROGRAM) else {
            eprintln!("OpenUsage could not find {WINDOW_PROGRAM}.");
            return;
        };
        tray.request_stop();
        let mut state = State {
            open: Some(action),
            login: false,
            memory: service.hand_over(),
            tray: tray.shown(),
        };
        let error = handover::replace(&window, instance, &state);
        eprintln!("OpenUsage could not start {WINDOW_PROGRAM}: {error}");
        // The workers have ended, so only a new start of this program can go on.
        state.open = None;
        if let Some(own) = handover::program(BACKGROUND_PROGRAM) {
            handover::replace(&own, instance, &state);
        }
        handover::end(1);
    }
}
