import { useId, type ReactNode } from 'react';

export interface PanelProps {
  title: string;
  children: ReactNode;
  /** Adds a soft magenta outer glow to draw the eye to a key panel. */
  glow?: boolean;
  /** 2 for a top-level panel; 3 when the panel sits inside a section that already has an h2. */
  headingLevel?: 2 | 3;
  className?: string;
}

export function Panel({ title, children, glow = false, headingLevel = 2, className }: PanelProps) {
  const titleId = useId();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const classes = ['glass', 'panel', glow ? 'panel--glow' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <section className={classes} aria-labelledby={titleId}>
      <Heading className="panel__title" id={titleId}>
        {title}
      </Heading>
      <div className="panel__body">{children}</div>
    </section>
  );
}
