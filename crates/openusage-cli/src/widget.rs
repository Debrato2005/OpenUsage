//! `openusage widget` feeds bar widgets (Waybar, KDE Command Output, GNOME Executor or Argos).
//! It shows the same limit as the tray icon and follows the tray's chosen order, hidden limits
//! and icon. It reads saved data only, like `status`.
use crate::status::{
    Status, SurfaceOptions, Window, display_percent, open, pace_details, pace_state_label,
    parse_surface_options, snapshot,
};
use crate::{CliError, Env};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read};

const MAX_TRAY_BYTES: usize = 16 * 1024;

pub const HELP: &str = "Usage: openusage widget [--waybar] [options]

Prints the limit the tray icon shows, for a bar widget. Without scope flags, it
follows the tray choices made in the desktop app: order, hidden limits and the
icon's limit. Explicit scope flags create an independent instance without
editing tray.v1.json. It reads saved data only and never uses the network.

Options:
  --waybar                       Print Waybar JSON: text, tooltip, class and percentage.
  --profile <UUID>               Limit to matching active profile(s).
  --provider <PROVIDER>          Limit to matching provider(s).
  --limit <KEY>                  Limit to <profileId>/<limitId>/<primary|secondary>.
  --direction <remaining|used>   Show remaining (default) or used percentages.
  --pace-state <show|hide>       Show (default) or hide pace state text.
  --pace-mark <show|hide>        Show (default) or hide the even-pace mark.
  --pace-projection <show|hide>  Show (default) or hide the reset projection.
  --help                         Show this help.

Waybar (~/.config/waybar/config):
  \"custom/openusage\": { \"exec\": \"openusage widget --waybar\",
    \"return-type\": \"json\", \"interval\": 60 }
KDE Plasma: add the Command Output widget and run 'openusage widget'.
GNOME: with the Executor extension, run 'openusage widget' every 60 s.
";

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct TrayChoices {
    order: Vec<String>,
    hidden: Vec<String>,
    icon: Option<String>,
}

#[derive(Serialize)]
struct Waybar {
    text: String,
    tooltip: String,
    class: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    percentage: Option<u8>,
}

struct Limit<'a> {
    key: String,
    label: &'a str,
    connection: Option<&'static str>,
    window: Option<&'a Window>,
    mark: Option<&'static str>,
}

fn choices_error(waybar: bool) -> CliError {
    let message = if waybar {
        serde_json::to_string(&Waybar {
            text: "—".into(),
            tooltip: "OpenUsage tray choices unavailable".into(),
            class: "unavailable",
            percentage: None,
        })
        .unwrap_or_default()
    } else {
        "OpenUsage tray choices unavailable".into()
    };
    CliError {
        code: "read_failed",
        exit: 10,
        message,
    }
}

fn choices(env: &Env, waybar: bool) -> Result<TrayChoices, CliError> {
    let Some(path) = env.tray.as_deref() else {
        return Ok(TrayChoices::default());
    };
    let fail = || choices_error(waybar);
    let before = match fs::symlink_metadata(path) {
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(TrayChoices::default()),
        Err(_) => return Err(fail()),
        Ok(meta) => meta,
    };
    if !before.is_file() || before.file_type().is_symlink() || before.len() > MAX_TRAY_BYTES as u64
    {
        return Err(fail());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if before.mode() & 0o077 != 0 {
            return Err(fail());
        }
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // O_NOFOLLOW | O_NONBLOCK on Linux x86_64.
        options.custom_flags(0o400000 | 0o4000);
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // O_NOFOLLOW | O_NONBLOCK on Linux aarch64.
        options.custom_flags(0o100000 | 0o4000);
    }
    let mut file = options.open(path).map_err(|_| fail())?;
    let after = file.metadata().map_err(|_| fail())?;
    if !after.is_file() || after.len() > MAX_TRAY_BYTES as u64 {
        return Err(fail());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if after.dev() != before.dev() || after.ino() != before.ino() || after.mode() & 0o077 != 0 {
            return Err(fail());
        }
    }
    let mut bytes = Vec::new();
    (&mut file)
        .take((MAX_TRAY_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| fail())?;
    if bytes.len() > MAX_TRAY_BYTES {
        return Err(fail());
    }
    serde_json::from_slice(&bytes).map_err(|_| fail())
}

fn short(duration: Option<u64>) -> String {
    match duration {
        Some(m) if m % 1440 == 0 => format!("{}d", m / 1440),
        Some(m) if m % 60 == 0 => format!("{}h", m / 60),
        Some(m) => format!("{m}m"),
        None => "quota".into(),
    }
}

fn connection_label(state: &str) -> Option<&'static str> {
    match state {
        "authentication_required" => Some("Authentication required"),
        "unauthorized" => Some("Unauthorized"),
        "offline" => Some("Offline"),
        "unsupported" => Some("Unsupported"),
        "error" => Some("Error"),
        _ => None,
    }
}

fn limits<'a>(status: &'a Status, choices: &TrayChoices, scoped: bool) -> Vec<Limit<'a>> {
    let mut all = Vec::new();
    for profile in &status.profiles {
        let connection = connection_label(profile.connection_state);
        if profile.quota.windows.is_empty() {
            all.push(Limit {
                key: format!("{}//", profile.id),
                label: &profile.label,
                connection,
                window: None,
                mark: Some("Not available"),
            });
            continue;
        }
        let freshness = match profile.quota.state {
            "stale" => Some("Stale"),
            "unknown" => Some("Freshness unknown"),
            _ => None,
        };
        let legacy_gap = profile
            .quota
            .audit
            .as_ref()
            .is_some_and(|audit| audit.reading_status().is_none());
        let evidence = legacy_gap.then_some("No reading record");
        for window in &profile.quota.windows {
            // A passed reset deadline takes precedence over freshness and evidence marks.
            let mark = if window.reset_state == "due" {
                Some("Reset time passed")
            } else {
                freshness.or(evidence)
            };
            all.push(Limit {
                key: format!("{}/{}/{}", profile.id, window.limit_id, window.role),
                label: &profile.label,
                connection,
                window: Some(window),
                mark,
            });
        }
    }
    if scoped {
        return all;
    }
    let position = |key: &str| {
        choices
            .order
            .iter()
            .position(|k| k == key)
            .unwrap_or(usize::MAX)
    };
    let mut visible: Vec<_> = all
        .into_iter()
        .filter(|l| !choices.hidden.contains(&l.key))
        .enumerate()
        .collect();
    visible.sort_by_key(|(index, limit)| (position(&limit.key), *index));
    visible.into_iter().map(|(_, limit)| limit).collect()
}

fn line(limit: &Limit, options: &SurfaceOptions) -> String {
    match limit.window {
        Some(w) => {
            let mut parts = vec![format!(
                "{} {} {}%",
                limit.label,
                short(w.duration_mins),
                display_percent(w, options.direction)
            )];
            if let Some(mark) = limit.mark {
                parts.push(mark.into());
            } else if let Some(details) = pace_details(&w.pace, options) {
                parts.push(details);
            }
            if let Some(connection) = limit.connection {
                parts.push(connection.into());
            }
            parts.join(" ")
        }
        None => {
            let mut parts = vec![limit.label.to_string(), "Not available".into()];
            if let Some(connection) = limit.connection {
                parts.push(connection.into());
            }
            parts.join(" ")
        }
    }
}

pub fn command(args: &[String], env: &Env) -> Result<String, CliError> {
    if args.iter().any(|a| a == "--help" || a == "-h") {
        return Ok(HELP.to_string());
    }
    let options = parse_surface_options(args, false, true)?;
    let now = env.now.unwrap_or_else(jiff::Timestamp::now);
    let status = match open(env).and_then(|storage| snapshot(&storage, now, &options)) {
        Ok(status) => status,
        // A bar keeps one short state and stays visible.
        Err(error) if options.waybar => {
            let text = if error.code == "no_workspace" {
                "OpenUsage no data"
            } else {
                "OpenUsage locked"
            };
            return Ok(format!(
                "{}\n",
                serde_json::to_string(&Waybar {
                    text: "—".into(),
                    tooltip: text.into(),
                    class: "unavailable",
                    percentage: None
                })
                .unwrap_or_default()
            ));
        }
        Err(error) if error.code == "locked" => {
            return Err(CliError {
                message: "OpenUsage locked".into(),
                ..error
            });
        }
        Err(error) if error.code == "no_workspace" => {
            return Err(CliError {
                message: "OpenUsage no data".into(),
                ..error
            });
        }
        Err(error) => return Err(error),
    };
    let scoped = options.has_scope();
    let choices = if scoped {
        TrayChoices::default()
    } else {
        choices(env, options.waybar)?
    };
    let visible = limits(&status, &choices, scoped);
    let shown = match choices.icon.as_deref() {
        Some(key) if !scoped && key != "tightest" => visible.iter().find(|l| l.key == key),
        _ => visible
            .iter()
            .filter(|l| l.window.is_some())
            .min_by_key(|l| l.window.map(|w| w.remaining_percent))
            .or_else(|| visible.first()),
    };
    if !options.waybar {
        return Ok(format!(
            "{}\n",
            shown
                .map(|l| line(l, &options))
                .unwrap_or_else(|| "OpenUsage no data".into())
        ));
    }
    let percentage = shown.and_then(|l| l.window.map(|w| display_percent(w, options.direction)));
    // Low thresholds always evaluate remaining quota (OU-FLEET-003).
    let class = match shown {
        Some(l) if l.window.is_some() && l.mark.is_some() => "marked",
        Some(l) => match l.window.map(|w| w.remaining_percent) {
            Some(r) if r >= 50 => "plenty",
            Some(r) if r >= 20 => "low",
            Some(_) => "critical",
            None => "unavailable",
        },
        None => "empty",
    };
    let text = match (shown, percentage) {
        (Some(l), Some(pct)) => {
            let state = (l.mark.is_none() && options.show_pace_state)
                .then(|| l.window.and_then(|w| pace_state_label(w.pace.state)))
                .flatten();
            match state {
                Some(label) => format!("{pct}% {label}"),
                None => format!("{pct}%"),
            }
        }
        _ => "—".into(),
    };
    let tooltip = if visible.is_empty() {
        "No limits to show".to_string()
    } else {
        visible
            .iter()
            .map(|l| line(l, &options))
            .collect::<Vec<_>>()
            .join("\n")
    };
    Ok(format!(
        "{}\n",
        serde_json::to_string(&Waybar {
            text,
            tooltip,
            class,
            percentage,
        })
        .unwrap_or_default()
    ))
}
