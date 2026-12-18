import type { Answers, Severity } from "../triage/severity.js";

export type Role = "citizen" | "volunteer" | "clinic_staff" | "admin";
export type OrgType = "NGO" | "Forest" | "Other";

export interface UserRecord {
  userId: string; // Cognito sub
  role: Role;
  /** Requested role while an admin hasn't confirmed it yet. */
  requestedRole?: Role;
  verified: boolean;
  isVet?: boolean;
  centreId?: string;
  name?: string;
  email?: string;
  phone?: string;
  district?: string;
  orgType?: OrgType;
  orgName?: string;
  /** false when typed in because it wasn't in the list; the admin sees this. */
  orgListed?: boolean;
  roleTitle?: string;
  photoKey?: string;
  fcmTokens?: string[];
  onDuty?: boolean;
  /** geohash-5 cell while on duty; drives the sparse OnDuty index. Absent when off duty. */
  dutyCell?: string;
  lat?: number;
  lng?: number;
  lastSeen?: string;
  activeCaseId?: string;
  createdAt: string;
  updatedAt: string;
}

export type CaseStatus =
  | "reported"
  | "offered"
  | "no_volunteer"
  | "accepted"
  | "picked_up"
  | "at_clinic"
  | "received"
  | "treated"
  | "released"
  | "died"
  | "cancelled";

export interface CaseRecord {
  caseId: string;
  /** Short code people can read out on the phone, e.g. PG-4821. */
  code: string;
  status: CaseStatus;
  version: number;
  lat: number;
  lng: number;
  geohash: string;
  severity: Severity;
  answers: Answers;
  aiPrefill?: unknown;
  photoKeys: string[];
  /** Only returned to the assigned volunteer. */
  finderPhone: string;
  /** sha256 of the finder's case token; the finder polls status with the token. */
  finderTokenHash: string;
  round?: number;
  offeredTo?: string[];
  excluded?: string[];
  assignee?: string;
  assigneeName?: string;
  centreId?: string;
  /** Step Functions task token for the step the case is waiting on. */
  taskToken?: string;
  taskStep?: "offer" | "pickup" | "delivery";
  executionArn?: string;
  vetSignoff?: { vetId: string; at: string };
  createdAt: string;
  updatedAt: string;
}

export interface CaseEvent {
  caseId: string;
  sk: string; // `${iso}#${event}`
  event: string;
  actor: string; // userId, "finder" or "system"
  from?: CaseStatus;
  to?: CaseStatus;
  detail?: Record<string, unknown>;
}

/** Fields a finder may see about their own case. Never includes the volunteer's phone or other cases. */
export function finderView(c: CaseRecord) {
  return {
    caseId: c.caseId,
    code: c.code,
    status: c.status,
    severity: c.severity,
    volunteerFirstName: c.assigneeName?.split(/\s+/)[0],
    centreId: c.centreId,
    updatedAt: c.updatedAt,
  };
}

/** Fields an offered volunteer sees before accepting: no finder phone. */
export function offerView(c: CaseRecord) {
  return {
    caseId: c.caseId,
    code: c.code,
    status: c.status,
    severity: c.severity,
    lat: c.lat,
    lng: c.lng,
    answers: c.answers,
    photoCount: c.photoKeys.length,
    createdAt: c.createdAt,
  };
}

export type HazardStatus = "active" | "clear_pending" | "cleared" | "removed";

/** A kite string reported across or along a road. Shown for 24 hours unless cleared sooner. */
export interface HazardRecord {
  hazardId: string;
  /** geohash-5 cell, key of the ByCell index. */
  cell: string;
  lat: number;
  lng: number;
  status: HazardStatus;
  /** Unblurred upload under raw/. Deleted as soon as the blurred copy exists. */
  rawKey?: string;
  /** Face-blurred photo, the only one ever served. */
  photoKey?: string;
  reportCount: number;
  reporterId?: string;
  reporterPhone?: string;
  createdAt: string;
  lastReportedAt: string;
  /** Epoch seconds. DynamoDB TTL attribute; reads also filter on it because TTL deletion lags. */
  expiresAt: number;
  clearRawKey?: string;
  clearPhotoKey?: string;
  clearedBy?: string;
  clearRequestedAt?: string;
  aiResult?: unknown;
  reviewedBy?: string;
}

export function hazardView(h: HazardRecord) {
  return {
    hazardId: h.hazardId,
    lat: h.lat,
    lng: h.lng,
    status: h.status,
    reportCount: h.reportCount,
    createdAt: h.createdAt,
    lastReportedAt: h.lastReportedAt,
    expiresAt: h.expiresAt,
    hasPhoto: Boolean(h.photoKey),
    hasClearPhoto: Boolean(h.clearPhotoKey),
  };
}
