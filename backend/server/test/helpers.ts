import { VisionChecker } from "../src/ai/index.js";
import { CedarAuthorizer } from "../src/authz/cedar.js";
import { CaseService } from "../src/domain/caseService.js";
import { HazardService } from "../src/domain/hazardService.js";
import { loadCentres } from "../src/domain/centres.js";
import type { UserRecord } from "../src/domain/types.js";
import { UserService } from "../src/domain/userService.js";
import { dutyCell } from "../src/lib/geo.js";
import { LogPush } from "../src/services/fcm.js";
import type { Photos, Routes, Workflow } from "../src/services/ports.js";
import { MemoryCaseStore, MemoryHazardStore, MemoryShortLinkStore, MemoryUserStore } from "../src/store/memory.js";
import { CaseWorker } from "../src/worker/caseWorker.js";

export const AHMEDABAD = { lat: 23.0225, lng: 72.5714 };

export class FakeWorkflow implements Workflow {
  started: { caseId: string; input: Record<string, unknown> }[] = [];
  succeeded: { token: string; output: Record<string, unknown> }[] = [];
  failed: { token: string; error: string }[] = [];
  async start(caseId: string, input: Record<string, unknown>) {
    this.started.push({ caseId, input });
    return `arn:exec:${caseId}`;
  }
  async succeed(token: string, output: Record<string, unknown>) {
    this.succeeded.push({ token, output });
  }
  async fail(token: string, error: string) {
    this.failed.push({ token, error });
  }
}

export const fakePhotos: Photos & { store: Map<string, Uint8Array> } = {
  store: new Map(),
  async putBytes(key, bytes) {
    this.store.set(key, bytes);
  },
  async delete(key) {
    this.store.delete(key);
  },
  async presignUpload(key) {
    return { url: "https://bucket.example/upload", fields: { key } };
  },
  async presignGet(key) {
    return `https://bucket.example/${key}?sig=1`;
  },
  async getBytes(key) {
    return this.store.get(key) ?? new Uint8Array([1, 2, 3]);
  },
};

/** Straight-line only, like when Amazon Location is unavailable. */
export const noRoutes: Routes = {
  async route() {
    return null;
  },
  async travelSeconds() {
    return null;
  },
  async travelSecondsTo() {
    return null;
  },
};

export function setup() {
  const users = new MemoryUserStore();
  const cases = new MemoryCaseStore(users);
  const links = new MemoryShortLinkStore();
  const workflow = new FakeWorkflow();
  const push = new LogPush();
  const authz = new CedarAuthorizer(undefined, () => {});
  const centres = loadCentres();
  const service = new CaseService({
    cases,
    users,
    links,
    workflow,
    photos: fakePhotos,
    routes: noRoutes,
    authz,
    ai: new VisionChecker(null),
    centres,
    publicApiUrl: "https://api.example",
    demoTimeFactor: 1,
  });
  const usersSvc = new UserService(users, authz, centres, ["admin-1"]);
  const hazardStore = new MemoryHazardStore();
  const imageJobs: Record<string, unknown>[] = [];
  const hazards = new HazardService({
    hazards: hazardStore,
    photos: fakePhotos,
    imageQueue: { send: async (m) => void imageJobs.push(m) },
    routes: noRoutes,
    authz,
  });
  const worker = new CaseWorker({ cases, users, workflow, push, routes: noRoutes, service, log: () => {} });
  return { users, cases, links, workflow, push, authz, centres, service, usersSvc, worker, hazardStore, hazards, imageJobs };
}

let n = 0;
export async function addUser(
  users: MemoryUserStore,
  over: Partial<UserRecord> & Pick<UserRecord, "role">,
  at: { lat: number; lng: number } = AHMEDABAD,
): Promise<UserRecord> {
  n++;
  const u: UserRecord = {
    userId: over.userId ?? `user-${n}`,
    name: `Volunteer ${n}`,
    verified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...(over.role === "volunteer"
      ? { onDuty: true, lat: at.lat, lng: at.lng, dutyCell: dutyCell(at), lastSeen: new Date().toISOString(), fcmTokens: [`token-${n}-xxxxxxxxxxxxxxxxxxxx`] }
      : {}),
    ...over,
  };
  await users.put(u);
  return u;
}
