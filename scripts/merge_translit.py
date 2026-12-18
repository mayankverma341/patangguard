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
LINE = re.compile(r'^"(.*)":\s*"(.*)",?$')


def norm(s: str) -> str:
    """Key comparison that ignores what chat copy-paste tends to change: quotes, joiners, extra spaces."""
    s = s.replace("\u200d", "").replace("\u200c", "").replace('"', "")
    return " ".join(s.split())


def parse_reply(text: str) -> dict[str, str]:
    """Strict JSON first; chat replies often have unescaped quotes inside keys, so fall back to one pair per line."""
    try:
        data = json.loads(text)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass
    pairs: dict[str, str] = {}
    for line in text.splitlines():
        m = LINE.match(line.strip())
        if m:
            key = m.group(1).replace("\\n", "\n").replace('\\"', '"')
            pairs[key] = m.group(2).replace('\\"', '"')
    return pairs


def main() -> None:
    expected: set[str] = set()
    for part in sorted(DIR.glob("part-*.json")):
        expected.update(json.loads(part.read_text(encoding="utf-8")))
    cache: dict[str, str] = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}

    problems: list[str] = []
    added = 0
    by_norm: dict[str, list[str]] = {}
    for name in expected:
        by_norm.setdefault(norm(name), []).append(name)

    for out in sorted(DIR.glob("out-*.json")):
        text = out.read_text(encoding="utf-8").strip()
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)  # tolerate pasted code fences
        data = parse_reply(text)
        if not data:
            problems.append(f"{out.name}: no name pairs found")
            continue
        for gu, en in data.items():
            targets = [gu] if gu in expected else by_norm.get(norm(gu), [])
            if not targets:
                problems.append(f"{out.name}: unknown name {gu!r} (changed by the model?)")
            elif not isinstance(en, str) or not en.strip():
                problems.append(f"{out.name}: empty English for {gu!r}")
            elif GUJARATI.search(en):
                problems.append(f"{out.name}: English still has Gujarati letters for {gu!r}")
            else:
                for t in targets:
                    cache[t] = " ".join(en.split())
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
