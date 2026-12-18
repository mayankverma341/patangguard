import { useEffect, useState } from "react";
import { getPosition } from "../native";

export type GeoState =
  | { status: "locating" }
  | { status: "ok"; lat: number; lng: number; accuracy: number }
  | { status: "denied" };

/** One high-accuracy GPS fix, requested when the screen opens (Android location service in the app). */
export function useGeolocation(): GeoState {
  const [state, setState] = useState<GeoState>({ status: "locating" });
  useEffect(() => {
    let live = true;
    getPosition()
      .then((p) => live && setState({ status: "ok", ...p }))
      .catch(() => live && setState({ status: "denied" }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}
