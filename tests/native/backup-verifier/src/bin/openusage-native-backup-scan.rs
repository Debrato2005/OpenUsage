// AT-118 (R8). Decrypt a real backup with its passphrase through the production codec and
// report, for each manifest entry, which needles its plaintext holds. The ciphertext on disk
// cannot show a leaked key, so the connections journey scans these entries instead.
use openusage_import::prepare_restore;
use serde_json::{Value, json};
use std::{
    env,
    fs::File,
    io::{self, Read},
    path::Path,
};
use zeroize::Zeroizing;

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
    let report: Vec<Value> = entries
        .iter()
        .map(|entry| {
            let end = offset + usize::try_from(entry.size).expect("Entry too large.");
            let bytes = &payload[offset..end];
            offset = end;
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
    println!("{}", json!({ "entries": report }));
}
