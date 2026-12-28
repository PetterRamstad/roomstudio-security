import { describe, expect, it } from 'vitest';
import { parseHash } from './router';

describe('parseHash', () => {
  it.each([
    ['', 'overview'],
    ['#', 'overview'],
    ['#/', 'overview'],
    ['#/findings', 'findings'],
    ['#/pipeline', 'pipeline'],
    ['#/threat-model', 'threat-model'],
    ['#/current-threats', 'current-threats'],
    ['#/methodology', 'methodology'],
  ])('maps %j to page %s', (hash, page) => {
    expect(parseHash(hash)).toEqual({ page, params: {} });
  });

  it('maps a finding id to the detail page', () => {
    expect(parseHash('#/findings/RS-001')).toEqual({ page: 'finding', params: { id: 'RS-001' } });
  });

  it('ignores a trailing slash', () => {
    expect(parseHash('#/findings/')).toEqual({ page: 'findings', params: {} });
  });

  it('rejects ids that are not shaped like RS-123', () => {
    expect(parseHash('#/findings/<script>').page).toBe('not-found');
    expect(parseHash('#/findings/RS-001/extra').page).toBe('not-found');
  });

  it('returns not-found for unknown routes', () => {
    expect(parseHash('#/nope')).toEqual({ page: 'not-found', params: {} });
  });
});
