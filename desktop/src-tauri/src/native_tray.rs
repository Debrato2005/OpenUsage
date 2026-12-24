//! The tray icon of the window toolkit.
use openusage_desktop::tray::{Action, ICON_SIZE, Icon, Rendered, meter_icon};
use tauri::{
    AppHandle,
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{TrayIcon, TrayIconBuilder},
};

const ACTIONS: [(&str, Action); 4] = [
    ("panel", Action::Panel),
    ("dashboard", Action::Dashboard),
    ("refresh", Action::Refresh),
    ("quit", Action::Quit),
];

pub(crate) struct NativeTray {
    app: AppHandle,
    icon: TrayIcon,
}

impl NativeTray {
    pub(crate) fn new(app: &AppHandle, act: fn(&AppHandle, Action)) -> tauri::Result<Self> {
        let menu = Menu::with_items(
            app,
            &[&MenuItem::with_id(
                app,
                "panel",
                "Open panel",
                true,
                None::<&str>,
            )?],
        )?;
        let icon = TrayIconBuilder::with_id("openusage")
            .icon(Image::new_owned(meter_icon(None), ICON_SIZE, ICON_SIZE))
            .tooltip("OpenUsage")
            .menu(&menu)
            .show_menu_on_left_click(true)
            .on_menu_event(move |app, event| {
                if let Some((_, action)) = ACTIONS.iter().find(|(id, _)| *id == event.id().as_ref())
                {
                    act(app, *action);
                }
            })
            .build(app)?;
        Ok(Self {
            app: app.clone(),
            icon,
        })
    }

    fn update(&self, content: &Rendered) -> tauri::Result<()> {
        self.icon.set_icon(Some(Image::new_owned(
            meter_icon(content.meter),
            ICON_SIZE,
            ICON_SIZE,
        )))?;
        self.icon.set_title(content.title.as_deref())?;
        self.icon
            .set_tooltip(content.lines.first().map(String::as_str))?;
        let menu = Menu::new(&self.app)?;
        for entry in content.menu() {
            let Some(entry) = entry else {
                menu.append(&PredefinedMenuItem::separator(&self.app)?)?;
                continue;
            };
            let id = entry
                .action
                .and_then(|action| ACTIONS.iter().find(|(_, known)| *known == action))
                .map_or("line", |(id, _)| id);
            let enabled = entry.action.is_some();
            let item = MenuItem::with_id(&self.app, id, entry.label, enabled, None::<&str>)?;
            menu.append(&item)?;
        }
        self.icon.set_menu(Some(menu))
    }
}

impl Icon for NativeTray {
    fn show(&self, content: &Rendered) -> bool {
        self.update(content).is_ok()
    }
    fn hosted(&self) -> bool {
        true
    }
}
