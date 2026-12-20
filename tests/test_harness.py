import os
import sys
from pathlib import Path

import pytest

from tests.harness import ROOMSTUDIO_ROOT, require_submodule


def test_health_ok(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_state_lives_outside_submodule(client, state_dir):
    client.get("/api/rooms")
    assert (state_dir / "roomstudio.sqlite3").exists()
    assert not (ROOMSTUDIO_ROOT / "data").exists()
    assert not (ROOMSTUDIO_ROOT / "outputs").exists()


def test_conftest_env_wins_over_dotenv(app):
    assert os.environ["ROOMSTUDIO_API_TOKEN"] == ""
    assert os.environ["ROOMSTUDIO_DEPLOYMENT_MODE"] == "local"


def test_missing_submodule_gives_instruction(tmp_path):
    with pytest.raises(pytest.UsageError, match="git submodule update --init"):
        require_submodule(tmp_path)


def test_present_submodule_passes_check():
    require_submodule(ROOMSTUDIO_ROOT)


def test_bytecode_cache_lives_in_state_dir(state_dir):
    assert sys.pycache_prefix is not None
    assert Path(sys.pycache_prefix).is_relative_to(state_dir)


def test_importing_roomstudio_writes_no_pycache_into_submodule(app, session_start):
    fresh = [
        p
        for p in ROOMSTUDIO_ROOT.rglob("__pycache__/*.pyc")
        if p.stat().st_mtime >= session_start
    ]
    assert fresh == []
