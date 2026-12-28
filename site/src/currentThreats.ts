/**
 * What the Current threats page says. Reviewed by hand, so REVIEWED must move with every edit.
 * tests/supply_chain/test_current_threats.py checks that every file and hypothesis named here
 * exists, and test_ci_hygiene.py checks that the CI protections listed as in place really are.
 */
export interface Source {
  label: string;
  href: string;
}

export interface Action {
  text: string;
  /** Path in this repository that proves the claim. */
  evidence: string;
}

export interface Plan {
  text: string;
  phase: 3 | 4 | 5 | 6 | 7;
}

export interface Threat {
  id: string;
  title: string;
  happening: string;
  relevance: string;
  hypotheses: string[];
  inPlace: Action[];
  planned: Plan[];
  sources: Source[];
}

export const REVIEWED = '2026-12-28';

export const THREATS: Threat[] = [
  {
    id: 'supply-chain-worms',
    title: 'Worms in the software supply chain',
    happening:
      'Mini Shai-Hulud spread through npm and PyPI by stealing publishing rights from the projects it infected. In the TanStack case it entered through a workflow that ran code from an outside pull request, then published through the real build pipeline. The malicious versions therefore carried valid proof of origin.',
    relevance:
      "RoomStudio and this repository both install packages from npm and PyPI, and both build in GitHub Actions. The measures below protect this repository; RoomStudio's own CI is covered by H-19.",
    hypotheses: ['H-19'],
    inPlace: [
      {
        text: 'Every action in this repository is pinned to a full commit, no workflow uses pull_request_target, and none has write access by default.',
        evidence: 'tests/supply_chain/test_ci_hygiene.py',
      },
      { text: 'The site build installs npm packages with install scripts turned off.', evidence: '.github/workflows/dashboard.yml' },
      { text: 'Routine updates wait seven days after a release. Security updates do not wait.', evidence: '.github/dependabot.yml' },
    ],
    planned: [{ text: 'Pin the Semgrep container by digest and Python packages by hash.', phase: 6 }],
    sources: [
      { label: 'Tenable, May 2026', href: 'https://www.tenable.com/blog/mini-shai-hulud-frequently-asked-questions' },
    ],
  },
  {
    id: 'coding-agents',
    title: 'AI coding agents as the way in',
    happening:
      'In December 2026 AIR Research Lab reported AI Hulud. Stolen GitHub tokens were used to commit settings files for Claude Code, Gemini CLI, Cursor and VS Code into about 385 repositories, so that opening the folder could start a credential stealer.',
    relevance:
      'A planted settings file would run on any computer that opens the repository in one of these tools, including the one that holds RoomStudio.',
    hypotheses: [],
    inPlace: [
      {
        text: 'A test fails if this repository, or the RoomStudio commit under audit, contains the kinds of files seen in AI Hulud or similar ones.',
        evidence: 'tests/supply_chain/test_agent_files.py',
      },
    ],
    planned: [{ text: 'Add a planted agent file to the incident runbook as a drill.', phase: 6 }],
    sources: [{ label: 'AIR Research Lab, December 2026', href: 'https://www.air.security/blog-posts/ai-hulud' }],
  },
  {
    id: 'model-files',
    title: 'AI model files that run code',
    happening:
      'Many model files use the Python pickle format, which can run commands when it is opened. Rapid7 found such files on Hugging Face that installed remote access trojans. The safer weights_only loader in PyTorch has also been bypassed: CVE-2026-24747, fixed in version 2.10.0.',
    relevance:
      'RoomStudio loads several downloaded models on the owner\'s PC. A model file is treated as code from a stranger, not as data.',
    hypotheses: ['H-16'],
    inPlace: [],
    planned: [
      { text: 'Test how models are loaded, and audit the optional AI dependencies as well as the core ones.', phase: 3 },
      { text: 'Verify model files by hash before loading.', phase: 5 },
    ],
    sources: [
      { label: 'Rapid7, July 2025', href: 'https://www.rapid7.com/blog/post/from-pth-to-p0wned-abuse-of-pickle-files-in-ai-model-supply-chains/' },
      { label: 'PyTorch advisory', href: 'https://github.com/advisories/GHSA-63cw-57p8-fm3p' },
    ],
  },
  {
    id: 'patch-race',
    title: 'Known flaws exploited before they are patched',
    happening:
      'Verizon found that 31% of breaches in its 2026 report began with an exploited vulnerability, ahead of stolen credentials for the first time. Meanwhile, since April 2026 NIST gives full analysis only to the vulnerabilities it ranks highest, so its own analysis of a flaw may never arrive.',
    relevance: 'RoomStudio has known advisories in its dependencies today. They are listed openly as RS-001.',
    hypotheses: ['H-05'],
    inPlace: [
      {
        text: "On every pull request and every night, the build fails on a new advisory in RoomStudio's core Python packages, and on high or critical npm advisories.",
        evidence: '.github/workflows/deps.yml',
      },
      { text: 'That check caught CVE-2026-137940 in Pillow, which is now recorded in RS-001.', evidence: 'findings/RS-001.md' },
    ],
    planned: [
      { text: 'Rank advisories by known exploitation (CISA KEV), exploit probability (EPSS) and whether RoomStudio can reach the code.', phase: 3 },
    ],
    sources: [
      { label: 'Verizon, May 2026', href: 'https://www.verizon.com/about/news/breach-industry-wide-dbir-finds' },
      { label: 'NIST, April 2026', href: 'https://www.nist.gov/news-events/news/2026/04/nist-updates-nvd-operations-address-record-cve-growth' },
    ],
  },
  {
    id: 'agentic-ai',
    title: 'AI agents that act without enough control',
    happening:
      'Agents now call tools and start work on their own. OWASP published a Top 10 for agentic applications covering risks such as tool misuse (ASI02), where an agent is steered into using a permitted tool in a harmful way.',
    relevance:
      'RoomStudio has an agent workflow that plans design steps and asks for approval before running them. That approval step is what needs to hold.',
    hypotheses: ['H-13'],
    inPlace: [],
    planned: [{ text: 'Try to skip, repeat, replay and steal an approval.', phase: 3 }],
    sources: [
      { label: 'OWASP on ASI02', href: 'https://genai.owasp.org/agentic-applications-2026/asi02-tool-misuse-and-exploitation/' },
      { label: 'OWASP Top 10 for Agentic Applications', href: 'https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications/' },
    ],
  },
  {
    id: 'product-regulation',
    title: 'Product security becomes law',
    happening:
      'Since 11 September 2026 the EU Cyber Resilience Act requires manufacturers to report actively exploited vulnerabilities and severe incidents. The remaining requirements, including vulnerability handling, apply from December 2027.',
    relevance:
      'Open source that is not monetized falls outside the Act, so it is not expected to apply to RoomStudio. The project follows some of the same practices by choice and claims no compliance.',
    hypotheses: [],
    inPlace: [{ text: 'A security policy with a private reporting route and a disclosure process.', evidence: 'SECURITY.md' }],
    planned: [{ text: 'Publish a software bill of materials (SBOM) for RoomStudio with each report.', phase: 4 }],
    sources: [
      { label: 'NCSC Ireland, September 2026', href: 'https://ncsc.gov.ie/cra/' },
      {
        label: 'Travers Smith, 2026',
        href: 'https://www.traverssmith.com/knowledge/knowledge-container/the-eu-cyber-resilience-acts-vulnerability-and-incident-reporting-requirements-are-now-live/',
      },
    ],
  },
];
