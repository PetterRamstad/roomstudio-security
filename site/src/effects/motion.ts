// Small helpers shared by the background and the scroll reveal.

/** True when the user asked the system for reduced motion. */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Calls `cb(visible)` whenever the tab is hidden or shown again. Returns an unsubscribe function. */
export function onVisibilityChange(cb: (visible: boolean) => void): () => void {
  const handler = () => cb(!document.hidden);
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}
