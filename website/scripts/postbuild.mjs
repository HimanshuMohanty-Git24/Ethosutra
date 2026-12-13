// After `vite build`: write one HTML entry per destination with its own title, description and Open Graph card,
// a 404.html fallback for static hosts, robots.txt, and — only when a public URL is configured — canonical links
// and sitemap.xml. No domain is hard-coded:
//   ETHOSUTRA_SITE_URL=https://example.org npm run build      (canonical + sitemap + absolute card URLs)
//   ETHOSUTRA_BASE=/ethosutra/ npm run build                   (served under a sub-path)

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const meta = JSON.parse(readFileSync(join(root, 'src/lib/site-meta.json'), 'utf8'));
const base = (process.env.ETHOSUTRA_BASE ?? '/').replace(/\/?$/, '/');
const site = (process.env.ETHOSUTRA_SITE_URL || meta.site.url || '').replace(/\/$/, '');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const template = readFileSync(join(dist, 'index.html'), 'utf8');

const CURRICULA = {
  stoic: 'Stoic',
  buddhist: 'Buddhist',
  control: 'Control',
  dharmic: 'Dharmic',
  confucian: 'Confucian',
  machiavellian: 'Machiavellian',
};

const pages = meta.destinations.map((d) => ({ path: d.path, title: d.path === '/' ? meta.site.title : `${d.title} — Ethosutra`, description: d.description, og: d.og }));
for (const [id, name] of Object.entries(CURRICULA)) {
  pages.push({
    path: `/civilizations/${id}`,
    title: `The ${name} founders — Ethosutra`,
    description: `The recorded hundred-year history of the region whose founders studied the ${name.toLowerCase()} curriculum in Ethosutra Season One, compared with its matched neutral region.`,
    og: 'populations',
  });
}

// Structured data, kept to what the site can state plainly: the site itself, and the derived datasets it serves.
function jsonLd(p, url) {
  const author = { '@type': 'Person', name: 'Hima' };
  const publisher = { '@type': 'Organization', name: 'HimaBuilds' };
  let doc = null;
  if (p.path === '/') {
    doc = { '@context': 'https://schema.org', '@type': 'WebSite', name: meta.site.title, alternateName: meta.site.name, description: p.description, inLanguage: 'en', author, publisher };
  } else if (p.path === '/archive') {
    doc = {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      name: 'Ethosutra Season One — derived datasets of the five recorded worlds',
      description:
        'Read-only exports from the five Season One run archives of the Ethosutra artificial-life experiment: monthly frames, people, recorded model replies, findings evidence and curricula, each file listed with its SHA-256 in manifest.json. Exploratory computational research; not peer-reviewed.',
      inLanguage: 'en',
      isAccessibleForFree: true,
      creator: author,
      publisher,
    };
  }
  if (!doc) return [];
  if (url) doc.url = url;
  return [`<script type="application/ld+json">${JSON.stringify(doc).replace(/</g, '\\u003c')}</script>`];
}

// Each room is written as <room>/index.html, which static hosts (Cloudflare Pages, GitHub Pages) serve at <room>/ and
// reach from <room> by a redirect; canonical and sitemap URLs therefore name the trailing-slash form.
const pageUrl = (path) => `${site}${base}${path.replace(/^\//, '')}${path === '/' ? '' : '/'}`;

// The social cards: a JPEG where one was rendered from a photograph (scripts/social-cards.mjs), else PNG.
const cardFile = (og) => (existsSync(join(dist, 'og', `${og}.jpg`)) ? `${og}.jpg` : `${og}.png`);
const CARD_ALT = {
  ethosutra: 'Ethosutra, Season One: Genesis. “Different beliefs. Different worlds?” over a rendered ring of six lands around a sea, under a night sky.',
  timeline: 'The population of six simulated regions over one hundred years, each starting from twenty founders.',
  populations: 'The end population of each of the six peoples in the experiment, with the same region in the neutral world.',
  'hybrid-local': 'The end populations of four worlds with the same founders: two decided with a language model, two with local rules only.',
  bovi: 'Bovi of region r3: twelve children in one world and none in the other, with the same founders and education.',
  findings: 'Season One findings: how many measures were compatible with chance, the r3 pair, and model-driven against rule-driven worlds.',
  conclusion: 'We created the world, not its destiny.',
};

function render(p) {
  const url = site ? pageUrl(p.path) : null;
  const card = cardFile(p.og);
  const img = `${site ? site : ''}${base}og/${card}`;
  const alt = CARD_ALT[p.og] ?? p.title;
  let html = template
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(p.description)}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(p.title)}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(p.description)}$2`)
    .replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${esc(img)}$2`);
  const head = [
    `<meta name="twitter:title" content="${esc(p.title)}" />`,
    `<meta name="twitter:description" content="${esc(p.description)}" />`,
    `<meta name="twitter:image" content="${esc(img)}" />`,
    `<meta name="twitter:image:alt" content="${esc(alt)}" />`,
    `<meta property="og:image:type" content="image/${card.endsWith('.jpg') ? 'jpeg' : 'png'}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(alt)}" />`,
  ];
  if (url) head.push(`<link rel="canonical" href="${esc(url)}" />`, `<meta property="og:url" content="${esc(url)}" />`);
  head.push(...jsonLd(p, url));
  html = html.replace('<!--ETHOSUTRA:HEAD-->', head.join('\n    '));
  return html;
}

let n = 0;
for (const p of pages) {
  const file = p.path === '/' ? join(dist, 'index.html') : join(dist, p.path.replace(/^\//, ''), 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, render(p));
  n++;
}
// static hosts serve 404.html for unknown paths; the app then routes client-side (people pages, deep links)
// It names no canonical or og:url of its own: it answers for addresses that are not rooms.
writeFileSync(
  join(dist, '404.html'),
  render({ path: '/404', title: 'Not in the archive — Ethosutra', description: 'This page is not part of the Ethosutra archive.', og: 'ethosutra' })
    .replace('<link rel="canonical"', '<link rel="x-no-canonical"')
    .replace(/\s*<meta property="og:url" content="[^"]*" \/>/, ''),
);

const robots = ['User-agent: *', 'Allow: /'];
if (site) {
  const urls = pages.map((p) => `  <url><loc>${esc(pageUrl(p.path))}</loc></url>`).join('\n');
  writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  robots.push(`Sitemap: ${site}${base}sitemap.xml`);
}
writeFileSync(join(dist, 'robots.txt'), robots.join('\n') + '\n');

const missing = [...new Set(pages.map((p) => p.og))].filter((c) => !existsSync(join(dist, 'og', cardFile(c))));
console.log(`postbuild: ${n} route entries, 404.html, robots.txt${site ? ', sitemap.xml and canonical URLs' : ' (no ETHOSUTRA_SITE_URL: no canonical URLs or sitemap)'}`);
if (missing.length) console.warn(`postbuild: social cards missing in dist/og: ${missing.join(', ')} — run \`npm run cards\``);
