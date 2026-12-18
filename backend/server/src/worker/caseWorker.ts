import { z } from "zod";
import type { CaseService } from "../domain/caseService.js";
import type { CaseRecord, UserRecord } from "../domain/types.js";
import { cellsAround, distanceKm } from "../lib/geo.js";
import type { Push, Routes, Workflow } from "../services/ports.js";
import type { CaseStore, UserStore } from "../store/types.js";

/** Offer radius per round, in km. After the last round the case goes to `no_volunteer`. */
export const ROUND_RADIUS_KM = [3, 7, 15];
/** Offers go to this many volunteers per round, picked by travel time from the closest 10. */
export const OFFERS_PER_ROUND = 5;
/** A volunteer whose app hasn't refreshed their position in this long is treated as off duty. */
const STALE_MS = 2 * 3600 * 1000;

const SEVERITY_TITLE = { red: "🔴 Urgent", yellow: "🟡 Needs care", green: "🟢 Mild" } as const;

export const WorkerMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("offer_round"), caseId: z.string(), round: z.number().int().min(1), taskToken: z.string() }),
  z.object({
    type: z.literal("await"),
    caseId: z.string(),
    step: z.enum(["accept", "pickup", "delivery"]),
    taskToken: z.string(),
  }),
  z.object({ type: z.literal("no_volunteer"), caseId: z.string() }),
  // Waits for a token so the next offer round can't run before the volunteer is released.
  z.object({
    type: z.literal("release_volunteer"),
    caseId: z.string(),
    reason: z.enum(["dropout", "timeout"]),
    taskToken: z.string(),
  }),
]);
export type WorkerMessage = z.infer<typeof WorkerMessage>;

const PAST_STEP: Record<"accept" | "pickup" | "delivery", CaseRecord["status"][]> = {
  accept: ["accepted", "picked_up", "at_clinic", "received", "treated", "released", "died"],
  pickup: ["picked_up", "at_clinic", "received", "treated", "released", "died"],
  delivery: ["received", "treated", "released", "died"],
};

export interface CaseWorkerDeps {
  cases: CaseStore;
  users: UserStore;
  workflow: Workflow;
  push: Push;
  routes: Routes;
  service: CaseService;
  log?: (m: string) => void;
}

/** Handles messages the case state machine puts on the offer queue. Every handler is safe to run twice. */
export class CaseWorker {
  private readonly log: (m: string) => void;
  constructor(private readonly d: CaseWorkerDeps) {
    this.log = d.log ?? ((m) => console.info(m));
  }

  async handle(raw: unknown): Promise<void> {
    const msg = WorkerMessage.parse(raw);
    switch (msg.type) {
      case "offer_round":
        return this.offerRound(msg.caseId, msg.round, msg.taskToken);
      case "await":
        return this.awaitStep(msg.caseId, msg.step, msg.taskToken);
      case "no_volunteer":
        await this.d.cases.transition(msg.caseId, ["reported", "offered"], "no_volunteer", {}, { event: "no_volunteer", actor: "system" });
        return;
      case "release_volunteer": {
        await this.d.service.releaseVolunteer(msg.caseId, msg.reason);
        const c = await this.d.cases.get(msg.caseId);
        if (c?.status === "cancelled") return this.d.workflow.fail(msg.taskToken, "Cancelled", "Case cancelled");
        return this.d.workflow.succeed(msg.taskToken, { released: true });
      }
    }
  }

  /** Picks volunteers for this round, records the offer and the task token, and sends the push notifications. */
  async offerRound(caseId: string, round: number, taskToken: string): Promise<void> {
    const c = await this.d.cases.get(caseId);
    if (!c) return this.d.workflow.fail(taskToken, "CaseNotFound", caseId);
    if (c.status === "cancelled") return this.d.workflow.fail(taskToken, "Cancelled", "Case cancelled");
    if (PAST_STEP.accept.includes(c.status)) return this.d.workflow.succeed(taskToken, { volunteerId: c.assignee });

    const radius = ROUND_RADIUS_KM[Math.min(round, ROUND_RADIUS_KM.length) - 1]!;
    const chosen = await this.pickVolunteers(c, radius);
    const offeredTo = [...new Set([...(c.offeredTo ?? []), ...chosen.map((v) => v.userId)])];

    const updated = await this.d.cases.transition(
      caseId,
      ["reported", "offered", "no_volunteer"],
      "offered",
      { round, offeredTo, taskToken, taskStep: "offer" },
      { event: "offer_round", actor: "system", from: c.status, detail: { round, radiusKm: radius, offered: chosen.length } },
    );
    if (!updated) {
      // Accepted or cancelled between our read and write: let the state machine move on.
      const now = await this.d.cases.get(caseId);
      if (now && PAST_STEP.accept.includes(now.status)) await this.d.workflow.succeed(taskToken, { volunteerId: now.assignee });
      return;
    }
    this.log(`[offer] case ${c.code} round ${round} (${radius} km): offered to ${chosen.length}`);

    for (const v of chosen) {
      const km = distanceKm(v as { lat: number; lng: number }, c).toFixed(1);
      const res = await this.d.push.send(v.fcmTokens ?? [], {
        title: `${SEVERITY_TITLE[c.severity]} – injured bird ${km} km away`,
        body: "Tap to see the bird and accept the rescue.",
        link: `/cases/${c.caseId}`,
        data: { caseId: c.caseId, kind: "offer" },
      });
      if (res.deadTokens.length) await this.d.users.removeFcmTokens(v.userId, res.deadTokens);
    }
  }

  /** On-duty, verified, free volunteers within the radius, closest by travel time first. */
  async pickVolunteers(c: CaseRecord, radiusKm: number): Promise<UserRecord[]> {
    const cutoff = Date.now() - STALE_MS;
    const excluded = new Set([...(c.excluded ?? []), ...(c.offeredTo ?? [])]);
    const candidates = (await this.d.users.onDutyInCells(cellsAround(c, radiusKm)))
      .filter(
        (u) =>
          u.role === "volunteer" &&
          u.verified &&
          !u.activeCaseId &&
          !excluded.has(u.userId) &&
          u.lat !== undefined &&
          u.lng !== undefined &&
          (u.fcmTokens?.length ?? 0) > 0 &&
          (!u.lastSeen || Date.parse(u.lastSeen) >= cutoff),
      )
      .map((u) => ({ u, km: distanceKm({ lat: u.lat!, lng: u.lng! }, c) }))
      .filter((x) => x.km <= radiusKm)
      .sort((a, b) => a.km - b.km)
      .slice(0, 10);

    const secs = await this.d.routes.travelSeconds(
      candidates.map((x) => ({ lat: x.u.lat!, lng: x.u.lng! })),
      c,
    );
    return candidates
      .map((x, i) => ({ ...x, s: secs?.[i] ?? x.km * 120 }))
      .sort((a, b) => a.s - b.s)
      .slice(0, OFFERS_PER_ROUND)
      .map((x) => x.u);
  }

  /** Stores the token the state machine is waiting on. If the step already happened, finishes it straight away. */
  async awaitStep(caseId: string, step: "accept" | "pickup" | "delivery", taskToken: string): Promise<void> {
    const c = await this.d.cases.get(caseId);
    if (!c) return this.d.workflow.fail(taskToken, "CaseNotFound", caseId);
    if (c.status === "cancelled") return this.d.workflow.fail(taskToken, "Cancelled", "Case cancelled");
    if (PAST_STEP[step].includes(c.status)) return this.d.workflow.succeed(taskToken, { alreadyDone: step });
    await this.d.cases.patch(caseId, { taskToken, taskStep: step === "accept" ? "offer" : step });
  }
}
