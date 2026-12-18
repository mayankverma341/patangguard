"""Add English (Latin-script) names to data/centres.geojson.

Provider is picked with AI_PROVIDER (same setting as the worker):
  gemini  (default) Gemini API; key read from Secrets Manager (GEMINI_API_KEY_SECRET_ARN)
          or from GEMINI_API_KEY for local runs
  bedrock Amazon Bedrock Nova Lite (blocked on this account for now)

Results are cached in data/name_translit.json, so a rerun only sends new names.
clean_centres.py reads the same cache, so re-cleaning keeps the English names.

PowerShell:
    $env:AWS_REGION = "ap-south-1"
    $env:GEMINI_API_KEY_SECRET_ARN = "arn:aws:secretsmanager:ap-south-1:...:secret:patangguard/dev/gemini-api-key-..."
    uv run scripts/transliterate_names.py
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CENTRES = ROOT / "data" / "centres.geojson"
CACHE = ROOT / "data" / "name_translit.json"
PROVIDER = os.environ.get("AI_PROVIDER", "gemini").lower()
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
BEDROCK_MODEL = os.environ.get("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0")
BATCH = 40
GUJARATI = re.compile(r"[\u0A80-\u0AFF]")

PROMPT = """Transliterate each Gujarati place or organization name into simple English (Latin script), the way a
Gujarati speaker would write it on a signboard, e.g. "જીવન વાડી ચાર રસ્તા" -> "Jivan Vadi Char Rasta".
Keep words that are already English. Do not translate meanings and do not add words.
Return ONLY a JSON array of strings with the same length and order as the input.

Input:
{names}"""


def gemini_key() -> str:
    if os.environ.get("GEMINI_API_KEY"):
        return os.environ["GEMINI_API_KEY"]
    arn = os.environ.get("GEMINI_API_KEY_SECRET_ARN")
    if not arn:
        sys.exit("Set GEMINI_API_KEY_SECRET_ARN (or GEMINI_API_KEY for a local run).")
    import boto3

    return boto3.client("secretsmanager").get_secret_value(SecretId=arn)["SecretString"].strip()


def call_gemini(key: str, prompt: str) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    body = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"content-type": "application/json", "x-goog-api-key": key},
        method="POST",
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read())
            return "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 503) and attempt < 3:
                wait = 2 ** (attempt + 2)
                print(f"  HTTP {e.code}, retrying in {wait}s")
                time.sleep(wait)
                continue
            if e.code == 404:
                sys.exit(f"Model {GEMINI_MODEL} not found. Set GEMINI_MODEL to a model your key can use.")
            raise SystemExit(f"Gemini returned HTTP {e.code}") from None
    raise SystemExit("Gemini kept failing")


def call_bedrock(prompt: str) -> str:
    import boto3

    resp = boto3.client("bedrock-runtime").converse(
        modelId=BEDROCK_MODEL,
        messages=[{"role": "user", "content": [{"text": prompt}]}],
        inferenceConfig={"temperature": 0, "maxTokens": 4000},
    )
    return resp["output"]["message"]["content"][0]["text"]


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
    print(f"Provider: {PROVIDER}. {len(todo)} names to transliterate, {len(cache)} cached.")
    if PROVIDER == "gemini":
        key = gemini_key()
        call = lambda p: call_gemini(key, p)
    elif PROVIDER == "bedrock":
        call = call_bedrock
    else:
        sys.exit("AI_PROVIDER must be gemini or bedrock for this script.")

    for i in range(0, len(todo), BATCH):
        chunk = todo[i : i + BATCH]
        text = call(PROMPT.format(names=json.dumps(chunk, ensure_ascii=False)))
        match = re.search(r"\[.*\]", text, re.DOTALL)
        try:
            out = json.loads(match.group(0)) if match else []
        except json.JSONDecodeError:
            out = []
        if len(out) != len(chunk) or not all(isinstance(s, str) for s in out):
            print(f"Batch {i // BATCH + 1}: got {len(out)} names for {len(chunk)}, skipped (rerun to retry)")
            continue
        cache.update(dict(zip(chunk, (s.strip() for s in out))))
        CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
        print(f"Batch {i // BATCH + 1}/{(len(todo) + BATCH - 1) // BATCH}: ok")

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
