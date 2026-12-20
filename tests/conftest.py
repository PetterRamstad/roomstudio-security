"""Isolated environment around the RoomStudio submodule.

The env block runs at import time, before backend.app is imported, and uses
plain assignment so it wins over RoomStudio's python-dotenv load (which does
not override existing variables). State goes to a temp dir, never the submodule.
"""
import os
import tempfile
from pathlib import Path

import pytest

from tests.harness import ROOMSTUDIO_ROOT, require_submodule

pytest_plugins = ["tests.plugins.findings_plugin", "pytester"]

require_submodule(ROOMSTUDIO_ROOT)

_STATE_DIR = Path(tempfile.mkdtemp(prefix="rs-sec-"))

os.environ["ROOMSTUDIO_API_TOKEN"] = ""
os.environ["ROOMSTUDIO_DEPLOYMENT_MODE"] = "local"
os.environ["CORS_ORIGINS"] = "http://localhost:5173,http://127.0.0.1:5173"
os.environ["ROOMSTUDIO_DB_PATH"] = str(_STATE_DIR / "roomstudio.sqlite3")
os.environ["ROOMSTUDIO_ARTIFACT_ROOT"] = str(_STATE_DIR / "artifacts")
# RoomStudio's InSPatio worker creates its output dir at import; keep it out of the submodule.
os.environ["INSPATIO_OUTPUT_ROOT"] = str(_STATE_DIR / "inspatio")


@pytest.fixture(scope="session")
def state_dir() -> Path:
    return _STATE_DIR


@pytest.fixture(scope="session")
def app():
    from backend.app import app as roomstudio_app

    return roomstudio_app


@pytest.fixture
def client(app):
    from fastapi.testclient import TestClient

    with TestClient(app) as c:
        yield c
