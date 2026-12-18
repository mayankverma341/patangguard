import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { displayName, type Centre } from "../lib/centres";
import { waUrl } from "../lib/whatsapp";

interface Props {
  centre: Centre;
  /** Prefilled WhatsApp text, e.g. the bird's location. */
  whatsappText?: string;
  km?: number;
  onClose?: () => void;
}

const OWNER_KEY = { AH: "centre.ownerAH", Forest: "centre.ownerForest", NGO: "centre.ownerNGO" } as const;
const KIND_KEY = {
  treatment: "centre.treatment",
  collection: "centre.collection",
  control_room: "centre.controlRoom",
} as const;

/** Same details as the Karuna Abhiyan map popup, plus type, vet count and actions. */
export function CentreCard({ centre: c, whatsappText, km, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const name = displayName(c, i18n.language);
  const wa = c.whatsapp[0] ? waUrl(c.whatsapp[0], whatsappText) : null;
  // Some sheet rows have "." or "-" as the contact person.
  const contact = c.contactPerson && /\p{L}/u.test(c.contactPerson) ? c.contactPerson : null;
  const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`;

  return (
    <article className="card centre-card" aria-label={name}>
      <header>
        <h3>{name}</h3>
        {onClose && (
          <button className="icon-btn" onClick={onClose} aria-label={t("common.close")}>
            ×
          </button>
        )}
      </header>
      <div className="badges">
        <span className={`badge badge-${c.kind}`}>
          {t(KIND_KEY[c.kind])}
          {c.owner ? ` · ${t(OWNER_KEY[c.owner])}` : ""}
        </span>
        {c.kind !== "control_room" && (
          <span className={`badge ${c.vets > 0 ? "badge-vet" : "badge-novet"}`}>
            {c.vets > 0 ? t("centre.vetsListed", { count: c.vets }) : t("centre.noVetListed")}
          </span>
        )}
        {km !== undefined && <span className="badge">{t("found.km", { km: km.toFixed(1) })}</span>}
      </div>
      <dl>
        {c.taluka && (
          <>
            <dt>{t("centre.taluka")}</dt>
            <dd>{c.taluka}</dd>
          </>
        )}
        <dt>{t("centre.district")}</dt>
        <dd>{c.district}</dd>
        {contact && (
          <>
            <dt>{t("centre.contactPerson")}</dt>
            <dd>{contact}</dd>
          </>
        )}
      </dl>
      <div className="button-row">
        {c.phones.map((p) => (
          <a key={p} className="btn btn-call" href={`tel:${p}`}>
            📞 {t("centre.call", { number: p })}
          </a>
        ))}
        {wa && (
          <a className="btn btn-whatsapp" href={wa} target="_blank" rel="noopener noreferrer">
            💬 {t("centre.whatsapp")}
          </a>
        )}
        <Link className="btn" to={`/route?lat=${c.lat}&lng=${c.lng}&name=${encodeURIComponent(name)}`}>
          🧭 {t("centre.navigate")}
        </Link>
        <a className="btn" href={gmaps} target="_blank" rel="noopener noreferrer">
          🗺️ {t("centre.googleMaps")}
        </a>
      </div>
      <p className="note">{t("centre.callFirst")}</p>
    </article>
  );
}
