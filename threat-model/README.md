# Threat model

This directory holds the threat model of RoomStudio, written as code. It answers four questions: what is worth attacking, who might attack it, where untrusted data crosses a boundary, and which weaknesses are worth testing first.

## Key terms

A **data-flow diagram** (DFD) shows the parts of a system (processes, data stores, people) and the data moving between them. A **trust boundary** is a line on that diagram where the level of trust changes, for example between the internet and the owner's PC. Most security problems appear where data crosses such a line without being checked.

## Current state

These numbers are read from the committed outputs in `out/` and `hypotheses.yaml`. CI regenerates the outputs on every pull request and fails if the committed copies differ, so they match the model.

| Item | Count |
|---|---|
| Elements (actors, processes, servers, data stores) | 16 |
| Data flows | 19 |
| Boundaries in the diagram | 4 |
| Threats emitted by pytm | 422 |
| Security hypotheses | 20 (H-01 to H-20) |

Every hypothesis is **untested**. Testing starts in phase 3, and a hypothesis becomes a finding only when a test proves it.

![Data-flow diagram](out/dfd.svg)

## Assets

What an attacker wants.

| Asset | Why it matters |
|---|---|
| Room photos | Pictures of the inside of people's homes. Phone photos often carry GPS coordinates in EXIF. Highest privacy value. |
| API token | Full access to everything |
| Owner's PC | RoomStudio runs as the owner's user, so code execution here is the worst case |
| GPU time | Expensive and easy to exhaust |
| SQLite database | Preferences, design history, catalog |
| Model weights and checkouts | Loaded and executed by the backend |
| GitHub repositories and CI | Supply chain for both repositories |

## Threat actors

| Actor | Access | Realistic? |
|---|---|---|
| Invited user (curious or malicious) | Valid token, through the tunnel | Yes |
| Anyone on the internet | Only if the tunnel is misconfigured (Funnel instead of Serve, or local mode behind a proxy) | Yes, through mistakes |
| A malicious website open in the owner's browser | Can send requests to `localhost:8000` from the owner's machine | Yes |
| A hostile file | A crafted image uploaded by any of the above | Yes |
| A compromised dependency or model file | Runs inside the backend | Yes (supply chain) |
| A compromised SwarmUI | Returns crafted responses | Low, but cheap to test |

## Trust boundaries

1. Internet to tunnel (Tailscale identity)
2. Tunnel to RoomStudio API (token, loopback check)
3. Browser origin to local API (CORS, Host header)
4. API to image parsers (untrusted bytes)
5. API to SwarmUI and InSpatio (local services and subprocesses)
6. API to model code and weights on disk
7. Developer to GitHub to CI (supply chain)

The diagram draws only some of these as boxes (4 boundaries); the rest are carried by the data flows and the hypotheses.

## How hypotheses link to threats

`hypotheses.yaml` lists the 20 hypotheses from section 4.4 of the design document. Each entry names the model elements it concerns and links to specific threats by `[element, SID]` pairs. Those threats come from two sources:

- pytm's built-in threat library, which produces most of the 422 entries in `out/findings.json`.
- Project threats `RS01` to `RS10` in `threats-extra.json`, written for weaknesses specific to RoomStudio that the generic library does not describe.

`tools/hypotheses.py` and the tests in `tests/threat_model/` check that every link points at a threat that exists in the model. Each hypothesis also carries OWASP API Top 10 and ASVS mappings and a priority.

## Files

| File | Purpose |
|---|---|
| `tm.py` | The model: elements, boundaries and data flows |
| `threats-extra.json` | Project threats `RS01` to `RS10` |
| `hypotheses.yaml` | Hypothesis register H-01 to H-20 |
| `build.py` | Builds everything in `out/` |
| `out/dfd.dot`, `out/dfd.svg` | Data-flow diagram as Graphviz source and as SVG |
| `out/findings.json` | Every threat pytm emits for the model |
| `out/model.json` | Elements, boundaries and data flows |

## Regenerating

You need Python 3.11 and [Graphviz](https://graphviz.org/download/) (the `dot` command).

Linux or macOS:

```bash
python3.11 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
python threat-model/build.py threat-model/out
```

Windows (PowerShell):

```powershell
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
python threat-model/build.py threat-model/out
```

Commit the changed files in `out/`. The `threat-model` workflow rebuilds on each pull request and fails if `dfd.dot`, `findings.json` or `model.json` differ from what is committed. The SVG is not compared, because Graphviz versions can draw it slightly differently.
