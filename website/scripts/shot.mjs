// Local inspection helper: node scripts/shot.mjs <url-path> <out.png> [width] [height] [scrollY|#selector] [waitMs]
import { chromium } from '@playwright/test';
import { chromiumLaunchOptions } from './browser.mjs';

const [, , rawPath = '/', out = 'shot.png', w = '1440', h = '900', scroll = '0', wait = '2500'] = process.argv;
// Git Bash on Windows rewrites a leading /path argument into C:/Program Files/Git/path: undo that.
const path = rawPath.replace(/^[A-Za-z]:[\\/].*?[\\/]Git(?=[\\/])/, '').replace(/\\/g, '/') || '/';
const base = process.env.SHOT_BASE || 'http://localhost:5173';
// SHOT_GPU=1 renders with this machine's GPU (as a visitor would); the default software renderer is slow but stable
const gpuArgs = process.env.SHOT_GPU ? ['--use-angle=d3d11', '--enable-gpu-rasterization'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ ...chromiumLaunchOptions(), args: [...gpuArgs, '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
const errors = [];
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(base + path, { waitUntil: 'networkidle' });
if (scroll.startsWith('#') || scroll.startsWith('.')) await page.locator(scroll).first().scrollIntoViewIfNeeded();
else if (Number(scroll)) {
  // scroll in steps so scroll-linked state updates the way a reader would trigger it
  const target = Number(scroll);
  for (let y = 0; y <= target; y += 400) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(40);
  }
  await page.evaluate((yy) => window.scrollTo(0, yy), target);
}
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
console.log(errors.length ? errors.slice(0, 15).join('\n') : 'no console errors');
await browser.close();
