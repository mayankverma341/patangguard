/** Android (Tauri) integration. Everything here is a no-op in the browser. */
import { addPluginListener, invoke } from "@tauri-apps/api/core";
import { checkPermissions, getCurrentPosition, requestPermissions } from "@tauri-apps/plugin-geolocation";
import { openUrl } from "@tauri-apps/plugin-opener";

export const isNative = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** One GPS fix. In the app this uses Android's location service; in the browser, navigator.geolocation. */
export async function getPosition(): Promise<{ lat: number; lng: number; accuracy: number }> {
  if (isNative) {
    let perm = await checkPermissions();
    if (perm.location !== "granted") perm = await requestPermissions(["location"]);
    if (perm.location !== "granted") throw new Error("location denied");
    const p = await getCurrentPosition({ enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 });
    return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
  }
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("no geolocation"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  });
}

/** FCM token from our Kotlin plugin (asks for the notification permission on Android 13+). */
export async function nativePushToken(): Promise<string | null> {
  const r = await invoke<{ token: string | null }>("plugin:pgnative|get_push_token");
  return r.token;
}

/**
 * Opens rescue links from notifications: the one that launched the app, and taps while it runs.
 * `go` is the router's navigate function.
 */
export async function handleNotificationTaps(go: (path: string) => void): Promise<() => void> {
  if (!isNative) return () => {};
  const first = await invoke<{ link: string | null }>("plugin:pgnative|take_launch_link").catch(() => ({ link: null }));
  if (first.link) go(first.link);
  const l = await addPluginListener<{ link: string }>("pgnative", "notificationTap", (e) => e.link && go(e.link));
  return () => void l.unregister();
}

/**
 * The WebView can't open tel:, WhatsApp or Google Maps links by itself. Send those (and any target=_blank
 * link) to Android through the opener plugin.
 */
export function routeExternalLinks(): void {
  if (!isNative) return;
  document.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      if (/^(tel:|https?:)/.test(href) && (a.target === "_blank" || href.startsWith("tel:"))) {
        e.preventDefault();
        void openUrl(href);
      }
    },
    true,
  );
}
