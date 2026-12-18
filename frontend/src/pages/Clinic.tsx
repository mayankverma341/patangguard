import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, caseAction, clinicInbox, type CaseView } from "../lib/api";
import { useMe } from "../lib/useMe";

const OPEN = ["accepted", "picked_up", "at_clinic", "received", "treated"];

/** Centre staff: birds routed to their centre, and the received → treated → released/died steps. */
export function Clinic() {
  const { t } = useTranslation();
  const { me } = useMe();
  const [cases, setCases] = useState<CaseView[] | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setCases((await clinicInbox()).cases);
    } catch {
      setCases([]);
    }
  }, []);

  useEffect(() => {
    if (me?.role !== "clinic_staff") return;
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [me?.role, load]);

  async function act(id: string, action: string) {
    setMsg((m) => ({ ...m, [id]: "" }));
    try {
      const updated = await caseAction(id, action);
      setCases((cs) => cs?.map((c) => (c.caseId === id ? { ...c, ...updated } : c)) ?? null);
      if (action === "vet-signoff") setMsg((m) => ({ ...m, [id]: t("clinic.signedOff") }));
    } catch (e) {
      // Cedar refuses a release without a vet sign-off; say why instead of a generic error.
      const text = e instanceof ApiError && e.status === 403 ? (action === "release" ? t("clinic.needsVet") : t("clinic.notAllowed")) : t("report.failed");
      setMsg((m) => ({ ...m, [id]: text }));
    }
  }

  if (me === undefined) return <main className="center">…</main>;
  if (!me || me.role !== "clinic_staff" || !me.verified) return <main><p className="status warn">{t("clinic.notStaff")}</p></main>;

  const open = (cases ?? []).filter((c) => OPEN.includes(c.status));
  return (
    <main className="clinic">
      <h1>{t("clinic.title")}</h1>
      {cases && open.length === 0 && <p>{t("clinic.empty")}</p>}
      {open.map((c) => (
        <article key={c.caseId} className="card">
          <header>
            <h3>
              <span className={`sev-dot sev-${c.severity}`} aria-hidden /> {c.code} · {t(`severity.${c.severity}`)}
            </h3>
            <span className="badge">{t(`statusPage.step.${c.status}`, { defaultValue: c.status })}</span>
          </header>
          <div className="button-row">
            {["accepted", "picked_up", "at_clinic"].includes(c.status) && (
              <button className="btn btn-primary" onClick={() => void act(c.caseId, "received")}>
                {t("clinic.received")}
              </button>
            )}
            {c.status === "received" && (
              <button className="btn btn-primary" onClick={() => void act(c.caseId, "treated")}>
                {t("clinic.treated")}
              </button>
            )}
            {c.status === "treated" && (
              <>
                {me.isVet && (
                  <button className="btn" onClick={() => void act(c.caseId, "vet-signoff")}>
                    🩺 {t("clinic.vetSignoff")}
                  </button>
                )}
                <button className="btn btn-primary" onClick={() => void act(c.caseId, "release")}>
                  🕊️ {t("clinic.release")}
                </button>
              </>
            )}
            {["received", "treated"].includes(c.status) && (
              <button className="btn" onClick={() => window.confirm(t("clinic.diedConfirm")) && void act(c.caseId, "died")}>
                {t("clinic.died")}
              </button>
            )}
          </div>
          {msg[c.caseId] && <p className="status warn">{msg[c.caseId]}</p>}
        </article>
      ))}
    </main>
  );
}
