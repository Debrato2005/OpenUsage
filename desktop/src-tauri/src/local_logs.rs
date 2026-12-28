//! Local log consent and scans (SRS Section 5C and Section 18.3).
//! Detection checks only whether known folders exist. A worker scans each granted folder outside
//! the workspace lock, one run at a time, and a failure stays inside local logs (OU-LOG-008).
use crate::{
    Request, WorkspaceService, arguments,
    clock::{self, Moment},
    workspace::CommandError,
    workspace::Workspace,
};
use openusage_locallogs::{self as locallogs, Detected, detect};
use openusage_storage::{LogConsent, LogSource};
use serde::{Deserialize, Serialize};
use sha2::Digest;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const SCAN_INTERVAL: Duration = Duration::from_secs(600);
const LOCKED_RETRY: Duration = Duration::from_secs(2);
const LOGIN_SCAN_DELAY: Duration = Duration::from_secs(60);

type ScanListener = Box<dyn Fn(bool) + Send + Sync>;
static SCANNED: std::sync::OnceLock<ScanListener> = std::sync::OnceLock::new();

/// Tells the open window about each finished scan and whether it changed the saved totals.
pub fn on_scanned(listener: impl Fn(bool) + Send + Sync + 'static) {
    let _ = SCANNED.set(Box::new(listener));
}

/// The place in the scan schedule that the next program of this process keeps.
#[derive(Deserialize, Serialize)]
pub struct Schedule {
    next: Moment,
    last_scan_at_utc: Option<String>,
    failed_tools: Vec<String>,
    incomplete_tools: Vec<String>,
}

impl Schedule {
    /// A start at login waits 60 seconds before the first scan (OU-MON-017).
    pub fn after_login() -> Self {
        let now = clock::now();
        Self {
            next: Moment::save(now + LOGIN_SCAN_DELAY, now),
            last_scan_at_utc: None,
            failed_tools: Vec::new(),
            incomplete_tools: Vec::new(),
        }
    }
}

fn emit_scanned(usage_changed: bool) {
    if let Some(listener) = SCANNED.get() {
        listener(usage_changed);
    }
}

#[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
mod codex_qualification;
#[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
mod pi_qualification;

pub(crate) fn tool_allowed(id: &str) -> bool {
    locallogs::tool(id).is_some_and(|tool| {
        tool.enabled
            || (cfg!(all(
                feature = "pi-native-qualification",
                target_os = "linux"
            )) && id == "pi")
    })
}

pub(crate) fn grouped_period(id: &str) -> Option<locallogs::tools::PeriodPolicy> {
    #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
    if id == "codex" {
        return Some(locallogs::tools::PeriodPolicy::Day);
    }
    locallogs::tool(id)?
        .agent_report
        .as_ref()
        .map(|policy| policy.period)
}

fn empty_scan_home() -> std::io::Result<tempfile::TempDir> {
    let mut builder = tempfile::Builder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o700));
    }
    builder.tempdir()
}

pub(crate) fn user_home() -> Option<PathBuf> {
    // A native-test build never looks at the real home: a journey names a synthetic one.
    #[cfg(any(test, feature = "native-test"))]
    let home = std::env::var_os("OPENUSAGE_NATIVE_LOG_HOME");
    #[cfg(not(any(test, feature = "native-test")))]
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    home.map(PathBuf::from).filter(|home| home.is_absolute())
}

pub(crate) fn detect_user_home() -> Vec<Detected> {
    user_home()
        .map(|home| {
            let detected = detect(&home);
            #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
            let detected = {
                // Pi is in production now, so the candidate adds only a folder not already found.
                let mut detected = detected;
                for candidate in locallogs::detect::detect_pi_candidate(&home) {
                    if !detected.contains(&candidate) {
                        detected.push(candidate);
                    }
                }
                detected
            };
            detected
        })
        .unwrap_or_default()
}

/// The pinned binary and its digest. Rust checks the digest before each run (OU-LOG-005).
#[derive(Clone)]
struct PinnedScanner {
    binary: PathBuf,
    digest: String,
    version: String,
}

impl PinnedScanner {
    fn verified(&self) -> bool {
        let Ok(meta) = self.binary.metadata() else {
            return false;
        };
        if !meta.is_file() {
            return false;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if meta.permissions().mode() & 0o111 == 0 {
                return false;
            }
        }
        let Ok(mut file) = std::fs::File::open(&self.binary) else {
            return false;
        };
        let mut hash = sha2::Sha256::new();
        std::io::copy(&mut file, &mut hash).is_ok()
            && format!("{:x}", hash.finalize()) == self.digest
    }
}

#[derive(Clone)]
pub(crate) struct Scanner {
    production: PinnedScanner,
    #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
    pi: Option<PinnedScanner>,
    #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
    codex: Option<PinnedScanner>,
}
impl Scanner {
    fn for_tool(&self, tool: &str) -> Option<&PinnedScanner> {
        if !tool_allowed(tool) {
            return None;
        }
        #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
        if tool == "pi" {
            return self.pi.as_ref();
        }
        #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
        if tool == "codex" {
            return self.codex.as_ref();
        }
        Some(&self.production)
    }

    fn bundled() -> Option<Self> {
        // This separate fixture pin and environment override do not exist in normal builds.
        #[cfg(all(feature = "native-test", unix))]
        if let Some(binary) = std::env::var_os("OPENUSAGE_NATIVE_SCANNER_FIXTURE") {
            let binary = PathBuf::from(binary);
            let digest = locallogs::sha256_hex(include_bytes!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/native/fixtures/synthetic-scanner.py"
            )));
            if !binary.is_absolute()
                || !std::fs::read(&binary)
                    .is_ok_and(|bytes| locallogs::sha256_hex(&bytes) == digest)
            {
                return None;
            }
            return Some(Self {
                production: PinnedScanner {
                    binary,
                    digest,
                    version: "20.0.48-openusage.shutdown-fixture.1".into(),
                },
                #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
                pi: None,
                #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
                codex: None,
            });
        }
        let digest = locallogs::pinned_sha256_here()?;
        let binary = std::env::current_exe()
            .ok()?
            .parent()?
            .join(locallogs::BINARY_NAME);
        // A native journey can name the pinned binary. The digest check still applies.
        #[cfg(feature = "native-test")]
        let binary = std::env::var_os("OPENUSAGE_NATIVE_CCUSAGE")
            .map(PathBuf::from)
            .unwrap_or(binary);
        Some(Self {
            production: PinnedScanner {
                binary,
                digest: digest.into(),
                version: locallogs::CCUSAGE_VERSION.into(),
            },
            #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
            pi: pi_qualification::scanner(),
            #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
            codex: codex_qualification::scanner(),
        })
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Outcome {
    Locked,
    Unavailable,
    Scanned {
        failed: bool,
        failed_tools: Vec<String>,
        at: Option<String>,
    },
}

pub(crate) struct ScanGroup {
    pub sources: Vec<LogSource>,
    pub zone: Option<String>,
}

/// No workspace lock is held while ccusage runs.
#[cfg(test)]
fn scan_all(workspace: &Mutex<Option<Workspace>>, scanner: &Scanner) -> Outcome {
    scan_all_controlled(
        workspace,
        scanner,
        &locallogs::ScanCancellation::default(),
        true,
        &mut FingerprintCache::default(),
    )
}

const FINGERPRINT_FILE: &str = "scanner-fingerprints.v1.json";
const MAX_FINGERPRINT_DEPTH: usize = 8;
const MAX_FINGERPRINT_ENTRIES: usize = 50_000;

#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
struct FolderFingerprint {
    files: u64,
    bytes: u64,
    max_mtime_ns: i128,
    name_xor: u64,
}

#[derive(Default)]
struct FingerprintCache {
    loaded_from: Option<PathBuf>,
    entries: std::collections::BTreeMap<String, FolderFingerprint>,
}

impl FingerprintCache {
    fn load_if_needed(&mut self, workspace_dir: &Path) {
        let path = workspace_dir.join(FINGERPRINT_FILE);
        self.entries.clear();
        if let Ok(bytes) = std::fs::read(&path)
            && bytes.len() <= 256 * 1024
            && let Ok(parsed) = serde_json::from_slice::<
                std::collections::BTreeMap<String, FolderFingerprint>,
            >(&bytes)
        {
            self.entries = parsed;
        }
        self.loaded_from = Some(path);
    }

    fn save(&self) {
        if let Some(path) = &self.loaded_from {
            save_private(path, &self.entries);
        }
    }
}

/// Atomic, and dropped on failure: the next scan can always do without these files.
fn save_private(path: &Path, value: &impl Serialize) {
    let Some(parent) = path.parent() else {
        return;
    };
    let Ok(bytes) = serde_json::to_vec(value) else {
        return;
    };
    let Ok(mut temp) = tempfile::NamedTempFile::new_in(parent) else {
        return;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = temp
            .as_file()
            .set_permissions(std::fs::Permissions::from_mode(0o600));
    }
    use std::io::Write;
    if temp.write_all(&bytes).is_ok() {
        let _ = temp.persist(path);
    }
}

const CHECK_FILE: &str = "log-checks.v1.json";
/// What the scanner writes beside the database.
pub(crate) const SCANNER_FILES: [&str; 2] = [FINGERPRINT_FILE, CHECK_FILE];

/// A check that found the logs of a source unchanged. It confirms only the scan it names, so a
/// newer scan or a restored database makes it void.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct UnchangedCheck {
    scan_at_utc: String,
    checked_at_utc: String,
}

type UnchangedChecks = std::collections::BTreeMap<String, UnchangedCheck>;

pub(crate) fn unchanged_checks(workspace_dir: &Path) -> UnchangedChecks {
    std::fs::read(workspace_dir.join(CHECK_FILE))
        .ok()
        .filter(|bytes| bytes.len() <= 256 * 1024)
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub(crate) fn forget_checks(workspace_dir: &Path, ids: &[&str]) {
    let mut checks = unchanged_checks(workspace_dir);
    checks.retain(|id, _| !ids.contains(&id.as_str()));
    save_private(&workspace_dir.join(CHECK_FILE), &checks);
}

/// When the last scan of this source finished, counting a check that found nothing new (SC-059).
pub(crate) fn last_finished_scan(source: &LogSource, checks: &UnchangedChecks) -> Option<String> {
    let scan = source.last_scan_at_utc.as_ref()?;
    let checked = checks
        .get(&source.id)
        .filter(|check| check.scan_at_utc == *scan)
        .map(|check| &check.checked_at_utc);
    Some(checked.map_or(scan, |at| at.max(scan)).clone())
}

impl FolderFingerprint {
    fn record(&mut self, path: &Path, meta: &std::fs::Metadata) -> Option<()> {
        use sha2::Sha256;
        let modified = meta
            .modified()
            .ok()?
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_nanos() as i128;
        self.files += 1;
        self.bytes = self.bytes.saturating_add(meta.len());
        self.max_mtime_ns = self.max_mtime_ns.max(modified);
        let mut hash = Sha256::new();
        hash.update(meta.len().to_le_bytes());
        hash.update(modified.to_le_bytes());
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            hash.update(meta.dev().to_le_bytes());
            hash.update(meta.ino().to_le_bytes());
            hash.update(meta.ctime().to_le_bytes());
            hash.update(meta.ctime_nsec().to_le_bytes());
        }
        #[cfg(windows)]
        {
            use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
            use windows_sys::Win32::Storage::FileSystem::{
                FILE_BASIC_INFO, FILE_FLAG_OPEN_REPARSE_POINT, FILE_ID_INFO, FILE_READ_ATTRIBUTES,
                FileBasicInfo, FileIdInfo, GetFileInformationByHandleEx,
            };
            let file = std::fs::OpenOptions::new()
                .access_mode(FILE_READ_ATTRIBUTES)
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .open(path)
                .ok()?;
            let mut basic = FILE_BASIC_INFO::default();
            let mut id = FILE_ID_INFO::default();
            // SAFETY: both buffers match the requested classes and the handle stays open.
            unsafe {
                if GetFileInformationByHandleEx(
                    file.as_raw_handle(),
                    FileBasicInfo,
                    (&raw mut basic).cast(),
                    size_of::<FILE_BASIC_INFO>() as u32,
                ) == 0
                    || GetFileInformationByHandleEx(
                        file.as_raw_handle(),
                        FileIdInfo,
                        (&raw mut id).cast(),
                        size_of::<FILE_ID_INFO>() as u32,
                    ) == 0
                {
                    return None;
                }
            }
            hash.update(id.VolumeSerialNumber.to_le_bytes());
            hash.update(id.FileId.Identifier);
            hash.update(basic.ChangeTime.to_le_bytes());
        }
        hash.update(path.as_os_str().as_encoded_bytes());
        // Mix the metadata with its own path before combining entries in directory-independent order.
        self.name_xor ^= u64::from_le_bytes(hash.finalize()[..8].try_into().ok()?);
        Some(())
    }
}

/// Transient lock/shm files never contain committed usage records and cause false rescans.
fn is_transient_log_noise(name: &std::ffi::OsStr) -> bool {
    let text = name.to_string_lossy();
    text.ends_with("-shm")
        || text.ends_with(".lock")
        || text.ends_with(".pid")
        || text.ends_with(".tmp")
        || text == ".DS_Store"
}

/// Scopes fingerprinting to the exact subpaths `tools.json` declares for a tool (plus
/// `archived_sessions` for Codex and SQLite `-wal` sidecars). Missing markers never authorize a wider search.
fn tool_scan_paths(tool: &str, folder: &Path) -> Vec<PathBuf> {
    let Some(spec) = locallogs::tool(tool) else {
        return Vec::new();
    };
    let mut paths = Vec::new();
    let mut push_unique = |path: PathBuf| {
        if !paths.contains(&path) {
            paths.push(path);
        }
    };
    for root in &spec.roots {
        if root.marker == "." {
            return vec![folder.to_path_buf()];
        }
        let candidate = spec.scan_marker(folder, root);
        if candidate.exists() {
            push_unique(candidate.clone());
            if root.kind == locallogs::tools::MarkerKind::File {
                let mut wal = candidate.into_os_string();
                wal.push("-wal");
                let wal_path = PathBuf::from(wal);
                if wal_path.exists() {
                    push_unique(wal_path);
                }
            }
        }
    }
    if tool == "codex" {
        let archived = folder.join("archived_sessions");
        if archived.exists() {
            push_unique(archived);
        }
    }
    paths
}

// Fingerprinting can encounter unrelated files even under a catalog root.
// Ask the OS about permissions without opening any of them.
#[cfg(unix)]
fn unreadable(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(name) = std::ffi::CString::new(path.as_os_str().as_bytes()) else {
        return true;
    };
    // SAFETY: name owns a NUL-terminated path for the duration of access.
    unsafe { libc::access(name.as_ptr(), libc::R_OK) != 0 }
}

#[cfg(not(unix))]
fn unreadable(path: &Path) -> bool {
    std::fs::metadata(path).is_err()
}

fn is_compressed_archive(name: &std::ffi::OsStr) -> bool {
    let lower = name.to_string_lossy().to_ascii_lowercase();
    [
        ".gz", ".zst", ".zstd", ".xz", ".bz2", ".zip", ".tar", ".tgz", ".lz4", ".br", ".7z",
    ]
    .iter()
    .any(|ext| lower.ends_with(ext))
}

fn inspect_group_paths(
    paths: &[&Path],
    check_readable: bool,
    mut allow_open: impl FnMut() -> bool,
) -> Option<(Option<FolderFingerprint>, bool, bool)> {
    let mut out = FolderFingerprint::default();
    let mut incomplete = false;
    let mut complete_fp = true;
    let mut unreadable_file = false;
    let mut readable_file = false;
    let mut stack: Vec<(PathBuf, usize)> = Vec::new();
    let mut seen = 0usize;
    for path in paths {
        if !allow_open() {
            return None;
        }
        let Ok(meta) = std::fs::symlink_metadata(path) else {
            incomplete = true;
            complete_fp = false;
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            stack.push(((*path).to_path_buf(), 0));
        } else if meta.is_file() {
            if is_compressed_archive(path.file_name().unwrap_or_default()) {
                incomplete = true;
            } else if check_readable {
                if !allow_open() {
                    return None;
                }
                if unreadable(path) {
                    incomplete = true;
                    unreadable_file = true;
                    continue;
                }
                readable_file = true;
            }
            if out.record(path, &meta).is_none() {
                complete_fp = false;
            }
        }
    }
    while let Some((dir, depth)) = stack.pop() {
        if !allow_open() {
            return None;
        }
        let rd = match std::fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(_) => {
                incomplete = true;
                complete_fp = false;
                continue;
            }
        };
        for entry in rd {
            seen += 1;
            if seen > MAX_FINGERPRINT_ENTRIES {
                complete_fp = false;
                incomplete = true;
                break;
            }
            let Ok(entry) = entry else {
                incomplete = true;
                complete_fp = false;
                continue;
            };
            if is_transient_log_noise(&entry.file_name()) {
                continue;
            }
            if !allow_open() {
                return None;
            }
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
                incomplete = true;
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                if depth >= MAX_FINGERPRINT_DEPTH {
                    incomplete = true;
                    complete_fp = false;
                    continue;
                }
                stack.push((entry.path(), depth + 1));
            } else if meta.is_file() {
                if is_compressed_archive(&entry.file_name()) {
                    incomplete = true;
                } else if check_readable {
                    if !allow_open() {
                        return None;
                    }
                    if unreadable(&entry.path()) {
                        incomplete = true;
                        unreadable_file = true;
                        continue;
                    }
                    readable_file = true;
                }
                if out.record(&entry.path(), &meta).is_none() {
                    complete_fp = false;
                }
            }
        }
    }
    Some((
        (complete_fp && !incomplete).then_some(out),
        incomplete,
        unreadable_file && !readable_file,
    ))
}

/// Fast metadata-only directory fingerprint. Never reads file contents or follows symlinks.
/// Returns `None` if an error occurs or if the depth/entry cap is hit (so the caller scans).
#[allow(dead_code)]
fn group_fingerprint(paths: &[&Path]) -> Option<FolderFingerprint> {
    inspect_group_paths(paths, false, || true)?.0
}

enum MetaRead {
    Found(Option<String>, Option<String>),
    Missing,
    Aborted,
}

fn codex_line(bytes: &[u8], first: bool) -> &[u8] {
    if first {
        bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes)
    } else {
        bytes
    }
}

fn read_codex_session_meta(
    path: &Path,
    check: &mut impl FnMut() -> bool,
    is_cancelled: &mut impl FnMut() -> bool,
) -> MetaRead {
    use std::io::{BufRead, BufReader, Read};
    const MAX_LINES: usize = 64;
    const MAX_LINE_BYTES: usize = 65_536;
    if !check() {
        return MetaRead::Aborted;
    }
    let Ok(file) = std::fs::File::open(path) else {
        return MetaRead::Missing;
    };
    let mut reader = BufReader::new(file);
    let mut buf = Vec::new();
    for index in 0..MAX_LINES {
        if is_cancelled() {
            return MetaRead::Aborted;
        }
        buf.clear();
        let Ok(read) = (&mut reader)
            .take((MAX_LINE_BYTES + 1) as u64)
            .read_until(b'\n', &mut buf)
        else {
            return MetaRead::Missing;
        };
        if read == 0 {
            break;
        }
        if buf.len() > MAX_LINE_BYTES {
            return MetaRead::Missing;
        }
        let line = codex_line(&buf, index == 0);
        if line.iter().all(u8::is_ascii_whitespace) {
            continue;
        }
        let Ok(record) = serde_json::from_slice::<CodexRecord>(line) else {
            return MetaRead::Missing;
        };
        if record.kind != "session_meta" {
            continue;
        }
        let Some(payload) = record.payload else {
            return MetaRead::Missing;
        };
        let id = payload.id;
        let creator_account_id = payload
            .creator_account_id
            .filter(|id| openusage_storage::valid_account_id(id));
        return MetaRead::Found(id, creator_account_id);
    }
    MetaRead::Missing
}

/// Reads only `session_meta.payload.{id, creator_account_id}` from Codex JSONL files inside a
/// consented Codex folder, rechecking consent and cancellation before every directory/file open.
/// Keys match `ccusage`'s relative sessionId (without `.jsonl`). Collisions between `sessions/`
/// and `archived_sessions/` or conflicting account IDs for the same `payload.id` fail closed to
/// unattributed. Returns `None` if consent was withdrawn or the scan was cancelled.
#[allow(dead_code)]
fn read_codex_session_accounts(
    folder: &Path,
    check: impl FnMut() -> bool,
) -> Option<std::collections::BTreeMap<String, String>> {
    read_codex_session_accounts_inner(folder, check, || false)
}

fn read_codex_session_accounts_inner(
    folder: &Path,
    mut check: impl FnMut() -> bool,
    mut is_cancelled: impl FnMut() -> bool,
) -> Option<std::collections::BTreeMap<String, String>> {
    if !check() {
        return None;
    }
    // Partial traversal cannot rule out a conflicting archived copy.
    let unknown = || Some(std::collections::BTreeMap::new());
    type Identity = (Option<String>, Option<String>);
    let mut by_rel_key: std::collections::BTreeMap<String, Option<Identity>> =
        std::collections::BTreeMap::new();
    let mut by_session_id: std::collections::BTreeMap<String, Option<Option<String>>> =
        std::collections::BTreeMap::new();
    let mut seen = 0usize;
    for sub in ["sessions", "archived_sessions"] {
        if !check() {
            return None;
        }
        let root = folder.join(sub);
        let meta = match std::fs::symlink_metadata(&root) {
            Ok(meta) => meta,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return unknown(),
        };
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return unknown();
        }
        let mut stack = vec![(root.clone(), 0usize)];
        while let Some((dir, depth)) = stack.pop() {
            if !check() {
                return None;
            }
            let Ok(rd) = std::fs::read_dir(&dir) else {
                return unknown();
            };
            for entry in rd {
                let Ok(entry) = entry else { return unknown() };
                if is_cancelled() {
                    return None;
                }
                seen += 1;
                if seen > MAX_FINGERPRINT_ENTRIES {
                    return unknown();
                }
                let path = entry.path();
                let Ok(meta) = std::fs::symlink_metadata(&path) else {
                    return unknown();
                };
                if meta.file_type().is_symlink() {
                    return unknown();
                }
                if meta.is_dir() {
                    if depth >= MAX_FINGERPRINT_DEPTH {
                        return unknown();
                    }
                    stack.push((path, depth + 1));
                    continue;
                }
                if !meta.is_file() || path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                    continue;
                }
                let Ok(rel) = path.strip_prefix(&root) else {
                    return unknown();
                };
                let stem = rel.with_extension("");
                let Some(rel_key) = stem
                    .components()
                    .map(|c| c.as_os_str().to_str())
                    .collect::<Option<Vec<_>>>()
                else {
                    return unknown();
                };
                let rel_key = rel_key.join("/");
                if rel_key.is_empty() || rel_key.len() > 256 {
                    return unknown();
                }
                match read_codex_session_meta(&path, &mut check, &mut is_cancelled) {
                    MetaRead::Aborted => return None,
                    // A different path can still carry the same session ID.
                    // An unreadable or truncated header hides that conflict.
                    MetaRead::Missing => return unknown(),
                    MetaRead::Found(session_id, account_id) => {
                        if let Some(ref sid) = session_id {
                            let slot = by_session_id
                                .entry(sid.clone())
                                .or_insert_with(|| Some(account_id.clone()));
                            if let Some(existing) = slot
                                && *existing != account_id
                            {
                                *slot = None;
                            }
                        }
                        let identity = (session_id, account_id);
                        match by_rel_key.get_mut(&rel_key) {
                            None => {
                                by_rel_key.insert(rel_key, Some(identity));
                            }
                            Some(slot) => {
                                if slot.as_ref() != Some(&identity) {
                                    *slot = None;
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    let mut out = std::collections::BTreeMap::new();
    for (rel_key, slot) in by_rel_key {
        let Some((session_id, Some(account_id))) = slot else {
            continue;
        };
        if let Some(ref sid) = session_id
            && matches!(by_session_id.get(sid), Some(None))
        {
            continue;
        }
        out.insert(rel_key, account_id);
    }
    Some(out)
}

struct ScanPass {
    generation: Arc<()>,
    revisions: BTreeMap<String, (i64, Option<String>)>,
}

impl ScanPass {
    fn current(&self, workspace: &Workspace) -> bool {
        Arc::ptr_eq(&self.generation, &workspace.scan_generation)
    }

    fn writer<'a>(
        &self,
        state: &'a mut Option<Workspace>,
        sources: &[LogSource],
        cancellation: &locallogs::ScanCancellation,
    ) -> Option<&'a mut Workspace> {
        let workspace = state.as_mut()?;
        (self.permits(workspace, sources) && !cancellation.is_cancelled()).then_some(workspace)
    }

    fn permits(&self, workspace: &mut Workspace, sources: &[LogSource]) -> bool {
        self.current(workspace)
            && workspace
                .local_logs_storage()
                .ok()
                .and_then(|storage| storage.granted_log_revisions().ok())
                .is_some_and(|live| {
                    sources.iter().all(|source| {
                        live.contains_key(&source.id)
                            && live.get(&source.id) == self.revisions.get(&source.id)
                    })
                })
    }
}

fn group_cache_key(
    group: &ScanGroup,
    scanner: &Scanner,
    project_grant: Option<String>,
    scan: &str,
    pass: &ScanPass,
) -> String {
    let tool = &group.sources[0].tool;
    let mut parts = vec![
        tool.clone(),
        group.zone.clone().unwrap_or_else(|| "UTC".into()),
        scanner
            .for_tool(tool)
            .map(|s| s.digest.clone())
            .unwrap_or_default(),
        format!("{:016x}", locallogs::pricing::tool_table_revision(tool)),
    ];
    let mut folders: Vec<String> = group.sources.iter().map(|s| s.folder.clone()).collect();
    folders.sort();
    parts.extend(folders);
    // A read from before the choice has no projects, so it cannot stand for a read after it.
    parts.extend(project_grant);
    parts.extend(group.sources.iter().map(|source| source.id.clone()));
    for source in &group.sources {
        parts.push(pass.revisions[&source.id].0.to_string());
    }
    parts.push(scan.to_owned());
    parts.join("\u{0}")
}

// Only the frozen tests call this form. The frozen guard refuses a new test attribute here.
#[allow(dead_code)]
fn scan_all_controlled(
    workspace: &Mutex<Option<Workspace>>,
    scanner: &Scanner,
    cancellation: &locallogs::ScanCancellation,
    force: bool,
    cache: &mut FingerprintCache,
) -> Outcome {
    scan_all_controlled_with_incomplete(workspace, scanner, cancellation, force, cache)
        .0
        .unwrap_or(Outcome::Locked)
}

fn scan_all_controlled_with_incomplete(
    workspace: &Mutex<Option<Workspace>>,
    scanner: &Scanner,
    cancellation: &locallogs::ScanCancellation,
    force: bool,
    cache: &mut FingerprintCache,
) -> (Option<Outcome>, Vec<String>, bool) {
    let detected = detect_user_home();
    let plan = workspace.lock().ok().and_then(|mut state| {
        let w = state.as_mut()?;
        let groups = w.discovered_log_plan(&detected).ok()?;
        let pass = ScanPass {
            generation: w.scan_generation.clone(),
            revisions: w.local_logs_storage().ok()?.granted_log_revisions().ok()?,
        };
        if !groups
            .iter()
            .flat_map(|group| &group.sources)
            .all(|s| pass.revisions.contains_key(&s.id))
        {
            return None;
        }
        Some((w.directory_path(), groups, pass))
    });
    let Some((ws_dir, groups, pass)) = plan else {
        return (Some(Outcome::Locked), Vec::new(), false);
    };
    cache.load_if_needed(&ws_dir);
    let mut checks = UnchangedChecks::new();
    let mut staged = Vec::new();
    let (mut failed, mut failed_tools, mut incomplete_tools, mut at, mut changed) = (
        false,
        Vec::<String>::new(),
        Vec::<String>::new(),
        None,
        false,
    );
    let group_count = groups.len();
    'groups: for (index, group) in groups.into_iter().enumerate() {
        if cancellation.is_cancelled() {
            break;
        }
        let grouped = grouped_period(&group.sources[0].tool).is_some();
        let mut check = || {
            !cancellation.is_cancelled()
                && sources_consented(workspace, &pass, &group.sources, grouped)
        };
        let mark_invalid_folder = |failed: &mut bool, failed_tools: &mut Vec<String>| {
            let still_granted = workspace
                .lock()
                .ok()
                .and_then(|mut state| {
                    state
                        .as_mut()
                        .map(|w| w.local_scan_sources_granted(&group.sources, grouped))
                })
                .unwrap_or(false);
            if still_granted {
                *failed = true;
                let tool = &group.sources[0].tool;
                if !failed_tools.contains(tool) {
                    failed_tools.push(tool.clone());
                }
            }
        };
        if !check() {
            if cancellation.is_cancelled() {
                break;
            }
            mark_invalid_folder(&mut failed, &mut failed_tools);
            continue;
        }
        let mut owned_paths = Vec::new();
        let mut truncated = false;
        for source in &group.sources {
            let folder = Path::new(&source.folder);
            let paths = tool_scan_paths(&source.tool, folder);
            // Flat Claude folders have no projects marker. Only fingerprint
            // direct session files, never recurse through the tool home.
            if paths.is_empty()
                && source.tool == "claude"
                && check()
                && let Ok(entries) = std::fs::read_dir(folder)
            {
                for (index, entry) in entries.enumerate() {
                    if !check() {
                        continue 'groups;
                    }
                    if index >= MAX_FINGERPRINT_ENTRIES {
                        truncated = true;
                        break;
                    }
                    let Ok(entry) = entry else {
                        truncated = true;
                        continue;
                    };
                    let path = entry.path();
                    if path.extension().is_some_and(|ext| ext == "jsonl") {
                        match entry.file_type() {
                            Ok(kind) if kind.is_file() => owned_paths.push(path),
                            Err(_) => truncated = true,
                            _ => {}
                        }
                    }
                }
            }
            owned_paths.extend(paths);
        }
        if owned_paths.is_empty() {
            mark_invalid_folder(&mut failed, &mut failed_tools);
            continue;
        }
        let path_refs: Vec<&Path> = owned_paths.iter().map(PathBuf::as_path).collect();
        let Some((fp, incomplete, none_readable)) =
            inspect_group_paths(&path_refs, true, &mut check)
        else {
            if cancellation.is_cancelled() {
                break;
            }
            mark_invalid_folder(&mut failed, &mut failed_tools);
            continue;
        };
        let fp = fp.filter(|_| !truncated);
        if incomplete || truncated {
            let tool = &group.sources[0].tool;
            if !incomplete_tools.contains(tool) {
                incomplete_tools.push(tool.clone());
            }
        }
        if none_readable {
            continue;
        }
        let project_grant = crate::projects::grant(workspace, &group.sources[0].tool);

        let saved_at = group
            .sources
            .iter()
            .map(|s| s.last_scan_at_utc.as_deref())
            .collect::<Option<Vec<_>>>()
            .and_then(|times| times.into_iter().max().map(str::to_owned));
        if !force
            && let Some(ref current) = fp
            && let Some(saved) = saved_at
            && group
                .sources
                .iter()
                .all(|s| pass.revisions[&s.id].1 == s.last_scan_at_utc)
            && cache.entries.get(&group_cache_key(
                &group,
                scanner,
                project_grant.clone(),
                &saved,
                &pass,
            )) == Some(current)
        {
            let tool = &group.sources[0].tool;
            if !scanner.for_tool(tool).is_some_and(PinnedScanner::verified) {
                failed = true;
                if !failed_tools.contains(tool) {
                    failed_tools.push(tool.clone());
                }
                continue;
            }
            if let Ok(mut state) = workspace.lock()
                && let Some(w) = pass.writer(&mut state, &group.sources, cancellation)
            {
                let checked_at_utc = w.now_utc();
                for source in &group.sources {
                    if let Some(scan_at_utc) = source.last_scan_at_utc.clone() {
                        checks.insert(
                            source.id.clone(),
                            UnchangedCheck {
                                scan_at_utc,
                                checked_at_utc: checked_at_utc.clone(),
                            },
                        );
                    }
                }
            }
            continue;
        }
        if !check() {
            if cancellation.is_cancelled() {
                break;
            }
            mark_invalid_folder(&mut failed, &mut failed_tools);
            continue;
        }
        let result = if grouped {
            scan_group(workspace, &pass, scanner, &group, cancellation).map(|at| ScanSave {
                at,
                projects_complete: true,
                skipped_invalid_utf8: false,
            })
        } else {
            scan_source(
                workspace,
                &pass,
                scanner,
                &group.sources[0],
                group.zone.as_deref().unwrap_or("UTC"),
                cancellation,
            )
        };
        match result {
            Some(ScanSave {
                at: scanned_at,
                projects_complete,
                skipped_invalid_utf8,
            }) => {
                // A later observation supersedes every earlier key for these sources.
                let tool = &group.sources[0].tool;
                let previous = cache.entries.len();
                cache.entries.retain(|key, _| {
                    let mut fields = key.split('\0');
                    fields.next() != Some(tool.as_str())
                        || !fields.any(|field| group.sources.iter().any(|s| s.folder == field))
                });
                changed |= previous != cache.entries.len();
                if skipped_invalid_utf8 && !incomplete_tools.contains(tool) {
                    incomplete_tools.push(tool.clone());
                }
                if projects_complete
                    && !skipped_invalid_utf8
                    && let Some(current) = fp
                {
                    let key = group_cache_key(&group, scanner, project_grant, &scanned_at, &pass);
                    staged.push((key, current, group.sources, scanned_at.clone()));
                    changed = true;
                }
                at = Some(scanned_at);
                // Show each finished tool before remaining groups complete (OU-LOG-028).
                if index + 1 < group_count {
                    emit_scanned(true);
                }
            }
            None => {
                failed = true;
                let tool = &group.sources[0].tool;
                if !failed_tools.contains(tool) {
                    failed_tools.push(tool.clone());
                }
            }
        }
    }
    // A restore may have happened after an earlier tool staged its result.
    let mut state = workspace.lock().unwrap_or_else(|p| p.into_inner());
    let Some(w) = state
        .as_mut()
        .filter(|w| pass.current(w) && !cancellation.is_cancelled())
    else {
        return (None, Vec::new(), false);
    };
    if !checks.is_empty() || !staged.is_empty() {
        let live = w
            .local_logs_storage()
            .ok()
            .and_then(|storage| storage.granted_log_revisions().ok())
            .unwrap_or_default();
        checks.retain(|id, _| live.get(id) == pass.revisions.get(id));
        for (key, fingerprint, sources, scan) in staged {
            if sources.iter().all(|source| {
                let (grant, _) = &pass.revisions[&source.id];
                live.get(&source.id)
                    .is_some_and(|(current, at)| current == grant && at.as_ref() == Some(&scan))
            }) {
                cache.entries.insert(key, fingerprint);
            }
        }
    }
    if changed {
        cache.save();
    }
    let skipped_at = checks
        .values()
        .map(|check| &check.scan_at_utc)
        .max()
        .cloned();
    let unchanged = !checks.is_empty();
    if unchanged {
        let mut saved = unchanged_checks(&ws_dir);
        saved.append(&mut checks);
        save_private(&ws_dir.join(CHECK_FILE), &saved);
    }
    // A cache hit reuses the source observation, including its original timestamp.
    let at = if failed { at } else { at.or(skipped_at) };
    (
        Some(Outcome::Scanned {
            failed,
            failed_tools,
            at,
        }),
        incomplete_tools,
        unchanged,
    )
}

fn scan_group(
    workspace: &Mutex<Option<Workspace>>,
    pass: &ScanPass,
    scanner: &Scanner,
    group: &ScanGroup,
    cancellation: &locallogs::ScanCancellation,
) -> Option<String> {
    let scanner = scanner.for_tool(&group.sources.first()?.tool)?;
    let empty_home = empty_scan_home().ok()?;
    let folders: Vec<_> = group.sources.iter().map(|s| Path::new(&s.folder)).collect();
    let tool = &group.sources[0].tool;
    let grant = crate::projects::grant(workspace, tool);
    let report = collect_group(
        &locallogs::GroupedScanRequest {
            binary: &scanner.binary,
            expected_sha256: &scanner.digest,
            tool,
            folders: &folders,
            empty_home: empty_home.path(),
            timezone: group.zone.as_deref().unwrap_or("UTC"),
            timeout: locallogs::DEFAULT_TIMEOUT,
            max_output: locallogs::DEFAULT_MAX_OUTPUT,
        },
        || sources_consented(workspace, pass, &group.sources, true),
        cancellation,
    )
    .ok()?;
    let projects =
        grant.map(|grant| crate::projects::from_sessions(grant, tool, &folders, &report.sessions));
    let mut state = workspace.lock().ok()?;
    let workspace = pass.writer(&mut state, &group.sources, cancellation)?;
    let scanned_at = workspace.now_utc();
    match &projects {
        Some(projects) => workspace.save_grouped_log_reports_with_projects(
            group,
            &scanned_at,
            &scanner.version,
            &report,
            Some(projects),
        ),
        None => workspace.save_grouped_log_reports(group, &scanned_at, &scanner.version, &report),
    }
    .ok()?;
    Some(scanned_at)
}

fn collect_group(
    request: &locallogs::GroupedScanRequest<'_>,
    check: impl FnMut() -> bool,
    cancellation: &locallogs::ScanCancellation,
) -> Result<locallogs::GroupedScanResult, locallogs::ScanError> {
    #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
    if request.tool == "pi" {
        return locallogs::grouped::qualify_pi_candidate_with_cancellation(
            request,
            check,
            cancellation,
        );
    }
    #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
    if request.tool == "codex" {
        return locallogs::grouped::qualify_codex_candidate_with_cancellation(
            request,
            check,
            cancellation,
        );
    }
    locallogs::scan_grouped_with_cancellation(request, check, cancellation)
}

fn sources_consented(
    workspace: &Mutex<Option<Workspace>>,
    pass: &ScanPass,
    sources: &[LogSource],
    grouped: bool,
) -> bool {
    workspace
        .lock()
        .ok()
        .and_then(|mut state| {
            state
                .as_mut()
                .map(|w| pass.current(w) && w.check_local_scan_sources(sources, grouped).is_ok())
        })
        .unwrap_or(false)
}

struct ScanSave {
    at: String,
    projects_complete: bool,
    skipped_invalid_utf8: bool,
}

/// Read all required reports before the single save. A failed report cannot publish part of a scan.
/// Track missing project fields separately from unreadable records (OU-PROJ-001).
fn scan_source(
    workspace: &Mutex<Option<Workspace>>,
    pass: &ScanPass,
    scanner: &Scanner,
    source: &LogSource,
    zone: &str,
    cancellation: &locallogs::ScanCancellation,
) -> Option<ScanSave> {
    let scanner = scanner.for_tool(&source.tool)?;
    let empty_home = empty_scan_home().ok()?;
    let request = locallogs::ScanRequest {
        binary: &scanner.binary,
        expected_sha256: &scanner.digest,
        tool: &source.tool,
        folder: Path::new(&source.folder),
        empty_home: empty_home.path(),
        timezone: zone,
        since: None,
        timeout: locallogs::DEFAULT_TIMEOUT,
        max_output: locallogs::DEFAULT_MAX_OUTPUT,
    };
    let mut check = || {
        !cancellation.is_cancelled()
            && sources_consented(workspace, pass, std::slice::from_ref(source), false)
    };
    if !check() {
        return None;
    }
    let evidence = if source.tool == "codex" {
        Some(inspect_codex_usage_evidence_inner(
            Path::new(&source.folder),
            zone,
            &mut check,
            || cancellation.is_cancelled(),
        )?)
    } else {
        None
    };
    if !check() {
        return None;
    }
    let grant = crate::projects::grant(workspace, &source.tool);
    let named = grant.is_some();
    let project_days =
        grant.and_then(|grant| crate::projects::ProjectDays::read(grant, &request, cancellation));
    if !check() {
        return None;
    }
    let missing = evidence.as_ref().filter(|ev| !ev.gaps.is_empty());
    if missing.is_some_and(|ev| !ev.complete) {
        return None;
    }
    let empty = Default::default();
    let report = locallogs::runner::scan_daily_report(
        &request,
        cancellation,
        missing.map_or(&empty, |ev| &ev.gaps),
    )
    .ok()?;
    let rows = report.rows;
    if let Some(ev) = missing {
        let observations = build_codex_observations(&rows, &[], zone, ev);
        if !check() {
            return None;
        }
        let mut state = workspace.lock().ok()?;
        let workspace = pass.writer(&mut state, std::slice::from_ref(source), cancellation)?;
        let scanned_at = workspace.now_utc();
        workspace
            .mark_log_source_scanned_with_observations(source, zone, &scanned_at, &observations)
            .ok()?;
        return Some(ScanSave {
            at: scanned_at,
            projects_complete: true,
            skipped_invalid_utf8: report.skipped_invalid_utf8,
        });
    }
    if !check() {
        return None;
    }
    let sessions = locallogs::scan_sessions_with_cancellation(&request, cancellation).ok()?;
    let hours = if locallogs::tool(&source.tool).is_some_and(|t| t.enabled && t.hours) {
        if !check() {
            return None;
        }
        Some(locallogs::scan_hours_with_cancellation(&request, cancellation).ok()?)
    } else {
        None
    };
    if !check() {
        return None;
    }
    let projects = project_days.and_then(|days| days.finish(&request, &sessions, cancellation));
    let complete = projects.is_some() == named;
    let (session_accounts, observations) = if source.tool == "codex" {
        let accounts =
            read_codex_session_accounts_inner(Path::new(&source.folder), &mut check, || {
                cancellation.is_cancelled()
            })?;
        let evidence = evidence.as_ref()?;
        let obs = build_codex_observations(&rows, &sessions, zone, evidence);
        (accounts, obs)
    } else {
        let obs = rows
            .iter()
            .map(|row| openusage_storage::RawUsageObservation {
                tool: row.tool.into(),
                model: row.model.clone(),
                local_date: row.date.clone(),
                channel: None,
                scope: "session".into(),
                read_scope: None,
                input: Some(u128::from(row.input_tokens)),
                reads: Some(u128::from(row.cache_read_tokens)),
                writes: Some(u128::from(row.cache_write_tokens)),
                output: Some(u128::from(row.output_tokens)),
                reasoning: None,
                total_tokens: u128::from(row.total_tokens),
                input_includes_reads: Some(false),
                input_includes_writes: Some(false),
                output_includes_reasoning: Some(true),
                scanner_estimate: row.estimated_value_micros.map(|n| {
                    openusage_storage::MoneyAmount {
                        currency: "USD".into(),
                        micros: n.to_string(),
                    }
                }),
                anomaly: None,
            })
            .collect();
        (std::collections::BTreeMap::new(), obs)
    };
    let mut state = workspace.lock().ok()?;
    let workspace = pass.writer(&mut state, std::slice::from_ref(source), cancellation)?;
    let scanned_at = workspace.now_utc();
    if observations.is_empty() && session_accounts.is_empty() && projects.is_none() {
        workspace
            .save_complete_log_reports(
                source,
                zone,
                &scanned_at,
                &rows,
                &sessions,
                hours.as_deref(),
            )
            .ok()?;
    } else {
        workspace
            .save_complete_log_reports_with_evidence(
                source,
                zone,
                &scanned_at,
                &rows,
                &sessions,
                hours.as_deref(),
                &session_accounts,
                &observations,
                projects.as_ref(),
            )
            .ok()?;
    }
    Some(ScanSave {
        at: scanned_at,
        projects_complete: complete,
        skipped_invalid_utf8: report.skipped_invalid_utf8,
    })
}

#[derive(Default)]
struct CodexUsageAnomaly {
    missing_input: bool,
    missing_reads: bool,
    excess_reads: bool,
}

struct CodexUsageEvidence {
    complete: bool,
    gaps: std::collections::BTreeMap<(String, String), u64>,
    anomalies: std::collections::BTreeMap<(String, String), CodexUsageAnomaly>,
    reasoning_by_day_model: std::collections::BTreeMap<(String, String), (u128, u128)>,
}

fn timestamp_to_local_date(timestamp: &str, tz: &jiff::tz::TimeZone) -> Option<String> {
    timestamp
        .parse::<jiff::Timestamp>()
        .ok()
        .map(|ts| ts.to_zoned(tz.clone()).date().to_string())
}

#[derive(Deserialize)]
struct CodexRecord {
    #[serde(rename = "type")]
    kind: String,
    timestamp: Option<String>,
    payload: Option<CodexPayload>,
}
#[derive(Deserialize)]
struct CodexPayload {
    #[serde(rename = "type")]
    kind: Option<String>,
    id: Option<String>,
    creator_account_id: Option<String>,
    model: Option<String>,
    info: Option<CodexInfo>,
}
#[derive(Deserialize)]
struct CodexInfo {
    last_token_usage: Option<CodexCounts>,
    total_token_usage: Option<CodexCounts>,
}
#[derive(Deserialize)]
struct CodexCounts {
    cache_creation_tokens: Option<u64>,
    input_tokens: Option<u64>,
    cached_input_tokens: Option<u64>,
    output_tokens: Option<u64>,
    reasoning_output_tokens: Option<u64>,
    total_tokens: Option<u64>,
}

/// Reads bounded JSONL lines. Serde skips unrelated fields without constructing message trees.
#[allow(dead_code)]
fn inspect_codex_usage_evidence(
    folder: &Path,
    zone: &str,
    check: &mut impl FnMut() -> bool,
) -> Option<CodexUsageEvidence> {
    inspect_codex_usage_evidence_inner(folder, zone, check, || false)
}

fn inspect_codex_usage_evidence_inner(
    folder: &Path,
    zone: &str,
    check: &mut impl FnMut() -> bool,
    mut is_cancelled: impl FnMut() -> bool,
) -> Option<CodexUsageEvidence> {
    use std::io::{BufRead, BufReader, Read};
    const MAX_LINES: usize = 10_000;
    const MAX_LINE_BYTES: usize = 1_048_576;
    if !check() {
        return None;
    }
    let tz = jiff::tz::TimeZone::get(zone).unwrap_or(jiff::tz::TimeZone::UTC);
    let mut out = CodexUsageEvidence {
        complete: true,
        gaps: Default::default(),
        anomalies: std::collections::BTreeMap::new(),
        reasoning_by_day_model: std::collections::BTreeMap::new(),
    };
    let mut seen = 0usize;
    let mut snapshots = BTreeSet::new();
    let mut last_events = std::collections::BTreeMap::new();
    for sub in ["sessions", "archived_sessions"] {
        if !check() {
            return None;
        }
        let root = folder.join(sub);
        let meta = match std::fs::symlink_metadata(&root) {
            Ok(meta) => meta,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => {
                out.complete = false;
                return Some(out);
            }
        };
        if meta.file_type().is_symlink() || !meta.is_dir() {
            out.complete = false;
            return Some(out);
        }
        let mut stack = vec![(root, 0usize)];
        while let Some((dir, depth)) = stack.pop() {
            if !check() {
                return None;
            }
            let Ok(rd) = std::fs::read_dir(&dir) else {
                out.complete = false;
                return Some(out);
            };
            for entry in rd {
                let Ok(entry) = entry else {
                    out.complete = false;
                    return Some(out);
                };
                if is_cancelled() {
                    return None;
                }
                seen += 1;
                if seen > MAX_FINGERPRINT_ENTRIES {
                    out.complete = false;
                    return Some(out);
                }
                let path = entry.path();
                let Ok(meta) = std::fs::symlink_metadata(&path) else {
                    out.complete = false;
                    return Some(out);
                };
                if meta.file_type().is_symlink() {
                    out.complete = false;
                    return Some(out);
                }
                if meta.is_dir() {
                    if depth >= MAX_FINGERPRINT_DEPTH {
                        out.complete = false;
                        return Some(out);
                    }
                    stack.push((path, depth + 1));
                    continue;
                }
                if !meta.is_file() || path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                    continue;
                }
                if !check() {
                    return None;
                }
                let Ok(file) = std::fs::File::open(&path) else {
                    out.complete = false;
                    continue;
                };
                let mut reader = BufReader::new(file);
                let mut buf = Vec::new();
                let mut session = None;
                let mut previous = (0u64, 0u64);
                let mut current_model = "unknown".to_string();
                let mut lines = 0usize;
                loop {
                    if is_cancelled() {
                        return None;
                    }
                    lines += 1;
                    if lines > MAX_LINES {
                        out.complete = false;
                        break;
                    }
                    buf.clear();
                    let Ok(read) = (&mut reader)
                        .take((MAX_LINE_BYTES + 1) as u64)
                        .read_until(b'\n', &mut buf)
                    else {
                        out.complete = false;
                        break;
                    };
                    if read == 0 {
                        break;
                    }
                    if buf.len() > MAX_LINE_BYTES {
                        out.complete = false;
                        break;
                    }
                    let line = codex_line(&buf, lines == 1);
                    if std::str::from_utf8(line).is_err()
                        || line.iter().all(u8::is_ascii_whitespace)
                    {
                        continue;
                    }
                    let Ok(record) = serde_json::from_slice::<CodexRecord>(line) else {
                        out.complete = false;
                        break;
                    };
                    let Some(payload) = record.payload else {
                        continue;
                    };
                    match record.kind.as_str() {
                        "session_meta" => {
                            session = payload.id.filter(|id| !id.is_empty() && id.len() <= 128)
                        }
                        "turn_context" => {
                            if let Some(model) = payload
                                .model
                                .filter(|m| !m.trim().is_empty() && m.len() <= 128)
                            {
                                current_model = model;
                            }
                        }
                        "event_msg" if payload.kind.as_deref() == Some("token_count") => {
                            let Some(info) = payload.info else {
                                continue;
                            };
                            let Some(counts) = info
                                .last_token_usage
                                .as_ref()
                                .or(info.total_token_usage.as_ref())
                            else {
                                continue;
                            };
                            let Some(date) = record
                                .timestamp
                                .as_deref()
                                .and_then(|ts| timestamp_to_local_date(ts, &tz))
                            else {
                                out.complete = false;
                                continue;
                            };
                            let key = (date, current_model.clone());
                            let anomaly = out.anomalies.entry(key.clone()).or_default();
                            anomaly.missing_input |= counts.input_tokens.is_none();
                            anomaly.missing_reads |= counts.cached_input_tokens.is_none();
                            anomaly.excess_reads |= counts
                                .input_tokens
                                .zip(counts.cached_input_tokens)
                                .is_some_and(|(i, r)| r > i);
                            // A cumulative snapshot is a checkpoint, not an independent event.
                            let delta = if let Some(cumulative) = info.total_token_usage.as_ref() {
                                let now = (cumulative.total_tokens?, cumulative.output_tokens?);
                                let delta = (
                                    now.0.checked_sub(previous.0)?,
                                    now.1.checked_sub(previous.1)?,
                                );
                                previous = now;
                                if delta.0 == 0 {
                                    continue;
                                }
                                if let Some(id) = session.as_ref()
                                    && !snapshots.insert((id.clone(), now.0))
                                {
                                    continue;
                                }
                                delta
                            } else {
                                // Last-only records have no checkpoint. Match the scanner's
                                // thread, millisecond timestamp, model and usage counters.
                                let delta = (counts.total_tokens?, counts.output_tokens?);
                                let instant = record
                                    .timestamp
                                    .as_deref()?
                                    .parse::<jiff::Timestamp>()
                                    .ok()?;
                                let content = (
                                    instant.as_millisecond(),
                                    current_model.clone(),
                                    counts.input_tokens.unwrap_or_default(),
                                    counts.cached_input_tokens.unwrap_or_default(),
                                    counts.cache_creation_tokens.unwrap_or_default(),
                                    counts.reasoning_output_tokens.unwrap_or_default(),
                                    delta,
                                );
                                // A copy without an identity cannot establish another thread.
                                let threads =
                                    last_events.entry(content).or_insert_with(BTreeSet::new);
                                if (session.is_none() && !threads.is_empty())
                                    || threads.contains(&None)
                                    || !threads.insert(session.clone())
                                {
                                    continue;
                                }
                                delta
                            };
                            if counts.input_tokens.is_none() {
                                let gap = out.gaps.entry(key.clone()).or_default();
                                *gap = gap.checked_add(delta.0.checked_sub(delta.1)?)?;
                            }
                            if let Some(reasoning) = counts
                                .reasoning_output_tokens
                                .filter(|_| info.last_token_usage.is_some())
                            {
                                let entry = out.reasoning_by_day_model.entry(key).or_default();
                                entry.0 = entry.0.checked_add(delta.0.into())?;
                                entry.1 = entry.1.checked_add(reasoning.into())?;
                            }
                        }
                        _ => {}
                    }
                }
            }
        }
    }
    Some(out)
}

fn build_codex_observations(
    rows: &[locallogs::UsageRow],
    sessions: &[locallogs::SessionRow],
    zone: &str,
    evidence: &CodexUsageEvidence,
) -> Vec<openusage_storage::RawUsageObservation> {
    let tz = jiff::tz::TimeZone::get(zone).unwrap_or(jiff::tz::TimeZone::UTC);
    let mut day_counts: std::collections::BTreeMap<&str, usize> = std::collections::BTreeMap::new();
    for row in rows {
        *day_counts.entry(row.date.as_str()).or_default() += 1;
    }
    let mut session_by_day: std::collections::BTreeMap<String, (u128, Option<u128>)> =
        std::collections::BTreeMap::new();
    for s in sessions {
        let Some(date) = timestamp_to_local_date(&s.end_utc, &tz) else {
            continue;
        };
        let entry = session_by_day.entry(date).or_insert((0, Some(0)));
        entry.0 = entry.0.saturating_add(u128::from(s.total_tokens));
        entry.1 = entry
            .1
            .zip(s.reasoning_tokens)
            .map(|(acc, r)| acc.saturating_add(u128::from(r)));
    }
    rows.iter()
        .map(|row| {
            let key = (row.date.clone(), row.model.clone());
            let anom = evidence.anomalies.get(&key);
            let anomaly = if !evidence.complete || anom.is_none() {
                Some("missing_reads".into())
            } else if anom.is_some_and(|a| a.missing_input) {
                Some("missing_input".to_string())
            } else if anom.is_some_and(|a| a.excess_reads) {
                Some("excess_reads".to_string())
            } else if anom.is_some_and(|a| a.missing_reads) {
                Some("missing_reads".to_string())
            } else {
                None
            };
            let reasoning = if day_counts.get(row.date.as_str()) == Some(&1) {
                session_by_day
                    .get(&row.date)
                    .filter(|(tot, _)| *tot == u128::from(row.total_tokens))
                    .and_then(|(_, r)| *r)
            } else {
                None
            }
            .or_else(|| {
                evidence
                    .reasoning_by_day_model
                    .get(&key)
                    .filter(|(tot, _)| *tot == u128::from(row.total_tokens))
                    .map(|(_, r)| *r)
            });
            openusage_storage::RawUsageObservation {
                tool: row.tool.into(),
                model: row.model.clone(),
                local_date: row.date.clone(),
                channel: None,
                scope: "session".into(),
                read_scope: None,
                input: if anom.is_some_and(|a| a.missing_input) {
                    None
                } else {
                    Some(u128::from(row.input_tokens))
                },
                reads: if !evidence.complete
                    || anom.is_none_or(|a| a.missing_reads || a.missing_input)
                {
                    None
                } else {
                    Some(u128::from(row.cache_read_tokens))
                },
                writes: Some(u128::from(row.cache_write_tokens)),
                output: Some(u128::from(row.output_tokens)),
                reasoning,
                total_tokens: u128::from(row.total_tokens),
                input_includes_reads: Some(false),
                input_includes_writes: Some(false),
                output_includes_reasoning: Some(true),
                scanner_estimate: row.estimated_value_micros.map(|n| {
                    openusage_storage::MoneyAmount {
                        currency: "USD".into(),
                        micros: n.to_string(),
                    }
                }),
                anomaly,
            }
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScanStatus {
    /// `idle`, `running`, `failed`, or `unavailable` when this platform has no pinned binary.
    state: &'static str,
    last_scan_at_utc: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToolScanEntry {
    tool: String,
    last_scan_at_utc: Option<String>,
    scan_failed: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    incomplete: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLogToolStatus {
    failed_tools: Vec<String>,
    tools: Vec<ToolScanEntry>,
}

type WorkerState = (bool, bool, ScanStatus, Vec<String>, Vec<String>);

struct Shared {
    stop: locallogs::ScanCancellation,
    state: Mutex<WorkerState>,
    /// The start of the next scan, or of the scan that runs.
    next: Mutex<Instant>,
    signal: Condvar,
}

/// One owned thread. It scans after start, after consent, and every ten minutes (skipping unchanged folders).
pub struct LocalLogWorker {
    shared: Arc<Shared>,
    thread: Mutex<Option<JoinHandle<()>>>,
}
impl LocalLogWorker {
    pub(crate) fn start(workspace: Arc<Mutex<Option<Workspace>>>) -> Self {
        Self::start_with_delay(workspace, Scanner::bundled(), Duration::ZERO)
    }

    pub(crate) fn resume(workspace: Arc<Mutex<Option<Workspace>>>, schedule: Schedule) -> Self {
        let now = clock::now();
        let delay = schedule.next.restore(now).saturating_duration_since(now);
        let worker = Self::start_with_delay(workspace, Scanner::bundled(), delay);
        let mut state = worker.state();
        if state.2.last_scan_at_utc.is_none() {
            state.2.last_scan_at_utc = schedule.last_scan_at_utc;
            if !schedule.failed_tools.is_empty() && state.2.state == "idle" {
                state.2.state = "failed";
            }
            state.3 = schedule.failed_tools;
            state.4 = schedule.incomplete_tools;
        }
        drop(state);
        worker
    }

    fn state(&self) -> MutexGuard<'_, WorkerState> {
        self.shared.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub(crate) fn idle(&self) -> bool {
        let state = self.state();
        !state.0 && state.2.state != "running"
    }

    /// A scan that has not finished starts again in the next program.
    pub(crate) fn schedule(&self) -> Schedule {
        let next = *self.shared.next.lock().unwrap_or_else(|p| p.into_inner());
        let state = self.state();
        Schedule {
            next: Moment::save(next, clock::now()),
            last_scan_at_utc: state.2.last_scan_at_utc.clone(),
            failed_tools: state.3.clone(),
            incomplete_tools: state.4.clone(),
        }
    }

    #[cfg(test)]
    fn start_with(workspace: Arc<Mutex<Option<Workspace>>>, scanner: Option<Scanner>) -> Self {
        Self::start_with_delay(workspace, scanner, Duration::ZERO)
    }

    fn start_with_delay(
        workspace: Arc<Mutex<Option<Workspace>>>,
        scanner: Option<Scanner>,
        initial_delay: Duration,
    ) -> Self {
        let idle = ScanStatus {
            state: if scanner.is_some() {
                "idle"
            } else {
                "unavailable"
            },
            last_scan_at_utc: None,
        };
        let shared = Arc::new(Shared {
            stop: locallogs::ScanCancellation::default(),
            state: Mutex::new((initial_delay.is_zero(), false, idle, Vec::new(), Vec::new())),
            next: Mutex::new(clock::now() + initial_delay),
            signal: Condvar::new(),
        });
        let owned = shared.clone();
        let thread = std::thread::spawn(move || {
            let mut wait = initial_delay;
            let mut fingerprints = FingerprintCache::default();
            loop {
                let force = {
                    let guard = owned.state.lock().unwrap_or_else(|p| p.into_inner());
                    let (mut guard, _) = owned
                        .signal
                        .wait_timeout_while(guard, wait, |(due, _, _, _, _)| {
                            !*due && !owned.stop.is_cancelled()
                        })
                        .unwrap_or_else(|p| p.into_inner());
                    if owned.stop.is_cancelled() {
                        return;
                    }
                    let force = guard.1;
                    guard.0 = false;
                    guard.1 = false;
                    if scanner.is_some() {
                        guard.2.state = "running";
                    }
                    force
                };
                let (outcome, incomplete_tools, unchanged) = scanner.as_ref().map_or(
                    (Some(Outcome::Unavailable), Vec::new(), false),
                    |scanner| {
                        scan_all_controlled_with_incomplete(
                            &workspace,
                            scanner,
                            &owned.stop,
                            force,
                            &mut fingerprints,
                        )
                    },
                );
                let mut refresh_usage = None;
                let available = !matches!(outcome, Some(Outcome::Unavailable));
                let mut guard = owned.state.lock().unwrap_or_else(|p| p.into_inner());
                wait = match outcome {
                    Some(Outcome::Locked) => {
                        guard.2.state = "idle";
                        LOCKED_RETRY
                    }
                    None => {
                        guard.2.state = if guard.3.is_empty() { "idle" } else { "failed" };
                        refresh_usage = Some(false);
                        SCAN_INTERVAL
                    }
                    Some(Outcome::Unavailable) => {
                        guard.2.state = "unavailable";
                        SCAN_INTERVAL
                    }
                    Some(Outcome::Scanned {
                        failed,
                        failed_tools,
                        at,
                    }) => {
                        // A cache-only pass has no new totals, but it moves the end of the averages.
                        refresh_usage = Some(
                            force || unchanged || at.is_some() && at != guard.2.last_scan_at_utc,
                        );
                        guard.2.state = if failed { "failed" } else { "idle" };
                        guard.3 = failed_tools;
                        guard.4 = incomplete_tools;
                        if at.is_some() {
                            guard.2.last_scan_at_utc = at;
                        }
                        SCAN_INTERVAL
                    }
                };
                if !owned.stop.is_cancelled() {
                    *owned.next.lock().unwrap_or_else(|p| p.into_inner()) = clock::now() + wait;
                }
                // A pass queued during this one runs next, so pollers keep waiting for it.
                if guard.0 && available {
                    guard.2.state = "running";
                }
                drop(guard);
                if let Some(changed) = refresh_usage {
                    emit_scanned(changed);
                }
            }
        });
        Self {
            shared,
            thread: Mutex::new(Some(thread)),
        }
    }

    pub(crate) fn wake(&self) {
        self.shared
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .0 = true;
        self.shared.signal.notify_all();
    }

    /// Queues one more pass, even during a scan, because consent changed. The returned
    /// status is running so that the caller follows the queued pass.
    pub(crate) fn queue(&self) -> ScanStatus {
        let mut guard = self.shared.state.lock().unwrap_or_else(|p| p.into_inner());
        guard.0 = true;
        guard.1 = true;
        if guard.2.state != "unavailable" {
            guard.2.state = "running";
        }
        self.shared.signal.notify_all();
        guard.2.clone()
    }

    // Coalesce clicks with an active scan. Consent changes use queue() to run
    // another pass if a scan was already running with different settings.
    fn scan_now(&self) -> ScanStatus {
        let mut guard = self.shared.state.lock().unwrap_or_else(|p| p.into_inner());
        if guard.2.state != "running" && guard.2.state != "unavailable" {
            guard.0 = true;
            guard.1 = true;
            guard.2.state = "running";
            self.shared.signal.notify_one();
        }
        guard.2.clone()
    }

    pub(crate) fn status(&self) -> ScanStatus {
        self.shared
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .2
            .clone()
    }

    pub(crate) fn failed_tools(&self) -> Vec<String> {
        self.shared
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .3
            .clone()
    }

    pub(crate) fn incomplete_tools(&self) -> Vec<String> {
        self.shared
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .4
            .clone()
    }

    pub(crate) fn request_stop(&self) {
        let _guard = self.shared.state.lock().unwrap_or_else(|p| p.into_inner());
        self.shared.stop.cancel();
        self.shared.signal.notify_all();
    }

    pub(crate) fn close(&self) -> Result<(), locallogs::ScanError> {
        self.request_stop();
        let thread = self.thread.lock().unwrap_or_else(|p| p.into_inner()).take();
        let joined = thread.map_or(Ok(()), |thread| {
            thread
                .join()
                .map_err(|_| locallogs::ScanError::CleanupFailed)
        });
        if self.shared.stop.cleanup_failed() {
            return Err(locallogs::ScanError::CleanupFailed);
        }
        joined
    }
}
impl Drop for LocalLogWorker {
    fn drop(&mut self) {
        let _ = self.close();
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToolView {
    tool: String,
    detected: bool,
    granted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    replacement: Option<String>,
}

// Bind the switch to the folders shown at render time without exposing local paths.
fn replacement_token(tool: &str, detected: &[Detected], sources: &[LogSource]) -> Option<String> {
    let mut folders: Vec<_> = detected
        .iter()
        .filter(|d| d.tool == tool)
        .map(|d| d.folder.as_str())
        .collect();
    let previous: Vec<_> = sources
        .iter()
        .filter(|s| s.tool == tool && s.consent == LogConsent::Granted)
        .map(|s| s.folder.as_str())
        .collect();
    if folders.is_empty() || previous.is_empty() || previous.iter().any(|f| folders.contains(f)) {
        return None;
    }
    folders.sort_unstable();
    Some(locallogs::sha256_hex(
        &serde_json::to_vec(&(tool, previous, folders)).ok()?,
    ))
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalLogsView {
    /// True on first launch: tools exist and no choice is saved (OU-LOG-001).
    consent_required: bool,
    tools: Vec<ToolView>,
    scan: ScanStatus,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    connections: Vec<ConnectionSuggestion>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
struct ConnectionSuggestion {
    tool: String,
    connection: locallogs::ProviderConnection,
}

/// Before setup or unlock, no choice can exist yet, so every detected tool asks for consent.
fn view(
    workspace: &mut Workspace,
    detected: &[Detected],
    scan: ScanStatus,
) -> Result<LocalLogsView, CommandError> {
    let sources = match workspace.log_sources() {
        Err(CommandError::WorkspaceLocked) => Vec::new(),
        sources => sources?,
    };
    let tools: Vec<ToolView> = locallogs::tools()
        .iter()
        .filter(|tool| tool_allowed(&tool.id))
        .map(|tool| ToolView {
            tool: tool.id.clone(),
            detected: detected.iter().any(|d| d.tool == tool.id),
            replacement: replacement_token(&tool.id, detected, &sources),
            granted: sources
                .iter()
                .any(|s| s.tool == tool.id && s.consent == LogConsent::Granted),
        })
        .filter(|view| view.detected || sources.iter().any(|s| s.tool == view.tool))
        .collect();
    let connections = tools
        .iter()
        .filter(|tool| tool.detected && tool.granted && tool.replacement.is_none())
        .filter_map(|tool| {
            locallogs::tool(&tool.tool)?
                .provider_connection
                .map(|connection| ConnectionSuggestion {
                    tool: tool.tool.clone(),
                    connection,
                })
        })
        .collect();
    Ok(LocalLogsView {
        consent_required: sources.is_empty() && !detected.is_empty(),
        tools,
        scan,
        connections,
    })
}

fn consent(
    workspace: &mut Workspace,
    detected: &[Detected],
    tools: &[String],
    withdrawn: &[String],
) -> Result<(), CommandError> {
    let unique: BTreeSet<&String> = tools.iter().collect();
    let unique_withdrawn: BTreeSet<&String> = withdrawn.iter().collect();
    let known = |tool: &String| tool_allowed(tool);
    if unique.len() != tools.len()
        || !tools.iter().all(known)
        || unique_withdrawn.len() != withdrawn.len()
        || !withdrawn.iter().all(known)
        || unique.intersection(&unique_withdrawn).next().is_some()
    {
        return Err(CommandError::InvalidArguments);
    }
    let detected: Vec<(&str, &str)> = detected
        .iter()
        .map(|d| (d.tool, d.folder.as_str()))
        .collect();
    let now = workspace.now_utc();
    workspace.set_local_log_consent(&detected, tools, withdrawn, &now)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LoadArgs {}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ConsentArgs {
    tools: Vec<String>,
    #[serde(default)]
    withdrawn: Vec<String>,
    replacement: Option<String>,
}

pub fn load_local_logs(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<LocalLogsView, CommandError> {
    let _: LoadArgs = arguments(&request)?;
    let scan = service.4.status();
    let detected = detect_user_home();
    service.access(move |w| load(w, &detected, scan))
}

/// A newly detected tool is on by default (OU-LOG-001). Saving it before the view keeps Settings
/// from showing it off until the first scan saves it, which would flip the checkbox under the user.
fn load(
    workspace: &mut Workspace,
    detected: &[Detected],
    scan: ScanStatus,
) -> Result<LocalLogsView, CommandError> {
    match workspace.register_new_log_tools(detected) {
        Ok(()) | Err(CommandError::WorkspaceLocked) => {}
        Err(error) => return Err(error),
    }
    view(workspace, detected, scan)
}

pub fn scan_local_logs(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<LocalLogsView, CommandError> {
    let _: LoadArgs = arguments(&request)?;
    let worker = Arc::clone(&service.4);
    let scan = worker.status();
    let detected = detect_user_home();
    let mut result = service.access(move |w| {
        w.register_new_log_tools(&detected)?;
        view(w, &detected, scan)
    })?;
    // Wake the scan worker only after releasing `svc.0` so its detection never observes the lock.
    result.scan = worker.scan_now();
    Ok(result)
}

/// Saves the chosen tools, then starts a scan (OU-LOG-001, OU-LOG-002).
pub fn load_local_log_tool_status(
    _: Request<'_>,
    service: &WorkspaceService,
) -> Result<LocalLogToolStatus, CommandError> {
    let failed_tools = service.4.failed_tools();
    let incomplete_tools = service.4.incomplete_tools();
    service.access(move |w| {
        let sources = match w.log_sources() {
            Err(CommandError::WorkspaceLocked) => Vec::new(),
            sources => sources?,
        };
        let tools = locallogs::tools()
            .iter()
            .filter(|tool| tool_allowed(&tool.id))
            .filter(|tool| {
                sources.iter().any(|s| s.tool == tool.id)
                    || failed_tools.contains(&tool.id)
                    || incomplete_tools.contains(&tool.id)
            })
            .map(|tool| ToolScanEntry {
                tool: tool.id.clone(),
                last_scan_at_utc: sources
                    .iter()
                    .filter(|s| s.tool == tool.id)
                    .filter_map(|s| s.last_scan_at_utc.as_deref())
                    .max()
                    .map(str::to_owned),
                scan_failed: failed_tools.contains(&tool.id),
                incomplete: incomplete_tools.contains(&tool.id),
            })
            .collect();
        Ok(LocalLogToolStatus {
            failed_tools,
            tools,
        })
    })
}

pub fn save_local_log_consent(
    request: Request<'_>,
    service: &WorkspaceService,
) -> Result<LocalLogsView, CommandError> {
    let args: ConsentArgs = arguments(&request)?;
    let worker = Arc::clone(&service.4);
    let scan = worker.status();
    let detected = detect_user_home();
    let mut result = service.access(move |w| {
        if let Some(token) = args.replacement {
            let [tool] = args.tools.as_slice() else {
                return Err(CommandError::InvalidArguments);
            };
            if !args.withdrawn.is_empty()
                || !tool_allowed(tool)
                || replacement_token(tool, &detected, &w.log_sources()?).as_ref() != Some(&token)
            {
                return Err(CommandError::InvalidArguments);
            }
            let now = w.now_utc();
            w.replace_log_folders(tool, &detected, &now)?;
        } else {
            consent(w, &detected, &args.tools, &args.withdrawn)?;
        }
        view(w, &detected, scan)
    })?;
    // Wake the scan worker only after releasing `svc.0` so its detection never observes the lock.
    result.scan = worker.queue();
    Ok(result)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::keyvault::{DatabaseKey, KeyVault, VaultError};
    use std::cell::RefCell;
    use std::os::unix::fs::PermissionsExt;
    use std::time::Instant;
    use zeroize::Zeroizing;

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

    const CLAUDE_REPORT: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../crates/openusage-locallogs/tests/fixtures/ccusage-20.0.48-daily-by-agent-claude.json"
    );
    const CLAUDE_SESSIONS: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../crates/openusage-locallogs/tests/fixtures/ccusage-20.0.48-session-claude.json"
    );
    const CLAUDE_BLOCKS: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../crates/openusage-locallogs/tests/fixtures/ccusage-20.0.48-blocks-claude.json"
    );

    fn scanner(dir: &Path, name: &str, body: &str) -> Scanner {
        let binary = dir.join(name);
        std::fs::write(&binary, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o700)).unwrap();
        let digest = locallogs::sha256_hex(&std::fs::read(&binary).unwrap());
        Scanner {
            production: PinnedScanner {
                binary,
                digest,
                version: locallogs::CCUSAGE_VERSION.into(),
            },
            #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
            pi: None,
            #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
            codex: None,
        }
    }

    fn totals(workspace: &mut Workspace) -> Vec<(String, String, u64)> {
        workspace
            .local_logs_days_for_test()
            .into_iter()
            .map(|d| (d.counts.local_date, d.counts.model, d.counts.total_tokens))
            .collect()
    }

    #[test]
    fn descriptors_keep_production_and_candidate_identity_separate() {
        let descriptor = PinnedScanner {
            binary: PathBuf::from("/synthetic/production"),
            digest: "a".repeat(64),
            version: locallogs::CCUSAGE_VERSION.into(),
        };
        let scanner = Scanner {
            production: descriptor,
            #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
            pi: None,
            #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
            codex: None,
        };
        // Production routing follows the catalog, so turning a tool on or off needs no test edit.
        let enabled = |id: &str| locallogs::tool(id).unwrap().enabled;
        #[cfg(not(all(feature = "pi-native-qualification", target_os = "linux")))]
        assert_eq!(scanner.for_tool("pi").is_some(), enabled("pi"));
        #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
        assert!(scanner.for_tool("pi").is_none());
        assert_eq!(scanner.for_tool("opencode").is_some(), enabled("opencode"));
        assert!(scanner.for_tool("unknown").is_none());
        assert_eq!(scanner.for_tool("claude").unwrap().version, "20.0.48");
        #[cfg(not(all(feature = "codex-native-qualification", target_os = "linux")))]
        assert_eq!(scanner.for_tool("codex").unwrap().digest, "a".repeat(64));
        #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
        assert!(scanner.for_tool("codex").is_none());
        #[cfg(all(feature = "pi-native-qualification", target_os = "linux"))]
        {
            let mut scanner = scanner;
            scanner.pi = Some(PinnedScanner {
                binary: PathBuf::from("/synthetic/pi-candidate"),
                digest: "b".repeat(64),
                version: "20.0.48-openusage.pi-bounded-release.1".into(),
            });
            assert_eq!(scanner.for_tool("pi").unwrap().digest, "b".repeat(64));
            assert_eq!(scanner.for_tool("claude").unwrap().digest, "a".repeat(64));
            #[cfg(not(all(feature = "codex-native-qualification", target_os = "linux")))]
            assert_eq!(scanner.for_tool("codex").unwrap().version, "20.0.48");
            assert_eq!(
                scanner.for_tool("opencode").map(|s| s.digest.as_str()),
                enabled("opencode").then_some("a".repeat(64)).as_deref()
            );
        }
    }

    #[test]
    fn load_turns_on_a_new_tool_and_keeps_a_saved_choice() {
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().join("home");
        std::fs::create_dir_all(home.join(".claude/projects")).unwrap();
        let mut workspace = Workspace::new(temporary.path().join("workspace")).unwrap();
        let idle = ScanStatus {
            state: "idle",
            last_scan_at_utc: None,
        };
        // Before setup, no choice can be saved, so load only reports detection.
        let locked = load(&mut workspace, &detect(&home), idle.clone()).unwrap();
        assert!(locked.tools.iter().all(|t| t.detected && !t.granted));
        let vault = MemoryVault::default();
        workspace.setup(Ok(&vault)).unwrap();
        consent(&mut workspace, &detect(&home), &[], &["claude".into()]).unwrap();
        // Codex logs appear after the saved choice. The saved Claude Code choice stays off.
        std::fs::create_dir_all(home.join(".codex/sessions")).unwrap();
        let tools = |view: LocalLogsView| {
            view.tools
                .into_iter()
                .map(|t| (t.tool, t.detected, t.granted))
                .collect::<Vec<_>>()
        };
        let expected = vec![
            ("claude".to_string(), true, false),
            ("codex".to_string(), true, true),
        ];
        assert_eq!(
            tools(load(&mut workspace, &detect(&home), idle.clone()).unwrap()),
            expected
        );
        // A second load and a plain view report the same saved state.
        assert_eq!(
            tools(load(&mut workspace, &detect(&home), idle.clone()).unwrap()),
            expected
        );
        assert_eq!(
            tools(view(&mut workspace, &detect(&home), idle).unwrap()),
            expected
        );
    }

    // One lock across tests that invoke ccusage because the runner holds one process-wide lock.
    static SCAN_TEST_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn consent_gates_scans_and_a_failure_keeps_saved_totals() {
        let _scan_guard = SCAN_TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        let temporary = tempfile::tempdir().unwrap();
        let home = temporary.path().join("home");
        std::fs::create_dir_all(home.join(".claude/projects")).unwrap();
        std::fs::create_dir_all(home.join(".codex/sessions")).unwrap();
        let detected = detect(&home);
        let mut workspace = Workspace::new(temporary.path().join("workspace")).unwrap();
        let idle = ScanStatus {
            state: "idle",
            last_scan_at_utc: None,
        };
        // Before setup, the welcome screen lists every detected tool. Saving needs storage.
        let welcome = view(&mut workspace, &detected, idle.clone()).unwrap();
        assert!(welcome.consent_required);
        assert!(welcome.tools.iter().all(|t| t.detected && !t.granted));
        assert_eq!(
            consent(
                &mut workspace,
                &detected,
                &["claude".into()],
                &["codex".into()]
            ),
            Err(CommandError::WorkspaceLocked)
        );
        let vault = MemoryVault::default();
        workspace.setup(Ok(&vault)).unwrap();
        let first = view(&mut workspace, &detected, idle.clone()).unwrap();
        assert!(first.consent_required);
        assert_eq!(
            first
                .tools
                .iter()
                .map(|t| (t.tool.as_str(), t.detected, t.granted))
                .collect::<Vec<_>>(),
            [("claude", true, false), ("codex", true, false)]
        );
        for bad in [
            vec!["claude".to_string(), "claude".to_string()],
            vec!["not-a-tool".to_string()],
        ] {
            assert_eq!(
                consent(&mut workspace, &detected, &bad, &[]),
                Err(CommandError::InvalidArguments)
            );
        }
        consent(
            &mut workspace,
            &detected,
            &["claude".into()],
            &["codex".into()],
        )
        .unwrap();
        let chosen = view(&mut workspace, &detected, idle.clone()).unwrap();
        assert!(!chosen.consent_required);
        assert_eq!(
            chosen
                .tools
                .iter()
                .map(|t| (t.tool.as_str(), t.granted))
                .collect::<Vec<_>>(),
            [("claude", true), ("codex", false)]
        );

        let shared = Mutex::new(Some(workspace));
        let bin = temporary.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        // Only the granted Claude Code folder runs. A Codex run would leave this marker.
        let marker = bin.join("codex-ran");
        let ok = scanner(
            &bin,
            "ok",
            &format!(
                "[ -n \"$CODEX_HOME\" ] && touch {}; if [ \"$2\" = session ]; then cat {CLAUDE_SESSIONS}; elif [ \"$1\" = blocks ]; then cat {CLAUDE_BLOCKS}; else cat {CLAUDE_REPORT}; fi",
                marker.display()
            ),
        );
        let Outcome::Scanned {
            failed: false,
            failed_tools,
            at: Some(_),
        } = scan_all(&shared, &ok)
        else {
            panic!("the granted folder was not scanned");
        };
        assert!(failed_tools.is_empty());
        assert!(!marker.exists());
        let mut state = shared.lock().unwrap();
        let saved = totals(state.as_mut().unwrap());
        assert_eq!(saved.len(), 3);
        // The same run saved the Claude Code sessions (SC-021). Folder access gives no project (OU-PROJ-001, SC-060).
        let range = state
            .as_mut()
            .unwrap()
            .local_usage_range(
                ("2026-01-01", "2026-12-31"),
                Some(("2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z")),
            )
            .unwrap();
        assert_eq!(range.sessions.len(), 2);
        assert!(
            range
                .sessions
                .iter()
                .all(|s| s.session.project_name.is_none())
        );
        // The same run saved the Claude Code hours (SC-021).
        assert_eq!(range.hours.len(), 3);
        drop(state);

        // A failed run keeps the saved totals (OU-LOG-008, OU-LOG-011) and names the failing tool (OU-LOG-028).
        let failing = scanner(&bin, "fail", "exit 3");
        assert_eq!(
            scan_all(&shared, &failing),
            Outcome::Scanned {
                failed: true,
                failed_tools: vec!["claude".into()],
                at: None
            }
        );
        // A binary that does not match its digest never runs.
        let mut substituted = scanner(&bin, "substituted", &format!("touch {}", marker.display()));
        substituted.production.digest = "0".repeat(64);
        assert!(matches!(
            scan_all(&shared, &substituted),
            Outcome::Scanned { failed: true, .. }
        ));
        assert!(!marker.exists());
        assert_eq!(totals(shared.lock().unwrap().as_mut().unwrap()), saved);

        // Failure of a later required report must not update days or their scan time.
        let before = shared
            .lock()
            .unwrap()
            .as_mut()
            .unwrap()
            .log_sources()
            .unwrap();
        for argument in ["session", "blocks"] {
            let partial = scanner(
                &bin,
                "partial",
                &format!(
                    "if [ \"$1\" = {argument} ] || [ \"$2\" = {argument} ]; then echo malformed; elif [ \"$2\" = session ]; then cat {CLAUDE_SESSIONS}; elif [ \"$1\" = blocks ]; then cat {CLAUDE_BLOCKS}; else cat {CLAUDE_REPORT}; fi"
                ),
            );
            assert!(matches!(
                scan_all(&shared, &partial),
                Outcome::Scanned {
                    failed: true,
                    failed_tools: _,
                    at: None
                }
            ));
            let mut state = shared.lock().unwrap();
            assert_eq!(state.as_mut().unwrap().log_sources().unwrap(), before);
            assert_eq!(totals(state.as_mut().unwrap()), saved);
        }

        // A locked workspace runs nothing.
        assert_eq!(scan_all(&Mutex::new(None), &ok), Outcome::Locked);

        // The worker scans on start and stops when closed.
        let workspace = Arc::new(shared);
        let worker = LocalLogWorker::start_with(workspace.clone(), Some(ok));
        let deadline = Instant::now() + Duration::from_secs(20);
        while worker.status().last_scan_at_utc.is_none() {
            assert!(Instant::now() < deadline, "the worker did not scan");
            std::thread::sleep(Duration::from_millis(50));
        }
        assert_eq!(worker.status().state, "idle");
        worker.close().unwrap();
        assert_eq!(totals(workspace.lock().unwrap().as_mut().unwrap()), saved);
        #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
        codex_candidate_worker_keeps_complete_grouped_history(workspace.as_ref(), &detected, &bin);
        let unavailable = LocalLogWorker::start_with(Arc::new(Mutex::new(None)), None);
        let deadline = Instant::now() + Duration::from_secs(20);
        while unavailable.status().state != "unavailable" {
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    #[cfg(all(feature = "codex-native-qualification", target_os = "linux"))]
    fn codex_candidate_worker_keeps_complete_grouped_history(
        shared: &Mutex<Option<Workspace>>,
        detected: &[Detected],
        bin: &Path,
    ) {
        consent(
            shared.lock().unwrap().as_mut().unwrap(),
            detected,
            &["codex".into()],
            &["claude".into()],
        )
        .unwrap();
        let marker = bin.join("production-fallback");
        let missing = scanner(
            bin,
            "production-fallback-scanner",
            &format!("touch {}", marker.display()),
        );
        assert_eq!(
            scan_all(shared, &missing),
            Outcome::Scanned {
                failed: true,
                failed_tools: vec!["codex".into()],
                at: None
            }
        );
        assert!(!marker.exists());
        let fixtures: serde_json::Value = serde_json::from_slice(include_bytes!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../crates/openusage-locallogs/tests/fixtures/codex-snapshot-candidate.json"
        )))
        .unwrap();
        let snapshot = bin.join("codex-snapshot");
        std::fs::write(
            &snapshot,
            serde_json::to_vec(&fixtures["cases"]["unattributed"]["snapshot"]).unwrap(),
        )
        .unwrap();
        let calls = bin.join("candidate-calls");
        let candidate = scanner(
            bin,
            "candidate",
            &format!(
                "printf '%s\\n' \"$*\" >> {}; cat {}",
                calls.display(),
                snapshot.display()
            ),
        );
        let mut qualified = missing.clone();
        qualified.codex = Some(PinnedScanner {
            version: "20.0.48-openusage.2".into(),
            ..candidate.production
        });
        let before = shared
            .lock()
            .unwrap()
            .as_mut()
            .unwrap()
            .local_usage_read("2026-01-01", "2026-12-31")
            .unwrap();
        assert!(matches!(
            scan_all(shared, &qualified),
            Outcome::Scanned {
                failed: false,
                failed_tools: _,
                at: Some(_)
            }
        ));
        let commands = std::fs::read_to_string(&calls).unwrap();
        assert_eq!(commands.lines().count(), 1);
        assert!(commands.starts_with("codex snapshot "));
        assert!(!marker.exists());
        let saved = shared
            .lock()
            .unwrap()
            .as_mut()
            .unwrap()
            .local_usage_read("2026-01-01", "2026-12-31")
            .unwrap();
        assert_eq!(saved.legacy, before.legacy);
        assert_eq!(saved.grouped.len(), 1);
        let group = &saved.grouped[0];
        assert_eq!(group.scope.tool, "codex");
        assert_eq!(
            group.scope.latest_scan.scanner_version,
            "20.0.48-openusage.2"
        );
        assert_eq!(group.dated_total.as_ref().unwrap().total_tokens, 17);
        assert_eq!(group.dated[0].scan.id, group.dated_sessions[0].scan.id);
        assert_eq!(group.dated[0].scan.id, group.scope.latest_scan.id);
        assert!(group.dated[0].period.models.is_empty());
        assert_eq!(group.dated[0].period.estimated_value_micros, None);
        for unavailable in [false, true] {
            let mut broken = qualified.clone();
            if unavailable {
                broken.codex.as_mut().unwrap().binary = bin.join("absent-candidate");
            } else {
                broken.codex.as_mut().unwrap().digest = "0".repeat(64);
            }
            assert_eq!(
                scan_all(shared, &broken),
                Outcome::Scanned {
                    failed: true,
                    failed_tools: vec!["codex".into()],
                    at: None
                }
            );
            assert_eq!(std::fs::read_to_string(&calls).unwrap(), commands);
            assert!(!marker.exists());
        }
        std::fs::write(&snapshot, b"{}").unwrap();
        assert_eq!(
            scan_all(shared, &qualified),
            Outcome::Scanned {
                failed: true,
                failed_tools: vec!["codex".into()],
                at: None
            }
        );
        assert_eq!(
            shared
                .lock()
                .unwrap()
                .as_mut()
                .unwrap()
                .local_usage_read("2026-01-01", "2026-12-31")
                .unwrap(),
            saved
        );
        let commands = std::fs::read_to_string(&calls).unwrap();
        consent(
            shared.lock().unwrap().as_mut().unwrap(),
            detected,
            &[],
            &["codex".into()],
        )
        .unwrap();
        assert_eq!(
            scan_all(shared, &qualified),
            Outcome::Scanned {
                failed: false,
                failed_tools: vec![],
                at: None
            }
        );
        assert_eq!(std::fs::read_to_string(&calls).unwrap(), commands);
        assert_eq!(
            shared
                .lock()
                .unwrap()
                .as_mut()
                .unwrap()
                .local_usage_read("2026-01-01", "2026-12-31")
                .unwrap()
                .grouped,
            saved.grouped
        );
    }

    #[test]
    fn fingerprint_skips_unchanged_and_rescans_on_change() {
        let _scan_guard = SCAN_TEST_LOCK.lock().unwrap_or_else(|p| p.into_inner());
        let dir = tempfile::tempdir().unwrap();
        let logs = dir.path().join("claude");
        std::fs::create_dir_all(&logs).unwrap();
        std::fs::write(logs.join("session.jsonl"), b"{}\n").unwrap();
        let bin = dir.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        let calls = dir.path().join("calls.log");
        let script = format!(
            "echo \"$*\" >> {}; if [ \"$2\" = session ]; then cat {CLAUDE_SESSIONS}; elif [ \"$1\" = blocks ]; then cat {CLAUDE_BLOCKS}; else cat {CLAUDE_REPORT}; fi",
            calls.display()
        );
        let ok = scanner(&bin, "ok", &script);
        let detected = vec![Detected {
            tool: "claude",
            folder: logs.to_string_lossy().into_owned(),
        }];
        let mut ws = Workspace::new(dir.path().join("workspace")).unwrap();
        let vault = MemoryVault::default();
        ws.setup(Ok(&vault)).unwrap();
        consent(&mut ws, &detected, &["claude".into()], &[]).unwrap();
        let shared = Mutex::new(Some(ws));
        let mut cache = FingerprintCache::default();
        let cancel = locallogs::ScanCancellation::default();

        let first = scan_all_controlled(&shared, &ok, &cancel, false, &mut cache);
        assert!(matches!(
            first,
            Outcome::Scanned {
                failed: false,
                at: Some(_),
                ..
            }
        ));
        let after_first = std::fs::read_to_string(&calls).unwrap().lines().count();
        assert!(after_first >= 3);

        // Unchanged folder skips invoking the scanner and preserves the saved scan timestamp.
        let second = scan_all_controlled(&shared, &ok, &cancel, false, &mut cache);
        assert_eq!(second, first);
        assert_eq!(
            std::fs::read_to_string(&calls).unwrap().lines().count(),
            after_first
        );

        // Transient shm/lock files must not trigger a rescan.
        std::fs::write(logs.join("state.sqlite-shm"), b"x").unwrap();
        std::fs::write(logs.join("state.lock"), b"x").unwrap();
        let quiet = scan_all_controlled(&shared, &ok, &cancel, false, &mut cache);
        assert_eq!(quiet, first);
        assert_eq!(
            std::fs::read_to_string(&calls).unwrap().lines().count(),
            after_first
        );

        // A changed file invalidates the fingerprint and triggers a fresh scan.
        std::fs::write(logs.join("session.jsonl"), b"{\"updated\":true}\n").unwrap();
        let third = scan_all_controlled(&shared, &ok, &cancel, false, &mut cache);
        assert!(matches!(
            third,
            Outcome::Scanned {
                failed: false,
                at: Some(_),
                ..
            }
        ));
        assert!(std::fs::read_to_string(&calls).unwrap().lines().count() > after_first);
    }

    #[test]
    fn antigravity_fingerprint_scopes_to_conversations_only() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join(".gemini/antigravity-cli");
        let conversations = root.join("conversations");
        let brain = root.join("brain");
        std::fs::create_dir_all(&conversations).unwrap();
        std::fs::create_dir_all(&brain).unwrap();
        std::fs::write(conversations.join("a.pb"), b"conv").unwrap();
        let scoped = tool_scan_paths("antigravity", &root);
        assert_eq!(scoped, vec![conversations.clone()]);
        let refs: Vec<&Path> = scoped.iter().map(PathBuf::as_path).collect();
        let before = group_fingerprint(&refs).unwrap();
        std::fs::write(brain.join("scratch.log"), b"live session churn").unwrap();
        assert_eq!(group_fingerprint(&refs).unwrap(), before);
        std::fs::write(conversations.join("b.pb"), b"more").unwrap();
        assert_ne!(group_fingerprint(&refs).unwrap(), before);
    }

    #[test]
    fn codex_evidence_and_account_reads_do_not_recheck_consent_per_line() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = dir.path().join("sessions");
        std::fs::create_dir_all(&sessions).unwrap();

        let make_lines = |count: usize| {
            let mut body = String::from(
                "{\"type\":\"session_meta\",\"payload\":{\"id\":\"sess-bulk\"}}\n\
                 {\"type\":\"turn_context\",\"payload\":{\"model\":\"gpt-5\"}}\n",
            );
            for _ in 2..count {
                body.push_str("{\"type\":\"turn_context\",\"payload\":{\"model\":\"gpt-5\"}}\n");
            }
            body
        };
        let mut meta_body = String::new();
        for _ in 0..59 {
            meta_body.push_str("{\"type\":\"turn_context\",\"payload\":{\"model\":\"gpt-5\"}}\n");
        }
        meta_body.push_str(
            "{\"type\":\"session_meta\",\"payload\":{\"id\":\"sess-meta\",\"creator_account_id\":\"acct-synthetic-1\"}}\n",
        );
        std::fs::write(sessions.join("meta.jsonl"), meta_body).unwrap();

        let mut evidence_checks_one = 0usize;
        let evidence_one = inspect_codex_usage_evidence(dir.path(), "UTC", &mut || {
            evidence_checks_one += 1;
            true
        })
        .expect("single-file evidence read succeeds");
        assert!(evidence_one.complete);

        let mut account_checks_one = 0usize;
        let accounts_one = read_codex_session_accounts(dir.path(), || {
            account_checks_one += 1;
            true
        })
        .expect("single-file account read succeeds");
        assert_eq!(
            accounts_one.get("meta").map(String::as_str),
            Some("acct-synthetic-1")
        );

        std::fs::write(sessions.join("s1.jsonl"), make_lines(500)).unwrap();
        std::fs::write(sessions.join("s2.jsonl"), make_lines(500)).unwrap();

        let mut evidence_checks = 0usize;
        let evidence = inspect_codex_usage_evidence(dir.path(), "UTC", &mut || {
            evidence_checks += 1;
            true
        })
        .expect("evidence read succeeds");
        assert!(evidence.complete);
        assert!(
            evidence_checks <= 32,
            "OU-NFR-017/018: inspect_codex_usage_evidence called consent check {evidence_checks} times across 3 files / 1,060 lines (must not recheck per JSONL line)"
        );
        assert!(
            evidence_checks >= evidence_checks_one + 2,
            "OU-NFR-017/018: inspect_codex_usage_evidence must check consent per file (1 file={evidence_checks_one}, 3 files={evidence_checks})"
        );

        let mut account_checks = 0usize;
        let accounts = read_codex_session_accounts(dir.path(), || {
            account_checks += 1;
            true
        })
        .expect("account read succeeds");
        assert_eq!(
            accounts.get("meta").map(String::as_str),
            Some("acct-synthetic-1")
        );
        assert!(
            account_checks <= 32,
            "OU-NFR-017/018: read_codex_session_accounts called consent check {account_checks} times across 3 files (must not recheck per JSONL line)"
        );
        assert!(
            account_checks >= account_checks_one + 2,
            "OU-NFR-017/018: read_codex_session_accounts must check consent per file (1 file={account_checks_one}, 3 files={account_checks})"
        );

        let mut evidence_withdraw_checks = 0usize;
        let withdrawn_evidence = inspect_codex_usage_evidence(dir.path(), "UTC", &mut || {
            evidence_withdraw_checks += 1;
            evidence_withdraw_checks == 1
        });
        assert!(
            withdrawn_evidence.is_none(),
            "OU-NFR-017/018: inspect_codex_usage_evidence must return None when consent is withdrawn after the first file/check (calls={evidence_withdraw_checks})"
        );

        let mut account_withdraw_checks = 0usize;
        let withdrawn_accounts = read_codex_session_accounts(dir.path(), || {
            account_withdraw_checks += 1;
            account_withdraw_checks == 1
        });
        assert!(
            withdrawn_accounts.is_none(),
            "OU-NFR-017/018: read_codex_session_accounts must return None when consent is withdrawn after the first file/check (calls={account_withdraw_checks})"
        );
    }
}
