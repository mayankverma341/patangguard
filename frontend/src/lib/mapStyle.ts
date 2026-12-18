import type { StyleSpecification } from "maplibre-gl";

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
