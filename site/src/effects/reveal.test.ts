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
});
