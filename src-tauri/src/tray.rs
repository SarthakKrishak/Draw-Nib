//! The notification-area icon. Always there, so Nib can be reached even when
//! its toolbar is hidden.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

use crate::send_action;

pub fn create(app: &tauri::App) -> tauri::Result<()> {
    let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
    let line = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(
        app,
        &[
            &item("toggle-draw", "Draw / use apps")?,
            &item("toggle-ink", "Hide or show drawings")?,
            &item("clear", "Clear screen")?,
            &line()?,
            &item("whiteboard", "Whiteboard")?,
            &item("blackboard", "Blackboard")?,
            &item("snip", "Screenshot region")?,
            &line()?,
            &item("show-toolbar", "Show toolbar")?,
            &item("update", "Check for updates")?,
            &item("quit", "Quit Nib")?,
        ],
    )?;

    let mut tray = TrayIconBuilder::with_id("nib")
        .tooltip("Nib")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quit" => app.exit(0),
            action => send_action(app, action),
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                send_action(tray.app_handle(), "toggle-draw");
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}
