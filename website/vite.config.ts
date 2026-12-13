/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// The public URL base is configurable for static hosting under a sub-path (e.g. GitHub Pages):
//   ETHOSUTRA_BASE=/ethosutra/ npm run build
// The public addresses come from ETHOSUTRA_SITE_URL / ETHOSUTRA_REPO_URL, else from site.url / site.repository in
// src/lib/site-meta.json (empty until known); canonical URLs and repository links appear only once one is set.
const base = process.env.ETHOSUTRA_BASE ?? '/';

// The page code reads public URLs from VITE_-prefixed variables; accept the ETHOSUTRA_ names used by the build scripts.
const meta = JSON.parse(readFileSync(new URL('./src/lib/site-meta.json', import.meta.url), 'utf8')) as { site: { url?: string; repository?: string } };
process.env.VITE_ETHOSUTRA_SITE_URL ||= process.env.ETHOSUTRA_SITE_URL || meta.site.url || '';
process.env.VITE_ETHOSUTRA_REPO_URL ||= process.env.ETHOSUTRA_REPO_URL || meta.site.repository || '';
// Cloudflare Web Analytics token for the published site (src/lib/analytics.ts); given at build time, never committed.
process.env.VITE_ETHOSUTRA_ANALYTICS_TOKEN ||= process.env.ETHOSUTRA_ANALYTICS_TOKEN || '';

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Split by package path only, so shared dependencies (React's scheduler, for example) stay out of the 3D
        // chunks and pages without a 3D world never download three.js.
        manualChunks(id) {
          if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) return 'react';
          if (!id.includes('node_modules')) return undefined;
          // React and the router get their own chunk first: Rollup otherwise pulls a manual chunk's dependencies
          // (React among them) into it, and every page would then load the 3D chunks.
          if (/node_modules[\\/](react|react-dom|react-router|scheduler|cookie|set-cookie-parser)[\\/]/.test(id)) return 'react';
          if (/node_modules[\\/]three[\\/]/.test(id)) return 'three';
          if (/node_modules[\\/]@react-three[\\/]/.test(id)) return 'r3f';
          if (/node_modules[\\/]d3-/.test(id)) return 'd3';
          return undefined;
        },
      },
    },
  },
  server: { port: 5173, strictPort: false },
  preview: { port: 4173 },
  // unit tests only; the browser tests in tests/e2e run under Playwright
  test: { include: ['src/**/*.test.ts'] },
});
