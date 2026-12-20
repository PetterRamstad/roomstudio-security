export type StatTone = 'neutral' | 'pass' | 'fail' | 'accent' | 'muted';

export interface StatTileProps {
  label: string;
  value: string | number;
  sub?: string;
  /** Colours the value; "muted" is for text values such as "Not available in this build". */
  tone?: StatTone;
}

export function StatTile({ label, value, sub, tone = 'neutral' }: StatTileProps) {
  return (
    <div className={`glass stat-tile stat-tile--${tone}`}>
      <dl className="stat-tile__list">
        <dt className="stat-tile__label">{label}</dt>
        <dd className="stat-tile__value">{value}</dd>
        {sub ? <dd className="stat-tile__sub">{sub}</dd> : null}
      </dl>
    </div>
  );
}
