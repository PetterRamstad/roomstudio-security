"""Locates the pinned RoomStudio checkout and checks that it is present."""
from pathlib import Path

import pytest

ROOMSTUDIO_ROOT = Path(__file__).resolve().parent.parent / "roomstudio"


def require_submodule(root: Path) -> None:
    if not (root / "backend" / "app.py").is_file():
        raise pytest.UsageError(
            f"RoomStudio checkout not found at {root}. "
            "Run: git submodule update --init"
        )
