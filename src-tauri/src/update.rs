//! New versions. The list of releases is a file on Nib's website. A download is
//! only installed if it was signed with Nib's own key, for that exact version.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The newer version found by the last check, if there is one.
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

#[derive(serde::Serialize)]
pub struct Release {
    version: String,
    notes: Option<String>,
}

#[tauri::command]
pub fn version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub async fn check_update(app: AppHandle, found: State<'_, Found>) -> Result<Option<Release>, String> {
    let updater = app.updater_builder().timeout(Duration::from_secs(20)).build().map_err(|e| e.to_string())?;
    let mut update = updater.check().await.map_err(|e| e.to_string())?;
    if let Some(update) = &mut update {
        // Long enough for a slow connection, but a dead one has to end some time.
        update.timeout = Some(Duration::from_secs(20 * 60));
    }
    let release = update.as_ref().map(|u| Release { version: u.version.clone(), notes: u.body.clone() });
    *found.0.lock().unwrap() = update;
    Ok(release)
}

/// Download the version that was found, then hand over to its installer, which
/// closes Nib and opens the new one. Only returns if something went wrong.
#[tauri::command]
pub async fn install_update(app: AppHandle, found: State<'_, Found>) -> Result<(), String> {
    let update = found.0.lock().unwrap().clone().ok_or("There is no update to install.")?;
    let (mut done, mut shown) = (0, 0);
    let progress = |size: usize, total: Option<u64>| {
        done += size as u64;
        let percent = total.filter(|t| *t > 0).map_or(0, |t| (done * 100 / t).min(100));
        if percent > shown {
            shown = percent;
            let _ = app.emit("update-progress", percent);
        }
    };
    let bytes = update.download(progress, || {}).await.map_err(|e| e.to_string())?;
    update.install(bytes).map_err(|e| e.to_string())
}
