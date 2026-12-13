// One labelled collage of every page, built from the screenshots that scripts/screenshots.mjs made.
//   node scripts/collage.mjs [dir]   (default dir: screenshots/) → dir/collage.png and dir/collage.html
// Runs offline in the local Chromium; nothing is uploaded.
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { chromiumLaunchOptions } from './browser.mjs';

const dir = resolve(process.argv[2] ?? 'screenshots');

// [screenshot, page name, address]
const PAGES = [
  ['home-01', 'Home', '/'],
  ['story-01', 'The Century', '/story'],
  ['atlas', 'World Atlas', '/atlas'],
  ['civilizations-01', 'Six Peoples', '/civilizations'],
  ['civilization-control-01', 'A People', '/civilizations/control'],
  ['universes-01', 'Parallel Universes', '/universes'],
  ['bovi-01', 'The Butterfly Effect: Bovi', '/bovi'],
  ['people-01', 'Hall of Individuals', '/people'],
  ['person-bovi-01', 'A Life', '/people/experiment/r3-p0011'],
  ['findings-01', 'Findings', '/findings'],
  ['methodology-01', 'Method & Integrity', '/methodology'],
  ['architecture-01', 'Architecture', '/architecture'],
  ['voices-01', 'The Voices', '/voices'],
  ['reproduce-01', 'Reproduction Laboratory', '/reproduce'],
  ['beyond-01', 'Beyond the World', '/beyond'],
  ['archive-01', 'Research Archive', '/archive'],
  ['about-01', 'About', '/about'],
  ['not-found', 'Not in the Archive (404)', '/no-such-room'],
];

const missing = PAGES.filter(([f]) => !existsSync(join(dir, `${f}.png`))).map(([f]) => f);
if (missing.length) {
  console.error(`Missing screenshots: ${missing.join(', ')}. Run node scripts/screenshots.mjs first.`);
  process.exit(1);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fonts = (p) => pathToFileURL(resolve('node_modules', p)).href;
const tiles = PAGES.map(
  ([f, name, path], i) => `
  <figure>
    <img src="${f}.png" alt="">
    <figcaption><span class="n">${String(i + 1).padStart(2, '0')}</span><span class="t">${esc(name)}</span><span class="p">${esc(path)}</span></figcaption>
  </figure>`,
).join('');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ETHOSUTRA: every page</title>
<link rel="stylesheet" href="${fonts('@fontsource-variable/fraunces/index.css')}">
<link rel="stylesheet" href="${fonts('@fontsource-variable/inter/index.css')}">
<link rel="stylesheet" href="${fonts('@fontsource/ibm-plex-mono/400.css')}">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { background: #101411; color: #f1ebdd; font-family: 'Inter Variable', system-ui, sans-serif; padding: 72px 72px 80px; width: 3600px; }
  header { display: flex; align-items: baseline; justify-content: space-between; border-bottom: 1px solid rgba(180,154,98,.42); padding-bottom: 28px; margin-bottom: 48px; }
  h1 { font-family: 'Fraunces Variable', Georgia, serif; font-weight: 400; font-size: 64px; letter-spacing: .02em; }
  h1 em { color: #d4bc84; font-style: italic; }
  header p { font-family: 'IBM Plex Mono', monospace; font-size: 20px; color: #858d82; letter-spacing: .08em; text-transform: uppercase; }
  main { display: grid; grid-template-columns: repeat(6, 1fr); gap: 48px 40px; }
  figure { display: flex; flex-direction: column; gap: 16px; }
  img { width: 100%; aspect-ratio: 1440 / 900; object-fit: cover; object-position: top; display: block; border-radius: 8px; border: 1px solid rgba(241,235,221,.2); box-shadow: 0 18px 40px rgba(0,0,0,.45); }
  figcaption { display: grid; grid-template-columns: auto 1fr; column-gap: 14px; row-gap: 4px; align-items: baseline; }
  .n { font-family: 'IBM Plex Mono', monospace; font-size: 18px; color: #b49a62; grid-row: span 2; }
  .t { font-family: 'Fraunces Variable', Georgia, serif; font-size: 30px; line-height: 1.15; }
  .p { font-family: 'IBM Plex Mono', monospace; font-size: 17px; color: #858d82; }
</style></head><body>
<header><h1>ETHOSUTRA · <em>The Living Archive</em></h1><p>${PAGES.length} pages · desktop 1440 × 900</p></header>
<main>${tiles}
</main></body></html>`;

const htmlPath = join(dir, 'collage.html');
writeFileSync(htmlPath, html);

const browser = await chromium.launch(chromiumLaunchOptions());
const page = await browser.newPage({ viewport: { width: 3600, height: 1000 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(htmlPath).href);
await page.evaluate(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map((im) => (im.complete ? null : new Promise((r) => (im.onload = im.onerror = r)))));
});
await page.screenshot({ path: join(dir, 'collage.png'), fullPage: true });
await browser.close();
console.log(`Wrote ${join(dir, 'collage.png')}`);
