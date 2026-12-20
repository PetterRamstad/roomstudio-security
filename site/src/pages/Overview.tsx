import { AreaChart, LazyMarkdown, Panel, SeverityBadge, SeverityDonut, StatTile } from '../components';
import { type Finding, isWithheld, type Report, type Severity, type TimelineEvent } from '../data';
import { formatDay } from '../format';
import { FindingStatusChip, StatusChip, UNAVAILABLE_TEXT, WITHHELD_TEXT } from './parts';

const RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

/**
 * The featured finding is the most severe one that is not withheld (lowest id on a tie).
 * If every finding is withheld it falls back to RS-001, which then shows only its id,
 * severity and status.
 */
export function pickFeatured(findings: Finding[]): Finding | undefined {
  const visible = findings
    .filter((f) => !isWithheld(f))
    .sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.id.localeCompare(b.id, 'en', { numeric: true }));
  return visible[0] ?? findings.find((f) => f.id === 'RS-001');
}

/**
 * Findings found minus findings fixed (so open plus accepted), as of each dated event and the
 * report's own date. Callers pass only events of findings that are not withheld.
 */
export function unfixedOverTime(timeline: TimelineEvent[], generatedAt: string): { date: string; value: number }[] {
  const byDate = new Map<string, number>();
  let unfixed = 0;
  for (const e of [...timeline].sort((a, b) => a.date.localeCompare(b.date))) {
    if (e.event === 'found') unfixed += 1;
    if (e.event === 'fixed') unfixed -= 1;
    byDate.set(e.date, unfixed);
  }
  const series = [...byDate].map(([date, value]) => ({ date, value }));
  const today = generatedAt.slice(0, 10);
  const last = series[series.length - 1];
  if (last && /^\d{4}-\d{2}-\d{2}$/.test(today) && today > last.date) series.push({ date: today, value: last.value });
  return series;
}

export function Overview({ report }: { report: Report }) {
  const { findings: fs, tests, hypotheses: hs, threat_model: tm } = report.summary;
  // Tests that ran: everything except skipped.
  const testsRun = tests ? tests.passed + tests.failed + tests.xfailed + tests.xpassed + tests.errors : 0;
  const tested = hs.total - hs.untested;
  const featured = pickFeatured(report.findings);
  // Withheld findings have no published dates, so they never count towards the chart.
  const withheld = new Set(report.findings.filter(isWithheld).map((f) => f.id));
  const unfixed = unfixedOverTime(
    report.timeline.filter((e) => !withheld.has(e.finding)),
    report.generated.at,
  );
  const latest = unfixed[unfixed.length - 1];

  return (
    <div className="page overview">
      <header className="page-head hero">
        <h1 className="page-head__title hero__title">
          <span className="hero__kicker">
            RoomStudio Security<span className="visually-hidden">:</span>
          </span>{' '}
          {/* Phase 5 lands fixes; then the stronger "attacked and hardened" line can return. */}
          <span className="hero__claim">Threat-modeled and under test, with evidence</span>
        </h1>
        <p className="page-head__lead">
          A public security audit of RoomStudio, a self-hosted AI interior design app. Every number here is generated from
          pipeline output: security tests, scanners and a threat model written as code.
        </p>
      </header>

      <section className="stat-grid reveal" aria-label="Key numbers">
        <StatTile
          label="Open findings"
          value={fs.open}
          sub={fs.withheld > 0 ? `plus ${fs.withheld} withheld until fixed` : undefined}
          tone={fs.open > 0 ? 'accent' : 'neutral'}
        />
        <StatTile label="Fixed findings" value={fs.fixed} sub={`of ${fs.total} total`} tone={fs.fixed > 0 ? 'pass' : 'neutral'} />
        {tests ? (
          <StatTile
            label="Tests passing"
            value={tests.passed}
            sub={`of ${testsRun} run, ${tests.xfailed} expected to fail`}
            tone={tests.failed + tests.errors > 0 ? 'fail' : 'pass'}
          />
        ) : (
          <StatTile label="Tests passing" value={UNAVAILABLE_TEXT} tone="muted" />
        )}
        <StatTile label="Hypotheses tested" value={tested} sub={`of ${hs.total}`} />
        {tm ? (
          <StatTile label="Threats enumerated" value={tm.threats} sub="pytm candidates, including project threats" />
        ) : (
          <StatTile label="Threats enumerated" value={UNAVAILABLE_TEXT} tone="muted" />
        )}
      </section>

      <div className="grid-2">
        <Panel title="Findings by severity" className="reveal">
          <SeverityDonut counts={fs.by_severity} label="Findings by severity" />
        </Panel>
        <Panel title="Unfixed findings over time" className="reveal">
          {latest ? (
            <p className="chart-latest">
              <span className="chart-latest__value">{latest.value}</span> open or accepted on {formatDay(latest.date)}
            </p>
          ) : null}
          <AreaChart
            series={unfixed}
            label="Open and accepted findings over time (found minus fixed; withheld findings are not counted)"
          />
        </Panel>
      </div>

      <Panel title="Featured finding" glow className="reveal">
        {featured ? (
          <Featured finding={featured} />
        ) : report.findings.length > 0 ? (
          <p>Every finding recorded so far is withheld until it is fixed, so none can be featured yet.</p>
        ) : (
          <p>No findings have been recorded yet.</p>
        )}
      </Panel>

      <Panel title="Pipeline" className="reveal">
        <ul className="pipeline-strip">
          {report.pipeline.map((p) => (
            <li key={p.id} className="pipeline-strip__item">
              <span className="pipeline-strip__name">{p.name}</span>
              <StatusChip entry={p} />
            </li>
          ))}
        </ul>
        <p className="panel__more">
          <a href="#/pipeline">What each check does, and its gate</a>
        </p>
      </Panel>
    </div>
  );
}

function Featured({ finding }: { finding: Finding }) {
  const facts = (
    <p className="finding-facts">
      <span className="mono finding-facts__id">{finding.id}</span>
      <SeverityBadge severity={finding.severity} />
      <FindingStatusChip status={finding.status} />
      {!isWithheld(finding) && finding.cwe !== null ? <span className="tag mono">CWE-{finding.cwe}</span> : null}
      {!isWithheld(finding) ? finding.api.map((a) => <span key={a} className="tag mono">{a}</span>) : null}
    </p>
  );
  if (isWithheld(finding)) {
    return (
      <div className="featured">
        {facts}
        <p className="withheld-note">{WITHHELD_TEXT}</p>
        <p className="panel__more">
          <a href={`#/findings/${finding.id}`}>View {finding.id}</a>
        </p>
      </div>
    );
  }
  return (
    <div className="featured">
      {facts}
      <h3 className="featured__title">{finding.title}</h3>
      <div className="featured__summary">
        <LazyMarkdown source={finding.summary_md} repoPath={`findings/${finding.id}.md`} headingShift={2} />
      </div>
      <p className="panel__more">
        <a href={`#/findings/${finding.id}`}>Read {finding.id} in full</a>
      </p>
    </div>
  );
}
