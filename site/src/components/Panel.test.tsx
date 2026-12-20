import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Panel } from './Panel';
import { StatTile } from './StatTile';

afterEach(cleanup);

describe('Panel', () => {
  it('is a labelled region with the title and children, using the glass recipe', () => {
    render(<Panel title="Open findings">content</Panel>);
    const region = screen.getByRole('region', { name: 'Open findings' });
    expect(region.classList.contains('glass')).toBe(true);
    expect(region.textContent).toContain('content');
    expect(region.classList.contains('panel--glow')).toBe(false);
  });

  it('adds the glow modifier only when asked', () => {
    render(<Panel title="Key" glow>x</Panel>);
    expect(screen.getByRole('region', { name: 'Key' }).classList.contains('panel--glow')).toBe(true);
  });

  it('gives two panels distinct heading ids', () => {
    render(
      <>
        <Panel title="A">a</Panel>
        <Panel title="B">b</Panel>
      </>,
    );
    const ids = screen.getAllByRole('heading').map((h) => h.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('StatTile', () => {
  it('shows label, value and optional sub text as a term and its descriptions', () => {
    render(<StatTile label="Tests passing" value={142} sub="of 150" tone="pass" />);
    expect(screen.getByText('Tests passing').tagName).toBe('DT');
    expect(screen.getByText('142').tagName).toBe('DD');
    expect(screen.getByText('of 150')).toBeTruthy();
    expect(document.querySelector('.stat-tile--pass')).toBeTruthy();
  });

  it('omits sub text when absent and defaults to the neutral tone', () => {
    const { container } = render(<StatTile label="Findings" value="0" />);
    expect(container.querySelectorAll('dd')).toHaveLength(1);
    expect(container.querySelector('.stat-tile--neutral')).toBeTruthy();
  });
});
