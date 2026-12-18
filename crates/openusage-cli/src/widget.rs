//! `openusage widget` feeds bar widgets (Waybar, KDE Command Output, GNOME Executor or Argos).
//! It shows the same limit as the tray icon and follows the tray's chosen order, hidden limits
//! and icon. It reads saved data only, like `status`.
use crate::status::{Status, Window, open, snapshot};
use crate::{CliError, Env, known_options};
use serde::{Deserialize, Serialize};

pub const HELP: &str = "Usage: openusage widget [--waybar]

Prints the limit the tray icon shows, for a bar widget. It follows the tray
choices made in the desktop app: order, hidden limits and the icon's limit.
It reads saved data only and never uses the network.

Options:
  --waybar  Print Waybar JSON: text, tooltip, class and percentage.
  --help    Show this help.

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
    window: Option<&'a Window>,
    marked: bool,
}

fn choices(env: &Env) -> TrayChoices {
    let Some(path) = env.tray.as_deref() else {
        return TrayChoices::default();
    };
    std::fs::read(path)
        .ok()
        .filter(|bytes| bytes.len() <= 16 * 1024)
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn short(duration: Option<u64>) -> String {
    match duration {
        Some(m) if m % 1440 == 0 => format!("{}d", m / 1440),
        Some(m) if m % 60 == 0 => format!("{}h", m / 60),
        Some(m) => format!("{m}m"),
        None => "quota".into(),
    }
}

fn limits<'a>(status: &'a Status, choices: &TrayChoices) -> Vec<Limit<'a>> {
    let mut all = Vec::new();
    for profile in &status.profiles {
        if profile.quota.windows.is_empty() {
            all.push(Limit {
                key: format!("{}//", profile.id),
                label: &profile.label,
                window: None,
                marked: true,
            });
        }
        let marked = profile.quota.state != "current";
        for window in &profile.quota.windows {
            all.push(Limit {
                key: format!("{}/{}/{}", profile.id, window.limit_id, window.role),
                label: &profile.label,
                window: Some(window),
                marked,
            });
        }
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

fn line(limit: &Limit) -> String {
    match limit.window {
        Some(w) => format!(
            "{} {} {}%{}",
            limit.label,
            short(w.duration_mins),
            w.remaining_percent,
            if limit.marked { " Stale" } else { "" }
        ),
        None => format!("{} Not available", limit.label),
    }
}

pub fn command(args: &[String], env: &Env) -> Result<String, CliError> {
    if args.iter().any(|a| a == "--help" || a == "-h") {
        return Ok(HELP.to_string());
    }
    known_options(args, &["--waybar"])?;
    let waybar = args.iter().any(|a| a == "--waybar");
    let now = env.now.unwrap_or_else(jiff::Timestamp::now);
    let status = match open(env).and_then(|storage| snapshot(&storage, now)) {
        Ok(status) => status,
        // A bar keeps one short state and stays visible.
        Err(error) if waybar => {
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
        Err(error) => return Err(error),
    };
    let choices = choices(env);
    let visible = limits(&status, &choices);
    let shown = match choices.icon.as_deref() {
        Some(key) if key != "tightest" => visible.iter().find(|l| l.key == key),
        _ => visible
            .iter()
            .filter(|l| l.window.is_some())
            .min_by_key(|l| l.window.map(|w| w.remaining_percent)),
    };
    if !waybar {
        return Ok(format!(
            "{}\n",
            shown
                .map(line)
                .unwrap_or_else(|| "OpenUsage no data".into())
        ));
    }
    let remaining = shown.and_then(|l| l.window.map(|w| w.remaining_percent));
    let class = match (shown, remaining) {
        (Some(l), Some(_)) if l.marked => "marked",
        (_, Some(r)) if r >= 50 => "plenty",
        (_, Some(r)) if r >= 20 => "low",
        (_, Some(_)) => "critical",
        _ => "empty",
    };
    let tooltip = if visible.is_empty() {
        "No limits to show".to_string()
    } else {
        visible.iter().map(line).collect::<Vec<_>>().join("\n")
    };
    Ok(format!(
        "{}\n",
        serde_json::to_string(&Waybar {
            text: remaining.map_or_else(|| "—".into(), |r| format!("{r}%")),
            tooltip,
            class,
            percentage: remaining,
        })
        .unwrap_or_default()
    ))
}
