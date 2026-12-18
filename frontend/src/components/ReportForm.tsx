import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ApiError, prefill, uploadPhoto, type Answer, type Answers } from "../lib/api";
import { QUESTIONS, severityPreview } from "../lib/checklist";
import { isOffline, queueReport, sendReport } from "../lib/offlineQueue";
import { compressImage } from "../lib/photos";
import type { GeoState } from "../lib/useGeolocation";

const PHONE = /^[6-9]\d{9}$/;
const MAX_PHOTOS = 3;
const PHONE_KEY = "pg.finderPhone";

interface Props {
  geo: GeoState;
}

/** Phone (required), up to 3 photos with AI suggestions, the checklist, send. Works offline (queued). */
export function ReportForm({ geo }: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [phone, setPhone] = useState(() => localStorage.getItem(PHONE_KEY) ?? "");
  const [touched, setTouched] = useState(false);
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]);
  const [answers, setAnswers] = useState<Answers>({});
  const [aiAnswers, setAiAnswers] = useState<Answers | null>(null);
  const [aiRaw, setAiRaw] = useState<unknown>(null);
  const [analysing, setAnalysing] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "queued" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploaded = useRef(new Map<Blob, string>());

  const digits = phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const phoneOk = PHONE.test(digits);
  const lang = i18n.language;

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), [photos]);

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    const room = MAX_PHOTOS - photos.length;
    const next = await Promise.all([...files].slice(0, room).map(async (f) => {
      const blob = await compressImage(f);
      return { blob, url: URL.createObjectURL(blob) };
    }));
    const all = [...photos, ...next];
    setPhotos(all);
    if (fileInput.current) fileInput.current.value = "";
    void suggest(all.map((p) => p.blob));
  }

  /** Uploads photos early and asks the AI for checklist suggestions. Silent if it fails or AI is off. */
  async function suggest(blobs: Blob[]) {
    if (!navigator.onLine || blobs.length === 0) return;
    setAnalysing(true);
    try {
      const keys: string[] = [];
      for (const b of blobs) {
        let k = uploaded.current.get(b);
        if (!k) {
          k = await uploadPhoto(b);
          uploaded.current.set(b, k);
        }
        keys.push(k);
      }
      const res = await prefill(keys);
      if (res.prefill?.isBird) {
        setAiRaw(res.prefill);
        setAiAnswers(res.prefill.answers);
        // Fill only questions the finder hasn't answered themselves.
        setAnswers((a) => ({ ...res.prefill!.answers, ...a }));
      }
    } catch {
      /* suggestions are optional */
    } finally {
      setAnalysing(false);
    }
  }

  function removePhoto(i: number) {
    setPhotos((ps) => ps.filter((_, j) => j !== i));
  }

  async function submit() {
    setTouched(true);
    if (!phoneOk) return;
    if (geo.status !== "ok") {
      setError(t("report.needLocation"));
      return;
    }
    localStorage.setItem(PHONE_KEY, digits);
    setState("sending");
    setError(null);
    const report = { lat: geo.lat, lng: geo.lng, phone: digits, answers, photos: photos.map((p) => p.blob) };
    try {
      const mine = await sendReport(report, aiRaw ?? undefined, uploaded.current);
      void navigate(`/report/${mine.caseId}`);
    } catch (e) {
      if (isOffline(e)) {
        await queueReport(report);
        setState("queued");
        return;
      }
      setState("error");
      setError(e instanceof ApiError && e.code === "outside_gujarat" ? t("report.outsideGujarat") : t("report.failed"));
    }
  }

  const set = (id: string, a: Answer) => setAnswers((x) => ({ ...x, [id]: a }));
  const sev = severityPreview(answers);

  if (state === "queued") return <p className="status">{t("report.savedOffline")}</p>;

  return (
    <section className="card report" aria-label={t("report.send")}>
      <label className="field">
        <span>{t("report.phoneLabel")} *</span>
        <input
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          placeholder="98XXXXXXXX"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          onBlur={() => setTouched(true)}
          aria-invalid={touched && !phoneOk}
          required
        />
        <small className={touched && !phoneOk ? "error-text" : "note"}>{touched && !phoneOk ? t("report.phoneInvalid") : t("report.phoneHelp")}</small>
      </label>

      <div className="field">
        <span>{t("report.addPhotos")}</span>
        <div className="photo-row">
          {photos.map((p, i) => (
            <figure key={p.url} className="thumb">
              <img src={p.url} alt="" />
              <button type="button" className="icon-btn" onClick={() => removePhoto(i)} aria-label={t("report.removePhoto")}>
                ×
              </button>
            </figure>
          ))}
          {photos.length < MAX_PHOTOS && (
            <button type="button" className="btn add-photo" onClick={() => fileInput.current?.click()}>
              📷 +
            </button>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          hidden
          onChange={(e) => void addPhotos(e.target.files)}
        />
        {analysing && <small className="note">{t("report.analysing")}</small>}
      </div>

      <fieldset className="checklist">
        <legend>{t("report.checklistTitle")}</legend>
        {aiAnswers && <p className="note">{t("report.checklistAiNote")}</p>}
        {QUESTIONS.map((q) => (
          <div key={q.id} className="question">
            <span>{(lang === "gu" && q.gu) || q.en}</span>
            <div className="seg" role="radiogroup" aria-label={(lang === "gu" && q.gu) || q.en}>
              {(["yes", "no", "unsure"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={answers[q.id] === a}
                  className={`seg-btn${answers[q.id] === a ? " on" : ""}${aiAnswers?.[q.id] === a ? " ai" : ""}`}
                  onClick={() => set(q.id, a)}
                >
                  {t(a === "yes" ? "report.answerYes" : a === "no" ? "report.answerNo" : "report.answerUnsure")}
                </button>
              ))}
            </div>
          </div>
        ))}
        <p className={`severity sev-${sev}`}>
          {t("report.severityPreview", { severity: t(`severity.${sev}`) })} · <span className="note">{t("report.routingNote")}</span>
        </p>
      </fieldset>

      {error && <p className="status warn">{error}</p>}
      <button type="button" className="btn btn-big btn-danger" disabled={state === "sending"} onClick={() => void submit()}>
        {state === "sending" ? t("report.sending") : t("report.send")}
      </button>
    </section>
  );
}
