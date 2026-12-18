import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CentreCard } from "../components/CentreCard";
import { HazardCard } from "../components/HazardCard";
import { HelplineCard } from "../components/HelplineCard";
import { MapView, type MapLayer } from "../components/MapView";
import { ApiError, listHazards, type Hazard } from "../lib/api";
import type { Centre } from "../lib/centres";
import { HAZARD_COLOUR, LAYER_COLOURS } from "../lib/mapStyle";
import { listMyCases } from "../lib/myCases";
import { useCentres } from "../lib/useCentres";

const LAYER_LABEL: Record<MapLayer, string> = {
  hazards: "map.hazards",
  treatmentVet: "map.treatmentVet",
  treatmentNoVet: "map.treatmentNoVet",
  collection: "map.collection",
  controlRoom: "map.controlRoom",
};
const COLOUR: Record<MapLayer, string> = { ...LAYER_COLOURS, hazards: HAZARD_COLOUR };

export function Home() {
  const { t } = useTranslation();
  const { fc, byId, error } = useCentres();
  const [selected, setSelected] = useState<Centre | null>(null);
  const [hazard, setHazard] = useState<Hazard | null>(null);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [zoomIn, setZoomIn] = useState(false);
  const [visible, setVisible] = useState<Record<MapLayer, boolean>>({
    hazards: true,
    treatmentVet: true,
    treatmentNoVet: true,
    collection: true,
    controlRoom: false,
  });
  const recent = listMyCases().filter((c) => Date.now() - Date.parse(c.createdAt) < 3 * 24 * 3600 * 1000);
  const req = useRef(0);

  // Manja reports are loaded for the visible area once the map is zoomed in far enough.
  const onView = useCallback((bbox: [number, number, number, number], zoom: number) => {
    if (zoom < 9) {
      setZoomIn(true);
      setHazards([]);
      return;
    }
    const n = ++req.current;
    void listHazards(bbox)
      .then((r) => {
        if (n !== req.current) return;
        setHazards(r.hazards);
        setZoomIn(false);
      })
      .catch((e) => n === req.current && setZoomIn(e instanceof ApiError && e.code === "zoom_in"));
  }, []);

  return (
    <main className="home">
      <div className="actions">
        <Link to="/found" className="btn btn-big btn-danger">
          🐦 {t("home.foundBird")}
        </Link>
        <Link to="/hazard/new" className="btn btn-big">
          🧵 {t("home.reportManja")}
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
          <MapView
            fc={fc}
            byId={byId}
            visible={visible}
            hazards={hazards}
            onSelect={(c) => {
              setHazard(null);
              setSelected(c);
            }}
            onSelectHazard={(h) => {
              setSelected(null);
              setHazard(h);
            }}
            onView={onView}
          />
        ) : (
          <p className="map-status">{error ? t("map.loadFailed") : t("map.loading")}</p>
        )}
        <fieldset className="legend">
          <legend>{t("map.layers")}</legend>
          {(Object.keys(LAYER_LABEL) as MapLayer[]).map((l) => (
            <label key={l}>
              <input type="checkbox" checked={visible[l]} onChange={(e) => setVisible((v) => ({ ...v, [l]: e.target.checked }))} />
              <span className={`dot${l === "hazards" ? " ring" : ""}`} style={{ background: l === "hazards" ? "transparent" : COLOUR[l], borderColor: COLOUR[l] }} aria-hidden />
              {t(LAYER_LABEL[l])}
            </label>
          ))}
          {visible.hazards && zoomIn && <small className="note">{t("map.zoomForManja")}</small>}
        </fieldset>
        {selected && (
          <div className="sheet">
            <CentreCard centre={selected} onClose={() => setSelected(null)} />
          </div>
        )}
        {hazard && (
          <div className="sheet">
            <HazardCard hazard={hazard} onClose={() => setHazard(null)} />
          </div>
        )}
      </div>
      <p className="note">{t("map.manjaNote")}</p>

      <HelplineCard />
    </main>
  );
}
