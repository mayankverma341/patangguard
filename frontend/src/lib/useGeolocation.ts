import { useEffect, useState } from "react";

export type GeoState =
  | { status: "locating" }
  | { status: "ok"; lat: number; lng: number; accuracy: number }
  | { status: "denied" };

/** One high-accuracy GPS fix, requested when the screen opens. */
export function useGeolocation(): GeoState {
  const [state, setState] = useState<GeoState>({ status: "locating" });
  useEffect(() => {
    if (!("geolocation" in navigator)) {
      setState({ status: "denied" });
      return;
    }
    let live = true;
    navigator.geolocation.getCurrentPosition(
      (p) =>
        live && setState({ status: "ok", lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => live && setState({ status: "denied" }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}
