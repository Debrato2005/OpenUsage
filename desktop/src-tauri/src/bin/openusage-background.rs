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
            self, BACKGROUND_PROGRAM, State, Turn, WINDOW_PROGRAM, collect_inherited_children,
            config_folder, data_folder,
        },
        service::Operation,
        status_icon::{self, StatusIcon},
        tray::{Action, TrayService},
    };
    use std::{
        sync::mpsc::{Receiver, channel},
        time::Duration,
    };

    /// A start at login with no tray host would leave nothing to see or quit.
    const HOST_WAIT: Duration = Duration::from_secs(20);

    pub(super) fn run() {
        let Some(start) = handover::start() else {
            return;
        };
        collect_inherited_children();
        let State {
            actions,
            login,
            memory,
            tray,
        } = start.state;
        let turn = Turn::new(start.instance);
        let service = WorkspaceService::start(memory, true);
        let (send, accepted) = channel();
        let run = move |action| {
            let _ = send.send(action);
        };
        for action in actions {
            turn.accept(action, &run);
        }
        let icon = {
            let (turn, run) = (turn.clone(), run.clone());
            StatusIcon::start(status_icon::folder(), move |action| {
                turn.accept(action, &run);
            })
        };
        let tray = TrayService::start(
            service.clone(),
            config_folder(),
            Some(Box::new(icon)),
            tray,
            true,
        );
        turn.serve(run.clone());
        {
            let service = service.clone();
            // After a closed window an empty home stays empty, because the person may have just
            // deleted their data there.
            let operation = if login {
                Operation::Start
            } else {
                Operation::Bootstrap
            };
            std::thread::spawn(move || {
                let _ = service.run(&data_folder(), operation, |_| {});
            });
        }
        if login {
            for id in tray.login_widgets() {
                turn.accept(Action::Widget(id), &run);
            }
        }
        if login || !start.continued {
            let (tray, turn) = (tray.clone(), turn.clone());
            std::thread::spawn(move || {
                std::thread::sleep(HOST_WAIT);
                if !tray.hosted() {
                    turn.accept(Action::Dashboard, run);
                }
            });
        }
        while let Ok(action) = accepted.recv() {
            match action {
                Action::Quit => {
                    tray.request_stop();
                    let clean = service.quit();
                    if !clean {
                        // No provider frames, credentials, process arguments, or paths here.
                        eprintln!("OpenUsage could not complete owned worker cleanup.");
                    }
                    handover::end(i32::from(!clean));
                }
                Action::Dashboard | Action::Panel | Action::Widget(_) => {
                    open_window(action, &accepted, &turn, &service, &tray)
                }
            }
        }
    }

    fn open_window(
        action: Action,
        accepted: &Receiver<Action>,
        turn: &Turn,
        service: &WorkspaceService,
        tray: &TrayService,
    ) {
        let Some(window) = handover::program(WINDOW_PROGRAM) else {
            eprintln!("OpenUsage could not find {WINDOW_PROGRAM}.");
            return;
        };
        if !turn.leave(|| Some(std::iter::once(action).chain(accepted.try_iter()).collect())) {
            return;
        }
        tray.request_stop();
        let state = State {
            memory: service.hand_over(),
            tray: tray.shown(),
            ..State::default()
        };
        tray.close();
        turn.replace(&window, BACKGROUND_PROGRAM, state);
    }
}
