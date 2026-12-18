use tauri::{
  plugin::{Builder, TauriPlugin},
  Manager, Runtime,
};

pub use models::*;

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

mod commands;
mod error;
mod models;

pub use error::{Error, Result};

#[cfg(desktop)]
use desktop::Pgnative;
#[cfg(mobile)]
use mobile::Pgnative;

/// Extensions to [`tauri::App`], [`tauri::AppHandle`] and [`tauri::Window`] to access the pgnative APIs.
pub trait PgnativeExt<R: Runtime> {
  fn pgnative(&self) -> &Pgnative<R>;
}

impl<R: Runtime, T: Manager<R>> crate::PgnativeExt<R> for T {
  fn pgnative(&self) -> &Pgnative<R> {
    self.state::<Pgnative<R>>().inner()
  }
}

/// Initializes the plugin.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
  Builder::new("pgnative")
    .invoke_handler(tauri::generate_handler![commands::get_push_token, commands::take_launch_link])
    .setup(|app, api| {
      #[cfg(mobile)]
      let pgnative = mobile::init(app, api)?;
      #[cfg(desktop)]
      let pgnative = desktop::init(app, api)?;
      app.manage(pgnative);
      Ok(())
    })
    .build()
}
