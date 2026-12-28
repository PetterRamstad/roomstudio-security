import copy
import json
import shutil
from dataclasses import replace
from pathlib import Path

import pytest

from tools.build_report import ReportInputs, build_report, copy_assets, main

FX = Path(__file__).parent / "fixtures"
REPO = Path(__file__).resolve().parents[2]


def full_inputs(**over) -> ReportInputs:
    base = ReportInputs(
        findings_dir=FX / "findings",
        hypotheses=FX / "hypotheses.yaml",
        model=FX / "model.json",
        threat_findings=FX / "threat-findings.json",
        finding_tests=FX / "finding-tests.json",
        junit=FX / "junit.xml",
        pip_audit=FX / "pip-audit.json",
        npm_audit=FX / "npm-audit.json",
        bandit=FX / "bandit.sarif",
        semgrep=FX / "semgrep.sarif",
        scorecard=FX / "scorecard.json",
        workflow_status=FX / "workflow-status.json",
        repo_commit="abcdef1",
        roomstudio_commit="1234567",
        generated_at="2026-12-20T10:00:00Z",
    )
    return replace(base, **over)


def pipe(report, pid):
    return next(p for p in report["pipeline"] if p["id"] == pid)


def test_schema_version_is_1():
    r = build_report(full_inputs())
    assert r["schema"] == 1
    assert r["generated"] == {
        "at": "2026-12-20T10:00:00Z",
        "repo_commit": "abcdef1",
        "roomstudio_commit": "1234567",
    }


def test_summary_counts_from_fixtures():
    s = build_report(full_inputs())["summary"]
    assert s["findings"] == {
        "total": 3, "open": 1, "fixed": 1, "withheld": 1, "accepted": 0,
        "by_severity": {"critical": 1, "high": 1, "medium": 0, "low": 1, "info": 0},
    }
    assert s["tests"] == {"passed": 2, "failed": 1, "xfailed": 1, "xpassed": 0, "skipped": 1, "errors": 1}
    assert s["hypotheses"] == {"total": 3, "untested": 1, "under_review": 0, "confirmed": 1, "refuted": 1}
    assert s["threat_model"] == {"elements": 3, "dataflows": 2, "boundaries": 1, "threats": 4}


def test_python_advisories_count_unique_ids_per_package():
    r = build_report(full_inputs())
    assert r["dependencies"]["python"] == [
        # PYSEC-2026-2 lists only fixes older than 11.1.0, so no newer version fixes it.
        {"package": "pillow", "version": "11.1.0", "advisories": 3, "fix": "13.0.0", "no_fix": 1},
        {"package": "starlette", "version": "0.45.3", "advisories": 1, "fix": "1.3.1", "no_fix": 0},
    ]
    assert r["dependencies"]["npm"] == {
        "by_severity": {"info": 0, "low": 0, "moderate": 1, "high": 2, "critical": 0}
    }
    assert r["dependencies"]["status"] == "ok"
    p = pipe(r, "pip-audit")
    assert p["counts"] == {"packages": 2, "advisories": 4, "known": 0, "untriaged": 4}
    assert p["status"] == "fail"  # no ignore list given: everything is untriaged
    n = pipe(r, "npm-audit")
    assert n["status"] == "fail" and n["counts"]["high"] == 2


def test_empty_npm_audit_passes():
    r = build_report(full_inputs(npm_audit=FX / "npm-audit-empty.json"))
    assert pipe(r, "npm-audit")["status"] == "pass"
    assert r["dependencies"]["npm"]["by_severity"]["high"] == 0


def test_withheld_finding_has_no_details():
    r = build_report(full_inputs())
    f = next(x for x in r["findings"] if x["id"] == "RS-002")
    assert f == {"id": "RS-002", "severity": "critical", "status": "withheld", "withheld": True}
    assert "tests/secret.py" not in json.dumps(r)
    # a withheld finding's dates are details too: no found date and no timeline events
    assert "2026-12-20" not in json.dumps(f)


def test_withheld_details_never_reach_the_report_even_if_parsed(monkeypatch):
    """Defence in depth: the parser rejects a leaky withheld file, but the generator strips anyway."""
    import tools.build_report as br
    from tools.findings import load_findings

    real = load_findings(FX / "findings")
    leaky = replace(
        real["RS-002"],
        title="SECRET-TITLE-DO-NOT-LEAK",
        body="## Summary\n\nSECRET-SUMMARY-DO-NOT-LEAK exploit via /api/secret.",
        cwe=79,
        cvss="CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N",
        asvs=("V5.1.1",),
        api=("API1:2023",),
        advisory="https://example.invalid/secret-advisory",
    )
    monkeypatch.setattr(br, "load_findings", lambda _d: {**real, "RS-002": leaky})
    r = build_report(full_inputs())
    f = next(x for x in r["findings"] if x["id"] == "RS-002")
    assert f == {"id": "RS-002", "severity": "critical", "status": "withheld", "withheld": True}
    blob = json.dumps(r)
    for leaked in ("SECRET-TITLE", "SECRET-SUMMARY", "secret-advisory", "tests/secret.py", "CWE", "V5.1.1", "API1:2023"):
        assert leaked not in blob
    # a withheld finding's dates are details too: no found date and no timeline events
    assert "2026-12-20" not in json.dumps(f)


def test_leaky_withheld_file_fails_the_build(tmp_path):
    from tools.findings import FindingError

    d = tmp_path / "findings"
    shutil.copytree(FX / "findings", d)
    p = d / "RS-002.md"
    p.write_text(p.read_text(encoding="utf-8") + "\nSECRET body\n", encoding="utf-8")
    with pytest.raises(FindingError, match="RS-002.md: a withheld finding"):
        build_report(full_inputs(findings_dir=d))


def test_no_timeline_event_references_a_withheld_finding():
    r = build_report(full_inputs())
    withheld = {x["id"] for x in r["findings"] if x["status"] == "withheld"}
    assert withheld == {"RS-002"}
    assert [e for e in r["timeline"] if e["finding"] in withheld] == []


def test_open_finding_entry_shape():
    f = next(x for x in build_report(full_inputs())["findings"] if x["id"] == "RS-001")
    assert set(f) == {"id", "severity", "status", "found", "fixed_in", "advisory", "title", "summary_md",
                      "body_md", "cvss", "cwe", "asvs", "api", "tests"}
    assert f["summary_md"] == "Four packages have advisories."
    assert f["body_md"].startswith("## Summary") and "Public details." in f["body_md"]
    assert f["cwe"] == 1395 and f["asvs"] == ["V15"] and f["api"] == ["API8:2023"]
    assert f["fixed_in"] is None and f["advisory"] == "https://example.invalid/advisory"


def test_summary_falls_back_to_first_paragraph():
    f = next(x for x in build_report(full_inputs())["findings"] if x["id"] == "RS-003")
    assert f["summary_md"] == "Body without a summary heading. Second sentence."
    assert f["fixed_in"] == "abc1234"


def test_finding_tests_are_attached_by_id():
    r = build_report(full_inputs())
    f1 = next(x for x in r["findings"] if x["id"] == "RS-001")
    assert f1["tests"] == [
        {"nodeid": "tests/a.py::t1", "outcome": "xfailed"},
        {"nodeid": "tests/a.py::t2", "outcome": "passed"},
    ]
    f3 = next(x for x in r["findings"] if x["id"] == "RS-003")
    assert f3["tests"] == []


def test_timeline_from_finding_dates():
    t = build_report(full_inputs())["timeline"]
    assert t == [
        {"date": "2026-12-10", "event": "found", "finding": "RS-003"},
        {"date": "2026-12-15", "event": "fixed", "finding": "RS-003"},
        {"date": "2026-12-19", "event": "found", "finding": "RS-001"},
    ]


def test_hypotheses_entries():
    h = build_report(full_inputs())["hypotheses"]
    assert [x["id"] for x in h] == ["H-01", "H-02", "H-03"]
    assert h[0] == {
        "id": "H-01", "title": "Upload parser crash", "priority": "high", "stride": ["D"],
        "status": "untested", "asvs": ["V5"], "api": ["API4:2023"], "other": ["ASI01"],
        "threats": [{"element": "RoomStudio API", "sid": "DS01"}],
    }


def test_sarif_counts_by_level_and_rule():
    r = build_report(full_inputs())
    b = pipe(r, "bandit")
    assert b["counts"]["by_level"] == {"error": 1, "warning": 1, "note": 2}
    assert b["counts"]["total"] == 4 and b["status"] == "fail"
    assert b["counts"]["top_rules"][0] == {"rule": "B101", "count": 2}
    s = pipe(r, "semgrep")
    assert s["counts"]["by_level"] == {"error": 0, "warning": 6, "note": 3}
    rules = s["counts"]["top_rules"]
    assert len(rules) == 5
    assert rules[0] == {"rule": "r.a", "count": 3} and rules[1] == {"rule": "r.b", "count": 2}
    assert s["status"] == "pass"  # no error-level results
    assert s["gate"] == "report-only"


def test_pytest_and_scorecard_and_threat_model_entries():
    r = build_report(full_inputs())
    assert pipe(r, "pytest")["status"] == "fail" and pipe(r, "pytest")["gate"] == "blocking"
    assert r["scorecard"] == {
        "status": "ok", "score": 7.4,
        "checks": [{"name": "Pinned-Dependencies", "score": 10}, {"name": "Code-Review", "score": -1},
                   {"name": "Maintained", "score": 0}],
    }
    # Scorecard has no pass mark: its status is informational and the card shows the score.
    assert pipe(r, "scorecard")["status"] == "info"
    assert pipe(r, "scorecard")["counts"]["score"] == 7.4
    tm = pipe(r, "threat-model")
    assert tm["status"] == "pass" and tm["counts"] == {"elements": 3, "dataflows": 2, "boundaries": 1, "threats": 4}


def test_workflow_status_feeds_codeql_and_gitleaks():
    r = build_report(full_inputs())
    assert pipe(r, "codeql")["status"] == "pass"
    assert pipe(r, "gitleaks")["status"] == "fail"
    assert pipe(r, "codeql")["summary"] == "The last workflow run passed."
    assert pipe(r, "gitleaks")["summary"] == "The last workflow run failed."
    r = build_report(full_inputs(workflow_status=None))
    assert pipe(r, "codeql")["status"] == "unavailable"
    assert pipe(r, "gitleaks")["status"] == "unavailable"


def test_pipeline_ids_and_order():
    ids = [p["id"] for p in build_report(full_inputs())["pipeline"]]
    assert ids == ["pytest", "pip-audit", "npm-audit", "bandit", "semgrep", "codeql", "gitleaks",
                   "threat-model", "scorecard"]


@pytest.mark.parametrize(
    "field,pid",
    [("junit", "pytest"), ("pip_audit", "pip-audit"), ("npm_audit", "npm-audit"), ("bandit", "bandit"),
     ("semgrep", "semgrep"), ("scorecard", "scorecard"), ("model", "threat-model"),
     ("threat_findings", "threat-model")],
)
def test_missing_and_invalid_inputs_are_marked_unavailable(field, pid, tmp_path):
    r = build_report(full_inputs(**{field: None}))
    assert pipe(r, pid)["status"] == "unavailable"
    assert pipe(r, pid)["counts"] == {}
    r = build_report(full_inputs(**{field: tmp_path / "does-not-exist"}))
    assert pipe(r, pid)["status"] == "unavailable"
    bad = tmp_path / "bad"
    bad.write_text("not json or xml {", encoding="utf-8")
    r = build_report(full_inputs(**{field: bad}))
    assert pipe(r, pid)["status"] == "unavailable"


def test_invalid_npm_json_is_unavailable_and_dependencies_degrade():
    r = build_report(full_inputs(npm_audit=FX / "npm-audit-invalid.json"))
    assert pipe(r, "npm-audit")["status"] == "unavailable"
    assert r["dependencies"]["npm"] is None
    assert r["dependencies"]["python"]  # python half still reported
    assert r["dependencies"]["status"] == "ok"
    r = build_report(full_inputs(npm_audit=None, pip_audit=None))
    assert r["dependencies"] == {"python": None, "npm": None, "status": "unavailable"}


def test_unavailable_sources_do_not_invent_numbers():
    r = build_report(full_inputs(junit=None, scorecard=None, finding_tests=None))
    assert r["summary"]["tests"] is None
    assert r["scorecard"] == {"status": "unavailable", "score": None, "checks": []}
    assert all(f["tests"] == [] for f in r["findings"] if not f.get("withheld"))


def test_output_is_deterministic_except_generated_at():
    a = build_report(full_inputs(generated_at="2026-01-01T00:00:00Z"))
    b = build_report(full_inputs(generated_at="2027-01-01T00:00:00Z"))
    assert a != b
    a["generated"]["at"] = b["generated"]["at"] = ""
    assert json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)
    assert json.dumps(a) == json.dumps(b)  # key order stable too


def test_generated_at_defaults_to_utc_now():
    r = build_report(full_inputs(generated_at=None))
    assert r["generated"]["at"].endswith("Z") and "T" in r["generated"]["at"]


def test_no_em_dashes_in_output():
    assert "\u2014" not in json.dumps(build_report(full_inputs()), ensure_ascii=False)


def test_real_repo_inputs_build():
    r = build_report(
        ReportInputs(
            findings_dir=REPO / "findings",
            hypotheses=REPO / "threat-model" / "hypotheses.yaml",
            model=REPO / "threat-model" / "out" / "model.json",
            threat_findings=REPO / "threat-model" / "out" / "findings.json",
        )
    )
    assert r["schema"] == 1
    assert r["summary"]["threat_model"] == {"elements": 17, "dataflows": 22, "boundaries": 5, "threats": 490}
    assert r["summary"]["hypotheses"]["total"] == 20
    assert any(f["id"] == "RS-001" for f in r["findings"])
    for pid in ("pytest", "pip-audit", "npm-audit", "bandit", "semgrep", "codeql", "gitleaks", "scorecard"):
        assert pipe(r, pid)["status"] == "unavailable"
    assert pipe(r, "threat-model")["status"] == "pass"
    json.dumps(r)


def test_cli_writes_report_and_copies_dfd(tmp_path, monkeypatch):
    reports = tmp_path / "reports"
    reports.mkdir()
    shutil.copy(FX / "junit.xml", reports / "junit.xml")
    out = tmp_path / "site" / "public" / "data" / "report.json"
    monkeypatch.chdir(REPO)
    assert main(["--reports", str(reports), "--out", str(out), "--repo-commit", "abc1234",
                 "--roomstudio-commit", "def5678", "--site-public", str(tmp_path / "site" / "public")]) == 0
    data = json.loads(out.read_text(encoding="utf-8"))
    assert data["generated"]["repo_commit"] == "abc1234" and data["generated"]["roomstudio_commit"] == "def5678"
    assert data["summary"]["tests"]["passed"] == 2
    assert (tmp_path / "site" / "public" / "threat-model" / "dfd.svg").read_bytes() == (
        REPO / "threat-model" / "out" / "dfd.svg").read_bytes()


def test_copy_assets_creates_directories(tmp_path):
    copy_assets(tmp_path / "pub")
    assert (tmp_path / "pub" / "threat-model" / "dfd.svg").is_file()


def test_pip_audit_all_triaged_passes_and_matches_aliases():
    # PYSEC-2026-1 is matched through its alias CVE-2026-0001 (as pip-audit --ignore-vuln does)
    r = build_report(full_inputs(pip_audit_ignore=FX / "ignore-all.txt"))
    p = pipe(r, "pip-audit")
    assert p["status"] == "pass"
    assert p["counts"] == {"packages": 2, "advisories": 4, "known": 4, "untriaged": 0}
    assert p["summary"] == "4 unique advisories in 2 packages: 4 tracked under RS-001, 0 untriaged."


def test_pip_audit_one_untriaged_fails():
    r = build_report(full_inputs(pip_audit_ignore=FX / "ignore-partial.txt"))
    p = pipe(r, "pip-audit")
    assert p["status"] == "fail"
    assert p["counts"]["known"] == 3 and p["counts"]["untriaged"] == 1


def test_pip_audit_missing_ignore_file_means_all_untriaged(tmp_path):
    r = build_report(full_inputs(pip_audit_ignore=tmp_path / "nope.txt"))
    assert pipe(r, "pip-audit")["counts"]["untriaged"] == 4
    assert pipe(r, "pip-audit")["status"] == "fail"


def test_npm_moderate_only_passes():
    r = build_report(full_inputs(npm_audit=FX / "npm-audit-moderate.json"))
    n = pipe(r, "npm-audit")
    assert n["status"] == "pass" and n["counts"]["moderate"] == 1 and n["counts"]["total"] == 1
    assert "0 high or critical, 1 lower severity" in n["summary"]


@pytest.mark.parametrize(
    "word,plural",
    [("advisory", "advisories"), ("unique advisory", "unique advisories"), ("package", "packages"),
     ("result", "results"), ("error", "errors"), ("warning", "warnings"), ("note", "notes"),
     ("expected failure", "expected failures"), ("element", "elements"), ("data flow", "data flows"),
     ("trust boundary", "trust boundaries"), ("threat", "threats"), ("check", "checks")],
)
def test_plural_helper_for_every_noun(word, plural):
    from tools.build_report import _plural

    assert _plural(0, word) == f"0 {plural}"
    assert _plural(1, word) == f"1 {word}"
    assert _plural(2, word) == f"2 {plural}"


def test_summaries_use_correct_plurals():
    r = build_report(full_inputs())
    assert pipe(r, "bandit")["summary"] == "4 results: 1 error, 1 warning, 2 notes."
    assert pipe(r, "pytest")["summary"] == "2 passed, 1 failed, 1 expected failure, 1 skipped, 1 error."
    assert pipe(r, "threat-model")["summary"] == (
        "3 elements, 2 data flows, 1 trust boundary, "
        "4 threats enumerated (pytm candidates, including project threats).")
    assert pipe(r, "scorecard")["summary"] == "Score 7.4 out of 10 across 3 checks."
    assert pipe(r, "npm-audit")["summary"] == "3 advisories: 2 high or critical, 1 lower severity."
    assert "advisorys" not in json.dumps(r)


def test_under_review_hypotheses_are_counted_and_kept(tmp_path):
    """A confirmed hypothesis whose finding is withheld is published as under-review."""
    text = (FX / "hypotheses.yaml").read_text(encoding="utf-8").replace("status: confirmed", "status: under-review")
    path = tmp_path / "hypotheses.yaml"
    path.write_text(text, encoding="utf-8")
    r = build_report(full_inputs(hypotheses=path))
    assert r["summary"]["hypotheses"] == {"total": 3, "untested": 1, "under_review": 1, "confirmed": 0, "refuted": 1}
    assert [h["status"] for h in r["hypotheses"]].count("under-review") == 1


def test_advisories_without_a_fix_are_counted_not_hidden(tmp_path):
    """RS-001: a Pillow advisory with no fixed version must not read as fixed by 13.0.0."""
    audit = {"dependencies": [{"name": "pillow", "version": "11.1.0", "vulns": [
        {"id": "A-1", "fix_versions": ["13.0.0"], "aliases": []},
        {"id": "A-2", "fix_versions": [], "aliases": ["GHSA-x"]},
        {"id": "A-2", "fix_versions": [], "aliases": []},  # pip-audit can repeat an entry
        {"id": "A-3", "aliases": []},
    ]}, {"name": "nofix", "version": "1.0", "vulns": [{"id": "B-1", "fix_versions": []}]}]}
    path = tmp_path / "pip-audit.json"
    path.write_text(json.dumps(audit), encoding="utf-8")
    rows = build_report(full_inputs(pip_audit=path))["dependencies"]["python"]
    assert rows == [
        {"package": "pillow", "version": "11.1.0", "advisories": 3, "fix": "13.0.0", "no_fix": 2},
        {"package": "nofix", "version": "1.0", "advisories": 1, "fix": None, "no_fix": 1},
    ]
