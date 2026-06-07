use device_query::{DeviceQuery, DeviceState, Keycode};
use serde::Serialize;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub struct InputActivityPayload {
    pub kind: &'static str,
}

pub fn start_input_observer(app: AppHandle) {
    thread::spawn(move || {
        let device_state = DeviceState::new();
        let mut previous_keys: Vec<Keycode> = device_state.get_keys();
        let mut previous_left = false;
        let mut previous_right = false;

        loop {
            thread::sleep(Duration::from_millis(50));

            let keys = device_state.get_keys();
            let mouse = device_state.get_mouse();
            let left_pressed = mouse.button_pressed.get(1).copied().unwrap_or(false);
            let right_pressed = mouse.button_pressed.get(2).copied().unwrap_or(false);

            let key_pressed = keys.iter().any(|key| !previous_keys.contains(key));
            let mouse_clicked =
                (left_pressed && !previous_left) || (right_pressed && !previous_right);

            if key_pressed {
                let _ = app.emit(
                    "input-activity",
                    InputActivityPayload {
                        kind: "key_press",
                    },
                );
            }

            if mouse_clicked {
                let _ = app.emit(
                    "input-activity",
                    InputActivityPayload {
                        kind: "mouse_click",
                    },
                );
            }

            previous_keys = keys;
            previous_left = left_pressed;
            previous_right = right_pressed;
        }
    });
}
