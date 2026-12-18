use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushToken {
  /// FCM registration token for this install, sent to the API so offers reach this phone.
  pub token: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchLink {
  /// App path from the notification that opened the app, e.g. "/cases/<id>".
  pub link: Option<String>,
}
