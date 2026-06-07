use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct CompanionSettings {
    pub x: f64,
    pub y: f64,
    pub scale: f64,
    pub opacity: f64,
    pub force_click_through: bool,
    pub keyboard_count: u64,
    pub mouse_count: u64,
    // Local fallback for the companion's stage transform (normalized 0..1,
    // origin top-left) used in single-player / before the room transform syncs.
    pub stage_x: f64,
    pub stage_y: f64,
    pub stage_scale: f64,
}

impl Default for CompanionSettings {
    fn default() -> Self {
        Self {
            x: 100.0,
            y: 100.0,
            scale: 1.0,
            opacity: 1.0,
            force_click_through: false,
            keyboard_count: 0,
            mouse_count: 0,
            stage_x: 0.5,
            stage_y: 0.5,
            stage_scale: 1.0,
        }
    }
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

#[tauri::command]
pub fn load_settings(app: tauri::AppHandle) -> Result<CompanionSettings, String> {
    let path = settings_path(&app)?;
    if !path.exists() {
        return Ok(CompanionSettings::default());
    }

    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    match serde_json::from_str::<CompanionSettings>(&raw) {
        Ok(settings) => Ok(settings),
        Err(_) => Ok(CompanionSettings::default()),
    }
}

#[tauri::command]
pub fn save_settings(app: tauri::AppHandle, settings: CompanionSettings) -> Result<(), String> {
    let path = settings_path(&app)?;
    let raw = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(path, raw).map_err(|e| e.to_string())
}
