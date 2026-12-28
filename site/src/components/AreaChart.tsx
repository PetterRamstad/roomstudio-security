import { useId } from 'react';
import { finite, formatNumber, smoothPath, svgId, type Point } from './chartMath';

export interface AreaChartProps {
  series: { date: string; value: number }[];
  label: string;
}

const W = 480;
const H = 200;
const PAD = { top: 16, right: 16, bottom: 28, left: 16 };

export function AreaChart({ series, label }: AreaChartProps) {
  const raw = useId();
  const fillId = svgId(raw, 'area-fill');
  const strokeId = svgId(raw, 'area-stroke');
  const glowId = svgId(raw, 'area-glow');

  if (series.length === 0) {
    return (
      <figure className="chart area-chart area-chart--empty">
        <p className="chart__empty">No data yet</p>
        <figcaption className="chart__caption">{label}</figcaption>
      </figure>
    );
  }

  const values = series.map((p) => finite(p.value));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const lo = Math.min(0, min);
  const span = max - lo || 1;
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const baseY = PAD.top + innerH;
  const points: Point[] = values.map((v, i) => ({
    x: series.length === 1 ? PAD.left + innerW / 2 : PAD.left + (innerW * i) / (series.length - 1),
    y: PAD.top + innerH - ((v - lo) / span) * innerH,
  }));
  const first = series[0]!;
  const last = series[series.length - 1]!;
  const line = smoothPath(points);
  const lastPoint = points[points.length - 1]!;
  const firstPoint = points[0]!;
  const area = series.length > 1 ? `${line} L${lastPoint.x},${baseY} L${firstPoint.x},${baseY} Z` : '';
  const gridXs = [0, 1, 2, 3, 4, 5, 6].map((i) => PAD.left + (innerW * i) / 6);

  const name =
    series.length === 1
      ? `${label}: 1 data point, ${first.date} ${formatNumber(values[0]!)}`
      : `${label}: ${series.length} data points from ${first.date} (${formatNumber(values[0]!)}) to ${last.date} (${formatNumber(
          values[values.length - 1]!,
        )}), minimum ${formatNumber(min)}, maximum ${formatNumber(max)}`;

  return (
    <figure className="chart area-chart">
      <svg className="area-chart__svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={name} preserveAspectRatio="none">
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--magenta)', stopOpacity: 0.5 }} />
            <stop offset="100%" style={{ stopColor: 'var(--violet)', stopOpacity: 0 }} />
          </linearGradient>
          <linearGradient id={strokeId} gradientUnits="userSpaceOnUse" x1={PAD.left} y1="0" x2={W - PAD.right} y2="0">
            <stop offset="0%" style={{ stopColor: 'var(--violet)' }} />
            <stop offset="55%" style={{ stopColor: 'var(--magenta)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--pink)' }} />
          </linearGradient>
          <filter id={glowId} filterUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g className="chart__grid" aria-hidden="true">
          {gridXs.map((x) => (
            <line key={x} x1={x} x2={x} y1={PAD.top} y2={baseY} />
          ))}
        </g>
        {area ? <path className="area-chart__fill" d={area} fill={`url(#${fillId})`} /> : null}
        {series.length > 1 ? (
          <path
            className="area-chart__line"
            d={line}
            fill="none"
            stroke={`url(#${strokeId})`}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter={`url(#${glowId})`}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {points.length <= 24
          ? points.map((p, i) => <circle key={i} className="area-chart__dot" cx={p.x} cy={p.y} r="3.5" />)
          : null}
      </svg>
      <div className="chart__axis" aria-hidden="true">
        <span>{first.date}</span>
        {series.length > 1 ? <span>{last.date}</span> : null}
      </div>
      <figcaption className="chart__caption" aria-hidden="true">
        {label}
      </figcaption>
      <div className="visually-hidden">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {series.map((p, i) => (
              <tr key={`${p.date}-${i}`}>
                <th scope="row">{p.date}</th>
                <td>{formatNumber(values[i]!)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
