import { useId, useState } from 'react';
import { Panel, ScrollRegion, SeverityBadge } from '../components';
import { type FindingStatus, isWithheld, type Report, type Severity } from '../data';
import { formatDay } from '../format';
import { FindingStatusChip, PageHeader, WITHHELD_TEXT } from './parts';

const SEVERITY_OPTIONS: { value: Severity | 'all'; label: string }[] = [
  { value: 'all', label: 'All severities' },
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
  { value: 'info', label: 'Info' },
];

const STATUS_OPTIONS: { value: FindingStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'open', label: 'Open' },
  { value: 'fixed', label: 'Fixed' },
  { value: 'withheld', label: 'Withheld' },
  { value: 'accepted', label: 'Accepted risk' },
];

export function Findings({ report }: { report: Report }) {
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [status, setStatus] = useState<FindingStatus | 'all'>('all');
  const severityId = useId();
  const statusId = useId();
  const all = report.findings;
  const shown = all.filter((f) => (severity === 'all' || f.severity === severity) && (status === 'all' || f.status === status));

  return (
    <div className="page">
      <PageHeader
        title="Findings"
        lead="Every confirmed weakness, with its severity, status and the standards it maps to. A finding in RoomStudio's own code that is not fixed yet shows only its ID, severity and status until the fix has landed. Issues that are already public, such as dependency advisories, are shown in full."
      />
      <Panel title="All findings" className="reveal">
        <div className="filters">
          <div className="field">
            <label htmlFor={severityId}>Severity</label>
            <select id={severityId} value={severity} onChange={(e) => setSeverity(e.target.value as Severity | 'all')}>
              {SEVERITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={statusId}>Status</label>
            <select id={statusId} value={status} onChange={(e) => setStatus(e.target.value as FindingStatus | 'all')}>
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <p className="filters__count" role="status">
            Showing {shown.length} of {all.length} {all.length === 1 ? 'finding' : 'findings'}
          </p>
        </div>

        {shown.length === 0 ? (
          <p className="empty-note">No findings match these filters.</p>
        ) : (
          <ScrollRegion label="Findings table, scrolls sideways on small screens">
            <table className="data-table findings-table">
              <caption className="visually-hidden">Findings</caption>
              <thead>
                <tr>
                  <th scope="col">ID</th>
                  <th scope="col">Finding</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Status</th>
                  <th scope="col">Found</th>
                  <th scope="col">CWE</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={f.id}>
                    <th scope="row" className="mono">
                      <a href={`#/findings/${f.id}`}>{f.id}</a>
                    </th>
                    {isWithheld(f) ? (
                      <>
                        <td className="withheld-note">{WITHHELD_TEXT}</td>
                        <td>
                          <SeverityBadge severity={f.severity} />
                        </td>
                        <td>
                          <FindingStatusChip status={f.status} />
                        </td>
                        <td />
                        <td />
                      </>
                    ) : (
                      <>
                        <td className="findings-table__title">{f.title}</td>
                        <td>
                          <SeverityBadge severity={f.severity} />
                        </td>
                        <td>
                          <FindingStatusChip status={f.status} />
                        </td>
                        <td className="nowrap">{formatDay(f.found)}</td>
                        <td className="mono nowrap">{f.cwe !== null ? `CWE-${f.cwe}` : ''}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </Panel>
    </div>
  );
}
