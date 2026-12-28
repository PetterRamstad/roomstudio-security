# RoomStudio Security: Design

**Status:** Draft for review
**Author:** Petter Kjørrefjord Ramstad
**Date:** 19 December 2026
**Target:** [PetterRamstad/RoomStudio](https://github.com/PetterRamstad/RoomStudio) (FastAPI + React + SQLite, local SwarmUI/SDXL, DINOv3)

---

## 1. Intent

RoomStudio is a portfolio app that runs on my own PC. I want to share it with a few people (recruiters, friends) through a secure tunnel, with credentials, without buying a domain or hosting it publicly.

`roomstudio-security` is a separate repository that treats RoomStudio as its target. It does four things:

1. **Models the threats** to RoomStudio as code.
2. **Attacks it** with automated tests, fuzzers and scanners.
3. **Fixes what it finds** in RoomStudio, with a test that proves each fix and keeps it fixed.
4. **Shows the work** on a public dashboard that a recruiter can understand in one minute and a security engineer can respect in ten.

### What success looks like

- A recruiter opens the dashboard and within 60 seconds sees: the current security posture, one real finding with a before and after, the threat model diagram, and a green pipeline.
- A security engineer clicks into any finding and finds a CVSS v4.0 vector, a CWE, the ASVS 5.0 requirement it breaks, a reproducible test, the fix commit, and proof that the test failed before the fix and passes after it.
- RoomStudio can be shared over Tailscale with named people, and every request it serves is authenticated, rate limited and logged.

### Goals

- Cover the realistic attack surface of RoomStudio as deployed (my PC, behind a tunnel, a handful of invited users).
- Verify against named standards: OWASP ASVS 5.0 (Level 1 in full, selected Level 2), OWASP API Security Top 10 2023, OWASP Top 10 for Agentic Applications 2026 for the workflow engine.
- Every finding gets a regression test that runs in CI forever.
- Include "normal" security, not only application security: the host PC, the tunnel, the GitHub accounts and the CI pipeline itself.

### Non-goals

- Making RoomStudio multi-tenant SaaS. It stays a personal app with a few invited users.
- Testing systems I do not own (SwarmUI upstream, Tailscale, GitHub). They are in the threat model as dependencies, not as targets.
- A text-LLM red team. RoomStudio has no chat or text LLM today (it uses SDXL through SwarmUI and DINOv3 for vision), so tools like garak are out of scope until that changes.

### Anti-goals (failure even if everything technically works)

- **Publishing a working exploit for an unfixed bug.** Details stay private until the fix ships (section 9).
- **A dashboard of raw scanner noise.** Hundreds of unsorted alerts look like I do not know what matters. Every item shown is triaged.
- **Claiming RoomStudio is "secure".** The dashboard says what was verified, against what, and when.

---

## 2. Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| **A** | **Audit companion repo**: threat model, exploit-based regression tests, CI security pipeline, findings log, dashboard | Most work up front; shows real security engineering on a real app | **Chosen** |
| B | Challenge repo: turn findings into playable levels (Secure Code Game style) | Impressive, but RoomStudio needs SwarmUI and a GPU, so few people could play it | Later add-on for the 3 to 4 best findings |
| C | Pipeline only: a reusable GitHub Actions security setup pointed at RoomStudio | Least work, least to show | Rejected |

Ideas borrowed from the research:

- **GitHub Secure Code Game and Akeso:** each vulnerability has an exploit test that fails while the code is vulnerable and passes once it is fixed. This is the core test pattern here.
- **OWASP pytm:** threat model as Python code that generates data-flow diagrams and a threat report. SecOpsTM (built on pytm, OWASP incubator) adds MITRE ATT&CK mapping and a CI gate; I use pytm as the base and borrow the gate idea.
- **OWASP Juice Shop:** a target used to exercise a DevSecOps pipeline. RoomStudio plays this role, but it is real code, not deliberately broken.
- **OpenSSF Scorecard:** an objective score for repository security practices, with a badge.
- **Damn Vulnerable AI Agent:** the before and after demo (a hardened version blocks what the vulnerable one let through) inspires the finding pages.

---

## 3. System under test

### 3.1 Components

| Component | Tech | Notes |
|---|---|---|
| Frontend | React, TypeScript, Three.js, Vite | Bearer token kept in memory, never written to `localStorage` or `sessionStorage` (good) |
| API | FastAPI 0.115.8, Starlette 0.45.3, Uvicorn | 38 endpoints across `backend/app.py` and `backend/routes/roomstudio.py` |
| Storage | SQLite + files under `outputs/roomstudio/` | Room photos, masks, generated images, preference vectors |
| Image generation | SwarmUI (SDXL) over HTTP on `127.0.0.1:7801` | Trusted local service, but its responses are parsed by RoomStudio |
| Vision | Meta DINOv3 via `torch.hub.load` from a local checkout | Loads code and weights from disk |
| Spatial worker | InSpatio-World via `subprocess.run(..., shell=False)` | Separate Python env, job queue size 3 |
| Agent workflow | Allowlisted tools + approval step (`backend/services/workflow.py`) | Not an LLM agent, but has agent-like risks (execution without approval) |

### 3.2 Existing controls (credit where due)

RoomStudio already has a baseline, and the dashboard should show it:

- `local` / `remote` deployment modes; remote mode refuses to start without `ROOMSTUDIO_API_TOKEN` and without explicit CORS origins.
- Local mode rejects non-loopback clients.
- Bearer token compared with `hmac.compare_digest` (timing-safe).
- Request size limit (Content-Length) and upload size limit (decoded bytes), checked before decoding.
- Upload MIME allowlist: PNG, JPEG, WebP.
- API responses use opaque IDs, not file paths; assets are served only if they belong to the requested room.
- Subprocesses use argument lists with `shell=False`.
- SwarmUI image paths are checked for schemes, hosts, `..` and an expected `View/` prefix.
- CI runs `npm audit` (report only) and backend tests with `permissions: contents: read`.

### 3.3 Deployment as it will actually run

```
 Invited user's browser
        │  HTTPS (Tailscale, WireGuard underneath)
        ▼
 ┌──────────────── My PC (Windows) ─────────────────────────────┐
 │  tailscale serve  ──►  127.0.0.1:8000  RoomStudio API         │
 │                         │        │          │                 │
 │                         ▼        ▼          ▼                 │
 │                     SQLite   artifacts   SwarmUI :7801        │
 │                                           InSpatio (subproc)  │
 │                                           DINOv3 (torch.hub)  │
 └───────────────────────────────────────────────────────────────┘
```

Tailscale Serve only proxies to `127.0.0.1`, so every request RoomStudio sees arrives from loopback. This matters a lot (H-01).

---

## 4. Threat model

Written as code in `threat-model/tm.py` with OWASP pytm, which generates the data-flow diagram, sequence diagram and STRIDE threat list for the dashboard.

### 4.1 Assets (what an attacker wants)

| Asset | Why it matters |
|---|---|
| Room photos | Pictures of the inside of people's homes. Phone photos often carry GPS coordinates in EXIF. **Highest privacy value.** |
| API token | Full access to everything |
| My PC | RoomStudio runs as my user; code execution here is game over |
| GPU time | Expensive; easy to exhaust |
| SQLite DB | Preferences, design history, catalog |
| Model weights and checkouts | Loaded and executed by the backend |
| GitHub repos and CI | Supply chain for both repos |

### 4.2 Threat actors

| Actor | Access | Realistic? |
|---|---|---|
| Invited user (curious or malicious) | Valid token, through the tunnel | Yes |
| Anyone on the internet | Only if the tunnel is misconfigured (Funnel instead of Serve, or local mode behind a proxy) | Yes, through mistakes |
| A malicious website open in my browser | Can send requests to `localhost:8000` from my machine | Yes |
| A hostile file | A crafted image uploaded by any of the above | Yes |
| A compromised dependency or model file | Runs inside the backend | Yes (supply chain) |
| A compromised SwarmUI | Returns crafted responses | Low, but cheap to test |

### 4.3 Trust boundaries

1. Internet ↔ tunnel (Tailscale identity)
2. Tunnel ↔ RoomStudio API (token, loopback check)
3. Browser origin ↔ local API (CORS, Host header)
4. API ↔ image parsers (untrusted bytes)
5. API ↔ SwarmUI and InSpatio (local services and subprocesses)
6. API ↔ model code and weights on disk
7. Developer ↔ GitHub ↔ CI (supply chain)

### 4.4 Security hypotheses to test

These are **hypotheses from reading the code, not confirmed bugs**. Each one becomes a test. A hypothesis becomes a finding (RS-0xx) only when a test proves it.

Mapping keys: **API** = OWASP API Security Top 10 2023, **ASVS** = ASVS 5.0 chapter, **ASI** = OWASP Top 10 for Agentic Applications 2026.

| ID | Hypothesis | Why I suspect it | Maps to | Priority |
|---|---|---|---|---|
| **H-01** | **Local mode behind Tailscale Serve (or any localhost proxy) lets every remote user through without a token.** | Local mode trusts any loopback client; Serve forwards everything from `127.0.0.1`. If I forget to switch to remote mode, the loopback check becomes an open door. | API2, API8, ASVS V8, V13 | **Critical, test first** |
| H-02 | One shared bearer token: no per-user identity, no expiry, no per-user revocation, no audit trail of who did what | Single `ROOMSTUDIO_API_TOKEN` env var | API2, ASVS V6, V16 | High |
| H-03 | Every authenticated user can read every room (no ownership on rooms, assets, jobs, profiles) | `GET /api/rooms` lists all; IDs are the only gate | API1, ASVS V8 | **High** (invited users will upload their own photos) |
| H-04 | Request size limit can be bypassed with chunked transfer encoding (no Content-Length) | Middleware only checks the declared header | API4, ASVS V4 | High |
| H-05 | Image parsing is vulnerable to decompression bombs and known Pillow CVEs | Pillow 11.1.0 pinned; see **F-01** | API4, ASVS V5 | High |
| H-06 | No rate limiting: one user can queue unlimited SwarmUI jobs and exhaust the GPU | No limiter found | API4, API6, ASVS V2 | High |
| H-07 | DNS rebinding: a malicious site can talk to the local API as same-origin | No Host header allowlist (no `TrustedHostMiddleware`) | ASVS V3, V13 | Medium |
| H-08 | Uploaded photos keep EXIF metadata (GPS location) and are served back unchanged | Raw bytes stored after base64 decode | ASVS V14, V5 | Medium (high privacy impact) |
| H-09 | Information disclosure: local paths in status endpoints (`datasetPath`), exception text in 500 errors, `/docs` and `/openapi.json` reachable in remote mode | `dataset_info()`, `vision_http_error()`, FastAPI defaults | API8, ASVS V13, V16 | Medium |
| H-10 | No security headers on API or frontend (CSP, `X-Content-Type-Options`, `frame-ancestors`, `Referrer-Policy`) | None set in code | ASVS V3 | Medium |
| H-11 | Declared MIME is trusted; content is not checked against magic bytes | MIME taken from the data URL header | ASVS V5 | Medium |
| H-12 | Unsafe consumption of SwarmUI: image downloads are unbounded in size; status check follows redirects | `image_response.content`, `follow_redirects=True` | API10, ASVS V4 | Medium |
| H-13 | Agent workflow can be executed without approval, approved twice, replayed, or run on another user's plan | State machine across `/approve` and `/execute` | Agentic Top 10 (exact category mapped during build), API5 | Medium |
| H-14 | Argument injection into InSpatio subprocess via user-controlled values (for example a value starting with `-`) | `trajectory` and other job fields reach the command | ASVS V1 | Medium |
| H-15 | Path traversal or odd IDs in path parameters reach the file system | IDs map to files | API1, ASVS V5 | Low (looks handled, verify) |
| H-16 | `torch.hub.load` runs `hubconf.py` from a local checkout; weights are not hash-pinned | Code and weights trusted from disk | ASVS V15 (supply chain) | Medium |
| H-17 | The Vite dev server gets exposed through the tunnel instead of a production build | `npm run dev` in the README | API8, ASVS V13 | Medium |
| H-18 | No security event logging (failed auth, rejected uploads, rate-limit hits) | No security logger found | ASVS V16 | Medium |
| H-19 | RoomStudio's own CI uses actions pinned by tag, not commit SHA; no Dependabot | `actions/checkout@v7` etc. | Supply chain (Scorecard) | Low |
| H-20 | SQL is built safely everywhere | `room_store.py` uses parameters in the parts I read; verify all | API8, ASVS V1 | Low (expected pass) |

Some tests are expected to **pass** (H-15, H-20). Passing tests are evidence too, and the dashboard shows them as "verified controls".

### 4.5 Confirmed so far

**F-01: Known-vulnerable Python dependencies (confirmed 19 Dec 2026).**
`pip-audit -r backend/requirements.txt` reports **65 unique advisories across 4 packages**:

| Package | Pinned | Advisories | Lowest version that fixes all |
|---|---|---|---|
| Pillow | 11.1.0 | 56 | 13.0.0 |
| Starlette (via FastAPI 0.115.8) | 0.45.3 | 7 | 1.3.1 (needs a FastAPI upgrade) |
| python-dotenv | 1.0.1 | 1 | 1.2.2 |
| pytest | 8.3.4 | 1 | 9.0.3 (also: test tool in the runtime requirements file) |

`npm audit` on the frontend lockfile reports 1 moderate. This will be RS-001 once triaged (which advisories are actually reachable from RoomStudio's code paths).

---

## 5. Test strategy

### 5.1 How the security repo tests RoomStudio

- RoomStudio is a **git submodule** pinned to a commit, so every result is tied to an exact version.
- Most tests run the FastAPI app **in-process** (Starlette `TestClient` / ASGI), so CI needs no GPU and no network.
- **Hostile SwarmUI double:** a small fake SwarmUI server in `tests/doubles/` that can return normal images, huge images, redirects, path tricks and malformed JSON. This tests RoomStudio's handling of a compromised dependency (H-12) without a GPU.
- A **local live-test command** (`python -m tools.live_test`) runs the safe subset of the tests (no load or denial-of-service cases) against Petter's real running RoomStudio, including real SwarmUI, and writes results the dashboard can show next to the CI results.
- A **live server job** starts Uvicorn in remote mode behind a local reverse proxy that imitates Tailscale Serve (forwards from `127.0.0.1`), for H-01, ZAP and Schemathesis.
- Tests are grouped by attack class: `tests/authn`, `authz`, `input`, `files`, `upstream`, `agent`, `headers`, `dos`, `privacy`, `config`, `supply_chain`.

### 5.2 The exploit test pattern

Every finding gets one test that **asserts the secure behavior**:

```python
@finding("RS-002", cwe=306, asvs="V8", api="API2:2023")
def test_local_mode_behind_loopback_proxy_requires_auth(proxied_client):
    """Remote users reaching RoomStudio through a localhost proxy must authenticate."""
    r = proxied_client.get("/api/rooms")  # no Authorization header
    assert r.status_code in (401, 403)
```

- On the vulnerable commit the test **fails** (the attack works).
- On the fix commit it **passes**.
- A **"proof" CI job** checks out the commit before each fix and confirms the test fails there. This proves the test actually detects the bug, which most portfolio projects never show.
- The `@finding` marker links tests to findings, so the dashboard can show "RS-002: 1 exploit test, proven red before fix, green since 2027-01-08".

### 5.3 Tools

| Layer | Tool | What it covers | Fails the build on |
|---|---|---|---|
| SAST | **CodeQL** (free for public repos) | Python and TypeScript data-flow bugs | New high or critical |
| SAST | **Semgrep** (community rules: python, fastapi, react, secrets) | Framework-specific patterns | New error-level |
| SAST | **Bandit** | Python security smells | New high-confidence high |
| Dependencies | **pip-audit** (PyPA, PyPI and OSV advisories) | Python CVEs | Any fixable vulnerability not in the triaged allowlist |
| Dependencies | **npm audit** | Frontend CVEs | High or critical |
| Secrets | **Gitleaks** (no license key needed on personal accounts) + GitHub push protection | Secrets in history and new commits | Any finding |
| API fuzzing | **Schemathesis** (generates tests from FastAPI's OpenAPI schema; supports ASGI in-process) | Crashes, 500s, schema violations across all 38 endpoints | Any 5xx or schema violation |
| DAST | **OWASP ZAP API scan** against the OpenAPI spec | Headers, injection, misconfiguration | New medium or higher |
| File fuzzing | **Hypothesis** + a corpus of malformed images (bombs, truncated, polyglots, huge EXIF) | H-05, H-08, H-11 | Crash, memory over budget, EXIF leak |
| Threat model | **pytm** | Regenerates DFD and threat list | Model older than code (pytm `--stale_days`) |
| Repo health | **OpenSSF Scorecard** | Branch protection, pinned deps, token permissions | Score drop |

### 5.4 Test cases per hypothesis (summary)

- **H-01:** proxied client without a token gets 401 or 403 in both modes; in `local` mode, any request carrying proxy or Tailscale identity headers (`X-Forwarded-For`, `Tailscale-User-Login`) is rejected, and startup refuses `local` mode when bound to a non-loopback interface.
- **H-02:** token per user; revoked token rejected; tokens expire; every request logged with user identity. Optionally bind to Tailscale identity headers (`Tailscale-User-Login`, stripped by Serve if spoofed) as a second check.
- **H-03:** user B cannot list, read or modify user A's rooms, assets, jobs, design versions or preference profile (IDOR matrix over every ID-bearing endpoint).
- **H-04:** chunked body larger than the limit is rejected before being fully read.
- **H-05:** decompression bomb PNG, oversized dimensions, animated PNG and multi-frame cases are rejected under a memory budget; Pillow upgraded.
- **H-06:** N+1th generation request within a window returns 429; per-user GPU job quota.
- **H-07:** request with `Host: attacker.example` is rejected.
- **H-08:** upload JPEG with GPS EXIF, download asset, assert no EXIF.
- **H-09:** no absolute paths or exception class names in any response; `/docs` disabled in remote mode.
- **H-10:** required headers present on every response (API and built frontend).
- **H-11:** a PNG-declared upload whose bytes are HTML or SVG is rejected.
- **H-12:** fake SwarmUI returns a 2 GB image, a redirect, `../` paths, absolute URLs; RoomStudio rejects all within limits.
- **H-13:** execute-before-approve, double-approve, replay, cross-user execute all rejected; state transitions logged.
- **H-14:** job fields beginning with `-` or containing control characters are rejected or safely quoted.
- **H-15 / H-20:** traversal and SQL metacharacters in every path and query parameter (Schemathesis plus targeted cases): expected pass.
- **H-16:** weights verified against pinned SHA-256; repo path not writable by the service user; safetensors where available.
- **H-17:** production build served; dev server bound to loopback only.
- **H-18:** security events appear in a structured log with user, IP, endpoint and reason.
- **H-19:** Scorecard pinned-dependencies check passes on RoomStudio.

---

## 6. Hardening plan (fixes in RoomStudio)

Ordered by risk. Each item closes one or more hypotheses once confirmed.

1. **Upgrade dependencies** (F-01): Pillow 13, FastAPI and Starlette to fixed versions, python-dotenv 1.2.2; move pytest to `requirements-dev.txt`; pin with hashes; add Dependabot.
2. **Fail closed on deployment mode** (H-01): refuse to run in `local` mode when bound to anything but loopback or when proxy headers appear; document Tailscale Serve plus remote mode as the only supported sharing setup.
3. **Per-user authentication** (H-02, H-03): small user table with hashed per-user tokens (or Tailscale identity as primary with token as second factor), expiry, revocation; add `owner_id` to rooms and enforce it in every query.
4. **Resource limits** (H-04, H-05, H-06, H-12): stream-limited body reading, Pillow pixel limit as hard error, per-user rate limits and GPU job quota, bounded upstream downloads, no redirects.
5. **Upload pipeline** (H-08, H-11): verify magic bytes, re-encode images server-side (drops EXIF and polyglot payloads), store only the re-encoded copy.
6. **Headers and surface** (H-07, H-09, H-10, H-17): `TrustedHostMiddleware`, security headers middleware, generic error messages with a correlation ID, `/docs` off in remote mode, serve the built frontend.
7. **Workflow integrity** (H-13): explicit state machine, approver identity recorded, one-time execution, ownership check.
8. **Model supply chain** (H-16): SHA-256 manifest for weights and checkouts, verified at startup.
9. **Security logging** (H-18): structured JSON log of auth, authorization, upload, rate-limit and workflow events; this also feeds the incident runbook.

---

## 7. Operational and "normal" security

Application security is only part of it. These live in `ops/` as short, checkable documents, and each has a checklist item on the dashboard.

- **Tunnel setup (`ops/tunnel.md`):** Tailscale Serve (not Funnel) with machine sharing to named people; shared machines are quarantined by default. Only Serve's HTTPS port is reachable on the Tailscale interface; Windows Firewall blocks everything else. RoomStudio in `remote` mode with per-user tokens.
- **Host hardening (`ops/host.md`, Windows 11 Home):** dedicated non-admin Windows user for the RoomStudio service; Windows Firewall blocks 8000 and 7801 from all non-loopback interfaces; Device Encryption on (BitLocker management is not available on Home); automatic OS updates; SwarmUI bound to loopback.
- **Data handling (`ops/data.md`):** what is stored, for how long, how to delete a user's data; room photos treated as personal data; retention limit on uploads.
- **Accounts and repos (`ops/github.md`):** passkey or hardware-key 2FA on GitHub and Tailscale; branch protection and required checks on both repos; signed commits; least-privilege `GITHUB_TOKEN`; actions pinned by SHA; private vulnerability reporting enabled; `SECURITY.md`.
- **Incident response (`ops/incident.md`):** one-page runbook: revoke tokens, stop the tunnel, preserve logs, check for data access, rotate secrets, write a short postmortem.
- **Backups (`ops/backup.md`):** encrypted backup of the SQLite DB and artifacts, with a tested restore.
- **Rules of engagement (`ops/rules-of-engagement.md`):** I only test my own instances, never SwarmUI's or Tailscale's infrastructure, and never other people's data.

---

## 8. CI pipeline (roomstudio-security)

```
push / PR / nightly
 ├─ sast.yml        CodeQL, Semgrep, Bandit           → SARIF to GitHub code scanning
 ├─ deps.yml        pip-audit, npm audit               → JSON
 ├─ secrets.yml     Gitleaks                           → SARIF
 ├─ tests.yml       pytest exploit tests (in-process)  → JUnit XML
 ├─ fuzz.yml        Schemathesis, image fuzz (nightly) → JSON
 ├─ dast.yml        live server + ZAP API scan         → JSON
 ├─ proof.yml       re-run each finding's test on its pre-fix commit (expect red)
 ├─ threat-model.yml  pytm → DFD SVG + threats JSON
 ├─ scorecard.yml   OpenSSF Scorecard (both repos)     → JSON + badge
 └─ pages.yml       tools/build_report.py normalizes everything into site/data/*.json,
                    builds the dashboard, deploys to GitHub Pages
```

All workflows: `permissions:` minimal per job, actions pinned by commit SHA, Dependabot for actions, no repository secrets needed (public repo on a personal account).

---

## 9. Responsible disclosure workflow

Both repos are public, and RoomStudio may be reachable through the tunnel, so unfixed details must not leak.

1. A test confirms a hypothesis locally.
2. I open a **draft security advisory** on RoomStudio (private by design).
3. The fix is developed in the advisory's **temporary private fork**. CI cannot access temporary private forks, so the exploit test runs locally until then.
4. The fix is merged; the advisory is published (no CVE request needed for a personal project).
5. The exploit test moves into the public `roomstudio-security` repo, and the finding page goes live with full detail.
6. Until step 5, the dashboard shows only: `RS-0xx · High · Open · Details withheld until fixed`.

Dependency findings that are already public (like F-01) can be shown immediately.

---

## 10. The dashboard

### 10.1 Purpose and audience

- **Recruiter (60 seconds):** "He finds real problems, fixes them, proves it, and explains it clearly."
- **Engineer (10 minutes):** "The methodology is sound, the evidence is real, and the scores are honest."

### 10.2 Hosting and build

- **GitHub Pages** project site at `petterramstad.github.io/roomstudio-security` (free for public repos on GitHub Free, no domain needed).
- **Static site, Vite + React + TypeScript** (same stack as RoomStudio, so it also shows frontend skill). No backend, no cookies, no analytics, no third-party scripts or fonts (all self-hosted).
- Data is JSON generated by CI from real tool output. Nothing on the page is typed by hand except the finding write-ups and the Current threats page, which shows its review date and is checked by tests.
- **The dashboard is hardened too, and says so:** strict CSP via `<meta>` (`default-src 'self'`, no inline script). GitHub Pages cannot set custom response headers, and `frame-ancestors` does not work in a `<meta>` CSP, so clickjacking protection is documented as an accepted risk with reasoning (static, no actions, no session). Showing that I know the limitation is worth more than pretending it is solved.

### 10.3 Pages

**1. Overview (the 60-second page; numbers below are placeholders)**

```
┌──────────────────────────────────────────────────────────────────────┐
│ RoomStudio Security                               last scan 2 h ago  │
│ Threat-modeled, attacked and hardened: an AI interior-design app     │
├──────────────┬──────────────┬──────────────┬─────────────────────────┤
│ Findings     │ Fixed        │ Verified     │ OpenSSF Scorecard       │
│ 12           │ 9 of 12      │ controls 31  │ 8.1 / 10                │
│ ▲3 high      │ median 4 d   │ ASVS L1 92 % │                         │
├──────────────┴──────────────┴──────────────┴─────────────────────────┤
│ Findings over time  (opened ▬ fixed ▬, step chart)                   │
├──────────────────────────────────────────────────────────────────────┤
│ Featured finding: RS-0xx Auth bypass through localhost tunnel        │
│ Critical · CWE-306 · API2:2023 · fixed in 3 days   [before][after]   │
├──────────────────────────────────────────────────────────────────────┤
│ Pipeline  ● SAST ● Deps ● Secrets ● Exploit tests ● Fuzz ● DAST      │
└──────────────────────────────────────────────────────────────────────┘
```

**2. Threat model:** interactive data-flow diagram from pytm with trust boundaries; click a flow to see its STRIDE threats, and each threat links to the tests that cover it (or shows "untested" honestly).

**3. Findings:** filterable table (severity, status, category, standard). Each finding page has:
- one-paragraph plain-language summary (written for a non-specialist)
- CVSS v4.0 vector and base score (CVSS-B), CWE, ASVS requirement, OWASP API or Agentic category
- attack narrative and reproduction (the test code)
- **before and after**: the request and response with the bug, and with the fix
- fix commit and advisory link, timeline (found, fixed, disclosed)
- "red before, green after" proof badge from `proof.yml`
- a "learn more" link to the matching PortSwigger Web Security Academy topic

Each `findings/RS-0xx.md` starts with front matter (`id`, `severity`, `cvss`, `cwe`, `asvs`, `api`, `status`, `found`, `fixed_in` commit SHA, `advisory`), which is what `tools/build_report.py` and `proof.yml` read.

**4. Verified controls:** the things that held up (SQL injection, path traversal, subprocess safety...). Shows that testing is not only about finding bugs.

**5. Standards coverage:** ASVS 5.0 matrix (V1 to V16; V10 OAuth and V17 WebRTC marked not applicable with reasons), each requirement: pass, fail, not applicable, with an evidence link. Plus OWASP API Top 10 2023 and Agentic Top 10 coverage grids.

**6. Pipeline:** every tool, what it checks, last run, gate rules, and triaged alert counts (with a link to raw output for the curious).

**7. Operations:** the section 7 checklists with status (tunnel, host, accounts, backups, incident runbook).

**8. Methodology:** rules of engagement, disclosure policy, scoring method, known limitations.

### 10.4 Visual direction (decided with Petter, 20 Dec 2026)

Petter supplied a reference image and asked for the effects from his portfolio (petterramstad.github.io/portfolio). This replaces the earlier "calm report" direction.

- **Style:** dark neon analytics dashboard, after the reference image. Deep indigo to navy background, glowing magenta, violet and pink gradients, thin luminous borders, frosted glass panels, donut gauges with gradient strokes, smooth gradient area charts, slim bar charts, a faint world-map or grid texture behind the content.
- **Effects carried over from the portfolio** (`assets/js/sea.js`, `models.js`), adapted to a security theme:
  - full-page Three.js WebGL shader background (a dark "radar terrain" instead of the sea chart) whose camera glides between sections as you scroll;
  - contour lines that light up under the pointer, with a fading trail;
  - a **sonar ring** on click (the portfolio's ripple), and a slow **radar sweep** in place of the lighthouse beam;
  - frosted glass panels (`backdrop-filter: blur(24px) saturate(185%)`), inner highlight borders and soft accent glows;
  - scroll-reveal of cards with IntersectionObserver.
- **Same discipline as the portfolio:** respects `prefers-reduced-motion` (effects freeze), pauses rendering when the tab is hidden, caps device pixel ratio at 1.5, and falls back to a static gradient when WebGL is unavailable. Three.js is self-hosted (no CDN), so the strict CSP still holds.
- **Type:** Archivo (matches the portfolio) for text, a self-hosted monospace (JetBrains Mono or IBM Plex Mono, OFL) for IDs, vectors, code and numbers.
- **Dark only.** No light mode, to match the reference.
- **Severity stays readable without colour:** every badge has a text label and an icon shape; neon colours are checked for WCAG AA contrast against the dark panels.
- **Accessibility and performance gates still apply:** axe in CI, keyboard navigable, Lighthouse checks (performance threshold set after the WebGL background is measured, accessibility and best practices 95+).
- **No personal links** on the dashboard (Petter's portfolio already has them). English only.

---

## 11. Repository layout

```
roomstudio-security/
├─ README.md                 project story, badges, link to dashboard
├─ LICENSE                   MIT
├─ SECURITY.md               how to report issues in either repo
├─ roomstudio/               git submodule (pinned commit)
├─ threat-model/             tm.py (pytm), generated diagrams and threats.json
├─ tests/
│  ├─ conftest.py            app fixtures, proxied client, users, finding marker
│  ├─ doubles/               fake SwarmUI (normal and hostile modes)
│  ├─ corpus/                malformed images (generated, not downloaded)
│  └─ authn/ authz/ input/ files/ upstream/ agent/ headers/ dos/ privacy/ config/ supply_chain/
├─ findings/                 RS-001.md ... (template in findings/TEMPLATE.md)
├─ asvs/                     asvs-5.0-checklist.yaml (requirement, status, evidence)
├─ ops/                      tunnel, host, data, github, incident, backup, rules-of-engagement
├─ tools/build_report.py     normalizes SARIF, JSON, JUnit into site/data/*.json
├─ tools/live_test.py        runs the safe test subset against a real running RoomStudio
├─ site/                     dashboard (Vite + React + TS)
├─ docs/design/              this document
└─ .github/                  workflows, dependabot.yml
```

---

## 12. Phases

Each phase ends with something visible, so the dashboard is never empty for long.

| Phase | Deliverable | Done when |
|---|---|---|
| **0. Foundations** | Repo hygiene, submodule, pytest harness, SAST, dependency and secret scanning in CI, Scorecard | CI green; F-01 recorded as RS-001 |
| **1. Threat model** | pytm model, DFD, STRIDE list, rules of engagement | Diagram renders from code; every hypothesis in 4.4 linked to a threat |
| **2. Dashboard v1** | Overview, findings, pipeline pages from real data; Pages deploy | Public URL works; Lighthouse and axe checks pass |
| **3. Exploit tests** | Tests for H-01 to H-20; hostile SwarmUI double | Every hypothesis has a test; confirmed ones become findings (privately) |
| **4. Fuzz and DAST** | Schemathesis, image fuzzing, ZAP | Nightly runs; triaged results on dashboard |
| **5. Fix and prove** | Fixes through private advisories; `proof.yml` | Every fixed finding shows red-before, green-after |
| **6. Ops security** | Tunnel, host, accounts, backups, incident runbook | Checklists complete; one restore and one incident drill done |
| **7. Dashboard v2** | Threat model explorer, ASVS matrix, finding detail pages with before and after | All eight pages live |
| Later | Option B: 3 to 4 findings turned into playable challenges | Optional |

### 12.1 Additions from the threat landscape review (28 Dec 2026)

Petter asked for the project to show knowledge of current security issues. The review is in `docs/research/2026-12-28-threat-landscape.md`, and the dashboard's Current threats page presents it. The page may list a protection as in place only if a file or test in this repository proves it.

| Phase | Added work |
|---|---|
| Done with the review | Agent-file guard, npm install scripts off, seven-day update cooldown, tests that pin these CI protections |
| 3 | Model-loading tests under H-16; audit of the optional AI requirements; ranking of advisories by KEV, EPSS and reachability; approval bypass, replay and cross-user tests under H-13 |
| 4 | CycloneDX SBOM for RoomStudio, generated in CI and published with the report |
| 5 | Model files verified by hash before loading |
| 6 | Semgrep container pinned by digest; Python packages pinned by hash; planted agent file as an incident drill; NSM's recommended measures as input to the host checklist |

---

## 13. Decided vs left to the builder

**Decisions from Petter (20 Dec 2026):**
- Build with subagent-driven development, phase by phase; one pull request per phase in `roomstudio-security`, merged by Claude once CI and review are green.
- Commits authored as Petter (`PetterRamstad <127223451+PetterRamstad@users.noreply.github.com>`), no AI co-author trailer.
- License: MIT.
- Fixes in RoomStudio are written by Claude and approved and merged by Petter.
- Invited users use RoomStudio fully with their own photos: **per-user accounts and per-user data isolation are required** (hardening items 3 and 7).
- Host: Windows 11 Home. Petter already has a Tailscale account.
- A local live-test command is wanted in addition to CI.
- Dashboard: no mockup round; build it and Petter reacts. Visual direction in 10.4. English only, no personal links.
- Claude may apply GitHub settings through the API: private vulnerability reporting, secret-scanning push protection and Dependabot alerts on both repos; branch protection on `roomstudio-security` `main` with required checks and no required human review; GitHub Pages.
- Questions that come up during the build are collected and asked at the end of a phase, after everything else that can be done is done.

**Decided:**
- Approach A, separate repo, RoomStudio as a pinned submodule.
- Exploit tests assert secure behavior; proof job confirms red before fix.
- Tools in 5.3; standards ASVS 5.0, API Top 10 2023, Agentic Top 10 2026; CVSS v4.0 scoring.
- Private advisory workflow before any public detail.
- Dashboard on GitHub Pages, static, Vite + React + TS, data generated by CI.
- Tailscale Serve plus remote mode as the sharing setup.

**Left to the builder:**
- Exact Semgrep rulesets and severity thresholds after a first baseline run.
- Rate-limit numbers (start with something like 10 generations per user per hour, tune by use).
- Chart library choice for the dashboard (lightweight, accessible).
- Whether per-user auth uses Tailscale identity as primary or as a second check (decide after H-01 and H-02 tests).

---

## 14. References

Akeso. (n.d.). *A platform for testing secure coding/config* [Computer software]. GitHub. https://github.com/ameserole/Akeso

FIRST. (2023). *Common Vulnerability Scoring System version 4.0: Specification document*. https://www.first.org/cvss/v4.0/specification-document

GitHub. (n.d.-a). *About code scanning*. https://docs.github.com/en/code-security/code-scanning/reference

GitHub. (n.d.-b). *About repository security advisories*. https://docs.github.com/en/code-security/concepts/vulnerability-reporting-and-management/repository-security-advisories

GitHub. (n.d.-c). *Collaborating in a temporary private fork to resolve a repository security vulnerability*. https://docs.github.com/en/code-security/tutorials/fix-reported-vulnerabilities/collaborate-in-a-fork

GitHub. (n.d.-d). *What is GitHub Pages?* https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/what-is-github-pages

GitHub Security Lab. (n.d.). *Secure Code Game*. https://securitylab.github.com/secure-code-game/

Gitleaks. (n.d.). *Gitleaks action* [Computer software]. GitHub Marketplace. https://github.com/marketplace/actions/gitleaks

MDN contributors. (n.d.). *Content-Security-Policy: frame-ancestors directive*. MDN Web Docs. https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/frame-ancestors

Open Source Security Foundation. (n.d.). *OpenSSF Scorecard* [Computer software]. GitHub. https://github.com/ossf/scorecard

OWASP Foundation. (2023). *OWASP API Security Top 10 2023*. https://owasp.org/www-project-api-security/

OWASP Foundation. (2025). *OWASP Application Security Verification Standard 5.0.0*. https://github.com/OWASP/ASVS

OWASP Foundation. (n.d.-a). *OWASP Juice Shop*. https://owasp.org/projects/juice-shop

OWASP Foundation. (n.d.-b). *pytm: A Pythonic framework for threat modeling* [Computer software]. https://github.com/OWASP/pytm

OWASP Foundation. (n.d.-c). *OWASP SecOpsTM*. https://owasp.org/projects/secopstm

OWASP GenAI Security Project. (2025, December 9). *OWASP Top 10 for Agentic Applications for 2026*. https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications/

Pillow contributors. (n.d.). *Security*. Pillow documentation. https://pillow.readthedocs.io/en/stable/handbook/security.html

PortSwigger. (n.d.). *Web Security Academy*. https://portswigger.net/web-security

PyPA. (n.d.). *pip-audit* [Computer software]. PyPI. https://pypi.org/project/pip-audit/

Schemathesis contributors. (n.d.). *Schemathesis* [Computer software]. https://schemathesis.readthedocs.io/

Tailscale. (n.d.-a). *Share your machines with other users*. https://tailscale.com/docs/features/sharing

Tailscale. (n.d.-b). *Tailscale Serve*. https://tailscale.com/docs/features/tailscale-serve

Tailscale. (n.d.-c). *tailscale serve command*. https://tailscale.com/docs/reference/tailscale-cli/serve

ZAP. (n.d.). *ZAP API scan*. https://www.zaproxy.org/docs/docker/api-scan
