//! OU-REL-002: Copilot device-flow polling must never hold the workspace lock across network I/O.
//! Drives the real `MonitoringWorker` against a deterministic loopback GitHub mock server that
//! holds `POST /login/oauth/access_token` open on a channel until the test releases it (no sleeps).
use super::super::*;
use crate::keyvault::DatabaseKey;
use crate::monitoring::MonitoringWorker;
use openusage_storage::{ProfileAuthMode, ProfileProvider as P};
use std::cell::RefCell;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::JoinHandle;
use std::time::Duration;

const DEVICE_CODE: &str = "synthetic-ou-rel-002-code";
const READER_DEADLINE: Duration = Duration::from_secs(2);
const SERVER_DEADLINE: Duration = Duration::from_secs(5);

#[derive(Default)]
struct MemoryVault(RefCell<Option<DatabaseKey>>);

impl KeyVault for MemoryVault {
    fn load(&self) -> Result<Option<DatabaseKey>, VaultError> {
        Ok(self.0.borrow().as_ref().map(|key| Zeroizing::new(**key)))
    }

    fn protect(&self, key: &[u8; 32]) -> Result<(), VaultError> {
        *self.0.borrow_mut() = Some(Zeroizing::new(*key));
        Ok(())
    }

    fn remove(&self, _: &[u8; 32]) -> Result<(), VaultError> {
        *self.0.borrow_mut() = None;
        Ok(())
    }
}

struct PollRequest {
    method: String,
    host: String,
    path: String,
    body: String,
}

struct ReleaseOnDrop(Option<mpsc::Sender<()>>);

impl ReleaseOnDrop {
    fn release(&mut self) {
        if let Some(tx) = self.0.take() {
            let _ = tx.send(());
        }
    }
}

impl Drop for ReleaseOnDrop {
    fn drop(&mut self) {
        self.release();
    }
}

struct MockCopilotServer {
    origin: SocketAddrV4,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl MockCopilotServer {
    fn start() -> (Self, mpsc::Receiver<PollRequest>, ReleaseOnDrop) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let origin = SocketAddrV4::new(Ipv4Addr::LOCALHOST, listener.local_addr().unwrap().port());
        let stop = Arc::new(AtomicBool::new(false));
        let (poll_tx, poll_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel::<()>();
        let done = stop.clone();

        let thread = std::thread::spawn(move || {
            for stream in listener.incoming() {
                if done.load(Ordering::Acquire) {
                    return;
                }
                let Ok(mut stream) = stream else { continue };
                let Some(req) = read_http_request(&mut stream) else {
                    continue;
                };
                if req.path == "/login/device/code" {
                    let body = format!(
                        r#"{{"device_code":"{DEVICE_CODE}","user_code":"TEST-CODE","verification_uri":"https://github.com/login/device","interval":1}}"#
                    );
                    write_json_response(&mut stream, "200 OK", &body);
                } else if req.path == "/login/oauth/access_token" {
                    let _ = poll_tx.send(req);
                    let _ = release_rx.recv();
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        r#"{"error":"authorization_pending"}"#,
                    );
                } else {
                    write_json_response(&mut stream, "404 Not Found", "{}");
                }
            }
        });

        (
            Self {
                origin,
                stop,
                thread: Some(thread),
            },
            poll_rx,
            ReleaseOnDrop(Some(release_tx)),
        )
    }
}

impl Drop for MockCopilotServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        let _ = TcpStream::connect(self.origin);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn read_http_request(stream: &mut TcpStream) -> Option<PollRequest> {
    let _ = stream.set_read_timeout(Some(SERVER_DEADLINE));
    let mut raw = Vec::new();
    let mut buf = [0u8; 4096];
    let header_end = loop {
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => return None,
            Ok(n) => raw.extend_from_slice(&buf[..n]),
        }
        if raw.len() > 65_536 {
            return None;
        }
    };
    let head = String::from_utf8_lossy(&raw[..header_end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut start = lines.next()?.split(' ');
    let method = start.next()?.to_owned();
    let path = start.next()?.split('?').next()?.to_owned();
    let mut host = String::new();
    let mut content_length = 0usize;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.eq_ignore_ascii_case("host") {
            host = value.to_owned();
        } else if name.eq_ignore_ascii_case("content-length") {
            content_length = value.parse().unwrap_or(0);
        }
    }
    while raw.len() < header_end + content_length {
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => raw.extend_from_slice(&buf[..n]),
        }
    }
    let body_end = (header_end + content_length).min(raw.len());
    let body = String::from_utf8_lossy(&raw[header_end..body_end]).into_owned();
    Some(PollRequest {
        method,
        host,
        path,
        body,
    })
}

fn write_json_response(stream: &mut TcpStream, status: &str, body: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.flush();
}

#[test]
fn ou_rel_002_copilot_device_poll_does_not_hold_workspace_lock() {
    let (server, poll_rx, mut release) = MockCopilotServer::start();

    let temp = tempfile::tempdir().unwrap();
    let mut workspace = Workspace::new(temp.path().join("workspace")).unwrap();
    workspace.setup(Ok(&MemoryVault::default())).unwrap();
    workspace.connections.adapter_origin = Some(server.origin);

    let before = workspace.list_profiles().unwrap();
    let after = workspace
        .create_profile_for(
            "Copilot Lock Test",
            P::GithubCopilot,
            ProfileAuthMode::DeviceCode,
        )
        .unwrap();
    let profile_id = after
        .profiles
        .into_iter()
        .find(|p| !before.profiles.iter().any(|old| old.id == p.id))
        .expect("Copilot profile created")
        .id;

    let started = workspace.start_adapter_device_flow(&profile_id).unwrap();
    assert!(started.started);
    // Mark the pending device-flow poll due immediately so the worker polls without waiting.
    workspace
        .connections
        .device_flows
        .get_mut(&profile_id)
        .expect("active device flow")
        .next_poll = workspace.monitoring.now() - Duration::from_secs(1);

    let provider = workspace.provider.clone();
    let shared = Arc::new(Mutex::new(Some(workspace)));
    let worker = MonitoringWorker::start(shared.clone(), provider);

    let req = poll_rx
        .recv_timeout(SERVER_DEADLINE)
        .expect("worker must send Copilot device-flow poll to /login/oauth/access_token");
    assert_eq!(req.method, "POST");
    assert_eq!(req.host, "github.com");
    assert_eq!(req.path, "/login/oauth/access_token");
    assert!(
        req.body.contains(&format!("device_code={DEVICE_CODE}")),
        "unexpected device-flow poll body: {}",
        req.body
    );

    // While the mock server holds the HTTP poll response open, a concurrent reader must acquire
    // the shared workspace lock and serve list_profiles without waiting for the network call.
    let (reader_tx, reader_rx) = mpsc::channel();
    let reader_state = shared.clone();
    let reader = std::thread::spawn(move || {
        let count = reader_state
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .list_profiles()
            .unwrap()
            .profiles
            .len();
        let _ = reader_tx.send(count);
        count
    });

    let read_result = reader_rx.recv_timeout(READER_DEADLINE);

    // Always unblock the mock HTTP server before asserting or joining threads so failures end fast.
    release.release();
    let count = reader
        .join()
        .expect("concurrent workspace reader thread panicked");
    assert_eq!(count, 1);
    // Stop the worker and drop the workspace (releasing any active CliLoginLease held by
    // device_flows and leaving no workspace for a late worker tick) before closing the coordinator,
    // because ProviderCoordinator::close waits for live login leases to be released.
    worker.request_stop();
    drop(shared.lock().unwrap().take());
    worker.close().unwrap();

    assert!(
        read_result.is_ok(),
        "OU-REL-002 violation: concurrent workspace lock reader blocked while Copilot device-flow poll waited on HTTP response"
    );
}
