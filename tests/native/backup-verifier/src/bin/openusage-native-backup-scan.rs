// AT-118 (R8). Decrypt a real backup with its passphrase through the production codec and
// report, for each manifest entry, which needles its plaintext holds. The ciphertext on disk
// cannot show a leaked key, so the connections journey scans these entries instead.
use openusage_import::prepare_restore;
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    env,
    fs::File,
    io::{self, Cursor, Read},
    path::Path,
};
use zeroize::Zeroizing;

// R12: the backup must hold the database snapshot, and the snapshot must read in memory as
// the backup verifier reads it. A missing, empty or unreadable database stops the scan.
fn validate_database(snapshot: &[u8], schema_version: u32) {
    assert!(
        snapshot.starts_with(b"SQLite format 3\0"),
        "The database snapshot has no SQLite header."
    );
    let mut database =
        Connection::open_in_memory().expect("Cannot create an in-memory scan database.");
    database
        .pragma_update(None, "cipher_memory_security", true)
        .expect("Cannot protect SQLite memory.");
    database
        .pragma_update(None, "temp_store", "MEMORY")
        .expect("Cannot constrain temporary records.");
    database
        .deserialize_read_exact("main", Cursor::new(snapshot), snapshot.len(), true)
        .expect("Cannot read the database snapshot.");
    let check: String = database
        .pragma_query_value(None, "quick_check", |row| row.get(0))
        .expect("Cannot check the database snapshot.");
    assert_eq!(check, "ok", "The database snapshot is damaged.");
    let version: u32 = database
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .expect("Missing schema version.");
    assert_eq!(version, schema_version, "Unexpected schema version.");
    database
        .query_row("SELECT count(*) FROM profiles", [], |row| {
            row.get::<_, u32>(0)
        })
        .expect("Missing profile table.");
}

fn main() {
    let args: Vec<_> = env::args_os().collect();
    assert_eq!(
        args.len(),
        3,
        "Supply archive and private staging directory."
    );
    let mut input = Zeroizing::new(Vec::new());
    io::stdin()
        .take(64 * 1024 + 1)
        .read_to_end(&mut input)
        .expect("Cannot read the synthetic request.");
    assert!(input.len() <= 64 * 1024, "Synthetic request is too large.");
    let request: Value = serde_json::from_slice(&input).expect("Invalid synthetic request.");
    let password = request["password"]
        .as_str()
        .expect("Missing synthetic password.");
    let needles: Vec<&str> = request["needles"]
        .as_array()
        .expect("Missing needles.")
        .iter()
        .map(|needle| needle.as_str().expect("Invalid needle."))
        .collect();
    assert!(
        !needles.is_empty() && needles.iter().all(|needle| !needle.is_empty()),
        "Supply nonempty needles."
    );

    // The plaintext stays in memory. Staging holds only the authenticated ciphertext copy.
    let mut verified = prepare_restore(
        &mut File::open(&args[1]).expect("Cannot read the archive."),
        password.as_bytes(),
        Path::new(&args[2]),
        u64::MAX,
    )
    .expect("The backup did not authenticate.");
    let entries = verified.manifest().entries.clone();
    let schema_version = verified.manifest().schema_version;
    let mut payload = Zeroizing::new(Vec::new());
    verified
        .copy_payload(&mut *payload)
        .expect("Cannot read the authenticated entries.");
    drop(verified);
    assert_eq!(
        payload.len() as u64,
        entries.iter().map(|entry| entry.size).sum::<u64>(),
        "The entry sizes do not cover the payload."
    );

    let mut offset = 0;
    let mut databases = 0;
    let report: Vec<Value> = entries
        .iter()
        .map(|entry| {
            let end = offset + usize::try_from(entry.size).expect("Entry too large.");
            let bytes = &payload[offset..end];
            offset = end;
            if entry.name == "records.sqlite" {
                assert!(!bytes.is_empty(), "The database snapshot is empty.");
                validate_database(bytes, schema_version);
                databases += 1;
            }
            let carrying: Vec<usize> = needles
                .iter()
                .enumerate()
                .filter(|(_, needle)| {
                    bytes
                        .windows(needle.len())
                        .any(|window| window == needle.as_bytes())
                })
                .map(|(index, _)| index)
                .collect();
            json!({
                "name": entry.name,
                "size": entry.size,
                "sqlite": bytes.starts_with(b"SQLite format 3\0"),
                "carrying": carrying,
            })
        })
        .collect();
    assert_eq!(
        databases, 1,
        "The backup holds no single records.sqlite entry."
    );
    println!("{}", json!({ "entries": report }));
}
