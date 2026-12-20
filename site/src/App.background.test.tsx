import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureReport } from './test/fixture';

// The real background needs WebGL; these tests only need the handle it returns.
const bg = vi.hoisted(() => ({
  animated: true,
  setPaused: vi.fn<(paused: boolean) => void>(),
  stop: vi.fn<() => void>(),
  onStill: undefined as undefined | (() => void),
}));
vi.mock('./effects/background', () => ({
  startBackground: vi.fn((_canvas: HTMLCanvasElement, opts: { onStill?: () => void } = {}) => {
    bg.onStill = opts.onStill;
    return { animated: bg.animated, setPaused: bg.setPaused, stop: bg.stop };
  }),
}));

const { App } = await import('./App');

beforeEach(() => {
  window.location.hash = '';
  bg.animated = true;
  bg.onStill = undefined;
  bg.setPaused.mockClear();
  vi.stubGlobal('WebGL2RenderingContext', class {});
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(fixtureReport()))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const toggle = () => screen.queryByRole('button', { name: 'Pause background' });

describe('background pause button (WCAG 2.2.2)', () => {
  it('pauses and plays the background from the footer, holding the state in memory only', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Pause background' });
    expect(button.closest('footer')).toBeTruthy();
    expect(button.className).toContain('button');
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(button);
    expect(bg.setPaused).toHaveBeenLastCalledWith(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('Pause background');

    fireEvent.click(button);
    expect(bg.setPaused).toHaveBeenLastCalledWith(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(setItem).not.toHaveBeenCalled();
  });

  it('is hidden when nothing moves: reduced motion gives a handle that does not animate', async () => {
    bg.animated = false;
    render(<App />);
    await screen.findByText('abc1234');
    expect(toggle()).toBeNull();
  });

  it('is hidden without WebGL', async () => {
    vi.stubGlobal('WebGL2RenderingContext', undefined);
    render(<App />);
    await screen.findByText('abc1234');
    expect(toggle()).toBeNull();
  });

  it('disappears when adaptive quality falls back to a still frame', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Pause background' });
    act(() => bg.onStill?.());
    expect(toggle()).toBeNull();
  });
});
