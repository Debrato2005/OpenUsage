//! The workers that both programs run, the workspace they share and its opening.
use crate::{
    keyvault::{KeyVault, OsVault},
    leaderboard, local_logs, monitoring, private_sync, provider, restore, tray, weather,
    workspace::{self, Bootstrap, CommandError, StorageState, Workspace},
};
use openusage_storage::Theme;
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

/// The JSON body of a command from the page. None when the body has another form.
pub type Request<'a> = Option<&'a serde_json::Value>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NoArgs {}

pub fn arguments<'a, T: Deserialize<'a>>(request: &Request<'a>) -> Result<T, CommandError> {
    match request {
        Some(body) if body.is_object() => {
            T::deserialize(*body).map_err(|_| CommandError::InvalidArguments)
        }
        _ => Err(CommandError::InvalidArguments),
    }
}

#[derive(Clone)]
pub struct WorkspaceService(
    pub Arc<Mutex<Option<Workspace>>>,
    pub restore::RestoreCache,
    pub provider::ProviderCoordinator,
    pub Arc<monitoring::MonitoringWorker>,
    pub Arc<local_logs::LocalLogWorker>,
    pub Arc<leaderboard::Worker>,
    pub Arc<private_sync::Worker>,
    pub Arc<weather::Sender>,
    Arc<Mutex<Waiting>>,
);

/// What the workspace gets when it opens.
struct Waiting {
    /// From the last program of this process.
    session: Option<workspace::Session>,
    refresh: bool,
}

/// What the workers know only in memory. It goes to the next program of this process.
#[derive(Default, Deserialize, Serialize)]
pub struct Memory {
    pub scans: Option<local_logs::Schedule>,
    limits: provider::Limits,
    sync: Option<private_sync::Session>,
    workspace: Option<workspace::Session>,
}

impl WorkspaceService {
    /// `closed` is true for the program that runs while no window is open.
    pub fn start(memory: Memory, closed: bool) -> Self {
        let workspace = Arc::new(Mutex::new(None));
        let provider = provider::ProviderCoordinator::default();
        provider.keep_limits(memory.limits);
        let worker = if closed {
            monitoring::MonitoringWorker::start_closed(workspace.clone(), provider.clone())
        } else {
            monitoring::MonitoringWorker::start(workspace.clone(), provider.clone())
        };
        let local_logs = Arc::new(match memory.scans {
            Some(schedule) => local_logs::LocalLogWorker::resume(workspace.clone(), schedule),
            None => local_logs::LocalLogWorker::start(workspace.clone()),
        });
        let leaderboard = Arc::new(leaderboard::Worker::start(workspace.clone()));
        let private_sync = Arc::new(private_sync::Worker::resume(
            workspace.clone(),
            local_logs.clone(),
            worker.waker(),
            memory.sync,
            closed,
        ));
        let weather = weather::Sender::start(workspace.clone());
        Self(
            workspace,
            restore::RestoreCache::default(),
            provider,
            Arc::new(worker),
            local_logs,
            leaderboard,
            private_sync,
            Arc::new(weather),
            Arc::new(Mutex::new(Waiting {
                session: memory.workspace,
                refresh: false,
            })),
        )
    }

    /// Nothing runs that a change of the program would interrupt.
    pub fn idle(&self) -> bool {
        self.2.idle()
            && self.4.idle()
            && self.5.idle()
            && self.6.idle()
            && self
                .0
                .try_lock()
                .is_ok_and(|state| state.as_ref().is_none_or(Workspace::idle))
    }

    /// Ends the workers and closes the workspace before the process ends. False when a worker
    /// failed to end.
    pub fn quit(&self) -> bool {
        let clean = self.stop();
        let rank = self.5.close().is_ok();
        let sync = self.6.close().is_ok();
        self.close_workspace();
        clean && rank && sync
    }

    /// Ends the workers and closes the workspace before this process changes its program. A
    /// request to a service of ours can end with the program, because each one is safe to repeat.
    pub fn hand_over(&self) -> Memory {
        let open = {
            let mut state = self.0.lock().unwrap_or_else(|p| p.into_inner());
            state.as_mut().and_then(Workspace::session)
        };
        let waiting = || {
            let mut waiting = self.8.lock().unwrap_or_else(|p| p.into_inner());
            waiting.session.take()
        };
        let mut memory = Memory {
            limits: self.2.limits(),
            sync: Some(self.6.session()),
            workspace: open.or_else(waiting),
            scans: None,
        };
        self.stop();
        memory.scans = Some(self.4.schedule());
        self.close_workspace();
        memory
    }

    /// Signals every worker, then ends the ones that own a process or a read. No lock is held
    /// while a worker is joined.
    fn stop(&self) -> bool {
        self.4.request_stop();
        self.3.request_stop();
        self.5.request_stop();
        self.6.request_stop();
        self.1.close();
        let provider = self.2.close().is_ok();
        let scanner = self.4.close().is_ok();
        let monitoring = self.3.close().is_ok();
        provider && scanner && monitoring
    }

    /// The lock stays taken for the rest of the process. A request that arrives now waits, so it
    /// cannot use the storage while the process ends or changes its program (OU-UI-022).
    fn close_workspace(&self) {
        let mut state = self.0.lock().unwrap_or_else(|p| p.into_inner());
        drop(state.take());
        std::mem::forget(state);
    }
}

pub enum Operation {
    Bootstrap,
    Setup,
    SetTheme(Theme),
}

impl WorkspaceService {
    pub fn access<T>(
        &self,
        operation: impl FnOnce(&mut Workspace) -> Result<T, CommandError>,
    ) -> Result<T, CommandError> {
        let mut guard = self
            .0
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?;
        operation(guard.as_mut().ok_or(CommandError::WorkspaceLocked)?)
    }

    /// Opens the workspace under `data` when it is closed, then runs the operation.
    /// `ready` runs before the lock is released, so its effects keep the order of the commits.
    pub fn run(
        &self,
        data: &Path,
        operation: Operation,
        ready: impl FnOnce(&Bootstrap),
    ) -> Result<Bootstrap, CommandError> {
        let mut state = self
            .0
            .lock()
            .map_err(|_| CommandError::StorageUnavailable)?;
        if state.is_none() {
            match Workspace::with_services(data.join("workspace"), self.1.clone(), self.2.clone()) {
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
            && bootstrap.storage == StorageState::Ready
        {
            if !was_open {
                let mut waiting = self.8.lock().unwrap_or_else(|p| p.into_inner());
                if let Some(session) = waiting.session.take() {
                    workspace.keep_session(session);
                }
                if std::mem::take(&mut waiting.refresh) {
                    workspace.request_refresh_now();
                    self.3.wake();
                    self.4.wake();
                }
                self.resume_codex();
            }
            tray::changed();
            ready(bootstrap);
        }
        result
    }

    /// Prepares the reviewed Codex program for the connected accounts and starts their reads
    /// (SC-057). The program is read without the workspace lock. Without one, the saved readings
    /// stay.
    pub fn resume_codex(&self) {
        let service = self.clone();
        std::thread::spawn(move || {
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

    pub fn refresh_now(&self) {
        if let Ok(mut state) = self.0.lock() {
            match state.as_mut().filter(|workspace| workspace.is_open()) {
                Some(workspace) => {
                    workspace.request_refresh_now();
                }
                None => {
                    let mut waiting = self.8.lock().unwrap_or_else(|p| p.into_inner());
                    waiting.refresh = true;
                }
            }
        }
        self.3.wake();
        self.4.wake();
        tray::changed();
    }
}

pub fn codex_companion() -> Result<PathBuf, CommandError> {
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
