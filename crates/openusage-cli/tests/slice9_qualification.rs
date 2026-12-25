//! Slice 9 non-UI CLI qualification tests (AT-126, OU-REL-009, OU-DIST-012).
//! Uses the freshly built `openusage` binary via `CARGO_BIN_EXE_openusage` against
//! synthetic data inside private temporary homes only; never touches user homes.
#![cfg(target_os = "linux")]

use openusage_storage::{CURRENT_SCHEMA_VERSION, Storage, StorageError, Theme};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const KEY: [u8; 32] = [0x59; 32];

fn tree_snapshot(root: &Path) -> BTreeMap<PathBuf, (u32, Option<Vec<u8>>)> {
    fn visit(root: &Path, path: &Path, out: &mut BTreeMap<PathBuf, (u32, Option<Vec<u8>>)>) {
        for entry in fs::read_dir(path).unwrap() {
            let entry_path = entry.unwrap().path();
            let meta = fs::symlink_metadata(&entry_path).unwrap();
            assert!(
                !meta.file_type().is_symlink(),
                "unexpected symlink: {entry_path:?}"
            );
            out.insert(
                entry_path.strip_prefix(root).unwrap().to_path_buf(),
                (
                    meta.permissions().mode(),
                    meta.is_file().then(|| fs::read(&entry_path).unwrap()),
                ),
            );
            if meta.is_dir() {
                visit(root, &entry_path, out);
            }
        }
    }
    let mut out = BTreeMap::new();
    visit(root, root, &mut out);
    out
}

/// Pure-Rust SQLCipher 4 raw-key page-1 `user_version` bumper so CI can run this
/// integration test without extra dev-dependencies or an external `sqlcipher` binary.
mod sqlcipher_page1 {
    use std::path::Path;

    const PAGE_SIZE: usize = 4096;
    const SALT_LEN: usize = 16;
    const IV_LEN: usize = 16;
    const HMAC_LEN: usize = 64;
    const DATA_START: usize = SALT_LEN;
    const DATA_END: usize = PAGE_SIZE - IV_LEN - HMAC_LEN;
    const IV_END: usize = PAGE_SIZE - HMAC_LEN;
    const USER_VERSION_OFFSET: usize = 60 - SALT_LEN;

    const SHA512_K: [u64; 80] = [
        0x428a2f98d728ae22,
        0x7137449123ef65cd,
        0xb5c0fbcfec4d3b2f,
        0xe9b5dba58189dbbc,
        0x3956c25bf348b538,
        0x59f111f1b605d019,
        0x923f82a4af194f9b,
        0xab1c5ed5da6d8118,
        0xd807aa98a3030242,
        0x12835b0145706fbe,
        0x243185be4ee4b28c,
        0x550c7dc3d5ffb4e2,
        0x72be5d74f27b896f,
        0x80deb1fe3b1696b1,
        0x9bdc06a725c71235,
        0xc19bf174cf692694,
        0xe49b69c19ef14ad2,
        0xefbe4786384f25e3,
        0x0fc19dc68b8cd5b5,
        0x240ca1cc77ac9c65,
        0x2de92c6f592b0275,
        0x4a7484aa6ea6e483,
        0x5cb0a9dcbd41fbd4,
        0x76f988da831153b5,
        0x983e5152ee66dfab,
        0xa831c66d2db43210,
        0xb00327c898fb213f,
        0xbf597fc7beef0ee4,
        0xc6e00bf33da88fc2,
        0xd5a79147930aa725,
        0x06ca6351e003826f,
        0x142929670a0e6e70,
        0x27b70a8546d22ffc,
        0x2e1b21385c26c926,
        0x4d2c6dfc5ac42aed,
        0x53380d139d95b3df,
        0x650a73548baf63de,
        0x766a0abb3c77b2a8,
        0x81c2c92e47edaee6,
        0x92722c851482353b,
        0xa2bfe8a14cf10364,
        0xa81a664bbc423001,
        0xc24b8b70d0f89791,
        0xc76c51a30654be30,
        0xd192e819d6ef5218,
        0xd69906245565a910,
        0xf40e35855771202a,
        0x106aa07032bbd1b8,
        0x19a4c116b8d2d0c8,
        0x1e376c085141ab53,
        0x2748774cdf8eeb99,
        0x34b0bcb5e19b48a8,
        0x391c0cb3c5c95a63,
        0x4ed8aa4ae3418acb,
        0x5b9cca4f7763e373,
        0x682e6ff3d6b2b8a3,
        0x748f82ee5defb2fc,
        0x78a5636f43172f60,
        0x84c87814a1f0ab72,
        0x8cc702081a6439ec,
        0x90befffa23631e28,
        0xa4506cebde82bde9,
        0xbef9a3f7b2c67915,
        0xc67178f2e372532b,
        0xca273eceea26619c,
        0xd186b8c721c0c207,
        0xeada7dd6cde0eb1e,
        0xf57d4f7fee6ed178,
        0x06f067aa72176fba,
        0x0a637dc5a2c898a6,
        0x113f9804bef90dae,
        0x1b710b35131c471b,
        0x28db77f523047d84,
        0x32caab7b40c72493,
        0x3c9ebe0a15c9bebc,
        0x431d67c49c100d4c,
        0x4cc5d4becb3e42b6,
        0x597f299cfc657e2a,
        0x5fcb6fab3ad6faec,
        0x6c44198c4a475817,
    ];

    fn sha512(msg: &[u8]) -> [u8; 64] {
        let mut h: [u64; 8] = [
            0x6a09e667f3bcc908,
            0xbb67ae8584caa73b,
            0x3c6ef372fe94f82b,
            0xa54ff53a5f1d36f1,
            0x510e527fade682d1,
            0x9b05688c2b3e6c1f,
            0x1f83d9abfb41bd6b,
            0x5be0cd19137e2179,
        ];
        let mut padded = Vec::with_capacity(msg.len() + 144);
        padded.extend_from_slice(msg);
        padded.push(0x80);
        while (padded.len() + 16) % 128 != 0 {
            padded.push(0);
        }
        padded.extend_from_slice(&((msg.len() as u128) * 8).to_be_bytes());
        for chunk in padded.as_chunks::<128>().0 {
            let mut w = [0u64; 80];
            for i in 0..16 {
                w[i] = u64::from_be_bytes(chunk[i * 8..i * 8 + 8].try_into().unwrap());
            }
            for i in 16..80 {
                let s0 = w[i - 15].rotate_right(1) ^ w[i - 15].rotate_right(8) ^ (w[i - 15] >> 7);
                let s1 = w[i - 2].rotate_right(19) ^ w[i - 2].rotate_right(61) ^ (w[i - 2] >> 6);
                w[i] = w[i - 16]
                    .wrapping_add(s0)
                    .wrapping_add(w[i - 7])
                    .wrapping_add(s1);
            }
            let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
            for i in 0..80 {
                let big_s1 = e.rotate_right(14) ^ e.rotate_right(18) ^ e.rotate_right(41);
                let ch = (e & f) ^ ((!e) & g);
                let t1 = hh
                    .wrapping_add(big_s1)
                    .wrapping_add(ch)
                    .wrapping_add(SHA512_K[i])
                    .wrapping_add(w[i]);
                let big_s0 = a.rotate_right(28) ^ a.rotate_right(34) ^ a.rotate_right(39);
                let maj = (a & b) ^ (a & c) ^ (b & c);
                let t2 = big_s0.wrapping_add(maj);
                hh = g;
                g = f;
                f = e;
                e = d.wrapping_add(t1);
                d = c;
                c = b;
                b = a;
                a = t1.wrapping_add(t2);
            }
            for (dst, add) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
                *dst = dst.wrapping_add(add);
            }
        }
        let mut out = [0u8; 64];
        for (i, word) in h.iter().enumerate() {
            out[i * 8..i * 8 + 8].copy_from_slice(&word.to_be_bytes());
        }
        out
    }

    fn hmac_sha512(key: &[u8], msg: &[u8]) -> [u8; 64] {
        let mut block = [0u8; 128];
        if key.len() > 128 {
            block[..64].copy_from_slice(&sha512(key));
        } else {
            block[..key.len()].copy_from_slice(key);
        }
        let mut inner = Vec::with_capacity(128 + msg.len());
        inner.extend(block.iter().map(|b| b ^ 0x36));
        inner.extend_from_slice(msg);
        let inner_hash = sha512(&inner);
        let mut outer = Vec::with_capacity(128 + 64);
        outer.extend(block.iter().map(|b| b ^ 0x5c));
        outer.extend_from_slice(&inner_hash);
        sha512(&outer)
    }

    fn pbkdf2_hmac_sha512_32(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 32] {
        let mut salt_block = Vec::with_capacity(salt.len() + 4);
        salt_block.extend_from_slice(salt);
        salt_block.extend_from_slice(&1u32.to_be_bytes());
        let mut u = hmac_sha512(password, &salt_block);
        let mut t = u;
        for _ in 1..iterations {
            u = hmac_sha512(password, &u);
            for (dst, byte) in t.iter_mut().zip(u.iter()) {
                *dst ^= byte;
            }
        }
        t[..32].try_into().unwrap()
    }

    fn gf_mul(mut a: u8, mut b: u8) -> u8 {
        let mut p = 0u8;
        for _ in 0..8 {
            if b & 1 != 0 {
                p ^= a;
            }
            let hi = a & 0x80;
            a <<= 1;
            if hi != 0 {
                a ^= 0x1b;
            }
            b >>= 1;
        }
        p
    }

    fn gf_inv(a: u8) -> u8 {
        let mut out = 1u8;
        let mut base = a;
        let mut exp = 254u8;
        while exp > 0 {
            if exp & 1 != 0 {
                out = gf_mul(out, base);
            }
            base = gf_mul(base, base);
            exp >>= 1;
        }
        out
    }

    fn aes_tables() -> ([u8; 256], [u8; 256]) {
        let mut sbox = [0u8; 256];
        let mut inv = [0u8; 256];
        for (i, slot) in sbox.iter_mut().enumerate() {
            let b = gf_inv(i as u8);
            let s = b
                ^ b.rotate_left(1)
                ^ b.rotate_left(2)
                ^ b.rotate_left(3)
                ^ b.rotate_left(4)
                ^ 0x63;
            *slot = s;
            inv[s as usize] = i as u8;
        }
        (sbox, inv)
    }

    fn expand_key(key: &[u8; 32], sbox: &[u8; 256]) -> [[u8; 16]; 15] {
        let mut w = [[0u8; 4]; 60];
        for i in 0..8 {
            w[i] = key[i * 4..i * 4 + 4].try_into().unwrap();
        }
        let rcon = [0u8, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40];
        for i in 8..60 {
            let mut t = w[i - 1];
            if i % 8 == 0 {
                t = [
                    sbox[t[1] as usize] ^ rcon[i / 8],
                    sbox[t[2] as usize],
                    sbox[t[3] as usize],
                    sbox[t[0] as usize],
                ];
            } else if i % 8 == 4 {
                t = t.map(|b| sbox[b as usize]);
            }
            for j in 0..4 {
                w[i][j] = w[i - 8][j] ^ t[j];
            }
        }
        let mut keys = [[0u8; 16]; 15];
        for (r, rk) in keys.iter_mut().enumerate() {
            for c in 0..4 {
                rk[c * 4..c * 4 + 4].copy_from_slice(&w[r * 4 + c]);
            }
        }
        keys
    }

    fn aes_encrypt_block(input: &[u8; 16], rk: &[[u8; 16]; 15], sbox: &[u8; 256]) -> [u8; 16] {
        let mut s = *input;
        for (b, k) in s.iter_mut().zip(&rk[0]) {
            *b ^= k;
        }
        for (round, round_key) in rk.iter().enumerate().skip(1) {
            for b in &mut s {
                *b = sbox[*b as usize];
            }
            s = [
                s[0], s[5], s[10], s[15], s[4], s[9], s[14], s[3], s[8], s[13], s[2], s[7], s[12],
                s[1], s[6], s[11],
            ];
            if round < 14 {
                for c in 0..4 {
                    let [a0, a1, a2, a3] = [s[c * 4], s[c * 4 + 1], s[c * 4 + 2], s[c * 4 + 3]];
                    s[c * 4] = gf_mul(a0, 2) ^ gf_mul(a1, 3) ^ a2 ^ a3;
                    s[c * 4 + 1] = a0 ^ gf_mul(a1, 2) ^ gf_mul(a2, 3) ^ a3;
                    s[c * 4 + 2] = a0 ^ a1 ^ gf_mul(a2, 2) ^ gf_mul(a3, 3);
                    s[c * 4 + 3] = gf_mul(a0, 3) ^ a1 ^ a2 ^ gf_mul(a3, 2);
                }
            }
            for (b, k) in s.iter_mut().zip(round_key) {
                *b ^= k;
            }
        }
        s
    }

    fn aes_decrypt_block(input: &[u8; 16], rk: &[[u8; 16]; 15], inv: &[u8; 256]) -> [u8; 16] {
        let mut s = *input;
        for (b, k) in s.iter_mut().zip(&rk[14]) {
            *b ^= k;
        }
        for round in (0..14).rev() {
            s = [
                s[0], s[13], s[10], s[7], s[4], s[1], s[14], s[11], s[8], s[5], s[2], s[15], s[12],
                s[9], s[6], s[3],
            ];
            for b in &mut s {
                *b = inv[*b as usize];
            }
            for (b, k) in s.iter_mut().zip(&rk[round]) {
                *b ^= k;
            }
            if round > 0 {
                for c in 0..4 {
                    let [a0, a1, a2, a3] = [s[c * 4], s[c * 4 + 1], s[c * 4 + 2], s[c * 4 + 3]];
                    s[c * 4] = gf_mul(a0, 14) ^ gf_mul(a1, 11) ^ gf_mul(a2, 13) ^ gf_mul(a3, 9);
                    s[c * 4 + 1] = gf_mul(a0, 9) ^ gf_mul(a1, 14) ^ gf_mul(a2, 11) ^ gf_mul(a3, 13);
                    s[c * 4 + 2] = gf_mul(a0, 13) ^ gf_mul(a1, 9) ^ gf_mul(a2, 14) ^ gf_mul(a3, 11);
                    s[c * 4 + 3] = gf_mul(a0, 11) ^ gf_mul(a1, 13) ^ gf_mul(a2, 9) ^ gf_mul(a3, 14);
                }
            }
        }
        s
    }

    pub(super) fn bump_user_version(path: &Path, key: &[u8; 32], expected: u32, target: u32) {
        let mut bytes = std::fs::read(path).unwrap();
        assert!(bytes.len() >= PAGE_SIZE, "SQLCipher page 1 truncated");
        let page1 = &mut bytes[..PAGE_SIZE];
        let hmac_salt: Vec<u8> = page1[..SALT_LEN].iter().map(|b| b ^ 0x3a).collect();
        let hmac_key = pbkdf2_hmac_sha512_32(key, &hmac_salt, 2);

        let mut mac_input = Vec::with_capacity((IV_END - DATA_START) + 4);
        mac_input.extend_from_slice(&page1[DATA_START..IV_END]);
        mac_input.extend_from_slice(&1u32.to_le_bytes());
        assert_eq!(
            hmac_sha512(&hmac_key, &mac_input),
            page1[IV_END..PAGE_SIZE],
            "unexpected SQLCipher 4 page 1 HMAC before patching"
        );

        let (sbox, inv) = aes_tables();
        let rk = expand_key(key, &sbox);
        let iv: [u8; 16] = page1[DATA_END..IV_END].try_into().unwrap();
        let mut plain = vec![0u8; DATA_END - DATA_START];
        let mut prev = iv;
        for (src, dst) in page1[DATA_START..DATA_END]
            .as_chunks::<16>()
            .0
            .iter()
            .zip(plain.as_chunks_mut::<16>().0.iter_mut())
        {
            let ct = *src;
            let block = aes_decrypt_block(&ct, &rk, &inv);
            for i in 0..16 {
                dst[i] = block[i] ^ prev[i];
            }
            prev = ct;
        }
        assert_eq!(
            u32::from_be_bytes(
                plain[USER_VERSION_OFFSET..USER_VERSION_OFFSET + 4]
                    .try_into()
                    .unwrap()
            ),
            expected,
            "unexpected SQLite user_version before patching"
        );
        plain[USER_VERSION_OFFSET..USER_VERSION_OFFSET + 4].copy_from_slice(&target.to_be_bytes());

        prev = iv;
        for (src, dst) in plain.as_chunks::<16>().0.iter().zip(
            page1[DATA_START..DATA_END]
                .as_chunks_mut::<16>()
                .0
                .iter_mut(),
        ) {
            let mut xored = [0u8; 16];
            for i in 0..16 {
                xored[i] = src[i] ^ prev[i];
            }
            let ct = aes_encrypt_block(&xored, &rk, &sbox);
            *dst = ct;
            prev = ct;
        }
        mac_input.clear();
        mac_input.extend_from_slice(&page1[DATA_START..IV_END]);
        mac_input.extend_from_slice(&1u32.to_le_bytes());
        let new_mac = hmac_sha512(&hmac_key, &mac_input);
        page1[IV_END..PAGE_SIZE].copy_from_slice(&new_mac);
        std::fs::write(path, bytes).unwrap();
    }
}

#[test]
fn newer_schema_status_json_requires_newer_openusage() {
    for newer_version in [CURRENT_SCHEMA_VERSION + 1, 99] {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        let config = root.path().join("config");
        let state = root.path().join("state");
        let cache = root.path().join("cache");
        let home = root.path().join("home");
        let workspace = data.join("app.openusage.desktop/workspace");
        for dir in [&home, &data, &config, &state, &cache, &workspace] {
            fs::DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(dir)
                .unwrap();
        }
        let db_path = workspace.join("openusage.db");
        let mut storage = Storage::create(&db_path, &KEY).unwrap();
        storage.set_theme(Theme::Dark).unwrap();
        drop(storage);

        let key_path = workspace.join("database-key.file.v1");
        fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&key_path)
            .unwrap();
        fs::write(&key_path, KEY).unwrap();

        sqlcipher_page1::bump_user_version(&db_path, &KEY, CURRENT_SCHEMA_VERSION, newer_version);
        assert_eq!(
            Storage::open_read_only(&db_path, &KEY).err(),
            Some(StorageError::UnsupportedSchema),
            "v{newer_version} must be refused by Storage::open_read_only"
        );

        let before = tree_snapshot(root.path());
        let output = Command::new(env!("CARGO_BIN_EXE_openusage"))
            .env_clear()
            .env("HOME", &home)
            .env("XDG_DATA_HOME", &data)
            .env("XDG_CONFIG_HOME", &config)
            .env("XDG_STATE_HOME", &state)
            .env("XDG_CACHE_HOME", &cache)
            .env("PATH", "/usr/bin:/bin")
            .env("TZ", "UTC")
            .args(["status", "--json"])
            .stdin(Stdio::null())
            .output()
            .unwrap();
        assert_eq!(
            output.status.code(),
            Some(9),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let body: Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(body["error"]["code"], "unsupported_schema");
        assert_eq!(
            tree_snapshot(root.path()),
            before,
            "CLI refusal must leave newer-schema database untouched"
        );
        let message = body["error"]["message"].as_str().unwrap_or("");
        let lower = message.to_ascii_lowercase();
        assert!(
            lower.contains("newer version") && lower.contains("openusage"),
            "OU-REL-009 (v{newer_version}): status --json must say a newer version of OpenUsage is required, got: {message:?}"
        );
        assert!(
            !lower.contains("open the desktop app once to update"),
            "OU-REL-009 (v{newer_version}): must not ask the user to open the desktop app to update a newer schema, got: {message:?}"
        );
    }
}

#[test]
fn uninstall_integrations_removes_owned_entries_keeps_data_and_is_idempotent() {
    let root = tempfile::tempdir().unwrap();
    let home = root.path().join("home");
    let data = root.path().join("xdg-data");
    let config = root.path().join("xdg-config");
    let state = root.path().join("xdg-state");
    let cache = root.path().join("xdg-cache");
    let runtime = root.path().join("xdg-runtime");
    let claude = home.join(".claude");
    let apps = data.join("applications");
    let autostart = config.join("autostart");
    let workspace = data.join("app.openusage.desktop/workspace");
    for dir in [
        &home, &data, &config, &state, &cache, &runtime, &claude, &apps, &autostart, &workspace,
    ] {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)
            .unwrap();
    }

    let owned_launcher = apps.join("app.openusage.desktop.desktop");
    fs::write(
        &owned_launcher,
        "[Desktop Entry]\nName=OpenUsage\nX-OpenUsage-Launcher=1\n",
    )
    .unwrap();
    let unmarked_desktop = apps.join("user-custom.desktop");
    fs::write(&unmarked_desktop, "[Desktop Entry]\nName=Custom\n").unwrap();
    let owned_autostart = autostart.join("app.openusage.desktop.desktop");
    fs::write(
        &owned_autostart,
        "[Desktop Entry]\nName=OpenUsage\nX-OpenUsage-Autostart=1\n",
    )
    .unwrap();

    let original_settings =
        b"{ \"theme\": \"dark\", \"statusLine\": { \"type\": \"command\", \"command\": \"/bin/cat\" } }\n";
    let raw_backup = claude.join(".openusage-settings.raw.backup");
    let hook_backup = claude.join(".openusage-claude-hook-backup.json");
    fs::write(&raw_backup, original_settings).unwrap();
    fs::write(&hook_backup, r#"{"type":"command","command":"/bin/cat"}"#).unwrap();
    let settings = claude.join("settings.json");
    fs::write(
        &settings,
        serde_json::json!({
            "theme": "dark",
            "statusLine": {
                "type": "command",
                "command": "/usr/bin/openusage capture claude --profile default --chain /bin/cat"
            }
        })
        .to_string(),
    )
    .unwrap();

    let sentinel_db = workspace.join("openusage.db");
    let sentinel_bytes = b"synthetic saved workspace bytes preserved on uninstall";
    fs::write(&sentinel_db, sentinel_bytes).unwrap();
    fs::set_permissions(&sentinel_db, fs::Permissions::from_mode(0o600)).unwrap();

    let run = || {
        Command::new(env!("CARGO_BIN_EXE_openusage"))
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .env("HOME", &home)
            .env("XDG_DATA_HOME", &data)
            .env("XDG_CONFIG_HOME", &config)
            .env("XDG_STATE_HOME", &state)
            .env("XDG_CACHE_HOME", &cache)
            .env("XDG_RUNTIME_DIR", &runtime)
            .env("CLAUDE_CONFIG_DIR", &claude)
            .env("TZ", "UTC")
            .args(["uninstall", "--integrations", "--json"])
            .stdin(Stdio::null())
            .output()
            .unwrap()
    };

    let first = run();
    assert_eq!(
        first.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&first.stderr)
    );
    let payload: Value = serde_json::from_slice(&first.stdout).unwrap();
    assert_eq!(payload["dataPreserved"], true);
    assert_eq!(payload["removed"].as_array().map(Vec::len), Some(3));
    assert!(!owned_launcher.exists());
    assert!(!owned_autostart.exists());
    assert!(unmarked_desktop.exists());
    assert_eq!(fs::read(&settings).unwrap(), original_settings);
    assert!(!raw_backup.exists());
    assert!(!hook_backup.exists());
    assert_eq!(fs::read(&sentinel_db).unwrap(), sentinel_bytes);

    let second = run();
    assert_eq!(
        second.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&second.stderr)
    );
    let second_payload: Value = serde_json::from_slice(&second.stdout).unwrap();
    assert_eq!(
        second_payload,
        serde_json::json!({ "removed": [], "dataPreserved": true })
    );
    assert_eq!(fs::read(&sentinel_db).unwrap(), sentinel_bytes);
}

#[test]
fn codex_fork_replay_is_deduped_by_pinned_scanner() {
    let Ok(binary) = std::env::var("OPENUSAGE_CCUSAGE_BIN") else {
        eprintln!("OPENUSAGE_CCUSAGE_BIN is not set; the pinned scanner did not run");
        return;
    };
    let root = tempfile::tempdir().unwrap();
    let codex_dir = root.path().join(".codex");
    let day_dir = codex_dir.join("sessions/2026/11/05");
    fs::create_dir_all(&day_dir).unwrap();
    let parent_id = "aaaa1111-aaaa-4aaa-8aaa-111111111111";
    let child_id = "bbbb2222-bbbb-4bbb-8bbb-222222222222";
    let parent_event = serde_json::json!({
        "timestamp": "2026-11-05T12:00:05.000Z",
        "type": "event_msg",
        "payload": {
            "type": "token_count",
            "info": {
                "total_token_usage": {
                    "input_tokens": 10_000,
                    "cached_input_tokens": 2_000,
                    "output_tokens": 1_500,
                    "reasoning_output_tokens": 300,
                    "total_tokens": 11_500
                },
                "last_token_usage": {
                    "input_tokens": 10_000,
                    "cached_input_tokens": 2_000,
                    "output_tokens": 1_500,
                    "reasoning_output_tokens": 300,
                    "total_tokens": 11_500
                },
                "model_context_window": 272_000
            }
        }
    });
    let child_event = serde_json::json!({
        "timestamp": "2026-11-05T12:05:10.000Z",
        "type": "event_msg",
        "payload": {
            "type": "token_count",
            "info": {
                "total_token_usage": {
                    "input_tokens": 12_000,
                    "cached_input_tokens": 2_500,
                    "output_tokens": 1_800,
                    "reasoning_output_tokens": 400,
                    "total_tokens": 13_800
                },
                "last_token_usage": {
                    "input_tokens": 2_000,
                    "cached_input_tokens": 500,
                    "output_tokens": 300,
                    "reasoning_output_tokens": 100,
                    "total_tokens": 2_300
                },
                "model_context_window": 272_000
            }
        }
    });
    let parent_lines = [
        serde_json::json!({
            "timestamp": "2026-11-05T12:00:00.000Z",
            "type": "session_meta",
            "payload": {
                "id": parent_id,
                "cwd": "/home/dev/alpha",
                "originator": "codex_cli_rs",
                "cli_version": "0.166.0"
            }
        }),
        serde_json::json!({
            "timestamp": "2026-11-05T12:00:01.000Z",
            "type": "turn_context",
            "payload": { "cwd": "/home/dev/alpha", "model": "gpt-5-codex" }
        }),
        parent_event.clone(),
    ];
    let child_lines = [
        serde_json::json!({
            "timestamp": "2026-11-05T12:05:00.000Z",
            "type": "session_meta",
            "payload": {
                "id": child_id,
                "forked_from_id": parent_id,
                "cwd": "/home/dev/alpha",
                "originator": "codex_cli_rs",
                "cli_version": "0.166.0"
            }
        }),
        serde_json::json!({
            "timestamp": "2026-11-05T12:05:01.000Z",
            "type": "turn_context",
            "payload": { "cwd": "/home/dev/alpha", "model": "gpt-5-codex" }
        }),
        parent_event,
        child_event,
    ];
    let write_jsonl = |path: &Path, lines: &[Value]| {
        let mut text = String::new();
        for line in lines {
            text.push_str(&line.to_string());
            text.push('\n');
        }
        fs::write(path, text).unwrap();
    };
    write_jsonl(
        &day_dir.join(format!("rollout-2026-11-05T12-00-00-{parent_id}.jsonl")),
        &parent_lines,
    );
    write_jsonl(
        &day_dir.join(format!("rollout-2026-11-05T12-05-00-{child_id}.jsonl")),
        &child_lines,
    );
    // Naive sum across both files counts the replayed parent event twice (25,300 vs 13,800).
    let naive_sum: u64 = parent_lines
        .iter()
        .chain(&child_lines)
        .filter_map(|line| line["payload"]["info"]["last_token_usage"]["total_tokens"].as_u64())
        .sum();
    assert_eq!(naive_sum, 25_300);

    let folder = fs::canonicalize(&codex_dir).unwrap();
    let empty_home = tempfile::tempdir().unwrap();
    let rows = openusage_locallogs::scan(&openusage_locallogs::ScanRequest {
        binary: Path::new(&binary),
        expected_sha256: openusage_locallogs::pinned_sha256("x86_64-unknown-linux-gnu").unwrap(),
        tool: "codex",
        folder: &folder,
        empty_home: empty_home.path(),
        timezone: "UTC",
        since: None,
        timeout: std::time::Duration::from_secs(60),
        max_output: openusage_locallogs::DEFAULT_MAX_OUTPUT,
    })
    .unwrap();
    assert_eq!(rows.len(), 1);
    let row = &rows[0];
    assert_eq!(row.date, "2026-11-05");
    assert_eq!(row.tool, "codex");
    assert_eq!(row.model, "gpt-5-codex");
    assert_eq!(
        (
            row.input_tokens,
            row.output_tokens,
            row.cache_write_tokens,
            row.cache_read_tokens,
            row.total_tokens,
        ),
        (9_500, 1_800, 0, 2_500, 13_800)
    );
}
