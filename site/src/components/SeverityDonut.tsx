import { useId } from 'react';
import type { Severity } from '../data';
import { finite, svgId } from './chartMath';
import { SeverityBadge } from './SeverityBadge';

export interface SeverityDonutProps {
  counts: Record<Severity, number>;
  label: string;
}

const ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const NAMES: Record<Severity, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };
const SIZE = 160;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2 - 4;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Gap between segments, in user units along the circle. */
const GAP = 6;

/** A donut split by severity, each segment in its severity colour, with a badge legend. */
export function SeverityDonut({ counts, label }: SeverityDonutProps) {
  const glowId = svgId(useId(), 'sev-glow');
  const values = ORDER.map((s) => Math.max(0, Math.round(finite(counts[s] ?? 0))));
  const total = values.reduce((a, b) => a + b, 0);
  const nonZero = values.filter((v) => v > 0).length;
  const name = `${label}: ${ORDER.map((s, i) => `${values[i]} ${s}`).join(', ')} (${total} in total)`;

  let offset = 0;
  const segments = ORDER.flatMap((severity, i) => {
    const v = values[i]!;
    if (v === 0) return [];
    const length = (v / total) * CIRCUMFERENCE;
    const gap = nonZero > 1 ? GAP : 0;
    const start = offset;
    offset += length;
    return [{ severity, dash: Math.max(0.01, length - gap), start: start + gap / 2 }];
  });

  return (
    <figure className="chart severity-donut">
      <div className="severity-donut__graphic">
        <svg className="donut__svg" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={name}>
          <defs>
            <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <circle
            className="donut__track severity-donut__track"
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            strokeWidth={STROKE}
          />
          <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} filter={`url(#${glowId})`}>
            {segments.map((seg) => (
              <circle
                key={seg.severity}
                className={`severity-donut__segment severity-donut__segment--${seg.severity}`}
                data-severity={seg.severity}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                strokeWidth={STROKE}
                strokeDasharray={`${seg.dash} ${CIRCUMFERENCE}`}
                strokeDashoffset={-seg.start}
              />
            ))}
          </g>
          <text className="donut__value severity-donut__total" x="50%" y="46%" textAnchor="middle" dominantBaseline="central" aria-hidden="true">
            {total}
          </text>
          <text className="severity-donut__unit" x="50%" y="64%" textAnchor="middle" dominantBaseline="central" aria-hidden="true">
            {total === 1 ? 'finding' : 'findings'}
          </text>
        </svg>
        <ul className="severity-donut__legend" aria-hidden="true">
          {ORDER.map((severity, i) => (
            <li key={severity} className={values[i] === 0 ? 'is-zero' : undefined}>
              <SeverityBadge severity={severity} />
              <span className="severity-donut__count">{values[i]}</span>
            </li>
          ))}
        </ul>
      </div>
      <figcaption className="chart__caption" aria-hidden="true">
        {label}
      </figcaption>
      <div className="visually-hidden">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Severity</th>
              <th scope="col">Findings</th>
            </tr>
          </thead>
          <tbody>
            {ORDER.map((severity, i) => (
              <tr key={severity}>
                <th scope="row">{NAMES[severity]}</th>
                <td>{values[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
