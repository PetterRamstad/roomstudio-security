"""Link exploit tests to findings.

A test marked ``@pytest.mark.finding("RS-001")`` asserts the *secure* behavior.
While the finding is open or withheld the test is a strict xfail, so the build
goes red the moment the bug is fixed but the finding file still says open.

Only a failing ``assert`` counts as "the vulnerability is still present". Any
other exception (a fixture error, a NameError, a missing package) is reported
as a failure or error, so a broken test cannot pass as an expected failure.
Exploit tests must therefore fail through ``assert``; ``pytest.fail()`` counts
as failed.

Outcomes are written to ``reports/finding-tests.json`` for the dashboard and
the proof workflow.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from tools.findings import Finding, FindingError, load_findings

_ID_RE = re.compile(r"^RS-\d{3}$")
_XFAIL_STATUSES = ("open", "withheld")


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addini(
        "findings_dir",
        help="Directory with findings/RS-NNN.md files, relative to rootdir",
        default="findings",
    )


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line("markers", "finding(id): links a test to findings/<id>.md")
    directory = config.rootpath / config.getini("findings_dir")
    if not directory.is_dir():
        raise pytest.UsageError(f"findings_dir {directory} does not exist or is not a directory")
    try:
        findings = load_findings(directory)
    except FindingError as exc:
        raise pytest.UsageError(str(exc)) from exc
    config.pluginmanager.register(_FindingTests(config.rootpath, findings), "finding-tests")


def _marker_id(item: pytest.Item, marker: pytest.Mark) -> str:
    if len(marker.args) != 1 or marker.kwargs:
        raise pytest.UsageError(
            f"{item.nodeid}: finding marker needs exactly one argument, e.g. finding('RS-001')"
        )
    fid = marker.args[0]
    if not isinstance(fid, str) or not _ID_RE.match(fid):
        raise pytest.UsageError(f"{item.nodeid}: finding id {fid!r} does not match RS-NNN")
    return fid


def _outcome(report: pytest.TestReport) -> str | None:
    """Final outcome for the item, or None if this phase does not decide it."""
    xfail = hasattr(report, "wasxfail")
    if report.when == "call":
        if report.skipped:
            return "xfailed" if xfail else "skipped"
        if report.passed:
            return "xpassed" if xfail else "passed"
        return "failed"  # a strict xpass is reported as a failure
    if report.when == "setup" and not report.passed:
        if report.skipped:
            return "xfailed" if xfail else "skipped"
        return "failed"
    return None


class _FindingTests:
    """Applies xfail per finding status and records outcomes of marked tests."""

    def __init__(self, rootpath: Path, findings: dict[str, Finding]) -> None:
        self._rootpath = rootpath
        self._findings = findings
        self._finding_of: dict[str, str] = {}
        self._results: dict[str, dict[str, str]] = {}

    def pytest_collection_modifyitems(self, items: list[pytest.Item]) -> None:
        for item in items:
            marker = item.get_closest_marker("finding")
            if marker is None:
                continue
            fid = _marker_id(item, marker)
            finding = self._findings.get(fid)
            if finding is None:
                raise pytest.UsageError(f"{item.nodeid}: no findings/{fid}.md in findings_dir")
            self._finding_of[item.nodeid] = fid
            if finding.status in _XFAIL_STATUSES:
                reason = (
                    f"{fid} is {finding.status}: if this test now passes, the bug is fixed; "
                    f"update findings/{fid}.md (status: fixed, fixed_in: <sha>)"
                )
                xfail_mark = pytest.mark.xfail(strict=True, raises=AssertionError, reason=reason)
                item.add_marker(xfail_mark)

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        fid = self._finding_of.get(report.nodeid)
        outcome = _outcome(report)
        if fid is not None and outcome is not None:
            self._results[report.nodeid] = {
                "finding": fid,
                "nodeid": report.nodeid,
                "outcome": outcome,
            }

    def pytest_sessionfinish(self) -> None:
        path = self._rootpath / "reports" / "finding-tests.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(list(self._results.values()), indent=2) + "\n", encoding="utf-8")
