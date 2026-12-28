#[allow(dead_code)]
#[path = "../enospc/seed.rs"]
pub mod seed;

pub fn matrix(home: &std::path::Path, binary: &std::path::Path, mode: &str) {
    let script = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/support/interrupted/check.py");
    assert!(
        std::process::Command::new("python3")
            .args(["-I", "-B"])
            .arg(script)
            .arg(binary)
            .arg(mode)
            .current_dir(home)
            .status()
            .unwrap()
            .success()
    );
}
