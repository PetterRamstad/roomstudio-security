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
}

/**
 * A withheld finding is reduced to these three fields on load (design spec section 9),
 * whatever else arrives in the file. Never render anything else.
 */
export interface WithheldFinding {
  id: string;
  severity: Severity;
  status: 'withheld';
}

export type Finding = PublicFinding | WithheldFinding;

/**
 * under-review: a test confirmed the hypothesis but its finding is still withheld, so the
 * public register does not say confirmed yet (design spec section 9).
 */
export type HypothesisStatus = 'untested' | 'under-review' | 'confirmed' | 'refuted';

export interface Hypothesis {
  id: string;
  title: string;
  priority: Severity;
  stride: string[];
  status: HypothesisStatus;
  asvs: string[];
  api: string[];
  other: string[];
  threats: { element: string; sid: string }[];
}

/** info: a rating with no pass mark (OpenSSF Scorecard), shown as its score. */
export type PipelineStatus = 'pass' | 'fail' | 'info' | 'unavailable';

/** SARIF tools report counts by level and their most frequent rules. */
export interface SarifCounts {
  total: number;
  by_level: Record<string, number>;
  top_rules: { rule: string; count: number }[];
}

export interface PipelineEntry {
  id: string;
  name: string;
  category: string;
  status: PipelineStatus;
  summary: string;
  /** Flat numbers for most tools; SARIF tools add by_level and top_rules. */
  counts: Record<string, number> | SarifCounts;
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
  hypotheses: { total: number; untested: number; under_review: number; confirmed: number; refuted: number };
  /** null when the threat model outputs were not available. */
  threat_model: { elements: number; dataflows: number; boundaries: number; threats: number } | null;
}

export interface PythonDependency {
  package: string;
  version: string;
  advisories: number;
  /** Lowest version that fixes every advisory with a published fix; null when none has one. */
  fix: string | null;
  /** Advisories that no version newer than the installed one fixes; `fix` does not cover them. */
  no_fix: number;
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
  return normalizeReport(data);
}

const SEVERITIES: readonly string[] = ['critical', 'high', 'medium', 'low', 'info'];
const STATUSES: readonly string[] = ['open', 'fixed', 'withheld', 'accepted'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A light shape check: the keys and arrays the pages rely on must exist, so a malformed
 * file shows the error panel instead of crashing a page. Withheld findings are reduced to
 * id, severity and status here, and their timeline events dropped, as defence in depth if the
 * generator ever leaks more.
 */
export function normalizeReport(data: unknown): Report {
  const fail = (what: string): never => {
    throw new ReportError(`The report data is malformed: ${what}.`);
  };
  if (!isObject(data)) fail('not an object');
  const r = data as Record<string, unknown>;
  if (!isObject(r.generated) || typeof r.generated.at !== 'string') fail('generated.at is missing');
  if (!isObject(r.summary) || !isObject(r.summary.findings) || !isObject(r.summary.hypotheses)) {
    fail('summary is missing');
  }
  for (const key of ['findings', 'hypotheses', 'pipeline', 'timeline']) {
    if (!Array.isArray(r[key])) fail(`${key} is not a list`);
  }
  for (const key of ['dependencies', 'scorecard']) {
    if (!isObject(r[key])) fail(`${key} is missing`);
  }
  const findings = (r.findings as unknown[]).map((raw): Finding => {
    if (!isObject(raw) || typeof raw.id !== 'string') return fail('a finding has no id');
    if (typeof raw.severity !== 'string' || !SEVERITIES.includes(raw.severity)) {
      return fail(`finding ${raw.id} has an unknown severity`);
    }
    if (typeof raw.status !== 'string' || !STATUSES.includes(raw.status)) {
      return fail(`finding ${raw.id} has an unknown status`);
    }
    if (raw.status === 'withheld') {
      return { id: raw.id, severity: raw.severity as Severity, status: 'withheld' };
    }
    if (typeof raw.title !== 'string' || typeof raw.body_md !== 'string' || !Array.isArray(raw.tests)) {
      return fail(`finding ${raw.id} is missing its title, text or tests`);
    }
    return raw as unknown as PublicFinding;
  });
  // A withheld finding has no dates: drop any timeline event that names one.
  const withheld = new Set(findings.filter(isWithheld).map((f) => f.id));
  const timeline = (r.timeline as unknown[]).filter(
    (e): e is TimelineEvent => isObject(e) && typeof e.finding === 'string' && !withheld.has(e.finding),
  );
  return { ...(r as unknown as Report), findings, timeline };
}

export const isWithheld = (f: Finding): f is WithheldFinding => f.status === 'withheld';
