// Write the licence notices of every production dependency into the built site.
// Minified bundles drop licence comments, so the notices are shipped as a text file
// (dist/licenses/THIRD-PARTY-NOTICES.txt) and linked from the About page.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const out = join(resolve(root, process.argv[2] ?? 'dist'), 'licenses', 'THIRD-PARTY-NOTICES.txt');

const sections = [];
for (const [path, meta] of Object.entries(lock.packages)) {
  if (!path || meta.dev || meta.optional) continue;
  const dir = join(root, path);
  if (!existsSync(dir)) continue;
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  const text = file
    ? readFileSync(join(dir, file), 'utf8').trim()
    : `(the package ships no licence file; see ${repo ?? pkg.homepage ?? 'its npm page'})`;
  sections.push(`${pkg.name}@${pkg.version} — ${meta.license ?? pkg.license ?? 'unknown'}\n\n${text}`);
}
sections.sort();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  'Third-party software bundled in this website, with its licence notices.\n' +
    'Generated from website/package-lock.json at build time.\n\n' +
    sections.join(`\n\n${'='.repeat(72)}\n\n`) +
    '\n',
);
console.log(`third-party notices: ${sections.length} packages -> ${out}`);
