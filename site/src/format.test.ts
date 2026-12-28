import { describe, expect, it } from 'vitest';
import { formatDay, formatUtc, repoUrl, safeRepoUrl } from './format';

describe('formatUtc', () => {
  it('formats an ISO timestamp as a readable UTC date and time', () => {
    expect(formatUtc('2026-12-20T14:05:09Z')).toBe('20 Dec 2026, 14:05 UTC');
    expect(formatUtc('2026-01-02T03:04:00Z')).toBe('2 Jan 2026, 03:04 UTC');
  });

  it('returns the input unchanged when it is not a date', () => {
    expect(formatUtc('not a date')).toBe('not a date');
  });
});

describe('formatDay', () => {
  it('formats a calendar date without shifting time zones', () => {
    expect(formatDay('2026-12-19')).toBe('19 Dec 2026');
  });

  it('returns the input unchanged when it is not a calendar date', () => {
    expect(formatDay('soon')).toBe('soon');
  });
});

describe('repo links', () => {
  it('builds links into the public security repository', () => {
    expect(repoUrl('blob/main/SECURITY.md')).toBe(
      'https://github.com/PetterRamstad/roomstudio-security/blob/main/SECURITY.md',
    );
  });

  it('keeps links into the repository and replaces anything else with the actions page', () => {
    const ok = 'https://github.com/PetterRamstad/roomstudio-security/tree/main/threat-model';
    expect(safeRepoUrl(ok)).toBe(ok);
    for (const bad of [
      'https://evil.example/phish',
      'javascript:alert(1)',
      'https://github.com/PetterRamstad/roomstudio-security.evil.example/x',
      'https://github.com/PetterRamstad/roomstudio-securityX',
      'https://github.com/PetterRamstad/roomstudio-security/../other-repo',
      'http://github.com/PetterRamstad/roomstudio-security/actions',
    ]) {
      expect(safeRepoUrl(bad)).toBe('https://github.com/PetterRamstad/roomstudio-security/actions');
    }
  });
});
