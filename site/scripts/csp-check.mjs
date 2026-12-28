// Finds markup in a built HTML page that the site's Content-Security-Policy would block, or
// that would load something from another server. Used by check-dist.mjs, tested by
// check-dist.test.mjs.
//
// A small tolerant tokenizer, not one big regular expression: it walks the opening tags and
// reads their attributes, so it does not depend on how an end tag is spelled. A <script>'s
// text runs to the next "</script" in any case, followed by whitespace, "/" or ">" (as the
// HTML parser ends it), or to the end of the file.

const NAME = /[A-Za-z][^\s/>]*/y;
const SPACE = /[\s/]*/y;
const ATTR_NAME = /[^\s/>="'<][^\s/>=]*/y;
const AFTER_NAME = /\s*=\s*/y;
const VALUE = /"([^"]*)"|'([^']*)'|([^\s>]+)/y;

/** Reads one opening tag starting at `<`; returns its name, attributes and end, or null. */
function readTag(html, start) {
  NAME.lastIndex = start + 1;
  const name = NAME.exec(html);
  if (!name) return null;
  const attrs = [];
  let i = NAME.lastIndex;
  for (;;) {
    SPACE.lastIndex = i;
    SPACE.exec(html);
    i = SPACE.lastIndex;
    if (i >= html.length) return { name: name[0].toLowerCase(), attrs, end: html.length };
    if (html[i] === '>') return { name: name[0].toLowerCase(), attrs, end: i + 1 };
    ATTR_NAME.lastIndex = i;
    const attr = ATTR_NAME.exec(html);
    if (!attr) {
      i += 1; // a stray character: skip it rather than give up
      continue;
    }
    i = ATTR_NAME.lastIndex;
    let value = '';
    AFTER_NAME.lastIndex = i;
    if (AFTER_NAME.exec(html)) {
      VALUE.lastIndex = AFTER_NAME.lastIndex;
      const v = VALUE.exec(html);
      if (v) {
        value = v[1] ?? v[2] ?? v[3] ?? '';
        i = VALUE.lastIndex;
      } else {
        i = AFTER_NAME.lastIndex;
      }
    }
    attrs.push({ name: attr[0].toLowerCase(), value });
  }
}

/** Index just past the raw text of a <script> or <style> element that starts at `from`. */
function rawTextEnd(html, from, tag) {
  const close = new RegExp(`</${tag}(?=[\\s/>]|$)`, 'gi');
  close.lastIndex = from;
  const m = close.exec(html);
  return m ? m.index : html.length;
}

/** Index just past a comment that starts at `start`, ended as the HTML parser ends it. */
function commentEnd(html, start) {
  // "<!-->" and "<!--->" are complete (empty) comments; otherwise "-->" or "--!>" ends one.
  if (html.startsWith('<!-->', start)) return start + 5;
  if (html.startsWith('<!--->', start)) return start + 6;
  const ends = ['-->', '--!>']
    .map((close) => {
      const at = html.indexOf(close, start + 4);
      return at === -1 ? Infinity : at + close.length;
    });
  const end = Math.min(...ends);
  return end === Infinity ? html.length : end;
}

const EXTERNAL = /^\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i;
// Namespace URIs are identifiers, never fetched.
const NAMESPACE_ATTR = /^xmlns(?::|$)/;

/** Returns a list of problems; an empty list means the page is clean. */
export function cspProblems(html) {
  const problems = new Set();
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    if (html.startsWith('<!--', lt)) {
      i = commentEnd(html, lt);
      continue;
    }
    if (html[lt + 1] === '/' || html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt);
      i = end === -1 ? html.length : end + 1;
      continue;
    }
    const tag = readTag(html, lt);
    if (!tag) {
      i = lt + 1;
      continue;
    }
    i = tag.end;

    for (const { name, value } of tag.attrs) {
      if (name.startsWith('on')) problems.add('inline event handler');
      if (name === 'style') problems.add('inline style attribute');
      // A meta tag's content is data (the CSP itself), not a URL the page loads.
      if (tag.name === 'meta' && name === 'content') continue;
      if (!NAMESPACE_ATTR.test(name) && EXTERNAL.test(value)) problems.add('absolute external URL');
    }

    if (tag.name === 'style') {
      problems.add('<style> block');
      i = rawTextEnd(html, i, 'style');
    } else if (tag.name === 'script') {
      const src = tag.attrs.find((a) => a.name === 'src');
      if (!src || !src.value.trim()) problems.add('<script> without src');
      const end = rawTextEnd(html, i, 'script');
      if (html.slice(i, end).trim()) problems.add('inline <script> content');
      i = end;
    }
  }
  return [...problems];
}
