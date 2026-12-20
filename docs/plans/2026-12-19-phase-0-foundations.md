# Phase 0: Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up `roomstudio-security` with RoomStudio as a pinned submodule, an isolated pytest harness, a findings registry linked to tests, the first finding (RS-001, vulnerable dependencies) and a CI security pipeline (tests, SAST, dependency audit, secret scanning, Scorecard).

**Architecture:** RoomStudio is imported in-process from the `roomstudio/` submodule with all state redirected to a temp directory. Findings live as Markdown files with YAML front matter; a pytest plugin reads them so that a test marked with an open finding runs as a strict expected failure, which turns CI red the moment the bug is fixed without the finding being updated. GitHub Actions run each security tool in its own workflow, pinned by commit SHA, with minimal permissions.

**Tech Stack:** Python 3.11, pytest 9, FastAPI TestClient, PyYAML, packaging, Bandit (SARIF), Semgrep, CodeQL, pip-audit, npm audit, Gitleaks, OpenSSF Scorecard, GitHub Actions.

**Spec:** `docs/design/2026-12-19-roomstudio-security-design.md` (sections 4.5, 5.1, 5.2, 5.3, 8, 11, 12 phase 0)

## Global Constraints

- Python 3.11 in CI and locally.
- RoomStudio submodule pinned to `e819a6d` (`docs: update case study link after repo rename`, 19 Dec 2026).
- Every GitHub Action pinned by full commit SHA with the version in a trailing comment:
  - `actions/checkout` v7.0.1 `3d3c42e5aac5ba805825da76410c181273ba90b1`
  - `actions/setup-python` v7.1.0 `6d4fd22b20465ccc0f7354476588e8df7c9ca0e0`
  - `actions/upload-artifact` v7.0.2 `cf430e030ddbb5b0abf93d22962f4752f3646cd9`
  - `github/codeql-action/*` v4.39.7 `536ab0cf61cdc964bbc218ac93b5274e7c297b2c`
  - `gitleaks/gitleaks-action` v3.0.0 `e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e`
  - `ossf/scorecard-action` v2.6.0 `23f22cd43608bae7a1f1fa2603d7314dee9538a5`
- Workflow-level `permissions: {}` or `read-all`; each job asks only for what it needs.
- No repository secrets (public repo on a personal account; Gitleaks needs no license key there).
- Tests never write inside `roomstudio/`.
- User-facing prose (README, SECURITY.md, finding files) uses no em dashes.
- Commits are authored by the repo's configured identity (`PetterRamstad <127223451+PetterRamstad@users.noreply.github.com>`, already set in `.git/config`); never add AI co-author trailers or change the identity.
- Finding IDs match `^RS-\d{3}$`. Severities: `critical | high | medium | low | info`. Statuses: `open | withheld | fixed | accepted`.

## Review Focus

1. **A developer's own `roomstudio/.env.local`** (RoomStudio loads it at import) must not leak a real token or deployment mode into tests. Pinned in Task 1: `test_conftest_env_wins_over_dotenv`.
2. **A fresh clone without `--recursive`** must fail with an instruction, not an ImportError. Pinned in Task 1: `test_missing_submodule_gives_instruction`.
3. **Finding files saved on Windows** (CRLF, UTF-8 BOM) must still parse. Pinned in Task 2: `test_crlf_and_bom_are_accepted`.
4. **A bug fixed in RoomStudio while its finding still says `open`** must fail CI with a message saying which file to update. Pinned in Task 3: `test_open_finding_that_passes_fails_with_instruction`.
5. **A marker with no ID or a malformed ID** (`rs-001`, `RS-1`) must be a collection error, not a silently unlinked test. Pinned in Task 3: `test_malformed_finding_id_is_usage_error`.

---

## File Structure

```
roomstudio-security/
├─ .gitmodules                         Task 1
├─ roomstudio/                         Task 1 (submodule @ e819a6d)
├─ pyproject.toml                      Task 1 (pytest config, markers)
├─ requirements-dev.txt                Task 1 (+ Task 2, 4 additions)
├─ README.md                           Task 1
├─ SECURITY.md                         Task 1
├─ LICENSE                             Task 1 (MIT)
├─ tests/
│  ├─ conftest.py                      Task 1 (env isolation, fixtures), Task 3 (plugin registration)
│  ├─ harness.py                       Task 1 (require_submodule)
│  ├─ test_harness.py                  Task 1
│  ├─ plugins/findings_plugin.py       Task 3
│  ├─ test_findings_plugin.py          Task 3
│  ├─ tools/test_findings.py           Task 2
│  └─ supply_chain/test_rs001_dependencies.py   Task 4
├─ tools/
│  ├─ __init__.py                      Task 2
│  └─ findings.py                      Task 2
├─ findings/
│  ├─ TEMPLATE.md                      Task 2
│  └─ RS-001.md                        Task 4
├─ ops/github.md                       Task 5
└─ .github/
   ├─ dependabot.yml                   Task 5
   └─ workflows/ tests.yml deps.yml sast.yml secrets.yml scorecard.yml   Task 5
```

---

### Task 1: Isolated test harness around the RoomStudio submodule

**Files:**
- Create: `.gitmodules`, `roomstudio/` (submodule), `pyproject.toml`, `requirements-dev.txt`, `README.md`, `SECURITY.md`, `LICENSE`, `tests/conftest.py`, `tests/harness.py`, `tests/test_harness.py`

**Interfaces:**
- Produces:
  - `tests.harness.ROOMSTUDIO_ROOT: Path` (repo root / `roomstudio`)
  - `tests.harness.require_submodule(root: Path) -> None` raises `pytest.UsageError` with text containing `git submodule update --init` when `root / "backend" / "app.py"` is missing.
  - Fixtures in `tests/conftest.py`: `app` (session scope, the RoomStudio `FastAPI` instance), `client` (function scope, `fastapi.testclient.TestClient(app)`), `state_dir` (session scope, `Path` of the temp dir holding DB and artifacts).
  - Env set at conftest import, before `backend.app` is imported: `ROOMSTUDIO_API_TOKEN=""`, `ROOMSTUDIO_DEPLOYMENT_MODE="local"`, `CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"`, `ROOMSTUDIO_DB_PATH=<state_dir>/roomstudio.sqlite3`, `ROOMSTUDIO_ARTIFACT_ROOT=<state_dir>/artifacts`.
  - Note for later phases: RoomStudio's middleware reads deployment env on every request, so tests can switch modes with `monkeypatch.setenv` without re-importing the app.

- [ ] **Step 1: Confirm you are on branch `phase-0-foundations`** (the controller already committed the design doc and this plan to `main` and created the branch)

Run: `git branch --show-current`
Expected: `phase-0-foundations`

- [ ] **Step 2: Add the submodule pinned to e819a6d**

```bash
git submodule add https://github.com/PetterRamstad/RoomStudio roomstudio
git -C roomstudio checkout e819a6d
```

Expected: `git submodule status` shows `e819a6d...  roomstudio`.

- [ ] **Step 3: Write `pyproject.toml` and `requirements-dev.txt`**

`pyproject.toml` `[tool.pytest.ini_options]`: `testpaths = ["tests"]`, `addopts = "-ra --strict-markers"`, `pythonpath = [".", "roomstudio"]`, marker line `finding(id): links a test to findings/<id>.md`.
`requirements-dev.txt` pins exact versions: `pytest`, `PyYAML`, `packaging`, `bandit[sarif]`, `pip-audit` (latest releases at time of writing; record them).

- [ ] **Step 4: Write the failing tests in `tests/test_harness.py`**

```python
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
```

- [ ] **Step 5: Run to verify they fail**

Run: `python -m pytest tests/test_harness.py -v`
Expected: errors (fixtures `client`, `state_dir`, `app` and `tests.harness` not found).

- [ ] **Step 6: Implement `tests/harness.py` and `tests/conftest.py`**

`conftest.py` sets the env block above with `os.environ[...] = ...` at module top (plain assignment, so it beats RoomStudio's dotenv load, which does not override existing variables), calls `require_submodule(ROOMSTUDIO_ROOT)`, then imports `backend.app` inside the session `app` fixture. `state_dir` comes from `tempfile.mkdtemp(prefix="rs-sec-")` created at conftest import (it must exist before the env is set).

- [ ] **Step 7: Run to verify they pass**

Run: `python -m pip install -r roomstudio/backend/requirements.txt -r requirements-dev.txt && python -m pytest tests/test_harness.py -v`
Expected: `4 passed`.

- [ ] **Step 8: Write `README.md`, `SECURITY.md` and `LICENSE`**

LICENSE: the standard MIT text with `Copyright (c) 2026 Petter Kjørrefjord Ramstad`.

README: one-paragraph story (what RoomStudio is, what this repo does), status table of phases 0 to 7 from spec section 12 with phase 0 "in progress", how to run (`git clone --recursive`, install, `pytest`), link to the design doc. SECURITY.md: report issues in either repo through GitHub private vulnerability reporting on the affected repo; do not open public issues for unfixed vulnerabilities; findings are published only after a fix (spec section 9).

- [ ] **Step 9: Commit**

```bash
git add .gitmodules roomstudio pyproject.toml requirements-dev.txt README.md SECURITY.md LICENSE tests/conftest.py tests/harness.py tests/test_harness.py
git commit -m "test: isolated harness around pinned RoomStudio submodule"
```

---

### Task 2: Findings registry

**Files:**
- Create: `tools/__init__.py`, `tools/findings.py`, `findings/TEMPLATE.md`, `tests/tools/test_findings.py`
- Modify: `requirements-dev.txt` (PyYAML already added in Task 1)

**Interfaces:**
- Produces (`tools/findings.py`):
  - `class FindingError(ValueError)`
  - `@dataclass(frozen=True) class Finding`: `id: str`, `title: str`, `severity: str`, `status: str`, `found: datetime.date`, `cwe: int | None`, `cvss: str | None`, `asvs: tuple[str, ...]`, `api: tuple[str, ...]`, `fixed_in: str | None`, `advisory: str | None`, `body: str`
  - `parse_finding(path: Path) -> Finding`
  - `load_findings(directory: Path) -> dict[str, Finding]` (skips `TEMPLATE.md`, keys are IDs)
- Rules: front matter between the first two `---` lines; `id` must equal the file stem; `severity` and `status` from the Global Constraints sets; `status: fixed` requires `fixed_in` (7 to 40 hex chars); `cvss`, when present, starts with `CVSS:4.0/`; strip a UTF-8 BOM and normalize CRLF before parsing.

- [ ] **Step 1: Write the failing tests in `tests/tools/test_findings.py`**

Each test writes a small finding file into `tmp_path` with a helper `write(tmp_path, name, front_matter: dict, body="Summary.")`.

```python
def test_parses_valid_finding(tmp_path):
    f = parse_finding(write(tmp_path, "RS-001.md", VALID))
    assert f.id == "RS-001" and f.severity == "high" and f.status == "open"
    assert f.found == date(2026, 12, 19) and f.body.strip() == "Summary."

def test_id_must_match_filename(tmp_path):
    with pytest.raises(FindingError, match="RS-002"):
        parse_finding(write(tmp_path, "RS-002.md", VALID))

def test_rejects_unknown_severity(tmp_path):
    with pytest.raises(FindingError, match="severity"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "severity": "severe"}))

def test_fixed_requires_fixed_in(tmp_path):
    with pytest.raises(FindingError, match="fixed_in"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "status": "fixed"}))

def test_cvss_must_be_v4(tmp_path):
    with pytest.raises(FindingError, match="CVSS:4.0"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "cvss": "CVSS:3.1/AV:N"}))

def test_crlf_and_bom_are_accepted(tmp_path):
    p = write(tmp_path, "RS-001.md", VALID)
    p.write_bytes(b"\xef\xbb\xbf" + p.read_bytes().replace(b"\n", b"\r\n"))
    assert parse_finding(p).id == "RS-001"

def test_load_findings_skips_template(tmp_path):
    write(tmp_path, "RS-001.md", VALID); (tmp_path / "TEMPLATE.md").write_text("x")
    assert list(load_findings(tmp_path)) == ["RS-001"]
```

`VALID = {"id": "RS-001", "title": "t", "severity": "high", "status": "open", "found": "2026-12-19"}`

- [ ] **Step 2: Run to verify they fail**

Run: `python -m pytest tests/tools/test_findings.py -v`
Expected: ImportError for `tools.findings`.

- [ ] **Step 3: Implement `tools/findings.py`**

Use `yaml.safe_load` only (never `yaml.load`). Error messages name the file and the bad field.

- [ ] **Step 4: Run to verify they pass**

Run: `python -m pytest tests/tools/test_findings.py -v`
Expected: `7 passed`.

- [ ] **Step 5: Write `findings/TEMPLATE.md`**

Front matter with every field from the dataclass (commented examples), then body sections in this order: Summary (plain language, 2 to 4 sentences), Impact, Affected component, Reproduction (test node ID), Fix, Timeline, References.

- [ ] **Step 6: Commit**

```bash
git add tools findings/TEMPLATE.md tests/tools
git commit -m "feat: findings registry with validated front matter"
```

---

### Task 3: pytest plugin linking tests to findings

**Files:**
- Create: `tests/plugins/__init__.py`, `tests/plugins/findings_plugin.py`, `tests/test_findings_plugin.py`
- Modify: `tests/conftest.py` (add `pytest_plugins = ["tests.plugins.findings_plugin", "pytester"]`)

**Interfaces:**
- Consumes: `tools.findings.load_findings`, `Finding.status` (Task 2)
- Produces:
  - Marker usage: `@pytest.mark.finding("RS-001")`
  - Ini option `findings_dir` (default `findings`, relative to rootdir)
  - Report file `reports/finding-tests.json`: JSON list of `{"finding": "RS-001", "nodeid": str, "outcome": "passed" | "failed" | "xfailed" | "xpassed" | "skipped"}`; the dashboard (phase 2) and `proof.yml` (phase 5) read this.
- Behavior:
  - Marker ID not matching `^RS-\d{3}$`, missing, or not present in `findings_dir` raises `pytest.UsageError` at collection.
  - Status `open` or `withheld`: the item gets `pytest.mark.xfail(strict=True, reason=...)`. The reason text is `"<ID> is <status>: if this test now passes, the bug is fixed; update findings/<ID>.md (status: fixed, fixed_in: <sha>)"`.
  - Status `fixed` or `accepted`: test runs normally.

- [ ] **Step 1: Write the failing tests using `pytester`**

Each test writes `findings/RS-001.md` (via a helper using Task 2's valid front matter with the given status), copies the plugin in with `pytester.makeconftest('pytest_plugins = ["tests.plugins.findings_plugin"]')` (with the repo root on `sys.path`) and a test file.

```python
def test_open_finding_test_is_strict_xfail(pytester):
    setup(pytester, status="open", test_body="assert False")
    pytester.runpytest().assert_outcomes(xfailed=1)

def test_open_finding_that_passes_fails_with_instruction(pytester):
    setup(pytester, status="open", test_body="assert True")
    r = pytester.runpytest()
    r.assert_outcomes(failed=1)
    r.stdout.fnmatch_lines(["*update findings/RS-001.md*"])

def test_fixed_finding_runs_normally(pytester):
    setup(pytester, status="fixed", fixed_in="e819a6d", test_body="assert True")
    pytester.runpytest().assert_outcomes(passed=1)

def test_unknown_finding_id_is_usage_error(pytester):
    setup(pytester, status="open", marker_id="RS-999", test_body="assert True")
    assert pytester.runpytest().ret == pytest.ExitCode.USAGE_ERROR

def test_malformed_finding_id_is_usage_error(pytester):
    for bad in ("rs-001", "RS-1", ""):
        setup(pytester, status="open", marker_id=bad, test_body="assert True")
        assert pytester.runpytest().ret == pytest.ExitCode.USAGE_ERROR

def test_report_written(pytester):
    setup(pytester, status="open", test_body="assert False")
    pytester.runpytest()
    data = json.loads((pytester.path / "reports" / "finding-tests.json").read_text())
    assert data == [{"finding": "RS-001", "nodeid": "test_x.py::test_x", "outcome": "xfailed"}]
```

- [ ] **Step 2: Run to verify they fail**

Run: `python -m pytest tests/test_findings_plugin.py -v`
Expected: failures (plugin module missing).

- [ ] **Step 3: Implement `tests/plugins/findings_plugin.py`**

Hooks: `pytest_addoption` (ini `findings_dir`), `pytest_configure` (load findings once, store on `config.stash`), `pytest_collection_modifyitems` (validate and add xfail), `pytest_runtest_logreport` (record outcome from the `call` phase, or `setup` when skipped; strict-xpass shows as `failed`), `pytest_sessionfinish` (write the JSON, creating `reports/`).

- [ ] **Step 4: Run to verify they pass**

Run: `python -m pytest tests/test_findings_plugin.py -v`
Expected: `6 passed`.

- [ ] **Step 5: Run the whole suite**

Run: `python -m pytest`
Expected: all pass; `reports/finding-tests.json` written (empty list).

- [ ] **Step 6: Commit** (add `reports/` to `.gitignore` in this commit)

```bash
git add tests/plugins tests/test_findings_plugin.py tests/conftest.py .gitignore
git commit -m "feat: pytest plugin linking exploit tests to findings"
```

---

### Task 4: RS-001, vulnerable dependencies

**Files:**
- Create: `findings/RS-001.md`, `tests/supply_chain/__init__.py`, `tests/supply_chain/test_rs001_dependencies.py`

**Interfaces:**
- Consumes: marker and plugin (Task 3), `ROOMSTUDIO_ROOT` (Task 1), `packaging.version.Version`, `packaging.requirements.Requirement`, `importlib.metadata.version`
- Values from the spec (section 4.5): Pillow `>= 13.0.0`, Starlette `>= 1.3.1`, python-dotenv `>= 1.2.2`; pytest must not appear in `roomstudio/backend/requirements.txt`.

- [ ] **Step 1: Write `findings/RS-001.md`**

Front matter: `id: RS-001`, `title: Known-vulnerable Python dependencies`, `severity: high`, `status: open`, `found: 2026-12-19`, `cwe: 1395`, `asvs: ["V15"]`, `api: ["API8:2023"]`. Body per TEMPLATE: summary of the 19 Dec 2026 pip-audit result (65 unique advisories across 4 packages: Pillow 11.1.0 has 56, Starlette 0.45.3 through FastAPI 0.115.8 has 7, python-dotenv 1.0.1 and pytest 8.3.4 one each; npm audit 1 moderate), the version floors above, and note that triage of which advisories are reachable is phase 3 work. Re-run `pip-audit -r roomstudio/backend/requirements.txt` before writing and use the current numbers if they changed.

- [ ] **Step 2: Write the tests (they assert the secure state)**

```python
pytestmark = pytest.mark.finding("RS-001")

@pytest.mark.parametrize("dist,floor", [("pillow", "13.0.0"), ("starlette", "1.3.1"), ("python-dotenv", "1.2.2")])
def test_runtime_dependency_is_patched(dist, floor):
    assert Version(version(dist)) >= Version(floor)

def test_pytest_not_in_runtime_requirements():
    reqs = (ROOMSTUDIO_ROOT / "backend" / "requirements.txt").read_text().splitlines()
    names = {Requirement(l).name.lower() for l in reqs if l.strip() and not l.lstrip().startswith("#")}
    assert "pytest" not in names
```

- [ ] **Step 3: Run and verify they are recorded as expected failures**

Run: `python -m pytest tests/supply_chain -v`
Expected: `4 xfailed`, each with the RS-001 reason text.

- [ ] **Step 4: Commit**

```bash
git add findings/RS-001.md tests/supply_chain
git commit -m "test(RS-001): record vulnerable RoomStudio dependencies"
```

---

### Task 5: CI security pipeline

**Files:**
- Create: `.github/workflows/tests.yml`, `deps.yml`, `sast.yml`, `secrets.yml`, `scorecard.yml`, `.github/dependabot.yml`, `ops/github.md`

**Interfaces:**
- Consumes: pytest suite (Tasks 1 to 4), `requirements-dev.txt`
- Produces artifacts later phases read: `reports/finding-tests.json` (tests.yml), `reports/roomstudio-pip-audit.json`, `reports/roomstudio-npm-audit.json` (deps.yml), SARIF in GitHub code scanning (sast, secrets, scorecard).

All workflows: `on: push` to `main`, `pull_request`, plus `schedule` nightly (`0 3 * * *`) for deps and sast and weekly for scorecard; checkout with `submodules: true` and `persist-credentials: false`; actions pinned by the SHAs in Global Constraints.

- [ ] **Step 1: Write `tests.yml`**

Job `pytest`: setup-python 3.11, `pip install -r roomstudio/backend/requirements.txt -r requirements-dev.txt`, `python -m pytest`, upload `reports/` as artifact `finding-tests`. Permissions: `contents: read`.

- [ ] **Step 2: Write `deps.yml`**

Job `audit`: (1) **blocking** `pip-audit -r requirements-dev.txt --strict` on this repo's own tooling; (2) **report only** `pip-audit -r roomstudio/backend/requirements.txt -f json -o reports/roomstudio-pip-audit.json || true` (RS-001's tests are the gate for these); (3) report only `npm audit --package-lock-only --json` in `roomstudio/` to `reports/roomstudio-npm-audit.json`; upload `reports/`. Permissions: `contents: read`.

- [ ] **Step 3: Write `sast.yml`**

Jobs: `codeql` (matrix `python`, `javascript-typescript`; init, analyze; permissions `security-events: write`, `contents: read`, `actions: read`), `bandit` (`bandit -r roomstudio/backend roomstudio/scripts -f sarif -o bandit.sarif --exit-zero`, upload with `codeql-action/upload-sarif`, `category: bandit`), `semgrep` (container `semgrep/semgrep`, `semgrep scan --sarif --output semgrep.sarif` with the rulesets confirmed in Step 4, upload with `category: semgrep`). Bandit and Semgrep are report-only in phase 0; the gate is added after baseline triage in phase 3 (spec 5.3).

- [ ] **Step 4: Confirm Semgrep rulesets locally**

Run: `pip install semgrep && semgrep scan --config p/python --config p/typescript --config p/react --config p/secrets --metrics=off roomstudio --quiet | tail -5`
Expected: scan completes; drop any ruleset that errors as unknown and list the final set in the workflow.

- [ ] **Step 5: Write `secrets.yml`**

Job `gitleaks`: checkout with `fetch-depth: 0`, `gitleaks/gitleaks-action` with `GITHUB_TOKEN` env. Read the v3.0.0 README at the pinned SHA first and follow its input names (v3 changed from v2). Permissions: `contents: read`, `pull-requests: write` only if the README requires it for PR comments.

- [ ] **Step 6: Write `scorecard.yml`**

Per the scorecard-action README at the pinned SHA: triggers `push` to `main`, `branch_protection_rule`, weekly `schedule`; top-level `permissions: read-all`; job permissions `security-events: write`, `id-token: write`; `publish_results: true`; upload SARIF. Checkout without submodules (Scorecard grades this repo).

- [ ] **Step 7: Write `.github/dependabot.yml`**

Ecosystems: `github-actions` (directory `/`) and `pip` (directory `/`, file `requirements-dev.txt`), weekly, grouped minor and patch updates.

- [ ] **Step 8: Lint the workflows**

Run: `pip install actionlint-py && actionlint`
Expected: no output (exit 0).

- [ ] **Step 9: Write `ops/github.md`**

Record of repository security settings, one checkbox each. The controller (not the task implementer) applies them through the GitHub API with the owner's approval and ticks them; account-level items (2FA) stay for the owner: passkey or security-key 2FA; on both repos enable private vulnerability reporting, secret scanning push protection, Dependabot alerts; on `roomstudio-security` branch protection for `main` requiring PRs and the checks `pytest`, `audit`, `codeql (python)`, `codeql (javascript-typescript)`, `gitleaks`; enable GitHub Pages with source "GitHub Actions" (used in phase 2).

- [ ] **Step 10: Commit, push the branch, open a PR, and confirm CI** (controller step; merging happens after the final review)

```bash
git add .github ops/github.md
git commit -m "ci: tests, dependency audit, SAST, secret scanning and Scorecard"
git push -u origin phase-0-foundations
gh pr create --title "Phase 0: foundations" --body-file <summary of tasks 1 to 5>
gh pr checks --watch
```

Expected: `pytest`, `audit`, `codeql`, `bandit`, `semgrep`, `gitleaks` green (Scorecard runs only on `main`). Fix and re-push until green.

---

## Self-Review

- **Spec coverage (phase 0 row of section 12):** repo hygiene (Task 1 README/SECURITY, Task 5 ops/github, dependabot), submodule (Task 1), pytest harness (Task 1), SAST (Task 5), dependency and secret scanning (Task 5), Scorecard (Task 5), F-01 recorded as RS-001 (Task 4), exploit-test pattern of 5.2 (Tasks 3 and 4). Deliberately not here: threat model (phase 1), dashboard and `build_report.py` (phase 2), hypothesis tests H-01 to H-20 (phase 3), ZAP, Schemathesis and fuzzing (phase 4), `proof.yml` (phase 5).
- **Deviation from spec 5.3, by design:** Bandit and Semgrep are report-only until phase 3 triage; RoomStudio's pip-audit is report-only because RS-001's strict-xfail tests are the gate.
- **Types:** `Finding`, `load_findings`, `ROOMSTUDIO_ROOT`, marker name `finding`, report path `reports/finding-tests.json` are used consistently across Tasks 1 to 5.
