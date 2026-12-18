import { Amplify } from "aws-amplify";
import { fetchUserAttributes, getCurrentUser, signInWithRedirect, signOut } from "aws-amplify/auth";
import { Hub } from "aws-amplify/utils";
import { useEffect, useState } from "react";
import { config } from "./config";
import { isNative } from "./native";
import { currentUser, nativeSignIn, nativeSignOut, onUserChange, startNativeAuth } from "./native/nativeAuth";

export const authConfigured =
  Boolean(config.devAuthUser) || Boolean(config.userPoolId && config.userPoolClientId && config.cognitoDomain);

if (isNative) startNativeAuth();
else if (authConfigured && !config.devAuthUser) {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.userPoolClientId,
        loginWith: {
          oauth: {
            domain: config.cognitoDomain,
            scopes: ["openid", "email", "profile"],
            redirectSignIn: [`${config.appUrl}/auth/callback`],
            redirectSignOut: [`${config.appUrl}/`],
            responseType: "code",
          },
        },
      },
    },
  });
}

export interface AuthUser {
  userId: string;
  email?: string;
  name?: string;
}

async function readUser(): Promise<AuthUser | null> {
  if (isNative) return currentUser();
  if (config.devAuthUser) return { userId: `dev:${config.devAuthUser}`, email: `${config.devAuthUser}@example.com` };
  try {
    const u = await getCurrentUser();
    const attrs = await fetchUserAttributes().catch(() => ({}) as Record<string, string | undefined>);
    return { userId: u.userId, email: attrs.email, name: attrs.name };
  } catch {
    return null;
  }
}

/** Current user, kept in sync with Amplify's auth events. `undefined` while loading. */
export function useAuth(): { user: AuthUser | null | undefined; error: string | null } {
  const [user, setUser] = useState<AuthUser | null | undefined>(authConfigured ? undefined : null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authConfigured) return;
    let live = true;
    if (isNative) {
      setUser(currentUser());
      const stop = onUserChange((u) => live && setUser(u));
      return () => {
        live = false;
        stop();
      };
    }
    if (config.devAuthUser) {
      void readUser().then((u) => live && setUser(u));
      return () => {
        live = false;
      };
    }
    const refresh = () => void readUser().then((u) => live && setUser(u));
    refresh();
    const stop = Hub.listen("auth", ({ payload }) => {
      if (payload.event === "signInWithRedirect" || payload.event === "signedIn") refresh();
      if (payload.event === "signedOut") setUser(null);
      if (payload.event === "signInWithRedirect_failure") setError("failed");
    });
    return () => {
      live = false;
      stop();
    };
  }, []);

  return { user, error };
}

export const signInWithGoogle = () => (isNative ? nativeSignIn() : signInWithRedirect({ provider: "Google" }));
export const signOutUser = async () => (isNative ? nativeSignOut() : signOut());
