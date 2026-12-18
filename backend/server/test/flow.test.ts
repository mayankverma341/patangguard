import { describe, expect, it } from "vitest";
import { addUser, AHMEDABAD, setup } from "./helpers.js";

const report = { ...AHMEDABAD, phone: "9876543210", answers: { bleeding: "yes" as const } };

describe("rescue flow", () => {
  it("runs a red case from report to release, with one volunteer winning the race", async () => {
    const s = setup();
    const v1 = await addUser(s.users, { role: "volunteer" });
    const v2 = await addUser(s.users, { role: "volunteer" }, { lat: AHMEDABAD.lat + 0.01, lng: AHMEDABAD.lng });
    const far = await addUser(s.users, { role: "volunteer" }, { lat: 21.17, lng: 72.83 }); // Surat

    // Finder reports; severity comes from the rules, the workflow starts.
    const r = await s.service.report(report);
    expect(r.severity).toBe("red");
    expect(s.workflow.started[0]?.caseId).toBe(r.caseId);
    expect((await s.service.finderStatus(r.caseId, r.token)).status).toBe("reported");

    // Step Functions → worker: round 1 offers to nearby volunteers only.
    await s.worker.handle({ type: "offer_round", caseId: r.caseId, round: 1, taskToken: "tok-offer" });
    let c = (await s.cases.get(r.caseId))!;
    expect(c.status).toBe("offered");
    expect(c.offeredTo).toEqual(expect.arrayContaining([v1.userId, v2.userId]));
    expect(c.offeredTo).not.toContain(far.userId);
    expect(s.push.sentMessages).toHaveLength(2);

    // Offered volunteers see the bird but not the finder's phone.
    const preview = await s.service.viewForUser(v2, r.caseId);
    expect(preview).not.toHaveProperty("finderPhone");

    // Both tap Accept at once: exactly one wins.
    const results = await Promise.allSettled([s.service.accept(v1, r.caseId), s.service.accept(v2, r.caseId)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const loser = results.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(loser.reason.code).toBe("already_taken");
    expect(s.workflow.succeeded.map((x) => x.token)).toEqual(["tok-offer"]);

    c = (await s.cases.get(r.caseId))!;
    const winner = c.assignee === v1.userId ? v1 : v2;
    expect((await s.users.get(winner.userId))!.activeCaseId).toBe(r.caseId);
    expect((await s.service.viewForUser(winner, r.caseId)) as { finderPhone?: string }).toHaveProperty("finderPhone", "9876543210");
    expect((await s.service.finderStatus(r.caseId, r.token)).volunteerFirstName).toBe("Volunteer");

    // Pickup: the state machine's token arrives, then the volunteer taps Picked up.
    await s.worker.handle({ type: "await", step: "pickup", caseId: r.caseId, taskToken: "tok-pickup" });
    const picked = await s.service.pickedUp(winner, r.caseId);
    expect(s.workflow.succeeded.map((x) => x.token)).toContain("tok-pickup");
    expect(picked.destinations).toHaveLength(3);
    expect(picked.destinations.every((d) => d.centre.kind === "treatment" && d.centre.vets > 0)).toBe(true);

    // A collection centre is refused for a red bird.
    const collection = s.centres.find((x) => x.kind === "collection")!;
    await expect(s.service.setDestination(winner, r.caseId, collection.id)).rejects.toMatchObject({ code: "centre_not_suitable_for_severity" });

    expect((await s.service.destinationsFor(winner, r.caseId)).map((d) => d.centre.id)).toEqual(picked.destinations.map((d) => d.centre.id));
    const loserUser = winner === v1 ? v2 : v1;
    await expect(s.service.destinationsFor(loserUser, r.caseId)).rejects.toMatchObject({ code: "forbidden" });
    const dest = picked.destinations[0]!.centre;
    await s.service.setDestination(winner, r.caseId, dest.id);
    await s.worker.handle({ type: "await", step: "delivery", caseId: r.caseId, taskToken: "tok-delivery" });
    await s.service.atClinic(winner, r.caseId);

    // Clinic staff at a different centre can't touch it; the right centre can.
    const otherStaff = await addUser(s.users, { role: "clinic_staff", centreId: "c_other" });
    await expect(s.service.received(otherStaff, r.caseId)).rejects.toMatchObject({ code: "forbidden" });
    const staff = await addUser(s.users, { role: "clinic_staff", centreId: dest.id });
    await s.service.received(staff, r.caseId);
    expect(s.workflow.succeeded.map((x) => x.token)).toContain("tok-delivery");
    expect((await s.users.get(winner.userId))!.activeCaseId).toBeUndefined();

    // Release needs a vet sign-off (Cedar).
    await s.service.treated(staff, r.caseId);
    await expect(s.service.release(staff, r.caseId)).rejects.toMatchObject({ code: "forbidden" });
    await expect(s.service.vetSignoff(staff, r.caseId)).rejects.toMatchObject({ code: "forbidden" });
    const vet = await addUser(s.users, { role: "clinic_staff", centreId: dest.id, isVet: true });
    await s.service.vetSignoff(vet, r.caseId);
    const released = await s.service.release(staff, r.caseId);
    expect(released.status).toBe("released");
    expect((await s.service.finderStatus(r.caseId, r.token)).status).toBe("released");
  });

  it("reassigns when the volunteer drops out, without offering to them again", async () => {
    const s = setup();
    const v1 = await addUser(s.users, { role: "volunteer" });
    const v2 = await addUser(s.users, { role: "volunteer" });
    const r = await s.service.report({ ...report, answers: {} });
    expect(r.severity).toBe("yellow");

    await s.worker.handle({ type: "offer_round", caseId: r.caseId, round: 1, taskToken: "t1" });
    await s.service.accept(v1, r.caseId);
    await s.worker.handle({ type: "await", step: "pickup", caseId: r.caseId, taskToken: "t2" });
    await s.service.cantMakeIt(v1, r.caseId);
    expect(s.workflow.failed).toEqual([{ token: "t2", error: "Dropout" }]);

    // State machine catches Dropout → release → new round.
    await s.worker.handle({ type: "release_volunteer", caseId: r.caseId, reason: "dropout", taskToken: "t3" });
    const c = (await s.cases.get(r.caseId))!;
    expect(c.status).toBe("offered");
    expect(c.assignee).toBeUndefined();
    expect(c.excluded).toContain(v1.userId);
    expect((await s.users.get(v1.userId))!.activeCaseId).toBeUndefined();

    await s.worker.handle({ type: "offer_round", caseId: r.caseId, round: 1, taskToken: "t4" });
    const again = (await s.cases.get(r.caseId))!;
    expect(again.offeredTo).not.toContain(v1.userId);
    await expect(s.service.accept(v1, r.caseId)).rejects.toMatchObject({ code: "forbidden" });
    await s.service.accept(v2, r.caseId);
    expect((await s.cases.get(r.caseId))!.assignee).toBe(v2.userId);
  });

  it("tells the finder to call when nobody is near, and still allows a late accept", async () => {
    const s = setup();
    const r = await s.service.report(report);
    await s.worker.handle({ type: "offer_round", caseId: r.caseId, round: 3, taskToken: "t1" });
    await s.worker.handle({ type: "no_volunteer", caseId: r.caseId });
    expect((await s.service.finderStatus(r.caseId, r.token)).status).toBe("no_volunteer");

    // A volunteer comes on duty and the next round of offers reaches them.
    const late = await addUser(s.users, { role: "volunteer" });
    await s.worker.handle({ type: "await", step: "accept", caseId: r.caseId, taskToken: "t-late" });
    await s.cases.patch(r.caseId, { offeredTo: [late.userId] });
    await s.service.accept(late, r.caseId);
    expect(s.workflow.succeeded.map((x) => x.token)).toContain("t-late");
  });

  it("finishes a waiting step straight away if it already happened", async () => {
    const s = setup();
    const v = await addUser(s.users, { role: "volunteer" });
    const r = await s.service.report(report);
    await s.worker.handle({ type: "offer_round", caseId: r.caseId, round: 1, taskToken: "t1" });
    await s.service.accept(v, r.caseId);
    await s.service.pickedUp(v, r.caseId); // before the pickup token arrived
    await s.worker.handle({ type: "await", step: "pickup", caseId: r.caseId, taskToken: "t-pickup" });
    expect(s.workflow.succeeded.map((x) => x.token)).toContain("t-pickup");
  });

  it("does not let a volunteer hold two birds", async () => {
    const s = setup();
    const v = await addUser(s.users, { role: "volunteer" });
    const a = await s.service.report(report);
    const b = await s.service.report(report);
    await s.worker.handle({ type: "offer_round", caseId: a.caseId, round: 1, taskToken: "ta" });
    await s.worker.handle({ type: "offer_round", caseId: b.caseId, round: 1, taskToken: "tb" });
    await s.service.accept(v, a.caseId);
    await expect(s.service.accept(v, b.caseId)).rejects.toMatchObject({ code: "already_holding_a_bird" });
  });

  it("rejects reports outside Gujarat and hides cases behind the finder token", async () => {
    const s = setup();
    await expect(s.service.report({ ...report, lat: 19.07, lng: 72.88 })).rejects.toMatchObject({ code: "outside_gujarat" });
    const r = await s.service.report(report);
    await expect(s.service.finderStatus(r.caseId, "wrong-token-wrong-token")).rejects.toMatchObject({ code: "not_found" });
  });

  it("creates a short photo link for WhatsApp", async () => {
    const s = setup();
    const r = await s.service.report({ ...report, photoKeys: ["cases/0b0c3c58-6f0e-4d4e-9a7a-6c1e7b0f3a11.jpg"] });
    expect(r.photoUrl).toMatch(/^https:\/\/api\.example\/p\/[A-Za-z0-9_-]{8}$/);
  });
});

describe("profiles and verification", () => {
  it("keeps a new volunteer as citizen until an admin approves", async () => {
    const s = setup();
    const profile = {
      kind: "volunteer" as const,
      name: "Asha Patel",
      phone: "+91 98765 43210",
      district: "Ahmedabad" as const,
      orgType: "NGO" as const,
      orgName: "Jivdaya Trust",
      orgListed: false,
    };
    const saved = await s.usersSvc.saveProfile("v-new", "asha@example.com", profile);
    expect(saved).toMatchObject({ role: "citizen", verified: false, requestedRole: "volunteer", phone: "9876543210" });
    await expect(s.usersSvc.setDuty("v-new", true, AHMEDABAD)).rejects.toMatchObject({ code: "forbidden" });

    await s.usersSvc.saveProfile("admin-1", "admin@example.com", { kind: "citizen", name: "Admin", phone: "9999999999" });
    expect((await s.usersSvc.pending("admin-1")).map((u) => u.userId)).toEqual(["v-new"]);
    await expect(s.usersSvc.pending("v-new")).rejects.toMatchObject({ code: "forbidden" });

    const approved = await s.usersSvc.verify("admin-1", "v-new", true);
    expect(approved).toMatchObject({ role: "volunteer", verified: true });
    await s.usersSvc.setDuty("v-new", true, AHMEDABAD);
    expect((await s.users.get("v-new"))!.dutyCell).toHaveLength(5);
  });

  it("requires clinic staff to pick a real centre", async () => {
    const s = setup();
    await expect(
      s.usersSvc.saveProfile("c1", undefined, {
        kind: "clinic_staff",
        name: "Dr. Shah",
        phone: "9876543210",
        district: "Rajkot",
        orgType: "Other",
        orgName: "Animal Husbandry",
        orgListed: true,
        centreId: "c_nope",
      }),
    ).rejects.toMatchObject({ code: "choose_your_centre" });
  });
});
