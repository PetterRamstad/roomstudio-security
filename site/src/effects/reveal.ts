import { prefersReducedMotion } from './motion';

// Cards marked `.reveal` fade and rise into place the first time they scroll into view.
// The hidden starting state only applies under `.reveal-armed`, which is set here once the
// observer is running, so content never stays hidden if this code does not run.
//
// IntersectionObserver only reports changes of intersection. A jump (the End key, scrollTo,
// an anchor) can carry a card from below the viewport to above it without it ever
// intersecting, and it would then stay hidden. So every observer callback, and every scroll
// (at most once per animation frame), also reveals each waiting card whose top edge is above
// the bottom of the viewport: it has been scrolled to or past.
const SELECTOR = '.reveal';

export function revealOnScroll(root: HTMLElement): () => void {
  const showAll = () => root.querySelectorAll(SELECTOR).forEach((el) => el.classList.add('is-visible'));

  if (prefersReducedMotion() || typeof IntersectionObserver !== 'function') {
    showAll();
    return () => {};
  }

  const waiting = new Set<Element>();
  const reveal = (el: Element) => {
    el.classList.add('is-visible');
    io.unobserve(el);
    waiting.delete(el);
  };

  let frame = 0;
  let listening = false;
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(sweep);
  };
  const stopListening = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!listening) return;
    window.removeEventListener('scroll', onScroll);
    listening = false;
  };
  function sweep() {
    frame = 0;
    for (const el of [...waiting]) {
      if (el.getBoundingClientRect().top < window.innerHeight) reveal(el);
    }
    if (waiting.size === 0) stopListening();
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) reveal(entry.target);
      }
      sweep();
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  const watch = (el: Element) => {
    if (el.classList.contains('is-visible') || waiting.has(el)) return;
    waiting.add(el);
    io.observe(el);
    if (!listening) {
      window.addEventListener('scroll', onScroll, { passive: true });
      listening = true;
    }
  };
  root.querySelectorAll(SELECTOR).forEach(watch);

  // Pages render their panels after the report loads, so pick up `.reveal` elements added later.
  const mo = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        if (node.matches(SELECTOR)) watch(node);
        node.querySelectorAll(SELECTOR).forEach(watch);
      });
    }
  });
  mo.observe(root, { childList: true, subtree: true });
  root.classList.add('reveal-armed');

  return () => {
    io.disconnect();
    mo.disconnect();
    stopListening();
    waiting.clear();
    root.classList.remove('reveal-armed');
    showAll();
  };
}
