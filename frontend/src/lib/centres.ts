export type CentreKind = "treatment" | "collection" | "control_room";
export type CentreOwner = "AH" | "Forest" | "NGO" | null;
export type Severity = "red" | "yellow" | "green";

export interface CentreProps {
  id: string;
  kind: CentreKind;
  owner: CentreOwner;
  nameGu: string | null;
  nameEn: string | null;
  taluka: string | null;
  district: string;
  contactPerson: string | null;
  phones: string[];
  whatsapp: string[];
  vets: number;
}

export interface Centre extends CentreProps {
  lng: number;
  lat: number;
}

export interface CentreCollection {
  type: "FeatureCollection";
  features: { type: "Feature"; id: string; geometry: { type: "Point"; coordinates: [number, number] }; properties: CentreProps }[];
}

/** Map layer a centre belongs to. Drives pin colour and the layer toggles. */
export type CentreLayer = "treatmentVet" | "treatmentNoVet" | "collection" | "controlRoom";

export function layerOf(c: Pick<CentreProps, "kind" | "vets">): CentreLayer {
  if (c.kind === "treatment") return c.vets > 0 ? "treatmentVet" : "treatmentNoVet";
  return c.kind === "collection" ? "collection" : "controlRoom";
}

export function toCentres(fc: CentreCollection): Centre[] {
  return fc.features.map((f) => ({ ...f.properties, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
}

export async function loadCentres(fetchFn: typeof fetch = fetch): Promise<{ fc: CentreCollection; centres: Centre[] }> {
  const res = await fetchFn("/data/centres.geojson");
  if (!res.ok) throw new Error(`centres.geojson: HTTP ${res.status}`);
  const fc = (await res.json()) as CentreCollection;
  return { fc, centres: toCentres(fc) };
}

/**
 * Routing rule from the spec:
 * red    -> treatment centres with at least one vet listed
 * yellow / green -> any treatment centre or any collection centre
 * Control rooms are never a destination.
 */
export function eligibleFor(severity: Severity, c: Pick<CentreProps, "kind" | "vets">): boolean {
  if (severity === "red") return c.kind === "treatment" && c.vets > 0;
  return c.kind === "treatment" || c.kind === "collection";
}

const EARTH_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

/** Nearest centres by straight-line distance. Travel-time ranking happens on the server. */
export function nearest(
  centres: Centre[],
  from: { lat: number; lng: number },
  n: number,
  filter: (c: Centre) => boolean = () => true,
): (Centre & { km: number })[] {
  return centres
    .filter(filter)
    .map((c) => ({ ...c, km: distanceKm(from, c) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}

export function displayName(c: Pick<CentreProps, "nameGu" | "nameEn">, lang: string): string {
  const name = lang === "gu" ? (c.nameGu ?? c.nameEn) : (c.nameEn ?? c.nameGu);
  return (name ?? "").replace(/\s*\n\s*/g, ", ").replace(/^"|"$/g, "").trim();
}
