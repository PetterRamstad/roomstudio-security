import type { ReactNode } from 'react';
import type { FindingStatus, HypothesisStatus, PipelineEntry, PipelineStatus } from '../data';

/** The exact disclosure text for a withheld finding (design spec section 9). */
export const WITHHELD_TEXT = 'Details withheld until fixed';
export const UNAVAILABLE_TEXT = 'Not available in this build';

export function PageHeader({ eyebrow, title, lead }: { eyebrow?: ReactNode; title: ReactNode; lead?: ReactNode }) {
  return (
    <header className="page-head">
      {eyebrow ? <p className="page-head__eyebrow">{eyebrow}</p> : null}
      <h1 className="page-head__title">{title}</h1>
      {lead ? <p className="page-head__lead">{lead}</p> : null}
    </header>
  );
}

/** A section heading inside a page, for groups of cards that are not one panel. */
export function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 className="section-heading" id={id}>
      {children}
    </h2>
  );
}

const PIPELINE_LABEL: Record<PipelineStatus, string> = {
  pass: 'Pass',
  fail: 'Fail',
  info: 'Info',
  unavailable: 'No data',
};

/** The chip's word: a rating with no pass mark shows its score instead of pass or fail. */
export function pipelineLabel(entry: Pick<PipelineEntry, 'status' | 'counts'>): string {
  const score = (entry.counts as Record<string, unknown>).score;
  if (entry.status === 'info' && typeof score === 'number') return `Score ${score} of 10`;
  return PIPELINE_LABEL[entry.status] ?? PIPELINE_LABEL.unavailable;
}

/** Pipeline status as an icon plus a word, so colour is never the only cue. */
export function StatusChip({ entry }: { entry: Pick<PipelineEntry, 'status' | 'counts'> }) {
  const { status } = entry;
  return (
    <span className={`chip chip--${status}`}>
      <svg className="chip__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        {status === 'pass' ? <path d="M3.5 8.5l3 3 6-7" /> : null}
        {status === 'fail' ? <path d="M4 4l8 8M12 4l-8 8" /> : null}
        {status === 'info' ? <path d="M8 7.5v4.5M8 4.5v0.01" /> : null}
        {status === 'unavailable' ? <path d="M4 8h8" /> : null}
      </svg>
      {pipelineLabel(entry)}
    </span>
  );
}

const HYPOTHESIS_LABEL: Record<HypothesisStatus, string> = {
  untested: 'Untested',
  'under-review': 'Under review',
  confirmed: 'Confirmed',
  refuted: 'Refuted',
};

export function HypothesisStatusChip({ status }: { status: HypothesisStatus }) {
  return <span className={`chip chip--hyp-${status}`}>{HYPOTHESIS_LABEL[status] ?? capitalize(status)}</span>;
}

const FINDING_LABEL: Record<FindingStatus, string> = {
  open: 'Open',
  fixed: 'Fixed',
  withheld: 'Withheld',
  accepted: 'Accepted risk',
};

export function FindingStatusChip({ status }: { status: FindingStatus }) {
  return <span className={`chip chip--finding chip--${status}`}>{FINDING_LABEL[status]}</span>;
}

/** A link that leaves the site: opens normally, with no opener and no referrer. */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** The honest empty state for a section whose source was missing when the report was built. */
export function Unavailable({ reason }: { reason?: string }) {
  return (
    <div className="unavailable">
      <p className="unavailable__title">{UNAVAILABLE_TEXT}</p>
      {reason ? <p className="unavailable__reason">{reason}</p> : null}
    </div>
  );
}

export const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
