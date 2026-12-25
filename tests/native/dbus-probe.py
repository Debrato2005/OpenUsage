#!/usr/bin/env python3
"""Private synthetic session D-Bus probe for notifications (OU-ALERT-*) and sleep inhibitors (OU-REL-010).
Works under any private fixture root (including tests/acceptance.sh /tmp/ou-*/n). Never uses the host bus."""
import json
import os
from pathlib import Path
import signal
import sys

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

os.umask(0o077)
root = Path(sys.argv[1]).resolve()
assert root.is_dir() and not root.is_symlink()
assert root.stat().st_uid == os.getuid() and (root.stat().st_mode & 0o777) == 0o700
bus_addr = os.environ.get('DBUS_SESSION_BUS_ADDRESS', '')
assert bus_addr.startswith(f'unix:path={root}/runtime/'), f'unexpected bus {bus_addr}'
control = root / 'control'
assert control.is_dir() and not control.is_symlink()
notif_log = control / 'notifications.jsonl'
inhib_log = control / 'inhibitors.jsonl'


def append_jsonl(path: Path, record: dict) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW, 0o600)
    try:
        os.write(fd, (json.dumps(record) + '\n').encode('utf-8'))
        os.fsync(fd)
    finally:
        os.close(fd)


loop = GLib.MainLoop()
DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus(private=True)


class Notifications(dbus.service.Object):
    def __init__(self):
        self.bus_name = dbus.service.BusName('org.freedesktop.Notifications', bus=bus, do_not_queue=True)
        super().__init__(self.bus_name, '/org/freedesktop/Notifications')
        self.count = 0

    @dbus.service.method('org.freedesktop.Notifications', in_signature='', out_signature='as')
    def GetCapabilities(self):
        return ['body', 'body-markup']

    @dbus.service.method('org.freedesktop.Notifications', in_signature='', out_signature='ssss')
    def GetServerInformation(self):
        return ('OpenUsage probe', 'OpenUsage test harness', '1', '1.2')

    @dbus.service.method('org.freedesktop.Notifications', in_signature='susssasa{sv}i', out_signature='u')
    def Notify(self, application, replaces, icon, title, body, actions, hints, timeout):
        self.count += 1
        append_jsonl(notif_log, {
            'id': self.count,
            'application': str(application),
            'title': str(title),
            'body': str(body),
        })
        return dbus.UInt32(self.count)


class ScreenSaverInhibit(dbus.service.Object):
    def __init__(self):
        self.bus_name = dbus.service.BusName('org.freedesktop.ScreenSaver', bus=bus, do_not_queue=True)
        super().__init__(self.bus_name, '/org/freedesktop/ScreenSaver')
        self.cookie = 0

    @dbus.service.method('org.freedesktop.ScreenSaver', in_signature='ss', out_signature='u')
    def Inhibit(self, app, reason):
        self.cookie += 1
        append_jsonl(inhib_log, {'iface': 'org.freedesktop.ScreenSaver', 'app': str(app), 'reason': str(reason)})
        return dbus.UInt32(self.cookie)


class PowerManagementInhibit(dbus.service.Object):
    def __init__(self):
        self.bus_name = dbus.service.BusName('org.freedesktop.PowerManagement.Inhibit', bus=bus, do_not_queue=True)
        super().__init__(self.bus_name, '/org/freedesktop/PowerManagement/Inhibit')
        self.cookie = 0

    @dbus.service.method('org.freedesktop.PowerManagement.Inhibit', in_signature='ss', out_signature='u')
    def Inhibit(self, app, reason):
        self.cookie += 1
        append_jsonl(inhib_log, {'iface': 'org.freedesktop.PowerManagement.Inhibit', 'app': str(app), 'reason': str(reason)})
        return dbus.UInt32(self.cookie)


class GnomeSessionInhibit(dbus.service.Object):
    def __init__(self):
        self.bus_name = dbus.service.BusName('org.gnome.SessionManager', bus=bus, do_not_queue=True)
        super().__init__(self.bus_name, '/org/gnome/SessionManager')
        self.cookie = 0

    @dbus.service.method('org.gnome.SessionManager', in_signature='susu', out_signature='u')
    def Inhibit(self, app, toplevel, reason, flags):
        self.cookie += 1
        append_jsonl(inhib_log, {'iface': 'org.gnome.SessionManager', 'app': str(app), 'reason': str(reason), 'flags': int(flags)})
        return dbus.UInt32(self.cookie)


_services = [Notifications(), ScreenSaverInhibit(), PowerManagementInhibit(), GnomeSessionInhibit()]
signal.signal(signal.SIGTERM, lambda *_: loop.quit())
print('dbus-probe-ready', flush=True)
try:
    loop.run()
finally:
    bus.close()
