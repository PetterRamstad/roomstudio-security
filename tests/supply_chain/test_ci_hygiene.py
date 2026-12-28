"""Pins the CI protections that the dashboard's Current threats page says are in place."""

import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = sorted((ROOT / ".github" / "workflows").glob("*.y*ml"))
PINNED = re.compile(r"^[^@\s]+@[0-9a-f]{40}$")


def load(path):
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def steps(path):
    return [step for job in load(path)["jobs"].values() for step in job.get("steps", [])]


def test_workflows_are_found():
    assert WORKFLOWS


@pytest.mark.parametrize("path", WORKFLOWS, ids=lambda p: p.name)
class TestWorkflow:
    def test_actions_are_pinned_to_a_commit(self, path):
        jobs = load(path)["jobs"].values()
        used = [item["uses"] for item in [*jobs, *steps(path)] if "uses" in item]
        assert [u for u in used if not PINNED.match(u)] == []

    def test_no_pull_request_target(self, path):
        # YAML 1.1 reads the bare key "on" as True.
        triggers = load(path)[True]
        assert "pull_request_target" not in triggers

    def test_no_write_access_by_default(self, path):
        # Scorecard's documentation asks for read-all; every other workflow starts from nothing.
        expected = "read-all" if path.name == "scorecard.yml" else {}
        assert load(path)["permissions"] == expected

    def test_npm_install_scripts_are_off(self, path):
        installs = [
            line.strip()
            for step in steps(path)
            for line in step.get("run", "").splitlines()
            if re.search(r"\bnpm (ci|install|i)\b", line)
        ]
        assert [line for line in installs if "--ignore-scripts" not in line] == []


def test_site_build_installs_without_scripts():
    dashboard = ROOT / ".github" / "workflows" / "dashboard.yml"
    assert [s["run"] for s in steps(dashboard) if "npm ci" in s.get("run", "")] == ["npm ci --ignore-scripts"]


def test_dependabot_waits_before_proposing_new_versions():
    updates = load(ROOT / ".github" / "dependabot.yml")["updates"]
    assert {u["package-ecosystem"] for u in updates} == {"github-actions", "pip", "npm"}
    assert [u["package-ecosystem"] for u in updates if u.get("cooldown", {}).get("default-days", 0) < 7] == []
