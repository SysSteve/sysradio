/// Commands the web view may call (the permission set in `permissions/default.toml` lists them).
/// `configure` and `title` are deliberately not here: only the Rust shell calls those.
const COMMANDS: &[&str] = &[
    "play",
    "stop",
    "set_volume",
    "set_queue",
    "set_sleep_timer",
    "set_eq",
    "set_spectrum",
    "set_keep_awake",
    "set_immersive",
    "get_state",
    "device_info",
    "move_to_back",
    "quit",
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
}
