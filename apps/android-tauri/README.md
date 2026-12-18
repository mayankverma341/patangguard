# PatangGuard Android app

Tauri 2 wraps the web app (`frontend/`, built with `--mode android`) in an Android WebView. Native parts:

| Need | How |
|---|---|
| Google sign-in | Google blocks OAuth inside WebViews. The Cognito Hosted UI opens in the system browser (`tauri-plugin-opener`), returns to `patangguard://auth/callback` (`tauri-plugin-deep-link`), and the code is exchanged with PKCE through `tauri-plugin-http` (`frontend/src/native/nativeAuth.ts`). |
| Push notifications | `plugins/tauri-plugin-pgnative` (Kotlin): asks for `POST_NOTIFICATIONS`, returns the FCM token, creates the high-importance `rescue` channel, shows offers while the app is open (`PgMessagingService`), and passes the tapped notification's `/cases/<id>` link to the web app. |
| GPS | `tauri-plugin-geolocation` (Android location service). |
| Phone calls, WhatsApp, Google Maps | Links are handed to Android with the opener plugin. |

Only the commands in `src-tauri/capabilities/default.json` are callable from the web UI, and the opener/http
plugins are limited to Cognito, WhatsApp, Google Maps and `tel:` URLs. The CSP in `tauri.conf.json` limits network
access to the API, AWS endpoints and map tiles.

Build: see `docs/DEPLOY.md` step 10. The GitHub Actions workflow `.github/workflows/android.yml` builds the signed APK.
