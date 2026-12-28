import { useId } from 'react';
import { finite, formatNumber, svgId } from './chartMath';

export interface BarChartProps {
  bars: { label: string; value: number }[];
  label: string;
}

const W = 480;
const H = 220;
const PAD = { top: 24, right: 12, bottom: 32, left: 12 };

export function BarChart({ bars, label }: BarChartProps) {
  const raw = useId();
  const gradientId = svgId(raw, 'bar-grad');
  const glowId = svgId(raw, 'bar-glow');

  if (bars.length === 0) {
    return (
      <figure className="chart bar-chart bar-chart--empty">
        <p className="chart__empty">No data yet</p>
        <figcaption className="chart__caption">{label}</figcaption>
      </figure>
    );
  }

  const values = bars.map((b) => Math.max(0, finite(b.value)));
  const max = Math.max(...values) || 1;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / bars.length;
  const barW = Math.min(28, slot * 0.5);
  const baseY = PAD.top + innerH;

  const name = `${label}: ${bars.map((b, i) => `${b.label} ${formatNumber(values[i]!)}`).join(', ')}`;

  return (
    <figure className="chart bar-chart">
      <svg className="bar-chart__svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={name}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--magenta)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--violet)' }} />
          </linearGradient>
          <filter id={glowId} x="-50%" y="-20%" width="200%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <line className="chart__baseline" x1={PAD.left} x2={W - PAD.right} y1={baseY} y2={baseY} aria-hidden="true" />
        {bars.map((b, i) => {
          const h = (values[i]! / max) * innerH;
          const cx = PAD.left + slot * i + slot / 2;
          return (
            <g key={`${b.label}-${i}`} aria-hidden="true">
              {h > 0 ? (
                <rect
                  className="bar-chart__bar"
                  x={cx - barW / 2}
                  y={baseY - h}
                  width={barW}
                  height={h}
                  rx={Math.min(6, barW / 2)}
                  fill={`url(#${gradientId})`}
                  filter={`url(#${glowId})`}
                />
              ) : null}
              <text className="bar-chart__value" x={cx} y={baseY - h - 8} textAnchor="middle">
                {formatNumber(values[i]!)}
              </text>
              <text className="bar-chart__label" x={cx} y={baseY + 18} textAnchor="middle">
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="chart__caption" aria-hidden="true">
        {label}
      </figcaption>
      <div className="visually-hidden">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b, i) => (
              <tr key={`${b.label}-${i}`}>
                <th scope="row">{b.label}</th>
                <td>{formatNumber(values[i]!)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
