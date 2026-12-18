import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { hazardPhotoUrl, type Hazard } from "../lib/api";
import { timeAgo } from "../lib/time";

export function HazardCard({ hazard: h, onClose }: { hazard: Hazard; onClose?: () => void }) {
  const { t, i18n } = useTranslation();
  const [photoOk, setPhotoOk] = useState(h.hasPhoto);
  return (
    <article className="card hazard-card">
      <header>
        <h3>🧵 {t("hazard.reported", { time: timeAgo(h.lastReportedAt, i18n.language) })}</h3>
        {onClose && (
          <button className="icon-btn" onClick={onClose} aria-label={t("common.close")}>
            ×
          </button>
        )}
      </header>
      {h.reportCount > 1 && <p className="note">{t("hazard.reportCount", { count: h.reportCount })}</p>}
      {photoOk && <img className="hazard-photo" src={hazardPhotoUrl(h.hazardId)} alt={t("hazard.photoAlt")} onError={() => setPhotoOk(false)} />}
      {h.status === "clear_pending" ? (
        <p className="status">{t("hazard.beingChecked")}</p>
      ) : (
        <Link className="btn btn-primary" to={`/hazard/${h.hazardId}/clear`}>
          📷 {t("hazard.clear")}
        </Link>
      )}
      <p className="note">{t("hazard.expiresNote")}</p>
    </article>
  );
}
