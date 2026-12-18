/**
 * Local API with in-memory storage and an in-process copy of the case state machine. No AWS needed.
 * For frontend work only: data is lost on restart, push notifications are logged, photos are not stored.
 *
 *   npm run dev:local      → http://localhost:8080
 *   Sign in with the header  Authorization: Bearer dev:<any-user-id>
 *   The user id "dev:admin" is an admin.
 */
import { VisionChecker } from "./ai/index.js";
import { buildApp } from "./app.js";
import { CedarAuthorizer } from "./authz/cedar.js";
import { CaseService, TIMERS } from "./domain/caseService.js";
import { HazardService } from "./domain/hazardService.js";
import { distanceKm } from "./lib/geo.js";
import { loadCentres } from "./domain/centres.js";
import { UserService } from "./domain/userService.js";
import { LogPush } from "./services/fcm.js";
import type { Photos, Routes, Workflow } from "./services/ports.js";
import { MemoryCaseStore, MemoryHazardStore, MemoryShortLinkStore, MemoryUserStore } from "./store/memory.js";
import { ImageWorker } from "./worker/imageWorker.js";
import { CaseWorker, ROUND_RADIUS_KM } from "./worker/caseWorker.js";

const FACTOR = Number(process.env.DEMO_TIME_FACTOR ?? 10);
const secs = (k: keyof typeof TIMERS) => Math.max(10, Math.round(TIMERS[k] / FACTOR)) * 1000;

type Step = { caseId: string; kind: "offer" | "accept" | "pickup" | "delivery" | "release"; round: number; timer?: NodeJS.Timeout };

/** Mirrors infra/statemachine/case.asl.json closely enough to click through the app. */
class LocalWorkflow implements Workflow {
  worker!: CaseWorker;
  private steps = new Map<string, Step>();
  private n = 0;

  async start(caseId: string) {
    setTimeout(() => this.run({ caseId, kind: "offer", round: 1 }), 100);
    return `local:${caseId}`;
  }

  private run(step: Step) {
    const token = `local-${++this.n}`;
    this.steps.set(token, step);
    const ms = { offer: secs("offer"), accept: secs("lateAccept"), pickup: secs("pickup"), delivery: secs("delivery"), release: 120_000 }[step.kind];
    step.timer = setTimeout(() => void this.timeout(token), ms);
    const msg =
      step.kind === "offer"
        ? { type: "offer_round", caseId: step.caseId, round: step.round, taskToken: token }
        : step.kind === "release"
          ? { type: "release_volunteer", caseId: step.caseId, reason: "dropout", taskToken: token }
          : { type: "await", step: step.kind, caseId: step.caseId, taskToken: token };
    void this.worker.handle(msg).catch((e) => console.error("[local-sfn]", e));
  }

  private take(token: string) {
    const s = this.steps.get(token);
    if (s) {
      clearTimeout(s.timer);
      this.steps.delete(token);
    }
    return s;
  }

  async succeed(token: string) {
    const s = this.take(token);
    if (!s) return;
    const next = { offer: "pickup", accept: "pickup", pickup: "delivery", delivery: null, release: "offer" } as const;
    const kind = next[s.kind];
    if (kind) this.run({ caseId: s.caseId, kind, round: 1 });
    else console.info(`[local-sfn] case ${s.caseId} received – workflow done`);
  }

  async fail(token: string, error: string) {
    const s = this.take(token);
    if (s && error === "Dropout") this.run({ caseId: s.caseId, kind: "release", round: 1 });
  }

  private async timeout(token: string) {
    const s = this.take(token);
    if (!s) return;
    if (s.kind === "offer" && s.round < ROUND_RADIUS_KM.length) return this.run({ ...s, round: s.round + 1 });
    if (s.kind === "offer") {
      await this.worker.handle({ type: "no_volunteer", caseId: s.caseId });
      return this.run({ caseId: s.caseId, kind: "accept", round: s.round });
    }
    if (s.kind === "pickup" || s.kind === "delivery") return this.run({ caseId: s.caseId, kind: "release", round: 1 });
  }
}

const PORT = Number(process.env.PORT ?? 8080);
const BASE = `http://localhost:${PORT}`;

/** Photos kept in memory so blurring, photo links and the admin review work locally. */
const stored = new Map<string, { bytes: Uint8Array; type: string }>();
const photos: Photos = {
  async presignUpload(key) {
    return { url: `${BASE}/dev-upload`, fields: { key } };
  },
  async presignGet(key) {
    return `${BASE}/dev-photo/${encodeURIComponent(key)}`;
  },
  async getBytes(key) {
    return stored.get(key)?.bytes ?? null;
  },
  async putBytes(key, bytes, type) {
    stored.set(key, { bytes, type });
  },
  async delete(key) {
    stored.delete(key);
  },
};
// No Amazon Location locally: a straight line at ~30 km/h stands in for the route.
const routes: Routes = {
  travelSeconds: async () => null,
  travelSecondsTo: async () => null,
  async route(from, to) {
    const km = distanceKm(from, to);
    return { line: [[from.lng, from.lat], [to.lng, to.lat]], seconds: Math.round(km * 120), meters: Math.round(km * 1000) };
  },
};

const users = new MemoryUserStore();
const cases = new MemoryCaseStore(users);
const links = new MemoryShortLinkStore();
const workflow = new LocalWorkflow();
const authz = new CedarAuthorizer();
const centres = loadCentres();
const service = new CaseService({
  cases,
  users,
  links,
  workflow,
  photos,
  routes,
  authz,
  ai: new VisionChecker(null),
  centres,
  publicApiUrl: `http://localhost:${PORT}`,
  demoTimeFactor: FACTOR,
});
workflow.worker = new CaseWorker({ cases, users, workflow, push: new LogPush(), routes, service });

const hazardStore = new MemoryHazardStore();
// No Rekognition locally: no faces are found, but photos still go through the same normalise/blur path.
const images = new ImageWorker({ hazards: hazardStore, photos, faces: { detect: async () => [] }, ai: new VisionChecker(null) });
const hazards = new HazardService({
  hazards: hazardStore,
  photos,
  imageQueue: { send: async (m) => void setTimeout(() => void images.handle(m).catch((e) => console.error("[image]", e)), 200) },
  routes,
  authz,
});

const app = await buildApp({
  cases: service,
  hazards,
  usersSvc: new UserService(users, authz, centres, ["dev:admin"]),
  users,
  links,
  photos,
  verifyToken: async (t) => {
    if (!t.startsWith("dev:")) throw new Error("dev tokens look like dev:<user-id>");
    return { sub: t, email: `${t.slice(4)}@example.com` };
  },
  corsOrigins: ["http://localhost:5173"],
});
// Minimal multipart parser for the browser's presigned-POST style upload (fields + one file).
app.addContentTypeParser(/^multipart\/form-data/, { parseAs: "buffer", bodyLimit: 10 * 1024 * 1024 }, (req, body, done) => {
  const boundary = /boundary=(.+)$/.exec(String(req.headers["content-type"]))?.[1];
  const parts: Record<string, { value: Buffer; type?: string }> = {};
  if (boundary) {
    for (const chunk of (body as Buffer).toString("latin1").split(`--${boundary}`)) {
      const i = chunk.indexOf("\r\n\r\n");
      if (i < 0) continue;
      const head = chunk.slice(0, i);
      const name = /name="([^"]+)"/.exec(head)?.[1];
      const type = /Content-Type: (\S+)/i.exec(head)?.[1];
      if (name) parts[name] = { value: Buffer.from(chunk.slice(i + 4, chunk.lastIndexOf("\r\n")), "latin1"), type };
    }
  }
  done(null, parts);
});
app.post("/dev-upload", async (req, reply) => {
  const parts = req.body as Record<string, { value: Buffer; type?: string }>;
  const key = parts.key?.value.toString();
  if (key && parts.file) stored.set(key, { bytes: parts.file.value, type: parts.file.type ?? "image/jpeg" });
  return reply.status(204).send();
});
app.get("/dev-photo/*", async (req, reply) => {
  const p = stored.get(decodeURIComponent((req.params as { "*": string })["*"]));
  if (!p) return reply.status(404).send();
  return reply.type(p.type).send(Buffer.from(p.bytes));
});
await app.listen({ host: "127.0.0.1", port: PORT });
console.info(`Local API on http://localhost:${PORT} (timers ÷${FACTOR}, in-memory, push logged)`);
