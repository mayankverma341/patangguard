import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Reads a repo-level file such as `contracts/checklist.json`, `policies/patangguard.cedar` or
 * `data/centres.geojson` by walking up from this module. Works from src/ (tests, tsx), dist/ and the container
 * image, where those folders sit next to dist/.
 */
export function readRepoFile(rel: string): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    const p = resolve(dir, rel);
    if (existsSync(p)) return readFileSync(p, "utf-8");
    dir = dirname(dir);
  }
  throw new Error(`${rel} not found`);
}
