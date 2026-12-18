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
console.log("Copied map data to public/data");
