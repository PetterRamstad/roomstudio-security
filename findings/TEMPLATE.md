---
# Copy this file to findings/RS-NNN.md. The id must match the file name.
id: RS-000
title: Short, specific title of the weakness
severity: medium          # critical | high | medium | low | info
status: open              # open | withheld | fixed | accepted
# withheld: this file is public on GitHub, so a withheld finding may hold only the placeholder.
#   The title must be exactly "Withheld", the Markdown body must be empty, and cwe, cvss, asvs,
#   api and advisory must be absent or empty. tools/findings.py rejects anything more. Keep the
#   write-up in the private draft advisory and fill this file in when the fix lands.
found: 2026-01-01         # YYYY-MM-DD
# cwe: 79                 # CWE number, integer
# cvss: "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:L/VI:N/VA:N/SC:N/SI:N/SA:N"
# asvs: ["V5.1.1"]        # OWASP ASVS requirements
# api: ["API1:2023"]      # OWASP API Security Top 10 entries
# fixed_in: "abc1234"     # commit SHA (7 to 40 hex), quoted; required when status is fixed
# advisory: https://github.com/PetterRamstad/RoomStudio/security/advisories/GHSA-xxxx-xxxx-xxxx
---

## Summary

Plain language, 2 to 4 sentences. What is wrong, who can exploit it, and what they gain.

## Impact

What an attacker can do and what data or function is at risk.

## Affected component

File, route or module in RoomStudio, with the commit it was observed on.

## Reproduction

Test node ID, for example `tests/security/test_example.py::test_name`.

## Fix

How the weakness is or will be remediated, or why it is accepted.

## Timeline

- Found: YYYY-MM-DD
- Reported: YYYY-MM-DD
- Fixed: YYYY-MM-DD

## References

- Links to CWE, ASVS, advisories and related material.
