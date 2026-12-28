import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { fixtureReport } from './test/fixture';

const report = fixtureReport();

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
    expect(within(nav).getAllByRole('link')).toHaveLength(6);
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

  it('shows last generated time as a readable UTC date and both commit SHAs from the report', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    render(<App />);
    expect(await screen.findByText('abc1234')).toBeTruthy();
    expect(screen.getByText('def5678')).toBeTruthy();
    expect(screen.getByText(/Last generated/)).toBeTruthy();
    const time = screen.getByText('20 Dec 2026, 14:05 UTC');
    expect(time.tagName).toBe('TIME');
    expect(time.getAttribute('datetime')).toBe('2026-12-20T14:05:09Z');
  });

  it('shows an error panel when the report cannot be loaded', async () => {
    stubFetch(async () => new Response(JSON.stringify({ schema: 2 })));
    render(<App />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not be loaded/i);
    expect(alert.textContent).toMatch(/schema 2/);
  });

  it('renders the page for the route once the report loads', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    window.location.hash = '#/findings';
    render(<App />);
    expect(await screen.findByRole('link', { name: 'RS-001' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('shows a not-found page with a way back for an unknown route', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    window.location.hash = '#/nowhere';
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Page not found');
    expect((await screen.findByRole('link', { name: 'Go to the overview' })).getAttribute('href')).toBe('#/');
    expect(document.title).toBe('Page not found | RoomStudio Security');
  });

  it.each([
    ['#/', 'Overview | RoomStudio Security'],
    ['#/findings', 'Findings | RoomStudio Security'],
    ['#/findings/RS-001', 'RS-001 | RoomStudio Security'],
    ['#/pipeline', 'Pipeline | RoomStudio Security'],
    ['#/threat-model', 'Threat model | RoomStudio Security'],
    ['#/current-threats', 'Current threats | RoomStudio Security'],
    ['#/methodology', 'Methodology | RoomStudio Security'],
    ['#/nowhere', 'Page not found | RoomStudio Security'],
  ])('sets the document title for %s', async (hash, title) => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    window.location.hash = hash;
    render(<App />);
    await screen.findByText('abc1234');
    expect(document.title).toBe(title);
  });

  it('titles an unknown finding id as not found once the report is loaded', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    window.location.hash = '#/findings/RS-999';
    render(<App />);
    await screen.findByText(/No finding with ID RS-999/);
    expect(document.title).toBe('Finding not found | RoomStudio Security');
  });

  it('updates the title when the route changes', async () => {
    stubFetch(async () => new Response(JSON.stringify(report)));
    render(<App />);
    await screen.findByText('abc1234');
    window.location.hash = '#/pipeline';
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(document.title).toBe('Pipeline | RoomStudio Security');
  });

  it('shows an error panel instead of a blank app when a page cannot render the data', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = fixtureReport();
    (broken.hypotheses[0] as unknown as { stride: unknown }).stride = 'S';
    stubFetch(async () => new Response(JSON.stringify(broken)));
    window.location.hash = '#/threat-model';
    render(<App />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not be shown/i);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Threat model');
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
    window.location.hash = '#/methodology';
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(await screen.findByRole('heading', { level: 2, name: 'Disclosure policy' })).toBeTruthy();
    spy.mockRestore();
  });
});
