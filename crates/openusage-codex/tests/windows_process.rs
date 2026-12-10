// The test executable is also the synthetic child, including its descendants.
// No provider installation, account, script interpreter, or network is involved.
#[cfg(windows)]
#[path = "../src/windows_process.rs"]
mod windows_process;

#[cfg(windows)]
#[path = "fixtures/windows_process_child.rs"]
mod fixture;

#[cfg(windows)]
fn main() {
    if let Some(mode) = std::env::args().nth(1) {
        fixture::child(&mode);
    } else {
        fixture::exercise();
    }
}

#[cfg(not(windows))]
fn main() {
    println!("Windows process ownership checks require a Windows runner.");
}
