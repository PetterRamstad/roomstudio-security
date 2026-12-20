import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AreaChart } from './AreaChart';
import { BarChart } from './BarChart';
import { Donut } from './Donut';
import { SeverityDonut } from './SeverityDonut';

afterEach(cleanup);

describe('Donut', () => {
  it('names itself with the value and has a hidden data table', () => {
    const { container } = render(<Donut value={72} max={100} label="Tests passing" />);
    expect(screen.getByRole('img', { name: 'Tests passing: 72% (72 of 100)' })).toBeTruthy();
    const table = container.querySelector('table.visually-hidden')!;
    expect(within(table as HTMLElement).getByText('72')).toBeTruthy();
    expect(within(table as HTMLElement).getByText('100')).toBeTruthy();
    expect(container.querySelector('.donut__value')!.textContent).toBe('72%');
  });

  it('clamps values above max and below zero', () => {
    const over = render(<Donut value={150} max={100} label="Over" />);
    expect(screen.getByRole('img', { name: 'Over: 100% (100 of 100)' })).toBeTruthy();
    over.unmount();
    render(<Donut value={-5} max={100} label="Under" />);
    expect(screen.getByRole('img', { name: 'Under: 0% (0 of 100)' })).toBeTruthy();
  });

  it('handles a zero max and non-finite input without NaN', () => {
    const { container } = render(<Donut value={Number.NaN} max={0} label="Empty" />);
    expect(container.innerHTML).not.toContain('NaN');
    expect(screen.getByRole('img', { name: 'Empty: 0% (0 of 0)' })).toBeTruthy();
  });

  it('uses unique gradient ids per instance and references them', () => {
    const { container } = render(
      <>
        <Donut value={1} max={2} label="A" />
        <Donut value={1} max={2} label="B" />
      </>,
    );
    const ids = [...container.querySelectorAll('linearGradient, filter')].map((n) => n.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    for (const arc of container.querySelectorAll('.donut__arc')) {
      const ref = /url\(#(.+)\)/.exec(arc.getAttribute('stroke')!)![1]!;
      expect(container.querySelector(`[id="${ref}"]`)).toBeTruthy();
    }
  });
});

describe('AreaChart', () => {
  const series = [
    { date: '2026-12-01', value: 2 },
    { date: '2026-12-02', value: 5 },
    { date: '2026-12-03', value: 3 },
  ];

  it('names itself with the numbers and has a hidden table of every point', () => {
    const { container } = render(<AreaChart series={series} label="Findings over time" />);
    const img = screen.getByRole('img');
    const name = img.getAttribute('aria-label')!;
    expect(name).toContain('Findings over time');
    expect(name).toContain('3 data points');
    expect(name).toContain('2026-12-01 (2)');
    expect(name).toContain('2026-12-03 (3)');
    expect(name).toContain('maximum 5');
    const rows = container.querySelectorAll('table.visually-hidden tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[1]!.textContent).toBe('2026-12-025');
  });

  it('handles a single point without NaN or a line', () => {
    const { container } = render(<AreaChart series={[{ date: '2026-12-01', value: 4 }]} label="One" />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('One: 1 data point, 2026-12-01 4');
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('.area-chart__dot')).toHaveLength(1);
    expect(container.querySelector('.area-chart__line')).toBeNull();
  });

  it('shows "No data yet" for an empty series', () => {
    render(<AreaChart series={[]} label="Nothing" />);
    expect(screen.getByText('No data yet')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('keeps a flat series finite', () => {
    const { container } = render(
      <AreaChart
        series={[
          { date: 'a', value: 0 },
          { date: 'b', value: 0 },
        ]}
        label="Flat"
      />,
    );
    expect(container.innerHTML).not.toContain('NaN');
    // A flat line has a zero-height bounding box, so its gradient and glow must use user space.
    const gradient = container.querySelector('linearGradient[id^="area-stroke"]')!;
    expect(gradient.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
    expect(gradient.getAttribute('x1')).toBe('16');
    expect(gradient.getAttribute('x2')).toBe('464');
    const filter = container.querySelector('filter')!;
    expect(filter.getAttribute('filterUnits')).toBe('userSpaceOnUse');
    expect(filter.getAttribute('width')).toBe('480');
    expect(filter.getAttribute('height')).toBe('200');
    expect(container.querySelector('.area-chart__line')).toBeTruthy();
  });

  it('uses unique ids across instances', () => {
    const { container } = render(
      <>
        <AreaChart series={series} label="A" />
        <AreaChart series={series} label="B" />
      </>,
    );
    const ids = [...container.querySelectorAll('[id]')].map((n) => n.id);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });
});

describe('BarChart', () => {
  const bars = [
    { label: 'Critical', value: 1 },
    { label: 'High', value: 4 },
    { label: 'Low', value: 0 },
  ];

  it('names itself with the numbers and has a hidden table', () => {
    const { container } = render(<BarChart bars={bars} label="Findings by severity" />);
    expect(
      screen.getByRole('img', { name: 'Findings by severity: Critical 1, High 4, Low 0' }),
    ).toBeTruthy();
    const rows = container.querySelectorAll('table.visually-hidden tbody tr');
    expect([...rows].map((r) => r.textContent)).toEqual(['Critical1', 'High4', 'Low0']);
  });

  it('draws no bar for a zero value and survives all zeros', () => {
    const { container } = render(<BarChart bars={bars} label="x" />);
    expect(container.querySelectorAll('.bar-chart__bar')).toHaveLength(2);
    const zero = render(<BarChart bars={[{ label: 'A', value: 0 }]} label="z" />);
    expect(zero.container.innerHTML).not.toContain('NaN');
  });

  it('shows "No data yet" when there are no bars', () => {
    render(<BarChart bars={[]} label="None" />);
    expect(screen.getByText('No data yet')).toBeTruthy();
  });
});

describe('SeverityDonut', () => {
  const counts = { critical: 1, high: 2, medium: 0, low: 1, info: 0 };

  it('names itself with every count and has a hidden table', () => {
    const { container } = render(<SeverityDonut counts={counts} label="Findings by severity" />);
    expect(
      screen.getByRole('img', { name: 'Findings by severity: 1 critical, 2 high, 0 medium, 1 low, 0 info (4 in total)' }),
    ).toBeTruthy();
    const rows = container.querySelectorAll('table.visually-hidden tbody tr');
    expect([...rows].map((r) => r.textContent)).toEqual(['Critical1', 'High2', 'Medium0', 'Low1', 'Info0']);
  });

  it('draws one segment per non-zero severity and shows the total', () => {
    const { container } = render(<SeverityDonut counts={counts} label="x" />);
    const segments = container.querySelectorAll('.severity-donut__segment');
    expect([...segments].map((s) => s.getAttribute('data-severity'))).toEqual(['critical', 'high', 'low']);
    expect(container.querySelector('.severity-donut__total')!.textContent).toBe('4');
  });

  it('shows an empty track and a zero total when there are no findings', () => {
    const { container } = render(
      <SeverityDonut counts={{ critical: 0, high: 0, medium: 0, low: 0, info: 0 }} label="Empty" />,
    );
    expect(container.querySelectorAll('.severity-donut__segment')).toHaveLength(0);
    expect(container.querySelector('.severity-donut__track')).toBeTruthy();
    expect(container.querySelector('.severity-donut__total')!.textContent).toBe('0');
    expect(container.innerHTML).not.toContain('NaN');
  });

  it('lists each severity with its badge and count as a legend', () => {
    const { container } = render(<SeverityDonut counts={counts} label="x" />);
    const legend = container.querySelector('.severity-donut__legend')!;
    expect(legend.getAttribute('aria-hidden')).toBe('true');
    expect(legend.querySelectorAll('.severity-badge')).toHaveLength(5);
  });
});
