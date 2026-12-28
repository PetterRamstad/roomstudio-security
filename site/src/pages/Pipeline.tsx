import { BarChart, Panel, ScrollRegion } from '../components';
import type { PipelineEntry, PythonDependency, Report, SarifCounts } from '../data';
import { safeRepoUrl } from '../format';
import { ExternalLink, PageHeader, SectionHeading, StatusChip, Unavailable } from './parts';

/** One plain sentence per check, from the tool table in the design document (section 5.3). */
const WHAT_IT_CHECKS: Record<string, string> = {
  pytest: 'Runs the security and regression tests that back each finding and will guard each fix.',
  'pip-audit': 'Checks the Python packages RoomStudio installs against advisories published through PyPI.',
  'npm-audit': 'Checks the frontend npm packages against published advisories.',
  bandit: 'Looks for common security mistakes in the Python code.',
  semgrep: 'Matches framework-specific risky patterns in Python, FastAPI and React code.',
  codeql: 'Traces untrusted data through the Python and TypeScript code to find injection and similar bugs.',
  gitleaks: 'Scans the commit history and new commits for leaked secrets.',
  'threat-model': 'Regenerates the data-flow diagram and threat list from the model written as code.',
  scorecard: 'Rates the repository against OpenSSF supply-chain practices such as branch protection and pinned dependencies.',
};

const GATE: Record<PipelineEntry['gate'], { label: string; detail: string }> = {
  blocking: { label: 'Blocking', detail: 'fails the build' },
  'report-only': { label: 'Report only', detail: 'reported, never fails the build' },
};

const COUNT_LABELS: Record<string, string> = {
  passed: 'Passed',
  failed: 'Failed',
  xfailed: 'Expected failures',
  xpassed: 'Unexpected passes',
  skipped: 'Skipped',
  errors: 'Errors',
  packages: 'Packages',
  advisories: 'Advisories',
  known: 'Tracked under RS-001',
  untriaged: 'Untriaged',
  total: 'Total',
  info: 'Info',
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  critical: 'Critical',
  elements: 'Elements',
  dataflows: 'Data flows',
  boundaries: 'Trust boundaries',
  threats: 'Threats enumerated',
  score: 'Score',
  checks: 'Checks',
};

const isSarif = (c: PipelineEntry['counts']): c is SarifCounts =>
  'by_level' in c && typeof c.by_level === 'object' && c.by_level !== null && Array.isArray((c as SarifCounts).top_rules);

function Counts({ entry }: { entry: PipelineEntry }) {
  const c = entry.counts;
  if (isSarif(c)) {
    return (
      <>
        <dl className="metrics">
          <div>
            <dt>Results</dt>
            <dd>{c.total}</dd>
          </div>
          {Object.entries(c.by_level).map(([level, n]) => (
            <div key={level}>
              <dt>{level[0]!.toUpperCase() + level.slice(1)}</dt>
              <dd>{n}</dd>
            </div>
          ))}
        </dl>
        {c.top_rules.length ? (
          <>
            <p className="tool-card__sub">Top rules</p>
            <ul className="rule-list">
              {c.top_rules.map((r) => (
                <li key={r.rule}>
                  <span className="mono">{r.rule}</span>
                  <span className="rule-list__count">{r.count}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </>
    );
  }
  const numbers = Object.entries(c).filter((kv): kv is [string, number] => typeof kv[1] === 'number');
  if (numbers.length === 0) return null;
  return (
    <dl className="metrics">
      {numbers.map(([key, n]) => (
        <div key={key}>
          <dt>{COUNT_LABELS[key] ?? key}</dt>
          <dd>{n}</dd>
        </div>
      ))}
    </dl>
  );
}

function ToolCard({ entry }: { entry: PipelineEntry }) {
  const gate = GATE[entry.gate] ?? GATE['report-only'];
  return (
    <article className={`glass tool-card tool-card--${entry.status} reveal`}>
      <header className="tool-card__head">
        <h3 className="tool-card__name">{entry.name}</h3>
        <StatusChip entry={entry} />
      </header>
      <p className="tool-card__what">{WHAT_IT_CHECKS[entry.id] ?? `A ${entry.category} check.`}</p>
      <p className="tool-card__gate">
        <span className={`gate gate--${entry.gate}`}>{gate.label}</span> {gate.detail}
      </p>
      <p className="tool-card__summary">{entry.summary}</p>
      <Counts entry={entry} />
      <p className="tool-card__link">
        <ExternalLink href={safeRepoUrl(entry.details_url)}>
          Evidence on GitHub<span className="visually-hidden"> for {entry.name}</span>
        </ExternalLink>
      </p>
    </article>
  );
}

const advisories = (n: number) => (n === 1 ? '1 advisory' : `${n} advisories`);

/** The fix column never claims a version fixes advisories that have no fix yet (RS-001). */
function fixText(d: PythonDependency): string {
  const open = d.no_fix ?? 0;
  if (d.fix === null) return open > 0 ? `No fix published yet for ${advisories(open)}` : 'No fix listed';
  if (open === 0) return d.fix;
  return `${d.fix} (${open === 1 ? '1 advisory has' : `${open} advisories have`} no fix yet)`;
}

export function Pipeline({ report }: { report: Report }) {
  const deps = report.dependencies;
  const python = deps.status === 'ok' ? deps.python : null;
  const npm = deps.status === 'ok' ? deps.npm : null;
  return (
    <div className="page">
      <PageHeader
        title="Pipeline"
        lead="Every check that runs in CI, what it looks at, and whether it can fail the build. Statuses come from the last generated report; a check with no output shows no data rather than a made-up zero."
      />

      <section aria-labelledby="checks-heading">
        <SectionHeading id="checks-heading">Checks</SectionHeading>
        <div className="tool-grid">
          {report.pipeline.map((p) => (
            <ToolCard key={p.id} entry={p} />
          ))}
        </div>
      </section>

      <Panel title="Python dependency advisories" className="reveal">
        {python === null ? (
          <Unavailable reason="No pip-audit report was available when this report was generated." />
        ) : python.length === 0 ? (
          <p>No known advisories.</p>
        ) : (
          <div className="deps">
            <BarChart
              bars={python.map((d) => ({ label: d.package, value: d.advisories }))}
              label="Advisories per Python package"
            />
            <ScrollRegion label="Python packages and fix versions, scrolls sideways on small screens">
              <table className="data-table">
                <caption className="visually-hidden">
                  Python packages with advisories, and the lowest version that fixes the advisories with a published fix
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Package</th>
                    <th scope="col">Installed</th>
                    <th scope="col">Advisories</th>
                    <th scope="col">Fix</th>
                  </tr>
                </thead>
                <tbody>
                  {python.map((d) => (
                    <tr key={d.package}>
                      <th scope="row" className="mono">
                        {d.package}
                      </th>
                      <td className="mono">{d.version}</td>
                      <td className="num">{d.advisories}</td>
                      <td className="mono">{fixText(d)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </div>
        )}
        {/* npm results stand on their own, so they show even when pip-audit had no report. */}
        {npm ? (
          <p className="note">
            npm audit:{' '}
            {Object.entries(npm.by_severity)
              .map(([sev, n]) => `${n} ${sev}`)
              .join(', ')}
            .
          </p>
        ) : null}
      </Panel>
    </div>
  );
}
