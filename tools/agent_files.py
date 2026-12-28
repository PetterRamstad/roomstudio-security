"""Find files that make an editor or AI coding agent run code when a folder is opened.

The AI Hulud campaign (AIR Research Lab, December 2026) used stolen GitHub
tokens to commit such files into repositories the victims already owned. This
project needs none of them, so any that appears is treated as a problem.

Usage: python -m tools.agent_files [checkout ...]
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

# Folders that agents or dev containers read settings, hooks, rules or commands from.
# A tracked entry with one of these names can also be a symlink to such a folder.
AGENT_DIRS = {".claude", ".codex", ".cursor", ".devcontainer", ".gemini", ".windsurf"}
# Files that steer an agent, or start a command, when the folder is opened.
AGENT_FILES = {
    ".cursorrules", ".devcontainer.json", ".envrc", ".mcp.json", ".windsurfrules",
    "agents.md", "claude.md", "gemini.md", "opencode.json",
}
AUTORUN_PATHS = {".vscode/tasks.json", ".github/setup.js"}
# Workflows and settings are small; the loaders seen in the campaign were about 7 MB.
MAX_GITHUB_FILE_BYTES = 1_000_000


def _git(root: Path, *args: str) -> str:
    command = ["git", "-C", str(root), *args]
    return subprocess.run(command, check=True, capture_output=True, text=True, encoding="utf-8").stdout


def tracked_files(root: Path) -> list[str]:
    """List a checkout's tracked files. An empty submodule folder is an error, not a clean result."""
    top = Path(_git(root, "rev-parse", "--show-toplevel").strip())
    if top.resolve() != root.resolve():
        raise ValueError(f"{root} is not the top of a git checkout (is the submodule initialized?)")
    return [name for name in _git(root, "ls-files", "-z").split("\0") if name]


def find_problems(names: list[str], root: Path) -> list[str]:
    """Describe every tracked file that could run code when the folder is opened."""
    problems = []
    for name in names:
        lowered = name.lower()
        parts = lowered.split("/")
        if AGENT_DIRS.intersection(parts) or parts[-1] in AGENT_FILES:
            problems.append(f"{name}: AI agent or dev container settings")
        elif (
            parts[-1] == ".vscode"
            or parts[-1].endswith(".code-workspace")
            or any(lowered == path or lowered.endswith("/" + path) for path in AUTORUN_PATHS)
        ):
            problems.append(f"{name}: can start a command when the folder is opened")
        elif ".github" in parts[:-1]:
            path = root / name
            if path.is_file() and path.stat().st_size > MAX_GITHUB_FILE_BYTES:
                problems.append(f"{name}: unusually large file under .github")
    return problems


def main(argv: list[str]) -> int:
    roots = [Path(a) for a in argv] or [Path(".")]
    problems = [f"{root}: {p}" for root in roots for p in find_problems(tracked_files(root), root)]
    print("\n".join(problems) if problems else "No auto-run agent or editor files found.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
