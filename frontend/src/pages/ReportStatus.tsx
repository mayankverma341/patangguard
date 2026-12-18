import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { HelplineCard } from "../components/HelplineCard";
import { cancelCase, finderStatus, type CaseStatus, type FinderStatus } from "../lib/api";
import { displayName } from "../lib/centres";
import { getMyCase } from "../lib/myCases";
import { useWhatsAppLabels } from "../lib/useWhatsAppLabels";
import { buildMessage } from "../lib/whatsapp";

const POLL_MS = 5000;
const DONE: CaseStatus[] = ["released", "died", "cancelled"];
const STEPS: CaseStatus[] = ["reported", "accepted", "picked_up", "at_clinic", "received", "treated", "released"];

const MESSAGE_KEY: Record<CaseStatus, string> = {
  reported: "case.waiting",
  offered: "case.waiting",
  no_volunteer: "case.noVolunteer",
  accepted: "case.accepted",
  picked_up: "case.pickedUp",
  at_clinic: "case.atClinic",
  received: "case.received",
  treated: "case.treated",
  released: "case.released",
  died: "case.died",
  cancelled: "case.cancelled",
};

/** The finder's screen after sending a report. Polls the status; the helplines never disappear. */
export function ReportStatus() {
  const { t, i18n } = useTranslation();
  const { id = "" } = useParams();
  const mine = getMyCase(id);
  const labels = useWhatsAppLabels();
  const [s, setS] = useState<FinderStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!mine) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const next = await finderStatus(mine.caseId, mine.token);
        if (!live) return;
        setS(next);
        setFailed(false);
        if (DONE.includes(next.status)) return;
      } catch {
        if (live) setFailed(true);
      }
      timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [mine?.caseId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mine) {
    return (
      <main>
        <p className="status warn">{t("statusPage.notOnDevice")}</p>
        <HelplineCard />
      </main>
    );
  }

  const status = s?.status ?? "reported";
  const message = buildMessage(
    { lat: mine.lat, lng: mine.lng, caseId: mine.code, severity: s?.severity, photoUrl: mine.photoUrl },
    labels,
  );
  const stepIndex = STEPS.indexOf(status === "offered" || status === "no_volunteer" ? "reported" : status);

  async function cancel() {
    if (!mine || !window.confirm(t("case.cancelConfirm"))) return;
    try {
      setS(await cancelCase(mine.caseId, mine.token));
    } catch {
      /* keep current state */
    }
  }

  return (
    <main className="report-status">
      <h1>{t("statusPage.title", { code: mine.code })}</h1>
      <p className={`status big ${status === "no_volunteer" ? "warn" : ""}`} aria-live="polite">
        {t(MESSAGE_KEY[status], { name: s?.volunteerFirstName ?? "" })}
      </p>
      {s?.centre && <p>🏥 {displayName(s.centre, i18n.language)}</p>}
      {failed && <p className="note">{t("statusPage.offline")}</p>}

      {status !== "cancelled" && status !== "died" && (
        <ol className="steps" aria-label={t("statusPage.progress")}>
          {STEPS.map((st, i) => (
            <li key={st} className={i < stepIndex ? "done" : i === stepIndex ? "now" : ""}>
              {t(`statusPage.step.${st}`)}
            </li>
          ))}
        </ol>
      )}

      {["reported", "offered", "no_volunteer", "accepted"].includes(status) && <p className="note">{t("case.keepSafe")}</p>}
      <HelplineCard whatsappText={message} />

      {["reported", "offered", "no_volunteer", "accepted"].includes(status) && (
        <button type="button" className="btn" onClick={() => void cancel()}>
          🕊️ {t("case.cancel")}
        </button>
      )}
      <p>
        <Link to="/">{t("common.back")}</Link>
      </p>
    </main>
  );
}
