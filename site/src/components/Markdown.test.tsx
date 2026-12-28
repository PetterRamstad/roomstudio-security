import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Markdown, splitTables } from './Markdown';

afterEach(cleanup);

describe('splitTables', () => {
  it('splits pipe tables out of the text and keeps the rest as Markdown', () => {
    const blocks = splitTables('Intro\n\n| A | B |\n|---|:-:|\n| 1 | x \\| y |\n\nOutro');
    expect(blocks).toEqual([
      { kind: 'md', text: 'Intro\n' },
      { kind: 'table', header: ['A', 'B'], rows: [['1', 'x | y']] },
      { kind: 'md', text: '\nOutro' },
    ]);
  });

  it('leaves pipes inside fenced code alone', () => {
    const md = '```\n| A | B |\n|---|---|\n```';
    expect(splitTables(md)).toEqual([{ kind: 'md', text: md }]);
  });
});

describe('Markdown', () => {
  it('turns images into links, so nothing is fetched from another site', () => {
    const { container } = render(<Markdown source="![diagram](https://example.com/a.png)" repoPath="findings/RS-001.md" />);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('link', { name: 'Image: diagram' }).getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('drops unsafe link protocols and shifts headings', () => {
    const { container } = render(
      <Markdown source={'## Title\n\n[x](javascript:alert(1))'} repoPath="findings/RS-001.md" headingShift={1} />,
    );
    expect(container.querySelector('h3')!.textContent).toBe('Title');
    expect(container.querySelector('a')).toBeNull();
    expect(container.innerHTML).not.toContain('javascript:');
  });

  it('keeps relative links inside the public repository', () => {
    render(<Markdown source="[up](../../../../../../other-repo)" repoPath="findings/RS-001.md" />);
    expect(screen.getByRole('link', { name: 'up' }).getAttribute('href')).toBe(
      'https://github.com/PetterRamstad/roomstudio-security/actions',
    );
  });
});
