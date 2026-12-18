use serde::de::DeserializeOwned;
use tauri::{
  plugin::{PluginApi, PluginHandle},
  AppHandle, Runtime,
};

use crate::models::*;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_pgnative);

pub fn init<R: Runtime, C: DeserializeOwned>(_app: &AppHandle<R>, api: PluginApi<R, C>) -> crate::Result<Pgnative<R>> {
  #[cfg(target_os = "android")]
  let handle = api.register_android_plugin("com.patangguard.pgnative", "NativePlugin")?;
  #[cfg(target_os = "ios")]
  let handle = api.register_ios_plugin(init_plugin_pgnative)?;
  Ok(Pgnative(handle))
}

pub struct Pgnative<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> Pgnative<R> {
  pub fn get_push_token(&self) -> crate::Result<PushToken> {
    self.0.run_mobile_plugin("getPushToken", ()).map_err(Into::into)
  }

  pub fn take_launch_link(&self) -> crate::Result<LaunchLink> {
    self.0.run_mobile_plugin("takeLaunchLink", ()).map_err(Into::into)
  }
}
