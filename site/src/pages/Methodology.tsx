import { Panel } from '../components';
import { repoUrl } from '../format';
import { ExternalLink, PageHeader, WITHHELD_TEXT } from './parts';

export function Methodology() {
  return (
    <div className="page prose-page">
      <PageHeader
        title="Methodology"
        lead="How the testing is scoped, how findings are disclosed and scored, and what this dashboard cannot do."
      />

      <Panel title="Rules of engagement" className="reveal">
        <ul className="prose-list">
          <li>
            Only RoomStudio instances that the project owner runs are tested: the in-process test app, CI runs and the
            owner's own running copy.
          </li>
          <li>Only test data created for the purpose is used. Photos uploaded by invited people are never touched.</li>
          <li>
            Out of scope: SwarmUI's and Tailscale's infrastructure, GitHub's infrastructure, repositories that belong to
            someone else, and any machine not owned by the project owner. SwarmUI is replaced by a fake in tests.
          </li>
          <li>
            Live tests against the owner's machine run a safe subset only, with no load or denial-of-service tests, and
            refuse any other address. Tests that could exhaust the GPU, disk or memory run only against the in-process
            app.
          </li>
        </ul>
        <p className="panel__more">
          <ExternalLink href={repoUrl('blob/main/ops/rules-of-engagement.md')}>Full rules of engagement</ExternalLink>
        </p>
      </Panel>

      <Panel title="Disclosure policy" className="reveal">
        <p>Both repositories are public, so details of an unfixed weakness must not appear here early.</p>
        <ol className="prose-list prose-list--steps">
          <li>A test confirms a hypothesis locally.</li>
          <li>A draft security advisory is opened on RoomStudio, which GitHub keeps private.</li>
          <li>The fix is built in the advisory's temporary private fork, where the exploit test runs locally.</li>
          <li>The fix is merged and the advisory is published.</li>
          <li>The exploit test moves into this public repository and the finding page goes live in full.</li>
        </ol>
        <p>
          Until then a finding in RoomStudio's own code appears with the words "{WITHHELD_TEXT}". Only the ID, severity
          and status are published: a withheld finding has no dates or timeline entries until it is fixed, its source
          file in this repository holds only a placeholder, and the site drops anything more if it ever arrives. Issues
          that are already public, such as dependency advisories, are shown in full straight away.
        </p>
        <p>
          The hypothesis a withheld finding confirms shows as under review, not confirmed, until the finding is
          published.
        </p>
        <p>
          To report a vulnerability, use GitHub private vulnerability reporting on the affected repository.{' '}
          <ExternalLink href={repoUrl('blob/main/SECURITY.md')}>Security policy</ExternalLink>
        </p>
      </Panel>

      <Panel title="How severity is scored" className="reveal">
        <p>
          Each finding is rated critical, high, medium, low or info. Hypotheses use the same scale as a testing
          priority. Findings record the standards they map to, where each one applies:
        </p>
        <dl className="standards">
          <div>
            <dt>CVSS v4.0</dt>
            <dd>The base score and vector (CVSS-B) once it has been assessed. Until then the finding says "Not scored yet".</dd>
          </div>
          <div>
            <dt>CWE</dt>
            <dd>The class of weakness, linked to MITRE's definition.</dd>
          </div>
          <div>
            <dt>OWASP ASVS 5.0</dt>
            <dd>The verification chapter the finding fails.</dd>
          </div>
          <div>
            <dt>OWASP API Security Top 10 2023</dt>
            <dd>The API risk category.</dd>
          </div>
          <div>
            <dt>OWASP Top 10 for Agentic Applications 2026</dt>
            <dd>Where relevant, for findings in the agent workflow engine.</dd>
          </div>
        </dl>
        <p>When a weakness is known to exist but not yet shown to be reachable, the write-up says so plainly.</p>
      </Panel>

      <Panel title="Known limitations" className="reveal">
        <ul className="prose-list">
          <li>
            <strong>No clickjacking header.</strong> GitHub Pages cannot send response headers, and frame-ancestors has
            no effect in a Content-Security-Policy set by a meta tag, so this site cannot forbid being framed. This is an
            accepted risk: the site is static, with no forms, actions or sessions to abuse. Everything else in the policy
            holds: scripts, styles, fonts and data load only from this site, with no inline script.
          </li>
          <li>
            <strong>Hypotheses are untested until phase 3.</strong> The threat model lists what is worth testing; a
            hypothesis becomes a finding only when a test proves it.
          </li>
          <li>
            <strong>CodeQL, Gitleaks and Scorecard status come from CI.</strong> CodeQL and Gitleaks leave no report
            file in the build, so their status is read from their latest CI workflow runs, and the Scorecard result is
            fetched from the OpenSSF Scorecard service, when the report is generated in CI. A build without that
            information shows them as no data.
          </li>
          <li>
            <strong>The numbers are only as fresh as the report.</strong> The footer shows when it was generated and from
            which commits.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
