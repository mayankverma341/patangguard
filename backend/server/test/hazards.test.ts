import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { VisionChecker, type JsonModel } from "../src/ai/index.js";
import { CedarAuthorizer } from "../src/authz/cedar.js";
import { HAZARD_TTL_S, HazardService } from "../src/domain/hazardService.js";
import { blurBoxes, normalise } from "../src/lib/blur.js";
import type { Routes } from "../src/services/ports.js";
import { MemoryHazardStore } from "../src/store/memory.js";
import { ImageWorker } from "../src/worker/imageWorker.js";
import { addUser, fakePhotos, noRoutes, setup } from "./helpers.js";

const ROAD = { lat: 23.0301, lng: 72.5801 };
const raw = (n: number) => `raw/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.jpg`;
const metresNorth = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_320, lng: p.lng });

function service(opts: { now?: () => number; routes?: Routes } = {}) {
  const store = new MemoryHazardStore();
  const jobs: Record<string, unknown>[] = [];
  const svc = new HazardService({
    hazards: store,
    photos: fakePhotos,
    imageQueue: { send: async (m) => void jobs.push(m) },
    routes: opts.routes ?? noRoutes,
    authz: new CedarAuthorizer(undefined, () => {}),
    now: opts.now,
  });
  return { store, jobs, svc };
}

describe("hazard reports", () => {
  it("creates a report, queues the blur and merges a second report within 30 m", async () => {
    const { svc, jobs, store } = service();
    const a = await svc.report({ ...ROAD, rawKey: raw(1), phone: "9876543210" });
    expect(a.merged).toBe(false);
    expect(jobs).toEqual([{ type: "blur_hazard", hazardId: a.hazard.hazardId }]);

    const b = await svc.report({ ...metresNorth(ROAD, 20), rawKey: raw(2), phone: "9876543211" });
    expect(b.merged).toBe(true);
    expect(b.hazard.hazardId).toBe(a.hazard.hazardId);
    expect(b.hazard.reportCount).toBe(2);
    expect(store.hazards.size).toBe(1);

    const far = await svc.report({ ...metresNorth(ROAD, 80), rawKey: raw(3), phone: "9876543212" });
    expect(far.merged).toBe(false);
  });

  it("needs a phone number unless signed in, and a raw/ photo", async () => {
    const { svc } = service();
    await expect(svc.report({ ...ROAD, rawKey: raw(1) })).rejects.toMatchObject({ code: "phone_required" });
    await expect(svc.report({ ...ROAD, rawKey: "cases/x.jpg", phone: "9876543210" })).rejects.toMatchObject({ code: "bad_photo" });
    await expect(svc.report({ lat: 19.07, lng: 72.88, rawKey: raw(1), phone: "9876543210" })).rejects.toMatchObject({ code: "outside_gujarat" });
    expect((await svc.report({ ...ROAD, rawKey: raw(1), userId: "u1" })).merged).toBe(false);
  });

  it("hides reports after 24 hours even before DynamoDB TTL deletes them", async () => {
    let now = Date.parse("2027-01-14T08:00:00Z");
    const { svc } = service({ now: () => now });
    await svc.report({ ...ROAD, rawKey: raw(1), phone: "9876543210" });
    const box: [number, number, number, number] = [72.57, 23.02, 72.59, 23.04];
    expect(await svc.inBox(box)).toHaveLength(1);
    now += (HAZARD_TTL_S + 60) * 1000;
    expect(await svc.inBox(box)).toHaveLength(0);
  });

  it("asks the client to zoom in for very large map views", async () => {
    const { svc } = service();
    await expect(svc.inBox([68, 20, 74.6, 24.8])).rejects.toMatchObject({ code: "zoom_in" });
  });
});

describe("clearing a report", () => {
  it("only within 50 m, by a signed-in user, once", async () => {
    const s = setup();
    const u = await addUser(s.users, { role: "citizen" });
    const { hazard } = await s.hazards.report({ ...ROAD, rawKey: raw(1), phone: "9876543210" });
    await expect(s.hazards.requestClear(u, hazard.hazardId, { ...metresNorth(ROAD, 70), rawKey: raw(2) })).rejects.toMatchObject({ code: "too_far" });
    const pending = await s.hazards.requestClear(u, hazard.hazardId, { ...metresNorth(ROAD, 40), rawKey: raw(2) });
    expect(pending.status).toBe("clear_pending");
    expect(s.imageJobs.at(-1)).toEqual({ type: "clear_check", hazardId: hazard.hazardId });
    await expect(s.hazards.requestClear(u, hazard.hazardId, { ...ROAD, rawKey: raw(3) })).rejects.toMatchObject({ code: "already_being_cleared" });
  });

  it("lets only admins review or remove reports", async () => {
    const s = setup();
    const u = await addUser(s.users, { role: "citizen" });
    const admin = await addUser(s.users, { role: "admin" });
    const { hazard } = await s.hazards.report({ ...ROAD, rawKey: raw(1), phone: "9876543210" });
    await s.hazards.requestClear(u, hazard.hazardId, { ...ROAD, rawKey: raw(2) });
    await expect(s.hazards.pendingReviews(u)).rejects.toMatchObject({ code: "forbidden" });
    expect((await s.hazards.pendingReviews(admin)).map((h) => h.hazardId)).toEqual([hazard.hazardId]);
    expect((await s.hazards.review(admin, hazard.hazardId, false)).status).toBe("active");
    expect((await s.hazards.remove(admin, hazard.hazardId)).status).toBe("removed");
    await expect(s.hazards.get(hazard.hazardId)).rejects.toMatchObject({ code: "not_found" });
  });
});

async function testPhoto(): Promise<Buffer> {
  // Grey background with a sharp black-and-white checkerboard where the "face" is.
  const squares = [];
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      if ((x + y) % 2 === 0) squares.push({ input: { create: { width: 10, height: 10, channels: 3 as const, background: "#000" } }, left: 100 + x * 10, top: 50 + y * 10 });
  return sharp({ create: { width: 400, height: 300, channels: 3, background: "#888" } })
    .composite([{ input: { create: { width: 80, height: 80, channels: 3, background: "#fff" } }, left: 100, top: 50 }, ...squares])
    .withMetadata({ exif: { IFD0: { Make: "TestPhone" } } })
    .jpeg()
    .toBuffer();
}

async function stdevOf(img: Buffer, left: number, top: number, size: number) {
  // stats() reads the input image, so materialise the crop first.
  const crop = await sharp(img).extract({ left, top, width: size, height: size }).png().toBuffer();
  const { channels } = await sharp(crop).stats();
  return channels[0]!.stdev;
}

describe("face blur", () => {
  it("blurs the face box and strips EXIF", async () => {
    const jpeg = await normalise(await testPhoto());
    expect((await sharp(jpeg).metadata()).exif).toBeUndefined();
    const before = await stdevOf(jpeg, 110, 60, 60);
    const out = await blurBoxes(jpeg, [{ left: 100 / 400, top: 50 / 300, width: 80 / 400, height: 80 / 300 }]);
    expect(await stdevOf(out, 110, 60, 60)).toBeLessThan(before / 4);
    // Far from the face, the photo is unchanged.
    expect(Math.abs((await stdevOf(out, 300, 200, 50)) - (await stdevOf(jpeg, 300, 200, 50)))).toBeLessThan(2);
  });
});

describe("image worker", () => {
  const model = (reply: string): JsonModel => ({ provider: "gemini", generateJson: async () => reply });

  async function run(aiReply: string | null) {
    const s = setup();
    const u = await addUser(s.users, { role: "citizen" });
    const photo = await testPhoto();
    await fakePhotos.putBytes(raw(1), photo, "image/jpeg");
    await fakePhotos.putBytes(raw(2), photo, "image/jpeg");
    const worker = new ImageWorker({
      hazards: s.hazardStore,
      photos: fakePhotos,
      faces: { detect: async () => [{ left: 0.25, top: 0.16, width: 0.2, height: 0.27 }] },
      ai: new VisionChecker(aiReply ? model(aiReply) : null, () => {}),
      log: () => {},
    });
    const { hazard } = await s.hazards.report({ ...ROAD, rawKey: raw(1), phone: "9876543210" });
    await worker.handle({ type: "blur_hazard", hazardId: hazard.hazardId });
    const blurred = (await s.hazardStore.get(hazard.hazardId))!;
    expect(blurred.photoKey).toBe(`hazards/${hazard.hazardId}/before.jpg`);
    expect(blurred.rawKey).toBeUndefined();
    expect(fakePhotos.store.has(raw(1))).toBe(false); // the unblurred upload is gone

    await s.hazards.requestClear(u, hazard.hazardId, { ...ROAD, rawKey: raw(2) });
    await worker.handle({ type: "clear_check", hazardId: hazard.hazardId });
    return (await s.hazardStore.get(hazard.hazardId))!;
  }

  it("clears when the AI is confident it's the same place with no string", async () => {
    const h = await run('{"samePlace":true,"stringVisible":false,"confidence":0.9}');
    expect(h.status).toBe("cleared");
    expect(h.clearPhotoKey).toBeDefined();
  });

  it("leaves it for an admin when string is still visible, or AI is off", async () => {
    expect((await run('{"samePlace":true,"stringVisible":true,"confidence":0.9}')).status).toBe("clear_pending");
    expect((await run(null)).status).toBe("clear_pending");
  });
});

describe("routes that avoid manja", () => {
  it("passes nearby reports as avoid boxes and returns the route", async () => {
    let avoidSeen: [number, number, number, number][] = [];
    const routes: Routes = {
      ...noRoutes,
      async route(_from, _to, avoid) {
        avoidSeen = avoid;
        return { line: [[72.57, 23.02], [72.59, 23.04]], seconds: 600, meters: 4000 };
      },
    };
    const { svc } = service({ routes });
    await svc.report({ ...ROAD, rawKey: raw(1), phone: "9876543210" });
    const r = await svc.route({ lat: 23.02, lng: 72.57 }, { lat: 23.04, lng: 72.59 });
    expect(r.avoided).toBe(1);
    const [minLng, minLat, maxLng, maxLat] = avoidSeen[0]!;
    expect(minLng).toBeLessThan(ROAD.lng);
    expect(maxLng).toBeGreaterThan(ROAD.lng);
    expect(minLat).toBeLessThan(ROAD.lat);
    expect(maxLat).toBeGreaterThan(ROAD.lat);
    expect((maxLng - minLng) * 111_320 * Math.cos((ROAD.lat * Math.PI) / 180)).toBeLessThan(80); // ~60 m wide
  });

  it("returns 503 when routing is unavailable so the app can fall back to Google Maps", async () => {
    const { svc } = service();
    await expect(svc.route({ lat: 23.02, lng: 72.57 }, { lat: 23.04, lng: 72.59 })).rejects.toMatchObject({ status: 503 });
  });
});
