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

  it('pauses and resumes the loop on request (WCAG 2.2.2), and a shown tab does not resume it', () => {
    stubMatchMedia(false);
    const frames = stubAnimationFrames();
    const renderer = stubRenderer();
    const handle = startBackground(canvas, { createRenderer: () => renderer });
    expect(handle.animated).toBe(true);
    frames.flush();
    expect(renderer.render).toHaveBeenCalledTimes(1);

    handle.setPaused(true);
    expect(frames.pending()).toBe(0);
    frames.flush();
    expect(renderer.render).toHaveBeenCalledTimes(1);

    // Hiding and showing the tab while paused must not restart the loop.
    setHidden(true);
    setHidden(false);
    expect(frames.pending()).toBe(0);

    handle.setPaused(true); // idempotent
    expect(frames.pending()).toBe(0);

    handle.setPaused(false);
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(renderer.render).toHaveBeenCalledTimes(2);
    handle.setPaused(false); // idempotent: still one frame queued
    expect(frames.pending()).toBe(1);
    handle.stop();
    expect(frames.pending()).toBe(0);
    handle.setPaused(false); // after stop nothing restarts
    expect(frames.pending()).toBe(0);
  });

  it('a frame callback that still runs after pausing draws nothing and schedules nothing', () => {
    stubMatchMedia(false);
    const renderer = stubRenderer();
    let queued: FrameRequestCallback | undefined;
    const raf = vi.fn((cb: FrameRequestCallback) => {
      queued = cb;
      return 1;
    });
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const handle = startBackground(canvas, { createRenderer: () => renderer });
    const stale = queued!;
    handle.setPaused(true);
    // The browser may already have picked this callback for the current frame.
    stale(performance.now());
    expect(renderer.render).not.toHaveBeenCalled();
    expect(raf).toHaveBeenCalledTimes(1);
    handle.stop();
  });

  it('reports nothing to pause with reduced motion or without WebGL', () => {
    stubMatchMedia(true);
    stubAnimationFrames();
    const reduced = startBackground(canvas, { createRenderer: () => stubRenderer() });
    expect(reduced.animated).toBe(false);
    expect(() => reduced.setPaused(true)).not.toThrow();
    reduced.stop();
    const none = startBackground(canvas, { createRenderer: () => null });
    expect(none.animated).toBe(false);
    expect(() => none.setPaused(true)).not.toThrow();
    none.stop();
  });

  describe('adaptive quality', () => {
    /** Queues requestIdleCallback so a test decides when the page has settled. */
    function stubIdle() {
      const queue: IdleRequestCallback[] = [];
      vi.stubGlobal(
        'requestIdleCallback',
        vi.fn((cb: IdleRequestCallback) => queue.push(cb)),
      );
      vi.stubGlobal('cancelIdleCallback', vi.fn());
      return {
        settle() {
          window.dispatchEvent(new Event('load'));
          for (const cb of queue.splice(0)) cb({ didTimeout: false, timeRemaining: () => 50 });
        },
      };
    }

    /**
     * A fake clock. Each render costs `cost` ms of main-thread time; `run(gap, n)` delivers n
     * animation frames, each `gap` ms after the previous callback ended.
     */
    function setup(cost = 1, onStill?: () => void) {
      stubMatchMedia(false);
      const frames = stubAnimationFrames();
      const idle = stubIdle();
      let now = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const renderer = stubRenderer();
      renderer.render.mockImplementation(() => {
        now += cost;
      });
      const removed = vi.spyOn(window, 'removeEventListener');
      const handle = startBackground(canvas, { createRenderer: () => renderer, onStill });
      const run = (gap: number, count: number) => {
        for (let i = 0; i < count && frames.pending() > 0; i++) {
          now += gap;
          frames.flush();
        }
      };
      return { frames, idle, renderer, removed, handle, run };
    }

    function expectAnimating({ frames, handle }: ReturnType<typeof setup>) {
      expect(canvas.classList.contains('bg-static')).toBe(false);
      expect(frames.pending()).toBe(1);
      handle.stop();
      expect(frames.pending()).toBe(0);
    }

    for (const hz of [60, 72, 75]) {
      it(`keeps animating on a ${hz} Hz display`, () => {
        const t = setup();
        t.idle.settle();
        t.run(1000 / hz, 600);
        expectAnimating(t);
      });
    }

    it('keeps animating on a 30 Hz display', () => {
      const t = setup();
      t.idle.settle();
      t.run(1000 / 30, 300);
      expectAnimating(t);
    });

    it('draws about 30 frames per second on a 60 Hz display', () => {
      const t = setup();
      t.idle.settle();
      t.run(1000 / 60, 120);
      // 120 display frames, two seconds, draw about 60 times.
      expect(t.renderer.render.mock.calls.length).toBeGreaterThanOrEqual(58);
      expect(t.renderer.render.mock.calls.length).toBeLessThanOrEqual(62);
      expectAnimating(t);
    });

    it('ignores a start-up burst of slow frames before the page has settled', () => {
      const t = setup();
      t.run(150, 40);
      t.idle.settle();
      t.run(1000 / 60, 600);
      expectAnimating(t);
    });

    it('keeps animating after a single bad window followed by a good one', () => {
      const t = setup();
      t.idle.settle();
      t.run(47, 16); // one window of SwiftShader-like frames
      t.run(1000 / 60, 600);
      expectAnimating(t);
    });

    function expectStill({ frames, renderer, removed, handle }: ReturnType<typeof setup>) {
      expect(frames.pending()).toBe(0);
      expect(canvas.classList.contains('bg-static')).toBe(true);
      const types = removed.mock.calls.map(([type]) => type);
      expect(types).toEqual(expect.arrayContaining(['pointermove', 'click']));
      expect(types).not.toContain('resize');

      // It stays a still frame: a resize redraws once and schedules nothing.
      const renders = renderer.render.mock.calls.length;
      const calls = frames.raf.mock.calls.length;
      window.dispatchEvent(new Event('resize'));
      expect(renderer.render).toHaveBeenCalledTimes(renders + 1);
      expect(frames.raf.mock.calls.length).toBe(calls);
      handle.stop();
    }

    it('goes still after two bad windows of SwiftShader-like frames (about 47 ms apart)', () => {
      const t = setup();
      t.idle.settle();
      t.run(47, 600);
      expectStill(t);
    });

    it('tells the caller once when it goes still, so the page can hide its pause button', () => {
      const onStill = vi.fn();
      const t = setup(1, onStill);
      expect(t.handle.animated).toBe(true);
      t.idle.settle();
      t.run(47, 600);
      expectStill(t);
      expect(onStill).toHaveBeenCalledTimes(1);
    });

    it('does not judge frames while paused, and judges afresh after resuming', () => {
      const onStill = vi.fn();
      const t = setup(1, onStill);
      t.idle.settle();
      t.run(47, 16); // one bad window
      t.handle.setPaused(true);
      t.run(47, 600); // nothing runs while paused
      t.handle.setPaused(false);
      t.run(1000 / 60, 600);
      expect(onStill).not.toHaveBeenCalled();
      expectAnimating(t);
    });

    it('goes still on main-thread cost alone: 30 ms frames whose callbacks arrive on time', () => {
      const t = setup(30);
      t.idle.settle();
      t.run(5, 600); // raw gaps about 35 ms, under the gap budget
      expectStill(t);
    });

    it('stops measuring after its windows, so a later slow stretch never stops the animation', () => {
      const t = setup();
      t.idle.settle();
      t.run(1000 / 60, 300); // four good windows
      t.run(47, 600);
      expectAnimating(t);
    });

    it('goes still when each frame costs 60 ms of main-thread time', () => {
      const t = setup(60);
      t.idle.settle();
      t.run(34, 600);
      expectStill(t);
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
