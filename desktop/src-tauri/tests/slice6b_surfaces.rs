//! Slice 6b Rust acceptance checks (OU-PORT-003–006, OU-UI-024, OU-UI-026, OU-PROJ-003,
//! OU-ALERT-010/020/021, SC-049, SC-050 item 8, SC-067, AT-151 widget/tray/icon parts).
//!
//! All checks use public compiled interfaces, files in the repository, and private temporary
//! directories with synthetic data only. Zero inline tests, zero sleeps, zero real accounts,
//! and zero network access.
//!
//! Run:
//!   cargo test --offline --locked -p openusage-desktop --test slice6b_surfaces
//!   cargo test --offline --locked -p openusage-desktop --features native-test --test slice6b_surfaces

use openusage_desktop::{
    instance::Request,
    tray::{Action, Rendered, meter_icon},
};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("repo root")
}

fn read_text(rel: &str) -> String {
    fs::read_to_string(repo_root().join(rel))
        .unwrap_or_else(|err| panic!("missing or unreadable {rel}: {err}"))
}

fn luminance(rgb: &[u8]) -> f64 {
    let channel = |v: u8| {
        let s = f64::from(v) / 255.0;
        if s <= 0.03928 {
            s / 12.92
        } else {
            ((s + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
}

fn contrast_ratio(a: &[u8], b: &[u8]) -> f64 {
    let la = luminance(a);
    let lb = luminance(b);
    (la.max(lb) + 0.05) / (la.min(lb) + 0.05)
}

/// SC-050 item 8 / OU-PORT-005 / AT-151:
/// Tray menu keeps Open panel, readings, Open dashboard, monitoring status, and Quit OpenUsage,
/// and must NOT include Refresh now or account controls.
#[test]
fn tray_menu_follows_sc050_no_refresh_or_account_controls() {
    let rendered = Rendered {
        meter: Some((42, false)),
        title: None,
        lines: vec!["Synthetic Work · 5h 42% left · resets in 2h 10m".into()],
        monitoring: "Monitoring active while OpenUsage runs".into(),
    };
    let entries: Vec<_> = rendered.menu().into_iter().flatten().collect();
    let labels: Vec<&str> = entries.iter().map(|e| e.label).collect();
    let actions: Vec<Action> = entries.iter().filter_map(|e| e.action).collect();

    assert!(
        labels.contains(&"Open panel"),
        "missing Open panel: {labels:?}"
    );
    assert!(
        labels.contains(&"Open dashboard"),
        "missing Open dashboard: {labels:?}"
    );
    assert!(
        labels.contains(&"Quit OpenUsage"),
        "missing Quit OpenUsage: {labels:?}"
    );
    assert!(
        !actions.contains(&Action::Refresh),
        "SC-050 item 8 forbids Refresh action on tray menu: {labels:?}"
    );
    for forbidden in [
        "Refresh now",
        "Refresh",
        "Sign in",
        "Add account",
        "Switch account",
        "Remove account",
        "Pause",
        "Resume",
    ] {
        assert!(
            !labels.iter().any(|l| l.eq_ignore_ascii_case(forbidden)),
            "SC-050 item 8 forbids {forbidden:?} in tray menu: {labels:?}"
        );
    }
}

/// OU-UI-024 / OU-PORT-004 / AT-129:
/// Icon-only mode keeps grayscale-distinct shapes and >= 3:1 non-text contrast on light & dark.
#[test]
fn icon_only_meter_stays_legible_and_distinct_without_color() {
    let plenty = meter_icon(Some((75, false)));
    let low = meter_icon(Some((35, false)));
    let critical = meter_icon(Some((12, false)));
    let marked = meter_icon(Some((75, true)));
    let missing = meter_icon(None);

    // Non-empty 32x32 RGBA buffers, pairwise distinct shapes even with grayscale RGB.
    assert_eq!(plenty.len(), 32 * 32 * 4);
    for (a_name, a, b_name, b) in [
        ("plenty", &plenty, "low", &low),
        ("plenty", &plenty, "critical", &critical),
        ("plenty", &plenty, "marked", &marked),
        ("plenty", &plenty, "missing", &missing),
        ("low", &low, "critical", &critical),
        ("marked", &marked, "missing", &missing),
    ] {
        assert_ne!(
            a, b,
            "icon states {a_name} and {b_name} must differ by shape"
        );
    }
    // Check an opaque foreground pixel against both pure black and pure white panels.
    let fg = plenty
        .chunks_exact(4)
        .find(|px| px[3] == 255)
        .expect("opaque foreground pixel");
    assert_eq!(fg[0], fg[1], "icon stays neutral grayscale");
    assert_eq!(fg[1], fg[2], "icon stays neutral grayscale");
    assert!(
        contrast_ratio(&fg[..3], &[0, 0, 0]) >= 3.0,
        "icon foreground contrast on dark panel < 3:1"
    );
    assert!(
        contrast_ratio(&fg[..3], &[255, 255, 255]) >= 3.0,
        "icon foreground contrast on light panel < 3:1"
    );
}

/// OU-PORT-004 / AT-151:
/// Launching directly into floating widget mode (`--widget`, `--widget --instance <id>`) must be
/// recognized without forcing the main dashboard window open.
#[test]
fn instance_request_supports_standalone_widget_and_instance_id() {
    fn args(items: &[&str]) -> impl Iterator<Item = String> {
        items
            .iter()
            .map(|s| (*s).to_owned())
            .collect::<Vec<_>>()
            .into_iter()
    }
    let widget = Request::from_args(args(&["--widget"]));
    assert_ne!(
        widget,
        Request::Dashboard,
        "--widget must not force Dashboard request"
    );
    assert_ne!(
        widget,
        Request::Panel,
        "--widget must be distinct from --panel"
    );
    assert_ne!(
        widget,
        Request::Background,
        "--widget must be distinct from --background"
    );
    let named = Request::from_args(args(&["--widget", "--instance", "codex-corner"]));
    assert_ne!(named, Request::Dashboard);
    assert_ne!(named, Request::Panel);
    assert_ne!(named, Request::Background);
}

/// OU-PORT-004 / SRS §0.10 (no forced always-on-top):
/// Panel and floating widget must not force always_on_top(true), and widget must be resizable.
#[test]
fn windows_never_force_always_on_top_and_widget_is_resizable() {
    let src = read_text("desktop/src-tauri/src/windows.rs");
    assert!(
        !src.contains("always_on_top(true)"),
        "desktop/src-tauri/src/windows.rs must not set always_on_top(true) (OU-PORT-004, SRS line 133)"
    );
    assert!(
        src.contains("open_widget"),
        "desktop/src-tauri/src/windows.rs must expose open_widget for the standalone floating widget (OU-PORT-004)"
    );
    assert!(
        src.contains(".resizable(true)"),
        "standalone floating widget must be resizable (OU-PORT-004)"
    );
}

/// OU-PORT-005 / SC-050 item 8:
/// Panel window capability and panel source expose no refresh button or account controls.
#[test]
fn panel_capability_and_source_stay_read_only_per_sc050() {
    let cap: Value = serde_json::from_str(&read_text(
        "desktop/src-tauri/capabilities/panel-window.json",
    ))
    .expect("valid panel-window.json");
    let perms: Vec<&str> = cap["permissions"]
        .as_array()
        .expect("permissions array")
        .iter()
        .filter_map(Value::as_str)
        .collect();
    for forbidden in [
        "allow-begin-profile-login",
        "allow-complete-profile-login",
        "allow-create-profile",
        "allow-remove-profile",
        "allow-pause-profile-monitoring",
        "allow-start-profile-monitoring",
        "allow-save-notification-preferences",
    ] {
        assert!(
            !perms.contains(&forbidden),
            "panel-window.json must not grant {forbidden}"
        );
    }

    let panel_ts = read_text("desktop/src/panel/panel.ts");
    for forbidden in [
        "Refresh now",
        "act('refresh')",
        "data: { action: 'refresh' }",
    ] {
        assert!(
            !panel_ts.contains(forbidden),
            "SC-050 item 8 forbids {forbidden:?} in desktop/src/panel/panel.ts"
        );
    }
    assert!(
        panel_ts.contains("Open dashboard"),
        "panel must keep Open dashboard action"
    );
}

/// OU-PORT-001 / OU-PORT-004 / OU-PORT-005 / OU-PORT-006 / SC-049 / SC-050 / SC-067:
/// Real Plasma 6 desktop and panel Plasmoid package (a CLI recipe alone does not satisfy OU-PORT-004).
#[test]
fn plasma6_plasmoid_package_is_complete_read_only_and_sc050_compliant() {
    let base = repo_root().join("packaging/plasma/app.openusage.widget");
    assert!(
        base.is_dir(),
        "missing Plasma 6 widget package at {}",
        base.display()
    );

    let metadata: Value = serde_json::from_str(
        &fs::read_to_string(base.join("metadata.json")).expect("metadata.json"),
    )
    .expect("valid metadata.json");
    assert_eq!(metadata["KPlugin"]["Id"], "app.openusage.widget");
    assert_eq!(metadata["KPackageStructure"], "Plasma/Applet");
    assert_eq!(metadata["X-Plasma-API-Minimum-Version"], "6.0");

    let main_qml = fs::read_to_string(base.join("contents/ui/main.qml")).expect("main.qml");
    let cfg_qml =
        fs::read_to_string(base.join("contents/ui/configGeneral.qml")).expect("configGeneral.qml");
    let main_xml = fs::read_to_string(base.join("contents/config/main.xml")).expect("main.xml");
    let cfg_menu = fs::read_to_string(base.join("contents/config/config.qml")).expect("config.qml");
    assert!(cfg_menu.contains("configGeneral.qml"));

    // Both panel (compact) and desktop/popup (full) representations must exist.
    assert!(main_qml.contains("compactRepresentation"));
    assert!(main_qml.contains("fullRepresentation"));
    // Reads saved JSON only via CLI, never runs network calls or writes files/credentials.
    assert!(
        main_qml.contains("openusage status --json") || main_qml.contains("status\", \"--json")
    );
    for forbidden in [
        "XMLHttpRequest",
        "fetch(",
        "http://",
        "https://",
        "Refresh now",
        "Sign in",
        "Add account",
        "Switch account",
        "Remove account",
    ] {
        assert!(
            !main_qml.contains(forbidden) && !cfg_qml.contains(forbidden),
            "Plasma 6 widget must not contain {forbidden:?}"
        );
    }
    // Required configurable fields across XML + UI.
    for key in [
        "profile",
        "provider",
        "limit",
        "direction",
        "density",
        "columns",
        "pageSize",
        "cycleEnabled",
        "paceState",
        "paceMark",
        "paceProjection",
        "refreshSeconds",
        "presentationMode",
    ] {
        assert!(main_xml.contains(key), "main.xml missing config key {key}");
        assert!(
            cfg_qml.contains(key),
            "configGeneral.qml missing control for {key}"
        );
    }
    // Install/remove docs preserve unrelated Plasma settings (OU-PORT-001).
    let install_md = read_text("docs/install.md");
    assert!(
        install_md.contains("kpackagetool6") && install_md.contains("app.openusage.widget"),
        "docs/install.md must document Plasma 6 Plasmoid install/remove"
    );
}

/// SC-049 / OU-PORT-006 / OU-PROJ-003 / SC-067:
/// IPC contracts expose surfaces, presentation mode, preview, Overview layout, snooze, and test
/// notification commands across Rust and TypeScript.
#[test]
fn slice6b_ipc_commands_and_contracts_are_registered() {
    let contracts = read_text("desktop/src/contracts.ts");
    let main_rs = read_text("desktop/src-tauri/src/main.rs");
    for command in [
        "load_surfaces",
        "save_surface_preferences",
        "remove_surface_instance",
        "reset_surface_preferences",
        "load_surface_preview",
        "set_presentation_mode",
        "load_overview_layout",
        "save_overview_layout",
        "load_notification_snooze",
        "set_notification_snooze",
        "send_test_notification",
    ] {
        assert!(
            contracts.contains(command),
            "desktop/src/contracts.ts missing IPC command {command}"
        );
        assert!(
            main_rs.contains(command),
            "desktop/src-tauri/src/main.rs missing IPC handler {command}"
        );
    }
}

/// SC-049 / OU-PORT-006 / OU-FLEET-003:
/// TrayLimit/surface contract must expose Rust pace fields so panel & widget share window_pace.
#[test]
fn surface_summary_carries_shared_rust_pace_fields() {
    let tray_summary_rs = read_text("desktop/src-tauri/src/workspace/tray_summary.rs");
    let tray_contract_ts = read_text("desktop/src/tray-contract.ts");
    assert!(
        tray_summary_rs.contains("window_pace") || tray_summary_rs.contains("pace:"),
        "tray_summary.rs must carry Rust-computed pace from openusage_storage::pace::window_pace"
    );
    assert!(
        tray_contract_ts.contains("pace")
            && tray_contract_ts.contains("evenPaceBp")
            && tray_contract_ts.contains("projectedUsedBp"),
        "tray-contract.ts must type and validate exact pace fields"
    );
}
