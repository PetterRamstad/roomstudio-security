import { LazyMarkdown, Panel, SeverityBadge } from '../components';
import { type FindingTest, isWithheld, type PublicFinding, type Report } from '../data';
import { formatDay, repoUrl, safeRepoUrl } from '../format';
import { ExternalLink, FindingStatusChip, PageHeader, WITHHELD_TEXT } from './parts';

const OUTCOMES: Record<string, { label: string; tone: string }> = {
  passed: { label: 'Passed', tone: 'pass' },
  failed: { label: 'Failed', tone: 'fail' },
  xfailed: { label: 'Expected failure', tone: 'xfail' },
  xpassed: { label: 'Unexpected pass', tone: 'fail' },
  skipped: { label: 'Skipped', tone: 'neutral' },
  error: { label: 'Error', tone: 'fail' },
  errors: { label: 'Error', tone: 'fail' },
};

const EVENT_LABEL: Record<string, string> = { found: 'Found', fixed: 'Fixed', disclosed: 'Disclosed' };

function BackLink() {
  return (
    <p className="back-link">
      <a href="#/findings">All findings</a>
    </p>
  );
}

export function FindingDetail({ report, id }: { report: Report; id: string }) {
  const finding = report.findings.find((f) => f.id === id);

  if (!finding) {
    return (
      <div className="page">
        <BackLink />
        <PageHeader title="Finding not found" lead={`No finding with ID ${id} is in this report.`} />
      </div>
    );
  }

  if (isWithheld(finding)) {
    return (
      <div className="page">
        <BackLink />
        <PageHeader eyebrow="Finding" title={finding.id} />
        <section className="glass panel reveal" aria-label={`${finding.id} summary`}>
          <p className="finding-facts">
            <SeverityBadge severity={finding.severity} />
            <FindingStatusChip status={finding.status} />
          </p>
          <p className="withheld-note withheld-note--large">{WITHHELD_TEXT}</p>
          <p>
            This finding is being fixed privately. Its write-up, tests and timeline are published here once the fix has
            landed. The <a href="#/methodology">disclosure policy</a> explains why.
          </p>
        </section>
      </div>
    );
  }

  return <PublicDetail finding={finding} report={report} />;
}

function PublicDetail({ finding, report }: { finding: PublicFinding; report: Report }) {
  const events = report.timeline.filter((e) => e.finding === finding.id);
  const testFiles = [...new Set(finding.tests.map((t) => t.nodeid.split('::')[0]!))];
  const source = `findings/${finding.id}.md`;
  return (
    <div className="page finding">
      <BackLink />
      <PageHeader eyebrow={<span className="mono">{finding.id}</span>} title={finding.title} />

      <section className="glass panel reveal" aria-label="Classification">
        <dl className="facts">
          <div>
            <dt>Severity</dt>
            <dd>
              <SeverityBadge severity={finding.severity} />
            </dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <FindingStatusChip status={finding.status} />
            </dd>
          </div>
          <div>
            <dt>CVSS v4.0</dt>
            <dd className="mono">{finding.cvss !== null ? String(finding.cvss) : 'Not scored yet'}</dd>
          </div>
          <div>
            <dt>CWE</dt>
            <dd className="mono">
              {finding.cwe !== null ? (
                <ExternalLink href={`https://cwe.mitre.org/data/definitions/${encodeURIComponent(String(finding.cwe))}.html`}>
                  CWE-{finding.cwe}
                </ExternalLink>
              ) : (
                'None'
              )}
            </dd>
          </div>
          <div>
            <dt>ASVS 5.0</dt>
            <dd className="mono">{finding.asvs.length ? finding.asvs.join(', ') : 'None mapped'}</dd>
          </div>
          <div>
            <dt>OWASP API Top 10 2023</dt>
            <dd className="mono">{finding.api.length ? finding.api.join(', ') : 'None mapped'}</dd>
          </div>
          <div>
            <dt>Found</dt>
            <dd>{formatDay(finding.found)}</dd>
          </div>
          <div>
            <dt>Fixed in</dt>
            <dd className="mono">{finding.fixed_in ?? 'Not yet'}</dd>
          </div>
        </dl>
      </section>

      <div className="finding__layout">
        <Panel title="Write-up" className="reveal finding__body">
          <LazyMarkdown source={finding.body_md} repoPath={source} headingShift={1} />
        </Panel>
        <div className="finding__side">
          <Panel title="Linked tests" className="reveal">
            <LinkedTests tests={finding.tests} />
          </Panel>
          <Panel title="Timeline" className="reveal">
            {events.length ? (
              <ol className="timeline">
                {events.map((e, i) => (
                  <li key={`${e.date}-${e.event}-${i}`}>
                    <time dateTime={e.date}>{formatDay(e.date)}</time>
                    <span>{EVENT_LABEL[e.event] ?? e.event}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p>No dated events recorded.</p>
            )}
          </Panel>
          <Panel title="Evidence" className="reveal">
            <ul className="link-list">
              <li>
                <ExternalLink href={safeRepoUrl(repoUrl(`blob/main/${source}`))}>Write-up source</ExternalLink>
              </li>
              {testFiles.map((file) => (
                <li key={file}>
                  <ExternalLink href={safeRepoUrl(repoUrl(`blob/main/${file}`))}>
                    <span className="mono">{file}</span>
                  </ExternalLink>
                </li>
              ))}
              <li>
                <ExternalLink href={repoUrl('actions')}>CI runs</ExternalLink>
              </li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function LinkedTests({ tests }: { tests: FindingTest[] }) {
  if (tests.length === 0) return <p>No tests are linked to this finding yet.</p>;
  return (
    <>
      <p className="note">
        Each test asserts the fixed state. An expected failure means the vulnerability is still present: the test fails
        today, is recorded as expected, and turns into a pass when the fix lands.
      </p>
      <ul className="test-list">
        {tests.map((t) => {
          const [file, ...rest] = t.nodeid.split('::');
          const outcome = OUTCOMES[t.outcome] ?? { label: t.outcome, tone: 'neutral' };
          return (
            <li key={t.nodeid}>
              <span className="test-list__name mono">{rest.join('::') || file}</span>
              <span className="test-list__file mono">{file}</span>
              <span className={`chip chip--${outcome.tone}`}>{outcome.label}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
