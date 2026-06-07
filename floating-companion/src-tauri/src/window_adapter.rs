use tauri::{AppHandle, Manager, PhysicalPosition, WebviewWindow};

const COMPANION_LABEL: &str = "companion";
const PRESENCE_PANEL_LABEL: &str = "presence-panel";

pub fn companion_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(COMPANION_LABEL)
        .ok_or_else(|| format!("window '{COMPANION_LABEL}' not found"))
}

pub fn presence_panel_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(PRESENCE_PANEL_LABEL)
        .ok_or_else(|| format!("window '{PRESENCE_PANEL_LABEL}' not found"))
}

#[tauri::command]
pub async fn show_companion(app: AppHandle) -> Result<(), String> {
    let window = companion_window(&app)?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn hide_companion(app: AppHandle) -> Result<(), String> {
    let window = companion_window(&app)?;
    window.hide().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn toggle_companion(app: AppHandle) -> Result<(), String> {
    let window = companion_window(&app)?;
    if window.is_visible().map_err(|e| e.to_string())? {
        window.hide().map_err(|e| e.to_string())?;
    } else {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn show_presence_panel(app: AppHandle) -> Result<(), String> {
    let window = presence_panel_window(&app)?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn hide_presence_panel(app: AppHandle) -> Result<(), String> {
    let window = presence_panel_window(&app)?;
    window.hide().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn toggle_presence_panel(app: AppHandle) -> Result<(), String> {
    let window = presence_panel_window(&app)?;
    if window.is_visible().map_err(|e| e.to_string())? {
        window.hide().map_err(|e| e.to_string())?;
    } else {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn set_window_position(app: AppHandle, x: f64, y: f64) -> Result<(), String> {
    let window = companion_window(&app)?;
    window
        .set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_window_position(app: AppHandle) -> Result<(f64, f64), String> {
    let window = companion_window(&app)?;
    let position = window.outer_position().map_err(|e| e.to_string())?;
    Ok((position.x as f64, position.y as f64))
}
