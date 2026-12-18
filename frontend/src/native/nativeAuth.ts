/**
 * Google sign-in for the Android app. Google blocks OAuth inside embedded WebViews, so the Cognito Hosted UI
 * opens in the system browser and returns to patangguard://auth/callback (a deep link). The code is exchanged
 * for tokens with PKCE, through Tauri's HTTP plugin (Cognito's token endpoint doesn't send CORS headers).
 */
import { onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { fetch as nativeFetch } from "@tauri-apps/plugin-http";
import { openUrl } from "@tauri-apps/plugin-opener";
import { config } from "../config";

export const NATIVE_REDIRECT = "patangguard://auth/callback";
const KEY = "pg.nativeTokens";
const PENDING = "pg.nativePkce";

interface Tokens {
  idToken: string;
  refreshToken?: string;
  /** Epoch ms when the ID token expires. */
  expiresAt: number;
}

export interface NativeUser {
  userId: string;
  email?: string;
  name?: string;
}

type Listener = (u: NativeUser | null) => void;
const listeners = new Set<Listener>();

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function claims(idToken: string): Record<string, unknown> {
  const part = idToken.split(".")[1] ?? "";
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(decodeURIComponent(escape(json))) as Record<string, unknown>;
}

function load(): Tokens | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Tokens | null;
  } catch {
    return null;
  }
}

function save(t: Tokens | null) {
  if (t) localStorage.setItem(KEY, JSON.stringify(t));
  else localStorage.removeItem(KEY);
  const u = currentUser();
  listeners.forEach((l) => l(u));
}

export function currentUser(): NativeUser | null {
  const t = load();
  if (!t) return null;
  const c = claims(t.idToken);
  return { userId: String(c.sub), email: c.email as string | undefined, name: c.name as string | undefined };
}

export function onUserChange(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await nativeFetch(`https://${config.cognitoDomain}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.userPoolClientId, ...body }).toString(),
  });
  if (!res.ok) throw new Error(`token endpoint ${res.status}`);
  const j = (await res.json()) as { id_token: string; refresh_token?: string; expires_in: number };
  return { idToken: j.id_token, refreshToken: j.refresh_token ?? body.refresh_token, expiresAt: Date.now() + j.expires_in * 1000 };
}

/** Opens the Hosted UI (straight to Google) in the system browser. */
export async function nativeSignIn(): Promise<void> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  localStorage.setItem(PENDING, JSON.stringify({ verifier, state }));
  const params = new URLSearchParams({
    identity_provider: "Google",
    response_type: "code",
    client_id: config.userPoolClientId,
    redirect_uri: NATIVE_REDIRECT,
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  await openUrl(`https://${config.cognitoDomain}/oauth2/authorize?${params}`);
}

export function nativeSignOut(): void {
  save(null);
}

/** Valid ID token for the API, refreshed if it expires within a minute. */
export async function nativeIdToken(): Promise<string | null> {
  const t = load();
  if (!t) return null;
  if (t.expiresAt - Date.now() > 60_000) return t.idToken;
  if (!t.refreshToken) return null;
  try {
    const next = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refreshToken });
    save(next);
    return next.idToken;
  } catch {
    save(null); // refresh token revoked or expired: sign in again
    return null;
  }
}

async function handleRedirect(url: string): Promise<void> {
  if (!url.startsWith(NATIVE_REDIRECT)) return;
  const q = new URL(url).searchParams;
  const pending = JSON.parse(localStorage.getItem(PENDING) ?? "null") as { verifier: string; state: string } | null;
  localStorage.removeItem(PENDING);
  const code = q.get("code");
  if (!pending || !code || q.get("state") !== pending.state) return; // not ours or replayed
  save(await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: NATIVE_REDIRECT, code_verifier: pending.verifier }));
}

let started = false;
/** Listens for the deep link that brings the user back from the browser. Call once at startup. */
export function startNativeAuth(): void {
  if (started) return;
  started = true;
  void onOpenUrl((urls) => urls.forEach((u) => void handleRedirect(u).catch((e) => console.error("[auth]", e))));
}
