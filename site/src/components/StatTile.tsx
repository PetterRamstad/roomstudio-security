export type StatTone = 'neutral' | 'pass' | 'fail' | 'accent';

export interface StatTileProps {
  label: string;
  value: string | number;
  sub?: string;
  tone?: StatTone;
}

export function StatTile({ label, value, sub, tone = 'neutral' }: StatTileProps) {
  return (
    <div className={`stat-tile stat-tile--${tone}`}>
      <dl className="stat-tile__list">
        <dt className="stat-tile__label">{label}</dt>
        <dd className="stat-tile__value">{value}</dd>
        {sub ? <dd className="stat-tile__sub">{sub}</dd> : null}
      </dl>
    </div>
  );
}
