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

  describe('adaptive quality', () => {
    /**
     * A fake clock: each render costs `cost` ms of main-thread time, and each animation frame
     * arrives `step` ms after the previous one (a GPU-bound device delivers frames late).
     */
    function runFrames(cost: number, step: number, count: number) {
      stubMatchMedia(false);
      const frames = stubAnimationFrames();
      let now = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const renderer = stubRenderer();
      renderer.render.mockImplementation(() => {
        now += cost;
      });
      const removed = vi.spyOn(window, 'removeEventListener');
      const handle = startBackground(canvas, { createRenderer: () => renderer });
      for (let i = 0; i < count && frames.pending() > 0; i++) {
        now += step;
        frames.flush();
      }
      return { frames, renderer, removed, handle };
    }

    function expectStill({ frames, renderer, removed, handle }: ReturnType<typeof runFrames>) {
      expect(frames.pending()).toBe(0);
      expect(canvas.classList.contains('bg-static')).toBe(true);
      // 21 animated frames (0 to 20, the last one closing the sample window) and one still frame.
      expect(renderer.render).toHaveBeenCalledTimes(22);
      const types = removed.mock.calls.map(([type]) => type);
      expect(types).toEqual(expect.arrayContaining(['pointermove', 'click']));
      expect(types).not.toContain('resize');

      // It stays a still frame: a resize redraws once and schedules nothing.
      const calls = frames.raf.mock.calls.length;
      window.dispatchEvent(new Event('resize'));
      expect(renderer.render).toHaveBeenCalledTimes(23);
      expect(frames.raf.mock.calls.length).toBe(calls);
      handle.stop();
    }

    it('stops animating after the sample window when each frame costs 60 ms of main-thread time', () => {
      expectStill(runFrames(60, 34, 200));
    });

    it('stops animating when frames arrive too late, as with software WebGL', () => {
      expectStill(runFrames(1, 50, 200));
    });

    it('stops animating when draws land about 42 ms apart although callbacks come sooner', () => {
      // After each draw the busy GPU delays the next callback to 25 ms, too soon to draw again,
      // and the one after that comes a 60 Hz frame later: about 24 frames per second.
      stubMatchMedia(false);
      const frames = stubAnimationFrames();
      let now = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const renderer = stubRenderer();
      const handle = startBackground(canvas, { createRenderer: () => renderer });
      let drawsSeen = 0;
      for (let i = 0; i < 200 && frames.pending() > 0; i++) {
        const drew = renderer.render.mock.calls.length > drawsSeen;
        drawsSeen = renderer.render.mock.calls.length;
        now += drew ? 25 : 1000 / 60;
        frames.flush();
      }
      expect(frames.pending()).toBe(0);
      expect(canvas.classList.contains('bg-static')).toBe(true);
      handle.stop();
    });

    it('keeps animating with 5 ms frames on a 60 Hz display, drawing about 30 frames per second', () => {
      const { frames, renderer, handle } = runFrames(5, 1000 / 60, 120);
      expect(frames.pending()).toBe(1);
      expect(canvas.classList.contains('bg-static')).toBe(false);
      // 120 display frames, two seconds, draw about 60 times.
      expect(renderer.render.mock.calls.length).toBeGreaterThanOrEqual(58);
      expect(renderer.render.mock.calls.length).toBeLessThanOrEqual(62);
      handle.stop();
      expect(frames.pending()).toBe(0);
    });

    it('keeps animating on a 30 Hz display', () => {
      const { frames, renderer, handle } = runFrames(1, 1000 / 30, 60);
      expect(frames.pending()).toBe(1);
      expect(canvas.classList.contains('bg-static')).toBe(false);
      expect(renderer.render).toHaveBeenCalledTimes(60);
      handle.stop();
    });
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
