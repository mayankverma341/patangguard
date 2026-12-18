import type { CaseEvent, CaseRecord, CaseStatus, HazardRecord, HazardStatus, UserRecord } from "../domain/types.js";
import type { AcceptResult, CaseStore, HazardStore, ShortLinkStore, UserStore } from "./types.js";

/**
 * In-memory stores with the same conditional semantics as the DynamoDB ones.
 * Used by tests and by `npm run dev:memory` for local work without AWS.
 */
const now = () => new Date().toISOString();
const clone = <T>(x: T): T => structuredClone(x);

export class MemoryUserStore implements UserStore {
  readonly users = new Map<string, UserRecord>();

  async get(userId: string) {
    const u = this.users.get(userId);
    return u ? clone(u) : null;
  }
  async put(u: UserRecord) {
    this.users.set(u.userId, clone(u));
  }
  async setDuty(userId: string, d: { onDuty: true; lat: number; lng: number; cell: string } | { onDuty: false }) {
    const u = this.users.get(userId);
    if (!u) throw new Error("no user");
    if (d.onDuty) Object.assign(u, { onDuty: true, dutyCell: d.cell, lat: d.lat, lng: d.lng, lastSeen: now() });
    else {
      u.onDuty = false;
      delete u.dutyCell;
    }
  }
  async addFcmToken(userId: string, token: string) {
    const u = this.users.get(userId);
    if (u) u.fcmTokens = [token, ...(u.fcmTokens ?? []).filter((t) => t !== token)].slice(0, 5);
  }
  async removeFcmTokens(userId: string, tokens: string[]) {
    const u = this.users.get(userId);
    if (u?.fcmTokens) u.fcmTokens = u.fcmTokens.filter((t) => !tokens.includes(t));
  }
  async onDutyInCells(cells: string[]) {
    return [...this.users.values()].filter((u) => u.dutyCell && cells.includes(u.dutyCell)).map(clone);
  }
  async listPending() {
    return [...this.users.values()].filter((u) => u.requestedRole && !u.verified).map(clone);
  }
  async verify(userId: string, role: UserRecord["role"], isVet: boolean) {
    const u = this.users.get(userId);
    if (!u) return null;
    Object.assign(u, { role, verified: true, isVet, updatedAt: now() });
    delete u.requestedRole;
    return clone(u);
  }
  async clearActiveCase(userId: string, caseId: string) {
    const u = this.users.get(userId);
    if (u?.activeCaseId === caseId) delete u.activeCaseId;
  }
}

export class MemoryCaseStore implements CaseStore {
  readonly cases = new Map<string, CaseRecord>();
  readonly log: CaseEvent[] = [];

  constructor(private readonly users: MemoryUserStore) {}

  private record(caseId: string, e: Omit<CaseEvent, "caseId" | "sk">) {
    this.log.push({ ...e, caseId, sk: `${now()}#${e.event}` });
  }

  async create(c: CaseRecord, e: Omit<CaseEvent, "caseId" | "sk">) {
    if (this.cases.has(c.caseId)) throw new Error("exists");
    this.cases.set(c.caseId, clone(c));
    this.record(c.caseId, e);
  }
  async get(caseId: string) {
    const c = this.cases.get(caseId);
    return c ? clone(c) : null;
  }
  async transition(
    caseId: string,
    from: CaseStatus[],
    to: CaseStatus,
    patch: Partial<CaseRecord>,
    e: Omit<CaseEvent, "caseId" | "sk">,
    remove: (keyof CaseRecord)[] = [],
  ) {
    const c = this.cases.get(caseId);
    if (!c || !from.includes(c.status)) return null;
    Object.assign(c, patch, { status: to, version: c.version + 1, updatedAt: now() });
    for (const k of remove) delete c[k];
    this.record(caseId, { ...e, to });
    return clone(c);
  }
  async patch(caseId: string, patch: Partial<CaseRecord>, onlyIn?: CaseStatus[], remove: (keyof CaseRecord)[] = []) {
    const c = this.cases.get(caseId);
    if (!c || (onlyIn && !onlyIn.includes(c.status))) return null;
    Object.assign(c, patch, { updatedAt: now() });
    for (const k of remove) delete c[k];
    return clone(c);
  }
  async accept(caseId: string, v: UserRecord): Promise<AcceptResult> {
    const c = this.cases.get(caseId);
    const u = this.users.users.get(v.userId);
    if (!c || !["offered", "no_volunteer"].includes(c.status) || !c.offeredTo?.includes(v.userId)) {
      return { ok: false, reason: "taken" };
    }
    if (!u || u.activeCaseId) return { ok: false, reason: "busy" };
    Object.assign(c, { status: "accepted", assignee: v.userId, assigneeName: v.name ?? "Volunteer", version: c.version + 1 });
    u.activeCaseId = caseId;
    this.record(caseId, { event: "accepted", actor: v.userId, to: "accepted" });
    return { ok: true, case: clone(c) };
  }
  async listByCentre(centreId: string) {
    return [...this.cases.values()].filter((c) => c.centreId === centreId).map(clone);
  }
  async events(caseId: string) {
    return this.log.filter((e) => e.caseId === caseId);
  }
}

export class MemoryShortLinkStore implements ShortLinkStore {
  readonly links = new Map<string, { s3Key: string; expiresAt: number }>();
  async create(shortId: string, s3Key: string, ttlSeconds: number) {
    this.links.set(shortId, { s3Key, expiresAt: Date.now() / 1000 + ttlSeconds });
  }
  async get(shortId: string) {
    const l = this.links.get(shortId);
    return l && l.expiresAt > Date.now() / 1000 ? { s3Key: l.s3Key } : null;
  }
}

export class MemoryHazardStore implements HazardStore {
  readonly hazards = new Map<string, HazardRecord>();
  async create(h: HazardRecord) {
    if (this.hazards.has(h.hazardId)) throw new Error("exists");
    this.hazards.set(h.hazardId, clone(h));
  }
  async get(id: string) {
    const h = this.hazards.get(id);
    return h ? clone(h) : null;
  }
  async inCells(cells: string[]) {
    return [...this.hazards.values()].filter((h) => cells.includes(h.cell)).map(clone);
  }
  async update(id: string, patch: Partial<HazardRecord>, onlyIn: HazardStatus[], remove: (keyof HazardRecord)[] = []) {
    const h = this.hazards.get(id);
    if (!h || !onlyIn.includes(h.status)) return null;
    Object.assign(h, patch);
    for (const k of remove) delete h[k];
    return clone(h);
  }
  async withStatus(status: HazardStatus) {
    return [...this.hazards.values()].filter((h) => h.status === status).map(clone);
  }
}
