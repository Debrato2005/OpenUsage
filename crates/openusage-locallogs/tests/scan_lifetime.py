"""Linux subreaper for the scan_lifetime integration test."""

import ctypes
import fcntl
import os
from pathlib import Path
import select
import signal
import socket
import subprocess
import sys
import time

# PR_SET_CHILD_SUBREAPER lets this supervisor reap even a broken product's orphan.
if ctypes.CDLL(None).prctl(36, 1, 0, 0, 0):
    raise OSError("cannot adopt scanner")
Path("logs").mkdir()
Path("home").mkdir()
scanner = Path("scanner")
scanner.write_text("""#!/usr/bin/python3 -I
import fcntl, os, socket, time
lock = open('../lock', 'w')
fcntl.flock(lock, fcntl.LOCK_EX)
port = socket.socket()
port.bind(('127.0.0.1', 0))
port.listen()
ready = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
ready.sendto(f'{os.getpid()} {port.getsockname()[1]}'.encode(), '../ready')
time.sleep(30)
""")
scanner.chmod(0o700)
with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as ready:
    ready.bind("ready")
    ready.settimeout(10)
    parent = subprocess.Popen([sys.argv[1], "--exact", "scanner_exits_within_five_seconds_of_parent_death"],
                              env={**os.environ, "OPENUSAGE_TEST_SCAN_PARENT": os.getcwd()},
                              start_new_session=True)
    try:
        child, port = map(int, ready.recv(128).split())
        with open("lock") as lock, socket.socket() as probe:
            pidfd = os.pidfd_open(child)
            try:
                assert parent.poll() is None
                assert not select.select([pidfd], [], [], 0)[0], "scanner exited before SIGKILL"
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    pass
                else:
                    raise AssertionError("scanner did not hold its lock")
                deadline = time.monotonic() + 5
                parent.kill()
                assert parent.wait(timeout=2) == -signal.SIGKILL
                if not select.select([pidfd], [], [], max(0, deadline - time.monotonic()))[0]:
                    raise AssertionError("scanner still alive five seconds after SIGKILL")
                assert os.waitpid(child, 0)[0] == child
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                probe.bind(("127.0.0.1", port))
                assert time.monotonic() <= deadline
            finally:
                # A scanner in a different process group survives killpg. A pidfd cannot target a reused PID.
                try:
                    signal.pidfd_send_signal(pidfd, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                finally:
                    os.close(pidfd)
    finally:
        try:
            os.killpg(parent.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        parent.wait(timeout=2)
        try:
            while True:
                os.waitpid(-1, 0)
        except ChildProcessError:
            pass
