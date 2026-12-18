import { fetchAuthSession } from "aws-amplify/auth";
import { config } from "../config";
import { isNative } from "../native";
import { nativeIdToken } from "../native/nativeAuth";
import type { Severity } from "./centres";

export type Answer = "yes" | "no" | "unsure";
export type Answers = Partial<Record<string, Answer>>;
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

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** ID token for the API. In local dev against `npm run dev:local`, VITE_DEV_AUTH_USER fakes the sign-in. */
export async function idToken(): Promise<string | null> {
  if (config.devAuthUser) return `dev:${config.devAuthUser}`;
  if (isNative) return nativeIdToken();
  try {
    return (await fetchAuthSession()).tokens?.idToken?.toString() ?? null;
  } catch {
    return null;
  }
}

async function call<T>(method: string, path: string, opts: { body?: unknown; auth?: boolean; caseToken?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.auth) {
    const t = await idToken();
    if (!t) throw new ApiError(401, "unauthorized");
    headers.authorization = `Bearer ${t}`;
  }
  if (opts.caseToken) headers["x-case-token"] = opts.caseToken;
  const res = await fetch(`${config.apiUrl}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `http_${res.status}`);
  return data as T;
}

// ---------- Finder (no login) ----------

export interface ReportResult {
  caseId: string;
  code: string;
  token: string;
  severity: Severity;
  photoUrl?: string;
}

export interface FinderStatus {
  caseId: string;
  code: string;
  status: CaseStatus;
  severity: Severity;
  volunteerFirstName?: string;
  centre: { id: string; nameGu: string | null; nameEn: string | null } | null;
  updatedAt: string;
}

/** Uploads one photo straight to S3 with a presigned POST. Returns the object key. */
export async function uploadPhoto(file: Blob, purpose: "case" | "profile" | "hazard" = "case"): Promise<string> {
  const contentType = (["image/jpeg", "image/png", "image/webp"].includes(file.type) ? file.type : "image/jpeg") as string;
  const p = await call<{ key: string; url: string; fields: Record<string, string> }>("POST", "/v1/uploads", {
    body: { purpose, contentType },
    auth: purpose === "profile",
  });
  const form = new FormData();
  for (const [k, v] of Object.entries(p.fields)) form.append(k, v);
  form.append("file", file); // must be last
  const res = await fetch(p.url, { method: "POST", body: form });
  if (!res.ok) throw new ApiError(res.status, "upload_failed");
  return p.key;
}

export const prefill = (photoKeys: string[]) =>
  call<{ prefill: { isBird: boolean; answers: Answers; confidence: number } | null }>("POST", "/v1/cases/prefill", { body: { photoKeys } });

export const reportCase = (body: { lat: number; lng: number; phone: string; answers: Answers; photoKeys: string[]; aiPrefill?: unknown }) =>
  call<ReportResult>("POST", "/v1/cases", { body });

export const finderStatus = (caseId: string, token: string) => call<FinderStatus>("GET", `/v1/cases/${caseId}/finder`, { caseToken: token });
export const cancelCase = (caseId: string, token: string) => call<FinderStatus>("POST", `/v1/cases/${caseId}/cancel`, { caseToken: token });

// ---------- Signed in ----------

export type Role = "citizen" | "volunteer" | "clinic_staff" | "admin";
export interface Me {
  userId: string;
  role: Role;
  requestedRole?: Role;
  verified: boolean;
  isVet?: boolean;
  centreId?: string;
  name?: string;
  email?: string;
  phone?: string;
  district?: string;
  orgType?: "NGO" | "Forest" | "Other";
  orgName?: string;
  orgListed?: boolean;
  roleTitle?: string;
  onDuty?: boolean;
  activeCaseId?: string;
  devices: number;
}

export interface CaseView {
  caseId: string;
  code: string;
  status: CaseStatus;
  severity: Severity;
  lat: number;
  lng: number;
  answers: Answers;
  photoCount: number;
  createdAt: string;
  mine: boolean;
  assignee?: string;
  finderPhone?: string;
  centre?: { id: string; nameGu: string | null; nameEn: string | null; lat: number; lng: number; phones: string[] } | null;
}

export interface Destination {
  centre: { id: string; nameGu: string | null; nameEn: string | null; kind: string; vets: number; lat: number; lng: number; phones: string[] };
  km: number;
  minutes: number | null;
}

export type ProfileBody =
  | { kind: "citizen"; name: string; phone: string }
  | {
      kind: "volunteer" | "clinic_staff";
      name: string;
      phone: string;
      district: string;
      orgType: "NGO" | "Forest" | "Other";
      orgName: string;
      orgListed: boolean;
      roleTitle?: string;
      photoKey?: string;
      centreId?: string;
      isVet?: boolean;
    };

export const getMe = () => call<{ user: Me | null }>("GET", "/v1/me", { auth: true });
export const saveProfile = (body: ProfileBody) => call<{ user: Me }>("PUT", "/v1/me/profile", { body, auth: true });
export const setDuty = (onDuty: boolean, pos?: { lat: number; lng: number }) =>
  call<{ onDuty: boolean }>("POST", "/v1/me/duty", { body: { onDuty, ...pos }, auth: true });
export const registerPushToken = (token: string) => call<{ ok: true }>("POST", "/v1/me/fcm-token", { body: { token }, auth: true });

export const getCase = (id: string) => call<CaseView>("GET", `/v1/cases/${id}`, { auth: true });
export const getDestinations = (id: string) => call<{ destinations: Destination[] }>("GET", `/v1/cases/${id}/destinations`, { auth: true });
export const caseAction = <T = CaseView>(id: string, action: string, body?: unknown) =>
  call<T>("POST", `/v1/cases/${id}/${action}`, { body, auth: true });

export const clinicInbox = () => call<{ cases: CaseView[] }>("GET", "/v1/clinic/inbox", { auth: true });
export const pendingUsers = () => call<{ users: Me[] }>("GET", "/v1/admin/pending", { auth: true });
export const verifyUser = (userId: string, approve: boolean) =>
  call<{ user: Me }>("POST", `/v1/admin/users/${encodeURIComponent(userId)}/verify`, { body: { approve }, auth: true });

// ---------- Road manja hazards ----------

export interface Hazard {
  hazardId: string;
  lat: number;
  lng: number;
  status: "active" | "clear_pending" | "cleared" | "removed";
  reportCount: number;
  createdAt: string;
  lastReportedAt: string;
  expiresAt: number;
  hasPhoto: boolean;
  hasClearPhoto: boolean;
}

/** Signed-in users are identified by their token; others must give a phone number. */
export async function reportHazard(body: { lat: number; lng: number; photoKey: string; phone?: string }) {
  const signedIn = Boolean(await idToken());
  return call<{ hazard: Hazard; merged: boolean }>("POST", "/v1/hazards", { body, auth: signedIn });
}
export const listHazards = (bbox: [number, number, number, number]) =>
  call<{ hazards: Hazard[] }>("GET", `/v1/hazards?bbox=${bbox.map((n) => n.toFixed(5)).join(",")}`);
export const getHazard = (id: string) => call<Hazard>("GET", `/v1/hazards/${id}`);
export const hazardPhotoUrl = (id: string, which: "before" | "after" = "before") => `${config.apiUrl}/v1/hazards/${id}/photo?which=${which}`;
export const clearHazard = (id: string, body: { lat: number; lng: number; photoKey: string }) =>
  call<Hazard>("POST", `/v1/hazards/${id}/clear`, { body, auth: true });

export interface RouteResult {
  line: [number, number][];
  seconds: number | null;
  meters: number | null;
  avoided: number;
  hazards: Hazard[];
}
export const getRoute = (from: { lat: number; lng: number }, to: { lat: number; lng: number }) =>
  call<RouteResult>("POST", "/v1/route", { body: { from, to } });

export const hazardReviews = () => call<{ hazards: Hazard[] }>("GET", "/v1/admin/hazards", { auth: true });
export const reviewHazard = (id: string, cleared: boolean) => call<Hazard>("POST", `/v1/admin/hazards/${id}/review`, { body: { cleared }, auth: true });
export const removeHazard = (id: string) => call<Hazard>("POST", `/v1/admin/hazards/${id}/remove`, { auth: true });
