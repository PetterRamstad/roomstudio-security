import os
from pathlib import Path

import pytest

from tests.harness import ROOMSTUDIO_ROOT, require_submodule


def test_health_ok(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_state_lives_outside_submodule(client, state_dir):
    client.get("/api/rooms")
    assert Path(os.environ["ROOMSTUDIO_DB_PATH"]).is_relative_to(state_dir)
    assert not (ROOMSTUDIO_ROOT / "data").exists()
    assert not (ROOMSTUDIO_ROOT / "outputs").exists()


def test_conftest_env_wins_over_dotenv(app):
    assert os.environ["ROOMSTUDIO_API_TOKEN"] == ""
    assert os.environ["ROOMSTUDIO_DEPLOYMENT_MODE"] == "local"


def test_missing_submodule_gives_instruction(tmp_path):
    with pytest.raises(pytest.UsageError, match="git submodule update --init"):
        require_submodule(tmp_path)
