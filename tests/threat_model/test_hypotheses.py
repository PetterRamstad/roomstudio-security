"""The hypothesis register: spec section 4.4 as data, linked to modelled threats."""

import re
from pathlib import Path

import pytest

from tools.hypotheses import Hypothesis, HypothesisError, load_hypotheses, validate

REGISTER = Path(__file__).resolve().parents[2] / "threat-model" / "hypotheses.yaml"

VALID = """\
- id: H-01
  title: Example
  priority: high
  stride: [S]
  elements: [RoomStudio API]
  threats:
    - [RoomStudio API, AA01]
  asvs: [V8]
  api: [API2]
  status: untested
  rationale: Because.
"""


@pytest.fixture(scope="module")
def register():
    return load_hypotheses(REGISTER)


def write(tmp_path, text, newline="\n"):
    path = tmp_path / "h.yaml"
    path.write_bytes(text.replace("\n", newline).encode("utf-8"))
    return path


def test_register_has_h01_to_h20(register):
    assert [h.id for h in register] == [f"H-{i:02d}" for i in range(1, 21)]


def test_priorities_match_spec(register):
    expected = {"H-01": "critical", **{f"H-0{i}": "high" for i in range(2, 7)}}
    expected |= {h: "medium" for h in ["H-07", "H-08", "H-09", "H-10", "H-11", "H-12", "H-13", "H-14", "H-16", "H-17", "H-18"]}
    expected |= {"H-15": "low", "H-19": "low", "H-20": "low"}
    assert {h.id: h.priority for h in register} == expected


def test_every_hypothesis_links_a_threat(register):
    assert all(h.threats for h in register)


def test_every_link_exists_in_findings(register, findings_json):
    emitted = {(f["target"], f["sid"]) for f in findings_json}
    assert [p for h in register for p in h.threats if p not in emitted] == []


def test_every_element_exists_in_model(register, model_json):
    names = {e["name"] for e in model_json["elements"]} | {f["name"] for f in model_json["dataflows"]}
    assert [e for h in register for e in h.elements if e not in names] == []


def test_register_validates_clean(register, model_json, findings_json):
    assert validate(register, model_json, findings_json) == []


def test_all_start_untested(register):
    assert {h.status for h in register} == {"untested"}


def test_stride_letters_agree_with_linked_threats(register, findings_json):
    by_pair = {(f["target"], f["sid"]): f["stride"] for f in findings_json}
    for h in register:
        assert {by_pair[p] for p in h.threats} & set(h.stride), h.id


def test_project_threats_are_all_referenced(register, findings_json):
    used = {sid for h in register for _, sid in h.threats}
    rs = {f["sid"] for f in findings_json if re.fullmatch(r"RS[0-9]{2}", f["sid"])}
    assert rs and rs <= used


def test_validate_reports_unknown_sid(register, model_json, findings_json):
    bad = Hypothesis(**{**register[0].__dict__, "threats": (("RoomStudio API", "ZZ99"),)})
    problems = validate([bad], model_json, findings_json)
    assert any("ZZ99" in p and "H-01" in p for p in problems)


def test_validate_reports_unknown_element(register, model_json, findings_json):
    bad = Hypothesis(**{**register[0].__dict__, "elements": ("No such element",)})
    assert any("No such element" in p for p in validate([bad], model_json, findings_json))


def test_rejects_bad_stride_letter(tmp_path):
    with pytest.raises(HypothesisError):
        load_hypotheses(write(tmp_path, VALID.replace("[S]", "[X]")))


def test_rejects_duplicate_id(tmp_path):
    with pytest.raises(HypothesisError):
        load_hypotheses(write(tmp_path, VALID + VALID))


def test_rejects_unknown_priority_and_status(tmp_path):
    with pytest.raises(HypothesisError):
        load_hypotheses(write(tmp_path, VALID.replace("high", "urgent")))
    with pytest.raises(HypothesisError):
        load_hypotheses(write(tmp_path, VALID.replace("untested", "done")))


def test_rejects_missing_field(tmp_path):
    with pytest.raises(HypothesisError):
        load_hypotheses(write(tmp_path, VALID.replace("  rationale: Because.\n", "")))


def test_rejects_malformed_threat_pair(tmp_path):
    with pytest.raises(HypothesisError):
        load_hypotheses(write(tmp_path, VALID.replace("[RoomStudio API, AA01]", "[AA01]")))


def test_crlf_and_bom_register_loads(tmp_path):
    path = write(tmp_path, "\ufeff" + VALID, newline="\r\n")
    (hyp,) = load_hypotheses(path)
    assert hyp.id == "H-01" and hyp.threats == (("RoomStudio API", "AA01"),)
    assert hyp.rationale == "Because."
