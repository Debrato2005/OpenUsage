#!/usr/bin/env python3
"""Slice 3b, AT-62. Report every open or read of the watched paths.

Usage: access-watch.py READY_FILE PATH...
Each PATH is a file or a folder. The script watches it with inotify, writes READY_FILE
when all watches exist and then prints one JSON line for each open or read event:
{"path": "...", "event": "open" | "access"}. It stops on SIGTERM. inotify sees access by
every process, so the test must not touch the watched paths while this runs.
"""
import ctypes
import json
import os
import select
import signal
import struct
import sys

IN_ACCESS = 0x00000001
IN_OPEN = 0x00000020
libc = ctypes.CDLL('libc.so.6', use_errno=True)


def main():
    ready, paths = sys.argv[1], sys.argv[2:]
    fd = libc.inotify_init1(os.O_NONBLOCK | os.O_CLOEXEC)
    if fd < 0:
        sys.exit('inotify_init1 failed: errno %d' % ctypes.get_errno())
    watches = {}
    for path in paths:
        wd = libc.inotify_add_watch(fd, os.fsencode(path), IN_OPEN | IN_ACCESS)
        if wd < 0:
            sys.exit('inotify_add_watch %s failed: errno %d' % (path, ctypes.get_errno()))
        watches[wd] = path
    with open(ready, 'w', encoding='utf-8') as marker:
        marker.write('ready\n')
    stop = []
    signal.signal(signal.SIGTERM, lambda *_: stop.append(True))
    header = struct.calcsize('iIII')
    while not stop:
        try:
            readable, _, _ = select.select([fd], [], [], 0.2)
        except InterruptedError:
            continue
        if not readable:
            continue
        data = os.read(fd, 65536)
        offset = 0
        while offset < len(data):
            wd, mask, _, size = struct.unpack_from('iIII', data, offset)
            name = data[offset + header:offset + header + size].rstrip(b'\0').decode('utf-8', 'replace')
            offset += header + size
            path = os.path.join(watches.get(wd, '?'), name) if name else watches.get(wd, '?')
            event = 'open' if mask & IN_OPEN else 'access'
            print(json.dumps({'path': path, 'event': event}), flush=True)


if __name__ == '__main__':
    main()
