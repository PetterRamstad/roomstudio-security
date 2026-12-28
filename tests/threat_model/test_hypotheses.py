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


# Spec section 4.4, "Maps to" column: (API Top 10 2023, ASVS 5.0 chapters, other mappings).
SPEC_MAPPINGS = {
    "H-01": (["API2", "API8"], ["V8", "V13"], []),
    "H-02": (["API2"], ["V6", "V16"], []),
    "H-03": (["API1"], ["V8"], []),
    "H-04": (["API4"], ["V4"], []),
    "H-05": (["API4"], ["V5"], []),
    "H-06": (["API4", "API6"], ["V2"], []),
    "H-07": ([], ["V3", "V13"], []),
    "H-08": ([], ["V14", "V5"], []),
    "H-09": (["API8"], ["V13", "V16"], []),
    "H-10": ([], ["V3"], []),
    "H-11": ([], ["V5"], []),
    "H-12": (["API10"], ["V4"], []),
    "H-13": (["API5"], [], ["ASI02:2026 Tool Misuse and Exploitation"]),
    "H-14": ([], ["V1"], []),
    "H-15": (["API1"], ["V5"], []),
    "H-16": ([], ["V15"], []),
    "H-17": (["API8"], ["V13"], []),
    "H-18": ([], ["V16"], []),
    "H-19": ([], [], ["OpenSSF Scorecard: Pinned-Dependencies"]),
    "H-20": (["API8"], ["V1"], []),
}


def test_mappings_match_spec(register):
    actual = {h.id: (list(h.api), list(h.asvs), list(h.other)) for h in register}
    assert actual == SPEC_MAPPINGS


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


def test_validate_reports_hypothesis_without_threats(register, model_json, findings_json):
    bad = Hypothesis(**{**register[0].__dict__, "threats": ()})
    assert validate([bad], model_json, findings_json) == ["H-01: links no threat"]


def test_validate_reports_threat_target_missing_from_elements(register, model_json, findings_json):
    bad = Hypothesis(**{**register[0].__dict__, "elements": ("Tailscale Serve",)})
    problems = validate([bad], model_json, findings_json)
    assert "H-01: threat target 'RoomStudio API' is missing from its elements list" in problems


def test_other_mappings_are_optional_and_load(tmp_path):
    (plain,) = load_hypotheses(write(tmp_path, VALID))
    assert plain.other == ()
    (mapped,) = load_hypotheses(write(tmp_path, VALID + "  other: [ASI02, Scorecard]\n"))
    assert mapped.other == ("ASI02", "Scorecard")


def test_rejects_other_that_is_not_a_list_of_strings(tmp_path):
    for bad in ("  other: ASI02\n", "  other: [1]\n", "  other: ['']\n"):
        with pytest.raises(HypothesisError):
            load_hypotheses(write(tmp_path, VALID + bad))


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


@pytest.mark.parametrize("status", ["untested", "under-review", "confirmed", "refuted"])
def test_accepts_each_status(tmp_path, status):
    """under-review is for a confirmed hypothesis whose finding is still withheld (spec section 9)."""
    [h] = load_hypotheses(write(tmp_path, VALID.replace("untested", status)))
    assert h.status == status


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
