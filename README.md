# roomstudio-security

RoomStudio is a FastAPI and React app that turns photos of a room into an interactive 3D view, with a SwarmUI/GPU backend for image generation. This repository is a separate security test suite and dashboard for it. It pins RoomStudio as a git submodule, runs security tests against the real app in an isolated temporary environment, and records the results as findings.

## Status

| Phase | Scope | Status |
|-------|-------|--------|
| 0 | Foundations: repo hygiene, submodule, pytest harness, SAST, dependency and secret scanning in CI | done |
| 1 | Threat model | done |
| 2 | Dashboard v1 | done |
| 3 | Exploit tests | planned |
| 4 | Fuzz and DAST | planned |
| 5 | Fix and prove | planned |
| 6 | Ops security | planned |
| 7 | Dashboard v2 | planned |

Phase details are in the design document.

## Dashboard

The dashboard is published at <https://petterramstad.github.io/roomstudio-security/>. It shows the findings with their severity and status, the result of every check in the pipeline, the dependency audit, the threat model with its data-flow diagram, how current security threats apply to RoomStudio, and the method behind it all. A finding in RoomStudio's own code that is not fixed yet shows only its ID, severity and status until the fix has landed. Issues that are already public, such as dependency advisories, are shown in full. The `dashboard` workflow regenerates the data on every push to `main` and every night: it runs the tests and scanners, turns their output into one `report.json` with `tools/build_report.py`, builds the static React site in `site/`, checks it with unit tests, Playwright and axe, and Lighthouse, and deploys it to GitHub Pages. The site makes no requests to other servers and loads no third-party scripts, fonts or trackers.

To work on the site locally, run `npm ci --ignore-scripts` and `npm run dev` in `site/`. It reads the sample data committed in `site/public/data/report.json`.

## Threat model

The threat model is written as code with OWASP pytm. It lists what is worth attacking, who might attack it, and 20 security hypotheses that phase 3 will test. See [threat-model/README.md](threat-model/README.md) for the details, and the data-flow diagram below.

![Data-flow diagram](threat-model/out/dfd.svg)

The rules for what may be tested are in [ops/rules-of-engagement.md](ops/rules-of-engagement.md).

## Running the tests

```bash
git clone --recursive https://github.com/PetterRamstad/roomstudio-security
cd roomstudio-security
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r roomstudio/backend/requirements.txt
pip install -r requirements-dev.txt
pytest
```

On Windows (PowerShell or cmd), create and activate the virtual environment with:

```powershell
py -3.11 -m venv .venv
.venv\Scripts\activate
```

Then run the same two `pip install` commands and `pytest`.

Install RoomStudio's requirements first and this repository's second, as two separate commands. RoomStudio pins an older pytest, and the second install replaces it with the version this suite needs.

If you cloned without `--recursive`, run `git submodule update --init`.

Tests use a temporary database, artifact directory and bytecode cache, so nothing is written into the RoomStudio checkout.

## Design

See [docs/design/2026-12-19-roomstudio-security-design.md](docs/design/2026-12-19-roomstudio-security-design.md).

## License

MIT
