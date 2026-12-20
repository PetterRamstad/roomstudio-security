import { useId, type ReactNode } from 'react';

export interface PanelProps {
  title: string;
  children: ReactNode;
  /** Adds a soft magenta outer glow to draw the eye to a key panel. */
  glow?: boolean;
}

export function Panel({ title, children, glow = false }: PanelProps) {
  const titleId = useId();
  return (
    <section className={`glass panel${glow ? ' panel--glow' : ''}`} aria-labelledby={titleId}>
      <h2 className="panel__title" id={titleId}>
        {title}
      </h2>
      <div className="panel__body">{children}</div>
    </section>
  );
}
