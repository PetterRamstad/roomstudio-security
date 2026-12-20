"""Isolated environment around the RoomStudio submodule.

The env block runs at import time, before backend.app is imported (only the
``app`` fixture imports it), and uses plain assignment so it wins over
RoomStudio's python-dotenv load (which does not override existing variables).
State goes to a temp dir, never the submodule, and so does Python bytecode:
``sys.pycache_prefix`` keeps ``__pycache__`` folders out of ``roomstudio/``.

Only the variables below are pinned in phase 0. Other SWARMUI_*,
ROOMSTUDIO_MAX_* and INSPATIO_* settings from a developer's RoomStudio .env
files can still reach the app; they are pinned in phase 3, when tests start
to depend on them.
"""
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

import pytest

from tests.harness import ROOMSTUDIO_ROOT, require_submodule

pytest_plugins = ["tests.plugins.findings_plugin", "pytester"]

_SESSION_START = time.time()
_STATE_DIR = Path(tempfile.mkdtemp(prefix="rs-sec-"))

# Must be set before anything from RoomStudio is imported.
sys.pycache_prefix = str(_STATE_DIR / "pycache")

os.environ["ROOMSTUDIO_API_TOKEN"] = ""
os.environ["ROOMSTUDIO_DEPLOYMENT_MODE"] = "local"
os.environ["CORS_ORIGINS"] = "http://localhost:5173,http://127.0.0.1:5173"
os.environ["ROOMSTUDIO_DB_PATH"] = str(_STATE_DIR / "roomstudio.sqlite3")
os.environ["ROOMSTUDIO_ARTIFACT_ROOT"] = str(_STATE_DIR / "artifacts")
# RoomStudio's InSPatio worker creates its output dir at import; keep it out of the submodule.
os.environ["INSPATIO_OUTPUT_ROOT"] = str(_STATE_DIR / "inspatio")


def pytest_configure(config: pytest.Config) -> None:
    # Here rather than at import, so a clone without the submodule gets a clean
    # pytest error instead of an ImportError traceback from this conftest.
    require_submodule(ROOMSTUDIO_ROOT)


def pytest_unconfigure(config: pytest.Config) -> None:
    shutil.rmtree(_STATE_DIR, ignore_errors=True)


@pytest.fixture(scope="session")
def state_dir() -> Path:
    return _STATE_DIR


@pytest.fixture(scope="session")
def session_start() -> float:
    """Wall-clock time at which this conftest was imported."""
    return _SESSION_START


@pytest.fixture(scope="session")
def app():
    from backend.app import app as roomstudio_app

    return roomstudio_app


@pytest.fixture
def client(app):
    from fastapi.testclient import TestClient

    with TestClient(app) as c:
        yield c
