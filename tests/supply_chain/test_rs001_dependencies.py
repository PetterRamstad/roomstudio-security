"""RS-001: RoomStudio's runtime dependencies must be free of known advisories.

These tests assert the secure state. While the finding is open they run as
strict expected failures; they pass once RoomStudio upgrades (phase 5).

The version tests read the *installed* packages, so RoomStudio's
backend/requirements.txt must be installed first, before requirements-dev.txt,
as tests.yml and the README do.
"""
from importlib.metadata import version

import pytest
from packaging.requirements import Requirement
from packaging.version import Version

from tests.harness import ROOMSTUDIO_ROOT

pytestmark = pytest.mark.finding("RS-001")


@pytest.mark.parametrize(
    "dist,floor",
    [("pillow", "13.0.0"), ("starlette", "1.3.1"), ("python-dotenv", "1.2.2")],
)
def test_runtime_dependency_is_patched(dist, floor):
    assert Version(version(dist)) >= Version(floor)


def test_pytest_not_in_runtime_requirements():
    lines = (ROOMSTUDIO_ROOT / "backend" / "requirements.txt").read_text().splitlines()
    names = {
        Requirement(line).name.lower()
        for line in lines
        if line.strip() and not line.lstrip().startswith("#")
    }
    assert "pytest" not in names
