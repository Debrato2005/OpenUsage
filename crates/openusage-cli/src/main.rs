//! The openusage command (SRS Section 11A). People, scripts and agents get the same data (OU-DES-012).
//! Each failure has one line of text, a stable code and a documented exit code (OU-CLI-005).

mod app;
mod board;
mod capture;
mod doctor;
mod export;
mod local_status;
mod mcp;
mod metrics;
mod report;
mod status;
mod uninstall;
mod widget;

use openusage_keys::{DatabaseKey, KeyVault, VaultError};
use serde::Serialize;
use std::io::{IsTerminal, Write};
use std::path::PathBuf;
use std::process::ExitCode;

pub const SCHEMA_VERSION: u32 = 2;

/// A failure with a stable code. JSON mode returns the same code as JSON.
#[derive(Debug, PartialEq, Eq)]
pub struct CliError {
    pub code: &'static str,
    pub exit: u8,
    pub message: String,
}
impl CliError {
    pub fn usage(message: impl Into<String>) -> Self {
        Self {
            code: "usage",
            exit: 2,
            message: message.into(),
        }
    }
    pub fn consent(message: impl Into<String>) -> Self {
        Self {
            code: "consent_required",
            exit: 3,
            message: message.into(),
        }
    }
    pub fn ccusage(message: impl Into<String>) -> Self {
        Self {
            code: "ccusage_unavailable",
            exit: 4,
            message: message.into(),
        }
    }
    pub fn scan(message: impl Into<String>) -> Self {
        Self {
            code: "scan_failed",
            exit: 5,
            message: message.into(),
        }
    }
    pub fn app(message: impl Into<String>) -> Self {
        Self {
            code: "app_unavailable",
            exit: 6,
            message: message.into(),
        }
    }
}

/// What a command needs from the machine. Tests replace each part.
pub struct Env {
    /// The home whose known log folders `report` detects.
    pub home: Option<PathBuf>,
    pub ccusage: PathBuf,
    pub ccusage_digest: Option<String>,
    pub desktop: PathBuf,
    /// True when a person can answer the consent prompt.
    pub interactive: bool,
    /// The date that ends the report. None uses today in the report zone.
    pub today: Option<jiff::civil::Date>,
    pub time_zone: String,
    /// The desktop workspace folder that holds the encrypted database.
    pub workspace: Option<PathBuf>,
    /// The desktop app's tray choices, which `widget` follows.
    pub tray: Option<PathBuf>,
    /// Loads the database key from the OS credential store. It never prompts.
    pub key: Box<dyn Fn() -> Result<Option<DatabaseKey>, VaultError>>,
    /// The time that sets freshness and today. None uses the clock.
    pub now: Option<jiff::Timestamp>,
    /// Serializes local leaderboard mutation. Tests never use the real credential store.
    pub board_guard:
        Box<dyn Fn() -> Result<openusage_keys::BoardGuard, openusage_keys::BoardGuardError>>,
}
impl Env {
    fn from_system() -> Self {
        let dir = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent().map(PathBuf::from))
            .unwrap_or_default();
        let mut ccusage = dir.join(openusage_locallogs::BINARY_NAME);
        let mut desktop = dir.join(if cfg!(windows) {
            "openusage-desktop.exe"
        } else {
            "openusage-desktop"
        });
        // A development build can name its binaries. The pinned digest still applies to ccusage.
        if cfg!(debug_assertions) {
            if let Some(path) = std::env::var_os("OPENUSAGE_CCUSAGE") {
                ccusage = path.into();
            }
            if let Some(path) = std::env::var_os("OPENUSAGE_DESKTOP") {
                desktop = path.into();
            }
        }
        let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
            .map(PathBuf::from)
            .filter(|home| home.is_absolute());
        let time_zone = jiff::tz::TimeZone::system()
            .iana_name()
            .map(str::to_string)
            .unwrap_or_else(|| "UTC".into());
        // The folder that Tauri gives app.openusage.desktop for its local data.
        let data = if cfg!(target_os = "macos") {
            home.as_ref()
                .map(|home| home.join("Library/Application Support"))
        } else if cfg!(windows) {
            std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
        } else {
            std::env::var_os("XDG_DATA_HOME")
                .map(PathBuf::from)
                .filter(|path| path.is_absolute())
                .or_else(|| home.as_ref().map(|home| home.join(".local/share")))
        };
        // The folder that Tauri gives app.openusage.desktop for its configuration.
        let config = if cfg!(target_os = "macos") {
            data.clone()
        } else if cfg!(windows) {
            std::env::var_os("APPDATA").map(PathBuf::from)
        } else {
            std::env::var_os("XDG_CONFIG_HOME")
                .map(PathBuf::from)
                .filter(|path| path.is_absolute())
                .or_else(|| home.as_ref().map(|home| home.join(".config")))
        };
        let now = if cfg!(feature = "native-test") {
            std::env::var("OPENUSAGE_NATIVE_CLOCK")
                .ok()
                .and_then(|value| value.parse::<jiff::Timestamp>().ok())
        } else {
            None
        };
        Self {
            tray: config.map(|config| config.join("app.openusage.desktop").join("tray.v1.json")),
            workspace: data.map(|data| data.join("app.openusage.desktop").join("workspace")),
            key: Box::new(|| openusage_keys::OsVault::new()?.load()),
            now,
            board_guard: Box::new(board::acquire_guard),
            home,
            ccusage,
            ccusage_digest: openusage_locallogs::pinned_sha256_here().map(str::to_string),
            desktop,
            interactive: std::io::stdin().is_terminal() && std::io::stderr().is_terminal(),
            today: None,
            time_zone,
        }
    }
}

const HELP: &str =
    "OpenUsage shows what you used and what you have left across your AI coding tools.

Usage: openusage [command] [options]

Commands:
  status       Saved quotas and today's local usage. This is the default
  statusline   One line for tmux and shell prompts
  widget       The tray's limit for Waybar, KDE and GNOME bars
  capabilities Provider and adapter capability record
  report       Local log totals for this device, with no database
  capture      Opt-in rate-limit capture from a tool's own output
  board        Join, preview, sync, or leave the leaderboard
  export       Export saved readings or local usage as CSV or JSON
  mcp          Read-only stdio MCP server (desktop-only grants, disabled by default)
  doctor       Check this machine and print each fix
  app          Open the desktop app

Run 'openusage <command> --help' for the options of one command.

Options:
  --version, -V  Show the version
  --help, -h     Show this help

Exit codes:
  0  Success
  1  doctor found a problem
  2  usage: an unknown command or option
  3  consent_required: report needs your consent, or --yes
  4  ccusage_unavailable: the pinned ccusage is missing or changed
  5  scan_failed: a ccusage run failed
  6  app_unavailable: the desktop app cannot start here
  7  locked: the workspace is locked, or uses an app password
  8  no_workspace: no saved data on this device
  9  unsupported_schema: open the desktop app once to update the data
  10 read_failed: the saved data could not be read
  11 board_incomplete_data: saved local usage cannot form exact upload rows
  12 board_invalid_data: saved local usage violates the upload contract
  13 board_too_large: the upload exceeds service limits
  14 board_unconfigured: this build has no leaderboard configuration
  15 board_credential: the saved enrollment or OS store is unavailable
  16 board_busy: another leaderboard command holds the lock
  17 board_remote: authorization or a service request failed
  18 board_partial: the service changed but local cleanup or saving failed
  19 file_exists: the export destination already exists (use --overwrite)
  20 export_unsafe_text: CSV text begins with a spreadsheet formula prefix
";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorBody<'a> {
    schema_version: u32,
    error: ErrorFields<'a>,
}
#[derive(Serialize)]
struct ErrorFields<'a> {
    code: &'a str,
    message: &'a str,
}

/// Runs one command and returns its text or JSON output.
pub fn run(
    args: &[String],
    env: &Env,
    input: &mut dyn std::io::BufRead,
    prompt: &mut dyn Write,
) -> (Result<String, CliError>, bool) {
    let json = args.iter().any(|a| a == "--json");
    let result = match args.first().map(String::as_str) {
        Some("--help" | "-h" | "help") => Ok(HELP.to_string()),
        Some("--version" | "-V") => version(&args[1..]),
        None => status::status(args, env),
        Some(first)
            if first.starts_with('-') && !matches!(first, "--help" | "-h" | "--version" | "-V") =>
        {
            status::status(args, env)
        }
        Some("status") => status::status(&args[1..], env),
        Some("statusline") => status::statusline(&args[1..], env),
        Some("widget") => widget::command(&args[1..], env),
        Some("capabilities") => capabilities(&args[1..]),
        Some("report") => report::command(&args[1..], env, input, prompt),
        Some("capture") => capture::command(&args[1..], env, input),
        Some("uninstall") => uninstall::command(&args[1..], env),
        Some("doctor") => doctor::command(&args[1..], env),
        Some("board") => board::command(&args[1..], env, input, prompt),
        Some("export") => export::command(&args[1..], env),
        Some("mcp") => mcp::command(&args[1..], env, input, &mut std::io::stdout()),
        Some("app") => app::command(&args[1..], env),
        Some(other) => Err(CliError::usage(format!(
            "Unknown command '{other}'. Run 'openusage --help'."
        ))),
    };
    (result, json)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let env = Env::from_system();
    let stdin = std::io::stdin();
    let (result, json) = run(&args, &env, &mut stdin.lock(), &mut std::io::stderr());
    // Prompts and panel bars read standard output, so state lines stay there.
    let line = matches!(
        args.first().map(String::as_str),
        Some("statusline" | "widget")
    );
    match result {
        Ok(output) => {
            print!("{output}");
            ExitCode::SUCCESS
        }
        Err(error) if error.code == "chained_exit" => {
            print!("{}", error.message);
            ExitCode::from(error.exit)
        }
        Err(error) if json => {
            let body = ErrorBody {
                schema_version: SCHEMA_VERSION,
                error: ErrorFields {
                    code: error.code,
                    message: &error.message,
                },
            };
            println!("{}", serde_json::to_string(&body).unwrap_or_default());
            ExitCode::from(error.exit)
        }
        Err(error) if line && error.code != "usage" => {
            println!("{}", error.message);
            ExitCode::from(error.exit)
        }
        Err(error) => {
            let _ = writeln!(
                std::io::stderr(),
                "openusage: {} ({})",
                error.message,
                error.code
            );
            ExitCode::from(error.exit)
        }
    }
}

/// Groups digits in threes, such as 14,950.
pub fn grouped(value: u128) -> String {
    let digits = value.to_string();
    let mut out = String::new();
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

/// Rounds millionths of a dollar to cents for text. JSON keeps every digit.
pub fn dollars(micros: u128) -> String {
    let cents = (micros + 5_000) / 10_000;
    format!("${}.{:02}", grouped(cents / 100), cents % 100)
}

/// Prints the canonical capability record without reading any home folder or writing files.
fn capabilities(args: &[String]) -> Result<String, CliError> {
    known_options(args, &["--json"])?;
    let record = openusage_locallogs::capabilities::capability_record();
    let json = serde_json::to_string_pretty(&record)
        .map_err(|_| CliError::usage("Could not encode capability record."))?;
    Ok(format!("{json}\n"))
}

/// Prints the package version from build metadata without reading local state.
fn version(args: &[String]) -> Result<String, CliError> {
    known_options(args, &[])?;
    Ok(format!("openusage {}\n", env!("CARGO_PKG_VERSION")))
}

/// Returns an error for any option that a command does not know.
pub fn known_options(args: &[String], known: &[&str]) -> Result<(), CliError> {
    match args.iter().find(|a| !known.contains(&a.as_str())) {
        Some(other) => Err(CliError::usage(format!("Unknown option '{other}'."))),
        None => Ok(()),
    }
}

#[cfg(test)]
impl Env {
    /// An environment that reads nothing real: no home, no workspace and no key store.
    pub fn for_tests() -> Self {
        Self {
            home: None,
            ccusage: PathBuf::from("/nonexistent/openusage-ccusage"),
            ccusage_digest: None,
            desktop: PathBuf::from("/nonexistent/openusage-desktop"),
            interactive: false,
            today: None,
            time_zone: "UTC".into(),
            workspace: None,
            tray: None,
            key: Box::new(|| Err(VaultError::Unavailable)),
            now: None,
            board_guard: Box::new(|| Err(openusage_keys::BoardGuardError::Unavailable)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_and_unknown_input() {
        assert_eq!(grouped(0), "0");
        assert_eq!(grouped(14_950), "14,950");
        assert_eq!(grouped(1_234_567_890), "1,234,567,890");
        assert_eq!(dollars(108_525), "$0.11");
        assert_eq!(dollars(1_234_565_000), "$1,234.57");
        let env = Env::for_tests();
        let (result, json) = run(
            &["nope".into(), "--json".into()],
            &env,
            &mut std::io::empty(),
            &mut std::io::sink(),
        );
        assert!(json);
        assert_eq!(result.unwrap_err().code, "usage");
        let help = run(
            &["--help".into()],
            &env,
            &mut std::io::empty(),
            &mut std::io::sink(),
        );
        assert!(help.0.unwrap().contains("Exit codes:"));
        // With no workspace, the default command reports no_workspace with exit code 8.
        let status = run(&[], &env, &mut std::io::empty(), &mut std::io::sink());
        assert_eq!(status.0.unwrap_err().exit, 8);
    }
}
