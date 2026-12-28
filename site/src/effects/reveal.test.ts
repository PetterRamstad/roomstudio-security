import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revealOnScroll } from './reveal';

function stubMatchMedia(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: reduce && query.includes('reduce'), media: query })),
  );
}

type Callback = (entries: Partial<IntersectionObserverEntry>[]) => void;
function stubIntersectionObserver() {
  const instances: { callback: Callback; observed: Element[]; disconnect: ReturnType<typeof vi.fn> }[] = [];
  class FakeObserver {
    observed: Element[] = [];
    disconnect = vi.fn();
    constructor(public callback: Callback) {
      instances.push(this);
    }
    observe(el: Element) {
      this.observed.push(el);
    }
    unobserve(el: Element) {
      this.observed = this.observed.filter((x) => x !== el);
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  return instances;
}

let root: HTMLElement;
beforeEach(() => {
  root = document.createElement('div');
  root.innerHTML = '<section class="reveal" id="a"></section><section class="reveal" id="b"></section>';
  document.body.append(root);
});
afterEach(() => {
  root.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const visible = (id: string) => root.querySelector(`#${id}`)?.classList.contains('is-visible');

describe('revealOnScroll', () => {
  it('shows everything at once with reduced motion and never arms the hidden state', () => {
    stubMatchMedia(true);
    const observers = stubIntersectionObserver();
    const stop = revealOnScroll(root);
    expect(visible('a')).toBe(true);
    expect(visible('b')).toBe(true);
    expect(root.classList.contains('reveal-armed')).toBe(false);
    expect(observers).toHaveLength(0);
    stop();
  });

  it('shows everything when IntersectionObserver is missing', () => {
    stubMatchMedia(false);
    vi.stubGlobal('IntersectionObserver', undefined);
    revealOnScroll(root)();
    expect(visible('a')).toBe(true);
    expect(root.classList.contains('reveal-armed')).toBe(false);
  });

  it('reveals each element when it scrolls into view, including ones added later', async () => {
    stubMatchMedia(false);
    const observers = stubIntersectionObserver();
    // jsdom has no layout, so place b below the viewport by hand.
    vi.spyOn(root.querySelector('#b')!, 'getBoundingClientRect').mockReturnValue({ top: 5000 } as DOMRect);
    const stop = revealOnScroll(root);
    expect(root.classList.contains('reveal-armed')).toBe(true);
    const io = observers[0]!;
    expect(io.observed.map((el) => el.id)).toEqual(['a', 'b']);
    expect(visible('a')).toBe(false);

    io.callback([{ target: root.querySelector('#a')!, isIntersecting: true }]);
    expect(visible('a')).toBe(true);
    expect(visible('b')).toBe(false);
    expect(io.observed.map((el) => el.id)).toEqual(['b']);

    const late = document.createElement('div');
    late.className = 'reveal';
    late.id = 'c';
    root.append(late);
    await Promise.resolve();
    expect(io.observed.map((el) => el.id)).toContain('c');

    stop();
    expect(io.disconnect).toHaveBeenCalled();
    expect(root.classList.contains('reveal-armed')).toBe(false);
  });
  it('reveals an element scrolled past in one jump, which the observer never reports', () => {
    stubMatchMedia(false);
    const observers = stubIntersectionObserver();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => frames.push(cb)));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const a = root.querySelector('#a')!;
    const b = root.querySelector('#b')!;
    const place = (el: Element, top: number) =>
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top } as DOMRect);
    place(a, 2000); // below the viewport
    place(b, 3000);
    const stop = revealOnScroll(root);
    const io = observers[0]!;

    // A jump to the bottom: a is now above the viewport, b still below; no observer callback.
    place(a, -500);
    window.dispatchEvent(new Event('scroll'));
    expect(visible('a')).toBe(false); // throttled to the next animation frame
    frames.splice(0).forEach((cb) => cb(0));
    expect(visible('a')).toBe(true);
    expect(visible('b')).toBe(false);
    expect(io.observed.map((el) => el.id)).toEqual(['b']);

    // A scroll listener is only kept while something is still hidden.
    const onScroll = added.mock.calls.find(([type]) => type === 'scroll')![1];
    place(b, 100);
    window.dispatchEvent(new Event('scroll'));
    frames.splice(0).forEach((cb) => cb(0));
    expect(visible('b')).toBe(true);
    expect(io.observed).toEqual([]);
    expect(removed.mock.calls.some(([type, fn]) => type === 'scroll' && fn === onScroll)).toBe(true);
    stop();
  });

  it('also sweeps from the observer callback, and removes its scroll listener on cleanup', () => {
    stubMatchMedia(false);
    const observers = stubIntersectionObserver();
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const a = root.querySelector('#a')!;
    const b = root.querySelector('#b')!;
    vi.spyOn(a, 'getBoundingClientRect').mockReturnValue({ top: -800 } as DOMRect);
    vi.spyOn(b, 'getBoundingClientRect').mockReturnValue({ top: 5000 } as DOMRect);
    const stop = revealOnScroll(root);
    const io = observers[0]!;
    // The observer reports a as not intersecting (it lies above the viewport): it is still shown.
    io.callback([{ target: a, isIntersecting: false }]);
    expect(visible('a')).toBe(true);
    expect(visible('b')).toBe(false);

    const onScroll = added.mock.calls.find(([type]) => type === 'scroll')![1];
    stop();
    expect(removed.mock.calls.some(([type, fn]) => type === 'scroll' && fn === onScroll)).toBe(true);
    expect(io.disconnect).toHaveBeenCalled();
  });
});
