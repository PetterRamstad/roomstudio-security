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
is touched. Outputs carry no timestamps and no absolute paths, and every file
is written with LF line endings on every platform, so a rerun on unchanged
input is byte-identical.

The SVG is rendered first. Only when Graphviz succeeds are the four outputs
written, so a failed render leaves ``out_dir`` as it was.

Determinism also depends on pytm 1.4.1 itself: ``TM.__init__`` calls
``random.seed(0)`` on Python's global ``random`` module, which fixes the
otherwise random parts of pytm's output. Side effect: building the model
reseeds ``random`` for the whole process. Later phases that use ``random``
(for example fuzzing) must seed their own ``random.Random`` instance instead
of relying on the global one.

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

The mapping is approximate (pytm's library is organised by CAPEC-style
category, not by STRIDE). A threat entry may carry its own ``"stride"`` field;
it wins over the table, which is how project threats (``RS`` SIDs in
``threats-extra.json``) declare theirs.
"""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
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
STRIDE_BY_SID = {"DE04": "R", "DS04": "T", "AC05": "S"}


def stride_for(sid: str, declared: str | None = None) -> str:
    if declared:
        if declared not in set("STRIDE") or len(declared) != 1:
            raise ValueError(f"Threat {sid} declares invalid stride {declared!r}")
        return declared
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


def _json_text(data) -> str:
    return json.dumps(data, sort_keys=True, indent=2, ensure_ascii=False) + "\n"


def _write(path: Path, text: str) -> None:
    """Write UTF-8 with LF line endings, also on Windows."""
    path.write_text(text, encoding="utf-8", newline="\n")


_IMAGE_LINES = re.compile(r'^[ \t]*(?:image = "[^"]*";|imagescale = true;|fixedsize = shape;)\n', re.M)


def _self_contained(dot: str) -> str:
    """Make the DOT reference no image files: datastores become plain cylinders."""
    dot = _IMAGE_LINES.sub("", dot)
    dot = re.sub(r"shape = (?:none|cylinder|\w+);(?=(?:(?!\]).)*xlabel)", "shape = cylinder;", dot, flags=re.S)
    dot = re.sub(r'xlabel = ("[^"]*");\n(\s*)label = "";', r"label = \1;", dot)
    return dot


def _merged_library(dest: Path) -> list:
    base = json.loads((Path(pytm.__file__).parent / "threatlib" / "threats.json").read_text(encoding="utf-8"))
    extra = json.loads((HERE / "threats-extra.json").read_text(encoding="utf-8"))
    merged = base + extra
    _write(dest, json.dumps(merged, sort_keys=True))
    return merged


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


def _findings_json(tm: TM, library: list) -> list:
    declared = {t["SID"]: t.get("stride") for t in library}
    rows = {
        (f.threat_id, f.target, f.description): {
            "sid": f.threat_id,
            "target": f.target,
            "description": f.description,
            "severity": f.severity,
            "stride": stride_for(f.threat_id, declared.get(f.threat_id)),
        }
        for f in tm.findings
    }
    return [rows[k] for k in sorted(rows)]


def main(out_dir: Path) -> None:
    out_dir = Path(out_dir)
    if shutil.which("dot") is None:
        sys.exit("Graphviz 'dot' not found on PATH; install graphviz to render dfd.svg")
    build_model = _load_tm_module().build_model
    with tempfile.TemporaryDirectory() as tmp:
        library = Path(tmp) / "threats.json"
        merged = _merged_library(library)
        tm = build_model(library)
        tm.resolve()
        outputs = {
            "findings.json": _json_text(_findings_json(tm, merged)),
            "model.json": _json_text(_model_json(tm)),
            "dfd.dot": _self_contained(_portable(tm.dfd())).rstrip("\n") + "\n",
        }
        # Render to a temporary file first: if Graphviz fails, nothing in out_dir changes.
        svg_tmp = Path(tmp) / "dfd.svg"
        subprocess.run(["dot", "-Tsvg", "-o", str(svg_tmp)], input=outputs["dfd.dot"].encode("utf-8"), check=True)
        outputs["dfd.svg"] = svg_tmp.read_bytes().decode("utf-8").replace("\r\n", "\n")
        out_dir.mkdir(parents=True, exist_ok=True)
        for name, text in outputs.items():
            _write(out_dir / name, text)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python threat-model/build.py <out_dir>")
    main(Path(sys.argv[1]))
