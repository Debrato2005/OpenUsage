//! Windows child ownership. Only the synthetic qualification target includes
//! this module until executable, profile and credential isolation are qualified.

use std::{
    ffi::OsStr,
    fs::OpenOptions,
    io::{self, PipeReader, PipeWriter, Read},
    marker::PhantomData,
    mem::{size_of, size_of_val},
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::ExitStatusExt,
    },
    path::Path,
    process::ExitStatus,
    ptr::{null, null_mut},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{
        ERROR_BROKEN_PIPE, ERROR_INSUFFICIENT_BUFFER, HANDLE, HANDLE_FLAG_INHERIT,
        SetHandleInformation, WAIT_OBJECT_0, WAIT_TIMEOUT,
    },
    System::{
        JobObjects::*, Pipes::PeekNamedPipe, SystemInformation::GetSystemWindowsDirectoryW,
        Threading::*,
    },
};

const POLL: Duration = Duration::from_millis(5);
const TERMINATION_TIMEOUT: Duration = Duration::from_secs(2);

pub(crate) struct WindowsProcess {
    // Closing the sole job handle kills all members even on unwind or owner exit.
    job: OwnedHandle,
    process: OwnedHandle,
    pub(crate) stdin: Option<PipeWriter>,
    stdout: Option<PipeReader>,
}

impl WindowsProcess {
    pub(crate) fn spawn(executable: &Path, directory: &Path, args: &[&str]) -> io::Result<Self> {
        if !executable.is_absolute() || !directory.is_absolute() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let application = wide_string(executable.as_os_str())?;
        let cwd = wide_string(directory.as_os_str())?;
        let mut command = command_line(&application[..application.len() - 1], args)?;
        let environment = private_environment(&cwd)?;
        let (child_input, stdin) = io::pipe()?;
        let (stdout, child_output) = io::pipe()?;
        let child_error = OpenOptions::new().write(true).open(r"\\.\NUL")?;
        let job = private_job()?;
        let jobs = [job.as_raw_handle()];
        let stdio = [
            child_input.as_raw_handle(),
            child_output.as_raw_handle(),
            child_error.as_raw_handle(),
        ];
        for handle in stdio {
            // Only the child ends become inheritable. The job and parent ends stay private.
            win32(unsafe {
                SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT)
            })?;
        }
        let mut attributes = Attributes::new(&jobs, &stdio)?;
        let startup = STARTUPINFOEXW {
            StartupInfo: STARTUPINFOW {
                cb: size_of::<STARTUPINFOEXW>() as u32,
                dwFlags: STARTF_USESTDHANDLES,
                hStdInput: stdio[0],
                hStdOutput: stdio[1],
                hStdError: stdio[2],
                ..Default::default()
            },
            lpAttributeList: attributes.as_ptr(),
        };
        let mut info = PROCESS_INFORMATION::default();
        // The kernel assigns the job during creation, before child code can run.
        // Both attribute arrays, their handles and the writable command survive the call.
        win32(unsafe {
            CreateProcessW(
                application.as_ptr(),
                command.as_mut_ptr(),
                null(),
                null(),
                1,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW,
                environment.as_ptr().cast(),
                cwd.as_ptr(),
                &startup.StartupInfo,
                &mut info,
            )
        })?;
        // A successful CreateProcessW transfers both handles to the caller.
        let process = unsafe { OwnedHandle::from_raw_handle(info.hProcess) };
        drop(unsafe { OwnedHandle::from_raw_handle(info.hThread) });
        drop(attributes);
        Ok(Self {
            job,
            process,
            stdin: Some(stdin),
            stdout: Some(stdout),
        })
    }

    pub(crate) fn take_stdout(&mut self) -> Option<PipeReader> {
        self.stdout.take()
    }

    /// A single reader owns the pipe. A silent or stalled writer cannot bypass the deadline.
    pub(crate) fn read_stdout(
        &mut self,
        buffer: &mut [u8],
        deadline: Instant,
    ) -> io::Result<usize> {
        if buffer.is_empty() {
            return Ok(0);
        }
        loop {
            if Instant::now() >= deadline {
                self.terminate()?;
                return Err(io::ErrorKind::TimedOut.into());
            }
            let output = self.stdout.as_mut().ok_or(io::ErrorKind::BrokenPipe)?;
            let mut available = 0;
            // No concurrent read uses this handle. Read at most the bytes already present.
            let peek = unsafe {
                PeekNamedPipe(
                    output.as_raw_handle(),
                    null_mut(),
                    0,
                    null_mut(),
                    &mut available,
                    null_mut(),
                )
            };
            if peek == 0 {
                let error = io::Error::last_os_error();
                return if error.raw_os_error() == Some(ERROR_BROKEN_PIPE as i32) {
                    Ok(0)
                } else {
                    Err(error)
                };
            }
            if available > 0 {
                let count = buffer.len().min(available as usize);
                return output.read(&mut buffer[..count]);
            }
            thread::sleep(POLL.min(deadline.saturating_duration_since(Instant::now())));
        }
    }

    pub(crate) fn cancel(self) -> io::Result<()> {
        self.terminate()
    }

    pub(crate) fn finish(mut self, grace: Duration) -> io::Result<ExitStatus> {
        self.stdin.take();
        // Reserve INFINITE and keep even an excessive caller-provided grace finite.
        let millis = grace.as_millis().min(u128::from(u32::MAX - 1)) as u32;
        let wait = unsafe { WaitForSingleObject(self.process.as_raw_handle(), millis) };
        if wait != WAIT_TIMEOUT && wait != WAIT_OBJECT_0 {
            return Err(io::Error::last_os_error());
        }
        // A root can exit normally while its descendant still holds the output pipe.
        self.terminate()?;
        if wait == WAIT_TIMEOUT {
            return Err(io::ErrorKind::TimedOut.into());
        }
        let mut code = 0;
        win32(unsafe { GetExitCodeProcess(self.process.as_raw_handle(), &mut code) })?;
        Ok(ExitStatus::from_raw(code))
    }

    fn terminate(&self) -> io::Result<()> {
        win32(unsafe { TerminateJobObject(self.job.as_raw_handle(), 1) })?;
        let deadline = Instant::now() + TERMINATION_TIMEOUT;
        loop {
            let mut status = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
            // Query only this job. No PID enumeration or reopening is needed.
            win32(unsafe {
                QueryInformationJobObject(
                    self.job.as_raw_handle(),
                    JobObjectBasicAccountingInformation,
                    (&raw mut status).cast(),
                    size_of_val(&status) as u32,
                    null_mut(),
                )
            })?;
            if status.ActiveProcesses == 0 {
                return Ok(());
            }
            if Instant::now() >= deadline {
                return Err(io::Error::other(
                    "The Windows job still has active processes.",
                ));
            }
            thread::sleep(POLL);
        }
    }
}

fn win32(result: i32) -> io::Result<()> {
    if result == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn private_job() -> io::Result<OwnedHandle> {
    // Null attributes and name create an unnamed, non-inheritable job.
    let raw = unsafe { CreateJobObjectW(null(), null()) };
    if raw.is_null() {
        return Err(io::Error::last_os_error());
    }
    let job = unsafe { OwnedHandle::from_raw_handle(raw) };
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    win32(unsafe {
        SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            size_of_val(&limits) as u32,
        )
    })?;
    Ok(job)
}

// Windows borrows the handle arrays until DeleteProcThreadAttributeList.
struct Attributes<'a> {
    storage: Vec<usize>,
    handles: PhantomData<&'a [HANDLE]>,
}

impl<'a> Attributes<'a> {
    fn new(jobs: &'a [HANDLE; 1], stdio: &'a [HANDLE; 3]) -> io::Result<Self> {
        let mut size = 0;
        let probe = unsafe { InitializeProcThreadAttributeList(null_mut(), 2, 0, &mut size) };
        let error = io::Error::last_os_error();
        if probe != 0 || error.raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER as i32) || size == 0
        {
            return Err(error);
        }
        let mut storage = vec![0usize; size.div_ceil(size_of::<usize>())];
        win32(unsafe {
            InitializeProcThreadAttributeList(storage.as_mut_ptr().cast(), 2, 0, &mut size)
        })?;
        let mut attributes = Self {
            storage,
            handles: PhantomData,
        };
        for (kind, handles) in [
            (PROC_THREAD_ATTRIBUTE_JOB_LIST, jobs.as_slice()),
            (PROC_THREAD_ATTRIBUTE_HANDLE_LIST, stdio.as_slice()),
        ] {
            win32(unsafe {
                UpdateProcThreadAttribute(
                    attributes.as_ptr(),
                    0,
                    kind as usize,
                    handles.as_ptr().cast(),
                    size_of_val(handles),
                    null_mut(),
                    null(),
                )
            })?;
        }
        Ok(attributes)
    }

    fn as_ptr(&mut self) -> LPPROC_THREAD_ATTRIBUTE_LIST {
        self.storage.as_mut_ptr().cast()
    }
}

impl Drop for Attributes<'_> {
    fn drop(&mut self) {
        unsafe { DeleteProcThreadAttributeList(self.as_ptr()) };
    }
}

fn wide_string(value: &OsStr) -> io::Result<Vec<u16>> {
    let mut value: Vec<_> = value.encode_wide().collect();
    if value.contains(&0) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    value.push(0);
    Ok(value)
}

fn command_line(application: &[u16], args: &[&str]) -> io::Result<Vec<u16>> {
    const QUOTE: u16 = b'"' as u16;
    const SLASH: u16 = b'\\' as u16;
    if application.contains(&QUOTE) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut line = vec![QUOTE];
    line.extend_from_slice(application);
    line.push(QUOTE);
    for arg in args {
        line.extend([b' ' as u16, QUOTE]);
        // Microsoft CRT quoting doubles backslashes before a quote or the closing delimiter.
        let mut backslashes = 0;
        for unit in arg.encode_utf16() {
            if unit == 0 {
                return Err(io::ErrorKind::InvalidInput.into());
            }
            if unit == SLASH {
                backslashes += 1;
                continue;
            }
            let count = if unit == QUOTE {
                backslashes * 2 + 1
            } else {
                backslashes
            };
            line.extend(std::iter::repeat_n(SLASH, count));
            line.push(unit);
            backslashes = 0;
        }
        line.extend(std::iter::repeat_n(SLASH, backslashes * 2));
        line.push(QUOTE);
    }
    line.push(0);
    Ok(line)
}

fn private_environment(cwd: &[u16]) -> io::Result<Vec<u16>> {
    // Ask Windows directly. Never copy the parent environment or its profile paths.
    let mut system = vec![0u16; 32768];
    let count = unsafe { GetSystemWindowsDirectoryW(system.as_mut_ptr(), system.len() as u32) };
    if count == 0 {
        return Err(io::Error::last_os_error());
    }
    if count as usize >= system.len() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut block = Vec::new();
    // Windows requires case-insensitive name order and a second NUL at the end.
    for name in [
        "APPDATA",
        "CODEX_HOME",
        "HOME",
        "LOCALAPPDATA",
        "SystemRoot",
        "TEMP",
        "TMP",
        "USERPROFILE",
    ] {
        block.extend(name.encode_utf16());
        block.push(b'=' as u16);
        block.extend_from_slice(if name == "SystemRoot" {
            &system[..=count as usize]
        } else {
            cwd
        });
    }
    block.push(0);
    Ok(block)
}
