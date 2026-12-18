/* Push notifications in the background (tab closed or hidden).
   The Firebase config arrives as query parameters, because a service worker can't read Vite's env. */
importScripts("/firebase/firebase-app-compat.js", "/firebase/firebase-messaging-compat.js");

const params = new URL(self.location).searchParams;
firebase.initializeApp({
  apiKey: params.get("apiKey"),
  projectId: params.get("projectId"),
  messagingSenderId: params.get("messagingSenderId"),
  appId: params.get("appId"),
});
// Notifications with a `notification` payload are shown by the SDK; tapping opens fcmOptions.link.
firebase.messaging();
