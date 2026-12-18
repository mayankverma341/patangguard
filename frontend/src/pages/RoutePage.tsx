import { LngLatBounds, Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { config } from "../config";
import { ApiError, getRoute, type RouteResult } from "../lib/api";
import { HAZARD_COLOUR, HAZARD_RADIUS, mapStyle } from "../lib/mapStyle";
import { formatMinutes } from "../lib/time";
import { useGeolocation } from "../lib/useGeolocation";

/**
 * In-app route that avoids reported manja, drawn on the map. Google Maps can't avoid our reports, so it is
 * offered only as a fallback for turn-by-turn directions.
 */
export function RoutePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const to = { lat: Number(params.get("lat")), lng: Number(params.get("lng")) };
  const name = params.get("name") ?? "";
  const geo = useGeolocation();
  const navigate = useNavigate();
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [failed, setFailed] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}&travelmode=driving`;

  useEffect(() => {
    if (geo.status !== "ok" || !Number.isFinite(to.lat)) return;
    void getRoute({ lat: geo.lat, lng: geo.lng }, to)
      .then(setRoute)
      .catch((e) => setFailed(e instanceof ApiError || e instanceof TypeError));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.status]);

  useEffect(() => {
    if (!route || !el.current) return;
    const m = new MlMap({ container: el.current, style: mapStyle(config.region, config.locationApiKey), attributionControl: { compact: true } });
    const bounds = route.line.reduce((b, p) => b.extend(p), new LngLatBounds(route.line[0], route.line[0]));
    m.fitBounds(bounds, { padding: 40, duration: 0 });
    m.on("load", () => {
      m.addSource("route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.line } } });
      m.addLayer({ id: "route-casing", type: "line", source: "route", paint: { "line-color": "#ffffff", "line-width": 8 }, layout: { "line-cap": "round", "line-join": "round" } });
      m.addLayer({ id: "route", type: "line", source: "route", paint: { "line-color": "#2563eb", "line-width": 5 }, layout: { "line-cap": "round", "line-join": "round" } });
      m.addSource("hazards", {
        type: "geojson",
        data: { type: "FeatureCollection", features: route.hazards.map((h) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [h.lng, h.lat] } })) },
      });
      m.addLayer({
        id: "hazards",
        type: "circle",
        source: "hazards",
        paint: { "circle-color": HAZARD_COLOUR, "circle-opacity": 0.22, "circle-radius": HAZARD_RADIUS as never, "circle-stroke-color": HAZARD_COLOUR, "circle-stroke-width": 2.5 },
      });
    });
    new Marker({ color: "#2563eb" }).setLngLat(route.line[0]!).addTo(m);
    new Marker({ color: "#15803d" }).setLngLat(route.line.at(-1)!).addTo(m);
    return () => m.remove();
  }, [route]);

  const minutes = route ? formatMinutes(route.seconds) : null;
  return (
    <main className="route">
      <button type="button" className="back link" onClick={() => void navigate(-1)}>
        ← {t("common.back")}
      </button>
      <h1>🧭 {name || t("route.title")}</h1>
      {geo.status === "locating" && <p className="status">{t("found.locating")}</p>}
      {geo.status === "denied" && <p className="status warn">{t("found.locationDenied")}</p>}
      {!route && !failed && geo.status === "ok" && <p className="status">{t("route.loading")}</p>}
      {failed && <p className="status warn">{t("route.unavailable")}</p>}
      {route && (
        <p className="status big">
          {minutes ? t("rescue.minutes", { minutes }) : ""}
          {route.meters ? ` · ${(route.meters / 1000).toFixed(1)} km` : ""}
          {" · "}
          {route.avoided > 0 ? t("route.avoided", { count: route.avoided }) : t("route.noneReported")}
        </p>
      )}
      {route && <div ref={el} className="map route-map" aria-label={t("route.title")} />}
      <div className="button-row">
        <a className="btn" href={gmaps} target="_blank" rel="noopener noreferrer">
          🗺️ {t("centre.googleMaps")}
        </a>
      </div>
      <p className="note">{t("route.googleNote")}</p>
    </main>
  );
}
