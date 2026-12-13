// Rendering performance on this machine: frame times, long tasks and bytes for each room, with the GPU.
//   node scripts/perf.mjs [path ...]   (SHOT_BASE, default http://localhost:4173 = npm run preview)
// Opens each page at 1440x900, waits for it to settle, then records 6 s of requestAnimationFrame intervals while the
// page scrolls slowly through its first three screens. Prints a table; nothing is uploaded.
import { chromium } from '@playwright/test';
import { chromiumLaunchOptions } from './browser.mjs';

const base = process.env.SHOT_BASE || 'http://localhost:4173';
const fix = (p) => p.replace(/^[A-Za-z]:[\\/].*?[\\/]Git(?=[\\/])/, '').replace(/\\/g, '/') || '/';
const paths = process.argv.slice(2).map(fix);
const PAGES = paths.length
  ? paths
  : ['/', '/story', '/atlas', '/civilizations', '/civilizations/control', '/universes', '/bovi', '/people', '/people/experiment/r3-p0011', '/findings', '/methodology', '/architecture', '/voices', '/reproduce', '/beyond', '/archive', '/about'];

// hardware GPU where the platform offers it (d3d11 on Windows); headless Chromium otherwise falls back to software
const browser = await chromium.launch({ ...chromiumLaunchOptions(), args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const rows = [];
for (const path of PAGES) {
  const page = await ctx.newPage();
  let bytes = 0;
  page.on('response', async (r) => {
    const len = Number(r.headers()['content-length'] ?? 0);
    if (len) bytes += len;
    else
      try {
        bytes += (await r.body()).length;
      } catch {
        /* streamed or aborted */
      }
  });
  const t0 = Date.now();
  await page.goto(base + path, { waitUntil: 'networkidle' });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async () => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a';
    const long = [];
    const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
    try {
      po.observe({ type: 'longtask', buffered: false });
    } catch {
      /* unsupported */
    }
    const frames = [];
    let last = performance.now();
    const end = last + 6000;
    const h = Math.min(document.documentElement.scrollHeight - innerHeight, innerHeight * 3);
    await new Promise((done) => {
      const tick = (now) => {
        frames.push(now - last);
        last = now;
        const k = 1 - (end - now) / 6000;
        window.scrollTo(0, Math.max(0, h * k));
        if (now < end) requestAnimationFrame(tick);
        else done();
      };
      requestAnimationFrame(tick);
    });
    po.disconnect();
    frames.shift();
    frames.sort((a, b) => a - b);
    const q = (p) => frames[Math.min(frames.length - 1, Math.floor(frames.length * p))] ?? 0;
    const mem = performance.memory?.usedJSHeapSize ?? 0;
    return { renderer, n: frames.length, p50: q(0.5), p95: q(0.95), worst: frames.at(-1) ?? 0, longTasks: long.length, longMs: long.reduce((a, b) => a + b, 0), heapMB: mem / 1048576 };
  });
  rows.push({ path, loadMs, MB: +(bytes / 1048576).toFixed(2), fps: +(1000 / r.p50).toFixed(0), p95ms: +r.p95.toFixed(1), worstMs: +r.worst.toFixed(0), longTasks: r.longTasks, longMs: Math.round(r.longMs), heapMB: +r.heapMB.toFixed(0), renderer: r.renderer.slice(0, 40) });
  await page.close();
}
await browser.close();
console.table(rows);
