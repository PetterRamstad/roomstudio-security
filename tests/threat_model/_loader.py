"""Path loaders for the threat-model scripts (the folder name has a hyphen, so they cannot be imported)."""

import importlib.util
from pathlib import Path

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
