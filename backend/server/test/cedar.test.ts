import { describe, expect, it } from "vitest";
import { CedarAuthorizer } from "../src/authz/cedar.js";
import type { CaseRecord, UserRecord } from "../src/domain/types.js";

const authz = new CedarAuthorizer(undefined, () => {});
const at = new Date().toISOString();
const user = (o: Partial<UserRecord>): UserRecord => ({ userId: "u1", role: "citizen", verified: true, createdAt: at, updatedAt: at, ...o });
const kase = (o: Partial<CaseRecord>): CaseRecord => ({
  caseId: "c1",
  code: "PG-1",
  status: "offered",
  version: 1,
  lat: 23,
  lng: 72.5,
  geohash: "x",
  severity: "red",
  answers: {},
  photoKeys: [],
  finderPhone: "9876543210",
  finderTokenHash: "h",
  offeredTo: [],
  createdAt: at,
  updatedAt: at,
  ...o,
});

describe("Cedar policies", () => {
  it("lets only a verified volunteer who was offered the case accept it", () => {
    const c = kase({ offeredTo: ["u1"] });
    expect(authz.canOnCase(user({ role: "volunteer" }), "AcceptCase", c)).toBe(true);
    expect(authz.canOnCase(user({ role: "volunteer", verified: false }), "AcceptCase", c)).toBe(false);
    expect(authz.canOnCase(user({ role: "volunteer", userId: "u2" }), "AcceptCase", c)).toBe(false);
    expect(authz.canOnCase(user({ role: "citizen" }), "AcceptCase", c)).toBe(false);
    expect(authz.canOnCase(user({ role: "volunteer" }), "AcceptCase", kase({ offeredTo: ["u1"], status: "accepted" }))).toBe(false);
  });

  it("shows the finder's phone only to the assigned volunteer", () => {
    const c = kase({ status: "accepted", assignee: "u1", offeredTo: ["u1", "u2"] });
    expect(authz.canOnCase(user({ role: "volunteer" }), "ViewFinderPhone", c)).toBe(true);
    expect(authz.canOnCase(user({ role: "volunteer", userId: "u2" }), "ViewFinderPhone", c)).toBe(false);
  });

  it("limits clinic actions to staff of the routed centre", () => {
    const c = kase({ status: "at_clinic", centreId: "c_a" });
    expect(authz.canOnCase(user({ role: "clinic_staff", centreId: "c_a" }), "MarkReceived", c)).toBe(true);
    expect(authz.canOnCase(user({ role: "clinic_staff", centreId: "c_b" }), "MarkReceived", c)).toBe(false);
    expect(authz.canOnCase(user({ role: "clinic_staff", centreId: "c_a", verified: false }), "MarkReceived", c)).toBe(false);
    expect(authz.canOnCase(user({ role: "volunteer", centreId: "c_a" }), "MarkReceived", c)).toBe(false);
  });

  it("blocks release without a vet sign-off, and sign-off by a non-vet", () => {
    const staff = user({ role: "clinic_staff", centreId: "c_a" });
    const vet = user({ role: "clinic_staff", centreId: "c_a", isVet: true, userId: "vet" });
    const treated = kase({ status: "treated", centreId: "c_a" });
    expect(authz.canOnCase(staff, "ReleaseBird", treated)).toBe(false);
    expect(authz.canOnCase(staff, "VetSignoff", treated)).toBe(false);
    expect(authz.canOnCase(vet, "VetSignoff", treated)).toBe(true);
    const signed = { ...treated, vetSignoff: { vetId: "vet", at } };
    expect(authz.canOnCase(staff, "ReleaseBird", signed)).toBe(true);
    expect(authz.canOnCase(staff, "ReleaseBird", { ...signed, status: "received" })).toBe(false);
  });

  it("lets only admins verify users and only verified volunteers go on duty", () => {
    expect(authz.canOnUser(user({ role: "admin" }), "VerifyUser", user({ userId: "u9" }))).toBe(true);
    expect(authz.canOnUser(user({ role: "volunteer" }), "VerifyUser", user({ userId: "u9" }))).toBe(false);
    expect(authz.canOnUser(user({ role: "volunteer" }), "GoOnDuty")).toBe(true);
    expect(authz.canOnUser(user({ role: "volunteer", verified: false }), "GoOnDuty")).toBe(false);
    expect(authz.canOnUser(user({ role: "citizen" }), "GoOnDuty")).toBe(false);
  });
});
