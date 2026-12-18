import type { CaseEvent, CaseRecord, CaseStatus, HazardRecord, HazardStatus, UserRecord } from "../domain/types.js";

export type AcceptResult = { ok: true; case: CaseRecord } | { ok: false; reason: "taken" | "busy" };

export interface CaseStore {
  create(c: CaseRecord, event: Omit<CaseEvent, "caseId" | "sk">): Promise<void>;
  get(caseId: string): Promise<CaseRecord | null>;
  /**
   * Changes status only if the case is currently in one of `from`. Returns the updated case, or null if another
   * request changed it first. `patch` fields are set, `remove` fields deleted, and the event is written atomically.
   */
  transition(
    caseId: string,
    from: CaseStatus[],
    to: CaseStatus,
    patch: Partial<CaseRecord>,
    event: Omit<CaseEvent, "caseId" | "sk">,
    remove?: (keyof CaseRecord)[],
  ): Promise<CaseRecord | null>;
  /** Sets (and optionally removes) fields without a status change. Optional status guard. */
  patch(caseId: string, patch: Partial<CaseRecord>, onlyIn?: CaseStatus[], remove?: (keyof CaseRecord)[]): Promise<CaseRecord | null>;
  /** First volunteer wins: case must be on offer to them and they must not hold another bird. */
  accept(caseId: string, volunteer: UserRecord): Promise<AcceptResult>;
  listByCentre(centreId: string, limit?: number): Promise<CaseRecord[]>;
  events(caseId: string): Promise<CaseEvent[]>;
}

export interface UserStore {
  get(userId: string): Promise<UserRecord | null>;
  put(u: UserRecord): Promise<void>;
  setDuty(userId: string, duty: { onDuty: true; lat: number; lng: number; cell: string } | { onDuty: false }): Promise<void>;
  addFcmToken(userId: string, token: string): Promise<void>;
  removeFcmTokens(userId: string, tokens: string[]): Promise<void>;
  /** Volunteers on duty in the given geohash-5 cells. */
  onDutyInCells(cells: string[]): Promise<UserRecord[]>;
  listPending(): Promise<UserRecord[]>;
  verify(userId: string, role: UserRecord["role"], isVet: boolean): Promise<UserRecord | null>;
  /** Frees the volunteer for new birds, only if they still hold this case. */
  clearActiveCase(userId: string, caseId: string): Promise<void>;
}

export interface ShortLinkStore {
  create(shortId: string, s3Key: string, ttlSeconds: number): Promise<void>;
  get(shortId: string): Promise<{ s3Key: string } | null>;
}

export interface HazardStore {
  create(h: HazardRecord): Promise<void>;
  get(hazardId: string): Promise<HazardRecord | null>;
  /** Hazards in these geohash-5 cells, including expired ones (callers filter on expiresAt). */
  inCells(cells: string[]): Promise<HazardRecord[]>;
  /** Updates fields only if the hazard is currently in one of `onlyIn`. Returns null if it wasn't. */
  update(hazardId: string, patch: Partial<HazardRecord>, onlyIn: HazardStatus[], remove?: (keyof HazardRecord)[]): Promise<HazardRecord | null>;
  withStatus(status: HazardStatus): Promise<HazardRecord[]>;
}
