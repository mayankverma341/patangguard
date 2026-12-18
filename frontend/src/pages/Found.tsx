import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CentreCard } from "../components/CentreCard";
import { DosDonts } from "../components/DosDonts";
import { HelplineCard } from "../components/HelplineCard";
import { ReportForm } from "../components/ReportForm";
import { eligibleFor, nearest } from "../lib/centres";
import { useCentres } from "../lib/useCentres";
import { useGeolocation } from "../lib/useGeolocation";
import { useWhatsAppLabels } from "../lib/useWhatsAppLabels";
import { buildMessage } from "../lib/whatsapp";

/**
 * "Found a bird": care instructions first, then the report form, the helplines and nearby centres.
 * The helplines stay on screen the whole time, so the finder can call instead of waiting.
 */
export function Found() {
  const { t } = useTranslation();
  const geo = useGeolocation();
  const { centres } = useCentres();
  const labels = useWhatsAppLabels();
  const message = geo.status === "ok" ? buildMessage({ lat: geo.lat, lng: geo.lng }, labels) : undefined;

  const near = useMemo(() => {
    if (geo.status !== "ok" || centres.length === 0) return null;
    return {
      vet: nearest(centres, geo, 2, (c) => eligibleFor("red", c)),
      any: nearest(centres, geo, 3, (c) => eligibleFor("yellow", c)),
    };
  }, [geo, centres]);

  return (
    <main className="found">
      <Link to="/" className="back">
        ← {t("common.back")}
      </Link>
      <h1>{t("found.title")}</h1>
      <DosDonts />

      {geo.status === "locating" && <p className="status">{t("found.locating")}</p>}
      {geo.status === "denied" && <p className="status warn">{t("found.locationDenied")}</p>}

      <ReportForm geo={geo} />
      <HelplineCard whatsappText={message} />

      {near && (
        <>
          <h2>{t("found.nearestVet")}</h2>
          {near.vet.map((c) => (
            <CentreCard key={c.id} centre={c} km={c.km} whatsappText={message} />
          ))}
          <h2>{t("found.nearest")}</h2>
          {near.any
            .filter((c) => !near.vet.some((v) => v.id === c.id))
            .map((c) => (
              <CentreCard key={c.id} centre={c} km={c.km} whatsappText={message} />
            ))}
          <p className="note">{t("found.straightLine")}</p>
        </>
      )}
    </main>
  );
}
