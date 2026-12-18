"""Add English (Latin-script) names to data/centres.geojson using Amazon Bedrock Nova Lite.

Results are cached in data/name_translit.json, so a rerun only sends new names.
clean_centres.py reads the same cache, so re-cleaning keeps the English names.

Needs AWS credentials with bedrock:InvokeModel on the Nova Lite inference profile.

    AWS_REGION=ap-south-1 uv run scripts/transliterate_names.py
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import boto3

ROOT = Path(__file__).resolve().parent.parent
CENTRES = ROOT / "data" / "centres.geojson"
CACHE = ROOT / "data" / "name_translit.json"
MODEL = os.environ.get("NOVA_MODEL_ID", "apac.amazon.nova-lite-v1:0")
BATCH = 40
GUJARATI = re.compile(r"[\u0A80-\u0AFF]")

PROMPT = """Transliterate each Gujarati place or organization name into simple English (Latin script)
as a Gujarati speaker would write it on a signboard, e.g. "જીવન વાડી ચાર રસ્તા" -> "Jivan Vadi Char Rasta".
Keep English words that are already English. Do not translate meanings, do not add words.
Return ONLY a JSON array of strings, the same length and order as the input.

Input:
{names}"""


def main() -> None:
    gj = json.loads(CENTRES.read_text(encoding="utf-8"))
    cache: dict[str, str] = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    todo = sorted(
        {
            f["properties"]["nameGu"]
            for f in gj["features"]
            if f["properties"]["nameGu"]
            and GUJARATI.search(f["properties"]["nameGu"])
            and f["properties"]["nameGu"] not in cache
        }
    )
    print(f"{len(todo)} names to transliterate, {len(cache)} cached")
    client = boto3.client("bedrock-runtime")
    for i in range(0, len(todo), BATCH):
        chunk = todo[i : i + BATCH]
        resp = client.converse(
            modelId=MODEL,
            messages=[
                {
                    "role": "user",
                    "content": [{"text": PROMPT.format(names=json.dumps(chunk, ensure_ascii=False))}],
                }
            ],
            inferenceConfig={"temperature": 0, "maxTokens": 4000},
        )
        text = resp["output"]["message"]["content"][0]["text"]
        match = re.search(r"\[.*\]", text, re.DOTALL)
        out = json.loads(match.group(0)) if match else []
        if len(out) != len(chunk):
            print(f"Batch {i // BATCH}: got {len(out)} names for {len(chunk)}, skipped")
            continue
        cache.update(dict(zip(chunk, (s.strip() for s in out))))
        CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
        print(f"Batch {i // BATCH + 1}: ok")

    for f in gj["features"]:
        p = f["properties"]
        name = p["nameGu"]
        if name and not GUJARATI.search(name):
            p["nameEn"] = name
        elif name in cache:
            p["nameEn"] = cache[name]
    CENTRES.write_text(json.dumps(gj, ensure_ascii=False, indent=1), encoding="utf-8")
    missing = sum(1 for f in gj["features"] if f["properties"]["nameGu"] and not f["properties"]["nameEn"])
    print(f"Done. Centres still without an English name: {missing}")


if __name__ == "__main__":
    main()
