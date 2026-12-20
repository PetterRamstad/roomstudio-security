# Phase 1: Threat Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Model RoomStudio's architecture as code with OWASP pytm, generate its data-flow diagram and threat list, link every security hypothesis H-01 to H-20 to modelled threats, and keep the model honest in CI.

**Architecture:** `threat-model/tm.py` defines the model in a side-effect-free `build_model()`. `threat-model/build.py` merges pytm's threat library with a small project threat file, runs pytm and writes deterministic text outputs (`dfd.dot`, `findings.json`, `model.json`) plus a rendered `dfd.svg`. `threat-model/hypotheses.yaml` is the hypothesis register from spec 4.4; `tools/hypotheses.py` validates it against the generated outputs. A CI job regenerates the outputs and fails if the committed text outputs are stale.

**Tech Stack:** Python 3.11, OWASP pytm 1.4.1, Graphviz `dot`, PyYAML, pytest, GitHub Actions.

**Spec:** `docs/design/2026-12-19-roomstudio-security-design.md` (sections 3, 4.1 to 4.4, 7 rules of engagement, 8 threat-model.yml, 11, 12 phase 1)

## Global Constraints

- Same constraints as phase 0: Python 3.11; actions pinned by full SHA with version comment (`actions/checkout` v7.0.1 `3d3c42e5aac5ba805825da76410c181273ba90b1`, `actions/setup-python` v7.1.0 `6d4fd22b20465ccc0f7354476588e8df7c9ca0e0`, `actions/upload-artifact` v7.0.2 `cf430e030ddbb5b0abf93d22962f4752f3646cd9`); `permissions: {}` at workflow level and minimal per job; `persist-credentials: false`; no secrets; commits authored by the configured identity with no AI trailers; no em dashes in prose; nothing under `roomstudio/` modified; tests never write inside `roomstudio/`.
- pytm pinned at `pytm==1.4.1` in `requirements-dev.txt`.
- Install order everywhere: RoomStudio requirements first, then `requirements-dev.txt`.
- Hypothesis IDs `^H-[0-9]{2}$`, exactly H-01 to H-20. STRIDE letters from `S T R I D E`. Priorities `critical | high | medium | low`, matching spec 4.4: H-01 critical; H-02, H-03, H-04, H-05, H-06 high; H-07 to H-14, H-16, H-17, H-18 medium; H-15, H-19, H-20 low.
- Project-specific threats use SIDs `^RS[0-9]{2}$` and live in `threat-model/threats-extra.json`, in pytm's threat-library format.
- Committed generated outputs: `threat-model/out/dfd.dot`, `findings.json`, `model.json` (must be byte-identical when regenerated) and `dfd.svg` (rendered, not diff-checked, because Graphviz versions differ).

## Review Focus

1. **pytm's `TM` is a process-wide singleton.** Building the model twice in one process (tests do) must not duplicate elements. Pinned in Task 1: `test_build_model_twice_is_identical`.
2. **Non-deterministic output** (set ordering, timestamps, absolute paths) would make the CI staleness check flaky. Pinned in Task 1: `test_outputs_are_deterministic` and `test_outputs_contain_no_absolute_paths`.
3. **A hypothesis linked to a threat pytm never emits** (pytm only emits a threat when its condition holds for the element) would be a dead link on the dashboard. Pinned in Task 2: `test_every_link_exists_in_findings`.
4. **Windows line endings** in the YAML register (the owner edits on Windows) must still load. Pinned in Task 2: `test_crlf_register_loads`.
5. **Editing `tm.py` without regenerating** must fail CI, not silently publish an old diagram. Pinned in Task 3 by the workflow's `git diff --exit-code` step, verified locally by editing a label and running the check.

---

## File Structure

```
threat-model/
├─ README.md              Task 3  how to read and regenerate the model
├─ tm.py                  Task 1  build_model() -> TM
├─ build.py               Task 1  main(out_dir) writes outputs
├─ threats-extra.json     Task 1 (empty list), Task 2 (RS threats)
├─ hypotheses.yaml        Task 2
└─ out/                   Task 1 (generated, committed)
tools/hypotheses.py       Task 2
tests/threat_model/__init__.py, test_model.py (Task 1), test_hypotheses.py (Task 2)
.github/workflows/threat-model.yml   Task 3
ops/rules-of-engagement.md           Task 3
README.md, ops/github.md             Task 3 (modify)
requirements-dev.txt                 Task 1 (modify)
```

---

### Task 1: The pytm model and deterministic builder

**Files:**
- Create: `threat-model/tm.py`, `threat-model/build.py`, `threat-model/threats-extra.json` (`[]`), `threat-model/out/*`, `tests/threat_model/__init__.py`, `tests/threat_model/test_model.py`
- Modify: `requirements-dev.txt` (add `pytm==1.4.1`), `.gitignore` if needed

**Interfaces:**
- Produces:
  - `threat-model/tm.py`: `build_model(threats_file: Path) -> pytm.TM`. Calls `TM.reset()` first; no work at import time. Module is loaded by path (the folder name has a hyphen); provide `tests/threat_model/conftest.py` or a small loader helper `load_tm_module()` in the test package.
  - `threat-model/build.py`: `main(out_dir: Path) -> None` and a `__main__` entry `python threat-model/build.py threat-model/out`. Writes `dfd.dot` (pytm DFD output), `dfd.svg` (from `dot -Tsvg`), `findings.json` (sorted list of `{"sid", "target", "description", "severity", "stride"}` where `stride` is derived from the SID prefix or the threat's own data, documented in the module), `model.json` (sorted `elements` list of `{"name", "type", "boundary"}` and `dataflows` list of `{"name", "source", "sink", "protocol", "encrypted"}`).
  - Element names (exact, later tasks and the dashboard use them): actors `Owner`, `Invited user`, `Internet attacker`, `Malicious website`; boundaries `Internet`, `Tailnet`, `Owner PC`, `Owner browser`; servers and processes `Tailscale Serve`, `RoomStudio API`, `RoomStudio frontend`, `SwarmUI`, `InSpatio worker`, `DINOv3 vision`; datastores `SQLite database`, `Artifact store`, `Model weights and checkouts`; external `Package registries (PyPI, npm)`, `GitHub and CI`.
  - Dataflows: at minimum every flow drawn in spec 3.3 plus: invited user to Tailscale Serve (HTTPS, encrypted), Tailscale Serve to RoomStudio API (HTTP on loopback), malicious website to RoomStudio API (cross-origin request from the owner's browser), frontend to API, API to SQLite, API to artifact store, API to SwarmUI and SwarmUI back to API, API to InSpatio worker (subprocess), DINOv3 vision reading model weights, package registries to Owner PC (dependency install), owner to GitHub and CI. Set protocol, `isEncrypted`, and data classification on every flow; room photos are classified as sensitive personal data.
- `build.py` uses a temp file for the merged threat library (pytm library + `threats-extra.json`) and never writes into `roomstudio/` or outside `out_dir` except that temp file.

- [ ] **Step 1: Write the failing tests in `tests/threat_model/test_model.py`**

```python
EXPECTED = {"Owner", "Invited user", "Internet attacker", "Malicious website", "Tailscale Serve",
            "RoomStudio API", "RoomStudio frontend", "SwarmUI", "InSpatio worker", "DINOv3 vision",
            "SQLite database", "Artifact store", "Model weights and checkouts",
            "Package registries (PyPI, npm)", "GitHub and CI"}

def test_model_has_expected_elements(model_json):
    assert EXPECTED <= {e["name"] for e in model_json["elements"]}

def test_every_element_is_in_a_boundary(model_json):
    assert all(e["boundary"] for e in model_json["elements"])

def test_every_dataflow_declares_protocol_and_encryption(model_json):
    assert all(f["protocol"] and isinstance(f["encrypted"], bool) for f in model_json["dataflows"])

def test_loopback_hop_is_modelled(model_json):
    assert any(f["source"] == "Tailscale Serve" and f["sink"] == "RoomStudio API" for f in model_json["dataflows"])

def test_findings_are_generated(findings_json):
    assert findings_json and {"sid", "target", "description", "severity", "stride"} <= findings_json[0].keys()

def test_build_model_twice_is_identical(tmp_path):
    # build into two dirs in one process; dfd.dot, findings.json, model.json byte-identical

def test_outputs_are_deterministic(tmp_path):  # same as above across a fresh TM.reset()

def test_outputs_contain_no_absolute_paths(tmp_path):
    # no "/home/", "/tmp/", "C:\\" in dfd.dot, findings.json, model.json

def test_committed_outputs_are_current(tmp_path):
    # regenerate into tmp_path; compare with threat-model/out/{dfd.dot,findings.json,model.json}
```

Fixtures `model_json` and `findings_json` build into a session temp dir (not into `threat-model/out`).

- [ ] **Step 2: Run to verify they fail**

Run: `python -m pytest tests/threat_model -v`
Expected: failures (modules missing).

- [ ] **Step 3: Implement `tm.py` and `build.py`; run `python threat-model/build.py threat-model/out`**

- [ ] **Step 4: Run to verify they pass, then the full suite**

Run: `python -m pytest -q`
Expected: all pass plus the 4 RS-001 xfails.

- [ ] **Step 5: Look at the diagram**

Open `threat-model/out/dfd.svg` (convert to PNG with `dot -Tpng` if needed and view it) and check boundaries enclose the right elements and labels are readable. Record what you checked in the report.

- [ ] **Step 6: Commit**

```bash
git add requirements-dev.txt threat-model tests/threat_model
git commit -m "feat(threat-model): pytm model of RoomStudio with deterministic outputs"
```

---

### Task 2: Hypothesis register linked to threats

**Files:**
- Create: `threat-model/hypotheses.yaml`, `tools/hypotheses.py`, `tests/threat_model/test_hypotheses.py`
- Modify: `threat-model/threats-extra.json`, `threat-model/out/*` (regenerated)

**Interfaces:**
- Consumes: `threat-model/out/model.json`, `findings.json` (Task 1); element names from Task 1.
- Produces (`tools/hypotheses.py`):
  - `class HypothesisError(ValueError)`
  - `@dataclass(frozen=True) class Hypothesis`: `id: str`, `title: str`, `priority: str`, `stride: tuple[str, ...]`, `elements: tuple[str, ...]`, `threats: tuple[tuple[str, str], ...]` (pairs of element name and SID), `asvs: tuple[str, ...]`, `api: tuple[str, ...]`, `status: str` (`untested | confirmed | refuted`), `rationale: str`
  - `load_hypotheses(path: Path) -> list[Hypothesis]` (BOM and CRLF tolerant, `yaml.safe_load`)
  - `validate(hyps: list[Hypothesis], model: dict, findings: list[dict]) -> list[str]` returning human-readable problems (empty when valid)
- `hypotheses.yaml` content: one entry per row of spec 4.4, `title` a short plain-English version of the hypothesis, `rationale` the "why I suspect it" column, `asvs` and `api` from the "maps to" column, `status: untested`.
- Threat links: prefer pytm library SIDs that pytm actually emits for that element. Suggested starting points (keep only those present in `findings.json`): H-01 AA01, AC07 on RoomStudio API; H-02 AA03; H-03 AC01; H-04 and H-05 DO02, AC06; H-06 DO01; H-09 INP18, DS03; H-10 INP17; H-11 INP17, AC06; H-12 DO02 on the SwarmUI flow; H-14 INP41, INP31; H-15 HA01, INP11; H-17 API01; H-20 INP05. Where no library threat fits (likely DNS rebinding H-07, EXIF location leak H-08, workflow approval bypass H-13, model supply chain H-16, missing security logging H-18, CI supply chain H-19), add a project threat `RSnn` to `threats-extra.json` in pytm's format with a `condition` that targets the right element, so pytm emits it, then regenerate outputs.

- [ ] **Step 1: Write the failing tests in `tests/threat_model/test_hypotheses.py`**

```python
def test_register_has_h01_to_h20(register):
    assert [h.id for h in register] == [f"H-{i:02d}" for i in range(1, 21)]

def test_priorities_match_spec(register):
    expected = {"H-01": "critical", **{f"H-0{i}": "high" for i in range(2, 7)}}
    expected |= {h: "medium" for h in ["H-07","H-08","H-09","H-10","H-11","H-12","H-13","H-14","H-16","H-17","H-18"]}
    expected |= {"H-15": "low", "H-19": "low", "H-20": "low"}
    assert {h.id: h.priority for h in register} == expected

def test_every_hypothesis_links_a_threat(register):
    assert all(h.threats for h in register)

def test_every_link_exists_in_findings(register, findings_json):
    emitted = {(f["target"], f["sid"]) for f in findings_json}
    assert [p for h in register for p in h.threats if p not in emitted] == []

def test_every_element_exists_in_model(register, model_json):
    names = {e["name"] for e in model_json["elements"]} | {f["name"] for f in model_json["dataflows"]}
    assert [e for h in register for e in h.elements if e not in names] == []

def test_validate_reports_unknown_sid(...)        # validate() returns a problem naming the SID
def test_rejects_bad_stride_letter(tmp_path)      # HypothesisError
def test_rejects_duplicate_id(tmp_path)           # HypothesisError
def test_crlf_register_loads(tmp_path)
```

- [ ] **Step 2: Run to verify they fail**

Run: `python -m pytest tests/threat_model/test_hypotheses.py -v`
Expected: failures (module and register missing).

- [ ] **Step 3: Implement `tools/hypotheses.py`, write `hypotheses.yaml`, add RS threats, regenerate outputs**

Run: `python threat-model/build.py threat-model/out`

- [ ] **Step 4: Run to verify they pass, then the full suite**

Run: `python -m pytest -q`
Expected: all pass plus the 4 RS-001 xfails.

- [ ] **Step 5: Commit**

```bash
git add threat-model tools/hypotheses.py tests/threat_model/test_hypotheses.py
git commit -m "feat(threat-model): hypothesis register H-01 to H-20 linked to modelled threats"
```

---

### Task 3: CI staleness check, rules of engagement and docs

**Files:**
- Create: `.github/workflows/threat-model.yml`, `threat-model/README.md`, `ops/rules-of-engagement.md`
- Modify: `README.md` (phase 1 row, link to the diagram), `ops/github.md` (add `threat-model` to required checks)

**Interfaces:**
- Consumes: `python threat-model/build.py threat-model/out` (Task 1)
- Produces: required check name `threat-model`; artifact `threat-model` containing `threat-model/out/`.

- [ ] **Step 1: Write `threat-model.yml`**

Triggers: `push` to `main`, `pull_request`, `workflow_dispatch`. Job `threat-model`: checkout (`submodules: true` only if the build needs RoomStudio files; it should not), setup-python 3.11, `sudo apt-get install -y graphviz`, `pip install -r requirements-dev.txt`, run the build, then `git diff --exit-code -- threat-model/out/dfd.dot threat-model/out/findings.json threat-model/out/model.json` with an error message telling the author to run the build and commit; upload `threat-model/out/` as artifact. Permissions `contents: read`.

- [ ] **Step 2: Verify the staleness gate locally**

Change one element label in `tm.py`, run the build into a temp dir and the diff command against the committed outputs: expected non-zero exit. Revert. Run `actionlint`: expected clean.

- [ ] **Step 3: Write `threat-model/README.md`**

Plain-language guide: what a data-flow diagram and trust boundary are (2 to 3 sentences), the assets table and threat actors table from spec 4.1 and 4.2, the trust boundaries from 4.3, how hypotheses link to threats, how to regenerate (bash and Windows commands), and the embedded diagram (`![Data-flow diagram](out/dfd.svg)`).

- [ ] **Step 4: Write `ops/rules-of-engagement.md`**

From spec 7: only the owner's own RoomStudio instances; never SwarmUI's, Tailscale's or GitHub's infrastructure; never other people's data; the live-test command runs only the safe subset (no load or denial-of-service tests) and only against the owner's machine; unfixed findings follow SECURITY.md and spec 9.

- [ ] **Step 5: Update `README.md` and `ops/github.md`**

README: phase 1 row "in progress", a short "Threat model" section linking `threat-model/README.md` and the diagram. ops/github.md: add `threat-model` to the required checks list.

- [ ] **Step 6: Commit**

```bash
git add .github/workflows/threat-model.yml threat-model/README.md ops README.md
git commit -m "ci(threat-model): fail on stale model outputs; add rules of engagement"
```

---

## Deferred

Spec section 4 says pytm also generates a sequence diagram. This phase does not produce one: the sequence diagram is deferred to the threat model explorer in phase 7 (Dashboard v2), where it will be generated from the same `tm.py`.
