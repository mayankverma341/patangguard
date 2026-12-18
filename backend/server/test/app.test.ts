import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { addUser, AHMEDABAD, fakePhotos, setup } from "./helpers.js";

let app: FastifyInstance;
let s: ReturnType<typeof setup>;

beforeAll(async () => {
  s = setup();
  app = await buildApp({
    cases: s.service,
    hazards: s.hazards,
    usersSvc: s.usersSvc,
    users: s.users,
    links: s.links,
    photos: fakePhotos,
    // Tests use "Bearer <userId>" instead of a real Cognito token.
    verifyToken: async (t) => {
      if (!t.startsWith("user-") && !t.startsWith("admin-")) throw new Error("bad");
      return { sub: t };
    },
    corsOrigins: ["http://localhost:5173"],
    logger: false,
  });
});
afterAll(() => app.close());

describe("HTTP API", () => {
  it("creates a case without login but requires a valid mobile number", async () => {
    const bad = await app.inject({ method: "POST", url: "/v1/cases", payload: { ...AHMEDABAD, phone: "12345" } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe("invalid_input");

    const missing = await app.inject({ method: "POST", url: "/v1/cases", payload: { ...AHMEDABAD } });
    expect(missing.statusCode).toBe(400);

    const ok = await app.inject({
      method: "POST",
      url: "/v1/cases",
      payload: { ...AHMEDABAD, phone: "98765 43210", answers: { bleeding: "yes", hacked: "yes" } },
    });
    expect(ok.statusCode).toBe(201);
    const body = ok.json();
    expect(body).toMatchObject({ severity: "red" });
    expect(body.token).toHaveLength(32);

    const status = await app.inject({ method: "GET", url: `/v1/cases/${body.caseId}/finder`, headers: { "x-case-token": body.token } });
    expect(status.statusCode).toBe(200);
    expect(status.json()).not.toHaveProperty("finderPhone");

    const noToken = await app.inject({ method: "GET", url: `/v1/cases/${body.caseId}/finder` });
    expect(noToken.statusCode).toBe(404);
  });

  it("rejects signed-in routes without a valid token", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/me", headers: { authorization: "Bearer junk" } })).statusCode).toBe(401);
  });

  it("returns 409 to the volunteer who loses the race", async () => {
    const v1 = await addUser(s.users, { role: "volunteer" });
    const v2 = await addUser(s.users, { role: "volunteer" });
    const r = await s.service.report({ ...AHMEDABAD, phone: "9876543210" });
    await s.worker.handle({ type: "offer_round", caseId: r.caseId, round: 1, taskToken: "tok" });
    const [a, b] = await Promise.all([
      app.inject({ method: "POST", url: `/v1/cases/${r.caseId}/accept`, headers: { authorization: `Bearer ${v1.userId}` } }),
      app.inject({ method: "POST", url: `/v1/cases/${r.caseId}/accept`, headers: { authorization: `Bearer ${v2.userId}` } }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const loser = a.statusCode === 409 ? a : b;
    expect(loser.json().error).toBe("already_taken");
  });

  it("issues upload URLs only for images, under cases/", async () => {
    const ok = await app.inject({ method: "POST", url: "/v1/uploads", payload: { purpose: "case", contentType: "image/jpeg" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().key).toMatch(/^cases\/[0-9a-f-]{36}\.jpg$/);
    const bad = await app.inject({ method: "POST", url: "/v1/uploads", payload: { purpose: "case", contentType: "text/html" } });
    expect(bad.statusCode).toBe(400);
    const profile = await app.inject({ method: "POST", url: "/v1/uploads", payload: { purpose: "profile", contentType: "image/jpeg" } });
    expect(profile.statusCode).toBe(401);
  });

  it("redirects photo short links and 404s unknown ones", async () => {
    await s.links.create("abcdefgh", "cases/x.jpg", 60);
    const res = await app.inject({ method: "GET", url: "/p/abcdefgh" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toContain("cases/x.jpg");
    expect((await app.inject({ method: "GET", url: "/p/zzzzzzzz" })).statusCode).toBe(404);
  });

  it("rate-limits case creation per IP", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await app.inject({ method: "POST", url: "/v1/cases", remoteAddress: "10.9.9.9", payload: { ...AHMEDABAD, phone: "9876543210" } });
      codes.push(r.statusCode);
    }
    expect(codes).toContain(429);
  });
});

describe("origin check", () => {
  it("refuses requests that didn't come through CloudFront, except health checks", async () => {
    const t = setup();
    const guarded = await buildApp({
      cases: t.service,
      hazards: t.hazards,
      usersSvc: t.usersSvc,
      users: t.users,
      links: t.links,
      photos: fakePhotos,
      verifyToken: async () => ({ sub: "x" }),
      corsOrigins: [],
      logger: false,
      originVerifySecret: "s3cret-value",
    });
    expect((await guarded.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    expect((await guarded.inject({ method: "GET", url: "/p/abcdefgh" })).statusCode).toBe(403);
    expect((await guarded.inject({ method: "GET", url: "/p/abcdefgh", headers: { "x-origin-verify": "wrong-value!" } })).statusCode).toBe(403);
    expect((await guarded.inject({ method: "GET", url: "/p/abcdefgh", headers: { "x-origin-verify": "s3cret-value" } })).statusCode).toBe(404);
    await guarded.close();
  });

  it("rate-limits by the real client IP behind two proxies, not a spoofed header", async () => {
    const t = setup();
    const proxied = await buildApp({
      cases: t.service,
      hazards: t.hazards,
      usersSvc: t.usersSvc,
      users: t.users,
      links: t.links,
      photos: fakePhotos,
      verifyToken: async () => ({ sub: "x" }),
      corsOrigins: [],
      logger: false,
      trustProxyHops: 2,
    });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      // Client → CloudFront → ALB → pod. The attacker rotates a fake entry; CloudFront records the real client
      // (203.0.113.7), the ALB appends CloudFront's IP, and the ALB itself is the socket address.
      const r = await proxied.inject({
        method: "POST",
        url: "/v1/cases",
        remoteAddress: "10.0.0.5",
        headers: { "x-forwarded-for": `1.1.1.${i}, 203.0.113.7, 130.176.0.1` },
        payload: { ...AHMEDABAD, phone: "9876543210" },
      });
      codes.push(r.statusCode);
    }
    expect(codes).toContain(429);
    await proxied.close();
  });
});

describe("hazard endpoints", () => {
  it("accepts a public report with a phone, lists it, and keeps raw photos private", async () => {
    const up = await app.inject({ method: "POST", url: "/v1/uploads", remoteAddress: "10.1.1.1", payload: { purpose: "hazard", contentType: "image/jpeg" } });
    const key = up.json().key as string;
    expect(key).toMatch(/^raw\//);
    const noPhone = await app.inject({ method: "POST", url: "/v1/hazards", remoteAddress: "10.1.1.1", payload: { lat: 23.03, lng: 72.58, photoKey: key } });
    expect(noPhone.json().error).toBe("phone_required");
    const ok = await app.inject({ method: "POST", url: "/v1/hazards", remoteAddress: "10.1.1.1", payload: { lat: 23.03, lng: 72.58, photoKey: key, phone: "9876543210" } });
    expect(ok.statusCode).toBe(201);
    const list = await app.inject({ method: "GET", url: "/v1/hazards?bbox=72.57,23.02,72.59,23.04" });
    expect(list.json().hazards).toHaveLength(1);
    expect(list.json().hazards[0]).not.toHaveProperty("reporterPhone");
    // Not blurred yet → no photo is served.
    const photo = await app.inject({ method: "GET", url: `/v1/hazards/${ok.json().hazard.hazardId}/photo` });
    expect(photo.statusCode).toBe(404);
  });

  it("requires sign-in to clear a report", async () => {
    const r = await app.inject({ method: "POST", url: "/v1/hazards/00000000-0000-4000-8000-000000000000/clear", payload: { lat: 23, lng: 72, photoKey: "raw/x.jpg" } });
    expect(r.statusCode).toBe(401);
  });
});
