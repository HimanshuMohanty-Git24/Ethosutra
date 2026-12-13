import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The built dashboard is served by the Python service (`ethosutra live`) from src/ethosutra/live/static.
// During development `npm run dev` proxies the JSON/SSE API to a running `ethosutra live` on port 8765.
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "../src/ethosutra/live/static",
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 800,
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8765" },
  },
});
