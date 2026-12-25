use super::*;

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
    let result =
        crate::sharing::stop_all_sharing(Some(&serde_json::json!({"confirmed":true})), &service)
            .unwrap();
    let stopped = cancelled(shared);
    assert!(service.quit());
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
    let gate = |cancel: bool| -> Result<(), Issue> {
        let lock = |network: &Mutex<()>| {
            assert!(std::ptr::eq(network, &shared.network));
            if cancel {
                service.6.cancel_link();
            }
            super::lock(&shared.network)
        };
        include!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../gate.rs"))
    };
    assert_eq!(gate(false), Ok(()));
    let stopped = gate(true);
    assert!(service.quit());
    assert_eq!(
        stopped,
        Err(Issue::Stopped),
        "reached client.enroll after cancellation"
    );
}
