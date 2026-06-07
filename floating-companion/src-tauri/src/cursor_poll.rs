use crate::settings::load_settings;
use device_query::{DeviceQuery, DeviceState, MouseState};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Clone, Serialize)]
pub struct CursorMovedPayload {
    pub x: f64,
    pub y: f64,
    pub left_button: bool,
}

/// When edit mode is on, the companion window force-captures the cursor across
/// the whole stage so the layout edit handles (drag / scale) receive events,
/// regardless of the alpha-mask hitbox.
#[derive(Clone, Default)]
pub struct EditModeState {
    enabled: Arc<AtomicBool>,
}

impl EditModeState {
    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    fn set(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }
}

#[tauri::command]
pub fn set_edit_mode(enabled: bool, state: State<'_, EditModeState>) {
    state.set(enabled);
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitMaskDisplay {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitMaskPayload {
    pub frame_width: u32,
    pub frame_height: u32,
    pub frames: Vec<Vec<u8>>,
    pub current_frame: usize,
    pub display: HitMaskDisplay,
}

#[derive(Clone)]
struct HitMask {
    frame_width: u32,
    frame_height: u32,
    frames: Vec<Vec<u8>>,
    current_frame: usize,
    display: HitMaskDisplay,
}

#[derive(Clone, Default)]
pub struct HitMaskState {
    mask: Arc<Mutex<Option<HitMask>>>,
}

impl HitMaskState {
    fn set_mask(&self, mask: HitMask) -> Result<(), String> {
        let mut current = self
            .mask
            .lock()
            .map_err(|_| "hit mask state is poisoned".to_string())?;
        *current = Some(mask);
        Ok(())
    }

    fn set_frame(&self, frame: usize) -> Result<(), String> {
        let mut current = self
            .mask
            .lock()
            .map_err(|_| "hit mask state is poisoned".to_string())?;
        let Some(mask) = current.as_mut() else {
            return Ok(());
        };

        if frame >= mask.frames.len() {
            return Err(format!("hit mask frame {frame} is out of bounds"));
        }

        mask.current_frame = frame;
        Ok(())
    }

    fn contains(&self, logical_x: f64, logical_y: f64) -> Option<bool> {
        let current = self.mask.lock().ok()?;
        current.as_ref().map(|mask| mask.contains(logical_x, logical_y))
    }
}

impl HitMask {
    fn from_payload(payload: HitMaskPayload) -> Result<Self, String> {
        if payload.frame_width == 0 || payload.frame_height == 0 {
            return Err("hit mask frame dimensions must be non-zero".to_string());
        }

        if payload.display.width <= 0.0 || payload.display.height <= 0.0 {
            return Err("hit mask display dimensions must be non-zero".to_string());
        }

        if payload.frames.is_empty() {
            return Err("hit mask must include at least one frame".to_string());
        }

        let expected_len = payload.frame_width as usize * payload.frame_height as usize;
        for (index, frame) in payload.frames.iter().enumerate() {
            if frame.len() != expected_len {
                return Err(format!(
                    "hit mask frame {index} has {} pixels; expected {expected_len}",
                    frame.len()
                ));
            }
        }

        if payload.current_frame >= payload.frames.len() {
            return Err(format!(
                "hit mask current frame {} is out of bounds",
                payload.current_frame
            ));
        }

        Ok(Self {
            frame_width: payload.frame_width,
            frame_height: payload.frame_height,
            frames: payload.frames,
            current_frame: payload.current_frame,
            display: payload.display,
        })
    }

    fn contains(&self, logical_x: f64, logical_y: f64) -> bool {
        let local_x = logical_x - self.display.x;
        let local_y = logical_y - self.display.y;

        if local_x < 0.0
            || local_y < 0.0
            || local_x >= self.display.width
            || local_y >= self.display.height
        {
            return false;
        }

        let pixel_x = (local_x / self.display.width * self.frame_width as f64).floor() as u32;
        let pixel_y = (local_y / self.display.height * self.frame_height as f64).floor() as u32;
        let index = pixel_y as usize * self.frame_width as usize + pixel_x as usize;

        self.frames
            .get(self.current_frame)
            .and_then(|frame| frame.get(index))
            .copied()
            .unwrap_or(0)
            != 0
    }
}

#[tauri::command]
pub fn update_hit_mask(
    mask: HitMaskPayload,
    state: State<'_, HitMaskState>,
) -> Result<(), String> {
    state.set_mask(HitMask::from_payload(mask)?)
}

#[tauri::command]
pub fn set_hit_mask_frame(frame: usize, state: State<'_, HitMaskState>) -> Result<(), String> {
    state.set_frame(frame)
}

fn left_button_pressed(mouse: &MouseState) -> bool {
    mouse.button_pressed.get(1).copied().unwrap_or(false)
}

fn over_pet_hitbox(
    logical_x: f64,
    logical_y: f64,
    logical_width: f64,
    logical_height: f64,
    companion_scale: f64,
) -> bool {
    let center_x = logical_width / 2.0;
    let center_y = logical_height / 2.0;
    let size = logical_width.min(logical_height) * 0.4;
    let radius = size * 0.9 * companion_scale + 20.0;
    let dx = logical_x - center_x;
    let dy = logical_y - center_y;
    (dx * dx + dy * dy) <= radius * radius
}

pub fn start_cursor_poll(
    app: AppHandle,
    hit_mask_state: HitMaskState,
    edit_mode_state: EditModeState,
) {
    thread::spawn(move || {
        let device_state = DeviceState::new();
        let mut companion_pressed = false;
        let mut left_button_was_down = false;
        let mut was_capturing = false;
        let mut release_grace_frames = 0u8;

        loop {
            thread::sleep(Duration::from_millis(16));

            let Some(window) = app.get_webview_window("companion") else {
                continue;
            };

            if !window.is_visible().unwrap_or(false) {
                continue;
            }

            let Ok(inner_position) = window.inner_position() else {
                continue;
            };

            let Ok(scale_factor) = window.scale_factor() else {
                continue;
            };

            let Ok(inner_size) = window.inner_size() else {
                continue;
            };

            let settings = load_settings(app.clone()).unwrap_or_default();
            let mouse = device_state.get_mouse();
            let (screen_x, screen_y) = mouse.coords;
            let left_button = left_button_pressed(&mouse);
            let just_pressed = left_button && !left_button_was_down;
            left_button_was_down = left_button;

            let logical_width = inner_size.width as f64 / scale_factor;
            let logical_height = inner_size.height as f64 / scale_factor;
            let logical_x = screen_x as f64 - inner_position.x as f64 / scale_factor;
            let logical_y = screen_y as f64 - inner_position.y as f64 / scale_factor;
            let pointer_inside_window = logical_x >= 0.0
                && logical_y >= 0.0
                && logical_x <= logical_width
                && logical_y <= logical_height;

            let over_pet = pointer_inside_window
                && !settings.force_click_through
                && hit_mask_state.contains(logical_x, logical_y).unwrap_or_else(|| {
                    over_pet_hitbox(
                        logical_x,
                        logical_y,
                        logical_width,
                        logical_height,
                        settings.scale,
                    )
                });

            if over_pet {
                release_grace_frames = 6;
            } else if release_grace_frames > 0 {
                release_grace_frames -= 1;
            }

            // On the fullscreen stage the window never moves; dragging a
            // companion happens in normalized space in the webview. Edit mode
            // force-captures the whole stage so the edit handles work anywhere.
            let edit_mode = edit_mode_state.is_enabled();
            let should_capture =
                edit_mode || companion_pressed || over_pet || release_grace_frames > 0;
            if should_capture != was_capturing {
                let _ = window.set_ignore_cursor_events(!should_capture);
                was_capturing = should_capture;
            }

            // Track a press that started over a companion and surface it to the
            // webview (drives the drag animation state); the webview owns the
            // actual position/scale editing.
            if !companion_pressed && just_pressed && (over_pet || edit_mode) {
                companion_pressed = true;
                let _ = window.emit("companion-drag", "drag-start");
            } else if companion_pressed && !left_button {
                companion_pressed = false;
                let _ = window.emit("companion-drag", "drag-end");
            }

            let pointer_x = logical_x * scale_factor;
            let pointer_y = logical_y * scale_factor;
            let _ = window.emit(
                "cursor-moved",
                CursorMovedPayload {
                    x: pointer_x,
                    y: pointer_y,
                    left_button,
                },
            );
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_mask() -> HitMask {
        HitMask {
            frame_width: 2,
            frame_height: 2,
            frames: vec![vec![0, 1, 0, 1], vec![1, 0, 1, 0]],
            current_frame: 0,
            display: HitMaskDisplay {
                x: 10.0,
                y: 20.0,
                width: 20.0,
                height: 20.0,
            },
        }
    }

    #[test]
    fn hit_mask_maps_logical_coordinates_to_alpha_pixels() {
        let mask = test_mask();

        assert!(!mask.contains(15.0, 25.0));
        assert!(mask.contains(25.0, 25.0));
        assert!(!mask.contains(15.0, 35.0));
        assert!(mask.contains(25.0, 35.0));
    }

    #[test]
    fn hit_mask_rejects_points_outside_display_rect() {
        let mask = test_mask();

        assert!(!mask.contains(9.0, 25.0));
        assert!(!mask.contains(15.0, 19.0));
        assert!(!mask.contains(30.0, 25.0));
        assert!(!mask.contains(15.0, 40.0));
    }

    #[test]
    fn hit_mask_uses_the_current_animation_frame() {
        let mut mask = test_mask();
        mask.current_frame = 1;

        assert!(mask.contains(15.0, 25.0));
        assert!(!mask.contains(25.0, 25.0));
    }

    #[test]
    fn hit_mask_payload_validates_frame_lengths() {
        let payload = HitMaskPayload {
            frame_width: 2,
            frame_height: 2,
            frames: vec![vec![1, 0, 1]],
            current_frame: 0,
            display: HitMaskDisplay {
                x: 0.0,
                y: 0.0,
                width: 20.0,
                height: 20.0,
            },
        };

        assert!(HitMask::from_payload(payload).is_err());
    }
}
