import { CognitoJwtVerifier } from "aws-jwt-verify";
import { createVisionChecker } from "./ai/index.js";
import { buildApp } from "./app.js";
import { CedarAuthorizer } from "./authz/cedar.js";
import { loadConfig } from "./config.js";
import { CaseService } from "./domain/caseService.js";
import { loadCentres } from "./domain/centres.js";
import { UserService } from "./domain/userService.js";
import { LocationRoutes, S3Photos, StepFunctionsWorkflow } from "./services/aws.js";
import { FcmPush, LogPush } from "./services/fcm.js";
import { DynamoCaseStore, DynamoShortLinkStore, DynamoUserStore, documentClient } from "./store/dynamo.js";
import { CaseWorker } from "./worker/caseWorker.js";
import { pollQueue } from "./worker/poller.js";

/** One image, two roles: `node dist/src/main.js api` or `node dist/src/main.js worker`. */
async function main() {
  const mode = process.argv[2] ?? "api";
  const cfg = loadConfig();

  const db = documentClient();
  const users = new DynamoUserStore(db, cfg.USERS_TABLE);
  const cases = new DynamoCaseStore(db, cfg.CASES_TABLE, cfg.CASE_EVENTS_TABLE).withUsersTable(cfg.USERS_TABLE);
  const links = new DynamoShortLinkStore(db, cfg.SHORT_LINKS_TABLE);
  const photos = new S3Photos(cfg.PHOTO_BUCKET);
  const workflow = new StepFunctionsWorkflow(cfg.CASE_STATE_MACHINE_ARN);
  const routes = new LocationRoutes(cfg.ROUTES_ENABLED);
  const authz = new CedarAuthorizer();
  const centres = loadCentres();
  const ai = await createVisionChecker(cfg);

  const service = new CaseService({
    cases,
    users,
    links,
    workflow,
    photos,
    routes,
    authz,
    ai,
    centres,
    publicApiUrl: cfg.PUBLIC_API_URL,
    demoTimeFactor: cfg.DEMO_TIME_FACTOR,
  });

  if (mode === "worker") {
    const push = cfg.FIREBASE_SECRET_ARN ? await FcmPush.create(cfg.FIREBASE_SECRET_ARN, cfg.APP_URL) : new LogPush();
    const worker = new CaseWorker({ cases, users, workflow, push, routes, service });
    const stop = new AbortController();
    for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => stop.abort());
    console.info(`[worker] polling ${cfg.OFFER_QUEUE_URL} (AI: ${ai.provider}, push: ${push.constructor.name})`);
    await pollQueue(cfg.OFFER_QUEUE_URL, (m) => worker.handle(m), { signal: stop.signal });
    return;
  }

  const verifier = CognitoJwtVerifier.create({
    userPoolId: cfg.COGNITO_USER_POOL_ID,
    clientId: cfg.COGNITO_CLIENT_ID,
    tokenUse: "id", // the ID token carries the email; it is checked for audience = our client
  });
  const app = await buildApp({
    cases: service,
    usersSvc: new UserService(users, authz, centres, cfg.ADMIN_USER_IDS),
    users,
    links,
    photos,
    verifyToken: async (t) => {
      const p = await verifier.verify(t);
      return { sub: p.sub, email: typeof p.email === "string" ? p.email : undefined };
    },
    corsOrigins: cfg.CORS_ORIGINS,
    originVerifySecret: cfg.ORIGIN_VERIFY_SECRET,
    trustProxyHops: cfg.TRUST_PROXY_HOPS,
  });
  const close = async () => {
    await app.close();
    process.exit(0);
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
  await app.listen({ host: "0.0.0.0", port: cfg.PORT });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
