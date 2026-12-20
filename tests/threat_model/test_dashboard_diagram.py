"""The dashboard hard-codes the data-flow diagram's alt text and size; both must match the model.

site/src/pages/ThreatModel.tsx describes the diagram in words (for screen readers) and gives the
<img> its width and height (so the page does not jump while it loads). Neither is generated, so
these tests fail when the model gains, loses or renames an element or boundary that the alt text
should name, or when the rendered SVG changes size.
"""

import json
import re

import pytest

from ._loader import MODEL_DIR, ROOT

PAGE = ROOT / "site" / "src" / "pages" / "ThreatModel.tsx"

# Each model element or boundary, and the words that name it in the alt text.
ELEMENT_WORDS = {
    "Artifact store": "the artifact store",
    "DINOv3 vision": "DINOv3 vision",
    "Frontend server (Vite)": "the Vite frontend server",
    "GitHub and CI": "GitHub and CI",
    "Image decoding (Pillow)": "image decoding in Pillow",
    "InSpatio worker": "the InSpatio worker",
    "Internet attacker": "the internet attacker",
    "Invited user": "the invited user",
    "Malicious website": "a malicious website",
    "Model weights and checkouts": "the model weights",
    "Owner": "holds the owner,",
    "Package registries (PyPI, npm)": "the package registries",
    "RoomStudio API": "with the API",
    "RoomStudio frontend": "the RoomStudio frontend",
    "SQLite database": "the SQLite database",
    "SwarmUI": "SwarmUI",
    "Tailscale Serve": "Tailscale Serve",
}
BOUNDARY_WORDS = {
    "Internet": "Internet holds",
    "Tailnet": "Tailnet holds",
    "Owner PC": "Owner PC holds",
    "Owner browser": "the owner's browser",
    "RoomStudio backend": "the RoomStudio backend",
}


def _page() -> str:
    return PAGE.read_text(encoding="utf-8")


def _alt_text() -> str:
    """The string literals inside diagramAlt(), joined as the page joins them."""
    source = _page()
    body = source.split("function diagramAlt(", 1)[1].split("\n}\n", 1)[0]
    literals = re.findall(r"'((?:[^'\\]|\\.)*)'|\"((?:[^\"\\]|\\.)*)\"|`((?:[^`\\]|\\.)*)`", body)
    return " ".join(next(part for part in groups if part) for groups in literals if any(groups))


@pytest.fixture(scope="module")
def committed_model():
    return json.loads((MODEL_DIR / "out" / "model.json").read_text(encoding="utf-8"))


def test_alt_text_was_found():
    alt = _alt_text()
    assert alt.startswith("Data-flow diagram of RoomStudio, drawn by pytm.")


@pytest.mark.parametrize("kind, words", [("elements", ELEMENT_WORDS), ("boundaries", BOUNDARY_WORDS)])
def test_alt_text_names_every_element_and_boundary_in_the_model(committed_model, kind, words):
    names = {e["name"] for e in committed_model[kind]}
    alt = _alt_text()
    # Every name the alt text describes must still exist in the model...
    gone = sorted(set(words) - names)
    assert not gone, f"ThreatModel.tsx alt text describes {kind} no longer in model.json: {gone}"
    # ...and every model name must be described in the alt text.
    new = sorted(names - set(words))
    assert not new, f"model.json has {kind} the ThreatModel.tsx alt text does not name: {new}"
    missing = sorted(name for name, phrase in words.items() if phrase not in alt)
    assert not missing, f"ThreatModel.tsx alt text no longer names these {kind}: {missing}"


def _svg_size(path) -> tuple[int, int]:
    head = path.read_text(encoding="utf-8")[:2000]
    match = re.search(r'<svg\b[^>]*?\bwidth="([0-9.]+)pt"\s+height="([0-9.]+)pt"', head)
    assert match, f"{path} has no width and height in pt"
    return round(float(match.group(1))), round(float(match.group(2)))


def _hard_coded_size() -> tuple[int, int]:
    source = _page()
    width = re.search(r"width=\{(\d+)\}", source)
    height = re.search(r"height=\{(\d+)\}", source)
    assert width and height, "ThreatModel.tsx no longer sets the diagram's width and height"
    return int(width.group(1)), int(height.group(1))


@pytest.mark.parametrize("svg", ["threat-model/out/dfd.svg", "site/public/threat-model/dfd.svg"])
def test_hard_coded_diagram_size_matches_the_svg(svg):
    assert _hard_coded_size() == _svg_size(ROOT / svg)
