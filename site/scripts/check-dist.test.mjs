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
  it.each([
    ['a plain link', '<a href="javascript:alert(1)">x</a>'],
    ['upper case with leading space', '<a href=" JAVASCRIPT:alert(1)">x</a>'],
    ['a leading control character', '<a href="\u0001javascript:alert(1)">x</a>'],
    ['a tab inside the scheme', '<a href="java\tscript:alert(1)">x</a>'],
    ['an iframe src', '<iframe src="javascript:alert(1)"></iframe>'],
    ['unquoted on a form action', '<form action=javascript:alert(1)></form>'],
  ])('rejects a javascript: URL: %s', (_name, body) => {
    expect(cspProblems(page(ok, body))).toContain('javascript: URL');
  });

  it('rejects vbscript: and data: URLs too, which the built page never needs', () => {
    expect(cspProblems(page(ok, '<a href="VBScript:msgbox(1)">x</a>'))).toContain('vbscript: URL');
    expect(cspProblems(page(ok, '<iframe src="data:text/html,<script>alert(1)</script>"></iframe>'))).toContain(
      'data: URL',
    );
  });

  it('does not mistake text that mentions javascript: for a URL', () => {
    expect(cspProblems(page(ok, '<p title="Avoid javascript: links">javascript:alert(1)</p>'))).toEqual([]);
  });

  it.each([
    ['title', '<title><!--</title><script>alert(1)</script>'],
    ['textarea', '<textarea><!--</textarea><script>alert(1)</script>'],
    ['TITLE in upper case', '<TITLE><!--</TITLE ><script>alert(1)</script>'],
  ])('treats %s as text, so a comment opener inside it hides nothing', (_name, html) => {
    expect(cspProblems(page(html))).toContain('inline <script> content');
  });

  it('does not read markup inside title or textarea as tags', () => {
    expect(cspProblems(page(ok, '<textarea><script>not a script</script></textarea>'))).toEqual([]);
  });

  it('checks a noscript block both as text and as markup', () => {
    expect(cspProblems(page(ok, '<noscript><!--</noscript><script>alert(1)</script>'))).toContain(
      'inline <script> content',
    );
    expect(cspProblems(page(ok, '<noscript><img src="https://evil.example/p.png"></noscript>'))).toContain(
      'absolute external URL',
    );
  });

  it('checks every URL in a srcset, not only the first', () => {
    expect(cspProblems(page(ok, '<img src="/a.png" srcset="/a.png 1x, https://evil.example/b.png 2x">'))).toContain(
      'absolute external URL',
    );
    expect(cspProblems(page(ok, '<img src="/a.png" srcset="/a.png 1x,//evil.example/b.png 2x">'))).toContain(
      'absolute external URL',
    );
    expect(cspProblems(page(ok, '<img src="/a.png" srcset="/a.png 1x, /b.png 2x" alt="">'))).toEqual([]);
  });

  it('checks url() values inside attributes for external URLs', () => {
    const problems = cspProblems(page(ok, '<div style="background: url( \'https://evil.example/x.png\' )"></div>'));
    expect(problems).toContain('inline style attribute');
    expect(problems).toContain('absolute external URL');
    expect(cspProblems(page(ok, '<svg><rect fill="url(//evil.example/g.svg#a)"/></svg>'))).toContain(
      'absolute external URL',
    );
    expect(cspProblems(page(ok, '<svg><rect fill="url(#local)"/></svg>'))).toEqual([]);
  });

  it('checks the target of a meta refresh', () => {
    expect(cspProblems(page('<meta http-equiv="refresh" content="0; url=https://evil.example/">' + ok))).toContain(
      'absolute external URL',
    );
  });
});
