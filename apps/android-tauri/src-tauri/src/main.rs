// Desktop entry point (not shipped; the app targets Android, desktop users use the web app).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    patangguard_lib::run()
}
