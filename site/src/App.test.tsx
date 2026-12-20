import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const report = {
  schema: 1,
  generated: { at: '2026-12-20T10:00:00Z', repo_commit: 'abc1234', roomstudio_commit: 'def5678' },
};

function stubFetch(impl: () => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(impl));
}

beforeEach(() => {
  window.location.hash = '';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App shell', () => {
  it('has a skip link, a main landmark, a labelled nav and marks the current page', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    render(<App />);
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveProperty('hash', '#main');
    expect(screen.getByRole('main')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link')).toHaveLength(5);
    expect(within(nav).getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Findings' }).getAttribute('aria-current')).toBeNull();
  });

  it('skip link moves focus to main without changing the route', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    window.location.hash = '#/pipeline';
    render(<App />);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    fireEvent(screen.getByRole('link', { name: 'Skip to content' }), click);
    expect(click.defaultPrevented).toBe(true);
    expect(window.location.hash).toBe('#/pipeline');
    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Pipeline');
  });

  it('shows last generated time and both commit SHAs from the report', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    render(<App />);
    expect(await screen.findByText('abc1234')).toBeTruthy();
    expect(screen.getByText('def5678')).toBeTruthy();
    expect(screen.getByText(/Last generated/)).toBeTruthy();
  });

  it('shows an error panel when the report cannot be loaded', async () => {
    stubFetch(async () => new Response(JSON.stringify({ schema: 2 })));
    render(<App />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not be loaded/i);
    expect(alert.textContent).toMatch(/schema 2/);
  });
});
