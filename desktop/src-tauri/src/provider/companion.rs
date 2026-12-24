//! Fixed bundled companion first; reviewed installation discovery, installed companion, or
//! verified download when it is absent (OU-DIST-003, OU-PROTO-004, OU-PROTO-005, OU-PLAT-008).
use super::*;
use flate2::read::GzDecoder;
use openusage_board::adapter_http;
use std::io::{self, Write};

const GITHUB_RELEASE_HOSTS: &[&str] = &[
    "github.com",
    "release-assets.githubusercontent.com",
    "objects.githubusercontent.com",
    "github-releases.githubusercontent.com",
];
const OFFICIAL_CODEX_SOURCE_URL: &str = "https://github.com/openai/codex/releases/download/rust-v0.163.0/codex-x86_64-unknown-linux-musl.tar.gz";
const OFFICIAL_CODEX_MEMBER: &str = "codex-x86_64-unknown-linux-musl";
pub(crate) const COMPANIONS_DIRECTORY: &str = "companions";
const ARCHIVE_TEMP: &str = ".openusage-codex-";
const EXECUTABLE_TEMP: &str = ".codex-x86_64-unknown-linux-musl.";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseArchive {
    name: String,
    sha256: String,
    bytes: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseManifest {
    schema_version: u32,
    source_kind: String,
    version: String,
    target: String,
    executable_sha256: String,
    executable_bytes: u64,
    source_url: String,
    archive: ReleaseArchive,
}

struct CodexReleasePin {
    download_url: String,
    source_url: String,
    archive_sha256: String,
    archive_max_bytes: u64,
    executable_sha256: String,
    executable_max_bytes: u64,
    member_name: &'static str,
    allow_loopback_http: bool,
}

fn is_lower_hex_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

fn official_release_manifest() -> Option<ReleaseManifest> {
    if !cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        return None;
    }
    let source: ReleaseManifest = serde_json::from_str(include_str!(
        "../../../../crates/openusage-codex/provider-sources/codex-0.163.0-linux-x86_64.json"
    ))
    .ok()?;
    if source.schema_version == 1
        && source.source_kind == "official_artifact"
        && source.version == TESTED_PROVIDER_VERSION
        && source.target == "x86_64-unknown-linux-musl"
        && source.source_url == OFFICIAL_CODEX_SOURCE_URL
        && source.archive.name == "codex-x86_64-unknown-linux-musl.tar.gz"
        && is_lower_hex_sha256(&source.executable_sha256)
        && is_lower_hex_sha256(&source.archive.sha256)
        && source.archive.bytes > 0
        && source.executable_bytes > 0
    {
        Some(source)
    } else {
        None
    }
}

fn codex_release_pin() -> Option<CodexReleasePin> {
    let official = official_release_manifest()?;
    if cfg!(feature = "native-test") {
        let url = std::env::var("OPENUSAGE_NATIVE_CODEX_RELEASE_URL").ok()?;
        if !url.starts_with("http://127.0.0.1:") {
            return None;
        }
        let archive_sha256 = std::env::var("OPENUSAGE_NATIVE_CODEX_ARCHIVE_SHA256").ok()?;
        let executable_sha256 = std::env::var("OPENUSAGE_NATIVE_CODEX_EXECUTABLE_SHA256").ok()?;
        if !is_lower_hex_sha256(&archive_sha256) || !is_lower_hex_sha256(&executable_sha256) {
            return None;
        }
        return Some(CodexReleasePin {
            download_url: url,
            source_url: official.source_url,
            archive_sha256,
            archive_max_bytes: official.archive.bytes,
            executable_sha256,
            executable_max_bytes: official.executable_bytes,
            member_name: OFFICIAL_CODEX_MEMBER,
            allow_loopback_http: true,
        });
    }
    Some(CodexReleasePin {
        download_url: official.source_url.clone(),
        source_url: official.source_url,
        archive_sha256: official.archive.sha256,
        archive_max_bytes: official.archive.bytes,
        executable_sha256: official.executable_sha256,
        executable_max_bytes: official.executable_bytes,
        member_name: OFFICIAL_CODEX_MEMBER,
        allow_loopback_http: false,
    })
}

pub(super) fn native_test_reviewed_source(digest: &str) -> Option<SourceProof> {
    if cfg!(feature = "native-test")
        && let Some(pin) = codex_release_pin()
        && pin.executable_sha256 == digest
    {
        return Some(SourceProof {
            kind: ExecutableSourceKind::OfficialArtifact,
            url: Some(pin.source_url),
        });
    }
    None
}

#[cfg(unix)]
fn temp_name(prefix: &str) -> Result<String, CommandError> {
    Ok(format!("{prefix}{}.tmp", new_id()?))
}

fn is_temp_name(name: &str, prefix: &str) -> bool {
    name.strip_prefix(prefix)
        .and_then(|rest| rest.strip_suffix(".tmp"))
        .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok_and(|value| value.to_string() == id))
}

#[cfg(unix)]
pub(crate) fn is_archive_temp(name: &str) -> bool {
    is_temp_name(name, ARCHIVE_TEMP)
}

/// Removes what a download left when its process ended (OU-DIST-003). The caller holds the
/// instance lock and has not opened the workspace yet, so no download can be running.
pub(crate) fn remove_interrupted_downloads(workspace: &Path) {
    let real_directory =
        |path: &Path| fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_dir());
    let remove = |directory: &Path, prefix: &str| {
        let Ok(entries) = fs::read_dir(directory) else {
            return;
        };
        for entry in entries.flatten() {
            if entry
                .file_name()
                .to_str()
                .is_some_and(|name| is_temp_name(name, prefix))
                && entry.file_type().is_ok_and(|kind| kind.is_file())
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    };
    remove(workspace, ARCHIVE_TEMP);
    let companions = workspace.join(COMPANIONS_DIRECTORY);
    let codex = companions.join("codex");
    if real_directory(&companions) && real_directory(&codex) {
        remove(&codex, EXECUTABLE_TEMP);
    }
}

struct RemoveOnDrop(Option<PathBuf>);

impl RemoveOnDrop {
    fn new(path: PathBuf) -> Self {
        Self(Some(path))
    }

    fn disarm(&mut self) {
        self.0 = None;
    }
}

impl Drop for RemoveOnDrop {
    fn drop(&mut self) {
        if let Some(path) = self.0.take() {
            let _ = fs::remove_file(path);
        }
    }
}

struct HashingWriter<W> {
    inner: W,
    hasher: Sha256,
}

impl<W: Write> HashingWriter<W> {
    fn new(inner: W) -> Self {
        Self {
            inner,
            hasher: Sha256::new(),
        }
    }

    fn finish(self) -> (W, [u8; 32]) {
        (self.inner, self.hasher.finalize().into())
    }
}

impl<W: Write> Write for HashingWriter<W> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let written = self.inner.write(buf)?;
        self.hasher.update(&buf[..written]);
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

fn installed_companion_path(managed_profiles: &Path) -> Option<PathBuf> {
    let data_dir = managed_profiles.parent()?;
    let base = fs::canonicalize(data_dir).unwrap_or_else(|_| data_dir.to_path_buf());
    Some(
        base.join(COMPANIONS_DIRECTORY)
            .join("codex")
            .join(OFFICIAL_CODEX_MEMBER),
    )
}

#[cfg(unix)]
fn ensure_private_dir(path: &Path) -> Result<bool, CommandError> {
    use std::os::unix::fs::PermissionsExt;
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if !meta.is_dir() || meta.file_type().is_symlink() {
                return Err(CommandError::ProviderSetupUnavailable);
            }
            fs::set_permissions(path, fs::Permissions::from_mode(0o700))
                .map_err(|_| CommandError::ProviderSetupUnavailable)?;
            Ok(false)
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => {
            fs::create_dir(path).map_err(|_| CommandError::ProviderSetupUnavailable)?;
            fs::set_permissions(path, fs::Permissions::from_mode(0o700))
                .map_err(|_| CommandError::ProviderSetupUnavailable)?;
            Ok(true)
        }
        Err(_) => Err(CommandError::ProviderSetupUnavailable),
    }
}

#[cfg(unix)]
fn create_private_temp_file(path: &Path, mode: u32) -> Result<File, CommandError> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(mode)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
        .map_err(|_| CommandError::ProviderSetupUnavailable)?;
    fs::set_permissions(path, fs::Permissions::from_mode(mode))
        .map_err(|_| CommandError::ProviderSetupUnavailable)?;
    Ok(file)
}

fn read_exact_or_eof(reader: &mut impl Read, buf: &mut [u8]) -> io::Result<bool> {
    let mut offset = 0;
    while offset < buf.len() {
        let n = reader.read(&mut buf[offset..])?;
        if n == 0 {
            if offset == 0 {
                return Ok(false);
            }
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "truncated tar header",
            ));
        }
        offset += n;
    }
    Ok(true)
}

fn parse_octal(field: &[u8]) -> Option<u64> {
    let end = field.iter().position(|&b| b == 0).unwrap_or(field.len());
    let text = std::str::from_utf8(&field[..end]).ok()?.trim();
    if text.is_empty() {
        return Some(0);
    }
    u64::from_str_radix(text, 8).ok()
}

fn tar_cstr(field: &[u8]) -> Option<&str> {
    let end = field.iter().position(|&b| b == 0).unwrap_or(field.len());
    std::str::from_utf8(&field[..end]).ok()
}

fn valid_ustar_checksum(header: &[u8; 512]) -> bool {
    let Some(expected) = parse_octal(&header[148..156]) else {
        return false;
    };
    let mut sum: u64 = 0;
    for (idx, &byte) in header.iter().enumerate() {
        sum += if (148..156).contains(&idx) {
            u64::from(b' ')
        } else {
            u64::from(byte)
        };
    }
    sum == expected
}

fn skip_exact(reader: &mut impl Read, mut remaining: u64) -> Result<(), CommandError> {
    let mut sink = [0_u8; 8192];
    while remaining > 0 {
        let take = remaining.min(sink.len() as u64) as usize;
        let n = reader
            .read(&mut sink[..take])
            .map_err(|_| CommandError::ProviderSetupUnavailable)?;
        if n == 0 {
            return Err(CommandError::ProviderSetupUnavailable);
        }
        remaining -= n as u64;
    }
    Ok(())
}

fn copy_exact_hashed(
    reader: &mut impl Read,
    writer: &mut HashingWriter<File>,
    mut remaining: u64,
) -> Result<(), CommandError> {
    let mut buf = [0_u8; 64 * 1024];
    while remaining > 0 {
        let take = remaining.min(buf.len() as u64) as usize;
        let n = reader
            .read(&mut buf[..take])
            .map_err(|_| CommandError::ProviderSetupUnavailable)?;
        if n == 0 {
            return Err(CommandError::ProviderSetupUnavailable);
        }
        writer
            .write_all(&buf[..n])
            .map_err(|_| CommandError::ProviderSetupUnavailable)?;
        remaining -= n as u64;
    }
    Ok(())
}

fn safe_member_path(header: &[u8; 512]) -> Result<String, CommandError> {
    let name = tar_cstr(&header[0..100]).ok_or(CommandError::ProviderSetupUnavailable)?;
    let prefix = tar_cstr(&header[345..500]).ok_or(CommandError::ProviderSetupUnavailable)?;
    let joined = if prefix.is_empty() {
        name.to_owned()
    } else {
        format!("{prefix}/{name}")
    };
    if joined.is_empty()
        || joined.starts_with('/')
        || joined.contains('\\')
        || joined.chars().any(char::is_control)
        || joined.split('/').any(|part| part == "..")
    {
        return Err(CommandError::ProviderSetupUnavailable);
    }
    Ok(joined)
}

fn extract_verified_member(
    archive_file: File,
    temp_exe: File,
    pin: &CodexReleasePin,
) -> Result<File, CommandError> {
    let mut gz = GzDecoder::new(archive_file);
    let mut header = [0_u8; 512];
    let mut extracted: Option<(File, [u8; 32])> = None;
    let mut writer_slot = Some(HashingWriter::new(temp_exe));
    let mut skipped_total: u64 = 0;
    let max_skipped = pin.executable_max_bytes.saturating_add(64 * 1024 * 1024);

    loop {
        let has_block = read_exact_or_eof(&mut gz, &mut header)
            .map_err(|_| CommandError::ProviderSetupUnavailable)?;
        if !has_block || header.iter().all(|&b| b == 0) {
            break;
        }
        if !(&header[257..263] == b"ustar\0" || &header[257..263] == b"ustar ")
            || !valid_ustar_checksum(&header)
        {
            return Err(CommandError::ProviderSetupUnavailable);
        }
        let typeflag = header[156];
        let size = parse_octal(&header[124..136]).ok_or(CommandError::ProviderSetupUnavailable)?;
        let pad = (512 - (size % 512)) % 512;

        // Reject symlinks and hardlinks anywhere in the release archive (OU-PROTO-005).
        if matches!(typeflag, b'1' | b'2') {
            return Err(CommandError::ProviderSetupUnavailable);
        }
        // Skip bounded PAX extended headers if present in upstream GNU/Rust tar archives.
        if matches!(typeflag, b'x' | b'g') {
            if size > 64 * 1024 {
                return Err(CommandError::ProviderSetupUnavailable);
            }
            skip_exact(&mut gz, size + pad)?;
            continue;
        }
        let member = safe_member_path(&header)?;
        let normalized = member.strip_prefix("./").unwrap_or(&member);
        if matches!(typeflag, b'0' | 0) {
            if normalized == pin.member_name {
                if extracted.is_some() || size == 0 || size > pin.executable_max_bytes {
                    return Err(CommandError::ProviderSetupUnavailable);
                }
                let mut writer = writer_slot
                    .take()
                    .ok_or(CommandError::ProviderSetupUnavailable)?;
                copy_exact_hashed(&mut gz, &mut writer, size)?;
                skip_exact(&mut gz, pad)?;
                extracted = Some(writer.finish());
            } else {
                skipped_total = skipped_total
                    .checked_add(size)
                    .filter(|&v| v <= max_skipped)
                    .ok_or(CommandError::ProviderSetupUnavailable)?;
                skip_exact(&mut gz, size + pad)?;
            }
        } else if typeflag == b'5' && size == 0 {
            continue;
        } else {
            return Err(CommandError::ProviderSetupUnavailable);
        }
    }

    // Drain trailing zero blocks so GzDecoder verifies the gzip CRC32/ISIZE trailer.
    let mut tail = [0_u8; 4096];
    let mut drained: usize = 0;
    loop {
        let n = gz
            .read(&mut tail)
            .map_err(|_| CommandError::ProviderSetupUnavailable)?;
        if n == 0 {
            break;
        }
        drained = drained
            .checked_add(n)
            .filter(|&v| v <= 64 * 1024)
            .ok_or(CommandError::ProviderSetupUnavailable)?;
    }

    let (file, digest) = extracted.ok_or(CommandError::ProviderSetupUnavailable)?;
    if hex(&digest) != pin.executable_sha256 {
        return Err(CommandError::ProviderSetupUnavailable);
    }
    Ok(file)
}

#[cfg(unix)]
fn download_and_install_companion(
    managed_profiles: &Path,
    pin: &CodexReleasePin,
) -> Result<PathBuf, CommandError> {
    let data_dir = managed_profiles
        .parent()
        .ok_or(CommandError::ProviderSetupUnavailable)?;
    let data_dir =
        fs::canonicalize(data_dir).map_err(|_| CommandError::ProviderSetupUnavailable)?;
    require_local_filesystem(&data_dir).map_err(|_| CommandError::ProviderSetupUnavailable)?;

    let archive_tmp_path = data_dir.join(temp_name(ARCHIVE_TEMP)?);
    let _archive_guard = RemoveOnDrop::new(archive_tmp_path.clone());
    let archive_file = create_private_temp_file(&archive_tmp_path, 0o600)?;
    let mut archive_writer = HashingWriter::new(archive_file);
    adapter_http::download_archive(
        &pin.download_url,
        GITHUB_RELEASE_HOSTS,
        pin.allow_loopback_http,
        pin.archive_max_bytes,
        &mut archive_writer,
    )
    .map_err(|_| CommandError::ProviderSetupUnavailable)?;
    let (archive_file, archive_digest) = archive_writer.finish();
    drop(archive_file);
    if hex(&archive_digest) != pin.archive_sha256 {
        return Err(CommandError::ProviderSetupUnavailable);
    }

    let companions_dir = data_dir.join(COMPANIONS_DIRECTORY);
    let codex_dir = companions_dir.join("codex");
    let created_companions = ensure_private_dir(&companions_dir)?;
    let created_codex = match ensure_private_dir(&codex_dir) {
        Ok(created) => created,
        Err(err) => {
            if created_companions {
                let _ = fs::remove_dir(&companions_dir);
            }
            return Err(err);
        }
    };

    let cleanup_dirs = || {
        if created_codex {
            let _ = fs::remove_dir(&codex_dir);
        }
        if created_companions {
            let _ = fs::remove_dir(&companions_dir);
        }
    };

    let exe_tmp_path = codex_dir.join(temp_name(EXECUTABLE_TEMP)?);
    let mut exe_guard = RemoveOnDrop::new(exe_tmp_path.clone());
    let temp_exe = match create_private_temp_file(&exe_tmp_path, 0o700) {
        Ok(file) => file,
        Err(err) => {
            drop(exe_guard);
            cleanup_dirs();
            return Err(err);
        }
    };
    let archive_read = match File::open(&archive_tmp_path) {
        Ok(file) => file,
        Err(_) => {
            drop(temp_exe);
            drop(exe_guard);
            cleanup_dirs();
            return Err(CommandError::ProviderSetupUnavailable);
        }
    };
    let extracted_file = match extract_verified_member(archive_read, temp_exe, pin) {
        Ok(file) => file,
        Err(err) => {
            drop(exe_guard);
            cleanup_dirs();
            return Err(err);
        }
    };
    if extracted_file.sync_all().is_err() {
        drop(extracted_file);
        drop(exe_guard);
        cleanup_dirs();
        return Err(CommandError::ProviderSetupUnavailable);
    }
    drop(extracted_file);

    let final_path = codex_dir.join(pin.member_name);
    if fs::rename(&exe_tmp_path, &final_path).is_err() {
        drop(exe_guard);
        cleanup_dirs();
        return Err(CommandError::ProviderSetupUnavailable);
    }
    exe_guard.disarm();
    Ok(final_path)
}

#[cfg(not(unix))]
fn download_and_install_companion(
    _managed_profiles: &Path,
    _pin: &CodexReleasePin,
) -> Result<PathBuf, CommandError> {
    Err(CommandError::ProviderSetupUnavailable)
}

impl ProviderCoordinator {
    /// Taken under the workspace lock and held until the preparation ends, so a local deletion
    /// never runs beside a download.
    pub fn connection_lease(&self) -> Arc<()> {
        let state = self.0.lock().unwrap_or_else(|p| p.into_inner());
        Arc::clone(&state.preparing)
    }

    #[cfg(unix)]
    pub fn is_preparing_connection(&self) -> bool {
        let state = self.0.lock().unwrap_or_else(|p| p.into_inner());
        Arc::strong_count(&state.preparing) > 1
    }

    pub fn prepare_connection(
        &self,
        companion: &Path,
        managed_profiles: &Path,
    ) -> Result<ExecutableApproval, CommandError> {
        self.prepare(
            companion,
            managed_profiles,
            |kind| kind == ExecutableSourceKind::OfficialArtifact,
            true,
        )
    }

    /// The same preparation without a person, for accounts that were connected before the launch.
    /// A native-test build also has a reviewed synthetic source (SC-057). Never downloads.
    pub fn prepare_saved_connections(
        &self,
        companion: &Path,
        managed_profiles: &Path,
    ) -> Result<ExecutableApproval, CommandError> {
        self.prepare(
            companion,
            managed_profiles,
            |kind| kind != ExecutableSourceKind::Unverified,
            false,
        )
    }

    fn prepare(
        &self,
        companion: &Path,
        managed_profiles: &Path,
        accepts: impl Fn(ExecutableSourceKind) -> bool,
        allow_download: bool,
    ) -> Result<ExecutableApproval, CommandError> {
        let current = |state: &mut ProviderState| {
            require_open(state)?;
            let Some(approved) = state.approved.as_mut() else {
                return Ok(None);
            };
            if !accepts(approved.metadata.source_kind) {
                return Err(CommandError::ProviderSourceUnverified);
            }
            approved.held.recheck()?;
            Ok(Some(approved.metadata.clone()))
        };
        let lock = || self.0.lock().map_err(|_| CommandError::ProviderUnavailable);
        if let Some(approval) = current(&mut *lock()?)? {
            return Ok(approval);
        }
        let approve = |candidate: Candidate| -> Result<ExecutableApproval, CommandError> {
            // All accepted bytes match the fixed official pin. Prefer the first safe location.
            // Add/Connect authorizes this pinned source; account sign-in has separate consent.
            let mut state = lock()?;
            // A new approval ends the operations of an earlier one, so keep one that a person
            // gave while this file was read.
            match current(&mut state)? {
                Some(approval) => Ok(approval),
                None => approve_candidate(&mut state, candidate),
            }
        };

        // A present but corrupt bundled companion must not silently fall back to another location.
        match fs::symlink_metadata(companion) {
            Ok(_) => {
                if companion.starts_with(managed_profiles)
                    || std::env::var_os("CODEX_HOME")
                        .is_some_and(|home| companion.starts_with(PathBuf::from(home)))
                {
                    return Err(CommandError::ProviderSourceUnverified);
                }
                let candidate = Candidate::open(
                    companion
                        .to_str()
                        .ok_or(CommandError::InvalidProviderExecutable)?,
                )?;
                return if accepts(candidate.metadata.source_kind) {
                    approve(candidate)
                } else {
                    Err(CommandError::ProviderSetupUnavailable)
                };
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return Err(CommandError::ProviderSetupUnavailable),
        }

        // 1. Qualified installed Codex on PATH / standard locations (OU-DIST-003, OU-PLAT-008).
        for value in discovery::discover(managed_profiles)?.candidates {
            let path = PathBuf::from(value.path);
            if path.starts_with(managed_profiles)
                || std::env::var_os("CODEX_HOME")
                    .is_some_and(|home| path.starts_with(PathBuf::from(home)))
            {
                return Err(CommandError::ProviderSourceUnverified);
            }
            let Ok(candidate) = Candidate::open(
                path.to_str()
                    .ok_or(CommandError::InvalidProviderExecutable)?,
            ) else {
                continue;
            };
            if accepts(candidate.metadata.source_kind) {
                return approve(candidate);
            }
        }

        // 2. Previously downloaded verified companion inside XDG_DATA_HOME.
        if let Some(installed) = installed_companion_path(managed_profiles)
            && fs::symlink_metadata(&installed).is_ok()
            && let Some(path_str) = installed.to_str()
            && let Ok(candidate) = Candidate::open(path_str)
            && accepts(candidate.metadata.source_kind)
        {
            return approve(candidate);
        }

        // 3. Explicit user connect action only: download pinned release atomically into XDG_DATA_HOME.
        if allow_download && let Some(pin) = codex_release_pin() {
            let installed = download_and_install_companion(managed_profiles, &pin)?;
            let candidate = Candidate::open(
                installed
                    .to_str()
                    .ok_or(CommandError::InvalidProviderExecutable)?,
            )?;
            if accepts(candidate.metadata.source_kind) {
                return approve(candidate);
            }
        }

        Err(CommandError::ProviderSetupUnavailable)
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    #[test]
    fn present_unverified_companion_is_never_approved_or_executed() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        let companion = directory.path().join("openusage-codex");
        fs::write(&companion, b"#!/bin/sh\nexit 77\n").unwrap();
        fs::set_permissions(&companion, fs::Permissions::from_mode(0o700)).unwrap();
        let coordinator = ProviderCoordinator::default();
        assert!(matches!(
            coordinator.prepare_connection(&companion, &directory.path().join("profiles")),
            Err(CommandError::ProviderSetupUnavailable)
        ));
        assert!(coordinator.0.lock().unwrap().approved.is_none());
    }
    #[test]
    fn symlink_companion_is_rejected_before_approval() {
        let directory = tempfile::tempdir().unwrap();
        let companion = directory.path().join("openusage-codex");
        std::os::unix::fs::symlink("missing", &companion).unwrap();
        assert!(
            ProviderCoordinator::default()
                .prepare_connection(&companion, &directory.path().join("profiles"))
                .is_err()
        );
    }
}
