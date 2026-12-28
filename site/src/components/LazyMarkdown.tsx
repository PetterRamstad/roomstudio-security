import { lazy, Suspense } from 'react';
import type { MarkdownProps } from './Markdown';

/*
 * react-markdown and its parser are about a third of the main bundle, and only the featured
 * finding and the finding pages render Markdown. Loading it as its own chunk keeps it off the
 * critical path for first paint. The chunk is same-origin, so the CSP's script-src 'self' allows it.
 */
const Markdown = lazy(() => import('./Markdown').then((m) => ({ default: m.Markdown })));

export function LazyMarkdown(props: MarkdownProps) {
  return (
    <Suspense
      fallback={
        <div className="markdown" aria-busy="true">
          <p className="note">Loading text.</p>
        </div>
      }
    >
      <Markdown {...props} />
    </Suspense>
  );
}
