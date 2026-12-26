use rusqlite::{auto_extension, ffi};
use std::ffi::{CStr, c_char, c_int, c_uint, c_void};
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};

#[derive(Debug)]
pub struct Query {
    pub sql: String,
    pub steps: i32,
}

// Process-wide so queries executed on helper threads during `sql::measure`
// (for example, `startup_mode` mutex-independence checks) are captured.
static ACTIVE: AtomicBool = AtomicBool::new(false);
static LOG: Mutex<Option<Vec<Query>>> = Mutex::new(None);

fn is_ident_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_' || ch == '$'
}

/// Normalizes SQL outside single-quoted string literals: collapses whitespace,
/// ASCII-lowercases, and strips standalone `main.` schema qualifiers without
/// corrupting string literals or identifiers such as `my_main.col`.
fn normalize_sql(raw: &str) -> String {
    let mut folded = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    let mut in_string = false;
    let mut pending_space = false;
    while let Some(ch) = chars.next() {
        if in_string {
            folded.push(ch);
            if ch == '\'' {
                if chars.peek() == Some(&'\'') {
                    folded.push(chars.next().unwrap());
                } else {
                    in_string = false;
                }
            }
            continue;
        }
        if ch == '\'' {
            if pending_space && !folded.is_empty() {
                folded.push(' ');
            }
            pending_space = false;
            in_string = true;
            folded.push(ch);
            continue;
        }
        if ch.is_whitespace() {
            pending_space = true;
            continue;
        }
        if pending_space && !folded.is_empty() {
            folded.push(' ');
        }
        pending_space = false;
        folded.push(ch.to_ascii_lowercase());
    }

    let mut out = String::with_capacity(folded.len());
    let mut i = 0;
    let mut in_string = false;
    while i < folded.len() {
        let next = folded[i..].chars().next().unwrap();
        if in_string {
            out.push(next);
            i += next.len_utf8();
            if next == '\'' {
                if folded[i..].starts_with('\'') {
                    out.push('\'');
                    i += 1;
                } else {
                    in_string = false;
                }
            }
            continue;
        }
        if next == '\'' {
            in_string = true;
            out.push(next);
            i += 1;
            continue;
        }
        if folded[i..].starts_with("main.") {
            let prev_ok = folded[..i]
                .chars()
                .next_back()
                .is_none_or(|c| !is_ident_char(c));
            let next_ok = folded[i + 5..]
                .chars()
                .next()
                .is_some_and(|n| n.is_ascii_alphabetic() || matches!(n, '_' | '"' | '`' | '['));
            if prev_ok && next_ok {
                i += 5;
                continue;
            }
        }
        out.push(next);
        i += next.len_utf8();
    }
    out
}

// SQLite owns the statement until this callback returns. PROFILE runs once at
// completion, including for cached statements. Discard elapsed time.
unsafe extern "C" fn profile(
    _: c_uint,
    _: *mut c_void,
    stmt: *mut c_void,
    _: *mut c_void,
) -> c_int {
    if stmt.is_null() || !ACTIVE.load(Ordering::Acquire) {
        return ffi::SQLITE_OK;
    }
    let steps = unsafe { ffi::sqlite3_stmt_status(stmt.cast(), ffi::SQLITE_STMTSTATUS_VM_STEP, 1) };
    let sql = unsafe { ffi::sqlite3_sql(stmt.cast()) };
    if sql.is_null() {
        return ffi::SQLITE_OK;
    }
    let normalized = normalize_sql(&unsafe { CStr::from_ptr(sql) }.to_string_lossy());
    // `LOG` is a process-wide `Mutex` (replacing the earlier thread-local `RefCell`).
    // Nothing inside this critical section invokes SQLite, so `lock()` cannot re-enter
    // `profile` and avoids dropping concurrent helper-thread rows under contention.
    let mut guard = LOG.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(log) = guard.as_mut() {
        log.push(Query {
            sql: normalized,
            steps,
        });
    }
    ffi::SQLITE_OK
}

unsafe extern "C" fn install(
    db: *mut ffi::sqlite3,
    _: *mut *mut c_char,
    _: *const ffi::sqlite3_api_routines,
) -> c_int {
    unsafe {
        ffi::sqlite3_trace_v2(
            db,
            ffi::SQLITE_TRACE_PROFILE,
            Some(profile),
            std::ptr::null_mut(),
        )
    }
}

pub fn start() {
    // Each case runs in its own process. This registers only a static callback,
    // never opens or closes the connection passed by SQLite.
    unsafe { auto_extension::register_auto_extension(install).unwrap() };
    let db = rusqlite::Connection::open_in_memory().unwrap();
    let version: String = db
        .query_row("PRAGMA cipher_version", [], |r| r.get(0))
        .unwrap();
    assert!(!version.is_empty());
}

struct Reset;
impl Drop for Reset {
    fn drop(&mut self) {
        ACTIVE.store(false, Ordering::Release);
        *LOG.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

pub fn measure<T>(read: impl FnOnce() -> T) -> (T, Vec<Query>) {
    *LOG.lock().unwrap_or_else(|e| e.into_inner()) = Some(Vec::new());
    ACTIVE.store(true, Ordering::Release);
    let _reset = Reset;
    let result = read();
    ACTIVE.store(false, Ordering::Release);
    let queries = LOG
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .unwrap_or_default();
    (result, queries)
}
