// Run by Vitest (see vite.config.ts). Cases from the CodeQL "bad HTML filtering regexp" alert:
// the checker must not depend on matching an exact </script> end tag.
import { describe, expect, it } from 'vitest';
import { cspProblems } from './csp-check.mjs';

const page = (head, body = '<div id="root"></div>') =>
  `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>t</title>${head}</head><body>${body}</body></html>`;
const ok = '<script type="module" crossorigin src="/roomstudio-security/assets/index.js"></script>';

describe('cspProblems', () => {
  it('accepts the shape Vite builds: an external module script and a stylesheet link', () => {
    expect(cspProblems(page(`${ok}<link rel="stylesheet" href="/roomstudio-security/assets/index.css">`))).toEqual([]);
  });

  it('accepts a CSP meta tag, whose content is not a URL to load', () => {
    const meta = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:" />`;
    expect(cspProblems(page(meta + ok))).toEqual([]);
  });

  it.each([
    ['an end tag with a space', '<script>alert(1)</script >'],
    ['an upper-case end tag', '<SCRIPT>alert(1)</SCRIPT>'],
    ['an end tag with junk before >', '<script>alert(1)</script foo>'],
    ['a script that never ends', '<script>alert(1)'],
    ['an inline body', '<script type="module">import "./x.js";</script>'],
  ])('rejects inline script text: %s', (_name, html) => {
    expect(cspProblems(page(html))).toContain('inline <script> content');
  });

  it('accepts a src attribute after a newline, and an end tag with a space', () => {
    expect(cspProblems(page('<script\n  type="module"\n  src="/roomstudio-security/a.js"></script >'))).toEqual([]);
  });

  it('rejects a script without src, even an empty one', () => {
    expect(cspProblems(page('<script></script>'))).toContain('<script> without src');
    expect(cspProblems(page('<script data-src="/a.js"></script>'))).toContain('<script> without src');
  });

  it.each([
    ['onload=', '<body onload="go()">'],
    ['ONCLICK =', '<div ONCLICK = "go()"></div>'],
    ['unquoted onerror', '<img src=/a.png onerror=go()>'],
  ])('rejects an inline event handler: %s', (_name, body) => {
    expect(cspProblems(page(ok, body))).toContain('inline event handler');
  });

  it('rejects a style element in any case, and a style attribute', () => {
    expect(cspProblems(page(ok + '<style>body{}</style>'))).toContain('<style> block');
    expect(cspProblems(page(ok + '<STYLE >body{}</STYLE >'))).toContain('<style> block');
    expect(cspProblems(page(ok, '<div STYLE="color:red"></div>'))).toContain('inline style attribute');
  });

  it('rejects an external URL in any attribute, including protocol-relative ones', () => {
    expect(cspProblems(page('<script src="https://cdn.example/a.js"></script>'))).toContain('absolute external URL');
    expect(cspProblems(page(ok + '<link rel="stylesheet" href="//fonts.example/a.css">'))).toContain('absolute external URL');
  });

  it('ignores markup inside comments, ending them where the HTML parser does', () => {
    expect(cspProblems(page(ok + '<!-- <script>alert(1)</script> -->'))).toEqual([]);
    expect(cspProblems(page(ok + '<!-- x --!><script>alert(1)</script>'))).toContain('inline <script> content');
    expect(cspProblems(page(ok + '<!--><script>alert(1)</script>'))).toContain('inline <script> content');
  });
});
