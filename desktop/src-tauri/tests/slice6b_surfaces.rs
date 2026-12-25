//! Slice 6b Rust acceptance checks (OU-PORT-003–006, OU-UI-024, OU-UI-026, OU-PROJ-003,
//! OU-ALERT-010/020/021, SC-049, SC-050 item 8, SC-067, AT-151 widget/tray/icon parts).
//!
//! Zero inline tests, zero sleeps, zero real accounts, zero network access.
//!
//! Run (after `bun run build` produces `desktop/dist`):
//!   cargo test --offline --locked -p openusage-desktop --test slice6b_surfaces

use openusage_desktop::{
    instance::Request,
    tray::{Rendered, meter_icon},
};
use serde_json::Value;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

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

fn find_tool(name: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// SC-050 item 8 / OU-PORT-005 / AT-151:
/// Tray menu keeps Open panel, readings, Open dashboard, monitoring status, and Quit OpenUsage,
/// and must NOT include Refresh now or account controls. Checks labels only (no coupling to a
/// specific Rust enum variant name).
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
    let fg = plenty
        .as_chunks::<4>()
        .0
        .iter()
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
    assert_ne!(
        named, widget,
        "--widget --instance <id> must differ from default --widget"
    );
    assert_eq!(
        named,
        Request::from_args(args(&["--widget", "--instance", "codex-corner"])),
        "parsing the same instance id twice must be deterministic"
    );
    let other = Request::from_args(args(&["--widget", "--instance", "claude-corner"]));
    assert_ne!(other, Request::Dashboard);
    assert_ne!(other, Request::Panel);
    assert_ne!(other, Request::Background);
    assert_ne!(other, widget);
    assert_ne!(
        other, named,
        "distinct --instance ids must produce distinct requests"
    );

    // Invalid or missing instance ids must not become a named instance; per SC-067 item 2 they
    // fall back to the default --widget request (never forcing Dashboard open).
    for invalid in [
        &["--widget", "--instance", "../x"][..],
        &["--widget", "--instance", "Bad/Id"][..],
        &["--widget", "--instance", ""][..],
        &["--widget", "--instance", "-leading"][..],
        &[
            "--widget",
            "--instance",
            "a12345678901234567890123456789012",
        ][..],
        &["--widget", "--instance"][..],
    ] {
        let parsed = Request::from_args(args(invalid));
        assert_eq!(
            parsed, widget,
            "invalid instance args {invalid:?} must fall back to default --widget"
        );
        assert_ne!(
            parsed, named,
            "invalid instance args {invalid:?} must not become a named instance"
        );
    }
}

/// OU-PORT-004 / SRS line 133 (no forced always-on-top):
/// Panel and floating widget must not force always_on_top(true). (Window X11 stacking and
/// resizable hints are additionally verified behaviorally in tests/native/slice6b-surfaces.mjs.)
#[test]
fn windows_never_force_always_on_top() {
    let src = read_text("desktop/src-tauri/src/windows.rs");
    assert!(
        !src.contains("always_on_top(true)"),
        "desktop/src-tauri/src/windows.rs must not set always_on_top(true) (OU-PORT-004, SRS line 133)"
    );
}

/// OU-PORT-005 / SC-050 item 8 / SC-067 item 1:
/// Exact read-only permission allow-list for EVERY capability matching `panel` or `widget` windows
/// (including wildcards). Also checks `tray_action` rejects/removes `Refresh` for compact surfaces.
#[test]
fn compact_window_capabilities_use_exact_read_only_allowlist_per_sc050() {
    let allowlist: &[&str] = &[
        "allow-load-tray",
        "allow-load-surfaces",
        "allow-load-surface-preview",
        "allow-tray-action",
    ];
    let cap_dir = repo_root().join("desktop/src-tauri/capabilities");
    let mut covers_panel = false;
    let mut covers_widget = false;

    for entry in fs::read_dir(&cap_dir).expect("capabilities dir") {
        let path = entry.expect("entry").path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let doc: Value =
            serde_json::from_str(&fs::read_to_string(&path).expect("read cap")).expect("json cap");
        let windows: Vec<&str> = doc["windows"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        let matches_panel = windows.iter().any(|w| *w == "panel" || *w == "*");
        let matches_widget = windows
            .iter()
            .any(|w| *w == "widget" || w.starts_with("widget-") || *w == "*");
        if !matches_panel && !matches_widget {
            continue;
        }
        covers_panel |= matches_panel;
        covers_widget |= matches_widget;

        let perms: Vec<&str> = doc["permissions"]
            .as_array()
            .expect("permissions array")
            .iter()
            .filter_map(Value::as_str)
            .collect();
        for perm in &perms {
            assert!(
                allowlist.contains(perm),
                "capability {} covering compact window grants non-allowlisted permission {perm:?} (allowlist: {allowlist:?})",
                path.display()
            );
        }
    }
    assert!(covers_panel, "no capability covers the panel window");
    assert!(
        covers_widget,
        "no capability covers the standalone widget window (SC-067 item 1)"
    );

    let main_rs = read_text("desktop/src-tauri/src/main.rs");
    assert!(
        !main_rs.contains("TrayActionKind::Refresh"),
        "SC-050 item 8 forbids Refresh in compact-surface tray_action IPC (TrayActionKind::Refresh)"
    );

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
/// Real Plasma 6 desktop and panel Plasmoid package validated with `qmllint` and installed,
/// listed, and removed via `kpackagetool6` in a private `XDG_DATA_HOME` preserving unrelated files.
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

    assert!(main_qml.contains("compactRepresentation"));
    assert!(main_qml.contains("fullRepresentation"));
    assert!(
        main_qml.contains("openusage status --json") || main_qml.contains("status\", \"--json")
    );
    // Missing values must stay Not available / —, never coerced to 0%.
    assert!(
        main_qml.contains("Not available") || main_qml.contains('—'),
        "Plasma 6 widget must render Not available / — for missing quota"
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

    // docs/install.md must document BOTH install and remove commands preserving unrelated settings.
    let install_md = read_text("docs/install.md");
    assert!(
        install_md.contains("kpackagetool6")
            && install_md.contains("--install")
            && install_md.contains("--remove")
            && install_md.contains("app.openusage.widget"),
        "docs/install.md must document both kpackagetool6 --install and --remove for app.openusage.widget"
    );

    // Real QML syntax/type lint (report missing tool explicitly as UNVERIFIED, never silent pass).
    let qmllint = find_tool("qmllint")
        .or_else(|| find_tool("qmllint6"))
        .expect("UNVERIFIED: qmllint/qmllint6 not installed on this host");
    let lint = Command::new(&qmllint)
        .args([
            base.join("contents/ui/main.qml"),
            base.join("contents/ui/configGeneral.qml"),
        ])
        .output()
        .expect("run qmllint");
    assert!(
        lint.status.success(),
        "qmllint failed:\nstdout: {}\nstderr: {}",
        String::from_utf8_lossy(&lint.stdout),
        String::from_utf8_lossy(&lint.stderr)
    );

    // Real install / list / remove in a private XDG_DATA_HOME preserving an unrelated widget.
    let kpkg =
        find_tool("kpackagetool6").expect("UNVERIFIED: kpackagetool6 not installed on this host");
    let temp = tempfile::tempdir().expect("temp XDG_DATA_HOME");
    fs::set_permissions(temp.path(), fs::Permissions::from_mode(0o700)).expect("chmod 0700");
    let unrelated_dir = temp.path().join("plasma/plasmoids/unrelated.widget");
    fs::create_dir_all(&unrelated_dir).expect("create unrelated");
    let sentinel = "{\"KPlugin\":{\"Id\":\"unrelated.widget\"}}\n";
    let unrelated_meta = unrelated_dir.join("metadata.json");
    fs::write(&unrelated_meta, sentinel).expect("write sentinel");

    let install = Command::new(&kpkg)
        .env("XDG_DATA_HOME", temp.path())
        .args(["-t", "Plasma/Applet", "--install"])
        .arg(&base)
        .output()
        .expect("kpackagetool6 --install");
    assert!(
        install.status.success(),
        "kpackagetool6 --install failed: {}",
        String::from_utf8_lossy(&install.stderr)
    );
    let list = Command::new(&kpkg)
        .env("XDG_DATA_HOME", temp.path())
        .args(["-t", "Plasma/Applet", "--list"])
        .output()
        .expect("kpackagetool6 --list");
    assert!(
        list.status.success()
            && String::from_utf8_lossy(&list.stdout).contains("app.openusage.widget"),
        "kpackagetool6 --list did not include app.openusage.widget: {}",
        String::from_utf8_lossy(&list.stdout)
    );
    let remove = Command::new(&kpkg)
        .env("XDG_DATA_HOME", temp.path())
        .args(["-t", "Plasma/Applet", "--remove", "app.openusage.widget"])
        .output()
        .expect("kpackagetool6 --remove");
    assert!(
        remove.status.success(),
        "kpackagetool6 --remove failed: {}",
        String::from_utf8_lossy(&remove.stderr)
    );
    assert_eq!(
        fs::read_to_string(&unrelated_meta).expect("unrelated survived"),
        sentinel,
        "removing app.openusage.widget must preserve unrelated Plasma widgets"
    );
}

/// SC-049 / OU-PORT-006 / OU-PROJ-003 / SC-067:
/// IPC contracts expose surfaces, presentation mode, preview, Overview layout, snooze, and test
/// notification commands across Rust and TypeScript. (Behavioral checks run in slice6b-surfaces.mjs.)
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

/// SC-049 / OU-PORT-006 / OU-FLEET-003 / SC-067 item 3:
/// Both tray_summary.rs and tray-contract.ts must expose exact Rust pace fields computed via
/// `openusage_storage::pace::window_pace`.
#[test]
fn surface_summary_carries_shared_rust_pace_fields() {
    let tray_summary_rs = read_text("desktop/src-tauri/src/workspace/tray_summary.rs");
    let tray_contract_ts = read_text("desktop/src/tray-contract.ts");
    assert!(
        tray_summary_rs.contains("window_pace"),
        "tray_summary.rs must compute pace via openusage_storage::pace::window_pace"
    );
    for field in ["evenPaceBp", "rateBpPerHour", "projectedUsedBp", "state"] {
        assert!(
            tray_contract_ts.contains(field),
            "tray-contract.ts must type and validate pace field {field}"
        );
    }
}
