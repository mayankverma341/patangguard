import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { getSecretString } from "../lib/secrets.js";
import type { Push, PushMessage } from "./ports.js";

const DEAD = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

/** Firebase Cloud Messaging. The service account JSON is read from Secrets Manager once at startup. */
export class FcmPush implements Push {
  private constructor(
    private readonly app: App,
    private readonly appUrl: string,
  ) {}

  static async create(secretArn: string, appUrl: string): Promise<FcmPush> {
    const sa = JSON.parse(await getSecretString(secretArn)) as { project_id: string; client_email: string; private_key: string };
    const app =
      getApps()[0] ??
      initializeApp({ credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key }) });
    return new FcmPush(app, appUrl);
  }

  async send(tokens: string[], msg: PushMessage): Promise<{ sent: number; deadTokens: string[] }> {
    if (tokens.length === 0) return { sent: 0, deadTokens: [] };
    const out = await getMessaging(this.app).sendEachForMulticast({
      tokens,
      notification: { title: msg.title, body: msg.body },
      data: { link: msg.link, ...(msg.data ?? {}) },
      android: { priority: "high", notification: { channelId: "rescue", sound: "default" } },
      webpush: { headers: { Urgency: "high", TTL: "600" }, fcmOptions: { link: `${this.appUrl}${msg.link}` } },
    });
    const deadTokens = out.responses.flatMap((r, i) => (!r.success && r.error && DEAD.has(r.error.code) ? [tokens[i]!] : []));
    return { sent: out.successCount, deadTokens };
  }
}

/** Used when no Firebase secret is configured (local dev): logs instead of sending. */
export class LogPush implements Push {
  readonly sentMessages: { tokens: string[]; msg: PushMessage }[] = [];
  async send(tokens: string[], msg: PushMessage) {
    this.sentMessages.push({ tokens, msg });
    console.info(`[push] (not sent) to ${tokens.length} device(s): ${msg.title}`);
    return { sent: 0, deadTokens: [] };
  }
}
