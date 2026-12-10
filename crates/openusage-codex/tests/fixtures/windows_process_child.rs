use super::windows_process::WindowsProcess;
use std::{
    env, fs,
    io::{self, Read, Write},
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation, WAIT_OBJECT_0, WAIT_TIMEOUT},
    System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject},
};

const LIMIT: Duration = Duration::from_secs(10);

pub(super) fn child(mode: &str) {
    let cwd = env::current_dir().unwrap();
    match mode {
        "eof" => {
            for name in [
                "APPDATA",
                "CODEX_HOME",
                "HOME",
                "LOCALAPPDATA",
                "TEMP",
                "TMP",
                "USERPROFILE",
            ] {
                assert_eq!(
                    env::var_os(name).as_deref(),
                    Some(cwd.as_os_str()),
                    "{name}"
                );
            }
            assert!(env::var_os("OPENUSAGE_PARENT_SENTINEL").is_none());
            assert!(env::var_os("PATH").is_none());
            assert_eq!(
                env::args().nth(2).as_deref(),
                Some("two words \"quoted\" and trailing\\")
            );
            let mut request = String::new();
            io::stdin().read_to_string(&mut request).unwrap();
            assert_eq!(request, "synthetic request");
            eprintln!("discarded diagnostic");
            print!("received EOF");
        }
        "tree" | "exit-on-eof" => {
            // Spawn immediately, before the supervisor can observe readiness.
            let mut child = Command::new(env::current_exe().unwrap())
                .arg("descendant")
                .stdin(Stdio::null())
                .stdout(Stdio::inherit())
                .stderr(Stdio::null())
                .spawn()
                .unwrap();
            fs::write("root.tmp", std::process::id().to_string()).unwrap();
            fs::rename("root.tmp", "root").unwrap();
            if mode == "exit-on-eof" {
                io::copy(&mut io::stdin(), &mut io::sink()).unwrap();
                fs::write("root-saw-eof", []).unwrap();
                return;
            }
            child.wait().unwrap();
        }
        "descendant" => {
            print!("descendant ready");
            io::stdout().flush().unwrap();
            fs::write("pid.tmp", std::process::id().to_string()).unwrap();
            fs::rename("pid.tmp", "pid").unwrap();
            thread::sleep(LIMIT * 4);
        }
        "unrelated" => thread::sleep(LIMIT * 6),
        _ => panic!("unexpected fixture mode"),
    }
}

struct Unrelated(Child);

impl Drop for Unrelated {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub(super) fn exercise() {
    // This harness has a single main thread here. Its children receive a new block.
    unsafe { env::set_var("OPENUSAGE_PARENT_SENTINEL", "synthetic") };
    let root = tempfile::tempdir().unwrap();
    let mut unrelated = Unrelated(
        Command::new(env::current_exe().unwrap())
            .arg("unrelated")
            .current_dir(root.path())
            .env_clear()
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap(),
    );
    check_eof();
    for scenario in ["cancel", "timeout", "finish-timeout", "drop", "root-exit"] {
        check_tree(scenario);
        assert!(
            unrelated.0.try_wait().unwrap().is_none(),
            "{scenario} stopped an unrelated process"
        );
        println!("passed {scenario} and unrelated process survival");
    }
}

fn check_eof() {
    let home = tempfile::tempdir().unwrap();
    let (mut reader, writer) = io::pipe().unwrap();
    // This real, inheritable writer is deliberately absent from the startup handle list.
    assert_ne!(
        unsafe {
            SetHandleInformation(
                writer.as_raw_handle(),
                HANDLE_FLAG_INHERIT,
                HANDLE_FLAG_INHERIT,
            )
        },
        0
    );
    let mut child = WindowsProcess::spawn(
        &env::current_exe().unwrap(),
        home.path(),
        &["eof", "two words \"quoted\" and trailing\\"],
    )
    .unwrap();
    drop(writer);
    let (done, receive) = mpsc::channel();
    let observer = thread::spawn(move || done.send(reader.read(&mut [0])).unwrap());
    assert_eq!(
        receive.recv_timeout(LIMIT).unwrap().unwrap(),
        0,
        "child inherited an extra pipe"
    );
    observer.join().unwrap();
    child
        .stdin
        .as_mut()
        .unwrap()
        .write_all(b"synthetic request")
        .unwrap();
    let mut stdout = child.take_stdout().unwrap();
    assert!(child.finish(LIMIT).unwrap().success());
    let mut text = String::new();
    stdout.read_to_string(&mut text).unwrap();
    assert_eq!(text, "received EOF");
    println!("passed EOF, private environment, arguments and handle inheritance");
}

fn observe_fixture(home: &Path, marker: &str) -> OwnedHandle {
    let deadline = Instant::now() + LIMIT;
    let pid = loop {
        if let Ok(text) = fs::read_to_string(home.join(marker)) {
            break text.parse::<u32>().unwrap();
        }
        assert!(Instant::now() < deadline, "{marker} startup exceeded limit");
        thread::sleep(Duration::from_millis(5));
    };
    // Only observe the live fixture that just published readiness in this private directory.
    // This handle cannot terminate a process and stays valid across PID reuse.
    let handle = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) };
    assert!(!handle.is_null());
    let handle = unsafe { OwnedHandle::from_raw_handle(handle) };
    assert_eq!(
        unsafe { WaitForSingleObject(handle.as_raw_handle(), 0) },
        WAIT_TIMEOUT
    );
    handle
}

fn check_tree(scenario: &str) {
    let home = tempfile::tempdir().unwrap();
    let mode = if scenario == "root-exit" {
        "exit-on-eof"
    } else {
        "tree"
    };
    let mut child =
        WindowsProcess::spawn(&env::current_exe().unwrap(), home.path(), &[mode]).unwrap();
    let root = observe_fixture(home.path(), "root");
    let descendant = observe_fixture(home.path(), "pid");
    let deadline = Instant::now() + LIMIT;
    let mut ready = [0; b"descendant ready".len()];
    let mut read = 0;
    while read < ready.len() {
        let count = child.read_stdout(&mut ready[read..], deadline).unwrap();
        assert!(count > 0);
        read += count;
    }
    assert_eq!(&ready, b"descendant ready");
    if scenario == "timeout" {
        let deadline = Instant::now() + Duration::from_millis(50);
        assert_eq!(
            child.read_stdout(&mut [0], deadline).unwrap_err().kind(),
            io::ErrorKind::TimedOut
        );
        // The timed-out read itself must stop the job while its owner is still alive.
        assert_eq!(
            unsafe { WaitForSingleObject(root.as_raw_handle(), 5000) },
            WAIT_OBJECT_0
        );
        assert_eq!(
            unsafe { WaitForSingleObject(descendant.as_raw_handle(), 5000) },
            WAIT_OBJECT_0
        );
    }
    let mut stdout = child.take_stdout().unwrap();
    let (sender, receiver) = mpsc::channel();
    let reader = thread::spawn(move || {
        let mut text = String::new();
        stdout.read_to_string(&mut text).unwrap();
        sender.send(text).unwrap();
    });
    if scenario != "timeout" {
        assert!(matches!(
            receiver.try_recv(),
            Err(mpsc::TryRecvError::Empty)
        ));
    }
    let start = Instant::now();
    match scenario {
        "cancel" => child.cancel().unwrap(),
        "timeout" | "drop" => drop(child),
        "finish-timeout" => assert_eq!(
            child.finish(Duration::from_millis(50)).unwrap_err().kind(),
            io::ErrorKind::TimedOut
        ),
        "root-exit" => {
            assert!(child.finish(LIMIT).unwrap().success());
            assert!(home.path().join("root-saw-eof").exists());
        }
        _ => unreachable!(),
    }
    assert!(
        start.elapsed() < LIMIT,
        "{scenario} exceeded cleanup deadline"
    );
    assert_eq!(
        unsafe { WaitForSingleObject(root.as_raw_handle(), 5000) },
        WAIT_OBJECT_0
    );
    assert_eq!(
        unsafe { WaitForSingleObject(descendant.as_raw_handle(), 5000) },
        WAIT_OBJECT_0
    );
    assert!(receiver.recv_timeout(LIMIT).unwrap().is_empty());
    reader.join().unwrap();
}
