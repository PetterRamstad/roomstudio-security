import { type ReactNode, useMemo } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import { REPO_URL, safeRepoUrl } from '../format';
import { ScrollRegion } from './ScrollRegion';

/*
 * Finding write-ups are Markdown. They render through react-markdown with no rehype-raw,
 * so any HTML in the text becomes plain text, never elements. react-markdown alone reads
 * CommonMark, which has no tables; the pipe tables the write-ups use are split out here and
 * drawn as real tables, with each cell rendered as inline Markdown.
 */

export interface MarkdownProps {
  source: string;
  /** Relative links resolve against this file in the public repository, e.g. "findings/RS-001.md". */
  repoPath: string;
  /** How many levels to push headings down, so "##" sits below the page's own h2. */
  headingShift?: number;
}

type Block = { kind: 'md'; text: string } | { kind: 'table'; header: string[]; rows: string[][] };

const ROW = /^\s*\|.*\|\s*$/;
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const FENCE = /^\s*(```|~~~)/;

function cells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

export function splitTables(source: string): Block[] {
  const lines = source.split('\n');
  const blocks: Block[] = [];
  let text: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (text.join('').trim()) blocks.push({ kind: 'md', text: text.join('\n') });
    text = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      if (fence === null) fence = fenceMatch[1]!;
      else if (fenceMatch[1] === fence) fence = null;
      text.push(line);
      continue;
    }
    const next = lines[i + 1];
    if (fence === null && ROW.test(line) && next !== undefined && SEPARATOR.test(next)) {
      flush();
      const header = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && ROW.test(lines[i]!)) rows.push(cells(lines[i++]!));
      i -= 1;
      blocks.push({ kind: 'table', header, rows });
      continue;
    }
    text.push(line);
  }
  flush();
  return blocks;
}

function urlTransformFor(repoPath: string) {
  const base = `${REPO_URL}/blob/main/${repoPath}`;
  return (url: string): string => {
    const safe = defaultUrlTransform(url);
    if (!safe || safe.startsWith('//')) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(safe)) return safe;
    // A relative link points at a file next to the finding: send it to the public repository.
    return safeRepoUrl(new URL(safe, base).href);
  };
}

const isExternal = (href: string | undefined) => !!href && /^https?:/i.test(href);

function Link({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} rel={isExternal(href) ? 'noopener noreferrer' : undefined}>
      {children}
    </a>
  );
}

function components(shift: number): Components {
  const heading = (level: number) => {
    const Tag = `h${Math.min(6, level + shift)}` as 'h2';
    return ({ children }: { children?: ReactNode }) => <Tag>{children}</Tag>;
  };
  return {
    a: ({ href, children }) => <Link href={href}>{children}</Link>,
    // Images would be a request to another site, which the CSP blocks: link to them instead.
    img: ({ src, alt }) => <Link href={typeof src === 'string' ? src : undefined}>{`Image: ${alt || 'untitled'}`}</Link>,
    h1: heading(1),
    h2: heading(2),
    h3: heading(3),
    h4: heading(4),
    h5: heading(5),
    h6: heading(6),
  };
}

const INLINE: Components = {
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
};

function Inline({ text, urlTransform }: { text: string; urlTransform: (url: string) => string }) {
  return (
    <ReactMarkdown
      allowedElements={['code', 'strong', 'em', 'a']}
      unwrapDisallowed
      components={INLINE}
      urlTransform={urlTransform}
    >
      {text}
    </ReactMarkdown>
  );
}

export function Markdown({ source, repoPath, headingShift = 0 }: MarkdownProps) {
  const urlTransform = useMemo(() => urlTransformFor(repoPath), [repoPath]);
  const comps = useMemo(() => components(headingShift), [headingShift]);
  const blocks = useMemo(() => splitTables(source), [source]);
  return (
    <div className="markdown">
      {blocks.map((block, i) =>
        block.kind === 'md' ? (
          <ReactMarkdown key={i} components={comps} urlTransform={urlTransform}>
            {block.text}
          </ReactMarkdown>
        ) : (
          <ScrollRegion key={i} label={`Table: ${block.header.join(', ')}`}>
            <table className="data-table">
              <caption className="visually-hidden">{block.header.join(', ')}</caption>
              <thead>
                <tr>
                  {block.header.map((h, j) => (
                    <th key={j} scope="col">
                      <Inline text={h} urlTransform={urlTransform} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {block.header.map((_, j) => (
                      <td key={j}>
                        <Inline text={row[j] ?? ''} urlTransform={urlTransform} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        ),
      )}
    </div>
  );
}
