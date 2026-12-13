// Social cards (1200 × 630) drawn from the site's own data with the site's fonts, rendered locally with a headless
// Chromium into public/og/ (PNG; JPEG for the card built on a photograph). Run: npm run cards (no network access;
// nothing is uploaded).

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromiumLaunchOptions } from './browser.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = (p) => JSON.parse(readFileSync(join(root, 'public/data', p), 'utf8'));
const out = join(root, 'public/og');
mkdirSync(out, { recursive: true });

// fonts are embedded as data URLs: a page set from a string may not load file:// resources
const font = (pkg, file) => `data:font/woff2;base64,${readFileSync(join(root, 'node_modules', pkg, 'files', file)).toString('base64')}`;
// scripts/og-world.jpg: the home page's world (2000 × 820 viewport at 2×, page text hidden, drawn on this machine's
// GPU, resized to 2000 px), the backdrop of the main card
const worldFile = join(root, 'scripts/og-world.jpg');
const world = existsSync(worldFile) ? `data:image/jpeg;base64,${readFileSync(worldFile).toString('base64')}` : '';
const PHOTO = new Set(['ethosutra']);
const host = (() => {
  try {
    return new URL(JSON.parse(readFileSync(join(root, 'src/lib/site-meta.json'), 'utf8')).site.url).host;
  } catch {
    return '';
  }
})();
const R = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
const COLOR = { r1: '#5b93d6', r2: '#d27440', r3: '#3aa287', r4: '#c2932b', r5: '#d9607f', r6: '#9a88e6' };
const CUR = { r1: 'stoic', r2: 'buddhist', r3: 'control', r4: 'dharmic', r5: 'confucian', r6: 'machiavellian' };
const exp = data('runs/v3-chronicles-002/run.json');
const hyb = data('runs/v3-null-hybrid/run.json');
const loc = data('runs/v3-chronicles-local/run.json');
const nul = data('runs/v3-null-local/run.json');
const fmt = (n) => n.toLocaleString('en-GB');
const measures = Object.values(data('findings/contrasts.json').data.measures);
const chance = measures.filter((m) => m.C3_label === 'compatible with chance').length;
const pop = (run, r) => [20, ...run.annual.summary[r].population, run.end.population[r]];

const css = `
@font-face { font-family: 'Fraunces'; src: url(${font('@fontsource-variable/fraunces', 'fraunces-latin-full-normal.woff2')}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Fraunces'; font-style: italic; src: url(${font('@fontsource-variable/fraunces', 'fraunces-latin-full-italic.woff2')}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Inter'; src: url(${font('@fontsource-variable/inter', 'inter-latin-wght-normal.woff2')}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Plex'; src: url(${font('@fontsource/ibm-plex-mono', 'ibm-plex-mono-latin-500-normal.woff2')}) format('woff2'); }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; background: #101411; color: #f1ebdd; font-family: Inter; overflow: hidden; position: relative; }
.card { position: absolute; inset: 0; padding: 64px 72px; display: flex; flex-direction: column; }
.eyebrow { font-family: Plex; font-size: 17px; letter-spacing: .2em; text-transform: uppercase; color: #b49a62; display: flex; gap: 14px; align-items: center; }
.eyebrow::before { content: ''; width: 40px; height: 1px; background: #b49a62; }
h1 { font-family: Fraunces; font-weight: 320; font-size: 76px; line-height: 1; letter-spacing: -0.02em; margin-top: 26px; font-variation-settings: 'opsz' 144, 'SOFT' 50; }
h1 em { color: #d4bc84; font-style: italic; font-variation-settings: 'opsz' 144, 'SOFT' 100, 'WONK' 1; }
.foot { margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; font-family: Plex; font-size: 15px; color: #858d82; letter-spacing: .06em; }
.mark { display: flex; gap: 12px; align-items: center; color: #f1ebdd; letter-spacing: .3em; }
.num { font-family: Fraunces; font-weight: 300; font-variation-settings: 'opsz' 144; letter-spacing: -0.03em; }
.grain { position: absolute; inset: 0; background: radial-gradient(80% 90% at 85% 30%, rgba(54,93,112,.35), transparent 60%), radial-gradient(60% 60% at 10% 100%, rgba(180,154,98,.12), transparent 60%); }
`;

const sigil = (size = 34) => {
  const segs = Array.from({ length: 6 }, (_, k) => {
    const a0 = ((k * 60 - 90 + 7) * Math.PI) / 180, a1 = ((k * 60 - 90 + 53) * Math.PI) / 180;
    const p = (rad, a) => `${16 + rad * Math.cos(a)} ${16 + rad * Math.sin(a)}`;
    return `<path d="M ${p(13, a0)} A 13 13 0 0 1 ${p(13, a1)} L ${p(8.2, a1)} A 8.2 8.2 0 0 0 ${p(8.2, a0)} Z" fill="#d4bc84" opacity="${0.92 - k * 0.06}"/>`;
  }).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 32 32"><circle cx="16" cy="16" r="6.2" fill="#365d70"/>${segs}<path d="M 3 21.5 C 10 14, 22 26, 29 10.5" stroke="#f1ebdd" stroke-width=".9" fill="none"/></svg>`;
};
const foot = (right) => `<div class="foot"><span class="mark">${sigil()} ETHOSUTRA</span><span>${right}</span></div>`;

function lines(run, w, h, max) {
  return R.map((r) => {
    const v = pop(run, r);
    const d = v.map((y, i) => `${i ? 'L' : 'M'}${((i / 100) * w).toFixed(1)},${(h - (y / max) * h).toFixed(1)}`).join('');
    return `<path d="${d}" fill="none" stroke="${COLOR[r]}" stroke-width="3" stroke-linejoin="round"/>`;
  }).join('');
}

function ring(values, size) {
  const c = size / 2, R0 = size * 0.3, R1 = size * 0.46;
  const max = Math.max(...values);
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${R0 - 8}" fill="#1d3542"/>${R
    .map((r, k) => {
      const a0 = ((-120 - 22 + k * 60) * Math.PI) / 180, a1 = ((-120 + 22 + k * 60) * Math.PI) / 180;
      const rr = R0 + (R1 - R0) * (0.25 + 0.75 * Math.sqrt(values[k] / max));
      const p = (rad, a) => `${c + rad * Math.cos(a)} ${c + rad * Math.sin(a)}`;
      return `<path d="M ${p(rr, a0)} A ${rr} ${rr} 0 0 1 ${p(rr, a1)} L ${p(R0, a1)} A ${R0} ${R0} 0 0 0 ${p(R0, a0)} Z" fill="${COLOR[r]}" opacity=".9"/>`;
    })
    .join('')}</svg>`;
}

const cards = {
  ethosutra: `<div style="position:absolute; inset:0; background:#0b0e0d ${world ? `url(${world}) right bottom / 1714px 703px no-repeat` : ''}"></div>
    <div style="position:absolute; inset:0; background:
      linear-gradient(180deg, rgba(8,10,9,.74) 0%, rgba(8,10,9,.46) 24%, rgba(8,10,9,.12) 40%, rgba(8,10,9,0) 50%),
      linear-gradient(90deg, rgba(8,10,9,.5) 0%, rgba(8,10,9,0) 30%),
      linear-gradient(0deg, rgba(8,10,9,.92) 0%, rgba(8,10,9,.55) 9%, rgba(8,10,9,0) 20%)"></div>
    <div class="card" style="padding: 52px 64px 40px; text-shadow: 0 2px 20px rgba(0,0,0,.45)">
      <p class="eyebrow">Season One — Genesis · an artificial-life experiment</p>
      <h1 style="font-size: 70px; margin-top: 20px; white-space: nowrap">Different beliefs. <em>Different worlds?</em></h1>
      <p style="font-size: 24px; color: #e2dccd; margin-top: 18px; letter-spacing: -0.005em">Six AI societies. Five philosophies and a control. One hundred simulated years.</p>
      <div class="foot" style="color: #c9c2b2">
        <span class="mark">${sigil()} ETHOSUTRA <span style="color:#9a9382; letter-spacing:.12em">· THE LIVING ARCHIVE</span></span>
        <span style="letter-spacing:.08em; color:#e2dccd">${host}</span>
      </div>
    </div>`,
  timeline: `<div class="grain"></div><div class="card">
    <p class="eyebrow">The Century · one hundred years</p>
    <h1 style="font-size: 66px">From twenty founders each <em>to 4 — or 136.</em></h1>
    <svg width="1056" height="250" style="margin-top: 26px; overflow: visible">${lines(exp, 1000, 240, 140)}${R.map((r) => `<text x="1010" y="${240 - (exp.end.population[r] / 140) * 240 + 6}" fill="${COLOR[r]}" font-family="Plex" font-size="15">${r}</text>`).join('')}</svg>
    ${foot('Population by region · the experiment')}</div>`,
  populations: `<div class="grain"></div><div class="card">
    <p class="eyebrow">Six peoples</p>
    <h1 style="font-size: 64px">Same land. Same founders. <em>Different reading.</em></h1>
    <div style="display:grid; grid-template-columns: repeat(6, 1fr); gap: 18px; margin-top: 46px">${R.map((r) => `<div style="border-top: 3px solid ${COLOR[r]}; padding-top: 12px"><div style="font-family: Plex; color: ${COLOR[r]}; font-size: 16px">${r}</div><div class="num" style="font-size: 64px">${exp.end.population[r]}</div><div style="font-family: Fraunces; font-size: 22px; text-transform: capitalize">${CUR[r]}</div><div style="color:#858d82; font-size: 15px; margin-top: 4px">${r} in the neutral world: ${hyb.end.population[r]}</div></div>`).join('')}</div>
    ${foot('End population · day 36,000')}</div>`,
  'hybrid-local': `<div class="grain"></div><div class="card">
    <p class="eyebrow">Parallel universes</p>
    <h1 style="font-size: 66px">Without the language model, <em>the same founders became ${fmt(loc.end.total)}.</em></h1>
    <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap: 24px; margin-top: 44px">${[
      ['002', 'The Experiment', exp.end.total, '#c0962f'],
      ['HYB', 'The Neutral World', hyb.end.total, '#4f97d1'],
      ['LOC', 'The Local Twin', loc.end.total, '#4fa36a'],
      ['NUL', 'The Local Neutral World', nul.end.total, '#a58bd6'],
    ]
      .map(([c, t, v, col]) => `<div style="border-top: 3px solid ${col}; padding-top: 12px"><div style="font-family: Plex; color: ${col}; font-size: 16px">${c}</div><div class="num" style="font-size: 72px">${fmt(v)}</div><div style="color:#b4baae; font-size: 18px">${t}</div></div>`)
      .join('')}</div>
    ${foot('Hybrid AI cognition vs local rules')}</div>`,
  bovi: `<div class="grain"></div><div class="card">
    <p class="eyebrow">The butterfly effect</p>
    <h1 style="max-width: 640px">One founder. The same education. <em>Twelve children — or none.</em></h1>
    <div style="position:absolute; right: 70px; top: 120px; display: flex; gap: 40px; align-items: center">
      <svg width="200" height="200" viewBox="-60 -60 120 120"><circle r="9" fill="#3aa287"/>${Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
        return `<line x1="0" y1="0" x2="${Math.cos(a) * 40}" y2="${Math.sin(a) * 40}" stroke="#3aa287" stroke-opacity=".5"/><circle cx="${Math.cos(a) * 40}" cy="${Math.sin(a) * 40}" r="5" fill="#3aa287"/>`;
      }).join('')}</svg>
      <svg width="200" height="200" viewBox="-60 -60 120 120"><circle r="9" fill="#3aa287"/><circle r="40" fill="none" stroke="#858d82" stroke-dasharray="2 4"/></svg>
    </div>
    <p style="font-size: 23px; color: #b4baae; max-width: 620px; margin-top: 26px; line-height: 1.4">123 of the 136 people alive at the end of one world descend from Bovi. In the other she had no children.</p>
    ${foot('Bovi · r3 · two worlds')}</div>`,
  findings: `<div class="grain"></div><div class="card">
    <p class="eyebrow">Findings · Season One</p>
    <h1 style="font-size: 66px">${chance} of ${measures.length} measures: <em>compatible with chance.</em></h1>
    <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap: 30px; margin-top: 50px">${[
      [`${chance} / ${measures.length}`, 'measures of the six curricula within the range one neutral world gave, by rules fixed before the run'],
      [`${exp.end.population.r3} vs ${hyb.end.population.r3}`, 'people in one region at the end of two worlds that gave it identical inputs'],
      [`${fmt(exp.end.total)} vs ${fmt(loc.end.total)}`, 'people at the end with model-written policies, and with local rules only'],
    ]
      .map(([v, t]) => `<div style="border-top: 3px solid #b49a62; padding-top: 14px"><div class="num" style="font-size: 60px">${v}</div><div style="color:#b4baae; font-size: 19px; line-height: 1.35; margin-top: 8px">${t}</div></div>`)
      .join('')}</div>
    ${foot('One history per region · exploratory · no significance tests')}</div>`,
  conclusion: `<div class="grain"></div><div class="card" style="justify-content: center; align-items: center; text-align: center">
    ${sigil(70)}
    <h1 style="font-size: 92px; margin-top: 34px">We created the world,<br><em>not its destiny.</em></h1>
    <p style="font-size: 21px; color: #b4baae; margin-top: 30px; max-width: 820px; line-height: 1.45">How decisions were made shaped these worlds far more than any curriculum. Chance is large. Philosophy showed in what people said.</p>
  </div>`,
};

const browser = await chromium.launch(chromiumLaunchOptions());
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [name, body] of Object.entries(cards)) {
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const file = `${name}.${PHOTO.has(name) ? 'jpg' : 'png'}`;
  await page.screenshot({ path: join(out, file), ...(PHOTO.has(name) ? { type: 'jpeg', quality: 88 } : {}) });
  console.log(`og/${file}`);
}
await browser.close();
