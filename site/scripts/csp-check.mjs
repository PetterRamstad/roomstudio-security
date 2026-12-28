// Finds markup in a built HTML page that the site's Content-Security-Policy would block, or
// that would load something from another server. Used by check-dist.mjs, tested by
// check-dist.test.mjs.
//
// A small tolerant tokenizer, not one big regular expression: it walks the opening tags and
// reads their attributes, so it does not depend on how an end tag is spelled. Elements whose
// content the HTML parser reads as text (script, style, title, textarea and the like) are
// skipped to the next "</name" in any case, followed by whitespace, "/" or ">" (as the parser
// ends them), or to the end of the file, so markup or a comment opener inside them hides
// nothing. A <noscript> is checked both ways: as text, as a browser running scripts reads it,
// and as markup.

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
// URL schemes that run code or smuggle a document in. The built page needs none of them.
// Browsers drop tabs and newlines anywhere in a URL, and leading C0 controls and spaces.
const UNSAFE_SCHEME = /^(javascript|vbscript|data):/i;
const unsafeScheme = (value) =>
  UNSAFE_SCHEME.exec(value.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, ''))?.[1].toLowerCase();
const URL_FUNCTION = /url\(\s*(['"]?)([^'")\s]*)\1\s*\)/gi;
// Elements whose content is text, never markup, to the parser (RAWTEXT, RCDATA, script data).
const TEXT_ELEMENTS = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes']);

/** Every URL an attribute value can make the browser load or follow. */
function urlsIn(tag, name, value) {
  const urls = [];
  if (name === 'srcset' || name === 'imagesrcset') {
    for (const candidate of value.split(',')) {
      const url = candidate.trim().split(/\s+/)[0];
      if (url) urls.push(url);
    }
  } else {
    urls.push(value);
  }
  for (const m of value.matchAll(URL_FUNCTION)) urls.push(m[2]);
  if (tag.name === 'meta' && name === 'content') {
    // Only a refresh target is a URL; the CSP and other meta content are data.
    const equiv = tag.attrs.find((a) => a.name === 'http-equiv')?.value.trim().toLowerCase();
    const target = /\burl\s*=\s*['"]?([^'"\s]+)/i.exec(value);
    return equiv === 'refresh' && target ? [target[1]] : [];
  }
  return urls;
}
// Namespace URIs are identifiers, never fetched.
const NAMESPACE_ATTR = /^xmlns(?::|$)/;

/** Returns a list of problems; an empty list means the page is clean. */
export function cspProblems(html) {
  const problems = new Set();
  scan(html, problems);
  return [...problems];
}

function scan(html, problems) {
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
      if (NAMESPACE_ATTR.test(name)) continue; // namespace URIs are identifiers
      const scheme = tag.name === 'meta' && name === 'content' ? undefined : unsafeScheme(value);
      if (scheme) problems.add(`${scheme}: URL`);
      if (urlsIn(tag, name, value).some((url) => EXTERNAL.test(url))) problems.add('absolute external URL');
    }

    if (tag.name === 'script') {
      const src = tag.attrs.find((a) => a.name === 'src');
      if (!src || !src.value.trim()) problems.add('<script> without src');
      const end = rawTextEnd(html, i, 'script');
      if (html.slice(i, end).trim()) problems.add('inline <script> content');
      i = end;
    } else if (tag.name === 'plaintext') {
      return; // everything after it is text
    } else if (TEXT_ELEMENTS.has(tag.name)) {
      if (tag.name === 'style') problems.add('<style> block');
      i = rawTextEnd(html, i, tag.name);
    } else if (tag.name === 'noscript') {
      // Check the content as markup, then carry on after </noscript as a browser running
      // scripts does, so both readings are covered.
      const end = rawTextEnd(html, i, 'noscript');
      scan(html.slice(i, end), problems);
      i = end;
    }
  }
}
