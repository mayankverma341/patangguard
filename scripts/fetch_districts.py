"""Download Gujarat's 33 district boundaries from geoBoundaries (ODbL 1.0).

Writes data/gujarat_districts.geojson. Run once; the output is committed.

    uv run scripts/fetch_districts.py
"""

from __future__ import annotations

import json
import urllib.request
from pathlib import Path

API = "https://www.geoboundaries.org/api/current/gbOpen/IND/ADM2/"
OUT = Path(__file__).resolve().parent.parent / "data" / "gujarat_districts.geojson"

# geoBoundaries spelling -> spelling used by the Karuna Abhiyan sources.
GUJARAT = {
    "Ahmadabad": "Ahmedabad",
    "Amreli": "Amreli",
    "Anand": "Anand",
    "Aravali": "Arvalli",
    "Banas Kantha": "Banaskantha",
    "Batod": "Botad",
    "Bharuch": "Bharuch",
    "Bhavnagar": "Bhavnagar",
    "Chhota Udaipur": "Chhota Udepur",
    "Devbhumi Dwarka": "Devbhumi Dwarka",
    "Dohad": "Dahod",
    "Gandhinagar": "Gandhinagar",
    "Gir Somnath": "Gir Somnath",
    "Jamnagar": "Jamnagar",
    "Junagadh": "Junagadh",
    "Kachchh": "Kachchh",
    "Kheda": "Kheda",
    "Mahesana": "Mahesana",
    "Mahisagar": "Mahisagar",
    "Morbi": "Morbi",
    "Narmada": "Narmada",
    "Navsari": "Navsari",
    "Panch Mahals": "Panchmahal",
    "Patan": "Patan",
    "Porbandar": "Porbandar",
    "Rajkot": "Rajkot",
    "Sabar Kantha": "Sabarkantha",
    "Surat": "Surat",
    "Surendranagar": "Surendranagar",
    "Tapi": "Tapi",
    "The Dangs": "Dang",
    "Vadodara": "Vadodara",
    "Valsad": "Valsad",
}

# Gujarat's bounding box, used to skip districts of the same name elsewhere in India.
BBOX = (68.0, 20.0, 74.6, 24.8)


def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "PatangGuard-build/0.1"})
    with urllib.request.urlopen(req, timeout=180) as resp:
        return resp.read()


def _centre(geom: dict) -> tuple[float, float]:
    xs: list[float] = []
    ys: list[float] = []

    def walk(c: list) -> None:
        if isinstance(c[0], (int, float)):
            xs.append(c[0])
            ys.append(c[1])
        else:
            for part in c:
                walk(part)

    walk(geom["coordinates"])
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2


def main() -> None:
    meta = json.loads(_get(API))
    src = json.loads(_get(meta["simplifiedGeometryGeoJSON"]))
    features = []
    for f in src["features"]:
        name = f["properties"]["shapeName"]
        if name not in GUJARAT:
            continue
        x, y = _centre(f["geometry"])
        if not (BBOX[0] <= x <= BBOX[2] and BBOX[1] <= y <= BBOX[3]):
            continue
        features.append(
            {
                "type": "Feature",
                "properties": {"district": GUJARAT[name], "sourceName": name},
                "geometry": f["geometry"],
            }
        )
    found = {f["properties"]["district"] for f in features}
    missing = set(GUJARAT.values()) - found
    if missing:
        raise SystemExit(f"Missing districts: {sorted(missing)}")
    out = {
        "type": "FeatureCollection",
        "attribution": (
            f"geoBoundaries gbOpen IND ADM2 ({meta['boundaryYearRepresented']}), "
            f"source {meta['boundarySource']}, licence {meta['boundaryLicense']}"
        ),
        "features": sorted(features, key=lambda f: f["properties"]["district"]),
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(features)} districts to {OUT}")


if __name__ == "__main__":
    main()
