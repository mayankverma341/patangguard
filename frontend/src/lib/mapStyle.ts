import { setWorkerUrl, type StyleSpecification } from "maplibre-gl";
// MapLibre 6 loads its worker relative to its own file, which bundling moves. Point it at Vite's copy.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

setWorkerUrl(workerUrl);

/**
 * Amazon Location Service (Maps v2) when an API key is configured.
 * Without one (local development only), fall back to OpenStreetMap raster tiles.
 */
export function mapStyle(region: string, apiKey: string): string | StyleSpecification {
  if (apiKey) {
    // India's official political view for borders.
    const params = new URLSearchParams({ key: apiKey, "color-scheme": "Light", "political-view": "IND" });
    return `https://maps.geo.${region}.amazonaws.com/v2/styles/Standard/descriptor?${params}`;
  }
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }],
  };
}

export const LAYER_COLOURS = {
  treatmentVet: "#dc2626",
  treatmentNoVet: "#f59e0b",
  collection: "#2563eb",
  controlRoom: "#7c3aed",
} as const;

export const HAZARD_COLOUR = "#e11d48";

/** About 30 m on the ground at Gujarat's latitude, but never smaller than 6 px so it stays visible. */
export const HAZARD_RADIUS = ["interpolate", ["exponential", 2], ["zoom"], 8, 6, 15, 8, 18, 55] as const;
