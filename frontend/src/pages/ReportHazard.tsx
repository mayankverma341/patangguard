import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useAuth } from "../auth";
import { ApiError, reportHazard, uploadPhoto } from "../lib/api";
import { compressImage } from "../lib/photos";
import { useGeolocation } from "../lib/useGeolocation";

const PHONE_KEY = "pg.finderPhone";

/** Photo + GPS of kite string hanging across a road. Faces in the photo are blurred before anyone sees it. */
export function ReportHazard() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const geo = useGeolocation();
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [phone, setPhone] = useState(() => localStorage.getItem(PHONE_KEY) ?? "");
  const [state, setState] = useState<"idle" | "sending" | "done" | "merged">("idle");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const digits = phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const needPhone = !user;
  const phoneOk = /^[6-9]\d{9}$/.test(digits);

  async function pick(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    const blob = await compressImage(f);
    setPhoto({ blob, url: URL.createObjectURL(blob) });
  }

  async function submit() {
    setError(null);
    if (!photo) return setError(t("hazard.photoNeeded"));
    if (needPhone && !phoneOk) return setError(t("report.phoneInvalid"));
    if (geo.status !== "ok") return setError(t("report.needLocation"));
    setState("sending");
    try {
      if (needPhone) localStorage.setItem(PHONE_KEY, digits);
      const photoKey = await uploadPhoto(photo.blob, "hazard");
      const r = await reportHazard({ lat: geo.lat, lng: geo.lng, photoKey, ...(needPhone ? { phone: digits } : {}) });
      setState(r.merged ? "merged" : "done");
    } catch (e) {
      setState("idle");
      setError(e instanceof ApiError && e.code === "outside_gujarat" ? t("report.outsideGujarat") : t("report.failed"));
    }
  }

  if (state === "done" || state === "merged") {
    return (
      <main>
        <p className="status big">{t(state === "merged" ? "hazard.thanksMerged" : "hazard.thanks")}</p>
        <p className="note">{t("hazard.expiresNote")}</p>
        <Link className="btn btn-primary" to="/">
          {t("hazard.backToMap")}
        </Link>
      </main>
    );
  }

  return (
    <main className="hazard-new">
      <Link to="/" className="back">
        ← {t("common.back")}
      </Link>
      <h1>{t("hazard.newTitle")}</h1>
      <p>{t("hazard.newHelp")}</p>
      <p className="status warn">{t("hazard.safety")}</p>
      {geo.status === "locating" && <p className="status">{t("found.locating")}</p>}
      {geo.status === "denied" && <p className="status warn">{t("found.locationDenied")}</p>}
      <section className="card">
        <div className="field">
          <span>{t("hazard.photo")} *</span>
          {photo ? <img className="hazard-photo" src={photo.url} alt="" /> : null}
          <button type="button" className="btn" onClick={() => input.current?.click()}>
            📷 {photo ? t("hazard.retake") : t("hazard.takePhoto")}
          </button>
          <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target.files)} />
          <small className="note">{t("hazard.blurNote")}</small>
        </div>
        {needPhone && (
          <label className="field">
            <span>{t("report.phoneLabel")} *</span>
            <input type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98XXXXXXXX" />
            <small className="note">{t("hazard.phoneNote")}</small>
          </label>
        )}
        {error && <p className="status warn">{error}</p>}
        <button className="btn btn-big btn-danger" disabled={state === "sending"} onClick={() => void submit()}>
          {state === "sending" ? t("report.sending") : t("hazard.send")}
        </button>
      </section>
    </main>
  );
}
