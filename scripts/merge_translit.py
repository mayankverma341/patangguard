"""Merge English names from a frontier model into data/name_translit.json, then refresh centres.geojson.

Save each model reply as data/translit/out-<n>.json (a JSON object {"<gujarati>": "<english>"}), then:

    uv run scripts/merge_translit.py
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIR = ROOT / "data" / "translit"
CACHE = ROOT / "data" / "name_translit.json"
GUJARATI = re.compile(r"[\u0A80-\u0AFF]")


def main() -> None:
    expected: set[str] = set()
    for part in sorted(DIR.glob("part-*.json")):
        expected.update(json.loads(part.read_text(encoding="utf-8")))
    cache: dict[str, str] = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}

    problems: list[str] = []
    added = 0
    for out in sorted(DIR.glob("out-*.json")):
        text = out.read_text(encoding="utf-8").strip()
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)  # tolerate pasted code fences
        try:
            data = json.loads(text)
        except json.JSONDecodeError as e:
            problems.append(f"{out.name}: not valid JSON ({e})")
            continue
        if not isinstance(data, dict):
            problems.append(f"{out.name}: expected a JSON object")
            continue
        for gu, en in data.items():
            if gu not in expected:
                problems.append(f"{out.name}: unknown name {gu!r} (changed by the model?)")
            elif not isinstance(en, str) or not en.strip():
                problems.append(f"{out.name}: empty English for {gu!r}")
            elif GUJARATI.search(en):
                problems.append(f"{out.name}: English still has Gujarati letters for {gu!r}")
            else:
                cache[gu] = " ".join(en.split())
                added += 1

    CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    missing = sorted(expected - set(cache))
    print(f"Merged {added} names. Cache has {len(cache)}. Still missing: {len(missing)}.")
    for p in problems:
        print("  !", p)
    if missing:
        (DIR / "missing.json").write_text(
            json.dumps(missing, ensure_ascii=False, indent=0) + "\n", encoding="utf-8"
        )
        print(
            f"  Missing names written to {DIR / 'missing.json'}; send that file to the model as another part."
        )

    # clean_centres.py reads the cache and fills nameEn.
    subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "clean_centres.py")], check=True, stdout=subprocess.DEVNULL
    )
    print("Refreshed data/centres.geojson.")


if __name__ == "__main__":
    main()
