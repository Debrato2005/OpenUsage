use std::{io, ptr, sync::Mutex};

struct State {
    active: usize,
    previous: Option<libc::sigaction>,
}

static STATE: Mutex<State> = Mutex::new(State {
    active: 0,
    previous: None,
});

// A process-directed SIGXFSZ can reach any thread despite the writer's mask.
// A caught disposition resets on exec, unlike SIG_IGN.
extern "C" fn catch_file_size(_: libc::c_int) {}

fn disposition(action: Option<&libc::sigaction>) -> io::Result<libc::sigaction> {
    // All callers pass null (query) or a live sigaction, and the kernel fills old.
    unsafe {
        let mut old = std::mem::zeroed();
        if libc::sigaction(
            libc::SIGXFSZ,
            action.map_or(ptr::null(), ptr::from_ref),
            &mut old,
        ) != 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(old)
    }
}

/// Acquire before creating a pending export and drop after its cleanup or publication.
#[must_use]
pub struct ExportSignalGuard(());

impl ExportSignalGuard {
    pub fn acquire() -> io::Result<Self> {
        let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        if state.active == 0 && disposition(None)?.sa_sigaction == libc::SIG_DFL {
            // Start with an empty mask and no inherited flags.
            let mut action: libc::sigaction = unsafe { std::mem::zeroed() };
            action.sa_sigaction = catch_file_size as *const () as libc::sighandler_t;
            action.sa_flags = libc::SA_RESTART;
            state.previous = Some(disposition(Some(&action))?);
        }
        state.active += 1;
        Ok(Self(()))
    }
}

impl Drop for ExportSignalGuard {
    fn drop(&mut self) {
        let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        state.active -= 1;
        if state.active == 0
            && let Some(previous) = state.previous.take()
            && disposition(None).is_ok_and(|current| {
                current.sa_sigaction == catch_file_size as *const () as libc::sighandler_t
            })
        {
            let _ = disposition(Some(&previous));
        }
    }
}
