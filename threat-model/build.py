"""Deterministic builder for the RoomStudio threat model outputs.

Usage: ``python threat-model/build.py threat-model/out``

Writes four files into the output directory:

* ``dfd.dot``       pytm's data-flow diagram (Graphviz DOT)
* ``dfd.svg``       the same diagram rendered with ``dot -Tsvg``
* ``findings.json`` every threat pytm generates, sorted, as
  ``{"sid", "target", "description", "severity", "stride"}``
* ``model.json``    the elements, boundaries and data flows, sorted

The merged threat library (pytm's own ``threats.json`` plus
``threats-extra.json``) goes to a temporary file that is deleted afterwards.
Nothing else is written outside ``out_dir``, and nothing under ``roomstudio/``
is touched. Outputs carry no timestamps and no absolute paths, so a rerun on
unchanged input is byte-identical.

STRIDE letters
--------------
pytm's library does not label threats with STRIDE categories, so each finding's
``stride`` comes from its SID prefix via ``STRIDE_BY_PREFIX`` below. The table
is explicit on purpose: a reviewer can read it, and an unknown prefix raises an
error instead of being guessed. ``STRIDE_BY_SID`` overrides single SIDs.

    S  Spoofing                  AA (authentication abuse), CR (credential and session)
    T  Tampering                 INP (input injection), SC (script injection), LB, API, HA
    R  Repudiation               DE04 (audit log manipulation), via STRIDE_BY_SID
    I  Information disclosure    DE (data exposure), DS (discovery), DR (unprotected data)
    D  Denial of service         DO
    E  Elevation of privilege    AC (access control and privilege abuse)

LLM prefix threats are mapped to T (prompt and input manipulation).
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import pytm
from pytm import TM, Boundary, Dataflow

HERE = Path(__file__).resolve().parent

STRIDE_BY_PREFIX = {
    "AA": "S",
    "CR": "S",
    "INP": "T",
    "SC": "T",
    "LB": "T",
    "API": "T",
    "HA": "T",
    "LLM": "T",
    "DE": "I",
    "DS": "I",
    "DR": "I",
    "DO": "D",
    "AC": "E",
}
STRIDE_BY_SID = {"DE04": "R"}


def stride_for(sid: str) -> str:
    if sid in STRIDE_BY_SID:
        return STRIDE_BY_SID[sid]
    prefix = re.match(r"[A-Z]+", sid).group()
    try:
        return STRIDE_BY_PREFIX[prefix]
    except KeyError:
        raise KeyError(f"No STRIDE mapping for SID prefix {prefix!r} ({sid})") from None


def _load_tm_module():
    spec = importlib.util.spec_from_file_location("roomstudio_threat_model", HERE / "tm.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _portable(text: str) -> str:
    """Replace pytm's absolute icon paths (an install location) with ``images/<file>``."""
    images = str(Path(pytm.__file__).parent / "images")
    return re.sub(re.escape(images) + r"[\\/]", "images/", text)


def _dump(path: Path, data) -> None:
    path.write_text(json.dumps(data, sort_keys=True, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _merged_library(dest: Path) -> None:
    base = json.loads((Path(pytm.__file__).parent / "threatlib" / "threats.json").read_text(encoding="utf-8"))
    extra = json.loads((HERE / "threats-extra.json").read_text(encoding="utf-8"))
    dest.write_text(json.dumps(base + extra, sort_keys=True), encoding="utf-8")


def _model_json(tm: TM) -> dict:
    elements, dataflows, boundaries = [], [], []
    for e in TM._elements:
        if isinstance(e, Boundary):
            boundaries.append({"name": e.name, "parent": e.inBoundary.name if e.inBoundary else ""})
        elif isinstance(e, Dataflow):
            dataflows.append(
                {
                    "name": e.name,
                    "source": e.source.name,
                    "sink": e.sink.name,
                    "protocol": e.protocol,
                    "encrypted": bool(e.controls.isEncrypted),
                    "data": sorted(d.name for d in e.data),
                    "classification": max((d.classification for d in e.data), default=None).name
                    if len(e.data)
                    else "UNKNOWN",
                }
            )
        else:
            elements.append(
                {
                    "name": e.name,
                    "type": type(e).__name__,
                    "boundary": e.inBoundary.name if e.inBoundary else "",
                }
            )
    return {
        "boundaries": sorted(boundaries, key=lambda b: b["name"]),
        "dataflows": sorted(dataflows, key=lambda f: f["name"]),
        "elements": sorted(elements, key=lambda e: e["name"]),
    }


def _findings_json(tm: TM) -> list:
    rows = {
        (f.threat_id, f.target, f.description): {
            "sid": f.threat_id,
            "target": f.target,
            "description": f.description,
            "severity": f.severity,
            "stride": stride_for(f.threat_id),
        }
        for f in tm.findings
    }
    return [rows[k] for k in sorted(rows)]


def main(out_dir: Path) -> None:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    build_model = _load_tm_module().build_model
    with tempfile.TemporaryDirectory() as tmp:
        library = Path(tmp) / "threats.json"
        _merged_library(library)
        tm = build_model(library)
        tm.resolve()
        dot = tm.dfd()
        _dump(out_dir / "findings.json", _findings_json(tm))
        _dump(out_dir / "model.json", _model_json(tm))
    # Render with the real icon paths, then make both outputs path-free.
    svg = subprocess.run(["dot", "-Tsvg"], input=dot, capture_output=True, text=True, check=True).stdout
    (out_dir / "dfd.dot").write_text(_portable(dot).rstrip("\n") + "\n", encoding="utf-8")
    (out_dir / "dfd.svg").write_text(_portable(svg), encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python threat-model/build.py <out_dir>")
    main(Path(sys.argv[1]))
