use super::*;
use std::cell::Cell;

thread_local! {
    static RELEASE: Cell<Option<bool>> = const { Cell::new(None) };
    static INTERRUPT: Cell<bool> = const { Cell::new(false) };
}

pub(super) struct Watched<'a> {
    shared: &'a Shared,
    _guard: MutexGuard<'a, ()>,
}

impl Drop for Watched<'_> {
    fn drop(&mut self) {
        RELEASE.set(Some(cancelled(self.shared)));
    }
}

pub(super) fn watch(shared: &Shared) -> Watched<'_> {
    Watched {
        shared,
        _guard: lock(&shared.network),
    }
}

pub(super) fn acquire(shared: &Shared) -> MutexGuard<'_, ()> {
    if INTERRUPT.replace(false) {
        lock(&shared.control).cancel = true;
        shared.signal.notify_all();
    }
    lock(&shared.network)
}

#[test]
fn stop_with_unreadable_credentials_also_cancels_before_unlock() {
    let service = WorkspaceService::start(Default::default(), false);
    lock(&service.6.shared.control).linking = true;
    RELEASE.set(None);
    let result = stop_sharing(&service);
    let stopped = cancelled(&service.6.shared);
    assert!(service.quit());
    assert!(result.is_err());
    assert_eq!((RELEASE.get(), stopped), (Some(true), true));
}

#[test]
fn stop_all_cancels_an_authorized_link_before_there_is_a_credential() {
    let dir = tempfile::Builder::new()
        .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
        .tempdir()
        .unwrap();
    let service = WorkspaceService::start(Default::default(), false);
    let mut workspace = Workspace::new(dir.path().to_owned()).unwrap();
    workspace
        .setup(Err::<&crate::keyvault::OsVault, _>(
            crate::keyvault::VaultError::Unavailable,
        ))
        .unwrap();
    *service.0.lock().unwrap() = Some(workspace);
    let shared = &service.6.shared;
    lock(&shared.control).linking = true;
    assert!(!cancelled(shared));
    RELEASE.set(None);
    let result =
        crate::sharing::stop_all_sharing(Some(&serde_json::json!({"confirmed":true})), &service)
            .unwrap();
    let stopped = cancelled(shared);
    assert!(service.quit());
    assert_eq!(
        RELEASE.get(),
        Some(true),
        "link still active when Stop released network"
    );
    assert!(
        result.stopped && stopped,
        "stopped={}, link cancelled={stopped}",
        result.stopped
    );
}

#[test]
fn cancellation_while_waiting_for_network_prevents_enrollment() {
    let service = WorkspaceService::start(Default::default(), false);
    let shared = &service.6.shared;
    super::lock(&shared.control).linking = true;
    let dir = tempfile::Builder::new()
        .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
        .tempdir()
        .unwrap();
    let mut ws = Workspace::new(dir.path().to_owned()).unwrap();
    ws.setup(Err::<&crate::keyvault::OsVault, _>(
        crate::keyvault::VaultError::Unavailable,
    ))
    .unwrap();
    *service.0.lock().unwrap() = Some(ws);
    let gate = |cancel: bool| -> Result<(), Issue> {
        let workspace = &service.0;
        assert!(!stop_pending(workspace));
        INTERRUPT.set(cancel);
        include!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../gate.rs"))
    };
    assert_eq!(gate(false), Ok(()));
    let stopped = gate(true);
    assert!(!INTERRUPT.get(), "network lock never reached");
    assert!(service.quit());
    assert_eq!(
        stopped,
        Err(Issue::Stopped),
        "reached client.enroll after cancellation"
    );
}
