import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { signInWithGoogle, useAuth } from "../auth";
import { ApiError, clearHazard, getHazard, uploadPhoto, type Hazard } from "../lib/api";
import { distanceKm } from "../lib/centres";
import { compressImage } from "../lib/photos";
import { useGeolocation } from "../lib/useGeolocation";

const CLEAR_RADIUS_M = 50;

/** After-photo from the same spot. The server re-checks the 50 m rule; the AI or an admin confirms. */
export function ClearHazard() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const { user } = useAuth();
  const geo = useGeolocation();
  const [hazard, setHazard] = useState<Hazard | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [state, setState] = useState<"idle" | "sending" | "checking" | "cleared" | "pending">("idle");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getHazard(id).then(setHazard).catch(() => setError(t("hazard.gone")));
  }, [id, t]);

  // The check runs in the background; poll briefly for the result.
  useEffect(() => {
    if (state !== "checking") return;
    let tries = 0;
    const timer = setInterval(() => {
      tries++;
      void getHazard(id)
        .then((h) => {
          if (h.status === "cleared") setState("cleared");
          else if (tries >= 10 || (h.hasClearPhoto && h.status === "clear_pending" && tries >= 3)) setState("pending");
        })
        .catch(() => setState("cleared")); // removed/expired: nothing left to show
    }, 3000);
    return () => clearInterval(timer);
  }, [state, id]);

  const metres = hazard && geo.status === "ok" ? Math.round(distanceKm(hazard, geo) * 1000) : null;
  const tooFar = metres !== null && metres > CLEAR_RADIUS_M;

  async function submit() {
    if (!photo || geo.status !== "ok" || tooFar) return;
    setState("sending");
    setError(null);
    try {
      const photoKey = await uploadPhoto(photo.blob, "hazard");
      await clearHazard(id, { lat: geo.lat, lng: geo.lng, photoKey });
      setState("checking");
    } catch (e) {
      setState("idle");
      const code = e instanceof ApiError ? e.code : "";
      setError(
        code === "too_far"
          ? t("hazard.tooFar")
          : code === "already_being_cleared"
            ? t("hazard.beingChecked")
            : code === "profile_required"
              ? t("hazard.profileFirst")
              : t("report.failed"),
      );
    }
  }

  if (!user) {
    return (
      <main>
        <p>{t("hazard.signInToClear")}</p>
        <button className="btn btn-primary" onClick={() => void signInWithGoogle()}>
          {t("auth.signIn")}
        </button>
      </main>
    );
  }
  if (state === "cleared" || state === "pending") {
    return (
      <main>
        <p className="status big">{state === "cleared" ? t("hazard.cleared") : t("hazard.clearPending")}</p>
        <Link className="btn btn-primary" to="/">
          {t("hazard.backToMap")}
        </Link>
      </main>
    );
  }

  return (
    <main>
      <Link to="/" className="back">
        ← {t("common.back")}
      </Link>
      <h1>{t("hazard.clearTitle")}</h1>
      <p>{t("hazard.clearHelp")}</p>
      {geo.status === "locating" && <p className="status">{t("found.locating")}</p>}
      {geo.status === "denied" && <p className="status warn">{t("found.locationDenied")}</p>}
      {metres !== null && (
        <p className={`status ${tooFar ? "warn" : ""}`}>{tooFar ? t("hazard.tooFar") : t("hazard.distance", { metres })}</p>
      )}
      <section className="card">
        {photo && <img className="hazard-photo" src={photo.url} alt="" />}
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          📷 {photo ? t("hazard.retake") : t("hazard.takeAfterPhoto")}
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void compressImage(f).then((blob) => setPhoto({ blob, url: URL.createObjectURL(blob) }));
          }}
        />
        {error && (
          <p className="status warn">
            {error} {error === t("hazard.profileFirst") && <Link to="/profile">{t("nav.profile")}</Link>}
          </p>
        )}
        {state === "checking" && <p className="status">{t("hazard.checking")}</p>}
        <button className="btn btn-big btn-primary" disabled={!photo || tooFar || geo.status !== "ok" || state !== "idle"} onClick={() => void submit()}>
          {state === "sending" ? t("report.sending") : t("hazard.markCleared")}
        </button>
      </section>
    </main>
  );
}
