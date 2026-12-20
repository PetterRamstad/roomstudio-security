import { describe, expect, it } from 'vitest';
import { loadReport, ReportError } from './data';

const minimal = { schema: 1, generated: { at: '2026-12-20T00:00:00Z', repo_commit: 'abc1234', roomstudio_commit: null } };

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
});
