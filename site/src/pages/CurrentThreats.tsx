import { Panel, StatTile } from '../components';
import { REVIEWED, THREATS } from '../currentThreats';
import { repoUrl } from '../format';
import { ExternalLink, PageHeader } from './parts';

const reviewed = new Date(`${REVIEWED}T00:00:00Z`).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export function CurrentThreats() {
  return (
    <div className="page">
      <PageHeader
        title="Current threats"
        lead="What is happening in cybersecurity now, where it touches RoomStudio, and what this project does about it. Protections already in place link to the file that proves them. Everything else is marked as planned."
      />

      <Panel title="The situation in Norway and Europe" className="reveal">
        <p>
          In the last week of October 2026 the Norwegian National Security Authority (NSM) raised the national cyber risk level to
          high, the second highest of five levels. It was the first time the level was made
          public. In Europe, ENISA expects AI to directly enable more phases of the attack chain in 2026.
        </p>
        <p className="threat__sources">
          Sources:{' '}
          <ExternalLink href="https://nsm.no/aktuelt/ber-befolkningen-forberede-seg-pa-cyberangrep">
            NSM, October 2026
          </ExternalLink>
          ,{' '}
          <ExternalLink href="https://www.uio.no/tjenester/it/aktuelt/om-it/2026/sikkerhetsniva.html">
            University of Oslo, 2026
          </ExternalLink>
          ,{' '}
          <ExternalLink href="https://digital-skills-jobs.europa.eu/en/learning-space/resources/enisa-threat-landscape-2026">
            European Commission on the ENISA Threat Landscape 2026
          </ExternalLink>
        </p>
      </Panel>

      <section className="stat-grid reveal" aria-label="Coverage">
        <StatTile label="Threats followed" value={THREATS.length} />
        <StatTile label="Measures in place" value={THREATS.reduce((n, t) => n + t.inPlace.length, 0)} />
        <StatTile label="Measures planned" value={THREATS.reduce((n, t) => n + t.planned.length, 0)} />
      </section>

      {THREATS.map((threat) => (
        <Panel key={threat.id} title={threat.title} className="reveal threat">
          <div className="threat__context">
            <div>
              <h3>
                What is happening
                <span className="visually-hidden">: {threat.title}</span>
              </h3>
              <p>{threat.happening}</p>
            </div>
            <div>
              <h3>
                Why it matters here
                <span className="visually-hidden">: {threat.title}</span>
              </h3>
              <p>{threat.relevance}</p>
              {threat.hypotheses.length > 0 ? (
                <p>
                  <a href="#/threat-model">
                    Related {threat.hypotheses.length === 1 ? 'hypothesis' : 'hypotheses'} in the threat model:{' '}
                    {threat.hypotheses.join(', ')}
                  </a>
                </p>
              ) : null}
            </div>
          </div>
          <div className="threat__context">
            <div>
              <h3>
                In place
                <span className="visually-hidden">: {threat.title}</span>
              </h3>
              {threat.inPlace.length > 0 ? (
                <ul className="prose-list">
                  {threat.inPlace.map((action) => (
                    <li key={action.text}>
                      {action.text}{' '}
                      <ExternalLink href={repoUrl(`blob/main/${action.evidence}`)}>{action.evidence}</ExternalLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No protection yet. The planned tests come first.</p>
              )}
            </div>
            <div>
              <h3>
                Planned
                <span className="visually-hidden">: {threat.title}</span>
              </h3>
              <ul className="prose-list">
                {threat.planned.map((plan) => (
                  <li key={plan.text}>
                    {plan.text} (phase {plan.phase})
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="threat__sources">
            Sources:{' '}
            {threat.sources.map((source, i) => (
              <span key={source.href}>
                {i > 0 ? ', ' : null}
                <ExternalLink href={source.href}>{source.label}</ExternalLink>
              </span>
            ))}
          </p>
        </Panel>
      ))}

      <p className="page-note reveal">
        Last reviewed <time dateTime={REVIEWED}>{reviewed}</time>. This page is written by hand and dates quickly.
        The{' '}
        <ExternalLink href={repoUrl(`blob/main/docs/research/${REVIEWED}-threat-landscape.md`)}>research notes</ExternalLink>{' '}
        hold the full references.
      </p>
    </div>
  );
}
