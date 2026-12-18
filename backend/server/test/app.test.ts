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
