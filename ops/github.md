# GitHub settings checklist

These settings cannot be applied from the build environment, so the repository owner applies them in the GitHub web UI. Tick each box once done. Repository names: `PetterRamstad/roomstudio-security` (this repo) and `PetterRamstad/RoomStudio` (the system under test).

## Account

- [ ] **Passkey or security-key two-factor authentication.**
  Profile picture > Settings > Password and authentication > Two-factor authentication > Add a passkey or security key. Then remove SMS as a method if it is listed.

## Both repositories

Repeat each item for `PetterRamstad/roomstudio-security` and `PetterRamstad/RoomStudio`.

- [ ] **Private vulnerability reporting.**
  Repository > Settings > Advanced Security (under "Security") > Private vulnerability reporting > Enable.
- [ ] **Secret scanning.** Required before push protection can be turned on.
  Repository > Settings > Advanced Security > Secret Protection > Secret scanning > Enable.
- [ ] **Secret scanning push protection.**
  Repository > Settings > Advanced Security > Secret Protection > Push protection > Enable.
- [ ] **Dependabot alerts.**
  Repository > Settings > Advanced Security > Dependabot > Dependabot alerts > Enable.

## roomstudio-security only

- [ ] **Protect `main` with a ruleset.** Pull requests are required, but no human approval is.
  Repository > Settings > Rules > Rulesets > New ruleset > New branch ruleset.
  - Ruleset name: `protect-main`. Enforcement status: Active.
  - Target branches > Add target > Include default branch.
  - Rules to tick: "Restrict deletions", "Block force pushes", "Require a pull request before merging" with **Required approvals set to 0**, and "Require status checks to pass".
  - Under "Require status checks to pass", tick "Require branches to be up to date before merging", then Add checks and add exactly these ten (a check only appears in the picker after it has run once, so open the first pull request before this step):
    - `pytest`
    - `audit`
    - `codeql (python)`
    - `codeql (javascript-typescript)`
    - `bandit`
    - `semgrep`
    - `gitleaks`
    - `threat-model`
    - `report`
    - `site`
  - Click Create.
- [ ] **Leave CodeQL default setup off.**
  Repository > Settings > Advanced Security > Code scanning > CodeQL analysis. Leave default setup off: this repo uses the advanced setup in `.github/workflows/sast.yml`, and turning default setup on makes the required `codeql` checks fail.
- [ ] **Enable GitHub Pages for the dashboard (phase 2).**
  Repository > Settings > Pages > Build and deployment > Source > GitHub Actions. The `deploy` job in `.github/workflows/dashboard.yml` fails on `main` until this is set; pull requests are not affected, because they never deploy.
- [ ] **Keep the default workflow token read-only.**
  Repository > Settings > Actions > General > Workflow permissions > Read repository contents and packages permissions. Leave "Allow GitHub Actions to create and approve pull requests" unticked. Every workflow in this repo declares its own permissions, so the default can stay read-only.

## Notes

- Scorecard (`scorecard.yml`) runs only on `main`, so its check is not in the required list. The same goes for `deploy` in `dashboard.yml`.
- `report` and `site` come from `dashboard.yml`. `report` collects the scanner output for the dashboard in report mode: a failing test or scanner does not fail it, only a broken setup or a report that cannot be built does. The blocking gates stay in the other workflows. `site` fails on a unit test, end-to-end or axe failure, a high or critical npm advisory in `site/`, or a Lighthouse score under its threshold (`site/lighthouserc.json`; the rule for the performance thresholds is in the comment on the Lighthouse step in `dashboard.yml`, and they are recalibrated from the first CI run, the pull request that adds the dashboard; until then that pull request can go red on performance alone, before `main` has ever run the job).
- SARIF uploads to code scanning (`codeql`, `bandit`, `semgrep`) fail on pull requests from forks, because the workflow token there cannot write security events. This is a single-owner repository, so that is accepted.
- `bandit` and `semgrep` are report-only in phase 0 and always succeed unless the tool itself fails. They are required so that a broken scanner cannot go unnoticed.
