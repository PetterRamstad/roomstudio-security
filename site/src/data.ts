// Types mirror the report.json contract produced by tools/build_report.py (schema 1).
// Fields that depend on optional pipeline artifacts are nullable: when an input is
// missing the generator writes null (or "unavailable"), never a made-up zero.

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type FindingStatus = 'open' | 'fixed' | 'withheld' | 'accepted';
export type TestOutcome = string;

export interface FindingTest {
  nodeid: string;
  outcome: TestOutcome;
}

/** A finding that is safe to show in full. */
export interface PublicFinding {
  id: string;
  severity: Severity;
  status: Exclude<FindingStatus, 'withheld'>;
  found: string;
  fixed_in: string | null;
  advisory: string | null;
  title: string;
  summary_md: string;
  body_md: string;
  cvss: number | string | null;
  cwe: number | string | null;
  asvs: string[];
  api: string[];
  tests: FindingTest[];
  withheld?: undefined;
}

/** A withheld finding carries only these four fields. Never render anything else. */
export interface WithheldFinding {
  id: string;
  severity: Severity;
  status: 'withheld';
  found: string;
  withheld: true;
}

export type Finding = PublicFinding | WithheldFinding;

export interface Hypothesis {
  id: string;
  title: string;
  priority: Severity;
  stride: string[];
  status: string;
  asvs: string[];
  api: string[];
  other: string[];
  threats: { element: string; sid: string }[];
}

export type PipelineStatus = 'pass' | 'fail' | 'unavailable';

export interface PipelineEntry {
  id: string;
  name: string;
  category: string;
  status: PipelineStatus;
  summary: string;
  counts: Record<string, number>;
  gate: 'blocking' | 'report-only';
  details_url: string;
}

export interface TestCounts {
  passed: number;
  failed: number;
  xfailed: number;
  xpassed: number;
  skipped: number;
  errors: number;
}

export interface Summary {
  findings: {
    total: number;
    open: number;
    fixed: number;
    withheld: number;
    accepted: number;
    by_severity: Record<Severity, number>;
  };
  /** null when no JUnit report was available. */
  tests: TestCounts | null;
  hypotheses: { total: number; untested: number; confirmed: number; refuted: number };
  /** null when the threat model outputs were not available. */
  threat_model: { elements: number; dataflows: number; boundaries: number; threats: number } | null;
}

export interface PythonDependency {
  package: string;
  version: string;
  advisories: number;
  fix: string | null;
}

export interface Dependencies {
  python: PythonDependency[] | null;
  npm: { by_severity: Record<string, number> } | null;
  status: 'ok' | 'unavailable';
}

export interface Scorecard {
  status: 'ok' | 'unavailable';
  score: number | null;
  checks: { name: string; score: number }[];
}

export interface TimelineEvent {
  date: string;
  event: 'found' | 'fixed' | 'disclosed';
  finding: string;
}

export interface Report {
  schema: 1;
  generated: {
    at: string;
    /** Short SHAs; null when git metadata was unavailable. */
    repo_commit: string | null;
    roomstudio_commit: string | null;
  };
  summary: Summary;
  findings: Finding[];
  hypotheses: Hypothesis[];
  pipeline: PipelineEntry[];
  dependencies: Dependencies;
  scorecard: Scorecard;
  timeline: TimelineEvent[];
}

export class ReportError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ReportError';
  }
}

export const REPORT_URL = `${import.meta.env.BASE_URL}data/report.json`;

export async function loadReport(fetchImpl: typeof fetch = fetch): Promise<Report> {
  let response: Response;
  try {
    response = await fetchImpl(REPORT_URL, { headers: { Accept: 'application/json' } });
  } catch (cause) {
    throw new ReportError('Could not reach the report data.', { cause });
  }
  if (!response.ok) {
    throw new ReportError(`The report data request failed with status ${response.status}.`);
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch (cause) {
    throw new ReportError('The report data is not valid JSON.', { cause });
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ReportError('The report data has an unexpected shape.');
  }
  const schema = (data as { schema?: unknown }).schema;
  if (schema !== 1) {
    throw new ReportError(`Unsupported report schema ${String(schema)}; this dashboard reads schema 1.`);
  }
  return data as Report;
}
