import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commandGroups } from '../commands';
import { PRESETS, toConfigObject } from '../config';
import { renderDoc, resolvePath } from '../markdown';
import { schemaFingerprint, validateConfig } from '../validate';
import { generate, schemaFingerprint as scriptFingerprint } from '../../../../scripts/compile-schema.mjs';

const DATA = join(import.meta.dirname, '../../../../public/data');
const json = (p: string) => JSON.parse(readFileSync(join(DATA, p), 'utf8')) as unknown;

describe('archive markdown is rendered as untrusted text', () => {
  const archived = new Set(['research/season-one/final-report.md', 'research/protocols/v3-chronicles.md']);
  const render = (src: string) => renderDoc(src, 'research/season-one/final-report.md', archived).html;

  it('escapes raw HTML, including script and event handlers', () => {
    const html = render('Hello <script>alert(1)</script>\n\n<img src=x onerror="alert(2)">\n\n<div onclick="x()">block</div>');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<div/i);
    expect(html).toContain('&lt;script&gt;');
  });

  it('drops javascript: and other non-http links, keeping their text', () => {
    const html = render('[a](javascript:alert(1)) [b](data:text/html,hi) [c](https://example.org/x)');
    expect(html).not.toMatch(/href="javascript/i);
    expect(html).not.toMatch(/href="data/i);
    expect(html).toContain('href="https://example.org/x"');
    expect(html).toContain('rel="noreferrer noopener"');
  });

  it('turns links between archived documents into deep links, and never loads images', () => {
    const html = render('[protocol](../protocols/v3-chronicles.md) ![chart](chart.png)');
    expect(html).toContain('href="#doc=research%2Fprotocols%2Fv3-chronicles.md"');
    expect(html).not.toMatch(/<img/i);
    expect(resolvePath('research/season-one/final-report.md', '../../docs/corpus.md')).toBe('docs/corpus.md');
  });

  it('lets the keyboard reach tables and code blocks, which scroll sideways', () => {
    const html = render('| a | b |\n| - | - |\n| 1 | 2 |\n\n```\nlong line\n```');
    expect(html).toContain('<table tabindex="0">');
    expect(html).toContain('<pre tabindex="0">');
    expect(render('<table><pre>')).not.toContain('tabindex');
  });

  it('renders every archived document without raw tags', () => {
    const index = json('docs/index.json') as { documents: { path: string; file: string }[] };
    const all = new Set(index.documents.map((d) => d.path));
    for (const d of index.documents) {
      const { html } = renderDoc(readFileSync(join(DATA, d.file), 'utf8'), d.path, all);
      expect(html, d.path).not.toMatch(/<(script|iframe|object|embed|img|style)\b/i);
    }
  });
});

describe('the configuration builder', () => {
  const schema = (json('reproduction/config-schema.json') as { schema: object }).schema;

  it('every preset validates against the real schema without errors', () => {
    for (const p of PRESETS) {
      const errors = validateConfig(schema, toConfigObject(p.config)).filter((i) => i.level === 'error');
      expect(errors, p.id).toEqual([]);
    }
  });

  it('the precompiled validator is current with the exported schema (no code generation in the browser)', () => {
    const committed = readFileSync(join(import.meta.dirname, '../config-validator.generated.js'), 'utf8');
    expect(committed).toBe(generate());
    expect(schemaFingerprint(schema)).toBe(scriptFingerprint(schema));
    const issues = validateConfig(schema, toConfigObject(PRESETS[0]!.config));
    expect(issues.some((i) => i.message.includes('different schema'))).toBe(false);
    expect(committed).not.toMatch(/new Function|\beval\(/);
  });

  it('reports schema and model errors', () => {
    const base = toConfigObject(PRESETS[0]!.config);
    const bad = { ...base, founders_per_society: 1, treatments: ['stoic', 'stoic'], cognition: { ...(base.cognition as object), mode: 'external', provider: 'antigravity' } };
    const issues = validateConfig(schema, bad).filter((i) => i.level === 'error');
    expect(issues.some((i) => i.path.includes('founders_per_society'))).toBe(true);
    expect(issues.some((i) => i.source === 'model')).toBe(true);
    expect(issues.some((i) => i.source === 'eligibility')).toBe(true);
  });
});

describe('quickstart commands use only documented CLI options', () => {
  const help = (json('reproduction/cli-help.json') as { help: Record<string, string> }).help;
  const helpText = Object.values(help).join('\n');

  it('every ethosutra subcommand and --option appears in the captured --help', () => {
    const groups = commandGroups('v3-chronicles-002', 'my-run', 'configs/experiments/my-run.yaml', '<repository-url>');
    for (const g of groups) {
      for (const c of g.cmds) {
        for (const line of [...c.ps.split('\n'), ...c.sh.split('\n')]) {
          const m = /ethosutra\s+(.*)$/.exec(line);
          if (!m) continue;
          const words = m[1]!.split(/\s+/);
          const sub = words.filter((w) => /^[a-z][a-z-]*$/.test(w)).slice(0, 2);
          if (sub[0]) expect(help, `${c.id}: ${sub[0]}`).toHaveProperty([`ethosutra ${sub[0]}`]);
          const page = help[`ethosutra ${sub[0]} ${sub[1]}`] ?? help[`ethosutra ${sub[0]}`] ?? helpText;
          for (const opt of words.filter((w) => w.startsWith('--'))) expect(page, `${c.id}: ${opt}`).toContain(opt);
        }
      }
    }
  });
});
