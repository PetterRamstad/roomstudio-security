import json

import pytest
import yaml


def make_project(
    pytester,
    status="open",
    marker_id="RS-001",
    test_body="assert True",
    fixed_in=None,
    write_finding=True,
):
    if write_finding:
        front = {
            "id": "RS-001",
            "title": "t",
            "severity": "high",
            "status": status,
            "found": "2026-12-19",
        }
        if fixed_in:
            front["fixed_in"] = fixed_in
        # A withheld file may hold only the placeholder title and no body (tools/findings.py).
        if status == "withheld":
            front["title"] = "Withheld"
        findings = pytester.mkdir("findings") if not (pytester.path / "findings").exists() else (
            pytester.path / "findings"
        )
        (findings / "RS-001.md").write_text(
            f"---\n{yaml.safe_dump(front)}---\n{'' if status == 'withheld' else 'Body.'}\n", encoding="utf-8"
        )
    pytester.makeconftest('pytest_plugins = ["tests.plugins.findings_plugin"]')
    pytester.makepyfile(
        test_x=f"""
        import pytest

        @pytest.mark.finding({marker_id!r})
        def test_x():
            {test_body}
        """
    )


def test_open_finding_test_is_strict_xfail(pytester):
    make_project(pytester, status="open", test_body="assert False")
    pytester.runpytest().assert_outcomes(xfailed=1)


def test_withheld_finding_test_is_strict_xfail(pytester):
    make_project(pytester, status="withheld", test_body="assert False")
    pytester.runpytest().assert_outcomes(xfailed=1)


def test_open_finding_that_passes_fails_with_instruction(pytester):
    make_project(pytester, status="open", test_body="assert True")
    r = pytester.runpytest()
    r.assert_outcomes(failed=1)
    r.stdout.fnmatch_lines(["*update findings/RS-001.md*"])


def test_fixed_finding_runs_normally(pytester):
    make_project(pytester, status="fixed", fixed_in="e819a6d", test_body="assert True")
    pytester.runpytest().assert_outcomes(passed=1)


def test_accepted_finding_runs_normally(pytester):
    make_project(pytester, status="accepted", test_body="assert True")
    pytester.runpytest().assert_outcomes(passed=1)


def test_unknown_finding_id_is_usage_error(pytester):
    make_project(pytester, status="open", marker_id="RS-999", test_body="assert True")
    r = pytester.runpytest()
    assert r.ret == pytest.ExitCode.USAGE_ERROR
    r.stderr.fnmatch_lines(["*test_x.py::test_x: no findings/RS-999.md in findings_dir*"])


def test_malformed_finding_id_is_usage_error(pytester):
    for bad in ("rs-001", "RS-1", "", "RS-001\n"):
        make_project(pytester, status="open", marker_id=bad, test_body="assert True")
        r = pytester.runpytest()
        assert r.ret == pytest.ExitCode.USAGE_ERROR
        r.stderr.fnmatch_lines(["*finding id * does not match RS-NNN*"])


def test_marker_without_argument_is_usage_error(pytester):
    make_project(pytester, status="open")
    pytester.makepyfile(
        test_x="""
        import pytest

        @pytest.mark.finding
        def test_x():
            pass
        """
    )
    r = pytester.runpytest()
    assert r.ret == pytest.ExitCode.USAGE_ERROR
    r.stderr.fnmatch_lines(["*finding marker needs exactly one argument*"])


def test_missing_findings_dir_is_usage_error(pytester):
    make_project(pytester, write_finding=False)
    r = pytester.runpytest()
    assert r.ret == pytest.ExitCode.USAGE_ERROR
    r.stderr.fnmatch_lines(["*findings_dir*findings does not exist or is not a directory*"])


def test_invalid_finding_file_is_usage_error(pytester):
    make_project(pytester, status="open")
    (pytester.path / "findings" / "RS-002.md").write_text("no front matter\n", encoding="utf-8")
    r = pytester.runpytest()
    assert r.ret == pytest.ExitCode.USAGE_ERROR
    r.stderr.fnmatch_lines(["*RS-002.md*missing front matter*"])


def test_report_written(pytester):
    make_project(pytester, status="open", test_body="assert False")
    pytester.runpytest()
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert data == [{"finding": "RS-001", "nodeid": "test_x.py::test_x", "outcome": "xfailed"}]


def test_report_records_strict_xpass_as_failed(pytester):
    make_project(pytester, status="open", test_body="assert True")
    pytester.runpytest()
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert data[0]["outcome"] == "failed"


def test_report_records_passed_and_skipped_and_ignores_unmarked(pytester):
    make_project(pytester, status="fixed", fixed_in="e819a6d")
    pytester.makepyfile(
        test_x="""
        import pytest

        @pytest.mark.finding("RS-001")
        def test_ok():
            pass

        @pytest.mark.finding("RS-001")
        @pytest.mark.skip(reason="no")
        def test_skipped():
            pass

        def test_unmarked():
            pass
        """
    )
    pytester.runpytest()
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert {(d["nodeid"], d["outcome"]) for d in data} == {
        ("test_x.py::test_ok", "passed"),
        ("test_x.py::test_skipped", "skipped"),
    }


def test_report_is_empty_list_without_marked_tests(pytester):
    make_project(pytester, status="open")
    pytester.makepyfile(test_x="def test_x():\n    pass\n")
    pytester.runpytest().assert_outcomes(passed=1)
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert data == []


def test_module_level_marker_with_parametrize(pytester):
    make_project(pytester, status="open")
    pytester.makepyfile(
        test_x="""
        import pytest

        pytestmark = pytest.mark.finding("RS-001")

        @pytest.mark.parametrize("n", [1, 2])
        def test_x(n):
            assert False
        """
    )
    pytester.runpytest().assert_outcomes(xfailed=2)
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert len(data) == 2 and {d["outcome"] for d in data} == {"xfailed"}


def test_fixture_error_in_open_finding_test_is_an_error_not_xfail(pytester):
    make_project(pytester, status="open")
    pytester.makepyfile(
        test_x="""
        import pytest

        @pytest.fixture
        def broken():
            raise RuntimeError("fixture broke")

        @pytest.mark.finding("RS-001")
        def test_x(broken):
            assert False
        """
    )
    pytester.runpytest().assert_outcomes(errors=1)
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert data == [{"finding": "RS-001", "nodeid": "test_x.py::test_x", "outcome": "failed"}]


def test_non_assert_exception_in_open_finding_test_fails(pytester):
    make_project(pytester, status="open", test_body="undefined_name")
    pytester.runpytest().assert_outcomes(failed=1)
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert data == [{"finding": "RS-001", "nodeid": "test_x.py::test_x", "outcome": "failed"}]


def test_pytest_fail_in_open_finding_test_fails(pytester):
    make_project(pytester, status="open", test_body='pytest.fail("not an assert")')
    pytester.runpytest().assert_outcomes(failed=1)


def test_assert_in_fixture_of_open_finding_test_is_recorded_as_xfailed(pytester):
    make_project(pytester, status="open")
    pytester.makepyfile(
        test_x="""
        import pytest

        @pytest.fixture
        def precondition():
            assert False, "vulnerable setting is still present"

        @pytest.mark.finding("RS-001")
        def test_x(precondition):
            pass
        """
    )
    pytester.runpytest().assert_outcomes(xfailed=1)
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert data == [{"finding": "RS-001", "nodeid": "test_x.py::test_x", "outcome": "xfailed"}]
