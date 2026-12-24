#!/usr/bin/env python3
"""Private synthetic tray host on the fixture's private session bus. Never connects to a user bus.

serve ROOT          Own org.kde.StatusNotifierWatcher and record registered items.
read ROOT           Print the registered item's label, icon file and menu labels as JSON.
count ROOT          Print how many registered items still have a live owner on the bus.
click ROOT LABEL    Send a dbusmenu click to the enabled menu item with that label.
aim ROOT            Hold the current item, then obey the lines on stdin. "MS LABEL" clicks after that many
                    milliseconds and prints "answered", "unanswered" (the app took the click and left the
                    bus) or "refused" (the app was gone). "gone" prints after how many milliseconds the
                    item left the bus.
"""
import json
import os
from pathlib import Path
import signal
import sys
import time

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

os.umask(0o077)
mode, root = sys.argv[1], Path(sys.argv[2])
repository = Path(__file__).resolve().parents[2]
# The trusted runner gives a short folder of its own (private-fixture.mjs).
temporary = Path(os.environ.get('OPENUSAGE_NATIVE_FIXTURE_ROOT') or repository / '.recovery/tmp').resolve()
assert root.resolve() == root and root.parent == temporary
assert root.name.startswith('n-') and not root.is_symlink()
assert root.stat().st_uid == os.getuid() and root.stat().st_mode & 0o777 == 0o700
assert os.environ['DBUS_SESSION_BUS_ADDRESS'].startswith(f'unix:path={root}/runtime/')
control = root / 'control'
assert control.is_dir() and not control.is_symlink()
record = control / 'tray-items.json'
WATCHER = 'org.kde.StatusNotifierWatcher'
ITEM = 'org.kde.StatusNotifierItem'
MENU = 'com.canonical.dbusmenu'


def serve():
    DBusGMainLoop(set_as_default=True)
    loop = GLib.MainLoop()
    bus = dbus.SessionBus(private=True)
    name = dbus.service.BusName(WATCHER, bus=bus, do_not_queue=True)
    items = []

    class Watcher(dbus.service.Object):
        def __init__(self):
            super().__init__(name, '/StatusNotifierWatcher')

        @dbus.service.method(WATCHER, in_signature='s', out_signature='', sender_keyword='sender')
        def RegisterStatusNotifierItem(self, service, sender=None):
            path = service if service.startswith('/') else '/StatusNotifierItem'
            owner = sender if service.startswith('/') else service
            items.append({'service': str(owner), 'path': str(path)})
            record.write_text(json.dumps(items))
            self.StatusNotifierItemRegistered(f'{owner}{path}')

        @dbus.service.method(WATCHER, in_signature='s', out_signature='')
        def RegisterStatusNotifierHost(self, service):
            pass

        @dbus.service.signal(WATCHER, signature='s')
        def StatusNotifierItemRegistered(self, service):
            pass

        @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature='ss', out_signature='v')
        def Get(self, interface, prop):
            return self.GetAll(interface)[prop]

        @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature='s', out_signature='a{sv}')
        def GetAll(self, interface):
            return {'RegisteredStatusNotifierItems': dbus.Array([f"{i['service']}{i['path']}" for i in items], signature='s'),
                    'IsStatusNotifierHostRegistered': True, 'ProtocolVersion': dbus.Int32(0)}

    _watcher = Watcher()
    signal.signal(signal.SIGTERM, lambda *_: loop.quit())
    print('private-tray-host-ready', flush=True)
    try:
        loop.run()
    finally:
        bus.close()


def item():
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if record.exists():
            items = json.loads(record.read_text())
            if items:
                return items[-1]
        time.sleep(0.2)
    raise SystemExit('No tray item registered.')


def layout(bus, registered):
    proxy = bus.get_object(registered['service'], registered['path'])
    props = proxy.GetAll(ITEM, dbus_interface=dbus.PROPERTIES_IFACE)
    menu = bus.get_object(registered['service'], str(props['Menu']))
    _, (_, _, children) = menu.GetLayout(0, -1, dbus.Array([], signature='s'), dbus_interface=MENU)
    entries = []
    for child in children:
        cid, cprops, _ = child
        entries.append({'id': int(cid), 'label': str(cprops.get('label', '')).replace('_', '', 1) if 'label' in cprops else None,
                        'enabled': bool(cprops.get('enabled', True)), 'separator': cprops.get('type') == 'separator'})
    return props, menu, entries


def read():
    bus = dbus.SessionBus(private=True)
    registered = item()
    props, _, entries = layout(bus, registered)
    name = str(props.get('IconName', ''))
    icon = Path(name) if name.startswith('/') else Path(str(props.get('IconThemePath', ''))) / f'{name}.png'
    print(json.dumps({'status': str(props.get('Status', '')), 'label': str(props.get('XAyatanaLabel', '')),
                      'icon': str(icon) if icon.is_file() else None, 'menu': [e for e in entries if not e['separator']]}))


def count():
    bus = dbus.SessionBus(private=True)
    items = json.loads(record.read_text()) if record.exists() else []
    print(len({(i['service'], i['path']) for i in items if bus.name_has_owner(i['service'])}))


def send(menu, entries, label):
    match = [e for e in entries if e['label'] == label and e['enabled']]
    assert len(match) == 1, f'No single enabled menu item {label!r}: {entries}'
    menu.Event(dbus.Int32(match[0]['id']), 'clicked', dbus.String('', variant_level=1), dbus.UInt32(int(time.time())), dbus_interface=MENU)


def click(label):
    bus = dbus.SessionBus(private=True)
    registered = item()
    _, menu, entries = layout(bus, registered)
    try:
        send(menu, entries, label)
    except dbus.DBusException as error:
        # Quit can end the application before it answers the click. A silent application that is still on the bus is a fault.
        if error.get_dbus_name() != 'org.freedesktop.DBus.Error.NoReply' or bus.name_has_owner(registered['service']):
            raise
    print(json.dumps({'clicked': label}))


# A new helper takes 100 ms to start and to read the menu. The moment under test lasts 10 ms.
def aim():
    bus = dbus.SessionBus(private=True)
    registered = item()
    _, menu, entries = layout(bus, registered)
    print('ready', flush=True)
    for line in sys.stdin:
        began = time.monotonic()
        wait, _, label = line.strip().partition(' ')
        if wait == 'gone':
            while bus.name_has_owner(registered['service']):
                time.sleep(0.001)
            print(round((time.monotonic() - began) * 1000), flush=True)
            continue
        time.sleep(float(wait) / 1000)
        try:
            send(menu, entries, label)
            print('answered', flush=True)
        except dbus.DBusException as error:
            names = {'NoReply': 'unanswered', 'ServiceUnknown': 'refused', 'NameHasNoOwner': 'refused', 'UnknownObject': 'refused'}
            print(names[error.get_dbus_name().rsplit('.', 1)[1]], flush=True)


if mode == 'serve':
    serve()
elif mode == 'read':
    read()
elif mode == 'count':
    count()
elif mode == 'click':
    click(sys.argv[3])
elif mode == 'aim':
    aim()
else:
    raise SystemExit(f'Unknown mode {mode}')
