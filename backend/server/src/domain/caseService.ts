import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { VisionChecker } from "../ai/index.js";
import type { Authorizer, CaseAction } from "../authz/cedar.js";
import { dutyCell, inGujarat, type LatLng } from "../lib/geo.js";
import type { Photos, Routes, Workflow } from "../services/ports.js";
import type { CaseStore, ShortLinkStore, UserStore } from "../store/types.js";
import { severityFrom, type Answers } from "../triage/severity.js";
import { nearestEligible, type Centre } from "./centres.js";
import { AppError, badRequest, conflict, forbidden, notFound } from "./errors.js";
import { finderView, offerView, type CaseRecord, type UserRecord } from "./types.js";

export interface CaseServiceDeps {
  cases: CaseStore;
  users: UserStore;
  links: ShortLinkStore;
  workflow: Workflow;
  photos: Photos;
  routes: Routes;
  authz: Authorizer;
  ai: VisionChecker;
  centres: Centre[];
  publicApiUrl: string;
  demoTimeFactor: number;
}

/** Real-time Step Functions timers in seconds. Divided by DEMO_TIME_FACTOR in demo mode. */
export const TIMERS = { offer: 300, lateAccept: 7200, pickup: 1800, delivery: 10800 };
export const MAX_PHOTOS = 3;
const PHOTO_LINK_TTL = 7 * 24 * 3600;

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export interface ReportInput {
  lat: number;
  lng: number;
  phone: string;
  answers?: Answers;
  photoKeys?: string[];
  aiPrefill?: unknown;
}

export class CaseService {
  constructor(private readonly d: CaseServiceDeps) {}

  // ---------- Finder (no login) ----------

  async report(input: ReportInput) {
    if (!inGujarat(input)) throw badRequest("outside_gujarat", "PatangGuard covers Gujarat only.");
    const photoKeys = input.photoKeys ?? [];
    if (photoKeys.length > MAX_PHOTOS || photoKeys.some((k) => !/^cases\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(k))) {
      throw badRequest("bad_photos");
    }
    const answers = input.answers ?? {};
    const token = randomBytes(24).toString("base64url");
    const at = new Date().toISOString();
    const c: CaseRecord = {
      caseId: randomUUID(),
      code: `PG-${randomInt(1000, 9999)}`,
      status: "reported",
      version: 1,
      lat: input.lat,
      lng: input.lng,
      geohash: dutyCell(input),
      severity: severityFrom(answers),
      answers,
      ...(input.aiPrefill ? { aiPrefill: input.aiPrefill } : {}),
      photoKeys,
      finderPhone: input.phone,
      finderTokenHash: hashToken(token),
      offeredTo: [],
      excluded: [],
      createdAt: at,
      updatedAt: at,
    };
    await this.d.cases.create(c, { event: "reported", actor: "finder", to: "reported" });

    let photoUrl: string | undefined;
    if (photoKeys[0]) {
      const shortId = randomBytes(6).toString("base64url");
      await this.d.links.create(shortId, photoKeys[0], PHOTO_LINK_TTL);
      photoUrl = `${this.d.publicApiUrl}/p/${shortId}`;
    }

    const f = this.d.demoTimeFactor;
    const executionArn = await this.d.workflow.start(c.caseId, {
      caseId: c.caseId,
      timers: Object.fromEntries(Object.entries(TIMERS).map(([k, v]) => [k, Math.max(10, Math.round(v / f))])),
    });
    if (executionArn) await this.d.cases.patch(c.caseId, { executionArn });

    return { caseId: c.caseId, code: c.code, token, severity: c.severity, photoUrl };
  }

  async finderStatus(caseId: string, token: string) {
    const c = await this.finderCase(caseId, token);
    const centre = c.centreId ? this.d.centres.find((x) => x.id === c.centreId) : undefined;
    return { ...finderView(c), centre: centre ? { id: centre.id, nameGu: centre.nameGu, nameEn: centre.nameEn } : null };
  }

  async cancelByFinder(caseId: string, token: string) {
    const c = await this.finderCase(caseId, token);
    const updated = await this.d.cases.transition(
      caseId,
      ["reported", "offered", "no_volunteer", "accepted"],
      "cancelled",
      {},
      { event: "cancelled", actor: "finder", from: c.status },
      ["taskToken", "taskStep"],
    );
    if (!updated) throw conflict("cannot_cancel");
    if (c.assignee) await this.d.users.clearActiveCase(c.assignee, caseId);
    if (c.taskToken) await this.d.workflow.fail(c.taskToken, "Cancelled", "Finder cancelled the report");
    return finderView(updated);
  }

  private async finderCase(caseId: string, token: string) {
    const c = await this.d.cases.get(caseId);
    // Same error for wrong id and wrong token so ids can't be probed.
    if (!c || c.finderTokenHash !== hashToken(token)) throw notFound();
    return c;
  }

  /** AI suggestions for the checklist. Returns null when AI is off or fails; the form works without it. */
  async prefill(photoKeys: string[]) {
    if (photoKeys.length === 0 || photoKeys.length > MAX_PHOTOS || photoKeys.some((k) => !k.startsWith("cases/"))) {
      throw badRequest("bad_photos");
    }
    const images = (
      await Promise.all(
        photoKeys.map(async (k) => {
          const bytes = await this.d.photos.getBytes(k);
          const mimeType = k.endsWith(".png") ? "image/png" : k.endsWith(".webp") ? "image/webp" : "image/jpeg";
          return bytes ? { bytes, mimeType: mimeType as "image/jpeg" | "image/png" | "image/webp" } : null;
        }),
      )
    ).filter((x) => x !== null);
    return this.d.ai.prefillChecklist(images);
  }

  // ---------- Volunteer ----------

  async viewForUser(user: UserRecord, caseId: string) {
    const c = await this.mustGet(caseId);
    if (this.d.authz.canOnCase(user, "ViewFinderPhone", c)) {
      const centre = c.centreId ? this.d.centres.find((x) => x.id === c.centreId) : undefined;
      return { ...offerView(c), assignee: c.assignee, finderPhone: c.finderPhone, centre: centre ?? null, mine: true };
    }
    if (c.offeredTo?.includes(user.userId) || (user.role === "clinic_staff" && user.centreId && user.centreId === c.centreId)) {
      return { ...offerView(c), mine: false };
    }
    throw forbidden();
  }

  async accept(user: UserRecord, caseId: string) {
    const c = await this.mustGet(caseId);
    this.require(user, "AcceptCase", c);
    const res = await this.d.cases.accept(caseId, user);
    if (!res.ok) throw conflict(res.reason === "busy" ? "already_holding_a_bird" : "already_taken");
    if (c.taskToken && (c.taskStep === "offer" || c.taskStep === undefined)) {
      await this.d.workflow.succeed(c.taskToken, { volunteerId: user.userId });
      await this.d.cases.patch(caseId, {}, undefined, ["taskToken", "taskStep"]);
    }
    return this.viewForUser(user, caseId);
  }

  async pickedUp(user: UserRecord, caseId: string) {
    const c = await this.mustGet(caseId);
    this.require(user, "MarkPickedUp", c);
    const updated = await this.d.cases.transition(caseId, ["accepted"], "picked_up", {}, { event: "picked_up", actor: user.userId, from: c.status });
    if (!updated) throw conflict("wrong_status");
    await this.succeedIf(updated, "pickup", { pickedUp: true });
    return { case: await this.viewForUser(user, caseId), destinations: await this.destinations(updated) };
  }

  /** Top 3 centres for this bird's severity, ranked by driving time from the volunteer's current position. */
  async destinations(c: CaseRecord, from: LatLng = c) {
    const near = nearestEligible(this.d.centres, from, c.severity, 10);
    const secs = await this.d.routes.travelSecondsTo(from, near.map((n) => n.centre));
    const ranked = near
      .map((n, i) => ({ ...n, seconds: secs?.[i] ?? null }))
      .sort((a, b) => (a.seconds ?? a.km * 120) - (b.seconds ?? b.km * 120)); // ~30 km/h when unknown
    return ranked.slice(0, 3).map((r) => ({ centre: r.centre, km: Math.round(r.km * 10) / 10, minutes: r.seconds ? Math.round(r.seconds / 60) : null }));
  }

  /** The same 3 options again, e.g. after the volunteer reloads the app between pickup and choosing. */
  async destinationsFor(user: UserRecord, caseId: string, from?: LatLng) {
    const c = await this.mustGet(caseId);
    this.require(user, "MarkPickedUp", c);
    return this.destinations(c, from ?? c);
  }

  async setDestination(user: UserRecord, caseId: string, centreId: string) {
    const c = await this.mustGet(caseId);
    this.require(user, "MarkPickedUp", c);
    const centre = this.d.centres.find((x) => x.id === centreId);
    if (!centre) throw badRequest("unknown_centre");
    if (!nearestEligible([centre], c, c.severity, 1).length) throw badRequest("centre_not_suitable_for_severity");
    const updated = await this.d.cases.patch(caseId, { centreId }, ["accepted", "picked_up"]);
    if (!updated) throw conflict("wrong_status");
    return this.viewForUser(user, caseId);
  }

  async atClinic(user: UserRecord, caseId: string) {
    const c = await this.mustGet(caseId);
    this.require(user, "MarkAtClinic", c);
    if (!c.centreId) throw badRequest("choose_destination_first");
    const updated = await this.d.cases.transition(caseId, ["picked_up"], "at_clinic", {}, { event: "at_clinic", actor: user.userId, from: c.status });
    if (!updated) throw conflict("wrong_status");
    return this.viewForUser(user, caseId);
  }

  async cantMakeIt(user: UserRecord, caseId: string) {
    const c = await this.mustGet(caseId);
    this.require(user, "CantMakeIt", c);
    if (!["accepted", "picked_up"].includes(c.status)) throw conflict("wrong_status");
    if (c.taskToken && (c.taskStep === "pickup" || c.taskStep === "delivery")) {
      // The state machine catches this, frees the volunteer and starts a new offer round without them.
      await this.d.workflow.fail(c.taskToken, "Dropout", `Volunteer ${user.userId} dropped out`);
      await this.d.cases.patch(caseId, {}, undefined, ["taskToken", "taskStep"]);
    } else {
      await this.releaseVolunteer(caseId, "dropout");
    }
    return { ok: true };
  }

  // ---------- Clinic ----------

  async received(user: UserRecord, caseId: string) {
    const c = await this.mustGet(caseId);
    this.require(user, "MarkReceived", c);
    const updated = await this.d.cases.transition(
      caseId,
      ["accepted", "picked_up", "at_clinic"],
      "received",
      {},
      { event: "received", actor: user.userId, from: c.status },
    );
    if (!updated) throw conflict("wrong_status");
    if (c.assignee) await this.d.users.clearActiveCase(c.assignee, caseId);
    // Ends the workflow whether it is waiting on pickup or delivery.
    await this.succeedIf(updated, "pickup", { received: true });
    await this.succeedIf(updated, "delivery", { received: true });
    return offerView(updated);
  }

  async treated(user: UserRecord, caseId: string) {
    return this.clinicStep(user, caseId, "MarkTreated", ["received"], "treated");
  }

  async died(user: UserRecord, caseId: string) {
    return this.clinicStep(user, caseId, "MarkDied", ["received", "treated"], "died");
  }

  async vetSignoff(user: UserRecord, caseId: string) {
    const c = await this.mustGet(caseId);
    this.require(user, "VetSignoff", c);
    const updated = await this.d.cases.patch(caseId, { vetSignoff: { vetId: user.userId, at: new Date().toISOString() } }, ["treated"]);
    if (!updated) throw conflict("wrong_status");
    return offerView(updated);
  }

  async release(user: UserRecord, caseId: string) {
    return this.clinicStep(user, caseId, "ReleaseBird", ["treated"], "released");
  }

  async clinicInbox(user: UserRecord) {
    if (user.role !== "clinic_staff" || !user.verified || !user.centreId) throw forbidden();
    return (await this.d.cases.listByCentre(user.centreId)).map(offerView);
  }

  private async clinicStep(user: UserRecord, caseId: string, action: CaseAction, from: CaseRecord["status"][], to: CaseRecord["status"]) {
    const c = await this.mustGet(caseId);
    this.require(user, action, c);
    const updated = await this.d.cases.transition(caseId, from, to, {}, { event: to, actor: user.userId, from: c.status });
    if (!updated) throw conflict("wrong_status");
    return offerView(updated);
  }

  // ---------- Shared ----------

  /** Puts a case back on offer without its volunteer (dropout or timeout). Idempotent. */
  async releaseVolunteer(caseId: string, reason: "dropout" | "timeout") {
    const c = await this.d.cases.get(caseId);
    if (!c || !["accepted", "picked_up"].includes(c.status) || !c.assignee) return null;
    await this.d.users.clearActiveCase(c.assignee, caseId);
    return this.d.cases.transition(
      caseId,
      ["accepted", "picked_up"],
      "offered",
      { excluded: [...new Set([...(c.excluded ?? []), c.assignee])], offeredTo: (c.offeredTo ?? []).filter((u) => u !== c.assignee) },
      { event: reason, actor: "system", from: c.status, detail: { volunteer: c.assignee } },
      ["assignee", "assigneeName", "centreId", "taskToken", "taskStep"],
    );
  }

  private async succeedIf(c: CaseRecord, step: "pickup" | "delivery", output: Record<string, unknown>) {
    if (c.taskToken && c.taskStep === step) {
      await this.d.workflow.succeed(c.taskToken, output);
      await this.d.cases.patch(c.caseId, {}, undefined, ["taskToken", "taskStep"]);
    }
  }

  private require(user: UserRecord, action: CaseAction, c: CaseRecord) {
    if (!this.d.authz.canOnCase(user, action, c)) throw forbidden();
  }

  private async mustGet(caseId: string) {
    const c = await this.d.cases.get(caseId);
    if (!c) throw notFound();
    return c;
  }
}

export { AppError };
