//! PatangGuard Android shell. The UI is the same React web app (frontend/dist); native parts are plugins:
//! system-browser sign-in (opener + deep link), Cognito token exchange (http), GPS (geolocation),
//! and FCM push + notification taps (pgnative, our Kotlin plugin).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_geolocation::init())
        .plugin(tauri_plugin_pgnative::init())
        .run(tauri::generate_context!())
        .expect("error while running PatangGuard");
}
