import { GeolocateControl, Map as MlMap, NavigationControl, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
// MapLibre 6 loads its worker relative to its own file, which bundling moves. Point it at Vite's copy.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef } from "react";
import { config, GUJARAT_BOUNDS } from "../config";
import { layerOf, type Centre, type CentreCollection, type CentreLayer } from "../lib/centres";
import { LAYER_COLOURS, mapStyle } from "../lib/mapStyle";

interface Props {
  fc: CentreCollection;
  byId: Map<string, Centre>;
  visible: Record<CentreLayer, boolean>;
  onSelect: (c: Centre) => void;
  onLocate?: (pos: { lat: number; lng: number }) => void;
}

setWorkerUrl(workerUrl);

const SOURCE = "centres";
const LAYERS: CentreLayer[] = ["controlRoom", "collection", "treatmentNoVet", "treatmentVet"]; // bottom to top

export function MapView({ fc, byId, visible, onSelect, onLocate }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const handlers = useRef({ onSelect, onLocate });
  handlers.current = { onSelect, onLocate };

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
    const geo = new GeolocateControl({
      positionOptions: { enableHighAccuracy: true },
      trackUserLocation: false,
    });
    m.addControl(geo, "top-right");
    geo.on("geolocate", (e) =>
      handlers.current.onLocate?.({ lat: e.coords.latitude, lng: e.coords.longitude }),
    );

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
    });
    return () => {
      m.remove();
      map.current = null;
    };
    // The map is created once; data/visibility updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    const src = m?.getSource(SOURCE) as GeoJSONSource | undefined;
    src?.setData(data as GeoJSON.FeatureCollection);
  }, [data]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const apply = () => {
      for (const layer of LAYERS) {
        if (m.getLayer(layer)) m.setLayoutProperty(layer, "visibility", visible[layer] ? "visible" : "none");
      }
    };
    if (m.isStyleLoaded()) apply();
    else m.once("load", apply);
  }, [visible]);

  return <div ref={el} className="map" role="region" aria-label="Map of bird care centres" />;
}
