"""Hypothesis register: load and validate threat-model/hypotheses.yaml.

Each hypothesis (H-01 .. H-20, from design spec section 4.4) is linked to the
threats the model emits, as ``(element name, SID)`` pairs that must appear in
``findings.json``. Phase 3 exploit tests move ``status`` from ``untested`` to
``confirmed`` or ``refuted``. A hypothesis whose finding is withheld uses
``under-review`` instead of ``confirmed`` until the finding is published. The optional ``other`` field holds mappings
outside OWASP API and ASVS, such as the OWASP Top 10 for Agentic Applications
or an OpenSSF Scorecard check.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import yaml

PRIORITIES = ("critical", "high", "medium", "low")
# under-review: a test has confirmed the hypothesis, but its finding is still withheld
# (design spec section 9). "confirmed" would announce a live, unfixed weakness in a public
# file, so the hypothesis stays under review until the finding is published in full.
STATUSES = ("untested", "under-review", "confirmed", "refuted")
STRIDE_LETTERS = frozenset("STRIDE")
# Use with .fullmatch(): "$" with .match() would accept a trailing newline.
ID_RE = re.compile(r"H-[0-9]{2}")
SID_RE = re.compile(r"[A-Z]{2,3}[0-9]{2}")
_REQUIRED = ("id", "title", "priority", "stride", "elements", "threats", "status", "rationale")


class HypothesisError(ValueError):
    """The register file is malformed or breaks a register rule."""


@dataclass(frozen=True)
class Hypothesis:
    id: str
    title: str
    priority: str
    stride: tuple[str, ...]
    elements: tuple[str, ...]
    threats: tuple[tuple[str, str], ...]
    asvs: tuple[str, ...]
    api: tuple[str, ...]
    status: str
    rationale: str
    other: tuple[str, ...] = ()


def _strings(hid: str, key: str, value: object) -> tuple[str, ...]:
    if value is None:
        return ()
    if not isinstance(value, list) or not all(isinstance(v, str) and v for v in value):
        raise HypothesisError(f"{hid}: {key} must be a list of non-empty strings")
    return tuple(value)


def _parse(entry: object, index: int) -> Hypothesis:
    if not isinstance(entry, dict):
        raise HypothesisError(f"entry {index}: must be a mapping")
    hid = entry.get("id")
    if not isinstance(hid, str) or not ID_RE.fullmatch(hid):
        raise HypothesisError(f"entry {index}: id {hid!r} must look like H-01")
    missing = [k for k in _REQUIRED if k not in entry]
    if missing:
        raise HypothesisError(f"{hid}: missing field(s) {', '.join(missing)}")
    for key in ("title", "rationale"):
        if not isinstance(entry[key], str) or not entry[key].strip():
            raise HypothesisError(f"{hid}: {key} must be non-empty text")
    if entry["priority"] not in PRIORITIES:
        raise HypothesisError(f"{hid}: priority {entry['priority']!r} not in {PRIORITIES}")
    if entry["status"] not in STATUSES:
        raise HypothesisError(f"{hid}: status {entry['status']!r} not in {STATUSES}")
    stride = _strings(hid, "stride", entry["stride"])
    if not stride or any(s not in STRIDE_LETTERS for s in stride):
        raise HypothesisError(f"{hid}: stride must be one or more of S, T, R, I, D, E")
    pairs = []
    for pair in entry["threats"] or []:
        if not (isinstance(pair, list) and len(pair) == 2 and all(isinstance(p, str) and p for p in pair)):
            raise HypothesisError(f"{hid}: each threat must be [element name, SID]")
        if not SID_RE.fullmatch(pair[1]):
            raise HypothesisError(f"{hid}: {pair[1]!r} is not a threat SID")
        pairs.append((pair[0], pair[1]))
    return Hypothesis(
        id=hid,
        title=entry["title"].strip(),
        priority=entry["priority"],
        stride=stride,
        elements=_strings(hid, "elements", entry["elements"]),
        threats=tuple(pairs),
        asvs=_strings(hid, "asvs", entry.get("asvs")),
        api=_strings(hid, "api", entry.get("api")),
        status=entry["status"],
        rationale=entry["rationale"].strip(),
        other=_strings(hid, "other", entry.get("other")),
    )


def load_hypotheses(path: Path) -> list[Hypothesis]:
    """Load the register. Tolerates a UTF-8 BOM and CRLF line endings."""
    text = Path(path).read_bytes().decode("utf-8-sig").replace("\r\n", "\n")
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        raise HypothesisError(f"{Path(path).name}: invalid YAML: {exc}") from exc
    if not isinstance(data, list):
        raise HypothesisError(f"{Path(path).name}: top level must be a list of hypotheses")
    hyps = [_parse(entry, i) for i, entry in enumerate(data, 1)]
    seen: set[str] = set()
    for h in hyps:
        if h.id in seen:
            raise HypothesisError(f"duplicate hypothesis id {h.id}")
        seen.add(h.id)
    return hyps


def validate(hyps: list[Hypothesis], model: dict, findings: list[dict]) -> list[str]:
    """Check links against the built model. Returns problems; empty means valid."""
    names = {e["name"] for e in model["elements"]} | {f["name"] for f in model["dataflows"]}
    emitted = {(f["target"], f["sid"]) for f in findings}
    problems = []
    for h in hyps:
        if not h.threats:
            problems.append(f"{h.id}: links no threat")
        for element in h.elements:
            if element not in names:
                problems.append(f"{h.id}: element {element!r} is not in the model")
        for element, sid in h.threats:
            if (element, sid) not in emitted:
                problems.append(f"{h.id}: threat {sid} on {element!r} is not emitted by the model")
            if element not in h.elements:
                problems.append(f"{h.id}: threat target {element!r} is missing from its elements list")
    return problems
