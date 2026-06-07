mod cursor_poll;
mod input_observer;
mod settings;
mod window_adapter;

use settings::{load_settings, save_settings, CompanionSettings};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, Manager};
use window_adapter::{
    get_window_position, hide_companion, hide_presence_panel, set_window_position, show_companion,
    show_presence_panel, toggle_companion, toggle_presence_panel,
};
use cursor_poll::{set_edit_mode, set_hit_mask_frame, update_hit_mask, EditModeState, HitMaskState};

#[tauri::command]
async fn reset_counters(app: tauri::AppHandle) -> Result<CompanionSettings, String> {
    let mut settings = load_settings(app.clone())?;
    settings.keyboard_count = 0;
    settings.mouse_count = 0;
    save_settings(app, settings.clone())?;
    Ok(settings)
}

#[tauri::command]
async fn enable_interaction(app: tauri::AppHandle) -> Result<CompanionSettings, String> {
    let mut settings = load_settings(app.clone())?;
    settings.force_click_through = false;
    save_settings(app, settings.clone())?;
    Ok(settings)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let hit_mask_state = HitMaskState::default();
    let edit_mode_state = EditModeState::default();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(hit_mask_state.clone())
        .manage(edit_mode_state.clone())
        .invoke_handler(tauri::generate_handler![
            show_companion,
            hide_companion,
            toggle_companion,
            show_presence_panel,
            hide_presence_panel,
            toggle_presence_panel,
            set_window_position,
            get_window_position,
            load_settings,
            save_settings,
            reset_counters,
            enable_interaction,
            update_hit_mask,
            set_hit_mask_frame,
            set_edit_mode,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            if let Some(window) = app.get_webview_window("companion") {
                // Expand the companion window into a transparent, click-through
                // fullscreen stage so every room companion can be shown at its
                // shared normalized position. Sized to the primary monitor (not
                // native macOS fullscreen, which would create a Space).
                if let Ok(Some(monitor)) = app.primary_monitor() {
                    let position = monitor.position();
                    let size = monitor.size();
                    let _ = window.set_position(tauri::PhysicalPosition::new(position.x, position.y));
                    let _ = window.set_size(tauri::PhysicalSize::new(size.width, size.height));
                }
                let _ = window.set_visible_on_all_workspaces(true);
                let _ = window.set_ignore_cursor_events(true);
            }

            cursor_poll::start_cursor_poll(
                handle.clone(),
                hit_mask_state.clone(),
                edit_mode_state.clone(),
            );
            input_observer::start_input_observer(handle);

            #[cfg(debug_assertions)]
            if std::env::var_os("TAURI_DEVTOOLS").is_some() {
                if let Some(window) = app.get_webview_window("companion") {
                    let _ = window.open_devtools();
                }
            }

            let show_item = MenuItem::with_id(app, "show", "Show Companion", true, None::<&str>)?;
            let hide_item = MenuItem::with_id(app, "hide", "Hide Companion", true, None::<&str>)?;
            let show_panel_item =
                MenuItem::with_id(app, "show-panel", "Show Presence Panel", true, None::<&str>)?;
            let hide_panel_item =
                MenuItem::with_id(app, "hide-panel", "Hide Presence Panel", true, None::<&str>)?;
            let reset_item =
                MenuItem::with_id(app, "reset", "Reset Counters", true, None::<&str>)?;
            let interact_item = MenuItem::with_id(
                app,
                "enable-interaction",
                "Enable Interaction",
                true,
                None::<&str>,
            )?;
            let edit_layout_item =
                MenuItem::with_id(app, "edit-layout", "Edit Layout", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &show_item,
                    &hide_item,
                    &show_panel_item,
                    &hide_panel_item,
                    &reset_item,
                    &interact_item,
                    &edit_layout_item,
                    &quit_item,
                ],
            )?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("companion") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "hide" => {
                        if let Some(window) = app.get_webview_window("companion") {
                            let _ = window.hide();
                        }
                    }
                    "show-panel" => {
                        if let Some(window) = app.get_webview_window("presence-panel") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "hide-panel" => {
                        if let Some(window) = app.get_webview_window("presence-panel") {
                            let _ = window.hide();
                        }
                    }
                    "reset" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = reset_counters(app_handle.clone()).await;
                            let _ = app_handle.emit("counters-reset", ());
                        });
                    }
                    "enable-interaction" => {
                        let app_handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let settings = enable_interaction(app_handle.clone()).await;
                            if let Ok(settings) = settings {
                                let _ = app_handle.emit("settings-updated", settings);
                            }
                            if let Some(window) = app_handle.get_webview_window("companion") {
                                let _ = window.set_ignore_cursor_events(false);
                            }
                        });
                    }
                    "edit-layout" => {
                        // The webview owns edit-mode state; it toggles and calls
                        // back into `set_edit_mode` to flip the capture flag.
                        let _ = app.emit("toggle-edit-mode", ());
                        if let Some(window) = app.get_webview_window("companion") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
