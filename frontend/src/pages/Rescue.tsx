import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { ApiError, caseAction, getCase, getDestinations, type CaseView, type Destination } from "../lib/api";
import { displayName, distanceKm } from "../lib/centres";
import { QUESTIONS } from "../lib/checklist";

const directions = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;

/** A volunteer's view of one rescue: the offer, then each step until the centre has the bird. */
export function Rescue() {
  const { t, i18n } = useTranslation();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [c, setC] = useState<CaseView | null>(null);
  const [dest, setDest] = useState<Destination[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setC(await getCase(id));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 403 ? t("rescue.notYours") : t("report.failed"));
    }
  }, [id, t]);

  useEffect(() => {
    void load();
    navigator.geolocation?.getCurrentPosition((p) => setHere({ lat: p.coords.latitude, lng: p.coords.longitude }), () => {});
  }, [load]);

  // After a reload between "picked up" and choosing a centre, fetch the options again.
  useEffect(() => {
    if (c?.mine && c.status === "picked_up" && !c.centre && !dest) {
      void getDestinations(id).then((r) => setDest(r.destinations)).catch(() => {});
    }
  }, [c, dest, id]);

  async function act(action: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      if (action === "picked-up") {
        const r = await caseAction<{ case: CaseView; destinations: Destination[] }>(id, action);
        setC(r.case);
        setDest(r.destinations);
      } else if (action === "cant-make-it") {
        await caseAction(id, action);
        void navigate("/volunteer");
      } else {
        setC(await caseAction(id, action, body));
      }
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setError(
        code === "already_taken" ? t("case.alreadyTaken") : code === "already_holding_a_bird" ? t("rescue.busy") : code === "forbidden" ? t("rescue.notYours") : t("report.failed"),
      );
      if (code === "already_taken") void load();
    } finally {
      setBusy(false);
    }
  }

  if (!c) return <main className="center">{error ? <p className="status warn">{error}</p> : "…"}</main>;

  const km = here ? distanceKm(here, c).toFixed(1) : null;
  const yes = QUESTIONS.filter((q) => c.answers[q.id] === "yes");
  const lang = i18n.language;

  return (
    <main className="rescue">
      <h1>
        <span className={`sev-dot sev-${c.severity}`} aria-hidden /> {t(`severity.${c.severity}`)} · {c.code}
      </h1>
      {km && <p>{t("rescue.offer", { km })}</p>}
      {yes.length > 0 && (
        <ul className="signs">
          {yes.map((q) => (
            <li key={q.id}>{(lang === "gu" && q.gu) || q.en}</li>
          ))}
        </ul>
      )}
      {error && <p className="status warn">{error}</p>}

      {!c.mine && (c.status === "offered" || c.status === "no_volunteer") && (
        <button className="btn btn-big btn-danger" disabled={busy} onClick={() => void act("accept")}>
          {t("case.accept")}
        </button>
      )}
      {!c.mine && !["offered", "no_volunteer"].includes(c.status) && <p className="status">{t("rescue.notYours")}</p>}

      {c.mine && c.status === "accepted" && (
        <section className="card">
          <div className="button-row">
            {c.finderPhone && (
              <a className="btn btn-call" href={`tel:${c.finderPhone}`}>
                📞 {t("rescue.callFinder")}
              </a>
            )}
            <a className="btn" href={directions(c.lat, c.lng)} target="_blank" rel="noopener noreferrer">
              🧭 {t("rescue.navigateBird")}
            </a>
          </div>
          <button className="btn btn-big btn-danger" disabled={busy} onClick={() => void act("picked-up")}>
            {t("rescue.pickedUp")}
          </button>
        </section>
      )}

      {c.mine && c.status === "picked_up" && !c.centre && (
        <section className="card">
          <h2>{t("rescue.chooseCentre")}</h2>
          {(dest ?? []).map((d) => (
            <button key={d.centre.id} className="btn dest" disabled={busy} onClick={() => void act("destination", { centreId: d.centre.id })}>
              <strong>{displayName(d.centre, lang)}</strong>
              <span className="note">
                {d.minutes ? t("rescue.minutes", { minutes: d.minutes }) : t("found.km", { km: d.km })}
                {d.centre.vets > 0 ? ` · ${t("centre.vetsListed", { count: d.centre.vets })}` : ""}
              </span>
            </button>
          ))}
          {!dest && <p className="note">…</p>}
          <p className="note">{t("centre.callFirst")}</p>
        </section>
      )}

      {c.mine && c.centre && ["picked_up", "at_clinic"].includes(c.status) && (
        <section className="card">
          <h2>🏥 {displayName(c.centre, lang)}</h2>
          <div className="button-row">
            <a className="btn" href={directions(c.centre.lat, c.centre.lng)} target="_blank" rel="noopener noreferrer">
              🧭 {t("rescue.navigateCentre")}
            </a>
            {c.centre.phones.map((p) => (
              <a key={p} className="btn btn-call" href={`tel:${p}`}>
                📞 {p}
              </a>
            ))}
          </div>
          {c.status === "picked_up" ? (
            <button className="btn btn-big btn-danger" disabled={busy} onClick={() => void act("at-clinic")}>
              {t("rescue.atClinic")}
            </button>
          ) : (
            <p className="status">{t("rescue.handedOver")}</p>
          )}
        </section>
      )}

      {c.mine && ["received", "treated", "released"].includes(c.status) && <p className="status big">{t("rescue.done")}</p>}

      {c.mine && ["accepted", "picked_up"].includes(c.status) && (
        <button className="btn" disabled={busy} onClick={() => window.confirm(t("rescue.cantMakeItConfirm")) && void act("cant-make-it")}>
          {t("case.cantMakeIt")}
        </button>
      )}
    </main>
  );
}
