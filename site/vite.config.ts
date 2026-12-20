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
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
