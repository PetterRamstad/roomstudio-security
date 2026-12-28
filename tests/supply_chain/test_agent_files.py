"""Neither repository may carry files that make an AI agent or editor run code on open."""

import subprocess
from pathlib import Path

import pytest

from tools.agent_files import MAX_GITHUB_FILE_BYTES, find_problems, main, tracked_files

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    "name",
    [
        ".claude/settings.json",
        ".gemini/settings.json",
        ".cursor/rules/setup.mdc",
        "packages/app/.claude/settings.json",
        ".Claude/settings.json",
        ".vscode/tasks.json",
        ".mcp.json",
        ".github/setup.js",
        ".claude",  # a symlink is tracked as a single entry
        ".vscode",
        ".devcontainer/devcontainer.json",
        "project.code-workspace",
        "AGENTS.md",
        "docs/CLAUDE.md",
        ".cursorrules",
        ".envrc",
    ],
)
def test_auto_run_files_are_reported(name, tmp_path):
    assert len(find_problems([name], tmp_path)) == 1


def test_ordinary_files_are_not_reported(tmp_path):
    names = [".github/workflows/tests.yml", ".vscode/settings.json", "docs/claude-notes.md", "src/cursor/index.ts"]
    assert find_problems(names, tmp_path) == []


def test_oversized_github_file_is_reported(tmp_path):
    (tmp_path / ".github").mkdir()
    (tmp_path / ".github" / "helper.js").write_bytes(b"x" * (MAX_GITHUB_FILE_BYTES + 1))
    assert len(find_problems([".github/helper.js"], tmp_path)) == 1


@pytest.mark.parametrize("checkout", [ROOT, ROOT / "roomstudio"], ids=["this-repo", "roomstudio"])
def test_checkout_has_no_auto_run_files(checkout):
    names = tracked_files(checkout)
    assert names, "git listed no files, so the check would pass without looking at anything"
    assert find_problems(names, checkout) == []


def test_empty_submodule_folder_is_an_error(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "submodule").mkdir()
    with pytest.raises(ValueError, match="submodule"):
        tracked_files(tmp_path / "submodule")


def test_command_line_exit_code(capsys):
    assert main([str(ROOT)]) == 0
    assert "No auto-run" in capsys.readouterr().out
