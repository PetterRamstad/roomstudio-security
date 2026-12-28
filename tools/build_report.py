"""Build site/public/data/report.json, the dashboard's single data contract (schema 1).

The dashboard reads only this file, so it must stay honest: every number comes
from a real input, and an input that is missing or unreadable is reported as
``unavailable`` instead of being filled with zeros. Findings with status
``withheld`` are reduced to id and severity and status; nothing else about
them (dates, timeline events, title, text, tests, CWE, mappings, advisory link)
may reach the output (design spec section 9).

Usage:
    python tools/build_report.py --reports reports --out site/public/data/report.json \
        [--repo-commit SHA] [--roomstudio-commit SHA]
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:  # allows `python tools/build_report.py`
    sys.path.insert(0, str(REPO_ROOT))

from packaging.version import InvalidVersion, Version  # noqa: E402

from tools.findings import SEVERITIES, STATUSES, load_findings  # noqa: E402
from tools.hypotheses import load_hypotheses  # noqa: E402

SCHEMA = 1
REPO_URL = "https://github.com/PetterRamstad/roomstudio-security"
SARIF_LEVELS = ("error", "warning", "note")
NPM_SEVERITIES = ("info", "low", "moderate", "high", "critical")
TEST_KEYS = ("passed", "failed", "xfailed", "xpassed", "skipped", "errors")
_SUMMARY_RE = re.compile(r"^##[ \t]+Summary[ \t]*\n(.*?)(?=^##[ \t]|\Z)", re.S | re.M | re.I)


@dataclass(frozen=True)
class ReportInputs:
    """Paths to every input. Each one is optional; None means not available."""

    findings_dir: Path | None = None
    hypotheses: Path | None = None
    model: Path | None = None
    threat_findings: Path | None = None
    finding_tests: Path | None = None
    junit: Path | None = None
    pip_audit: Path | None = None
    pip_audit_ignore: Path | None = None
    npm_audit: Path | None = None
    bandit: Path | None = None
    semgrep: Path | None = None
    scorecard: Path | None = None
    workflow_status: Path | None = None
    repo_commit: str | None = None
    roomstudio_commit: str | None = None
    generated_at: str | None = None

    @classmethod
    def from_dirs(cls, reports: Path, repo_root: Path = REPO_ROOT, **kwargs) -> "ReportInputs":
        reports = Path(reports)
        return cls(
            findings_dir=repo_root / "findings",
            hypotheses=repo_root / "threat-model" / "hypotheses.yaml",
            model=repo_root / "threat-model" / "out" / "model.json",
            threat_findings=repo_root / "threat-model" / "out" / "findings.json",
            finding_tests=reports / "finding-tests.json",
            junit=reports / "junit.xml",
            pip_audit=reports / "roomstudio-pip-audit.json",
            pip_audit_ignore=repo_root / "findings" / "RS-001.pip-audit-ignore.txt",
            npm_audit=reports / "roomstudio-npm-audit.json",
            bandit=reports / "bandit.sarif",
            semgrep=reports / "semgrep.sarif",
            scorecard=reports / "scorecard.json",
            workflow_status=reports / "workflow-status.json",
            **kwargs,
        )


# ---------------------------------------------------------------- readers
# Each reader returns parsed data, or None when the file is missing, empty or
# not in the expected shape. None is what turns into "unavailable".


def _json(path: Path | None):
    if path is None:
        return None
    try:
        return json.loads(Path(path).read_bytes().decode("utf-8-sig"))
    except (OSError, ValueError):
        return None


def _read_pip_audit(path):
    data = _json(path)
    if not isinstance(data, dict) or not isinstance(data.get("dependencies"), list):
        return None
    rows = []
    advisories: dict[tuple[str, str], set[str]] = {}
    for dep in data["dependencies"]:
        if not isinstance(dep, dict) or not isinstance(dep.get("name"), str):
            return None
        vulns = dep.get("vulns") or []
        if not isinstance(vulns, list):
            return None
        ids = {v["id"] for v in vulns if isinstance(v, dict) and isinstance(v.get("id"), str)}
        if not ids:
            continue
        for v in vulns:
            if isinstance(v, dict) and isinstance(v.get("id"), str):
                aliases = {a for a in (v.get("aliases") or []) if isinstance(a, str)}
                advisories.setdefault((dep["name"], v["id"]), set()).update(aliases)
        version = str(dep.get("version", ""))
        rows.append(
            {
                "package": dep["name"],
                "version": version,
                "advisories": len(ids),
                "fix": _minimum_patched(version, vulns),
                # Advisories that no version newer than the installed one fixes: "fix" says
                # nothing about these, so the dashboard must not present it as a full fix.
                "no_fix": _without_fix(version, vulns),
            }
        )
    rows.sort(key=lambda r: (-r["advisories"], r["package"]))
    return rows, {key: frozenset(a) for key, a in advisories.items()}


def _read_ignore_ids(path) -> set[str] | None:
    """Parse the RS-001 ignore list like deps.yml: drop CR, drop # comments, first token per line."""
    if path is None:
        return None
    try:
        text = Path(path).read_bytes().decode("utf-8-sig")
    except OSError:
        return None
    ids = set()
    for line in text.replace("\r", "").split("\n"):
        tokens = line.split("#", 1)[0].split()
        if tokens:
            ids.add(tokens[0])
    return ids


def _newer_fixes(current: Version, vuln: dict) -> list[Version]:
    out = []
    for raw in vuln.get("fix_versions") or []:
        try:
            v = Version(raw)
        except (InvalidVersion, TypeError):
            continue
        if v > current:
            out.append(v)
    return out


def _without_fix(installed: str, vulns: list) -> int:
    """Unique advisory IDs with no fix version newer than the installed one."""
    try:
        current = Version(installed)
    except InvalidVersion:
        current = None
    fixed, all_ids = set(), set()
    for vuln in vulns:
        if not isinstance(vuln, dict) or not isinstance(vuln.get("id"), str):
            continue
        all_ids.add(vuln["id"])
        if current is not None and _newer_fixes(current, vuln):
            fixed.add(vuln["id"])
    return len(all_ids - fixed)


def _minimum_patched(installed: str, vulns: list) -> str | None:
    """Highest of each advisory's lowest fix version that is newer than the installed one.

    Advisories with no such version are left out here and counted by _without_fix.
    """
    try:
        current = Version(installed)
    except InvalidVersion:
        return None
    best: Version | None = None
    for vuln in vulns:
        if not isinstance(vuln, dict):
            continue
        candidates = _newer_fixes(current, vuln)
        if candidates and (best is None or min(candidates) > best):
            best = min(candidates)
    return str(best) if best is not None else None


def _read_npm_audit(path):
    data = _json(path)
    meta = data.get("metadata") if isinstance(data, dict) else None
    vulns = meta.get("vulnerabilities") if isinstance(meta, dict) else None
    if not isinstance(vulns, dict):
        return None
    out = {}
    for sev in NPM_SEVERITIES:
        n = vulns.get(sev, 0)
        if isinstance(n, bool) or not isinstance(n, int):
            return None
        out[sev] = n
    return out


def _read_sarif(path):
    data = _json(path)
    if not isinstance(data, dict) or not isinstance(data.get("runs"), list):
        return None
    levels = Counter()
    rules = Counter()
    for run in data["runs"]:
        results = run.get("results") if isinstance(run, dict) else None
        if not isinstance(results, list):
            return None
        for res in results:
            if not isinstance(res, dict):
                return None
            level = res.get("level") or "warning"  # SARIF default when absent
            levels[level if level in SARIF_LEVELS else "note"] += 1
            rules[str(res.get("ruleId") or "unknown")] += 1
    top = sorted(rules.items(), key=lambda kv: (-kv[1], kv[0]))[:5]
    return {
        "total": sum(levels.values()),
        "by_level": {lv: levels[lv] for lv in SARIF_LEVELS},
        "top_rules": [{"rule": r, "count": c} for r, c in top],
    }


def _read_junit(path):
    if path is None:
        return None
    try:
        root = ET.fromstring(Path(path).read_bytes())
    except (OSError, ET.ParseError):
        return None
    cases = list(root.iter("testcase"))
    if root.tag not in ("testsuites", "testsuite"):
        return None
    counts = dict.fromkeys(TEST_KEYS, 0)
    for case in cases:
        if case.find("error") is not None:
            counts["errors"] += 1
        elif case.find("failure") is not None:
            counts["failed"] += 1
        elif (skipped := case.find("skipped")) is not None:
            counts["xfailed" if skipped.get("type") == "pytest.xfail" else "skipped"] += 1
        else:
            counts["passed"] += 1
    return counts


def _read_scorecard(path):
    data = _json(path)
    if not isinstance(data, dict) or not isinstance(data.get("checks"), list):
        return None
    score = data.get("score")
    if isinstance(score, bool) or not isinstance(score, (int, float)):
        return None
    checks = []
    for c in data["checks"]:
        if not isinstance(c, dict) or not isinstance(c.get("name"), str) or not isinstance(c.get("score"), int):
            return None
        checks.append({"name": c["name"], "score": c["score"]})
    return {"score": score, "checks": checks}


def _read_threat_model(model_path, findings_path):
    model, threats = _json(model_path), _json(findings_path)
    if not isinstance(model, dict) or not isinstance(threats, list):
        return None
    try:
        return {
            "elements": len(model["elements"]),
            "dataflows": len(model["dataflows"]),
            "boundaries": len(model["boundaries"]),
            "threats": len(threats),
        }
    except (KeyError, TypeError):
        return None


def _read_finding_tests(path) -> dict[str, list[dict]]:
    data = _json(path)
    grouped: dict[str, list[dict]] = {}
    if not isinstance(data, list):
        return grouped
    for row in data:
        if isinstance(row, dict) and all(isinstance(row.get(k), str) for k in ("finding", "nodeid", "outcome")):
            grouped.setdefault(row["finding"], []).append({"nodeid": row["nodeid"], "outcome": row["outcome"]})
    return grouped


def _read_workflow_status(path) -> dict[str, str]:
    data = _json(path)
    if not isinstance(data, dict):
        return {}
    return {k: v for k, v in data.items() if v in ("pass", "fail")}


# ------------------------------------------------------------------ findings


def _summary_md(body: str) -> str:
    text = body.strip()
    match = _SUMMARY_RE.search(body)
    if match and match.group(1).strip():
        return match.group(1).strip()
    for para in re.split(r"\n\s*\n", text):
        para = para.strip()
        if para and not para.startswith("#"):
            return para.replace("\n", " ")
    return ""


def _finding_entries(inputs: ReportInputs):
    if inputs.findings_dir is None or not Path(inputs.findings_dir).is_dir():
        return [], []
    tests = _read_finding_tests(inputs.finding_tests)
    findings = load_findings(Path(inputs.findings_dir))
    entries, timeline = [], []
    for fid in sorted(findings):
        f = findings[fid]
        found = f.found.isoformat()
        if f.status == "withheld":
            # Only id, severity and status are published; no dates and no timeline events.
            entries.append({"id": f.id, "severity": f.severity, "status": f.status, "withheld": True})
            continue
        entries.append(
            {
                "id": f.id,
                "severity": f.severity,
                "status": f.status,
                "found": found,
                "fixed_in": f.fixed_in,
                "advisory": f.advisory,
                "title": f.title,
                "summary_md": _summary_md(f.body),
                "body_md": f.body.strip(),
                "cvss": f.cvss,
                "cwe": f.cwe,
                "asvs": list(f.asvs),
                "api": list(f.api),
                "tests": tests.get(f.id, []),
            }
        )
        timeline.append((found, 0, f.id, "found"))
        if f.status == "fixed" and f.fixed is not None:
            timeline.append((f.fixed.isoformat(), 1, f.id, "fixed"))
    timeline.sort()
    return entries, [{"date": d, "event": e, "finding": i} for d, _, i, e in timeline]


def _finding_summary(entries: list[dict]) -> dict:
    by_status = Counter(e["status"] for e in entries)
    by_sev = Counter(e["severity"] for e in entries)
    return {
        "total": len(entries),
        **{s: by_status[s] for s in STATUSES},
        "by_severity": {s: by_sev[s] for s in SEVERITIES},
    }


def _hypothesis_entries(path):
    if path is None or not Path(path).is_file():
        return []
    return [
        {
            "id": h.id,
            "title": h.title,
            "priority": h.priority,
            "stride": list(h.stride),
            "status": h.status,
            "asvs": list(h.asvs),
            "api": list(h.api),
            "other": list(h.other),
            "threats": [{"element": el, "sid": sid} for el, sid in h.threats],
        }
        for h in load_hypotheses(Path(path))
    ]


# ------------------------------------------------------------------ pipeline


def _entry(pid, name, category, gate, status, summary, counts=None, details_url=None):
    return {
        "id": pid,
        "name": name,
        "category": category,
        "status": status,
        "summary": summary,
        "counts": counts if counts is not None else {},
        "gate": gate,
        "details_url": details_url or f"{REPO_URL}/actions",
    }


def _unavailable(pid, name, category, gate, why, url=None):
    return _entry(pid, name, category, gate, "unavailable", f"No data: {why}.", None, url)


def _plural(n: int, word: str, plural: str | None = None) -> str:
    """"1 advisory", "2 advisories": only 1 is singular (so 0 is plural)."""
    if n == 1:
        return f"{n} {word}"
    return f"{n} {plural or (word[:-1] + 'ies' if word.endswith('y') else word + 's')}"


def _sarif_entry(pid, name, gate, path):
    data = _read_sarif(path)
    if data is None:
        return _unavailable(pid, name, "sast", gate, "the SARIF report was not found or could not be read")
    lv = data["by_level"]
    status = "fail" if lv["error"] else "pass"
    summary = (
        f"{_plural(data['total'], 'result')}: {_plural(lv['error'], 'error')}, "
        f"{_plural(lv['warning'], 'warning')}, {_plural(lv['note'], 'note')}."
    )
    return _entry(pid, name, "sast", gate, status, summary, data)


def _workflow_entry(pid, name, category, gate, statuses):
    status = statuses.get(pid)
    if status is None:
        return _unavailable(pid, name, category, gate, "this check leaves no report file and no workflow status was recorded")
    # Only pass or fail is known: a failed run may mean findings or a broken job, so say no more.
    word = "passed" if status == "pass" else "failed"
    return _entry(pid, name, category, gate, status, f"The last workflow run {word}.")


def _pipeline(inputs: ReportInputs, tests, python_read, npm, threat_model, scorecard):
    statuses = _read_workflow_status(inputs.workflow_status)
    out = []

    if tests is None:
        out.append(_unavailable("pytest", "Security and regression tests", "tests", "blocking",
                                "the JUnit report was not found or could not be read"))
    else:
        bad = tests["failed"] + tests["errors"]
        out.append(_entry(
            "pytest", "Security and regression tests", "tests", "blocking", "fail" if bad else "pass",
            f"{tests['passed']} passed, {tests['failed']} failed, "
            f"{_plural(tests['xfailed'], 'expected failure')}, "
            f"{tests['skipped']} skipped, {_plural(tests['errors'], 'error')}.", dict(tests)))

    if python_read is None:
        out.append(_unavailable("pip-audit", "Python dependency audit", "dependencies", "blocking",
                                "the pip-audit report was not found or could not be read"))
    else:
        rows, advisories = python_read
        ignored = _read_ignore_ids(inputs.pip_audit_ignore) or set()
        # pip-audit --ignore-vuln matches an advisory by its id or any alias.
        untriaged = sum(1 for (_, aid), aliases in advisories.items() if not ({aid} | aliases) & ignored)
        total = len(advisories)
        known = total - untriaged
        if total == 0:
            summary = "No known advisories."
        else:
            summary = (f"{_plural(total, 'unique advisory', 'unique advisories')} in {_plural(len(rows), 'package')}: "
                       f"{known} tracked under RS-001, {untriaged} untriaged.")
        out.append(_entry(
            "pip-audit", "Python dependency audit", "dependencies", "blocking",
            "fail" if untriaged else "pass", summary,
            {"packages": len(rows), "advisories": total, "known": known, "untriaged": untriaged}))

    if npm is None:
        out.append(_unavailable("npm-audit", "npm dependency audit", "dependencies", "blocking",
                                "the npm audit report was not found or could not be read"))
    else:
        total = sum(npm.values())
        bad = npm["high"] + npm["critical"]
        if total:
            summary = f"{_plural(total, 'advisory')}: {bad} high or critical, {total - bad} lower severity."
        else:
            summary = "No known advisories."
        out.append(_entry(
            "npm-audit", "npm dependency audit", "dependencies", "blocking", "fail" if bad else "pass",
            summary, {**npm, "total": total}))

    out.append(_sarif_entry("bandit", "Bandit (Python SAST)", "report-only", inputs.bandit))
    out.append(_sarif_entry("semgrep", "Semgrep (SAST)", "report-only", inputs.semgrep))
    out.append(_workflow_entry("codeql", "CodeQL (SAST)", "sast", "report-only", statuses))
    out.append(_workflow_entry("gitleaks", "Gitleaks (secret scan)", "secrets", "blocking", statuses))

    if threat_model is None:
        out.append(_unavailable("threat-model", "Threat model", "design", "blocking",
                                "the generated model files were not found or could not be read",
                                f"{REPO_URL}/tree/main/threat-model"))
    else:
        out.append(_entry(
            "threat-model", "Threat model", "design", "blocking", "pass",
            f"{_plural(threat_model['elements'], 'element')}, {_plural(threat_model['dataflows'], 'data flow')}, "
            f"{_plural(threat_model['boundaries'], 'trust boundary', 'trust boundaries')}, "
            f"{_plural(threat_model['threats'], 'threat')} enumerated (pytm candidates, including project threats).",
            dict(threat_model), f"{REPO_URL}/tree/main/threat-model"))

    if scorecard is None:
        out.append(_unavailable("scorecard", "OpenSSF Scorecard", "supply-chain", "report-only",
                                "the Scorecard report was not found or could not be read"))
    else:
        # Scorecard rates practices from 0 to 10 and has no pass mark, so its status is
        # informational ("info") and the dashboard shows the score instead of pass or fail.
        out.append(_entry(
            "scorecard", "OpenSSF Scorecard", "supply-chain", "report-only", "info",
            f"Score {scorecard['score']} out of 10 across {_plural(len(scorecard['checks']), 'check')}.",
            {"score": scorecard["score"], "checks": len(scorecard["checks"])}))
    return out


# --------------------------------------------------------------------- build


def build_report(inputs: ReportInputs) -> dict:
    """Pure function of the input files (plus the clock when generated_at is None)."""
    findings, timeline = _finding_entries(inputs)
    hypotheses = _hypothesis_entries(inputs.hypotheses)
    tests = _read_junit(inputs.junit)
    python_read = _read_pip_audit(inputs.pip_audit)
    python = python_read[0] if python_read else None
    npm = _read_npm_audit(inputs.npm_audit)
    threat_model = _read_threat_model(inputs.model, inputs.threat_findings)
    scorecard = _read_scorecard(inputs.scorecard)

    hyp_status = Counter(h["status"] for h in hypotheses)
    generated_at = inputs.generated_at or datetime.datetime.now(datetime.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    return {
        "schema": SCHEMA,
        "generated": {
            "at": generated_at,
            "repo_commit": inputs.repo_commit,
            "roomstudio_commit": inputs.roomstudio_commit,
        },
        "summary": {
            "findings": _finding_summary(findings),
            "tests": tests,
            "hypotheses": {
                "total": len(hypotheses),
                "untested": hyp_status["untested"],
                "under_review": hyp_status["under-review"],
                "confirmed": hyp_status["confirmed"],
                "refuted": hyp_status["refuted"],
            },
            "threat_model": threat_model,
        },
        "findings": findings,
        "hypotheses": hypotheses,
        "pipeline": _pipeline(inputs, tests, python_read, npm, threat_model, scorecard),
        "dependencies": {
            "python": python,
            "npm": {"by_severity": npm} if npm is not None else None,
            "status": "ok" if python is not None or npm is not None else "unavailable",
        },
        "scorecard": (
            {"status": "ok", **scorecard}
            if scorecard is not None
            else {"status": "unavailable", "score": None, "checks": []}
        ),
        "timeline": timeline,
    }


def copy_assets(site_public: Path) -> None:
    """Copy the generated data-flow diagram next to the data, for the dashboard to show."""
    target = Path(site_public) / "threat-model" / "dfd.svg"
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(REPO_ROOT / "threat-model" / "out" / "dfd.svg", target)


def _git_head(path: Path) -> str | None:
    try:
        res = subprocess.run(
            ["git", "-C", str(path), "rev-parse", "--short=7", "HEAD"],
            capture_output=True, text=True, timeout=10, check=True,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return res.stdout.strip() or None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Build the dashboard's report.json from pipeline output.")
    ap.add_argument("--reports", type=Path, default=REPO_ROOT / "reports")
    ap.add_argument("--out", type=Path, default=REPO_ROOT / "site" / "public" / "data" / "report.json")
    ap.add_argument("--site-public", type=Path, default=None,
                    help="where static assets go (default: two levels above --out's data folder)")
    ap.add_argument("--repo-commit")
    ap.add_argument("--roomstudio-commit")
    args = ap.parse_args(argv)

    inputs = ReportInputs.from_dirs(
        args.reports,
        repo_commit=args.repo_commit or _git_head(REPO_ROOT),
        roomstudio_commit=args.roomstudio_commit or _git_head(REPO_ROOT / "roomstudio"),
    )
    report = build_report(inputs)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    copy_assets(args.site_public or args.out.parent.parent)
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
