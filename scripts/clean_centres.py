"""Clean the Karuna Abhiyan bird care centre sheet into map data.

Inputs
  data/raw/bird_care_centers.csv        public `For_map` sheet export (last season)
  data/gujarat_districts.geojson        from scripts/fetch_districts.py
  data/private/karuna_directory.csv     optional, git-ignored; only NGO names are used

Outputs (committed)
  data/centres.geojson                  one point per centre
  data/orgs.json                        organization picker list
  data/centres_report.md                counts for every cleaning step

    uv run scripts/clean_centres.py
"""

from __future__ import annotations

import csv
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RAW = DATA / "raw" / "bird_care_centers.csv"
DISTRICTS = DATA / "gujarat_districts.geojson"
DIRECTORY = DATA / "private" / "karuna_directory.csv"
TRANSLIT = DATA / "name_translit.json"  # written by scripts/transliterate_names.py
GUJARATI = re.compile(r"[\u0A80-\u0AFF]")

# Source `Type` label -> (kind, owner)
TYPE_MAP = {
    "સારવાર કેન્દ્ર ( Animal husbandary )": ("treatment", "AH"),
    "સારવાર કેન્દ્ર ( NGO / Private )": ("treatment", "NGO"),
    "સારવાર કેન્દ્ર ( Forest )": ("treatment", "Forest"),
    "Collection સેંટર (NGO/ Private)": ("collection", "NGO"),
    "Collection સેંટર (Forest)": ("collection", "Forest"),
    "Collection સેંટર (Animal Husbandary)": ("collection", "AH"),
    "કંટ્રોલ રૂમ": ("control_room", None),
}
VETS_COL = "વેટરીનરી ડોકટરો ની સંખ્યા "
STAFF_COL = "અન્ય માનવ બલ "
PHONE_COLS = ("Contact numbers", "Contact number 2", "Contact number 3")
GUJARAT_BBOX = (68.0, 20.0, 74.6, 24.8)
# A point up to ~3 km outside a simplified coastline still gets the nearest district.
NEAREST_MAX_DEG = 0.03


def to_float(v: str) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def to_int(v: str) -> int:
    """Blank or non-numeric counts as 0: a vet that isn't listed can't be assumed."""
    f = to_float(v.strip())
    return int(f) if f and f > 0 else 0


def normalise_phone(v: str) -> str | None:
    d = re.sub(r"\D", "", v)
    if len(d) == 12 and d.startswith("91"):
        d = d[2:]
    if len(d) == 10 and d[0] in "6789":
        return d  # mobile
    if len(d) == 11 and d.startswith(("1800", "0")):
        return d  # toll-free or landline with STD code
    return None


def title(v: str) -> str:
    return " ".join(w.capitalize() for w in v.strip().split())


def centre_id(name: str, kind: str, lat: float, lng: float) -> str:
    key = f"{name}|{kind}|{lat:.5f}|{lng:.5f}"
    return "c_" + hashlib.sha1(key.encode("utf-8")).hexdigest()[:10]


def load_districts() -> tuple[STRtree, list, list[str]]:
    gj = json.loads(DISTRICTS.read_text(encoding="utf-8"))
    geoms = [shape(f["geometry"]) for f in gj["features"]]
    names = [f["properties"]["district"] for f in gj["features"]]
    return STRtree(geoms), geoms, names


def main() -> None:
    rows = list(csv.DictReader(RAW.open(encoding="utf-8-sig")))
    report: list[tuple[str, int]] = [("Rows in source sheet", len(rows))]
    tree, geoms, dnames = load_districts()

    dropped = Counter()
    bad_phones = 0
    kept: dict[tuple, dict] = {}

    for i, r in enumerate(rows, start=2):  # row 1 is the header
        lat, lng = to_float(r["Latitude"]), to_float(r["Longitude"])
        if lat is None or lng is None:
            dropped["no coordinate pair"] += 1
            continue
        if lat == lng:
            dropped["latitude typed in both columns"] += 1
            continue
        if not (GUJARAT_BBOX[1] <= lat <= GUJARAT_BBOX[3] and GUJARAT_BBOX[0] <= lng <= GUJARAT_BBOX[2]):
            dropped["outside Gujarat"] += 1
            continue
        t = r["Type"].strip()
        if t not in TYPE_MAP:
            dropped["blank or unknown type"] += 1
            continue
        kind, owner = TYPE_MAP[t]

        phones = []
        for col in PHONE_COLS:
            raw = r[col].strip()
            if not raw:
                continue
            p = normalise_phone(raw)
            if p:
                phones.append(p)
            elif raw != "0":
                bad_phones += 1

        name = r["Name"].strip()
        key = (round(lat, 5), round(lng, 5), name, kind, owner)
        if key in kept:
            dropped["duplicate (same coordinate, name and type)"] += 1
            existing = kept[key]
            for p in phones:
                if p not in existing["phones"]:
                    existing["phones"].append(p)
            existing["vets"] = max(existing["vets"], to_int(r[VETS_COL]))
            existing["sourceRows"].append(i)
            continue

        pt = Point(lng, lat)
        district = None
        for idx in tree.query(pt, predicate="intersects"):
            district = dnames[int(idx)]
            break
        if district is None:
            idx = int(tree.nearest(pt))
            if geoms[idx].distance(pt) <= NEAREST_MAX_DEG:
                district = dnames[idx]
        if district is None:
            dropped["coordinate outside every district (e.g. in the sea)"] += 1
            continue

        kept[key] = {
            "lat": lat,
            "lng": lng,
            "id": centre_id(name, kind, lat, lng),
            "kind": kind,
            "owner": owner,
            "nameGu": name or None,
            "nameEn": None,  # filled by scripts/transliterate_names.py (Nova Lite)
            "taluka": title(r["Taulka"]) or None,
            "district": district,
            "contactPerson": r["Contact person"].strip() or None,
            "phones": phones,
            "vets": to_int(r[VETS_COL]),
            "otherStaff": to_int(r[STAFF_COL]),
            "sourceRows": [i],
        }

    for reason, n in dropped.items():
        report.append((f"Dropped: {reason}", -n))
    centres = list(kept.values())
    report.append(("Centres kept", len(centres)))

    translit = json.loads(TRANSLIT.read_text(encoding="utf-8")) if TRANSLIT.exists() else {}
    features = []
    for c in sorted(centres, key=lambda c: (c["district"] or "~", c["taluka"] or "", c["id"])):
        lat, lng = c.pop("lat"), c.pop("lng")
        c["whatsapp"] = [p for p in c["phones"] if len(p) == 10]
        if c["nameGu"] and not GUJARATI.search(c["nameGu"]):
            c["nameEn"] = c["nameGu"]
        else:
            c["nameEn"] = translit.get(c["nameGu"])
        features.append(
            {
                "type": "Feature",
                "id": c["id"],
                "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]},
                "properties": c,
            }
        )
    out = {
        "type": "FeatureCollection",
        "attribution": "Karuna Abhiyan bird care centres (Gujarat Forest Department), previous season",
        "features": features,
    }
    (DATA / "centres.geojson").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")

    # Organization picker: NGO names from the private directory + Forest offices from the centres.
    # Without the private directory (e.g. on a fresh clone), reuse the NGO names already in orgs.json.
    orgs: dict[str, dict] = {}
    if DIRECTORY.exists():
        for r in csv.DictReader(DIRECTORY.open(encoding="utf-8-sig")):
            if r["Category"] == "NGO" and r["Name"].strip():
                n = " ".join(r["Name"].split())
                orgs.setdefault(n.lower(), {"name": n, "type": "NGO", "district": r["District"]})
    elif (DATA / "orgs.json").exists():
        for o in json.loads((DATA / "orgs.json").read_text(encoding="utf-8")):
            if o["type"] == "NGO":
                orgs.setdefault(o["name"].lower(), o)
    n_ngo = len(orgs)
    for f in features:
        p = f["properties"]
        if p["owner"] == "Forest" and p["nameGu"]:
            n = " ".join(p["nameGu"].split())
            orgs.setdefault(n.lower(), {"name": n, "type": "Forest", "district": p["district"]})
    org_list = sorted(orgs.values(), key=lambda o: (o["type"], o["district"] or "", o["name"]))
    (DATA / "orgs.json").write_text(json.dumps(org_list, ensure_ascii=False, indent=1), encoding="utf-8")

    by_kind = Counter()
    for f in features:
        p = f["properties"]
        k = p["kind"]
        if k == "treatment":
            k += " (vet listed)" if p["vets"] > 0 else " (no vet listed)"
        by_kind[k] += 1
    by_district = Counter(f["properties"]["district"] or "(none)" for f in features)

    lines = ["# Centre cleaning report", "", "Generated by `scripts/clean_centres.py`.", ""]
    lines += ["| Step | Rows |", "|---|---:|"] + [f"| {a} | {b} |" for a, b in report]
    lines += ["", f"Phone values dropped as invalid (wrong length): {bad_phones}", ""]
    lines += ["## Centres by kind", "", "| Kind | Count |", "|---|---:|"]
    lines += [f"| {k} | {v} |" for k, v in sorted(by_kind.items())]
    lines += [
        "",
        f"## Centres by district ({len(by_district)} districts)",
        "",
        "| District | Count |",
        "|---|---:|",
    ]
    lines += [f"| {k} | {v} |" for k, v in sorted(by_district.items())]
    missing = sorted(set(dnames) - set(by_district))
    lines += ["", f"Districts with no centres in the source sheet: {', '.join(missing) or 'none'}"]
    lines += [
        "",
        "## Organization list",
        "",
        f"- NGOs from the directory: {n_ngo}",
        f"- Forest offices from the centres: {len(org_list) - n_ngo}",
        f"- Total: {len(org_list)}",
        "",
    ]
    (DATA / "centres_report.md").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
