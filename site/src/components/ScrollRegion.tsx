import type { ReactNode } from 'react';

export interface ScrollRegionProps {
  /** Names the region for screen readers; say what it holds. */
  label: string;
  children: ReactNode;
  className?: string;
}

/**
 * Wide content (tables, the diagram) scrolls sideways inside this box instead of breaking
 * the layout. It is focusable so keyboard users can scroll it with the arrow keys.
 */
export function ScrollRegion({ label, children, className }: ScrollRegionProps) {
  return (
    <div className={`scroll-region${className ? ` ${className}` : ''}`} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
