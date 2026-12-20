# Rules of engagement

These rules apply to every test, fuzzer and scan in this repository.

## What may be tested

- Only RoomStudio instances that I own and run: the in-process test app, CI runs, and my own running copy on my own machine.
- Only my own data and test data I create. Never other people's data, including photos uploaded by people I invited.

## What must never be tested

- SwarmUI's infrastructure or code hosting. SwarmUI is a dependency; I test how RoomStudio treats its responses, using a fake SwarmUI.
- Tailscale's infrastructure, accounts or network.
- GitHub's infrastructure, or repositories that are not mine.
- Any machine or tailnet node I do not own.

## Live tests against my machine

- The local live-test command runs only the safe subset. It contains no load tests and no denial-of-service tests.
- It targets my own machine only and must refuse any other address.
- Tests that could exhaust the GPU, disk or memory run only against the in-process app with a fake SwarmUI, never against the real service.
- Test data uses images I create. Real invited-user data is not used.

## Findings that are not yet fixed

- A confirmed finding is reported through a draft private security advisory, as described in `SECURITY.md`.
- Details stay private until a fix has landed. The dashboard shows only the ID, severity, status and a note that details are withheld.
- Exceptions: issues that are already public, such as known advisories in dependencies.
- The full workflow is in section 9 of the design document.
