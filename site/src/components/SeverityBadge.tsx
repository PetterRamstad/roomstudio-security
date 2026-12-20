import type { ReactElement } from 'react';
import type { Severity } from '../data';

const LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
};

/** One distinct silhouette per severity, so colour is never the only cue. */
const SHAPES: Record<Severity, { shape: string; element: ReactElement }> = {
  critical: { shape: 'octagon', element: <polygon points="5,1 11,1 15,5 15,11 11,15 5,15 1,11 1,5" /> },
  high: { shape: 'triangle', element: <polygon points="8,1.5 15,14 1,14" /> },
  medium: { shape: 'diamond', element: <polygon points="8,1 15,8 8,15 1,8" /> },
  low: { shape: 'circle', element: <circle cx="8" cy="8" r="6.5" /> },
  info: { shape: 'square', element: <rect x="2" y="2" width="12" height="12" rx="1.5" /> },
};

export interface SeverityBadgeProps {
  severity: Severity;
}

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  const { shape, element } = SHAPES[severity];
  return (
    <span className={`severity-badge severity-badge--${severity}`}>
      <svg className="severity-badge__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false" data-shape={shape}>
        {element}
      </svg>
      <span className="severity-badge__label">{LABELS[severity]}</span>
    </span>
  );
}
