# Threat landscape review, 28 December 2026

This review asks which current security issues matter for RoomStudio, a self-hosted AI app, and what this project should do about them. It feeds the dashboard's Current threats page and section 12.1 of the design document. Issues that do not touch RoomStudio, such as DDoS against public services, are left out on purpose.

## Summary

| Issue | Where it touches RoomStudio | Hypothesis | Response |
|---|---|---|---|
| Supply-chain worms | npm and PyPI packages, GitHub Actions | H-19 | CI protections in place; hash and digest pinning in phase 6 |
| Planted AI agent files | Both repositories | none | Guard test in place |
| Model files that run code | Models loaded on the owner's PC | H-16 | Tests in phase 3, hash checks in phase 5 |
| Exploitation faster than patching | Known advisories (RS-001) | H-05 | Audit gate in place; risk ranking in phase 3 |
| Agents without enough control | Agent workflow approval | H-13 | Tests in phase 3 |
| Product security law | Not expected to apply | none | Voluntary practice; SBOM in phase 4 |

## What the sources say

**Norway and Europe.** NSM raised the national cyber risk level to high in the last week of October 2026 (Nasjonal sikkerhetsmyndighet, 2026). It is the second highest of five levels, and the first time the level was made public (Universitetet i Oslo, 2026). ENISA expects AI to directly enable more phases of the attack chain in 2026 (European Commission, 2026). The same summary says exploitation was behind 60.4% of unauthorized access cases. The dashboard leaves that number out, because other coverage reports that it applies only to the small share of cases where the way in was identified.

**Supply-chain worms.** Research Special Operations (2026) at Tenable describes how the TanStack compromise (CVE-2026-45321) combined a `pull_request_target` workflow, a poisoned Actions cache and tokens read from runner memory. The malicious packages carried valid SLSA provenance, because the real pipeline built them. Provenance shows where a package was built, not that it is safe. The article recommends commit-pinned actions, install scripts off, and a minimum release age.

**Planted agent files.** Lempert and Shadkhan (2026) counted about 385 repositories with settings files that start a credential stealer when the folder is opened in Claude Code, Gemini CLI, Cursor or VS Code. These are one vendor's own counts, and the article gives slightly different totals in different sections.

**Model files.** Beek (2025) at Rapid7 found malicious PyTorch files on Hugging Face that installed remote access trojans. The usual advice is to load with `weights_only`, but CVE-2026-24747 allowed code execution through that loader until PyTorch 2.10.0 (GitHub, 2026).

**Patching.** Verizon (2026) reports exploitation as the first step in 31% of breaches, ahead of stolen credentials for the first time in the report's 19 years. NIST (2026) now prioritizes analysis for known exploited vulnerabilities, federal software and critical software. A project like this one cannot wait for a score from the National Vulnerability Database, so it needs its own ranking.

**Agentic AI.** The OWASP GenAI Security Project (2025) lists the main risks for agentic applications. ASI02, tool misuse (OWASP GenAI Security Project, n.d.), is the one H-13 maps to.

**Regulation.** Cyber Resilience Act reporting duties started on 11 September 2026, with the full rules from December 2027 (National Cyber Security Centre Ireland, 2026). Open source that is not monetized falls outside the Act (Travers Smith, 2026). This is a reading of public guidance, not legal advice.

## Limits

- NIST, NSM, Verizon and OWASP are primary sources. The ENISA statements come from the European Commission's summary, not from the report itself. Tenable, Rapid7 and AIR are security vendors reporting their own research.
- The review covers issues found on one day. It should be repeated when the page is edited, and the review date moved.

## References

Beek, C. (2025, July 1). *From .pth to p0wned: Abuse of pickle files in AI model supply chains*. Rapid7. https://www.rapid7.com/blog/post/from-pth-to-p0wned-abuse-of-pickle-files-in-ai-model-supply-chains/

European Commission. (2026). *ENISA Threat Landscape 2026*. Digital Skills and Jobs Platform. https://digital-skills-jobs.europa.eu/en/learning-space/resources/enisa-threat-landscape-2026

GitHub. (2026). *PyTorch vulnerable to remote code execution via untrusted checkpoint files* (GHSA-63cw-57p8-fm3p). GitHub Advisory Database. https://github.com/advisories/GHSA-63cw-57p8-fm3p

Lempert, S., & Shadkhan, A. (2026, December 10). *AI Hulud: A live malicious campaign targeting AI agents is spreading through 385 repositories, poisoning configuration files agents load*. AIR Research Lab. https://www.air.security/blog-posts/ai-hulud

Nasjonal sikkerhetsmyndighet. (2026, October 29). *Ber befolkningen forberede seg på cyberangrep*. https://nsm.no/aktuelt/ber-befolkningen-forberede-seg-pa-cyberangrep

National Cyber Security Centre Ireland. (2026, September 11). *Cyber Resilience Act: Reporting obligations*. https://ncsc.gov.ie/cra/

National Institute of Standards and Technology. (2026, April 15). *NIST updates NVD operations to address record CVE growth*. https://www.nist.gov/news-events/news/2026/04/nist-updates-nvd-operations-address-record-cve-growth

OWASP GenAI Security Project. (n.d.). *ASI02: Tool misuse and exploitation*. https://genai.owasp.org/agentic-applications-2026/asi02-tool-misuse-and-exploitation/

OWASP GenAI Security Project. (2025, December 9). *OWASP Top 10 for Agentic Applications for 2026*. https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications/

Research Special Operations. (2026, May 21). *Mini Shai-Hulud: Frequently asked questions about the TeamPCP npm and PyPI supply chain campaign*. Tenable. https://www.tenable.com/blog/mini-shai-hulud-frequently-asked-questions

Travers Smith. (2026, September 11). *The EU Cyber Resilience Act's vulnerability and incident reporting requirements are now live*. https://www.traverssmith.com/knowledge/knowledge-container/the-eu-cyber-resilience-acts-vulnerability-and-incident-reporting-requirements-are-now-live/

Universitetet i Oslo. (2026). *Nasjonal sikkerhetsmyndighet hever cyberrisikonivået*. https://www.uio.no/tjenester/it/aktuelt/om-it/2026/sikkerhetsniva.html

Verizon. (2026, May 19). *Vulnerability exploitation top breach entry point, 2026 industry-wide DBIR finds*. https://www.verizon.com/about/news/breach-industry-wide-dbir-finds
