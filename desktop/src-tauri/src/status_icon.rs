//! The tray icon on Linux: a StatusNotifierItem with a menu, both over D-Bus. The background
//! program has no window toolkit, so both programs use this one and the tray stays the same.
use crate::{
    handover::{IDENTIFIER, data_folder},
    runtime,
    tray::{Action, ICON_SIZE, Icon, Rendered, meter_icon},
};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
    pin::Pin,
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::sync::Notify;
use zbus::{
    Connection, MessageStream, connection,
    export::futures_core::Stream,
    fdo::DBusProxy,
    interface,
    message::Type,
    object_server::{InterfaceRef, SignalEmitter},
    zvariant::{ObjectPath, OwnedValue, Value},
};

const WATCHER: &str = "org.kde.StatusNotifierWatcher";
const ITEM_PATH: &str = "/org/ayatana/NotificationItem/openusage";
const MENU_PATH: &str = "/org/ayatana/NotificationItem/openusage/Menu";
const RECONNECT: Duration = Duration::from_secs(60);
/// How long the last clicks may take before the program changes.
const LAST_CLICKS: Duration = Duration::from_secs(1);
const LABEL_GUIDE: &str = "100%?";
/// Menu IDs. An action keeps its ID when the number of lines changes under an open menu.
const ACTIONS: [(i32, Action); 4] = [
    (1, Action::Panel),
    (2, Action::Dashboard),
    (3, Action::Refresh),
    (4, Action::Quit),
];
/// The calls of a host that can ask for an action.
const CLICKS: [&str; 3] = ["Activate", "Event", "EventGroup"];
const FIRST_LINE: i32 = 100;

type Pixmap = (i32, i32, Vec<u8>);
type Properties = HashMap<String, Value<'static>>;
type Node = (i32, Properties, Vec<Value<'static>>);

#[derive(Default)]
struct Content {
    shown: Option<Rendered>,
    icon: Option<PathBuf>,
    revision: u32,
}

struct Shared {
    directory: PathBuf,
    content: Mutex<Content>,
    changed: Notify,
    hosted: AtomicBool,
    /// The calls of `CLICKS` that this connection has finished.
    handled: AtomicUsize,
    closing: AtomicBool,
    close: Notify,
    closed: Notify,
    act: Box<dyn Fn(Action) + Send + Sync>,
}

impl Shared {
    fn content(&self) -> MutexGuard<'_, Content> {
        self.content.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn label(&self) -> String {
        let content = self.content();
        let shown = content.shown.as_ref();
        shown.and_then(|s| s.title.clone()).unwrap_or_default()
    }
}

/// The private folder for the picture of the icon: the runtime folder, or the data folder without
/// one.
pub fn folder() -> PathBuf {
    std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute() && path.is_dir())
        .map_or_else(data_folder, |path| path.join(IDENTIFIER))
}

pub struct StatusIcon(Arc<Shared>);

impl StatusIcon {
    /// `directory` holds the picture of the icon, for the hosts that read only a file.
    pub fn start(directory: PathBuf, act: impl Fn(Action) + Send + Sync + 'static) -> Self {
        let shared = Arc::new(Shared {
            directory,
            content: Mutex::default(),
            changed: Notify::new(),
            hosted: AtomicBool::new(false),
            handled: AtomicUsize::new(0),
            closing: AtomicBool::new(false),
            close: Notify::new(),
            closed: Notify::new(),
            act: Box::new(act),
        });
        let owned = shared.clone();
        runtime::handle().spawn(async move {
            loop {
                let _ = serve(&owned).await;
                owned.hosted.store(false, Ordering::Release);
                if !owned.closing.load(Ordering::Acquire) {
                    let _ = tokio::time::timeout(RECONNECT, owned.close.notified()).await;
                }
                if owned.closing.load(Ordering::Acquire) {
                    owned.closed.notify_one();
                    return;
                }
            }
        });
        Self(shared)
    }
}

impl Icon for StatusIcon {
    fn show(&self, content: &Rendered) -> bool {
        let previous = {
            let current = self.0.content();
            let same = current
                .shown
                .as_ref()
                .is_some_and(|s| s.meter == content.meter);
            (current.icon.clone(), same)
        };
        let icon = match previous {
            (Some(icon), true) => Some(icon),
            (previous, _) => picture(&self.0.directory, content.meter, previous.as_deref()).ok(),
        };
        let mut current = self.0.content();
        current.icon = icon;
        current.shown = Some(content.clone());
        current.revision += 1;
        drop(current);
        self.0.changed.notify_one();
        true
    }

    fn hosted(&self) -> bool {
        self.0.hosted.load(Ordering::Acquire)
    }

    fn close(&self) {
        self.0.closing.store(true, Ordering::Release);
        self.0.close.notify_one();
        let closed =
            async { tokio::time::timeout(LAST_CLICKS * 2, self.0.closed.notified()).await };
        let _ = runtime::block_on(closed);
    }
}

async fn next<S: Stream + Unpin>(stream: &mut S) -> Option<S::Item> {
    std::future::poll_fn(|context| Pin::new(&mut *stream).poll_next(context)).await
}

/// How many clicks the bus gave to this program until the connection ended.
async fn count_clicks(mut calls: MessageStream) -> usize {
    let mut clicks = 0;
    while let Some(Ok(message)) = next(&mut calls).await {
        let member = message.header().member().map(|member| member.to_string());
        if message.message_type() == Type::MethodCall
            && member.is_some_and(|member| CLICKS.contains(&member.as_str()))
        {
            clicks += 1;
        }
    }
    clicks
}

/// Shows the icon until the session bus goes away or `close` is called. The bus can hold clicks
/// for this program that it has not read. So `close` ends only the sending side, and the bus then
/// ends the other one after the last click (OU-UI-022).
async fn serve(shared: &Arc<Shared>) -> zbus::Result<()> {
    shared.handled.store(0, Ordering::Release);
    let connection = connection::Builder::session()?
        .serve_at(ITEM_PATH, Item(shared.clone()))?
        .serve_at(MENU_PATH, Menu(shared.clone()))?
        .build()
        .await?;
    let bus = DBusProxy::new(&connection).await?;
    let mut owners = bus
        .receive_name_owner_changed_with_args(&[(0, WATCHER)])
        .await?;
    // Nobody knows the name of this connection before `register`, so no click came yet.
    let clicks = runtime::handle().spawn(count_clicks(MessageStream::from(&connection)));
    let closer = {
        let (connection, shared) = (connection.clone(), shared.clone());
        runtime::handle().spawn(async move {
            shared.close.notified().await;
            let _ = connection.close().await;
        })
    };
    let announcer = runtime::handle().spawn(announce(connection.clone(), shared.clone()));
    register(&connection, shared).await;
    while let Some(change) = next(&mut owners).await {
        // A panel that starts later or again needs the icon again.
        if change.args().is_ok_and(|args| args.new_owner.is_some()) {
            register(&connection, shared).await;
        } else {
            shared.hosted.store(false, Ordering::Release);
        }
    }
    announcer.abort();
    closer.abort();
    let arrived = clicks.await.unwrap_or(0);
    let last = async {
        while shared.handled.load(Ordering::Acquire) < arrived {
            tokio::time::sleep(Duration::from_millis(1)).await;
        }
    };
    let _ = tokio::time::timeout(LAST_CLICKS, last).await;
    Ok(())
}

async fn register(connection: &Connection, shared: &Shared) {
    let reply = connection
        .call_method(
            Some(WATCHER),
            "/StatusNotifierWatcher",
            Some(WATCHER),
            "RegisterStatusNotifierItem",
            &(ITEM_PATH,),
        )
        .await;
    shared.hosted.store(reply.is_ok(), Ordering::Release);
}

/// Tells the host about each new content.
async fn announce(connection: Connection, shared: Arc<Shared>) -> zbus::Result<()> {
    let server = connection.object_server();
    let item: InterfaceRef<Item> = server.interface(ITEM_PATH).await?;
    let menu: InterfaceRef<Menu> = server.interface(MENU_PATH).await?;
    loop {
        shared.changed.notified().await;
        let revision = shared.content().revision;
        let emitter = item.signal_emitter();
        Item::new_icon(emitter).await?;
        Item::new_tool_tip(emitter).await?;
        Item::x_ayatana_new_label(emitter, &shared.label(), LABEL_GUIDE).await?;
        Menu::layout_updated(menu.signal_emitter(), revision, 0).await?;
    }
}

struct Item(Arc<Shared>);

#[interface(name = "org.kde.StatusNotifierItem")]
impl Item {
    #[zbus(property)]
    fn category(&self) -> &str {
        "ApplicationStatus"
    }
    #[zbus(property)]
    fn id(&self) -> &str {
        "openusage"
    }
    #[zbus(property)]
    fn title(&self) -> &str {
        "OpenUsage"
    }
    #[zbus(property)]
    fn status(&self) -> &str {
        "Active"
    }
    #[zbus(property)]
    fn window_id(&self) -> i32 {
        0
    }
    #[zbus(property)]
    fn icon_theme_path(&self) -> String {
        self.0.directory.to_string_lossy().into_owned()
    }
    #[zbus(property)]
    fn icon_name(&self) -> String {
        let content = self.0.content();
        let icon = content.icon.as_ref();
        icon.map(|path| path.to_string_lossy().into_owned())
            .unwrap_or_default()
    }
    #[zbus(property)]
    fn icon_pixmap(&self) -> Vec<Pixmap> {
        let meter = self.0.content().shown.as_ref().and_then(|s| s.meter);
        let argb = meter_icon(meter)
            .as_chunks::<4>()
            .0
            .iter()
            .flat_map(|p| [p[3], p[0], p[1], p[2]])
            .collect();
        vec![(ICON_SIZE as i32, ICON_SIZE as i32, argb)]
    }
    #[zbus(property)]
    fn overlay_icon_name(&self) -> &str {
        ""
    }
    #[zbus(property)]
    fn attention_icon_name(&self) -> &str {
        ""
    }
    #[zbus(property)]
    fn tool_tip(&self) -> (String, Vec<Pixmap>, String, String) {
        let content = self.0.content();
        let line = content.shown.as_ref().and_then(|s| s.lines.first());
        let text = line.cloned().unwrap_or_else(|| "OpenUsage".into());
        (String::new(), Vec::new(), text, String::new())
    }
    #[zbus(property)]
    fn item_is_menu(&self) -> bool {
        true
    }
    #[zbus(property)]
    fn menu(&self) -> ObjectPath<'static> {
        ObjectPath::from_static_str_unchecked(MENU_PATH)
    }
    #[zbus(property, name = "XAyatanaLabel")]
    fn label(&self) -> String {
        self.0.label()
    }
    #[zbus(property, name = "XAyatanaLabelGuide")]
    fn label_guide(&self) -> &str {
        LABEL_GUIDE
    }

    /// For the hosts that do not open the menu on a click.
    fn activate(&self, _x: i32, _y: i32) {
        (self.0.act)(Action::Panel);
        self.0.handled.fetch_add(1, Ordering::AcqRel);
    }
    fn secondary_activate(&self, _x: i32, _y: i32) {}
    fn context_menu(&self, _x: i32, _y: i32) {}
    fn scroll(&self, _delta: i32, _orientation: &str) {}

    #[zbus(signal)]
    async fn new_icon(emitter: &SignalEmitter<'_>) -> zbus::Result<()>;
    #[zbus(signal)]
    async fn new_tool_tip(emitter: &SignalEmitter<'_>) -> zbus::Result<()>;
    #[zbus(signal, name = "XAyatanaNewLabel")]
    async fn x_ayatana_new_label(
        emitter: &SignalEmitter<'_>,
        label: &str,
        guide: &str,
    ) -> zbus::Result<()>;
}

struct Menu(Arc<Shared>);

impl Menu {
    /// Every entry with its ID and properties, from top to bottom.
    fn entries(&self) -> Vec<(i32, Properties)> {
        let content = self.0.content();
        let Some(shown) = content.shown.as_ref() else {
            return Vec::new();
        };
        let entries = shown.menu().into_iter().zip(FIRST_LINE..);
        entries
            .map(|(entry, line)| {
                let Some(entry) = entry else {
                    let kind = ("type".into(), Value::from("separator"));
                    return (line, Properties::from([kind]));
                };
                let id = ACTIONS
                    .iter()
                    .find(|(_, action)| Some(*action) == entry.action)
                    .map_or(line, |(id, _)| *id);
                // One underscore marks an access key in this protocol.
                let label = Value::from(entry.label.replace('_', "__"));
                let mut properties = Properties::from([("label".into(), label)]);
                if entry.action.is_none() {
                    properties.insert("enabled".into(), Value::from(false));
                }
                (id, properties)
            })
            .collect()
    }

    fn click(&self, id: i32, event: &str) {
        if event == "clicked"
            && let Some((_, action)) = ACTIONS.iter().find(|(known, _)| *known == id)
        {
            (self.0.act)(*action);
        }
    }
}

#[interface(name = "com.canonical.dbusmenu")]
impl Menu {
    #[zbus(property)]
    fn version(&self) -> u32 {
        3
    }
    #[zbus(property)]
    fn text_direction(&self) -> &str {
        "ltr"
    }
    #[zbus(property)]
    fn status(&self) -> &str {
        "normal"
    }
    #[zbus(property)]
    fn icon_theme_path(&self) -> Vec<String> {
        Vec::new()
    }

    fn get_layout(&self, parent: i32, depth: i32, _names: Vec<String>) -> (u32, Node) {
        let revision = self.0.content().revision;
        let mut entries = self.entries();
        if parent != 0 {
            let own = entries.into_iter().find(|(id, _)| *id == parent);
            let properties = own.map(|(_, properties)| properties).unwrap_or_default();
            return (revision, (parent, properties, Vec::new()));
        }
        if depth == 0 {
            entries.clear();
        }
        let children = entries
            .into_iter()
            .map(|(id, properties)| {
                let none: Vec<Value<'static>> = Vec::new();
                Value::new((id, properties, none))
            })
            .collect();
        let kind = ("children-display".into(), Value::from("submenu"));
        (revision, (0, Properties::from([kind]), children))
    }

    fn get_group_properties(&self, ids: Vec<i32>, _names: Vec<String>) -> Vec<(i32, Properties)> {
        let mut entries = self.entries();
        entries.retain(|(id, _)| ids.is_empty() || ids.contains(id));
        entries
    }

    fn get_property(&self, id: i32, name: &str) -> zbus::fdo::Result<OwnedValue> {
        self.entries()
            .into_iter()
            .find(|(known, _)| *known == id)
            .and_then(|(_, mut properties)| properties.remove(name))
            .and_then(|value| OwnedValue::try_from(value).ok())
            .ok_or_else(|| zbus::fdo::Error::InvalidArgs("Unknown property".into()))
    }

    fn event(&self, id: i32, event: &str, _data: Value<'_>, _time: u32) {
        self.click(id, event);
        self.0.handled.fetch_add(1, Ordering::AcqRel);
    }

    fn event_group(&self, events: Vec<(i32, String, OwnedValue, u32)>) -> Vec<i32> {
        for (id, event, _, _) in events {
            self.click(id, &event);
        }
        self.0.handled.fetch_add(1, Ordering::AcqRel);
        Vec::new()
    }

    fn about_to_show(&self, _id: i32) -> bool {
        false
    }

    fn about_to_show_group(&self, _ids: Vec<i32>) -> (Vec<i32>, Vec<i32>) {
        (Vec::new(), Vec::new())
    }

    #[zbus(signal)]
    async fn layout_updated(
        emitter: &SignalEmitter<'_>,
        revision: u32,
        parent: i32,
    ) -> zbus::Result<()>;
}

/// Writes the icon as a PNG and keeps `previous`, which a host can still be reading. The name
/// changes with the picture, because a host keeps a picture for its name.
fn picture(
    directory: &Path,
    meter: Option<(u8, bool)>,
    previous: Option<&Path>,
) -> std::io::Result<PathBuf> {
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(directory)?;
    let name = match meter {
        Some((remaining, marked)) => {
            format!(
                "tray-{remaining}{}.png",
                if marked { "-marked" } else { "" }
            )
        }
        None => "tray-none.png".into(),
    };
    let path = directory.join(name);
    for old in fs::read_dir(directory)?.flatten().map(|entry| entry.path()) {
        let ours = old
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with("tray-") && name.ends_with(".png"));
        if ours && Some(old.as_path()) != previous {
            let _ = fs::remove_file(old);
        }
    }
    let _ = fs::remove_file(&path);
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)?
        .write_all(&png(&meter_icon(meter), ICON_SIZE))?;
    Ok(path)
}

/// A square RGBA picture as a PNG without compression.
fn png(rgba: &[u8], size: u32) -> Vec<u8> {
    fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
        out.extend((data.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend(kind);
        out.extend(data);
        let mut crc = u32::MAX;
        for byte in &out[start..] {
            crc ^= u32::from(*byte);
            for _ in 0..8 {
                crc = (crc >> 1) ^ (0xedb8_8320 & (crc & 1).wrapping_neg());
            }
        }
        out.extend((!crc).to_be_bytes());
    }
    // Each row starts with its filter type, and 0 means none.
    let rows: Vec<u8> = rgba
        .chunks_exact(size as usize * 4)
        .flat_map(|row| std::iter::once(0).chain(row.iter().copied()))
        .collect();
    let (mut a, mut b) = (1u32, 0u32);
    for byte in &rows {
        a = (a + u32::from(*byte)) % 65_521;
        b = (b + a) % 65_521;
    }
    let length = rows.len() as u16;
    let mut data = vec![0x78, 0x01, 1];
    data.extend(length.to_le_bytes());
    data.extend((!length).to_le_bytes());
    data.extend(&rows);
    data.extend(((b << 16) | a).to_be_bytes());

    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut header = [size.to_be_bytes(), size.to_be_bytes()].concat();
    header.extend([8, 6, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &header);
    chunk(&mut out, b"IDAT", &data);
    chunk(&mut out, b"IEND", &[]);
    out
}
