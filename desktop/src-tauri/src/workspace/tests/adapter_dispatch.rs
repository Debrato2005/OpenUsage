//! R1 · OU-MON-001, OU-MON-002, AT-141. Slice 3 check finding 1: the production monitoring
//! worker dispatches adapter profiles. Synthetic time, a private loopback provider and no
//! session bus. The native journeys cannot show this, because the virtual clock stops the
//! production worker and dispatches adapters on its own path.
//!
//! Test seam. These names stay, so that the test drives the code that the worker runs:
//! - The worker in `monitoring.rs` takes each job from `next_scheduled_collection_at(now)` and
//!   runs it with `job.run(&workspace)`. With no job, it sleeps for `next_scheduled_wait(now)`,
//!   at least 250 ms and at most 1 s. This test makes the same calls with an injected `now`.
//! - Every scheduling decision uses the `now` that the worker passes. A read at key creation
//!   is a start too: it keeps the 2-second stagger and sets the interval.
//! - With `connections.adapter_origin` set, each adapter HTTP request goes to that loopback
//!   origin and keeps its declared host in the Host header.
//! - `add_adapter_key_profile` creates a user key profile. Without a session bus the key
//!   stays in memory for the session.
//!
//! Run it with `bash tests/acceptance.sh dispatch`. That group supplies the missing bus.
use super::super::*;
use crate::keyvault::DatabaseKey;
use openusage_storage::ProfileProvider as P;
use serde_json::{Value, json};
use std::cell::RefCell;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const STAGGER: Duration = Duration::from_secs(2);
const MIN_WAIT: Duration = Duration::from_millis(250);
const MAX_WAIT: Duration = Duration::from_secs(1);
const REAL_DEADLINE: Duration = Duration::from_secs(120);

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

/// One declared endpoint of a fixture. The first read of a key gets `first`, later reads
/// get `later`.
struct Route {
    host: String,
    path: String,
    first: Vec<u8>,
    later: Vec<u8>,
}

/// The `valid` scenario of a frozen fixture in tests/contract/adapters/, and the same body
/// after `update`.
fn route(fixture: &str, update: impl FnOnce(&mut Value)) -> Route {
    let fixture: Value = serde_json::from_str(fixture).unwrap();
    let request = &fixture["requests"][0];
    let (method, host, path) = (
        request["method"].as_str().unwrap(),
        request["host"].as_str().unwrap(),
        request["path"].as_str().unwrap(),
    );
    let response = &fixture["scenarios"]["valid"]["responses"][format!("{method} {host}{path}")];
    assert_eq!(response["status"], 200);
    let mut later = response["body"].clone();
    update(&mut later);
    Route {
        host: host.into(),
        path: path.into(),
        first: serde_json::to_vec(&response["body"]).unwrap(),
        later: serde_json::to_vec(&later).unwrap(),
    }
}

struct Seen {
    host: String,
    path: String,
    key: String,
    routed: bool,
}

/// A loopback provider for the declared hosts. It answers one request for each connection.
struct Providers {
    origin: SocketAddrV4,
    seen: Arc<Mutex<Vec<Seen>>>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Providers {
    fn start(routes: Vec<Route>) -> Self {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let origin = SocketAddrV4::new(Ipv4Addr::LOCALHOST, listener.local_addr().unwrap().port());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let stop = Arc::new(AtomicBool::new(false));
        let (log, done) = (seen.clone(), stop.clone());
        let thread = std::thread::spawn(move || {
            for stream in listener.incoming() {
                if done.load(Ordering::Acquire) {
                    return;
                }
                if let Ok(mut stream) = stream {
                    serve(&mut stream, &routes, &log);
                }
            }
        });
        Self {
            origin,
            seen,
            stop,
            thread: Some(thread),
        }
    }
}

impl Drop for Providers {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        let _ = TcpStream::connect(self.origin);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn serve(stream: &mut TcpStream, routes: &[Route], log: &Mutex<Vec<Seen>>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut raw = Vec::new();
    let mut buffer = [0u8; 4096];
    while !raw.windows(4).any(|w| w == b"\r\n\r\n") {
        match stream.read(&mut buffer) {
            Ok(0) | Err(_) => return,
            Ok(n) => raw.extend_from_slice(&buffer[..n]),
        }
        if raw.len() > 65536 {
            return;
        }
    }
    let head = String::from_utf8_lossy(&raw).into_owned();
    let mut lines = head.split("\r\n");
    let target = lines
        .next()
        .and_then(|line| line.split(' ').nth(1))
        .unwrap_or_default();
    let path = target.split('?').next().unwrap_or_default().to_owned();
    let (mut host, mut key) = (String::new(), String::new());
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.eq_ignore_ascii_case("host") {
            host = value.into();
        } else if name.eq_ignore_ascii_case("authorization") {
            key = value.strip_prefix("Bearer ").unwrap_or(value).into();
        }
    }
    let found = routes.iter().find(|r| r.host == host && r.path == path);
    let (status, body) = {
        let mut seen = log.lock().unwrap();
        let earlier = seen.iter().any(|s| s.key == key);
        seen.push(Seen {
            host,
            path,
            key,
            routed: found.is_some(),
        });
        match found {
            Some(route) if earlier => ("200 OK", route.later.clone()),
            Some(route) => ("200 OK", route.first.clone()),
            None => ("404 Not Found", b"{}".to_vec()),
        }
    };
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(&body);
}

fn created(view: ProfileView, before: &[String]) -> String {
    view.profiles
        .into_iter()
        .find(|p| !before.contains(&p.id))
        .expect("the key profile is created")
        .id
}

#[test]
#[ignore = "R1 needs a missing private session bus: run `bash tests/acceptance.sh dispatch`"]
fn r1_production_worker_staggers_and_repeats_adapter_reads() {
    // A synthetic key must never reach the owner's keyring.
    let bus = std::env::var("DBUS_SESSION_BUS_ADDRESS").unwrap_or_default();
    let socket = bus
        .strip_prefix("unix:path=")
        .expect("R1 runs only with DBUS_SESSION_BUS_ADDRESS=unix:path=MISSING");
    assert!(
        !Path::new(socket).exists(),
        "R1 runs only with a session bus path that does not exist"
    );

    let deepseek = route(
        include_str!("../../../../../tests/contract/adapters/deepseek.json"),
        |body| body["balance_infos"][0]["total_balance"] = json!("95.50"),
    );
    let openrouter = route(
        include_str!("../../../../../tests/contract/adapters/openrouter.json"),
        |body| body["data"]["total_usage"] = json!(30.25),
    );
    let providers = Providers::start(vec![deepseek, openrouter]);
    let interval = |provider: &str| {
        let manifest = openusage_locallogs::capabilities::provider_adapter(provider).unwrap();
        assert!(manifest.default_enabled, "{provider}: enabled by default");
        Duration::from_secs(u64::from(manifest.interval_floor_minutes.unwrap_or(5).max(5)) * 60)
    };

    let temporary = tempfile::tempdir().unwrap();
    let mut workspace = Workspace::new(temporary.path().join("workspace")).unwrap();
    workspace.setup(Ok(&MemoryVault::default())).unwrap();
    // The transport is injected before any profile exists, so no request leaves the host.
    workspace.connections.adapter_origin = Some(providers.origin);
    assert_eq!(workspace.connections.adapter_origin, Some(providers.origin));

    // Two key profiles of one provider created together, then another eligible profile that
    // queues behind them.
    let t0 = Instant::now();
    let mut profiles: Vec<(String, &str, &str, Duration)> = Vec::new();
    for (provider, name, label) in [
        (P::DeepSeek, "deepseek", "Main"),
        (P::DeepSeek, "deepseek", "Second"),
        (P::OpenRouter, "openrouter", "Queued"),
    ] {
        let before: Vec<_> = profiles.iter().map(|p| p.0.clone()).collect();
        let key = format!("ou3b-synthetic-{name}-{}-key", label.to_lowercase());
        let view = workspace
            .add_adapter_key_profile(provider, label, Zeroizing::new(key.into_bytes()))
            .unwrap();
        profiles.push((created(view, &before), name, label, interval(name)));
    }
    let label_of = |key: &str| {
        profiles
            .iter()
            .find(|p| key == format!("ou3b-synthetic-{}-{}-key", p.1, p.2.to_lowercase()))
            .map(|p| p.2)
    };

    // The production worker loop on the injected clock. A request belongs to the start at
    // the current clock value. A read at key creation starts at t0.
    let horizon = profiles.iter().map(|p| p.3).max().unwrap() * 2 + Duration::from_secs(10);
    let shared = Arc::new(Mutex::new(Some(workspace)));
    let mut starts: Vec<(&str, Duration)> = Vec::new();
    let mut counted = 0;
    let mut attribute = |at: Duration, starts: &mut Vec<(&str, Duration)>| {
        let seen = providers.seen.lock().unwrap();
        for request in &seen[counted..] {
            let label = label_of(&request.key).unwrap_or("unknown key");
            if !starts.iter().any(|s| s.0 == label && s.1 == at) {
                starts.push((label, at));
            }
        }
        counted = seen.len();
    };
    attribute(Duration::ZERO, &mut starts);
    let mut now = t0;
    while now < t0 + horizon {
        assert!(t0.elapsed() < REAL_DEADLINE, "R1 passed its real deadline");
        let (job, wait) = {
            let mut state = shared.lock().unwrap();
            let ws = state.as_mut().unwrap();
            let job = ws.next_scheduled_collection_at(now);
            let wait = job.is_none().then(|| ws.next_scheduled_wait(now)).flatten();
            (job, wait)
        };
        if let Some(job) = job {
            job.run(&shared);
            attribute(now - t0, &mut starts);
            continue;
        }
        attribute(now - t0, &mut starts);
        now += wait.map_or(MAX_WAIT, |w| w.clamp(MIN_WAIT, MAX_WAIT));
    }
    let table = format!(
        "starts (label, ms): {:?}",
        starts
            .iter()
            .map(|s| (s.0, s.1.as_millis()))
            .collect::<Vec<_>>()
    );

    {
        let seen = providers.seen.lock().unwrap();
        let stray: Vec<_> = seen
            .iter()
            .filter(|s| !s.routed)
            .map(|s| (&s.host, &s.path))
            .collect();
        assert!(
            stray.is_empty(),
            "every request uses a declared host and path: {stray:?}"
        );
        assert!(
            seen.iter().all(|s| label_of(&s.key).is_some()),
            "every request sends the key of a profile in this test"
        );
    }

    // OU-MON-002: starts for profiles of one provider are at least 2 seconds apart.
    let mut deepseek: Vec<_> = starts
        .iter()
        .filter(|s| s.0 == "Main" || s.0 == "Second")
        .map(|s| s.1)
        .collect();
    deepseek.sort();
    for pair in deepseek.windows(2) {
        assert!(
            pair[1] - pair[0] >= STAGGER,
            "DeepSeek starts at {} ms and {} ms are closer than 2000 ms. {table}",
            pair[0].as_millis(),
            pair[1].as_millis()
        );
    }

    // OU-MON-001: each profile starts, its first start sets its interval, and it reads again
    // when due. The allowance covers one stagger for each profile and the worker's longest wait.
    let allowance = STAGGER * 3 + MAX_WAIT * 2;
    for (_, name, label, every) in &profiles {
        let mine: Vec<_> = starts
            .iter()
            .filter(|s| s.0 == *label)
            .map(|s| s.1)
            .collect();
        assert!(
            mine.len() >= 2,
            "{name} {label}: a first read and a scheduled read again. {table}"
        );
        assert!(
            mine[0] <= allowance,
            "{name} {label}: the first read starts within {} ms. {table}",
            allowance.as_millis()
        );
        for pair in mine.windows(2) {
            assert!(
                pair[1] - pair[0] >= *every,
                "{name} {label}: starts at {} ms and {} ms are closer than the {} ms interval. {table}",
                pair[0].as_millis(),
                pair[1].as_millis(),
                every.as_millis()
            );
        }
        assert!(
            mine[1] <= mine[0] + *every + allowance,
            "{name} {label}: the read again is due at {} ms. {table}",
            (mine[0] + *every).as_millis()
        );
    }

    // The scheduled read again saves the updated result.
    let state = shared.lock().unwrap();
    let ws = state.as_ref().unwrap();
    let main = &profiles[0].0;
    let balance = serde_json::to_value(ws.load_profile_balance(main).unwrap()).unwrap();
    let amounts: Vec<_> = balance["entries"]
        .as_array()
        .map(|entries| {
            entries
                .iter()
                .map(|e| (e["unit"].clone(), e["amount"].clone()))
                .collect()
        })
        .unwrap_or_default();
    assert!(
        amounts.contains(&(json!("CNY"), json!("95.50"))),
        "DeepSeek Main: the read again saves the updated balance: {balance}"
    );
}
