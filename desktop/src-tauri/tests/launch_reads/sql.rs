use rusqlite::{auto_extension, ffi};
use std::cell::RefCell;
use std::ffi::{CStr, c_char, c_int, c_uint, c_void};

#[derive(Debug)]
pub struct Query {
    pub sql: String,
    pub steps: i32,
}

thread_local! {
    static LOG: RefCell<Option<Vec<Query>>> = const { RefCell::new(None) };
}

// SQLite owns the statement until this callback returns. PROFILE runs once at
// completion, including for cached statements. Discard elapsed time.
unsafe extern "C" fn profile(
    _: c_uint,
    _: *mut c_void,
    stmt: *mut c_void,
    _: *mut c_void,
) -> c_int {
    let steps = unsafe { ffi::sqlite3_stmt_status(stmt.cast(), ffi::SQLITE_STMTSTATUS_VM_STEP, 1) };
    let _ = LOG.try_with(|log| {
        if let Some(log) = log.borrow_mut().as_mut() {
            unsafe {
                let sql = ffi::sqlite3_sql(stmt.cast());
                if !sql.is_null() {
                    log.push(Query {
                        sql: CStr::from_ptr(sql)
                            .to_string_lossy()
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ")
                            .to_ascii_lowercase()
                            .replace("main.", ""),
                        steps,
                    });
                }
            }
        }
    });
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

pub fn measure<T>(read: impl FnOnce() -> T) -> (T, Vec<Query>) {
    LOG.set(Some(Vec::new()));
    let result = read();
    let queries = LOG.take().unwrap();
    (result, queries)
}
