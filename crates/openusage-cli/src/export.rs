//! Explicit, read-only local CSV and JSON exports of saved readings and local usage
//! (OU-UI-011, OU-DATA-022, OU-DATA-027, OU-PROJ-003, OU-CLI-002, OU-CLI-005).

use crate::{CliError, Env, SCHEMA_VERSION, status};
use openusage_storage::{
    ExportError, LOCAL_USAGE_COLUMNS, LocalUsageExportFilter, READINGS_COLUMNS,
    is_readings_csv_numeric_value,
};
use serde::{
    Serialize, Serializer,
    ser::{SerializeMap, SerializeSeq},
};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

const MAX_EXPORT_BYTES: u64 = 64 * 1024 * 1024;

pub const HELP: &str = "Usage: openusage export --format <csv|json> [options]

Exports saved readings and/or local usage totals through a read-only database
snapshot. Never starts a reading, scans logs, writes the database, or uses the
network. Project names, paths, session IDs, secrets, and internal @local.invalid
sentinels are never included.

Options:
  --format <csv|json>    Output format (required). CSV is not valid with --scope all.
  --scope <scope>        readings (default), local, or all (JSON only).
  --output <PATH>        Destination file path (required unless --preview).
  --preview              Show selection, fields, destination, and redactions without writing.
  --yes                  Confirm writing the unencrypted export file.
  --overwrite            Replace an existing regular file (never follows symlinks).
  --include-identifiers  Include profile IDs, labels, and non-sentinel emails (readings).
  --profile <UUID>       Limit readings export to active profile ID(s) (repeatable).
  --provider <PROVIDER>  Limit readings and/or local tool(s) (repeatable).
  --since <YYYY-MM-DD>   Inclusive start date for local usage export.
  --until <YYYY-MM-DD>   Inclusive end date for local usage export.
  --json                 Print preview, receipt, or error as schemaVersion 2 JSON.
  --help                 Show this help.

Exit codes: 2 usage, 3 consent_required, 7 locked, 8 no_workspace,
9 unsupported_schema, 10 read_failed, 19 file_exists, 20 export_unsafe_text.
";

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Format {
    Csv,
    Json,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Scope {
    Readings,
    Local,
    All,
}

struct Options {
    format: Format,
    scope: Scope,
    output: Option<PathBuf>,
    preview: bool,
    yes: bool,
    overwrite: bool,
    include_identifiers: bool,
    profiles: Vec<String>,
    providers: BTreeSet<&'static str>,
    local_tools: BTreeSet<&'static str>,
    since: Option<String>,
    until: Option<String>,
    json: bool,
}

fn valid_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
        && value.parse::<jiff::civil::Date>().is_ok()
}

fn parse_options(args: &[String]) -> Result<Options, CliError> {
    let mut format = None;
    let mut scope = Scope::Readings;
    let mut output = None;
    let mut preview = false;
    let mut yes = false;
    let mut overwrite = false;
    let mut include_identifiers = false;
    let mut profiles = Vec::new();
    let mut providers = BTreeSet::new();
    let mut local_tools = BTreeSet::new();
    let mut since = None;
    let mut until = None;
    let mut json = false;

    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--format" => {
                format = match iter.next().map(String::as_str) {
                    Some("csv") => Some(Format::Csv),
                    Some("json") => Some(Format::Json),
                    _ => return Err(CliError::usage("--format expects 'csv' or 'json'.")),
                };
            }
            "--scope" => {
                scope = match iter.next().map(String::as_str) {
                    Some("readings") => Scope::Readings,
                    Some("local") => Scope::Local,
                    Some("all") => Scope::All,
                    _ => {
                        return Err(CliError::usage(
                            "--scope expects 'readings', 'local', or 'all'.",
                        ));
                    }
                };
            }
            "--output" => {
                let value = iter
                    .next()
                    .filter(|v| !v.is_empty())
                    .ok_or_else(|| CliError::usage("--output expects a file path."))?;
                output = Some(PathBuf::from(value));
            }
            "--preview" => preview = true,
            "--yes" => yes = true,
            "--overwrite" => overwrite = true,
            "--include-identifiers" => include_identifiers = true,
            "--profile" => {
                let value = iter
                    .next()
                    .filter(|v| status::valid_uuid(v))
                    .ok_or_else(|| CliError::usage("--profile expects a canonical UUID."))?;
                if !profiles.contains(value) {
                    profiles.push(value.clone());
                }
            }
            "--provider" => {
                let (provider, tool) = iter
                    .next()
                    .and_then(|v| status::parse_provider(v))
                    .ok_or_else(|| {
                        CliError::usage("--provider expects a supported provider id.")
                    })?;
                providers.insert(provider);
                local_tools.insert(tool);
            }
            "--since" => {
                let value = iter
                    .next()
                    .filter(|v| valid_date(v))
                    .ok_or_else(|| CliError::usage("--since expects YYYY-MM-DD."))?;
                since = Some(value.clone());
            }
            "--until" => {
                let value = iter
                    .next()
                    .filter(|v| valid_date(v))
                    .ok_or_else(|| CliError::usage("--until expects YYYY-MM-DD."))?;
                until = Some(value.clone());
            }
            "--json" => json = true,
            other => return Err(CliError::usage(format!("Unknown option '{other}'."))),
        }
    }

    let format = format.ok_or_else(|| CliError::usage("--format <csv|json> is required."))?;
    if format == Format::Csv && scope == Scope::All {
        return Err(CliError::usage(
            "--scope all is supported only with --format json.",
        ));
    }
    if preview && overwrite {
        return Err(CliError::usage(
            "--overwrite cannot be combined with --preview.",
        ));
    }
    if scope == Scope::Readings && (since.is_some() || until.is_some()) {
        return Err(CliError::usage(
            "--since and --until are only valid with --scope local or --scope all.",
        ));
    }
    if scope == Scope::Readings && !profiles.is_empty() && !providers.is_empty() {
        return Err(CliError::usage(
            "--provider cannot be combined with --profile for --scope readings.",
        ));
    }
    if let (Some(start), Some(end)) = (since.as_deref(), until.as_deref())
        && start > end
    {
        return Err(CliError::usage("--since must not be after --until."));
    }
    if !preview && output.is_none() {
        return Err(CliError::usage(
            "--output <PATH> is required unless --preview is set.",
        ));
    }

    Ok(Options {
        format,
        scope,
        output,
        preview,
        yes,
        overwrite,
        include_identifiers,
        profiles,
        providers,
        local_tools,
        since,
        until,
        json,
    })
}

fn read_failed(message: impl Into<String>) -> CliError {
    CliError {
        code: "read_failed",
        exit: 10,
        message: message.into(),
    }
}

fn export_io_error(error: io::Error, fallback: &'static str) -> CliError {
    if error.kind() == io::ErrorKind::StorageFull {
        read_failed("Not enough disk space. Free up space or choose another folder and retry.")
    } else {
        read_failed(fallback)
    }
}

fn export_error(error: ExportError) -> CliError {
    match error {
        ExportError::InvalidSelection => CliError::usage(error.to_string()),
        ExportError::TooLarge | ExportError::ReadFailed => read_failed(error.to_string()),
    }
}

struct Table<'a> {
    columns: &'a [&'static str],
    rows: &'a [Vec<Option<String>>],
}

impl Serialize for Table<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut seq = serializer.serialize_seq(Some(self.rows.len()))?;
        for row in self.rows {
            seq.serialize_element(&Record {
                columns: self.columns,
                values: row,
            })?;
        }
        seq.end()
    }
}

struct Record<'a> {
    columns: &'a [&'static str],
    values: &'a [Option<String>],
}

impl Serialize for Record<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(self.columns.len()))?;
        for (column, value) in self.columns.iter().zip(self.values) {
            map.serialize_entry(column, &value.as_deref())?;
        }
        map.end()
    }
}

fn unsafe_spreadsheet_text(value: &str) -> bool {
    value.starts_with(['\t', '\r', '\n'])
        || value
            .trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
            .starts_with(['=', '+', '-', '@', '＝', '＋', '－', '＠'])
}

fn ensure_safe_csv(rows: &[Vec<Option<String>>], readings_rules: bool) -> Result<(), CliError> {
    let unsafe_cell = rows.iter().any(|row| {
        row.iter().enumerate().any(|(index, value)| {
            value.as_ref().is_some_and(|text| {
                !(readings_rules && is_readings_csv_numeric_value(row, index, text))
                    && unsafe_spreadsheet_text(text)
            })
        })
    });
    if unsafe_cell {
        return Err(CliError {
            code: "export_unsafe_text",
            exit: 20,
            message: "CSV export refused text starting with a spreadsheet formula prefix. Use JSON or remove the prefix.".into(),
        });
    }
    Ok(())
}

fn csv_cell(writer: &mut impl Write, value: &str) -> io::Result<()> {
    writer.write_all(b"\"")?;
    for part in value.split_inclusive('"') {
        writer.write_all(part.as_bytes())?;
        if part.ends_with('"') {
            writer.write_all(b"\"")?;
        }
    }
    writer.write_all(b"\"")
}

fn write_csv(writer: &mut impl Write, table: &Table<'_>) -> io::Result<()> {
    for (index, column) in table.columns.iter().enumerate() {
        if index != 0 {
            writer.write_all(b",")?;
        }
        csv_cell(writer, column)?;
    }
    writer.write_all(b"\r\n")?;
    for row in table.rows {
        for (index, value) in row.iter().enumerate() {
            if index != 0 {
                writer.write_all(b",")?;
            }
            csv_cell(writer, value.as_deref().unwrap_or(""))?;
        }
        writer.write_all(b"\r\n")?;
    }
    Ok(())
}

struct LimitedWriter<'a, W> {
    inner: &'a mut W,
    written: u64,
    exceeded: bool,
}

impl<W: Write> Write for LimitedWriter<'_, W> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if buf.len() as u64 > MAX_EXPORT_BYTES.saturating_sub(self.written) {
            self.exceeded = true;
            return Err(io::Error::new(
                io::ErrorKind::FileTooLarge,
                "Export exceeds the 64 MiB limit.",
            ));
        }
        let n = self.inner.write(buf)?;
        self.written += n as u64;
        Ok(n)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

fn file_exists_error() -> CliError {
    CliError {
        code: "file_exists",
        exit: 19,
        message: "The export destination already exists. Pass --overwrite to replace it.".into(),
    }
}

fn check_destination(path: &Path, overwrite: bool) -> Result<(), CliError> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_file() {
                return Err(read_failed(
                    "The export destination must be a regular file, never a symlink or directory.",
                ));
            }
            if !overwrite {
                return Err(file_exists_error());
            }
            Ok(())
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(read_failed("Could not inspect the export destination.")),
    }
}

#[cfg(target_os = "linux")]
fn block_file_size_signal() -> Result<(), CliError> {
    use std::ffi::{c_int, c_ulong};

    // Linux libc sigset_t is a 1024-bit array of unsigned longs.
    type SigSet = [c_ulong; 1024 / c_ulong::BITS as usize];
    unsafe extern "C" {
        fn sigemptyset(set: *mut SigSet) -> c_int;
        fn sigaddset(set: *mut SigSet, signal: c_int) -> c_int;
        fn pthread_sigmask(how: c_int, set: *const SigSet, old: *mut SigSet) -> c_int;
    }
    const MIPS: bool = cfg!(any(
        target_arch = "mips",
        target_arch = "mips64",
        target_arch = "mips32r6",
        target_arch = "mips64r6"
    ));
    const SIGXFSZ: c_int = if MIPS { 31 } else { 25 };
    const SIG_BLOCK: c_int =
        (MIPS || cfg!(any(target_arch = "sparc", target_arch = "sparc64"))) as c_int;

    let mut set: SigSet = [0; 1024 / c_ulong::BITS as usize];
    // SAFETY: The set is aligned, writable and initialized before use. No old mask is requested.
    unsafe {
        if sigemptyset(&mut set) != 0
            || sigaddset(&mut set, SIGXFSZ) != 0
            || pthread_sigmask(SIG_BLOCK, &set, std::ptr::null_mut()) != 0
        {
            return Err(read_failed("Could not protect the temporary export file."));
        }
    }
    Ok(())
}

fn write_atomic_private(
    path: &Path,
    overwrite: bool,
    write_fn: impl FnOnce(&mut dyn Write) -> Result<(), CliError> + Send,
) -> Result<(), CliError> {
    // Linux directs SIGXFSZ to the writing thread. Let the write return EFBIG and
    // the temporary file drop, then discard the pending signal with that thread.
    #[cfg(target_os = "linux")]
    return std::thread::scope(|scope| {
        std::thread::Builder::new()
            .spawn_scoped(scope, || {
                block_file_size_signal()?;
                write_and_persist(path, overwrite, write_fn)
            })
            .map_err(|_| read_failed("Could not start the export writer."))?
            .join()
            .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
    });
    #[cfg(not(target_os = "linux"))]
    write_and_persist(path, overwrite, write_fn)
}

fn write_and_persist(
    path: &Path,
    overwrite: bool,
    write_fn: impl FnOnce(&mut dyn Write) -> Result<(), CliError>,
) -> Result<(), CliError> {
    check_destination(path, overwrite)?;
    let parent = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let before_parent = fs::symlink_metadata(parent)
        .map_err(|_| read_failed("The export destination folder could not be opened."))?;
    if !before_parent.is_dir() {
        return Err(read_failed(
            "The export destination parent must be a directory.",
        ));
    }

    #[cfg(target_os = "linux")]
    let _signal = openusage_storage::ExportSignalGuard::acquire()
        .map_err(|_| read_failed("Could not protect the temporary export file."))?;
    let mut pending = tempfile::Builder::new()
        .prefix(".openusage-export-")
        .suffix(".tmp")
        .tempfile_in(parent)
        .map_err(|e| export_io_error(e, "Could not create a temporary export file."))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(pending.path(), fs::Permissions::from_mode(0o600)).map_err(|e| {
            export_io_error(e, "Could not restrict temporary export file permissions.")
        })?;
    }

    let exceeded = {
        let mut limited = LimitedWriter {
            inner: pending.as_file_mut(),
            written: 0,
            exceeded: false,
        };
        let result = {
            let mut buffered = io::BufWriter::with_capacity(64 * 1024, &mut limited);
            let res = write_fn(&mut buffered);
            if res.is_ok() {
                buffered
                    .flush()
                    .map_err(|e| export_io_error(e, "Could not finish writing the export file."))?;
            }
            res
        };
        if let Err(err) = result {
            if limited.exceeded {
                return Err(read_failed("The export exceeds the 64 MiB limit."));
            }
            return Err(err);
        }
        limited
            .flush()
            .map_err(|e| export_io_error(e, "Could not finish writing the export file."))?;
        limited.exceeded
    };
    if exceeded {
        return Err(read_failed("The export exceeds the 64 MiB limit."));
    }

    pending
        .as_file()
        .sync_all()
        .map_err(|e| export_io_error(e, "Could not sync the export file."))?;
    let pending_meta = pending
        .as_file()
        .metadata()
        .map_err(|e| export_io_error(e, "Could not verify temporary export file metadata."))?;
    if !pending_meta.is_file() {
        return Err(read_failed(
            "Temporary export file failed privacy verification.",
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        if pending_meta.permissions().mode() & 0o777 != 0o600 || pending_meta.nlink() != 1 {
            return Err(read_failed(
                "Temporary export file failed privacy verification.",
            ));
        }

        let after_parent = fs::symlink_metadata(parent)
            .map_err(|_| read_failed("The export destination folder changed during export."))?;
        if after_parent.dev() != before_parent.dev() || after_parent.ino() != before_parent.ino() {
            return Err(read_failed(
                "The export destination folder changed during export.",
            ));
        }
    }
    #[cfg(not(unix))]
    let _ = before_parent;

    check_destination(path, overwrite)?;
    if overwrite {
        pending
            .persist(path)
            .map_err(|e| export_io_error(e.error, "Could not replace the export file."))?;
    } else {
        pending.persist_noclobber(path).map_err(|error| {
            if error.error.kind() == io::ErrorKind::AlreadyExists {
                file_exists_error()
            } else {
                export_io_error(error.error, "Could not save the export file.")
            }
        })?;
    }

    fs::File::open(parent)
        .and_then(|dir| dir.sync_all())
        .map_err(|error| {
            if error.kind() == io::ErrorKind::StorageFull {
                read_failed("The export file is visible, but the folder could not be synced because the disk is full. The file may be lost after a crash. Free up space and check the file before retrying with a new name.")
            } else {
                read_failed("Could not sync the export destination folder.")
            }
        })?;
    Ok(())
}

fn preview_fields(scope: Scope) -> Vec<&'static str> {
    match scope {
        Scope::Readings => READINGS_COLUMNS.to_vec(),
        Scope::Local => LOCAL_USAGE_COLUMNS.to_vec(),
        Scope::All => {
            let mut fields = READINGS_COLUMNS.to_vec();
            for col in LOCAL_USAGE_COLUMNS {
                if !fields.contains(&col) {
                    fields.push(col);
                }
            }
            fields
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewPeriod<'a> {
    since: Option<&'a str>,
    until: Option<&'a str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewRedactions {
    identifiers_included: bool,
    project_names_included: bool,
    secrets_included: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewOutput<'a> {
    schema_version: u32,
    preview: bool,
    format: Format,
    scope: Scope,
    period: PreviewPeriod<'a>,
    accounts: Vec<String>,
    local_tools: &'a [&'a str],
    fields: Vec<&'static str>,
    destination: Option<&'a str>,
    file_exists: bool,
    profile_count: u32,
    row_count: usize,
    redactions: PreviewRedactions,
    unencrypted_warning: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReceiptOutput<'a> {
    schema_version: u32,
    format: Format,
    scope: Scope,
    profile_count: u32,
    row_count: usize,
    identifiers_included: bool,
    destination: &'a str,
    exported_at: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadingsSelection {
    profile_count: u32,
    identifiers_included: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadingsDocument<'a> {
    schema_version: u32,
    exported_at: &'a str,
    selection: ReadingsSelection,
    records: Table<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalSelection<'a> {
    since: Option<&'a str>,
    until: Option<&'a str>,
    providers: Vec<&'static str>,
    project_names_included: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalDocument<'a> {
    schema_version: u32,
    kind: &'static str,
    exported_at: &'a str,
    selection: LocalSelection<'a>,
    records: Table<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CombinedSelection<'a> {
    profile_count: u32,
    identifiers_included: bool,
    project_names_included: bool,
    since: Option<&'a str>,
    until: Option<&'a str>,
    providers: BTreeSet<&'a str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CombinedDocument<'a> {
    schema_version: u32,
    kind: &'static str,
    exported_at: &'a str,
    selection: CombinedSelection<'a>,
    readings: Table<'a>,
    local_usage: Table<'a>,
}

pub fn command(args: &[String], env: &Env) -> Result<String, CliError> {
    if args.len() == 1 && matches!(args[0].as_str(), "--help" | "-h") {
        return Ok(HELP.to_string());
    }
    let opts = parse_options(args)?;
    if !opts.preview && !opts.yes {
        return Err(CliError::consent(
            "Writing an unencrypted export requires --yes (or pass --preview).",
        ));
    }

    let mut storage = status::open(env)?;
    let now = env.now.unwrap_or_else(jiff::Timestamp::now);
    let exported_at = now.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string();

    let local_filter =
        matches!(opts.scope, Scope::Local | Scope::All).then(|| LocalUsageExportFilter {
            tools: opts.local_tools.iter().map(|s| (*s).to_owned()).collect(),
            since: opts.since.clone(),
            until: opts.until.clone(),
        });
    let combined = storage
        .export_snapshot(
            &opts.profiles,
            &opts.providers,
            matches!(opts.scope, Scope::Readings | Scope::All),
            opts.include_identifiers,
            opts.scope == Scope::All,
            local_filter.as_ref(),
        )
        .map_err(export_error)?;
    let readings = combined.readings;
    let local = combined.local_usage;
    drop(storage);

    let profile_count = readings.profile_count;
    let row_count = match opts.scope {
        Scope::Readings => readings.rows.len(),
        Scope::Local => local.rows.len(),
        Scope::All => readings.rows.len() + local.rows.len(),
    };

    let local_tools: Vec<_> = local
        .rows
        .iter()
        .filter_map(|row| row[0].as_deref())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    if opts.preview {
        let accounts: Vec<_> = combined
            .accounts
            .iter()
            .map(|(provider, number)| format!("{provider} account {number}"))
            .collect();
        let destination = opts.output.as_deref().and_then(|p| p.to_str());
        let file_exists = opts
            .output
            .as_deref()
            .is_some_and(|p| fs::symlink_metadata(p).is_ok());
        if opts.json {
            let preview = PreviewOutput {
                schema_version: SCHEMA_VERSION,
                preview: true,
                format: opts.format,
                scope: opts.scope,
                period: PreviewPeriod {
                    since: opts.since.as_deref(),
                    until: opts.until.as_deref(),
                },
                accounts,
                local_tools: &local_tools,
                fields: preview_fields(opts.scope),
                destination,
                file_exists,
                profile_count,
                row_count,
                redactions: PreviewRedactions {
                    identifiers_included: opts.include_identifiers,
                    project_names_included: false,
                    secrets_included: false,
                },
                unencrypted_warning: true,
            };
            return serde_json::to_string_pretty(&preview)
                .map(|s| format!("{s}\n"))
                .map_err(|_| read_failed("Could not encode export preview."));
        }
        let target = destination.unwrap_or("(no destination specified)");
        let since = opts.since.as_deref().unwrap_or("all");
        let until = opts.until.as_deref().unwrap_or("all");
        let fields = preview_fields(opts.scope).join(", ");
        let mut selection = String::new();
        if !accounts.is_empty() {
            selection.push_str(&format!(" — readings: {}", accounts.join(", ")));
        }
        if !local_tools.is_empty() {
            selection.push_str(&format!(" — local tools: {}", local_tools.join(", ")));
        }
        return Ok(format!(
            "Preview: {row_count} rows across {profile_count} profiles -> {target} (unencrypted, fileExists={file_exists}){selection}\n\
             Period: {since}..{until}\n\
             Fields: {fields}\n\
             Redactions: identifiers_included={}, project_names_included=false, secrets_included=false\n",
            opts.include_identifiers
        ));
    }

    let output = opts
        .output
        .as_deref()
        .ok_or_else(|| CliError::usage("--output <PATH> is required."))?;
    let destination = output
        .to_str()
        .ok_or_else(|| CliError::usage("--output must be valid UTF-8."))?;

    if opts.format == Format::Csv {
        match opts.scope {
            Scope::Readings => ensure_safe_csv(&readings.rows, true)?,
            Scope::Local => ensure_safe_csv(&local.rows, false)?,
            Scope::All => {
                return Err(CliError::usage(
                    "--scope all is supported only with --format json.",
                ));
            }
        }
    }

    write_atomic_private(output, opts.overwrite, |writer| {
        let mut writer = writer;
        let result = match (opts.scope, opts.format) {
            (Scope::Readings, Format::Csv) => write_csv(
                &mut writer,
                &Table {
                    columns: readings.columns,
                    rows: &readings.rows,
                },
            ),
            (Scope::Local, Format::Csv) => write_csv(
                &mut writer,
                &Table {
                    columns: local.columns,
                    rows: &local.rows,
                },
            ),
            (Scope::Readings, Format::Json) => serde_json::to_writer(
                &mut writer,
                &ReadingsDocument {
                    schema_version: SCHEMA_VERSION,
                    exported_at: &exported_at,
                    selection: ReadingsSelection {
                        profile_count,
                        identifiers_included: opts.include_identifiers,
                    },
                    records: Table {
                        columns: readings.columns,
                        rows: &readings.rows,
                    },
                },
            )
            .map_err(io::Error::from),
            (Scope::Local, Format::Json) => serde_json::to_writer(
                &mut writer,
                &LocalDocument {
                    schema_version: SCHEMA_VERSION,
                    kind: "local_usage",
                    exported_at: &exported_at,
                    selection: LocalSelection {
                        since: opts.since.as_deref(),
                        until: opts.until.as_deref(),
                        providers: opts.providers.iter().copied().collect(),
                        project_names_included: false,
                    },
                    records: Table {
                        columns: local.columns,
                        rows: &local.rows,
                    },
                },
            )
            .map_err(io::Error::from),
            (Scope::All, Format::Json) => serde_json::to_writer(
                &mut writer,
                &CombinedDocument {
                    schema_version: SCHEMA_VERSION,
                    kind: "combined",
                    exported_at: &exported_at,
                    selection: CombinedSelection {
                        profile_count,
                        identifiers_included: opts.include_identifiers,
                        project_names_included: false,
                        since: opts.since.as_deref(),
                        until: opts.until.as_deref(),
                        providers: combined
                            .accounts
                            .iter()
                            .map(|(provider, _)| provider.as_str())
                            .chain(local_tools.iter().map(|&tool| {
                                status::parse_provider(tool).map_or(tool, |(provider, _)| provider)
                            }))
                            .collect(),
                    },
                    readings: Table {
                        columns: readings.columns,
                        rows: &readings.rows,
                    },
                    local_usage: Table {
                        columns: local.columns,
                        rows: &local.rows,
                    },
                },
            )
            .map_err(io::Error::from),
            (Scope::All, Format::Csv) => unreachable!("rejected during argument parsing"),
        };
        result.map_err(|e| export_io_error(e, "Could not encode export output."))
    })?;

    if opts.json {
        let receipt = ReceiptOutput {
            schema_version: SCHEMA_VERSION,
            format: opts.format,
            scope: opts.scope,
            profile_count,
            row_count,
            identifiers_included: opts.include_identifiers,
            destination,
            exported_at: &exported_at,
        };
        return serde_json::to_string_pretty(&receipt)
            .map(|s| format!("{s}\n"))
            .map_err(|_| read_failed("Could not encode export receipt."));
    }
    Ok(format!(
        "Exported {row_count} rows to {destination} (unencrypted).\n"
    ))
}
