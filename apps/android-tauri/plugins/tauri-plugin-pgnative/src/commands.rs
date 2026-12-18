use tauri::{command, AppHandle, Runtime};

use crate::models::*;
use crate::PgnativeExt;
use crate::Result;

#[command]
pub(crate) async fn get_push_token<R: Runtime>(app: AppHandle<R>) -> Result<PushToken> {
  app.pgnative().get_push_token()
}

#[command]
pub(crate) async fn take_launch_link<R: Runtime>(app: AppHandle<R>) -> Result<LaunchLink> {
  app.pgnative().take_launch_link()
}
