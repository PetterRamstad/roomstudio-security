"""Fixtures and a path loader for the threat-model package (folder name has a hyphen)."""

import importlib.util
import json
import shutil
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / "threat-model"


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_tm_module():
    return load_module("rs_threat_model_tm", MODEL_DIR / "tm.py")


def load_build_module():
    return load_module("rs_threat_model_build", MODEL_DIR / "build.py")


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
