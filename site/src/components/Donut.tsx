import { useId } from 'react';
import { clamp, finite, formatNumber, svgId } from './chartMath';

export interface DonutProps {
  value: number;
  max: number;
  label: string;
}

const SIZE = 160;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2 - 4;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function Donut({ value, max, label }: DonutProps) {
  const raw = useId();
  const gradientId = svgId(raw, 'donut-grad');
  const glowId = svgId(raw, 'donut-glow');

  const safeMax = Math.max(0, finite(max));
  const shown = clamp(finite(value), 0, safeMax);
  const fraction = safeMax > 0 ? shown / safeMax : 0;
  const percent = Math.round(fraction * 100);
  const name = `${label}: ${percent}% (${formatNumber(shown)} of ${formatNumber(safeMax)})`;

  return (
    <figure className="chart donut">
      <svg className="donut__svg" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={name}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--magenta)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--violet)' }} />
          </linearGradient>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <circle className="donut__track" cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE} />
        {fraction > 0 ? (
          <circle
            className="donut__arc"
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            strokeWidth={STROKE}
            strokeLinecap="round"
            stroke={`url(#${gradientId})`}
            filter={`url(#${glowId})`}
            strokeDasharray={`${CIRCUMFERENCE * fraction} ${CIRCUMFERENCE}`}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        ) : null}
        <text className="donut__value" x="50%" y="50%" textAnchor="middle" dominantBaseline="central" aria-hidden="true">
          {percent}%
        </text>
      </svg>
      <figcaption className="chart__caption" aria-hidden="true">
        {label}
      </figcaption>
      <table className="visually-hidden">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Value</th>
            <td>{formatNumber(shown)}</td>
          </tr>
          <tr>
            <th scope="row">Maximum</th>
            <td>{formatNumber(safeMax)}</td>
          </tr>
          <tr>
            <th scope="row">Percent</th>
            <td>{percent}%</td>
          </tr>
        </tbody>
      </table>
    </figure>
  );
}
