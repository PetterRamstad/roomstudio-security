// Fails if the built index.html contains inline script text or any inline handler/style,
// which the Content-Security-Policy would block, or a URL on another server. Run after
// `npm run build`. The checks live in csp-check.mjs, with tests in check-dist.test.mjs.
import { readFileSync } from 'node:fs';
import { cspProblems } from './csp-check.mjs';

const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const problems = cspProblems(html);
if (problems.length) {
  console.error('dist/index.html violates the CSP rules:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log('dist/index.html: no inline scripts, styles, handlers or external URLs.');
