// Screenshot gallery of every room at phone, desktop, large-monitor and television sizes, from a running server (default: npm run preview on :4173).
//   node scripts/screenshots.mjs [outDir] [name ...]   SHOT_BASE=http://localhost:5173 to use the dev server
// Writes PNGs, manifest.json and an index.html gallery into outDir (default: screenshots/). Names (e.g. home atlas)
// re-capture only the matching entries and keep the rest. Nothing is uploaded.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { chromiumLaunchOptions } from './browser.mjs';

const out = process.argv[2] ?? 'screenshots';
const only = process.argv.slice(3);
const wanted = ([file]) => only.length === 0 || only.some((o) => file === o || file.startsWith(`${o}-`));
const base = process.env.SHOT_BASE || 'http://localhost:4173';
mkdirSync(out, { recursive: true });

// [file, caption, path, targets...]; a target is a scroll position in px or a CSS selector
const DESKTOP = [
  ['home', 'Home — the opening', '/', 0, 2700, 3600, 6200, 9400],
  ['story', 'The Century', '/story', 0, '#beliefs', '#life', '#hardship', '#writing', '#contact', '#butterfly', '#intelligence', '#learned'],
  ['atlas', 'World Atlas — the experiment, year 1', '/atlas'],
  ['atlas-contact', 'World Atlas — the contact branch, year 84', '/atlas?run=contact&m=1000'],
  ['atlas-known', 'World Atlas — known land, local twin, year 100', '/atlas?run=local-twin&m=1199&layer=known'],
  ['atlas-flat', 'World Atlas — flat map, fertility', '/atlas?run=experiment&m=600&layer=fertility&view=flat'],
  ['civilizations', 'Six Peoples', '/civilizations', 0, 1300],
  ['civilization-control', 'A people — r3, the control curriculum', '/civilizations/control', 0, '#reading-title', '#pop-title', '#life-title', '#stories-title'],
  ['universes', 'Parallel Universes', '/universes', 0, '#w-title', '#tl-title', '#end-title', '#cog-title'],
  ['bovi', 'The Butterfly Effect — Bovi', '/bovi', 0, '#lives-title', '#reading-title', '#d120-title', '#gen-title'],
  ['people', 'Hall of Individuals', '/people', 0, 1000],
  ['person-bovi', 'A life — Bovi (r3-p0011)', '/people/experiment/r3-p0011', 0, 1400],
  ['findings', 'Findings', '/findings', 0, '#a', '#b', '#c', '#d', '#e', '#f', '#unsupported'],
  ['methodology', 'Method & Integrity', '/methodology', 0, '#worlds', '#gates', '#contrasts', '#limitations'],
  ['architecture', 'Architecture', '/architecture', 0, '#map', '#situation', '#levels', '#record'],
  ['voices', 'The Voices', '/voices', 0, 1000, 2100, 3200, 4300],
  ['reproduce', 'Reproduction Laboratory', '/reproduce', 0, '#paths', '#harness', '#config', '#quickstart'],
  ['beyond', 'Beyond the World', '/beyond', 0, 1100, 2300, 3500, 4700, 5900, 7100],
  ['archive', 'Research Archive', '/archive', 0, '#documents', '#datasets', '#citation'],
  ['about', 'About', '/about', 0, 1300],
  ['not-found', 'Not in the archive (404)', '/no-such-room'],
];
const MOBILE = [
  ['m-home', 'Home (mobile)', '/', 0, 3600],
  ['m-story', 'The Century (mobile)', '/story', '#hardship'],
  ['m-atlas', 'World Atlas (mobile)', '/atlas?run=contact&m=1000'],
  ['m-bovi', 'Bovi (mobile)', '/bovi', 0],
  ['m-people', 'Hall of Individuals (mobile)', '/people', 0],
  ['m-findings', 'Findings (mobile)', '/findings', '#d'],
  ['m-reproduce', 'Reproduction Laboratory (mobile)', '/reproduce', '#config'],
  ['m-universes', 'Parallel Universes (mobile)', '/universes', 0],
  ['m-voices', 'The Voices (mobile)', '/voices', 0],
  ['m-beyond', 'Beyond the World (mobile)', '/beyond', 0, 1600],
];
// large monitors and televisions: the rem system scales above 1680px wide
const WIDE = [
  ['w-home', 'Home (2560 × 1440)', '/'],
  ['w-universes', 'Parallel Universes (2560 × 1440)', '/universes'],
  ['w-bovi', 'Bovi (2560 × 1440)', '/bovi'],
  ['w-architecture', 'Architecture (2560 × 1440)', '/architecture'],
];
const TV = [
  ['tv-home', 'Home (3840 × 2160)', '/'],
  ['tv-atlas', 'World Atlas (3840 × 2160)', '/atlas?run=contact&m=1000'],
  ['tv-findings', 'Findings (3840 × 2160)', '/findings'],
  ['tv-beyond', 'Beyond the World (3840 × 2160)', '/beyond'],
];

// SHOT_GPU=1 renders with this machine's GPU, as a visitor would see it; the default software renderer is slower
const gpuArgs = process.env.SHOT_GPU ? ['--use-angle=d3d11', '--enable-gpu-rasterization'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ ...chromiumLaunchOptions(), args: [...gpuArgs, '--ignore-gpu-blocklist'] });
const shots = [];

async function capture(ctx, [file, caption, path, ...targets], group) {
  const page = await ctx.newPage();
  await page.goto(base + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  if (targets.length === 0) targets = [0];
  // mount lazy sections the way a reader would, then return to the top
  if (targets.some((t) => t !== 0)) {
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 500) {
      await page.evaluate((yy) => window.scrollTo(0, yy), y);
      await page.waitForTimeout(50);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(600);
  }
  let current = 0;
  for (const [i, t] of targets.entries()) {
    let y = typeof t === 'number' ? t : await page.locator(t).first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY - 80);
    y = Math.max(0, Math.round(y));
    // step towards the target so scroll-linked scenes update as they would for a reader
    const step = y > current ? 300 : -300;
    for (let yy = current; step > 0 ? yy < y : yy > y; yy += step) {
      await page.evaluate((v) => window.scrollTo(0, v), yy);
      await page.waitForTimeout(30);
    }
    await page.evaluate((v) => window.scrollTo(0, v), y);
    current = y;
    await page.waitForTimeout(1800);
    const name = `${file}${targets.length > 1 ? `-${String(i + 1).padStart(2, '0')}` : ''}.png`;
    await page.screenshot({ path: join(out, name) });
    const label = typeof t === 'string' ? t.replace(/^#/, '').replace(/-title$/, '') : '';
    shots.push({ name, caption: label && i > 0 ? `${caption} · ${label}` : caption, group, mobile: group === 'mobile' });
    console.log(name);
  }
  await page.close();
}

// the home page plays a short opening once per visit: show it in one dedicated shot, and skip it everywhere else
const skipOpening = (ctx) => ctx.addInitScript(() => sessionStorage.setItem('ethosutra-intro-seen', '1'));
if (wanted(['home-opening'])) {
  const first = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await capture(first, ['home-opening', 'Home — the opening title', '/'], 'desktop');
  await first.close();
}
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await skipOpening(desktop);
for (const s of DESKTOP.filter(wanted)) await capture(desktop, s, 'desktop');
await desktop.close();
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await skipOpening(phone);
for (const s of MOBILE.filter(wanted)) await capture(phone, s, 'mobile');
await phone.close();
for (const [list, width, height, group] of [[WIDE, 2560, 1440, 'wide'], [TV, 3840, 2160, 'tv']]) {
  if (!list.some(wanted)) continue;
  const big = await browser.newContext({ viewport: { width, height } });
  await skipOpening(big);
  for (const s of list.filter(wanted)) await capture(big, s, group);
  await big.close();
}
await browser.close();

// merge with an earlier run, keeping the order of DESKTOP and MOBILE
const manifestPath = join(out, 'manifest.json');
const previous = only.length && existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : [];
const order = ['home-opening', ...[...DESKTOP, ...MOBILE, ...WIDE, ...TV].map(([f]) => f)];
const key = (n) => order.findIndex((f) => n === `${f}.png` || n.startsWith(`${f}-`));
const fresh = new Set(shots.map((s) => s.name));
const prefixes = new Set(shots.map((s) => order[key(s.name)]));
const merged = [...previous.filter((s) => !fresh.has(s.name) && !prefixes.has(order[key(s.name)])), ...shots].sort((a, b) => key(a.name) - key(b.name) || a.name.localeCompare(b.name));
shots.length = 0;
shots.push(...merged);
writeFileSync(manifestPath, JSON.stringify(shots, null, 1));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const group = (s) => s.group ?? (s.mobile ? 'mobile' : 'desktop');
const fig = (s) => `<figure class="${s.mobile ? 'm' : ''}"><a href="${s.name}"><img src="${s.name}" loading="lazy" alt="${esc(s.caption)}"></a><figcaption>${esc(s.caption)}</figcaption></figure>`;
writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>Ethosutra — screenshots</title>
<style>body{margin:0;padding:2rem;background:#101411;color:#f1ebdd;font:15px/1.5 system-ui,sans-serif}h1{font-weight:400;margin:0 0 .3rem}p{color:#b4baae;margin:0 0 2rem}h2{font-weight:400;margin:2.5rem 0 1rem;color:#d4bc84}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:1.4rem}.g.mob{grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}
figure{margin:0}img{width:100%;display:block;border:1px solid rgba(241,235,221,.15);border-radius:6px}figcaption{font-size:13px;color:#b4baae;margin-top:.4rem}</style>
<h1>Ethosutra — The Living Archive</h1><p>${shots.length} screenshots · desktop 1440×900, mobile 390×844, large monitor 2560×1440 and television 3840×2160 · click an image for full size</p>
<h2>Desktop</h2><div class="g">${shots.filter((s) => group(s) === 'desktop').map(fig).join('')}</div>
<h2>Mobile</h2><div class="g mob">${shots.filter((s) => group(s) === 'mobile').map(fig).join('')}</div>
<h2>Large monitor</h2><div class="g">${shots.filter((s) => group(s) === 'wide').map(fig).join('')}</div>
<h2>Television</h2><div class="g">${shots.filter((s) => group(s) === 'tv').map(fig).join('')}</div>`,
);
console.log(`${shots.length} screenshots and index.html in ${out}`);
