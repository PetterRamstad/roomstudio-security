"""Fixtures for the threat-model tests. Loaders live in ``_loader.py``."""

import json
import shutil

import pytest

from ._loader import load_build_module


@pytest.fixture(scope="session", autouse=True)
def require_graphviz():
    """Fail (not skip) with one clear message when Graphviz is missing, before any build runs."""
    if shutil.which("dot") is None:
        pytest.fail("Graphviz 'dot' is required for the threat-model tests; install graphviz", pytrace=False)


@pytest.fixture(scope="session")
def built_dir(tmp_path_factory):
    out = tmp_path_factory.mktemp("tm-out")
    load_build_module().main(out)
    return out


@pytest.fixture(scope="session")
def model_json(built_dir):
    return json.loads((built_dir / "model.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def findings_json(built_dir):
    return json.loads((built_dir / "findings.json").read_text(encoding="utf-8"))
