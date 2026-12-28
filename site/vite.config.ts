import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The dashboard is served from GitHub Pages under /roomstudio-security/.
export default defineConfig({
  base: '/roomstudio-security/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    // Hashed asset names for long caching; the polyfill is an inline script, which the CSP forbids.
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    // three.js is about 530 kB minified (130 kB gzip). It is a lazy chunk loaded after first paint.
    chunkSizeWarningLimit: 600,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'],
    // Playwright owns e2e/; Vitest must never pick those files up.
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
  },
});
