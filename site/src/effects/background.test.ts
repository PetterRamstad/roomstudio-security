import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isBackgroundClick, startBackground, type RendererLike } from './background';

function stubMatchMedia(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduce && query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

/** A queue-backed requestAnimationFrame so tests decide when frames run. */
function stubAnimationFrames() {
  const queue = new Map<number, FrameRequestCallback>();
  let next = 1;
  const raf = vi.fn((cb: FrameRequestCallback) => {
    const id = next++;
    queue.set(id, cb);
    return id;
  });
  const caf = vi.fn((id: number) => {
    queue.delete(id);
  });
  vi.stubGlobal('requestAnimationFrame', raf);
  vi.stubGlobal('cancelAnimationFrame', caf);
  const flush = () => {
    const pending = [...queue.entries()];
    queue.clear();
    for (const [, cb] of pending) cb(performance.now());
  };
  return { raf, caf, flush, pending: () => queue.size };
}

function stubRenderer() {
  return {
    setPixelRatio: vi.fn<RendererLike['setPixelRatio']>(),
    setSize: vi.fn<RendererLike['setSize']>(),
    render: vi.fn<RendererLike['render']>(),
    dispose: vi.fn<RendererLike['dispose']>(),
  };
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

let canvas: HTMLCanvasElement;
beforeEach(() => {
  canvas = document.createElement('canvas');
  document.body.append(canvas);
});
afterEach(() => {
  canvas.remove();
  document.documentElement.classList.remove('no-webgl');
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('startBackground', () => {
  it('with reduced motion renders one static frame and schedules no animation frames', () => {
    stubMatchMedia(true);
    const frames = stubAnimationFrames();
    const renderer = stubRenderer();
    const handle = startBackground(canvas, { createRenderer: () => renderer });
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(frames.raf).not.toHaveBeenCalled();
    handle.stop();
  });

  it('stops the loop while the tab is hidden and resumes it when visible again', () => {
    stubMatchMedia(false);
    const frames = stubAnimationFrames();
    const renderer = stubRenderer();
    const handle = startBackground(canvas, { createRenderer: () => renderer });
    expect(frames.raf).toHaveBeenCalledTimes(1);
    frames.flush();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(frames.pending()).toBe(1);

    setHidden(true);
    expect(frames.pending()).toBe(0);
    const callsWhileHidden = frames.raf.mock.calls.length;
    frames.flush();
    expect(frames.raf.mock.calls.length).toBe(callsWhileHidden);
    expect(renderer.render).toHaveBeenCalledTimes(1);

    setHidden(false);
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(renderer.render).toHaveBeenCalledTimes(2);
    handle.stop();
    expect(frames.pending()).toBe(0);
  });

  it('without WebGL adds no-webgl to <html>, does not throw and returns a no-op handle', () => {
    stubMatchMedia(false);
    const frames = stubAnimationFrames();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    let handle: { stop(): void } | undefined;
    expect(() => {
      handle = startBackground(canvas);
    }).not.toThrow();
    expect(document.documentElement.classList.contains('no-webgl')).toBe(true);
    expect(frames.raf).not.toHaveBeenCalled();
    expect(() => handle?.stop()).not.toThrow();
  });

  it('caps the device pixel ratio at 1.5', () => {
    stubMatchMedia(true);
    stubAnimationFrames();
    vi.stubGlobal('devicePixelRatio', 3);
    const renderer = stubRenderer();
    startBackground(canvas, { createRenderer: () => renderer }).stop();
    expect(renderer.setPixelRatio).toHaveBeenCalledWith(1.5);

    vi.stubGlobal('devicePixelRatio', 1);
    const low = stubRenderer();
    startBackground(canvas, { createRenderer: () => low }).stop();
    expect(low.setPixelRatio).toHaveBeenCalledWith(1);
  });
});

describe('isBackgroundClick', () => {
  // main carries tabindex="-1" only so the router can focus it; it still counts as background.
  it('accepts plain background and rejects controls and panels', () => {
    document.body.innerHTML = `
      <main id="main" tabindex="-1"><p id="text">Text</p>
        <a id="link" href="#/"><span id="inner">Link</span></a>
        <button id="btn">Go</button>
        <section class="panel"><p id="in-panel">Inside</p></section>
        <div id="focusable" tabindex="0"></div>
      </main>`;
    const el = (id: string) => document.getElementById(id);
    expect(isBackgroundClick(document.body)).toBe(true);
    expect(isBackgroundClick(el('main'))).toBe(true);
    expect(isBackgroundClick(el('text'))).toBe(true);
    expect(isBackgroundClick(el('inner'))).toBe(false);
    expect(isBackgroundClick(el('btn'))).toBe(false);
    expect(isBackgroundClick(el('in-panel'))).toBe(false);
    expect(isBackgroundClick(el('focusable'))).toBe(false);
    expect(isBackgroundClick(null)).toBe(false);
    document.body.innerHTML = '';
  });
});
