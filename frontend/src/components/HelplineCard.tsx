import { useTranslation } from "react-i18next";
import { HELPLINES } from "../lib/helplines";
import { waUrl } from "../lib/whatsapp";

interface Props {
  /** Prefilled WhatsApp text (location, photo link…). Without it, WhatsApp opens an empty chat. */
  whatsappText?: string;
  compact?: boolean;
}

export function HelplineCard({ whatsappText, compact }: Props) {
  const { t } = useTranslation();
  const wa = waUrl(HELPLINES.whatsapp, whatsappText);
  return (
    <section className={`card helpline${compact ? " compact" : ""}`} aria-label={t("helpline.title")}>
      {!compact && <h2>{t("helpline.title")}</h2>}
      <div className="button-row">
        <a className="btn btn-call" href={`tel:${HELPLINES.forest}`}>
          📞 {t("helpline.forest")}
        </a>
        <a className="btn btn-call" href={`tel:${HELPLINES.ambulance}`}>
          🚑 {t("helpline.ambulance")}
        </a>
        {wa && (
          <a className="btn btn-whatsapp" href={wa} target="_blank" rel="noopener noreferrer">
            💬 {t("helpline.whatsapp")}
          </a>
        )}
      </div>
    </section>
  );
}
