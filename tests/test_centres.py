"""Checks on the committed map data. Run with: uv run --group dev pytest"""

import json
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
CENTRES = json.loads((ROOT / "data" / "centres.geojson").read_text(encoding="utf-8"))
SCHEMA = json.loads((ROOT / "contracts" / "centre.schema.json").read_text(encoding="utf-8"))


def test_every_centre_matches_schema():
    validator = Draft202012Validator(SCHEMA)
    errors = [(f["id"], e.message) for f in CENTRES["features"] for e in validator.iter_errors(f)]
    assert errors == []


def test_ids_are_unique():
    ids = [f["id"] for f in CENTRES["features"]]
    assert len(ids) == len(set(ids))


def test_red_cases_have_somewhere_to_go():
    vet_centres = [
        f
        for f in CENTRES["features"]
        if f["properties"]["kind"] == "treatment" and f["properties"]["vets"] > 0
    ]
    assert len(vet_centres) > 300


def test_no_private_directory_fields_leak():
    orgs = json.loads((ROOT / "data" / "orgs.json").read_text(encoding="utf-8"))
    assert all(set(o) == {"name", "type", "district"} for o in orgs)


def test_every_named_centre_has_an_english_name():
    missing = [
        f["id"] for f in CENTRES["features"] if f["properties"]["nameGu"] and not f["properties"]["nameEn"]
    ]
    assert missing == []
