/** Shared helpers for the hand-built SVG charts. */

export function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** React useId returns ids like ":r1:"; strip the colons so url(#id) is safe everywhere. */
export function svgId(raw: string, name: string): string {
  return `${name}-${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function formatNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Smooth path through the points using a monotone cubic (Fritsch-Carlson), so the curve
 * never overshoots the data and a flat run stays flat.
 */
export function smoothPath(points: Point[]): string {
  const n = points.length;
  const first = points[0];
  if (!first) return '';
  if (n === 1) return `M${first.x},${first.y}`;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const d = b.x - a.x || 1;
    dx.push(d);
    slope.push((b.y - a.y) / d);
  }
  const tangent: number[] = new Array<number>(n).fill(0);
  tangent[0] = slope[0]!;
  tangent[n - 1] = slope[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    const s0 = slope[i - 1]!;
    const s1 = slope[i]!;
    tangent[i] = s0 * s1 <= 0 ? 0 : (s0 + s1) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    const s = slope[i]!;
    if (s === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i]! / s;
    const b = tangent[i + 1]! / s;
    const h = Math.hypot(a, b);
    if (h > 3) {
      tangent[i] = (3 * a * s) / h;
      tangent[i + 1] = (3 * b * s) / h;
    }
  }
  let d = `M${first.x},${first.y}`;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const h = dx[i]! / 3;
    d += ` C${a.x + h},${a.y + tangent[i]! * h} ${b.x - h},${b.y - tangent[i + 1]! * h} ${b.x},${b.y}`;
  }
  return d;
}
