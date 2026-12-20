// Fails if the built index.html contains inline script text or any inline handler/style,
// which the Content-Security-Policy would block. Run after `npm run build`.
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const problems = [];
for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (m[2]?.trim()) problems.push('inline <script> content');
  if (!/\bsrc=/.test(m[1] ?? '')) problems.push('<script> without src');
}
if (/<style\b/i.test(html)) problems.push('<style> block');
if (/\son[a-z]+\s*=/i.test(html)) problems.push('inline event handler');
if (/\sstyle\s*=/i.test(html)) problems.push('inline style attribute');
if (/https?:\/\/(?!www\.w3\.org)/i.test(html.replace(/<meta[^>]*>/gi, ''))) problems.push('absolute external URL');
if (problems.length) {
  console.error('dist/index.html violates the CSP rules:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log('dist/index.html: no inline scripts, styles, handlers or external URLs.');
