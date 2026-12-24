//! The async runtime for D-Bus calls. Linux only: other systems use no async calls here.
use std::{future::Future, sync::OnceLock};
use tokio::runtime::{Builder, Handle, Runtime};

/// The pool stays small, because the app is idle in the tray most of the time.
pub fn handle() -> &'static Handle {
    static RUNTIME: OnceLock<Runtime> = OnceLock::new();
    RUNTIME
        .get_or_init(|| {
            Builder::new_multi_thread()
                .worker_threads(2)
                .max_blocking_threads(16)
                .enable_all()
                .build()
                .expect("Failed to start the async runtime")
        })
        .handle()
}

pub(crate) fn block_on<F: Future>(future: F) -> F::Output {
    handle().block_on(future)
}
