const COMMANDS: &[&str] = &["get_push_token", "take_launch_link"];

fn main() {
  tauri_plugin::Builder::new(COMMANDS)
    .android_path("android")
    .ios_path("ios")
    .build();
}
