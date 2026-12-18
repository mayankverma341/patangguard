import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { signInWithGoogle } from "../auth";
import { setDuty } from "../lib/api";
import { enablePush, pushPermission } from "../lib/push";
import { useMe } from "../lib/useMe";

/** How often the app refreshes the volunteer's position while on duty and the page is open. */
const POSITION_EVERY_MS = 5 * 60 * 1000;

function currentPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    ),
  );
}

export function Volunteer() {
  const { t } = useTranslation();
  const { me, signedIn, authLoading, setMe } = useMe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [push, setPush] = useState(pushPermission());
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);

  const onDuty = Boolean(me?.onDuty);
  const isVolunteer = me?.role === "volunteer" && me.verified;

  // Keep the position fresh while on duty, so offers go to whoever is actually closest.
  useEffect(() => {
    clearInterval(timer.current);
    if (!onDuty) return;
    timer.current = setInterval(() => {
      void currentPosition()
        .then((p) => setDuty(true, p))
        .catch(() => {});
    }, POSITION_EVERY_MS);
    return () => clearInterval(timer.current);
  }, [onDuty]);

  async function toggle() {
    if (!me) return;
    setBusy(true);
    setError(null);
    try {
      if (onDuty) {
        await setDuty(false);
        setMe({ ...me, onDuty: false });
      } else {
        const pos = await currentPosition().catch(() => null);
        if (!pos) throw new Error(t("found.locationDenied"));
        await setDuty(true, pos);
        setMe({ ...me, onDuty: true });
        if (pushPermission() === "default") void turnOnPush();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function turnOnPush() {
    const ok = await enablePush().catch(() => false);
    setPush(pushPermission());
    if (ok) setMe((m) => (m ? { ...m, devices: Math.max(1, m.devices) } : m));
  }

  if (authLoading || me === undefined) return <main className="center">…</main>;
  if (!signedIn) {
    return (
      <main>
        <h1>{t("vol.title")}</h1>
        <p>{t("vol.notVolunteer")}</p>
        <button className="btn btn-primary" onClick={() => void signInWithGoogle()}>
          {t("auth.signIn")}
        </button>
      </main>
    );
  }
  if (!me || (!isVolunteer && me.requestedRole !== "volunteer")) {
    return (
      <main>
        <h1>{t("vol.title")}</h1>
        <p>{t("vol.notVolunteer")}</p>
        <Link className="btn btn-primary" to="/profile">
          {t("vol.register")}
        </Link>
      </main>
    );
  }
  if (!isVolunteer) {
    return (
      <main>
        <h1>{t("vol.title")}</h1>
        <p className="status">{t("vol.pending")}</p>
      </main>
    );
  }

  return (
    <main className="volunteer">
      <h1>{t("vol.title")}</h1>
      <section className="card">
        <p className={`status big ${onDuty ? "" : "muted"}`}>{onDuty ? t("vol.onDuty") : t("vol.offDuty")}</p>
        <button className={`btn btn-big ${onDuty ? "" : "btn-danger"}`} disabled={busy} onClick={() => void toggle()}>
          {onDuty ? t("home.goOffDuty") : t("home.goOnDuty")}
        </button>
        {error && <p className="status warn">{error}</p>}
      </section>

      <section className="card">
        {push === "granted" && me.devices > 0 ? (
          <p>🔔 {t("vol.pushOn")}</p>
        ) : push === "denied" ? (
          <p className="status warn">{t("vol.pushBlocked")}</p>
        ) : push === "unsupported" ? (
          <p className="status warn">{t("vol.pushUnsupported")}</p>
        ) : (
          <button className="btn btn-primary" onClick={() => void turnOnPush()}>
            🔔 {t("vol.enablePush")}
          </button>
        )}
      </section>

      {me.activeCaseId && (
        <section className="card">
          <h2>{t("vol.activeCase")}</h2>
          <Link className="btn btn-primary" to={`/cases/${me.activeCaseId}`}>
            {t("vol.open")}
          </Link>
        </section>
      )}
    </main>
  );
}
