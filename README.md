# roomstudio-security

RoomStudio is a FastAPI and React app that turns photos of a room into an interactive 3D view, with a SwarmUI/GPU backend for image generation. This repository is a separate security test suite and dashboard for it. It pins RoomStudio as a git submodule, runs security tests against the real app in an isolated temporary environment, and records the results as findings.

## Status

| Phase | Scope | Status |
|-------|-------|--------|
| 0 | Foundations: repo hygiene, submodule, pytest harness, SAST, dependency and secret scanning in CI | in progress |
| 1 | Threat model | in progress |
| 2 | Dashboard v1 | planned |
| 3 | Exploit tests | planned |
| 4 | Fuzz and DAST | planned |
| 5 | Fix and prove | planned |
| 6 | Ops security | planned |
| 7 | Dashboard v2 | planned |

Phase details are in the design document.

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
