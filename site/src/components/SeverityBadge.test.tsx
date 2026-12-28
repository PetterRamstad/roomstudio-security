import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Severity } from '../data';
import { SeverityBadge } from './SeverityBadge';

afterEach(cleanup);

const expected: Record<Severity, { label: string; shape: string }> = {
  critical: { label: 'Critical', shape: 'octagon' },
  high: { label: 'High', shape: 'triangle' },
  medium: { label: 'Medium', shape: 'diamond' },
  low: { label: 'Low', shape: 'circle' },
  info: { label: 'Info', shape: 'square' },
};

describe('SeverityBadge', () => {
  it.each(Object.keys(expected) as Severity[])('%s renders its text label and shape', (severity) => {
    const { container } = render(<SeverityBadge severity={severity} />);
    expect(container.textContent).toBe(expected[severity].label);
    const icon = container.querySelector('svg')!;
    expect(icon.getAttribute('data-shape')).toBe(expected[severity].shape);
    expect(icon.getAttribute('aria-hidden')).toBe('true');
  });

  it('uses a different silhouette for every severity', () => {
    const shapes = (Object.keys(expected) as Severity[]).map((s) => {
      const { container, unmount } = render(<SeverityBadge severity={s} />);
      const svg = container.querySelector('svg')!;
      const sig = `${svg.firstElementChild!.tagName}:${svg.firstElementChild!.getAttribute('points') ?? ''}`;
      unmount();
      return sig;
    });
    expect(new Set(shapes).size).toBe(5);
  });
});
