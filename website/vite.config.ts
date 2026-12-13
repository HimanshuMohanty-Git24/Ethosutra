/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The public URL base is configurable for static hosting under a sub-path (e.g. GitHub Pages):
//   ETHOSUTRA_BASE=/ethosutra/ npm run build
// No domain is hard-coded anywhere; canonical URLs are emitted only when ETHOSUTRA_SITE_URL is set.
const base = process.env.ETHOSUTRA_BASE ?? '/';

// The page code reads public URLs from VITE_-prefixed variables; accept the ETHOSUTRA_ names used by the build scripts.
process.env.VITE_ETHOSUTRA_SITE_URL ??= process.env.ETHOSUTRA_SITE_URL ?? '';
process.env.VITE_ETHOSUTRA_REPO_URL ??= process.env.ETHOSUTRA_REPO_URL ?? '';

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
