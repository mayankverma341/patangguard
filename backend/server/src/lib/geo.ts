import ngeohash from "ngeohash";

const EARTH_KM = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

export interface LatLng {
  lat: number;
  lng: number;
}

export function distanceKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

/** The OnDuty index is keyed by geohash-5 (about 4.9 × 4.9 km). */
export const DUTY_PRECISION = 5;

export function dutyCell(p: LatLng): string {
  return ngeohash.encode(p.lat, p.lng, DUTY_PRECISION);
}

/** All geohash-5 cells overlapping a square of ±radiusKm around the point. */
export function cellsAround(p: LatLng, radiusKm: number): string[] {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.cos(rad(p.lat)));
  return ngeohash.bboxes(p.lat - dLat, p.lng - dLng, p.lat + dLat, p.lng + dLng, DUTY_PRECISION);
}

/** Inside Gujarat's bounding box (the app only covers Gujarat). */
export function inGujarat(p: LatLng): boolean {
  return p.lat >= 20.0 && p.lat <= 24.8 && p.lng >= 68.0 && p.lng <= 74.6;
}
