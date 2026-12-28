//! Preview and atomic save for local-usage CSV/JSON exports (OU-UI-011, OU-DATA-027,
//! OU-PROJ-003, OU-SEC-018). Shares the 14-column schema with `openusage export --scope local`.

use crate::{
    Request, WorkspaceService, arguments, backup,
    readings_export::{
        ExportFormat, MAX_EXPORT_BYTES, PublishedExport, Records, csv_table, io_error,
        limited_write, unsafe_spreadsheet_text,
    },
    restore,
    workspace::{CommandError, prepare_directory},
};
use openusage_storage::{LOCAL_USAGE_COLUMNS, LocalUsageExportFilter};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, Write},
    path::Path,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExportLocalUsageArgs {
    format: ExportFormat,
    #[serde(default)]
    since: Option<String>,
    #[serde(default)]
    until: Option<String>,
    #[serde(default)]
    file_name: Option<String>,
    #[serde(default)]
    preview_only: bool,
    #[serde(default)]
    overwrite: bool,
    confirmed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalUsagePeriod {
    since: Option<String>,
    until: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalUsageRedactions {
    project_names_included: bool,
    paths_included: bool,
    secrets_included: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalUsageSelection<'a> {
    since: Option<&'a str>,
    until: Option<&'a str>,
    providers: [&'static str; 0],
    project_names_included: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalUsageDocument<'a> {
    schema_version: u32,
    kind: &'static str,
    exported_at: &'a str,
    selection: LocalUsageSelection<'a>,
    records: Records<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalUsagePreview {
    preview: bool,
    file_name: String,
    directory: String,
    format: ExportFormat,
    period: LocalUsagePeriod,
    fields: &'static [&'static str],
    file_exists: bool,
    row_count: usize,
    redactions: LocalUsageRedactions,
    unencrypted_warning: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalUsageReceipt {
    file_name: String,
    directory: String,
    format: ExportFormat,
    row_count: usize,
    exported_at: String,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum LocalUsageOutput {
    Preview(LocalUsagePreview),
    Saved(LocalUsageReceipt),
}

fn validate_local_file_name(name: &str, format: ExportFormat) -> Result<String, CommandError> {
    let ext = format!(".{}", format.extension());
    if name.is_empty()
        || name.len() > 128
        || name == "."
        || name == ".."
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || name.chars().any(char::is_control)
        || !name.ends_with(&ext)
    {
        return Err(CommandError::InvalidArguments);
    }
    let mut components = Path::new(name).components();
    if !matches!(
        (components.next(), components.next()),
        (Some(std::path::Component::Normal(_)), None)
    ) {
        return Err(CommandError::InvalidArguments);
    }
    Ok(name.to_owned())
}

fn check_local_destination(destination: &Path, overwrite: bool) -> Result<(), CommandError> {
    match fs::symlink_metadata(destination) {
        Ok(meta) => {
            if meta.file_type().is_symlink() || !meta.is_file() {
                return Err(CommandError::ExportUnavailable);
            }
            if !overwrite {
                return Err(CommandError::ExportFileExists);
            }
            Ok(())
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(CommandError::ExportUnavailable),
    }
}

fn publish_named(
    directory: &Path,
    file_name: &str,
    overwrite: bool,
    limit: u64,
    operation: impl FnOnce(&mut dyn Write) -> Result<(), CommandError> + Send,
) -> Result<PublishedExport, CommandError> {
    prepare_directory(directory).map_err(|_| CommandError::ExportUnavailable)?;
    let directory_name = directory
        .to_str()
        .ok_or(CommandError::ExportUnavailable)?
        .to_owned();
    let destination = directory.join(file_name);
    check_local_destination(&destination, overwrite)?;
    let original_directory =
        fs::metadata(directory).map_err(|_| CommandError::ExportUnavailable)?;
    #[cfg(unix)]
    let held_directory = fs::File::open(directory).map_err(|_| CommandError::ExportUnavailable)?;
    if backup::available_space(directory).map_err(|_| CommandError::ExportUnavailable)?
        < limit.min(MAX_EXPORT_BYTES)
    {
        return Err(CommandError::InsufficientSpace);
    }
    let pending = tempfile::Builder::new()
        .prefix(".openusage-local-usage-")
        .rand_bytes(16)
        .suffix(".pending")
        .tempfile_in(directory)
        .map_err(|_| CommandError::ExportUnavailable)?;
    let (mut pending, byte_count, ()) = limited_write(pending, limit, operation)?;
    pending
        .as_file()
        .sync_all()
        .map_err(|_| CommandError::ExportUnavailable)?;
    backup::require_private_file(pending.as_file()).map_err(|_| CommandError::ExportUnavailable)?;
    prepare_directory(directory).map_err(|_| CommandError::ExportUnavailable)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let current = fs::metadata(directory).map_err(|_| CommandError::ExportUnavailable)?;
        let held = held_directory
            .metadata()
            .map_err(|_| CommandError::ExportUnavailable)?;
        if current.dev() != original_directory.dev()
            || current.ino() != original_directory.ino()
            || held.dev() != original_directory.dev()
            || held.ino() != original_directory.ino()
        {
            return Err(CommandError::ExportUnavailable);
        }
    }
    #[cfg(not(unix))]
    let _ = &original_directory;
    check_local_destination(&destination, overwrite)?;
    if overwrite {
        pending
            .persist(&destination)
            .map_err(|_| CommandError::ExportUnavailable)?;
        backup::sync_directory(directory).map_err(|_| CommandError::ExportUnavailable)?;
    } else {
        if backup::publish_noclobber(pending.path(), &destination).is_err() {
            if fs::symlink_metadata(&destination)
                .is_ok_and(|m| m.is_file() && !m.file_type().is_symlink())
            {
                return Err(CommandError::ExportFileExists);
            }
            return Err(CommandError::ExportUnavailable);
        }
        pending.disable_cleanup(true);
        if backup::sync_directory(directory).is_err() {
            let _ = fs::remove_file(&destination);
            let _ = backup::sync_directory(directory);
            return Err(CommandError::ExportUnavailable);
        }
    }
    Ok(PublishedExport {
        file_name: file_name.to_owned(),
        directory: directory_name,
        byte_count,
    })
}

pub fn export_local_usage(
    request: Request<'_>,
    service: &WorkspaceService,
    directory: &Path,
) -> Result<LocalUsageOutput, CommandError> {
    let args: ExportLocalUsageArgs = arguments(&request)?;
    if (!args.preview_only && !args.confirmed) || (args.preview_only && args.overwrite) {
        return Err(CommandError::InvalidArguments);
    }
    let filter = LocalUsageExportFilter {
        tools: BTreeSet::new(),
        since: args.since,
        until: args.until,
    };
    filter
        .validate()
        .map_err(|_| CommandError::InvalidArguments)?;
    let exported_at =
        restore::timestamp(std::time::SystemTime::now()).ok_or(CommandError::ExportUnavailable)?;
    let file_name = match args.file_name.as_deref() {
        Some(name) => validate_local_file_name(name, args.format)?,
        None => format!(
            "openusage-local-usage-{}.{}",
            exported_at.replace([':', '.'], "-"),
            args.format.extension()
        ),
    };
    let data = service.access(|workspace| workspace.local_usage_export(&filter))?;
    if args.preview_only {
        let directory_name = directory
            .to_str()
            .ok_or(CommandError::ExportUnavailable)?
            .to_owned();
        let file_exists = fs::symlink_metadata(directory.join(&file_name)).is_ok();
        return Ok(LocalUsageOutput::Preview(LocalUsagePreview {
            preview: true,
            file_name,
            directory: directory_name,
            format: args.format,
            period: LocalUsagePeriod {
                since: filter.since,
                until: filter.until,
            },
            fields: &LOCAL_USAGE_COLUMNS,
            file_exists,
            row_count: data.rows.len(),
            redactions: LocalUsageRedactions {
                project_names_included: false,
                paths_included: false,
                secrets_included: false,
            },
            unencrypted_warning: true,
        }));
    }
    if args.format == ExportFormat::Csv
        && data.rows.iter().any(|row| {
            row.iter()
                .any(|value| value.as_ref().is_some_and(|v| unsafe_spreadsheet_text(v)))
        })
    {
        return Err(CommandError::ExportUnsafeText);
    }
    let row_count = data.rows.len();
    let saved = publish_named(
        directory,
        &file_name,
        args.overwrite,
        MAX_EXPORT_BYTES,
        |writer| {
            match args.format {
                ExportFormat::Csv => csv_table(writer, data.columns, &data.rows),
                ExportFormat::Json => serde_json::to_writer(
                    writer,
                    &LocalUsageDocument {
                        schema_version: 2,
                        kind: "local_usage",
                        exported_at: &exported_at,
                        selection: LocalUsageSelection {
                            since: filter.since.as_deref(),
                            until: filter.until.as_deref(),
                            providers: [],
                            project_names_included: false,
                        },
                        records: Records {
                            columns: data.columns,
                            rows: &data.rows,
                        },
                    },
                )
                .map_err(io::Error::other),
            }
            .map_err(io_error)
        },
    )?;
    Ok(LocalUsageOutput::Saved(LocalUsageReceipt {
        file_name: saved.file_name,
        directory: saved.directory,
        format: args.format,
        row_count,
        exported_at,
    }))
}
