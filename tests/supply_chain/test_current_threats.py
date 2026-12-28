"""Everything the Current threats page points at must exist in this repository."""

import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
PAGE_DATA = (ROOT / "site" / "src" / "currentThreats.ts").read_text(encoding="utf-8")


def test_evidence_files_exist():
    paths = re.findall(r"evidence: '([^']+)'", PAGE_DATA)
    assert paths
    assert [p for p in paths if not (ROOT / p).is_file()] == []


def test_hypotheses_exist():
    named = set(re.findall(r"'(H-\d{2})'", PAGE_DATA))
    data = yaml.safe_load((ROOT / "threat-model" / "hypotheses.yaml").read_text(encoding="utf-8"))
    entries = data["hypotheses"] if isinstance(data, dict) else data
    assert named
    assert named <= {h["id"] for h in entries}


def test_research_notes_exist_for_the_review_date():
    reviewed = re.search(r"REVIEWED = '([\d-]+)'", PAGE_DATA).group(1)
    assert (ROOT / "docs" / "research" / f"{reviewed}-threat-landscape.md").is_file()
