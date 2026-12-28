# Phase 2: Dashboard v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish a recruiter-ready security dashboard for RoomStudio on GitHub Pages: a dark neon, glass-panel site with the WebGL effects from Petter's portfolio, built only from real pipeline data (findings, tests, scans, threat model).

**Architecture:** `tools/build_report.py` normalizes every data source (finding files, pytest reports, pip-audit, npm audit, Bandit and Semgrep SARIF, the threat-model outputs, Scorecard results) into one versioned `report.json`. `site/` is a static Vite + React + TypeScript app that reads only that file. A `dashboard.yml` workflow regenerates the data, builds and tests the site (unit tests, Playwright with axe, Lighthouse CI) and deploys it to GitHub Pages from `main`.

**Tech Stack:** Python 3.11 (build_report), Node 22, Vite 8, React 19, TypeScript (latest that works with Vite 8 and Vitest; fall back to the latest 6.x if 7.x breaks tooling), Three.js 0.187, react-markdown 10 (no raw HTML), @fontsource Archivo and JetBrains Mono, Vitest 5 + Testing Library + jsdom, Playwright 1.66 + @axe-core/playwright, @lhci/cli 0.18.

**Spec:** `docs/design/2026-12-19-roomstudio-security-design.md` (sections 1 success criteria, 9 disclosure, 10 dashboard, 10.4 visual direction as decided 20 Dec 2026, 12 phase 2)

## Global Constraints

- All phase 0 and 1 constraints hold (SHA-pinned actions with version comments, `permissions: {}` then minimal per job, `persist-credentials: false`, no secrets beyond `GITHUB_TOKEN`, configured commit identity with no AI trailers, no em dashes in any prose or UI copy, nothing under `roomstudio/` modified, tests never write inside `roomstudio/`).
- New pinned actions: `actions/setup-node` v7.2.0 `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`, `actions/configure-pages` v6.0.0 `45bfe0192ca1faeb007ade9deae92b16b8254a0d`, `actions/upload-pages-artifact` v5.0.1 `184611a949513b20f61dfa428290541c8711cfdf`, `actions/deploy-pages` v5.0.1 `368f82528645a54fb793d4d04e342629a3f51346` (plus the phase 0 pins for checkout, setup-python, upload-artifact).
- npm: exact versions in `site/package.json` (no `^`), committed `package-lock.json`, `npm ci` in CI, `npm audit --audit-level=high` clean for `site/`.
- **No third-party requests at runtime:** no CDN, no web fonts from Google, no analytics, no trackers, no cookies, no localStorage. All assets self-hosted under the Pages base path `/roomstudio-security/`.
- **CSP** in `index.html` `<meta http-equiv="Content-Security-Policy">`: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`. No inline scripts or `<style>` blocks in the built output (React `style` props are fine: they use the CSSOM). `frame-ancestors` cannot be set in a meta CSP and GitHub Pages cannot send headers; the Methodology page states this as an accepted limitation.
- **Disclosure (spec 9):** a finding with `status: withheld` shows only ID, severity, status and the text "Details withheld until fixed". Never render its title, body or test names. `report.json` must not contain them either.
- **Visual direction (spec 10.4):** dark only; deep indigo to navy background; magenta, violet and pink gradients; frosted glass panels (`backdrop-filter: blur(24px) saturate(185%)`); every severity badge has a text label and an icon shape; WCAG 2.1 AA contrast; English only; no personal links.
- **Effects (spec 10.4):** Three.js full-page "radar terrain" shader background, pointer-lit contour lines with a fading trail, click sonar ring, slow radar sweep, camera glide on scroll, card scroll-reveal with IntersectionObserver. `prefers-reduced-motion: reduce` freezes all motion; rendering pauses when the tab is hidden; device pixel ratio capped at 1.5; static gradient fallback without WebGL.
- **Quality gates:** axe (via Playwright) reports zero violations on every page; Lighthouse accessibility, best-practices and SEO scores at least 0.95; Lighthouse performance asserted at a threshold recorded after the first measurement (start at 0.70, raise later).
- `report.json` carries `"schema": 1`. The site refuses (shows an error panel) any other schema version.

## Review Focus

1. **Missing or malformed inputs** (npm audit wrote nothing, a SARIF file is absent, Scorecard API unreachable) must produce a report with that source marked `"status": "unavailable"`, not a crash or a fake zero. Pinned in Task 1: `test_missing_and_invalid_inputs_are_marked_unavailable`.
2. **A withheld finding leaking details** through `report.json` or the UI. Pinned in Task 1 (`test_withheld_finding_has_no_details`) and Task 5 (`withheld finding shows only id, severity and status`).
3. **Base path breakage on GitHub Pages** (assets requested from `/` instead of `/roomstudio-security/`). Pinned in Task 6 by running Playwright against `vite preview --base /roomstudio-security/`.
4. **Motion for users who asked for none.** Pinned in Task 4: with `prefers-reduced-motion: reduce` no animation frame loop runs.
5. **Markdown from finding files rendering HTML.** Pinned in Task 5: a finding body containing `<script>` and `<img onerror>` renders as text.

---

## Data contract: `site/public/data/report.json` (schema 1)

```jsonc
{
  "schema": 1,
  "generated": {"at": "ISO-8601 UTC", "repo_commit": "sha7", "roomstudio_commit": "sha7"},
  "summary": {
    "findings": {"total": 1, "open": 1, "fixed": 0, "withheld": 0, "accepted": 0,
                 "by_severity": {"critical": 0, "high": 1, "medium": 0, "low": 0, "info": 0}},
    "tests": {"passed": 0, "failed": 0, "xfailed": 0, "xpassed": 0, "skipped": 0, "errors": 0},
    "hypotheses": {"total": 20, "untested": 20, "under_review": 0, "confirmed": 0, "refuted": 0},
    "threat_model": {"elements": 0, "dataflows": 0, "boundaries": 0, "threats": 0}
  },
  "findings": [ /* see Task 1 */ ],
  "hypotheses": [ /* id, title, priority, stride, status, asvs, api, other, threats */ ],
  "pipeline": [
    {"id": "pytest", "name": "Security and regression tests", "category": "tests", "status": "pass|fail|info|unavailable",
     "summary": "short plain-English line", "counts": {}, "gate": "blocking|report-only", "details_url": "..."}
  ],
  "dependencies": {"python": [{"package": "pillow", "version": "11.1.0", "advisories": 57, "fix": "13.0.0", "no_fix": 1}], "npm": {"by_severity": {}}, "status": "ok|unavailable"},
  "scorecard": {"status": "ok|unavailable", "score": 0.0, "checks": [{"name": "...", "score": 0}]},
  "timeline": [{"date": "YYYY-MM-DD", "event": "found|fixed|disclosed", "finding": "RS-001"}]
}
```

---

## File Structure

```
tools/build_report.py                    Task 1
tests/report/__init__.py, fixtures/, test_build_report.py   Task 1
site/package.json, package-lock.json, vite.config.ts, tsconfig.json, index.html   Task 2
site/src/main.tsx, App.tsx, router.ts, data.ts (types + loader), styles/tokens.css, styles/base.css   Task 2
site/src/components/ Panel.tsx, StatTile.tsx, SeverityBadge.tsx, Donut.tsx, AreaChart.tsx, BarChart.tsx   Task 3
site/src/effects/ background.ts, shaders.ts, reveal.ts, motion.ts   Task 4
site/src/pages/ Overview.tsx, Findings.tsx, FindingDetail.tsx, Pipeline.tsx, ThreatModel.tsx, Methodology.tsx   Task 5
site/e2e/*.spec.ts, site/playwright.config.ts, site/lighthouserc.json   Tasks 5 and 6
.github/workflows/dashboard.yml, README.md, ops/github.md   Task 6
```

---

### Task 1: `build_report.py`, the single data contract

**Files:** Create `tools/build_report.py`, `tests/report/__init__.py`, `tests/report/fixtures/*` (small hand-made SARIF, JUnit XML, pip-audit JSON, npm audit JSON, Scorecard JSON, plus an empty and an invalid npm file), `tests/report/test_build_report.py`.

**Interfaces:**
- Consumes: `tools.findings.load_findings`, `tools.hypotheses.load_hypotheses`, `threat-model/out/{model,findings}.json`, `reports/finding-tests.json`, `reports/junit.xml`, `reports/roomstudio-pip-audit.json`, `reports/roomstudio-npm-audit.json`, `reports/bandit.sarif`, `reports/semgrep.sarif`, `reports/scorecard.json`.
- Produces: `build_report(inputs: ReportInputs) -> dict` (pure); `copy_assets(site_public: Path) -> None` copies `threat-model/out/dfd.svg` to `site/public/threat-model/dfd.svg`; and CLI (which calls both) `python tools/build_report.py --reports reports --out site/public/data/report.json [--repo-commit SHA] [--roomstudio-commit SHA]`. `ReportInputs` is a dataclass of paths; every input is optional.
- Finding entry: `{"id", "severity", "status", "found", "fixed_in", "advisory", "title", "summary_md", "body_md", "cvss", "cwe", "asvs", "api", "tests": [{"nodeid", "outcome"}]}`; for `withheld` only `{"id", "severity", "status"}` plus `"withheld": true` (no `found` date, and no `timeline` events reference a withheld finding; ruling of 20 Dec 2026).
- Pipeline entries, exact ids: `pytest`, `pip-audit`, `npm-audit`, `bandit`, `semgrep`, `codeql`, `gitleaks`, `threat-model`, `scorecard`. `codeql` and `gitleaks` have no local artifact in v1: status from an optional `reports/workflow-status.json` (`{"codeql": "pass", ...}`) written by the workflow, else `unavailable`.
- SARIF counts by level (`error`, `warning`, `note`) and by rule, top 5 rules.

- [ ] Step 1: Write failing tests: `test_summary_counts_from_fixtures`, `test_withheld_finding_has_no_details`, `test_finding_tests_are_attached_by_id`, `test_missing_and_invalid_inputs_are_marked_unavailable` (each optional input removed in turn, and an invalid npm JSON), `test_sarif_counts_by_level_and_rule`, `test_schema_version_is_1`, `test_output_is_deterministic_except_generated_at`, `test_real_repo_inputs_build` (runs on the repo's own findings, hypotheses and threat-model outputs with no reports dir: succeeds, pipeline entries `unavailable`).
- [ ] Step 2: Run, verify they fail. Step 3: implement. Step 4: run, verify pass; full suite green. Step 5: commit `feat(report): normalize pipeline data into report.json`.

---

### Task 2: Site scaffold, tokens, data loader

**Files:** `site/` scaffold as in File Structure; `.gitignore` adds `site/node_modules`, `site/dist`, `site/test-results`, `site/.lighthouseci`.

**Interfaces:**
- `site/src/data.ts`: TypeScript types mirroring the data contract; `loadReport(fetchImpl?: typeof fetch): Promise<Report>` fetching `${import.meta.env.BASE_URL}data/report.json`, throwing `ReportError` on network failure, invalid JSON or `schema !== 1`.
- `site/src/router.ts`: hash routes `#/` (overview), `#/findings`, `#/findings/RS-001`, `#/pipeline`, `#/threat-model`, `#/methodology`; `useRoute(): {page, params}`. No router dependency.
- `vite.config.ts`: `base: '/roomstudio-security/'`, build outputs hashed assets, no inline module preload polyfill that would need inline script (`build.modulePreload.polyfill: false`), check `dist/index.html` has no inline `<script>` content.
- `styles/tokens.css`: CSS custom properties for the palette (background `#0b0820` to `#141033` range, accents magenta `#ff3ea5`, violet `#8b5cf6`, pink `#f472b6`, cyan highlight `#22d3ee` sparingly; text and severity colours chosen to pass AA on the panel colour; record the contrast ratios in a comment), radii, glass panel recipe, spacing scale, type scale (Archivo for text, JetBrains Mono for data).
- App shell: skip link, top nav with the six pages (keyboard navigable, `aria-current`), `<main>` landmark, footer with "Last generated" and commit SHAs from the report, error panel when `loadReport` fails.
- A sample `site/public/data/report.json` generated by Task 1's CLI from the repo's real files (committed for local dev and tests; CI overwrites it).

- [ ] Steps: failing Vitest tests for `loadReport` (ok, network error, bad JSON, wrong schema) and `parseHash`; implement; `npm run build` passes and `dist/index.html` contains no inline script text; commit `feat(site): scaffold dashboard with data loader and design tokens`.

---

### Task 3: Chart and UI components (hand-built SVG, accessible)

**Interfaces:** `Panel({title, children, glow?})`, `StatTile({label, value, sub?, tone?})`, `SeverityBadge({severity})` (icon shape per severity: critical octagon, high triangle, medium diamond, low circle, info square, plus text label), `Donut({value, max, label})` (gradient stroke, `role="img"` with `aria-label` stating the value), `AreaChart({series: {date, value}[], label})`, `BarChart({bars: {label, value}[], label})`. Every chart has a visually hidden data table with the same numbers. No chart library.

- [ ] Steps: failing Vitest + Testing Library tests: each chart exposes an accessible name with the numbers and renders a hidden table; SeverityBadge renders label text and a distinct shape per severity; Donut clamps values outside 0..max; AreaChart handles a single point and an empty series (renders "No data yet"); implement; commit `feat(site): accessible SVG charts and badges`.

---

### Task 4: Background effects ported from the portfolio

**Reference:** Petter's portfolio, `https://github.com/PetterRamstad/portfolio` (`assets/js/sea.js`, `assets/js/models.js`, styles in `index.html`). It is cloned read-only at `/home/claude/petterramstad/portfolio`. Reuse the techniques (shader plane with contour lines lit by the pointer with a fading trail, ripple on click, sweeping beam, camera moving with scroll, pause when hidden, reduced-motion, DPR cap), restyled: dark indigo terrain, magenta and violet contour glow, a radar sweep instead of the lighthouse beam, sonar rings in cyan or pink.

**Interfaces:**
- `effects/motion.ts`: `prefersReducedMotion(): boolean`, `onVisibilityChange(cb)`.
- `effects/background.ts`: `startBackground(canvas: HTMLCanvasElement, opts?): {stop(): void}`; if WebGL is unavailable, adds class `no-webgl` to `<html>` and returns a no-op handle; if reduced motion, renders one static frame and starts no animation loop.
- `effects/reveal.ts`: `revealOnScroll(root: HTMLElement): () => void` (IntersectionObserver; elements already visible when reduced motion).
- The canvas is `aria-hidden="true"`, behind content, `pointer-events` only for the sonar click on empty background (not on controls).

- [ ] Steps: failing Vitest tests with mocked `matchMedia`, `requestAnimationFrame` and a stub WebGL context: reduced motion schedules zero animation frames; hidden tab stops the loop and visible resumes it; missing WebGL adds `no-webgl` and does not throw; DPR is capped at 1.5; implement; look at it in Chrome (Playwright screenshot of the overview page saved to the task report folder, desktop 1440x900 and mobile 390x844) and describe what you see; commit `feat(site): radar terrain background, sonar and sweep effects`.

---

### Task 5: Pages

**Pages and content (all copy plain English, no em dashes):**
- **Overview:** hero line ("RoomStudio Security: threat-modeled, attacked and hardened, with evidence"); stat tiles (findings open/fixed, tests passing, hypotheses tested of 20, threats modelled); severity donut; findings-over-time area chart from `timeline`; "featured finding" card (highest severity non-withheld, else RS-001); pipeline strip with one status chip per tool; "verified controls" count placeholder only if data exists (no invented numbers).
- **Findings:** filterable table (severity, status) with SeverityBadge; withheld rows per Global Constraints.
- **Finding detail:** header (ID, title, severity, status, CWE, ASVS, OWASP API), body rendered with react-markdown (no `rehype-raw`), linked tests with outcomes and the explanation that an expected failure means the vulnerability is still present, timeline.
- **Pipeline:** one glass card per tool: what it checks (one sentence), gate (blocking or report-only), status, counts, top rules for SARIF tools; dependency bar chart (advisories per Python package) with fix versions; `no_fix` counts advisories that no newer version fixes, and the table never presents `fix` as covering those.
- **Threat model:** the DFD (`threat-model/out/dfd.svg` copied into `site/public/threat-model/` by the build, shown in a zoomable, keyboard-scrollable container with alt text), counts, and the hypothesis table (ID, title, priority, STRIDE, status, linked threats).
- **Methodology:** rules of engagement summary, disclosure policy (spec 9), how severity is scored (CVSS v4.0, CWE, ASVS 5.0, OWASP API 2023, Agentic Top 10 2026), known limitations (frame-ancestors on Pages, hypotheses untested until phase 3, Scorecard and CodeQL status sourced from CI).

- [ ] Steps: failing Vitest page tests against a fixture report (including a withheld finding and a finding body with `<script>alert(1)</script>` and `<img src=x onerror=alert(1)>`): withheld shows only id, severity and status; script and img render as text; filters work; featured finding selection rule; Playwright e2e (`site/e2e/pages.spec.ts`) using the system Chrome locally (`channel: 'chrome'` or `executablePath: '/usr/bin/google-chrome'` when `PLAYWRIGHT_CHROME` is set; bundled Chromium in CI): every route loads with no console errors and zero axe violations, keyboard tab order reaches the nav and main content; implement; commit `feat(site): overview, findings, pipeline, threat model and methodology pages`.

---

### Task 6: CI build, quality gates and GitHub Pages deploy

**Files:** `.github/workflows/dashboard.yml`, `site/lighthouserc.json`, `site/playwright.config.ts` (if not done), `README.md`, `ops/github.md`.

**Workflow `dashboard.yml`:** triggers `push` to `main`, `pull_request`, nightly `schedule` (`30 4 * * *`), `workflow_dispatch`.
- Job `report` (contents read, security-events read, actions read): checkout with submodules; Python 3.11; install RoomStudio requirements then requirements-dev; Graphviz; run pytest (`--junitxml=reports/junit.xml`), pip-audit and npm audit JSON (report mode), Bandit SARIF, Semgrep SARIF (same container and rulesets as sast.yml); fetch Scorecard JSON from `https://api.securityscorecards.dev/projects/github.com/PetterRamstad/roomstudio-security` (tolerate failure); write `reports/workflow-status.json` with CodeQL and Gitleaks status from the latest `main` runs via the GitHub API using `GITHUB_TOKEN` (tolerate failure); run `build_report.py`; upload `report.json` artifact.
- Job `site` (needs report; contents read): Node 22 with npm cache on `site/package-lock.json`; `npm ci`; `npm audit --audit-level=high`; `npm test`; `npm run build`; Playwright (`npx playwright install --with-deps chromium`) e2e + axe against `vite preview`; Lighthouse CI (`lhci autorun` with assertions from the Global Constraints); upload Pages artifact (`actions/upload-pages-artifact`) only on `main`.
- Job `deploy` (needs site; only on `main` and not on pull requests; permissions `pages: write`, `id-token: write`; environment `github-pages`): `actions/deploy-pages`.
- Required check names to document: `report`, `site`.

**Docs:** README gets the dashboard URL `https://petterramstad.github.io/roomstudio-security/` and a short "Dashboard" section; ops/github.md adds `report` and `site` to required checks and states that Pages must use "GitHub Actions" as source (owner action; if Pages is not enabled the `deploy` job fails until it is).

- [ ] Steps: write the workflow; `actionlint` clean; run the whole pipeline locally as far as the sandbox allows (pytest, build_report, `npm ci`, `npm test`, `npm run build`, Playwright with system Chrome, `lhci autorun` with `CHROME_PATH=/usr/bin/google-chrome`), record Lighthouse scores in the report and set the performance threshold to the measured value rounded down to 0.05; commit `ci(dashboard): build, test and deploy the dashboard to GitHub Pages`.

## Notes

- Phase 1 added `Hypothesis.other` (for example ASI02:2026 on H-13); the report's hypothesis entries carry it.
- Locally, Playwright and Lighthouse use the system Chrome at `/usr/bin/google-chrome` (the Playwright browser CDN is not reachable from the build sandbox); CI installs Chromium normally.
