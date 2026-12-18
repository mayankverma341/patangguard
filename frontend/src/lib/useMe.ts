import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth";
import { getMe, type Me } from "./api";

/** The signed-in user's PatangGuard profile. `undefined` while loading, `null` if signed out or no profile yet. */
export function useMe() {
  const { user } = useAuth();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const refresh = useCallback(async () => {
    if (!user) return setMe(user === null ? null : undefined);
    try {
      setMe((await getMe()).user);
    } catch {
      setMe(null);
    }
  }, [user]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { me, signedIn: Boolean(user), authLoading: user === undefined, refresh, setMe };
}
