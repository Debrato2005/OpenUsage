//! Writes the workspace of a build before project consent (schema 28, OU-PROJ-001): two Claude Code sessions with a raw
//! project name, exactly as that build saved them from the synthetic logs. The log files themselves are gone.
use rusqlite::{Connection, params};
use std::{env, fmt::Write as _, fs, io::Write as _, os::unix::fs::OpenOptionsExt, path::Path};

const LEGACY_SCHEMA: usize = 28;
const NOW: &str = "2026-11-06T00:00:00.000Z";
const SOURCE: &str = "00000000-0000-4000-8000-000000000001";

fn main() {
    let args: Vec<_> = env::args_os().collect();
    assert_eq!(
        args.len(),
        3,
        "Supply a new private workspace directory and the log folder."
    );
    let workspace = Path::new(&args[1]);
    assert!(workspace.is_absolute());
    assert_eq!(
        fs::read_dir(workspace)
            .expect("Missing workspace directory.")
            .count(),
        0
    );
    let folder = args[2].to_str().unwrap();

    // The migrations are append-only, so the first 28 still make the old schema.
    let storage =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../crates/openusage-storage/src");
    let key: Vec<u8> = (1..=32).collect();
    let mut encoded = String::from("x'");
    for byte in &key {
        write!(encoded, "{byte:02x}").unwrap();
    }
    encoded.push('\'');
    let database = workspace.join("openusage.db");
    for (path, bytes) in [
        (workspace.join("database-key.file.v1"), &key[..]),
        (database.clone(), &[][..]),
    ] {
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path)
            .unwrap()
            .write_all(bytes)
            .unwrap();
    }
    let connection = Connection::open(&database).unwrap();
    connection
        .pragma_update(None, "key", encoded.as_str())
        .unwrap();
    connection
        .pragma_update(None, "foreign_keys", false)
        .unwrap();
    for version in 1..=LEGACY_SCHEMA {
        let name = if version == 1 {
            "schema.sql".into()
        } else {
            format!("schema_v{version}.sql")
        };
        connection
            .execute_batch(&fs::read_to_string(storage.join(name)).unwrap())
            .unwrap();
        connection
            .pragma_update(None, "user_version", version as u32)
            .unwrap();
    }
    connection
        .pragma_update(None, "foreign_keys", true)
        .unwrap();
    connection
        .execute(
            "INSERT INTO log_sources(id,tool,folder,consent,time_zone,last_scan_at_utc,created_at_utc,updated_at_utc) VALUES(?1,'claude',?2,'granted','UTC',?3,?3,?3)",
            params![SOURCE, folder, NOW],
        )
        .unwrap();
    // Input, output, cache writes, cache reads, total and estimated value.
    let days = [
        (
            2,
            "claude-sonnet-4-5-20250929",
            "2026-11-04",
            ["3000", "1300", "200", "8000", "12500"],
            Some("31650"),
        ),
        (
            3,
            "claude-opus-4-1-20250805",
            "2026-11-05",
            ["1500", "700", "100", "0", "2300"],
            Some("76875"),
        ),
        (
            4,
            "totally-unknown-model-x",
            "2026-11-05",
            ["100", "50", "0", "0", "150"],
            None,
        ),
    ];
    for (id, model, date, counts, value) in days {
        connection
            .execute(
                "INSERT INTO local_usage_days(id,log_source_id,tool,model,local_date,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,estimated_value_usd_micros,scanner_version,coverage,created_at_utc,updated_at_utc) VALUES(?1,?2,'claude',?3,?4,?5,?6,?7,?8,?9,?10,'20.0.48','complete',?11,?11)",
                params![format!("00000000-0000-4000-8000-{id:012}"), SOURCE, model, date, counts[0], counts[1], counts[2], counts[3], counts[4], value, NOW],
            )
            .unwrap();
    }
    let sessions = [
        (
            5,
            "11111111-aaaa-4aaa-8aaa-111111111111",
            "2026-11-04T09:00:00.000Z",
            "2026-11-05T11:00:00.000Z",
            ["4500", "2000", "300", "8000", "14800"],
            Some("108525"),
        ),
        (
            6,
            "33333333-cccc-4ccc-8ccc-333333333333",
            "2026-11-05T13:00:00.000Z",
            "2026-11-05T13:00:00.000Z",
            ["100", "50", "0", "0", "150"],
            None,
        ),
    ];
    for (id, key, start, end, counts, value) in sessions {
        connection
            .execute(
                "INSERT INTO local_usage_sessions(id,log_source_id,tool,session_key,project_name,start_utc,end_utc,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,total_tokens,estimated_value_usd_micros,scanner_version,created_at_utc,updated_at_utc) VALUES(?1,?2,'claude',?3,'-home-dev-alpha',?4,?5,?6,?7,?8,?9,?10,?11,'20.0.48',?12,?12)",
                params![format!("00000000-0000-4000-8000-{id:012}"), SOURCE, key, start, end, counts[0], counts[1], counts[2], counts[3], counts[4], value, NOW],
            )
            .unwrap();
    }
    let broken: i64 = connection
        .query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(broken, 0);
}
