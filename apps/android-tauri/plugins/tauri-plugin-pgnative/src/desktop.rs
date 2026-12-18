use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Runtime};

use crate::models::*;

pub fn init<R: Runtime, C: DeserializeOwned>(app: &AppHandle<R>, _api: PluginApi<R, C>) -> crate::Result<Pgnative<R>> {
  Ok(Pgnative(app.clone()))
}

/// Desktop builds aren't shipped; push is Android-only here.
pub struct Pgnative<R: Runtime>(AppHandle<R>);

impl<R: Runtime> Pgnative<R> {
  pub fn get_push_token(&self) -> crate::Result<PushToken> {
    Ok(PushToken { token: None })
  }

  pub fn take_launch_link(&self) -> crate::Result<LaunchLink> {
    Ok(LaunchLink { link: None })
  }
}
