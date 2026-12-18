import { GeolocateControl, Map as MlMap, NavigationControl, type GeoJSONSource, type IControl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef } from "react";
import { config, GUJARAT_BOUNDS } from "../config";
import type { Hazard } from "../lib/api";
import { layerOf, type Centre, type CentreCollection, type CentreLayer } from "../lib/centres";
import { HAZARD_COLOUR, HAZARD_RADIUS, LAYER_COLOURS, mapStyle } from "../lib/mapStyle";
import { getPosition, isNative } from "../native";

/** In the Android app the WebView has no navigator.geolocation; this button uses the native location instead. */
class NativeLocateControl implements IControl {
  private el = document.createElement("div");
  constructor(private readonly onFix: (p: { lat: number; lng: number }) => void) {}
  onAdd(map: MlMap) {
    this.el.className = "maplibregl-ctrl maplibregl-ctrl-group";
    const b = document.createElement("button");
    b.type = "button";
    b.className = "maplibregl-ctrl-geolocate";
    b.title = "My location";
    b.innerHTML = '<span class="maplibregl-ctrl-icon" aria-hidden="true"></span>';
    b.onclick = () =>
      void getPosition()
        .then((p) => {
          map.flyTo({ center: [p.lng, p.lat], zoom: 15 });
          this.onFix(p);
        })
        .catch(() => {});
    this.el.appendChild(b);
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}

export type MapLayer = CentreLayer | "hazards";

interface Props {
  fc: CentreCollection;
  byId: Map<string, Centre>;
  visible: Record<MapLayer, boolean>;
  hazards?: Hazard[];
  onSelect: (c: Centre) => void;
  onSelectHazard?: (h: Hazard) => void;
  onLocate?: (pos: { lat: number; lng: number }) => void;
  /** Called after the map stops moving, with [minLng, minLat, maxLng, maxLat] and the zoom. */
  onView?: (bbox: [number, number, number, number], zoom: number) => void;
}

const SOURCE = "centres";
const HAZARDS = "hazards";
const LAYERS: CentreLayer[] = ["controlRoom", "collection", "treatmentNoVet", "treatmentVet"]; // bottom to top

const hazardGeoJson = (hs: Hazard[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: hs.map((h) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [h.lng, h.lat] },
    properties: { id: h.hazardId, pending: h.status === "clear_pending" },
  })),
});

export function MapView({ fc, byId, visible, hazards = [], onSelect, onSelectHazard, onLocate, onView }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const handlers = useRef({ onSelect, onSelectHazard, onLocate, onView, hazards });
  handlers.current = { onSelect, onSelectHazard, onLocate, onView, hazards };

  // MapLibre can't filter on derived values, so tag each feature with its layer once.
  const data = useMemo(
    () => ({
      ...fc,
      features: fc.features.map((f) => ({ ...f, properties: { id: f.properties.id, layer: layerOf(f.properties) } })),
    }),
    [fc],
  );

  useEffect(() => {
    if (!el.current) return;
    const m = new MlMap({
      container: el.current,
      style: mapStyle(config.region, config.locationApiKey),
      bounds: GUJARAT_BOUNDS,
      fitBoundsOptions: { padding: 16 },
      maxBounds: [
        [64, 17],
        [79, 27.5],
      ],
      attributionControl: { compact: true },
    });
    map.current = m;
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    if (isNative) {
      m.addControl(new NativeLocateControl((p) => handlers.current.onLocate?.(p)), "top-right");
    } else {
      const geo = new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false });
      m.addControl(geo, "top-right");
      geo.on("geolocate", (e) => handlers.current.onLocate?.({ lat: e.coords.latitude, lng: e.coords.longitude }));
    }

    const emitView = () => {
      const b = m.getBounds();
      handlers.current.onView?.([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], m.getZoom());
    };
    m.on("moveend", emitView);

    m.on("load", () => {
      m.addSource(SOURCE, { type: "geojson", data: data as GeoJSON.FeatureCollection });
      for (const layer of LAYERS) {
        m.addLayer({
          id: layer,
          type: "circle",
          source: SOURCE,
          filter: ["==", ["get", "layer"], layer],
          paint: {
            "circle-color": LAYER_COLOURS[layer],
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3.5, 10, 6, 14, 9],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 1.2,
          },
        });
        m.on("click", layer, (e) => {
          const id = e.features?.[0]?.properties?.id as string | undefined;
          const c = id ? byId.get(id) : undefined;
          if (c) handlers.current.onSelect(c);
        });
        m.on("mouseenter", layer, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", layer, () => (m.getCanvas().style.cursor = ""));
      }

      // Manja reports on top: a ring of about 30 m, dashed while someone says it's cleared.
      m.addSource(HAZARDS, { type: "geojson", data: hazardGeoJson(handlers.current.hazards) });
      m.addLayer({
        id: HAZARDS,
        type: "circle",
        source: HAZARDS,
        paint: {
          "circle-color": HAZARD_COLOUR,
          "circle-opacity": ["case", ["get", "pending"], 0.08, 0.22],
          "circle-radius": HAZARD_RADIUS as never,
          "circle-stroke-color": HAZARD_COLOUR,
          "circle-stroke-width": 2.5,
          "circle-stroke-opacity": ["case", ["get", "pending"], 0.5, 1],
        },
      });
      m.on("click", HAZARDS, (e) => {
        const id = e.features?.[0]?.properties?.id as string | undefined;
        const h = handlers.current.hazards.find((x) => x.hazardId === id);
        if (h) handlers.current.onSelectHazard?.(h);
      });
      m.on("mouseenter", HAZARDS, () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", HAZARDS, () => (m.getCanvas().style.cursor = ""));
      emitView();
    });
    return () => {
      m.remove();
      map.current = null;
    };
    // The map is created once; data/visibility updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    (map.current?.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(data as GeoJSON.FeatureCollection);
  }, [data]);

  useEffect(() => {
    (map.current?.getSource(HAZARDS) as GeoJSONSource | undefined)?.setData(hazardGeoJson(hazards));
  }, [hazards]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const apply = () => {
      for (const layer of [...LAYERS, HAZARDS] as MapLayer[]) {
        if (m.getLayer(layer)) m.setLayoutProperty(layer, "visibility", visible[layer] ? "visible" : "none");
      }
    };
    if (m.isStyleLoaded()) apply();
    else m.once("load", apply);
  }, [visible]);

  return <div ref={el} className="map" role="region" aria-label="Map of bird care centres and manja reports" />;
}
