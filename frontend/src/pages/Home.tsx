import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CentreCard } from "../components/CentreCard";
import { HelplineCard } from "../components/HelplineCard";
import { MapView } from "../components/MapView";
import type { Centre, CentreLayer } from "../lib/centres";
import { listMyCases } from "../lib/myCases";
import { LAYER_COLOURS } from "../lib/mapStyle";
import { useCentres } from "../lib/useCentres";

const LAYER_LABEL: Record<CentreLayer, string> = {
  treatmentVet: "map.treatmentVet",
  treatmentNoVet: "map.treatmentNoVet",
  collection: "map.collection",
  controlRoom: "map.controlRoom",
};

export function Home() {
  const { t } = useTranslation();
  const { fc, byId, error } = useCentres();
  const [selected, setSelected] = useState<Centre | null>(null);
  const recent = listMyCases().filter((c) => Date.now() - Date.parse(c.createdAt) < 3 * 24 * 3600 * 1000);
  const [visible, setVisible] = useState<Record<CentreLayer, boolean>>({
    treatmentVet: true,
    treatmentNoVet: true,
    collection: true,
    controlRoom: false,
  });

  return (
    <main className="home">
      <div className="actions">
        <Link to="/found" className="btn btn-big btn-danger">
          🐦 {t("home.foundBird")}
        </Link>
      </div>
      {recent.length > 0 && (
        <nav className="card my-reports" aria-label={t("home.myReports")}>
          <strong>{t("home.myReports")}:</strong>{" "}
          {recent.map((c) => (
            <Link key={c.caseId} to={`/report/${c.caseId}`} className="badge">
              {c.code}
            </Link>
          ))}
        </nav>
      )}

      <div className="map-wrap">
        {fc ? (
          <MapView fc={fc} byId={byId} visible={visible} onSelect={setSelected} />
        ) : (
          <p className="map-status">{error ? t("map.loadFailed") : t("map.loading")}</p>
        )}
        <fieldset className="legend">
          <legend>{t("map.layers")}</legend>
          {(Object.keys(LAYER_LABEL) as CentreLayer[]).map((l) => (
            <label key={l}>
              <input
                type="checkbox"
                checked={visible[l]}
                onChange={(e) => setVisible((v) => ({ ...v, [l]: e.target.checked }))}
              />
              <span className="dot" style={{ background: LAYER_COLOURS[l] }} aria-hidden />
              {t(LAYER_LABEL[l])}
            </label>
          ))}
        </fieldset>
        {selected && (
          <div className="sheet">
            <CentreCard centre={selected} onClose={() => setSelected(null)} />
          </div>
        )}
      </div>

      <HelplineCard />
    </main>
  );
}
