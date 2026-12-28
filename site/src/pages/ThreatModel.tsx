import { useState } from 'react';
import { Panel, ScrollRegion, SeverityBadge, StatTile } from '../components';
import type { Report } from '../data';
import { repoUrl } from '../format';
import { ExternalLink, HypothesisStatusChip, PageHeader, Unavailable } from './parts';

const STRIDE: Record<string, string> = {
  S: 'Spoofing',
  T: 'Tampering',
  R: 'Repudiation',
  I: 'Information disclosure',
  D: 'Denial of service',
  E: 'Elevation of privilege',
};

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;

const DIAGRAM_URL = `${import.meta.env.BASE_URL}threat-model/dfd.svg`;

function diagramAlt(flows: number | null): string {
  return [
    'Data-flow diagram of RoomStudio, drawn by pytm.',
    'Dashed boxes mark the trust boundaries.',
    'Internet holds the internet attacker, a malicious website, GitHub and CI, and the package registries.',
    'Tailnet holds the invited user.',
    "Owner PC holds the owner, Tailscale Serve, the Vite frontend server, SwarmUI, the InSpatio worker, the SQLite database, the artifact store and the model weights, and inside it two smaller boxes: the owner's browser running the RoomStudio frontend, and the RoomStudio backend with the API, image decoding in Pillow and DINOv3 vision.",
    flows !== null ? `Arrows show the ${flows} data flows between them.` : 'Arrows show the data flows between them.',
  ].join(' ');
}

export function ThreatModel({ report }: { report: Report }) {
  const tm = report.summary.threat_model;
  const hs = report.summary.hypotheses;
  const [zoom, setZoom] = useState(1);
  const change = (delta: number) =>
    setZoom((z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((z + delta) * 100) / 100)));
  // aria-disabled instead of disabled: a disabled button drops keyboard focus mid-use.
  const atMin = zoom <= ZOOM_MIN;
  const atMax = zoom >= ZOOM_MAX;

  return (
    <div className="page">
      <PageHeader
        title="Threat model"
        lead="RoomStudio's threat model is written as code with pytm. It names what is worth attacking, who might attack it and where untrusted data crosses a trust boundary, and turns that into hypotheses to test."
      />

      {tm ? (
        <section className="stat-grid reveal" aria-label="Model size">
          <StatTile label="Elements" value={tm.elements} />
          <StatTile label="Data flows" value={tm.dataflows} />
          <StatTile label="Trust boundaries" value={tm.boundaries} sub="boxes in the diagram" />
          <StatTile label="Threats enumerated" value={tm.threats} sub="pytm candidates, including project threats" />
          <StatTile label="Hypotheses tested" value={hs.total - hs.untested} sub={`of ${hs.total}`} />
        </section>
      ) : (
        <Panel title="Model size" className="reveal">
          <Unavailable reason="The generated model files were not available when this report was generated." />
        </Panel>
      )}

      <Panel title="Data-flow diagram" className="reveal">
        <div className="zoom-bar">
          <button type="button" className="button" onClick={() => !atMin && change(-ZOOM_STEP)} aria-disabled={atMin}>
            <span aria-hidden="true">&minus;</span>
            <span className="visually-hidden">Zoom out</span>
          </button>
          <output className="zoom-bar__level" aria-live="polite">
            {Math.round(zoom * 100)}%
          </output>
          <button type="button" className="button" onClick={() => !atMax && change(ZOOM_STEP)} aria-disabled={atMax}>
            <span aria-hidden="true">+</span>
            <span className="visually-hidden">Zoom in</span>
          </button>
          <button type="button" className="button button--text" onClick={() => setZoom(1)} aria-disabled={zoom === 1}>
            Reset zoom
          </button>
        </div>
        <ScrollRegion label="Data-flow diagram, scrollable: use the arrow keys to pan" className="diagram">
          <img
            className="diagram__img"
            src={DIAGRAM_URL}
            alt={diagramAlt(tm ? tm.dataflows : null)}
            width={2358}
            height={999}
            style={{ transform: `scale(${zoom})` }}
          />
        </ScrollRegion>
        <p className="panel__more">
          <a href={DIAGRAM_URL}>Open the diagram on its own</a>
          <span aria-hidden="true"> · </span>
          <ExternalLink href={repoUrl('tree/main/threat-model')}>Model source on GitHub</ExternalLink>
        </p>
      </Panel>

      <Panel title="Hypotheses" className="reveal">
        <p>
          {hs.total} hypotheses: {hs.untested} untested, {hs.under_review ?? 0} under review, {hs.confirmed} confirmed,{' '}
          {hs.refuted} refuted. A hypothesis becomes a finding only when a test proves it. While that finding is withheld
          the hypothesis shows as under review, not confirmed.
        </p>
        <p className="note">
          STRIDE:{' '}
          {Object.entries(STRIDE)
            .map(([k, v]) => `${k} ${v.toLowerCase()}`)
            .join(', ')}
          .
        </p>
        <ScrollRegion label="Hypotheses table, scrolls sideways on small screens">
          <table className="data-table hypotheses-table">
            <caption className="visually-hidden">Hypotheses</caption>
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Hypothesis</th>
                <th scope="col">Priority</th>
                <th scope="col">STRIDE</th>
                <th scope="col">Status</th>
                <th scope="col">Linked threats</th>
              </tr>
            </thead>
            <tbody>
              {report.hypotheses.map((h) => (
                <tr key={h.id}>
                  <th scope="row" className="mono nowrap">
                    {h.id}
                  </th>
                  <td className="hypotheses-table__title">{h.title}</td>
                  <td>
                    <SeverityBadge severity={h.priority} />
                  </td>
                  <td className="mono nowrap">
                    {h.stride.map((s, i) => (
                      <span key={s}>
                        {i > 0 ? ' ' : ''}
                        <abbr title={STRIDE[s] ?? s}>{s}</abbr>
                      </span>
                    ))}
                  </td>
                  <td>
                    <HypothesisStatusChip status={h.status} />
                  </td>
                  <td className="mono threats-cell">
                    {h.threats.map((t) => `${t.element}: ${t.sid}`).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </Panel>
    </div>
  );
}
