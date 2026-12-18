import { readRepoFile } from "../lib/files.js";
import { distanceKm, type LatLng } from "../lib/geo.js";
import type { Severity } from "../triage/severity.js";

export interface Centre {
  id: string;
  kind: "treatment" | "collection" | "control_room";
  owner: "AH" | "Forest" | "NGO" | null;
  nameGu: string | null;
  nameEn: string | null;
  district: string;
  taluka: string | null;
  phones: string[];
  vets: number;
  lat: number;
  lng: number;
}

export function loadCentres(): Centre[] {
  const fc = JSON.parse(readRepoFile("data/centres.geojson")) as {
    features: { geometry: { coordinates: [number, number] }; properties: Omit<Centre, "lat" | "lng"> }[];
  };
  return fc.features.map((f) => ({ ...f.properties, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
}

/** Same rule as the frontend: red only to treatment centres with a vet; others to any treatment or collection centre. */
export function eligibleFor(severity: Severity, c: Pick<Centre, "kind" | "vets">): boolean {
  if (severity === "red") return c.kind === "treatment" && c.vets > 0;
  return c.kind === "treatment" || c.kind === "collection";
}

export function nearestEligible(centres: Centre[], from: LatLng, severity: Severity, n: number) {
  return centres
    .filter((c) => eligibleFor(severity, c))
    .map((c) => ({ centre: c, km: distanceKm(from, c) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}
