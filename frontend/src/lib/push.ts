import { initializeApp, type FirebaseApp } from "firebase/app";
import { getMessaging, getToken, onMessage, type MessagePayload } from "firebase/messaging";
import { config } from "../config";
import { isNative, nativePushToken } from "../native";
import { registerPushToken } from "./api";

const NATIVE_KEY = "pg.nativePush";

let app: FirebaseApp | null = null;

export function pushSupported(): boolean {
  if (isNative) return true;
  return Boolean(config.firebase.apiKey && config.firebase.vapidKey) && "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
}

export function pushPermission(): NotificationPermission | "unsupported" {
  if (isNative) return (localStorage.getItem(NATIVE_KEY) as NotificationPermission | null) ?? "default";
  return pushSupported() ? Notification.permission : "unsupported";
}

/**
 * Asks for notification permission, registers the push service worker, gets this browser's FCM token and
 * sends it to the API so rescue offers reach this device.
 */
export async function enablePush(onForeground?: (p: MessagePayload) => void): Promise<boolean> {
  if (!pushSupported()) return false;
  if (isNative) {
    // Android: our Kotlin plugin asks for permission and returns the FCM token; Android shows the notifications.
    try {
      const token = await nativePushToken();
      if (!token) return false;
      await registerPushToken(token);
      localStorage.setItem(NATIVE_KEY, "granted");
      return true;
    } catch {
      localStorage.setItem(NATIVE_KEY, "denied");
      return false;
    }
  }
  if ((await Notification.requestPermission()) !== "granted") return false;
  const f = config.firebase;
  app ??= initializeApp({ apiKey: f.apiKey, authDomain: f.authDomain, projectId: f.projectId, messagingSenderId: f.messagingSenderId, appId: f.appId });
  const params = new URLSearchParams({ apiKey: f.apiKey, projectId: f.projectId, messagingSenderId: f.messagingSenderId, appId: f.appId });
  const registration = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params}`, { scope: "/firebase-cloud-messaging-push-scope" });
  const messaging = getMessaging(app);
  const token = await getToken(messaging, { vapidKey: f.vapidKey, serviceWorkerRegistration: registration });
  if (!token) return false;
  await registerPushToken(token);
  // While the app is open the SDK doesn't show the notification itself; show it ourselves.
  onMessage(messaging, (p) => {
    onForeground?.(p);
    const n = p.notification;
    if (n?.title) void registration.showNotification(n.title, { body: n.body, data: p.data, tag: p.data?.caseId });
  });
  return true;
}
