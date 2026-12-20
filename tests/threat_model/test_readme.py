"""The count table in threat-model/README.md must agree with the files it describes."""

import json
import re

from tools.hypotheses import load_hypotheses

from ._loader import MODEL_DIR


def _count_table() -> dict[str, str]:
    text = (MODEL_DIR / "README.md").read_text(encoding="utf-8")
    table = text.split("| Item | Count |", 1)[1].split("\n\n", 1)[0]
    rows = {}
    for line in table.splitlines()[2:]:
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        rows[cells[0]] = cells[1]
    return rows


def test_readme_counts_match_committed_files():
    model = json.loads((MODEL_DIR / "out" / "model.json").read_text(encoding="utf-8"))
    findings = json.loads((MODEL_DIR / "out" / "findings.json").read_text(encoding="utf-8"))
    extra = json.loads((MODEL_DIR / "threats-extra.json").read_text(encoding="utf-8"))
    hyps = load_hypotheses(MODEL_DIR / "hypotheses.yaml")
    rs = sorted(t["SID"] for t in extra)
    expected = {
        "Elements (actors, processes, servers, data stores)": str(len(model["elements"])),
        "Data flows": str(len(model["dataflows"])),
        "Boundaries in the diagram": str(len(model["boundaries"])),
        "Threats emitted by pytm": str(len(findings)),
        "Project threats": f"{len(extra)} ({rs[0]} to {rs[-1]})",
        "Security hypotheses": f"{len(hyps)} ({hyps[0].id} to {hyps[-1].id})",
    }
    assert _count_table() == expected


def test_readme_names_the_full_rs_range():
    text = (MODEL_DIR / "README.md").read_text(encoding="utf-8")
    extra = json.loads((MODEL_DIR / "threats-extra.json").read_text(encoding="utf-8"))
    last = max(t["SID"] for t in extra)
    named = set(re.findall(r"`RS01` to `(RS[0-9]{2})`", text))
    assert named == {last}
