import { prefersReducedMotion } from './motion';

// Cards marked `.reveal` fade and rise into place the first time they scroll into view.
// The hidden starting state only applies under `.reveal-armed`, which is set here once the
// observer is running, so content never stays hidden if this code does not run.
const SELECTOR = '.reveal';

export function revealOnScroll(root: HTMLElement): () => void {
  const showAll = () => root.querySelectorAll(SELECTOR).forEach((el) => el.classList.add('is-visible'));

  if (prefersReducedMotion() || typeof IntersectionObserver !== 'function') {
    showAll();
    return () => {};
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  const watch = (el: Element) => {
    if (!el.classList.contains('is-visible')) io.observe(el);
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
    root.classList.remove('reveal-armed');
    showAll();
  };
}
