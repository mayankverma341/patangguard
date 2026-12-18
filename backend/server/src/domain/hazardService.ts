import { randomUUID } from "node:crypto";
import ngeohash from "ngeohash";
import type { Authorizer } from "../authz/cedar.js";
import { DUTY_PRECISION, cellsAround, distanceKm, dutyCell, inGujarat, type LatLng } from "../lib/geo.js";
import type { Photos, Queue, Routes } from "../services/ports.js";
import type { HazardStore } from "../store/types.js";
import { AppError, badRequest, conflict, forbidden, notFound } from "./errors.js";
import { hazardView, type HazardRecord, type UserRecord } from "./types.js";

/** How long a report stays on the map without a new report at the same spot. */
export const HAZARD_TTL_S = 24 * 3600;
/** Reports this close together are the same string. */
export const SAME_SPOT_M = 30;
/** The person clearing a report must be standing this close to it. */
export const CLEAR_RADIUS_M = 50;
/** Half-size of the box routes are asked to avoid around each report (about 30 m). */
const AVOID_HALF_DEG = 0.0003;
/** Amazon Location limits avoid areas per request; the closest ones to the route matter most. */
const MAX_AVOID_AREAS = 20;
/** Map queries over more cells than this ask the client to zoom in. */
const MAX_CELLS = 300;

const SHOWN: HazardRecord["status"][] = ["active", "clear_pending"];
const RAW_KEY = /^raw\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

export interface HazardServiceDeps {
  hazards: HazardStore;
  photos: Photos;
  imageQueue: Queue;
  routes: Routes;
  authz: Authorizer;
  now?: () => number;
}

export class HazardService {
  private readonly now: () => number;
  constructor(private readonly d: HazardServiceDeps) {
    this.now = d.now ?? (() => Date.now());
  }

  private live(h: HazardRecord) {
    return SHOWN.includes(h.status) && h.expiresAt > this.now() / 1000;
  }

  /** A new report, or one more report for a string already on the map within 30 m (extends its expiry). */
  async report(input: { lat: number; lng: number; rawKey: string; userId?: string; phone?: string }) {
    if (!inGujarat(input)) throw badRequest("outside_gujarat", "PatangGuard covers Gujarat only.");
    if (!RAW_KEY.test(input.rawKey)) throw badRequest("bad_photo");
    if (!input.userId && !input.phone) throw badRequest("phone_required");

    const at = new Date(this.now()).toISOString();
    const expiresAt = Math.floor(this.now() / 1000) + HAZARD_TTL_S;
    const nearby = (await this.d.hazards.inCells(cellsAround(input, 0.1)))
      .filter((h) => this.live(h) && distanceKm(h, input) * 1000 <= SAME_SPOT_M)
      .sort((a, b) => distanceKm(a, input) - distanceKm(b, input));
    if (nearby[0]) {
      const h = nearby[0];
      const updated = await this.d.hazards.update(
        h.hazardId,
        { reportCount: h.reportCount + 1, lastReportedAt: at, expiresAt, ...(h.photoKey ? {} : { rawKey: input.rawKey }) },
        SHOWN,
      );
      if (updated && !h.photoKey) await this.d.imageQueue.send({ type: "blur_hazard", hazardId: h.hazardId });
      return { hazard: hazardView(updated ?? h), merged: true };
    }

    const h: HazardRecord = {
      hazardId: randomUUID(),
      cell: dutyCell(input),
      lat: input.lat,
      lng: input.lng,
      status: "active",
      rawKey: input.rawKey,
      reportCount: 1,
      ...(input.userId ? { reporterId: input.userId } : {}),
      ...(input.phone ? { reporterPhone: input.phone } : {}),
      createdAt: at,
      lastReportedAt: at,
      expiresAt,
    };
    await this.d.hazards.create(h);
    await this.d.imageQueue.send({ type: "blur_hazard", hazardId: h.hazardId });
    return { hazard: hazardView(h), merged: false };
  }

  /** Live reports inside a bounding box [minLng, minLat, maxLng, maxLat]. */
  async inBox(box: [number, number, number, number]) {
    const [minLng, minLat, maxLng, maxLat] = box;
    if (!(minLng < maxLng && minLat < maxLat)) throw badRequest("bad_bbox");
    const cells = ngeohash.bboxes(minLat, minLng, maxLat, maxLng, DUTY_PRECISION);
    if (cells.length > MAX_CELLS) throw new AppError(422, "zoom_in");
    return (await this.d.hazards.inCells(cells))
      .filter((h) => this.live(h) && h.lng >= minLng && h.lng <= maxLng && h.lat >= minLat && h.lat <= maxLat)
      .map(hazardView);
  }

  async get(hazardId: string) {
    const h = await this.d.hazards.get(hazardId);
    if (!h || h.status === "removed") throw notFound();
    return hazardView(h);
  }

  /** Redirect target for the blurred photo. Unblurred photos are never served. */
  async photoUrl(hazardId: string, which: "before" | "after") {
    const h = await this.d.hazards.get(hazardId);
    const key = which === "before" ? h?.photoKey : h?.clearPhotoKey;
    if (!h || h.status === "removed" || !key) throw notFound();
    return this.d.photos.presignGet(key, 300);
  }

  /** "String removed": the user must be within 50 m; the worker blurs the after-photo and asks the AI. */
  async requestClear(user: UserRecord, hazardId: string, input: { lat: number; lng: number; rawKey: string }) {
    if (!this.d.authz.canOnUser(user, "ClearHazard")) throw forbidden();
    if (!RAW_KEY.test(input.rawKey)) throw badRequest("bad_photo");
    const h = await this.d.hazards.get(hazardId);
    if (!h || !this.live(h)) throw notFound();
    const metres = distanceKm(h, input) * 1000;
    if (metres > CLEAR_RADIUS_M) throw badRequest("too_far", `You are ${Math.round(metres)} m away. Move within ${CLEAR_RADIUS_M} m.`);
    const updated = await this.d.hazards.update(
      hazardId,
      { status: "clear_pending", clearRawKey: input.rawKey, clearedBy: user.userId, clearRequestedAt: new Date(this.now()).toISOString() },
      ["active"],
    );
    if (!updated) throw conflict("already_being_cleared");
    await this.d.imageQueue.send({ type: "clear_check", hazardId });
    return hazardView(updated);
  }

  // ---------- Admin ----------

  async pendingReviews(admin: UserRecord) {
    if (!this.d.authz.canOnUser(admin, "ReviewHazard")) throw forbidden();
    return (await this.d.hazards.withStatus("clear_pending")).filter((h) => this.live(h)).map(hazardView);
  }

  /** Admin decision on a clear request: cleared, or back to active. */
  async review(admin: UserRecord, hazardId: string, cleared: boolean) {
    if (!this.d.authz.canOnUser(admin, "ReviewHazard")) throw forbidden();
    const updated = await this.d.hazards.update(hazardId, { status: cleared ? "cleared" : "active", reviewedBy: admin.userId }, ["clear_pending"]);
    if (!updated) throw conflict("not_pending");
    return hazardView(updated);
  }

  /** Admin removes a bad report (wrong place, abuse). */
  async remove(admin: UserRecord, hazardId: string) {
    if (!this.d.authz.canOnUser(admin, "ReviewHazard")) throw forbidden();
    const updated = await this.d.hazards.update(hazardId, { status: "removed", reviewedBy: admin.userId }, ["active", "clear_pending"]);
    if (!updated) throw notFound();
    return hazardView(updated);
  }

  // ---------- Routing ----------

  /** Driving route that avoids live reports near the way. */
  async route(from: LatLng, to: LatLng) {
    if (!inGujarat(from) || !inGujarat(to)) throw badRequest("outside_gujarat");
    const pad = 0.02; // ~2 km around the straight line
    const box: [number, number, number, number] = [
      Math.min(from.lng, to.lng) - pad,
      Math.min(from.lat, to.lat) - pad,
      Math.max(from.lng, to.lng) + pad,
      Math.max(from.lat, to.lat) + pad,
    ];
    let hazards: ReturnType<typeof hazardView>[] = [];
    try {
      hazards = await this.inBox(box);
    } catch (e) {
      if (!(e instanceof AppError && e.code === "zoom_in")) throw e; // very long trip: route without avoidance
    }
    // Closest to the straight line first.
    const mid = { lat: (from.lat + to.lat) / 2, lng: (from.lng + to.lng) / 2 };
    const avoid = hazards
      .sort((a, b) => distanceKm(a, mid) - distanceKm(b, mid))
      .slice(0, MAX_AVOID_AREAS)
      .map((h) => [h.lng - AVOID_HALF_DEG, h.lat - AVOID_HALF_DEG, h.lng + AVOID_HALF_DEG, h.lat + AVOID_HALF_DEG] as [number, number, number, number]);
    const r = await this.d.routes.route(from, to, avoid);
    if (!r) throw new AppError(503, "routing_unavailable");
    return { ...r, avoided: avoid.length, hazards };
  }
}
