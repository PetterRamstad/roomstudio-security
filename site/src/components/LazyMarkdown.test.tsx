import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LazyMarkdown } from './LazyMarkdown';

afterEach(cleanup);

describe('LazyMarkdown', () => {
  it('shows a busy placeholder, then the rendered markdown once its chunk has loaded', async () => {
    const { container } = render(<LazyMarkdown source="Some **bold** text" repoPath="findings/RS-001.md" />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect((await screen.findByText('bold')).tagName).toBe('STRONG');
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });
});
