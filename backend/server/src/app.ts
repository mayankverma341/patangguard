import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { randomUUID, timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z } from "zod";
import type { CaseService } from "./domain/caseService.js";
import type { HazardService } from "./domain/hazardService.js";
import { AppError } from "./domain/errors.js";
import type { UserRecord } from "./domain/types.js";
import { indianMobile, ProfileInput, type UserService } from "./domain/userService.js";
import type { Photos } from "./services/ports.js";
import type { ShortLinkStore, UserStore } from "./store/types.js";
import { QUESTION_IDS } from "./triage/severity.js";

export type TokenVerifier = (token: string) => Promise<{ sub: string; email?: string }>;

export interface AppDeps {
  cases: CaseService;
  hazards: HazardService;
  usersSvc: UserService;
  users: UserStore;
  links: ShortLinkStore;
  photos: Photos;
  verifyToken: TokenVerifier;
  corsOrigins: string[];
  logger?: boolean;
  /** Shared secret CloudFront sends as X-Origin-Verify. Empty disables the check (local dev, tests). */
  originVerifySecret?: string;
  /** Number of proxies in front of the app; the client IP is read from X-Forwarded-For accordingly. */
  trustProxyHops?: number;
}

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const CONTENT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

const answer = z.enum(["yes", "no", "unsure"]);
const ReportBody = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  phone: indianMobile,
  answers: z
    .record(z.string(), answer)
    .optional()
    .transform((a) => (a ? Object.fromEntries(Object.entries(a).filter(([k]) => (QUESTION_IDS as string[]).includes(k))) : {})),
  photoKeys: z.array(z.string()).max(3).optional(),
  aiPrefill: z.unknown().optional(),
});
const PhotoKeys = z.object({ photoKeys: z.array(z.string()).min(1).max(3) });
const UploadBody = z.object({
  purpose: z.enum(["case", "profile", "hazard"]),
  contentType: z.enum(Object.keys(CONTENT_TYPES) as [keyof typeof CONTENT_TYPES]),
});
const DutyBody = z.object({ onDuty: z.boolean(), lat: z.number().optional(), lng: z.number().optional() });
const VerifyBody = z.object({ approve: z.boolean() });
const DestinationBody = z.object({ centreId: z.string().min(1) });
const FcmBody = z.object({ token: z.string().min(20).max(4096) });
const IdParam = z.object({ id: z.string().uuid() });
const Point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const HazardBody = Point.extend({ photoKey: z.string(), phone: indianMobile.optional() });
const ClearBody = Point.extend({ photoKey: z.string() });
const RouteBody = z.object({ from: Point, to: Point });
const BBox = z.object({
  bbox: z
    .string()
    .transform((s) => s.split(",").map(Number))
    .pipe(z.tuple([z.number(), z.number(), z.number(), z.number()])),
});

declare module "fastify" {
  interface FastifyRequest {
    auth?: { sub: string; email?: string };
  }
}

export async function buildApp(d: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      d.logger === false
        ? false
        : { level: "info", redact: ["req.headers.authorization", 'req.headers["x-case-token"]', 'req.headers["x-origin-verify"]'] },
    // CloudFront → ALB → pod. Trusting exactly that many hops stops clients spoofing X-Forwarded-For.
    trustProxy: (_addr: string, hop: number) => hop < (d.trustProxyHops ?? 0),
    bodyLimit: 64 * 1024,
  });

  await app.register(cors, {
    origin: d.corsOrigins.length ? d.corsOrigins : false,
    methods: ["GET", "POST", "PUT"],
    allowedHeaders: ["content-type", "authorization", "x-case-token"],
  });
  await app.register(rateLimit, { global: false });

  if (d.originVerifySecret) {
    const expected = Buffer.from(d.originVerifySecret);
    app.addHook("onRequest", async (req, reply) => {
      if (req.url === "/health") return; // ALB health checks come straight to the pod
      const got = Buffer.from(String(req.headers["x-origin-verify"] ?? ""));
      if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
        return reply.status(403).send({ error: "forbidden" });
      }
    });
  }

  // Action endpoints like /accept have no body; allow an empty JSON body instead of a 400.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    if (!body) return done(null, {});
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }), undefined);
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ error: err.code, message: err.message });
    if (err instanceof z.ZodError) {
      return reply.status(400).send({ error: "invalid_input", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
    req.log.error(err);
    return reply.status(500).send({ error: "internal" });
  });

  const authed = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    if (!h?.startsWith("Bearer ")) throw new AppError(401, "unauthorized");
    try {
      req.auth = await d.verifyToken(h.slice(7));
    } catch {
      throw new AppError(401, "unauthorized");
    }
  };
  const me = async (req: FastifyRequest): Promise<UserRecord> => {
    const u = await d.users.get(req.auth!.sub);
    if (!u) throw new AppError(403, "profile_required");
    return u;
  };
  const finderToken = (req: FastifyRequest) => {
    const t = req.headers["x-case-token"];
    if (typeof t !== "string" || t.length < 20) throw new AppError(404, "not_found");
    return t;
  };
  const strict = { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } };
  const normal = { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } };

  app.get("/health", async () => ({ ok: true }));

  // Short photo link used in WhatsApp messages. A fresh 5-minute URL on every visit; the bucket stays private.
  app.get("/p/:shortId", normal, async (req, reply) => {
    const { shortId } = z.object({ shortId: z.string().regex(/^[A-Za-z0-9_-]{6,16}$/) }).parse(req.params);
    const link = await d.links.get(shortId);
    if (!link) return reply.status(404).send({ error: "not_found" });
    return reply.redirect(await d.photos.presignGet(link.s3Key, 300), 302);
  });

  // ---------- Finder: no login ----------

  app.post("/v1/uploads", strict, async (req) => {
    const body = UploadBody.parse(req.body);
    if (body.purpose === "profile") await authed(req);
    // Hazard photos land in raw/ until the worker has blurred faces; raw/ is never served.
    const prefix = { case: "cases", profile: "profiles", hazard: "raw" }[body.purpose];
    const key = `${prefix}/${randomUUID()}.${CONTENT_TYPES[body.contentType]}`;
    const post = await d.photos.presignUpload(key, body.contentType, MAX_PHOTO_BYTES);
    return { key, ...post };
  });

  app.post("/v1/cases/prefill", strict, async (req) => {
    const { photoKeys } = PhotoKeys.parse(req.body);
    return { prefill: await d.cases.prefill(photoKeys) };
  });

  app.post("/v1/cases", strict, async (req, reply) => {
    const body = ReportBody.parse(req.body);
    const out = await d.cases.report(body);
    return reply.status(201).send(out);
  });

  app.get("/v1/cases/:id/finder", normal, async (req) => {
    const { id } = IdParam.parse(req.params);
    return d.cases.finderStatus(id, finderToken(req));
  });

  app.post("/v1/cases/:id/cancel", normal, async (req) => {
    const { id } = IdParam.parse(req.params);
    return d.cases.cancelByFinder(id, finderToken(req));
  });

  // ---------- Road manja hazards (public) ----------

  app.post("/v1/hazards", strict, async (req, reply) => {
    const b = HazardBody.parse(req.body);
    // Signed-in users are identified by their token; anyone else must give a phone number.
    let userId: string | undefined;
    if (req.headers.authorization) {
      await authed(req);
      userId = req.auth!.sub;
    }
    const out = await d.hazards.report({ lat: b.lat, lng: b.lng, rawKey: b.photoKey, userId, phone: b.phone });
    return reply.status(out.merged ? 200 : 201).send(out);
  });

  app.get("/v1/hazards", normal, async (req) => ({ hazards: await d.hazards.inBox(BBox.parse(req.query).bbox) }));
  app.get("/v1/hazards/:id", normal, async (req) => d.hazards.get(IdParam.parse(req.params).id));
  app.get("/v1/hazards/:id/photo", normal, async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const { which } = z.object({ which: z.enum(["before", "after"]).default("before") }).parse(req.query);
    return reply.redirect(await d.hazards.photoUrl(id, which), 302);
  });

  // Amazon Location calls cost money, so routing has its own tighter limit.
  app.post("/v1/route", { config: { rateLimit: { max: 30, timeWindow: "10 minutes" } } }, async (req) => {
    const b = RouteBody.parse(req.body);
    return d.hazards.route(b.from, b.to);
  });

  // ---------- Signed-in users ----------

  app.register(async (r) => {
    r.addHook("onRequest", authed);

    r.get("/v1/me", normal, async (req) => ({ user: await d.usersSvc.me(req.auth!.sub) }));
    r.put("/v1/me/profile", normal, async (req) => ({
      user: await d.usersSvc.saveProfile(req.auth!.sub, req.auth!.email, ProfileInput.parse(req.body)),
    }));
    r.post("/v1/me/duty", normal, async (req) => {
      const b = DutyBody.parse(req.body);
      return d.usersSvc.setDuty(req.auth!.sub, b.onDuty, b.lat !== undefined && b.lng !== undefined ? { lat: b.lat, lng: b.lng } : undefined);
    });
    r.post("/v1/me/fcm-token", normal, async (req) => {
      await d.usersSvc.addFcmToken(req.auth!.sub, FcmBody.parse(req.body).token);
      return { ok: true };
    });

    r.get("/v1/cases/:id", normal, async (req) => d.cases.viewForUser(await me(req), IdParam.parse(req.params).id));
    r.get("/v1/cases/:id/destinations", normal, async (req) => ({
      destinations: await d.cases.destinationsFor(await me(req), IdParam.parse(req.params).id),
    }));

    const action = (path: string, fn: (u: UserRecord, id: string, body: unknown) => Promise<unknown>) =>
      r.post(`/v1/cases/:id/${path}`, normal, async (req) => fn(await me(req), IdParam.parse(req.params).id, req.body));

    action("accept", (u, id) => d.cases.accept(u, id));
    action("picked-up", (u, id) => d.cases.pickedUp(u, id));
    action("destination", (u, id, b) => d.cases.setDestination(u, id, DestinationBody.parse(b).centreId));
    action("at-clinic", (u, id) => d.cases.atClinic(u, id));
    action("cant-make-it", (u, id) => d.cases.cantMakeIt(u, id));
    action("received", (u, id) => d.cases.received(u, id));
    action("treated", (u, id) => d.cases.treated(u, id));
    action("died", (u, id) => d.cases.died(u, id));
    action("vet-signoff", (u, id) => d.cases.vetSignoff(u, id));
    action("release", (u, id) => d.cases.release(u, id));

    r.get("/v1/clinic/inbox", normal, async (req) => ({ cases: await d.cases.clinicInbox(await me(req)) }));

    r.post("/v1/hazards/:id/clear", strict, async (req) => {
      const b = ClearBody.parse(req.body);
      return d.hazards.requestClear(await me(req), IdParam.parse(req.params).id, { lat: b.lat, lng: b.lng, rawKey: b.photoKey });
    });

    r.get("/v1/admin/hazards", normal, async (req) => ({ hazards: await d.hazards.pendingReviews(await me(req)) }));
    r.post("/v1/admin/hazards/:id/review", normal, async (req) => {
      const { cleared } = z.object({ cleared: z.boolean() }).parse(req.body);
      return d.hazards.review(await me(req), IdParam.parse(req.params).id, cleared);
    });
    r.post("/v1/admin/hazards/:id/remove", normal, async (req) => d.hazards.remove(await me(req), IdParam.parse(req.params).id));

    r.get("/v1/admin/pending", normal, async (req) => ({ users: await d.usersSvc.pending(req.auth!.sub) }));
    r.post("/v1/admin/users/:userId/verify", normal, async (req) => {
      const { userId } = z.object({ userId: z.string().min(1).max(128) }).parse(req.params);
      return { user: await d.usersSvc.verify(req.auth!.sub, userId, VerifyBody.parse(req.body).approve) };
    });
  });

  return app;
}
