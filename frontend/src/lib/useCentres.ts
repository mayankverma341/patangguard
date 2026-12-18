import { useEffect, useState } from "react";
import { loadCentres, type Centre, type CentreCollection } from "./centres";

export interface CentresState {
  fc: CentreCollection | null;
  centres: Centre[];
  byId: Map<string, Centre>;
  error: boolean;
}

let cache: Promise<{ fc: CentreCollection; centres: Centre[] }> | null = null;

/** Loads data/centres.geojson once per page load and shares it between screens. */
export function useCentres(): CentresState {
  const [state, setState] = useState<CentresState>({ fc: null, centres: [], byId: new Map(), error: false });
  useEffect(() => {
    let live = true;
    cache ??= loadCentres().catch((e) => {
      cache = null;
      throw e;
    });
    cache
      .then(({ fc, centres }) => {
        if (live) setState({ fc, centres, byId: new Map(centres.map((c) => [c.id, c])), error: false });
      })
      .catch(() => live && setState((s) => ({ ...s, error: true })));
    return () => {
      live = false;
    };
  }, []);
  return state;
}
