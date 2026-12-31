mod capture;
mod overlay;
mod recover;
mod tray;
mod update;

use std::collections::HashMap;
use std::sync::Mutex;

use overlay::{Layout, Overlay, Rect};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const WINDOW: &str = "overlay";

/// Which action each registered global hotkey triggers.
#[derive(Default)]
struct Hotkeys(Mutex<HashMap<u32, String>>);

/// Ask the page to run one of its actions (see `src/actions.ts`).
fn send_action(app: &AppHandle, action: &str) {
    let _ = app.emit("action", action);
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// The page has loaded: reveal the overlay and tell it about the monitors.
#[tauri::command]
fn ready(app: AppHandle, overlay: State<Overlay>) -> Result<Layout, String> {
    let window = app.get_webview_window(WINDOW).ok_or("The overlay window is missing.")?;
    if overlay.is_attached() {
        // The page was loaded anew and is not drawing, so it does not want the
        // clicks that the one before it may have asked for.
        overlay.set_capture(false, false);
    } else {
        overlay.attach(app.clone(), window.hwnd().map_err(|e| e.to_string())?);
    }
    Ok(overlay.layout())
}

#[tauri::command]
fn set_capture(overlay: State<Overlay>, on: bool, focus: bool) {
    overlay.set_capture(on, focus);
}

#[tauri::command]
fn release_focus(overlay: State<Overlay>) {
    overlay.release_focus();
}

#[tauri::command]
fn set_hot_areas(overlay: State<Overlay>, areas: Vec<Rect>) {
    overlay.set_hot_areas(areas);
}

#[tauri::command]
fn set_follow_cursor(overlay: State<Overlay>, on: bool) {
    overlay.set_follow_cursor(on);
}

/// Replace every global hotkey. Returns the actions whose keys were refused,
/// normally because another app already owns them.
#[tauri::command]
fn set_hotkeys(app: AppHandle, state: State<Hotkeys>, keys: HashMap<String, String>) -> Vec<String> {
    let shortcuts = app.global_shortcut();
    let mut map = state.0.lock().unwrap();
    let _ = shortcuts.unregister_all();
    map.clear();
    let mut refused = Vec::new();
    for (action, keys) in keys {
        match keys.parse::<Shortcut>() {
            Ok(s) if !map.contains_key(&s.id()) && shortcuts.register(s).is_ok() => {
                map.insert(s.id(), action);
            }
            _ => refused.push(action),
        }
    }
    refused
}

/// What became of a screenshot. At least one of the two worked.
#[derive(serde::Serialize)]
struct Shot {
    copied: bool,
    path: Option<String>,
    /// Why there is no file, if there should have been one.
    unsaved: Option<String>,
}

/// Capture part of the screen, given relative to the overlay window.
#[tauri::command]
async fn screenshot(app: AppHandle, area: Rect, save: bool) -> Result<Shot, String> {
    let desktop = app.state::<Overlay>().layout().desktop;
    let area = area.offset(desktop.x, desktop.y).clamp_to(desktop);
    let folder = app.path().picture_dir().map(|p| p.join("Nib"));
    tauri::async_runtime::spawn_blocking(move || {
        let pixels = capture::grab(area)?;
        // Compressing a large screen takes a while; the toolbar need not wait.
        let _ = app.emit("captured", ());
        let copied = capture::copy_to_clipboard(area, &pixels);
        if !save {
            return copied.map(|_| Shot { copied: true, path: None, unsaved: None });
        }
        let saved = folder
            .map_err(|e| format!("Could not find your Pictures folder ({e})."))
            .and_then(|folder| capture::save_png(&folder, area, &pixels));
        match (saved, copied) {
            (Ok(path), copied) => Ok(Shot { copied: copied.is_ok(), path: Some(path.to_string_lossy().into_owned()), unsaved: None }),
            // It is on the clipboard, so the screenshot is not lost.
            (Err(problem), Ok(())) => Ok(Shot { copied: true, path: None, unsaved: Some(problem) }),
            (Err(problem), Err(_)) => Err(problem),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Open the screenshots folder with the given file selected.
#[tauri::command]
fn show_in_folder(app: AppHandle, path: String) -> Result<(), String> {
    let folder = app.path().picture_dir().map_err(|e| e.to_string())?.join("Nib");
    let path = std::path::PathBuf::from(path);
    if path.parent() != Some(folder.as_path()) || !path.is_file() {
        return Err("That screenshot no longer exists.".into());
    }
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", path.display()))
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<bool, String> {
    let auto = app.autolaunch();
    if on { auto.enable() } else { auto.disable() }.map_err(|e| e.to_string())?;
    Ok(auto.is_enabled().unwrap_or(on))
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

// ── App ──────────────────────────────────────────────────────────────────────

pub fn run() {
    tauri::Builder::default()
        // Starting Nib a second time just brings the toolbar back.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| send_action(app, "show-toolbar")))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let action = app.state::<Hotkeys>().0.lock().unwrap().get(&shortcut.id()).cloned();
                        if let Some(action) = action {
                            send_action(app, &action);
                        }
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Overlay::default())
        .manage(Hotkeys::default())
        .manage(update::Found::default())
        .invoke_handler(tauri::generate_handler![
            ready,
            set_capture,
            release_focus,
            set_hot_areas,
            set_follow_cursor,
            set_hotkeys,
            screenshot,
            show_in_folder,
            get_autostart,
            set_autostart,
            update::version,
            update::check_update,
            update::install_update,
            quit
        ])
        .setup(|app| {
            // Hidden until the page calls `ready`, so nothing flashes on screen.
            let window = tauri::WebviewWindowBuilder::new(app, WINDOW, tauri::WebviewUrl::default())
                .title("Nib")
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focused(false)
                .visible(false)
                // F5 (as in "start the slide show"), Ctrl+R and the like would
                // reload the page and take all the ink with it.
                .browser_accelerator_keys(false)
                .build()?;
            recover::watch(&window)?;
            tray::create(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Alt+F4 while drawing should leave drawing, not kill the overlay.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                send_action(window.app_handle(), "use-apps");
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Nib");
}
