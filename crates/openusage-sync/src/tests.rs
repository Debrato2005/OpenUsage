use super::*;
use openusage_storage::private_sync::{PrivateSnapshot, SnapshotInput};
use reqwest::header;
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

const GITHUB: &str = "gho_synthetic_desktop_oauth_0001";
const TRANSFER_TIME_MS: u64 = 1_795_771_200_000;

struct Process(Child);

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct Fixture {
    _directory: tempfile::TempDir,
    _server: Process,
    certificate: reqwest::Certificate,
    origin: String,
}

impl Fixture {
    fn start() -> Self {
        // Storage refuses a workspace folder that other users can read.
        let directory = tempfile::Builder::new()
            .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
            .tempdir()
            .unwrap();
        let certificate = directory.path().join("test.pem");
        let key = directory.path().join("test-key.pem");
        let mut generator = Process(
            Command::new("openssl")
                .args([
                    "req",
                    "-x509",
                    "-newkey",
                    "rsa:2048",
                    "-nodes",
                    "-days",
                    "1",
                    "-subj",
                    "/CN=localhost",
                    "-addext",
                    "subjectAltName=IP:127.0.0.1",
                    "-keyout",
                ])
                .arg(&key)
                .arg("-out")
                .arg(&certificate)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .unwrap(),
        );
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if let Some(exit) = generator.0.try_wait().unwrap() {
                assert!(exit.success(), "synthetic certificate creation failed");
                break;
            }
            assert!(
                Instant::now() < deadline,
                "synthetic certificate creation timed out"
            );
            thread::sleep(Duration::from_millis(10));
        }

        let mut server = Process(
            Command::new("node")
                .arg(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/tests/fixtures/worker.mjs"
                ))
                .arg(&certificate)
                .arg(&key)
                .env_remove("NODE_OPTIONS")
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::inherit())
                .spawn()
                .unwrap(),
        );
        let stdout = server.0.stdout.take().unwrap();
        let (send, receive) = mpsc::channel();
        let ready = thread::spawn(move || {
            let mut line = String::new();
            let _ = BufReader::new(stdout).read_line(&mut line);
            let _ = send.send(line);
        });
        let port: u16 = receive
            .recv_timeout(Duration::from_secs(5))
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        ready.join().unwrap();
        Self {
            certificate: reqwest::Certificate::from_pem(&std::fs::read(certificate).unwrap())
                .unwrap(),
            _directory: directory,
            _server: server,
            origin: format!("https://127.0.0.1:{port}"),
        }
    }

    fn client(&self) -> PrivateSyncClient {
        PrivateSyncClient {
            origin: parse_origin(&self.origin).unwrap(),
            client: client_builder()
                .add_root_certificate(self.certificate.clone())
                .build()
                .unwrap(),
        }
    }
}

fn snapshot(device: Uuid, revision: u64) -> PrivateSnapshot {
    PrivateSnapshot::project(
        device,
        revision,
        SnapshotInput {
            captured_at_utc: "2026-11-27T12:00:00.000Z",
            time_zone: "UTC",
            profiles: &[],
            local_usage: None,
            leagues: None,
        },
    )
    .unwrap()
}

#[test]
fn actual_worker_accepts_native_tls_link_upload_retry_and_revocation() {
    let fixture = Fixture::start();
    let ordinary = PrivateSyncClient::configured(&fixture.origin).unwrap();
    assert_eq!(
        ordinary.enroll(Zeroizing::new(GITHUB.into())).err(),
        Some(Error::Transport)
    );
    let client = fixture.client();
    let enrolled = client.enroll(Zeroizing::new(GITHUB.into())).unwrap();
    assert_eq!(enrolled.key_epoch.get(), 1);
    let path = fixture._directory.path().join("synthetic-workspace.db");
    let workspace_key = [59; 32];
    let mut storage = openusage_storage::Storage::create(&path, &workspace_key).unwrap();
    storage
        .enroll_private_sync(
            enrolled.credential.origin(),
            enrolled.credential.device_id(),
            enrolled.credential.token_for_storage(),
            enrolled.key_epoch.get(),
        )
        .unwrap();
    let saved = storage.private_sync_enrollment().unwrap().unwrap();
    let credential = DesktopCredential::restore(
        saved.origin(),
        saved.key().device_id(),
        Zeroizing::new(saved.token().into()),
    )
    .unwrap();
    let id = credential.device_id();
    let devices = client.list_desktops(&credential).unwrap();
    assert_eq!(devices.len(), 1);
    assert_eq!(devices[0].desktop_id, id);

    let key = saved.key();
    let link = client.issue_browser_link(&credential, key).unwrap();
    assert_eq!(link.expires_at_ms, TRANSFER_TIME_MS + 600_000);
    let url = Url::parse(link.url_for_qr_or_clipboard()).unwrap();
    assert_eq!(url.origin(), client.origin.origin());
    assert_eq!(url.path(), "/link");
    assert!(url.query().is_none());
    let parts: Vec<_> = url.fragment().unwrap().splitn(5, '.').collect();
    assert_eq!(&parts[..3], &["ou1", &id.to_string(), "1"]);
    assert_eq!(
        URL_SAFE_NO_PAD.decode(parts[3]).unwrap(),
        key.browser_link_key().1
    );
    assert_ne!(parts[4], credential.token_for_storage());
    assert!(!format!("{link:?} {credential:?}").contains(parts[4]));

    let redeem = || {
        client
            .client
            .post(format!("{}/api/browsers", fixture.origin))
            .header(header::ORIGIN, &fixture.origin)
            .header(header::CONTENT_TYPE, "application/json")
            .body(serde_json::json!({"code": parts[4]}).to_string())
            .send()
            .unwrap()
    };
    let linked = redeem();
    assert_eq!(linked.status(), StatusCode::CREATED);
    let cookie = linked.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_owned();
    assert_eq!(redeem().status(), StatusCode::UNAUTHORIZED);
    let state = client.desktop_state(&credential).unwrap();
    assert_eq!(state.browsers.len(), 1);

    let snapshot = snapshot(id, 1);
    let packet = key.seal_for_upload(&snapshot).unwrap();
    storage.queue_private_sync(&packet).unwrap();
    let first = client.upload(&credential, &packet).unwrap();
    assert_eq!(first.received_at_ms, TRANSFER_TIME_MS);
    drop(storage);
    let mut storage = openusage_storage::Storage::open(&path, &workspace_key).unwrap();
    let pending = storage.pending_private_sync().unwrap().unwrap();
    let retry = client.upload(&credential, &pending.packet).unwrap();
    assert_eq!(retry, first);
    storage
        .accept_private_sync(id, retry.revision.get(), retry.received_at_ms)
        .unwrap();
    let competing_packet = key.seal_for_upload(&snapshot).unwrap();
    assert_eq!(
        client.upload(&credential, &competing_packet),
        Err(Error::RevisionConflict)
    );
    let bytes = client
        .client
        .get(format!("{}/api/desktops/{id}/snapshot", fixture.origin))
        .header(header::COOKIE, &cookie)
        .send()
        .unwrap();
    assert_eq!(bytes.status(), StatusCode::OK);
    assert_eq!(bytes.bytes().unwrap().as_ref(), packet.as_bytes());

    assert_eq!(client.take_refresh_request(&credential), Ok(false));
    assert_eq!(
        client.report_refresh(&credential, true),
        Err(Error::Refused)
    );
    let asked = client
        .client
        .post(format!("{}/api/desktops/{id}/refresh", fixture.origin))
        .header(header::ORIGIN, &fixture.origin)
        .header(header::COOKIE, &cookie)
        .header(header::CONTENT_TYPE, "application/json")
        .body(serde_json::json!({"proof": "A".repeat(48)}).to_string())
        .send()
        .unwrap();
    assert_eq!(asked.status(), StatusCode::ACCEPTED);
    assert_eq!(client.take_refresh_request(&credential), Ok(true));
    assert_eq!(client.take_refresh_request(&credential), Ok(false));
    client.report_refresh(&credential, true).unwrap();

    client
        .revoke_browser(&credential, state.browsers[0].browser_id)
        .unwrap();
    let revoked = client
        .client
        .get(format!("{}/api/desktops/{id}/snapshot", fixture.origin))
        .header(header::COOKIE, &cookie)
        .send()
        .unwrap();
    assert_eq!(revoked.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        client.desktop_state(&credential).unwrap().key_epoch.get(),
        2
    );
    assert_eq!(
        client.issue_browser_link(&credential, key).err(),
        Some(Error::WrongEpoch)
    );
    let second = client.enroll(Zeroizing::new(GITHUB.into())).unwrap();
    client
        .revoke_desktop(&credential, second.credential.device_id())
        .unwrap();
    assert_eq!(
        client.desktop_state(&second.credential).err(),
        Some(Error::NotAuthorized)
    );
    client.delete_account(&credential).unwrap();
    assert_eq!(
        client.desktop_state(&credential).err(),
        Some(Error::NotAuthorized)
    );
}

#[test]
fn origin_binding_redirects_and_response_limits_fail_closed() {
    for origin in [
        "http://example.test",
        "https://a@example.test",
        "https://example.test/other",
        "https://example.test//",
        "https://example.test?x=1",
        "https://example.test/#secret",
        " https://example.test",
        "https://example.test:443",
    ] {
        assert_eq!(parse_origin(origin), Err(Error::InvalidOrigin));
    }
    let fixture = Fixture::start();
    let client = fixture.client();
    let enrolled = client.enroll(Zeroizing::new(GITHUB.into())).unwrap();
    let other = PrivateSyncClient::configured("https://different.example.test").unwrap();
    assert_eq!(
        other.desktop_state(&enrolled.credential).err(),
        Some(Error::InvalidOrigin)
    );
    let outside = client.json::<DesktopState>(
        Method::GET,
        "https://different.example.test/state",
        Some(&enrolled.credential),
        None,
        StatusCode::OK,
    );
    assert_eq!(outside.err(), Some(Error::InvalidOrigin));
    assert_eq!(
        client.enroll(Zeroizing::new("private-token".into())).err(),
        Some(Error::InvalidRequest)
    );
    for (path, expected) in [
        ("fixture/redirect", Error::RedirectRefused),
        ("fixture/oversize", Error::ResponseTooLarge),
    ] {
        let result = client.json::<DesktopState>(
            Method::GET,
            path,
            Some(&enrolled.credential),
            None,
            StatusCode::OK,
        );
        assert_eq!(result.err(), Some(expected));
    }
}

#[test]
fn wire_refuses_noncanonical_ids_epochs_and_token_accounts() {
    for invalid in ["0", "01", "+1", "18446744073709551616"] {
        let reply = format!(r#"{{"keyEpoch":"{invalid}","browsers":[]}}"#);
        assert!(serde_json::from_str::<DesktopState>(&reply).is_err());
    }
    for invalid in ["0", "01", "+1", "9007199254740992"] {
        let token = Zeroizing::new(format!("ou1.{invalid}.{}", "A".repeat(43)));
        assert!(ServiceToken::new(token).is_none());
    }
    assert!(
        serde_json::from_str::<DesktopState>(
            r#"{"keyEpoch":"1","browsers":[{"browserId":"12345678-1234-4ABC-9DEF-000000000001"}]}"#,
        )
        .is_err()
    );
}
