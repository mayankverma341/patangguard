// Copies the committed map data into public/data so the app can fetch it.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = resolve(root, "frontend", "public", "data");
mkdirSync(out, { recursive: true });
for (const f of ["centres.geojson", "orgs.json"]) {
  copyFileSync(resolve(root, "data", f), resolve(out, f));
}
// Firebase's standalone builds for the push service worker (public/firebase-messaging-sw.js).
const fb = resolve(root, "frontend", "public", "firebase");
mkdirSync(fb, { recursive: true });
for (const f of ["firebase-app-compat.js", "firebase-messaging-compat.js"]) {
  copyFileSync(resolve(root, "frontend", "node_modules", "firebase", f), resolve(fb, f));
}
console.log("Copied map data and Firebase service-worker scripts to public/");
