import { z } from "zod";

const csv = z
  .string()
  .default("")
  .transform((s) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  );

const Env = z.object({
  AWS_REGION: z.string().default("ap-south-1"),
  PORT: z.coerce.number().int().default(8080),
  STAGE: z.string().default("dev"),

  USERS_TABLE: z.string(),
  CASES_TABLE: z.string(),
  CASE_EVENTS_TABLE: z.string(),
  HAZARDS_TABLE: z.string(),
  SHORT_LINKS_TABLE: z.string(),
  PHOTO_BUCKET: z.string(),
  OFFER_QUEUE_URL: z.string(),
  IMAGE_QUEUE_URL: z.string().default(""),
  CASE_STATE_MACHINE_ARN: z.string().default(""),

  COGNITO_USER_POOL_ID: z.string(),
  COGNITO_CLIENT_ID: z.string(),

  FIREBASE_SECRET_ARN: z.string().default(""),
  AI_PROVIDER: z.string().default("off"),
  GEMINI_API_KEY_SECRET_ARN: z.string().default(""),
  GEMINI_MODEL: z.string().optional(),
  BEDROCK_MODEL_ID: z.string().optional(),
  /** Use Amazon Location travel times to rank volunteers and centres. Falls back to straight-line when off or failing. */
  ROUTES_ENABLED: z
    .string()
    .default("true")
    .transform((v) => v === "true"),

  CORS_ORIGINS: csv,
  /** Web app URL, used for links in push notifications. */
  APP_URL: z.string().default("http://localhost:5173"),
  /** CloudFront adds this header; requests without it (straight to the ALB) are refused. Empty = no check. */
  ORIGIN_VERIFY_SECRET: z.string().default(""),
  /** Proxies in front of the API (CloudFront + ALB = 2). Used to read the client IP for rate limits. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(2),
  /** Cognito subs that become admins when they save a profile. */
  ADMIN_USER_IDS: csv,
  /** Public base URL of the API, used for photo short links in WhatsApp messages. */
  PUBLIC_API_URL: z.string().default("http://localhost:8080"),
  /** Divides every Step Functions timer; shown as a banner in the app. 1 = real time. */
  DEMO_TIME_FACTOR: z.coerce.number().min(1).max(60).default(1),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid or missing environment variables: ${missing}`);
  }
  return parsed.data;
}
