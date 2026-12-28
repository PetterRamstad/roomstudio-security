import { describe, expect, it } from 'vitest';
import { loadReport, ReportError } from './data';
import { fixtureReport } from './test/fixture';

const minimal = { ...fixtureReport(), generated: { at: '2026-12-20T00:00:00Z', repo_commit: 'abc1234', roomstudio_commit: null } };

function fetchReturning(body: string, init: { ok?: boolean; status?: number } = {}): typeof fetch {
  return (async () =>
    new Response(body, { status: init.status ?? 200 })) as unknown as typeof fetch;
}

describe('loadReport', () => {
  it('returns the parsed report when schema is 1', async () => {
    const report = await loadReport(fetchReturning(JSON.stringify(minimal)));
    expect(report.schema).toBe(1);
    expect(report.generated.repo_commit).toBe('abc1234');
  });

  it('requests the report under the Vite base path', async () => {
    let seen = '';
    const spy = (async (input: RequestInfo | URL) => {
      seen = String(input);
      return new Response(JSON.stringify(minimal));
    }) as unknown as typeof fetch;
    await loadReport(spy);
    expect(seen).toBe(`${import.meta.env.BASE_URL}data/report.json`);
  });

  it('throws ReportError on a network failure', async () => {
    const failing = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(loadReport(failing)).rejects.toBeInstanceOf(ReportError);
  });

  it('throws ReportError on a non-2xx response', async () => {
    await expect(loadReport(fetchReturning('nope', { status: 404 }))).rejects.toBeInstanceOf(ReportError);
  });

  it('throws ReportError on invalid JSON', async () => {
    await expect(loadReport(fetchReturning('{not json'))).rejects.toBeInstanceOf(ReportError);
  });

  it('throws ReportError on a wrong schema version', async () => {
    await expect(loadReport(fetchReturning(JSON.stringify({ ...minimal, schema: 2 })))).rejects.toThrow(/schema/i);
  });

  it('throws ReportError when the body is not an object', async () => {
    await expect(loadReport(fetchReturning('[]'))).rejects.toBeInstanceOf(ReportError);
  });

  it.each([
    ['generated', (r: Record<string, unknown>) => delete r.generated],
    ['summary', (r: Record<string, unknown>) => delete r.summary],
    ['findings', (r: Record<string, unknown>) => (r.findings = 'nope')],
    ['hypotheses', (r: Record<string, unknown>) => delete r.hypotheses],
    ['pipeline', (r: Record<string, unknown>) => (r.pipeline = {})],
    ['dependencies', (r: Record<string, unknown>) => delete r.dependencies],
    ['scorecard', (r: Record<string, unknown>) => (r.scorecard = null)],
    ['timeline', (r: Record<string, unknown>) => delete r.timeline],
  ])('throws ReportError when %s is missing or the wrong type', async (_key, breakIt) => {
    const broken = JSON.parse(JSON.stringify(minimal)) as Record<string, unknown>;
    breakIt(broken);
    await expect(loadReport(fetchReturning(JSON.stringify(broken)))).rejects.toBeInstanceOf(ReportError);
  });

  it('throws ReportError when a finding has an unknown severity or status, or no id', async () => {
    for (const patch of [{ severity: 'urgent' }, { status: 'closed' }, { id: 42 }]) {
      const broken = JSON.parse(JSON.stringify(minimal));
      Object.assign(broken.findings[0], patch);
      await expect(loadReport(fetchReturning(JSON.stringify(broken)))).rejects.toBeInstanceOf(ReportError);
    }
  });

  it('throws ReportError when a public finding has no title or body text', async () => {
    const broken = JSON.parse(JSON.stringify(minimal));
    delete broken.findings[0].body_md;
    await expect(loadReport(fetchReturning(JSON.stringify(broken)))).rejects.toBeInstanceOf(ReportError);
  });

  it('reduces a withheld finding to id, severity and status even when extra keys arrive', async () => {
    const report = await loadReport(fetchReturning(JSON.stringify(minimal)));
    const withheld = report.findings.find((f) => f.id === 'RS-002')!;
    expect(Object.keys(withheld).sort()).toEqual(['id', 'severity', 'status']);
    expect(withheld).toEqual({ id: 'RS-002', severity: 'critical', status: 'withheld' });
    expect(JSON.stringify(report)).not.toContain('SECRET');
    expect(JSON.stringify(report)).not.toContain('test_secret_name');
  });

  it('drops timeline events of withheld findings, so their dates never reach a page', async () => {
    const report = await loadReport(fetchReturning(JSON.stringify(minimal)));
    expect(report.timeline.some((e) => e.finding === 'RS-002')).toBe(false);
    expect(JSON.stringify(report)).not.toContain('2026-12-18');
    expect(report.timeline).toHaveLength(minimal.timeline.length - 1);
  });

  it('keeps public findings intact', async () => {
    const report = await loadReport(fetchReturning(JSON.stringify(minimal)));
    expect(report.findings.find((f) => f.id === 'RS-001')).toEqual(minimal.findings[0]);
  });
});
