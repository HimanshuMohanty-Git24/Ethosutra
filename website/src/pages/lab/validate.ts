// Browser-side validation of a generated config: the real JSON Schema (pydantic's model_json_schema of
// ExperimentV3Config, exported by the pipeline) through Ajv, plus the model validator's own rules and the
// project's recorded provider eligibility. The authoritative check is still the Python loader (see the lab).

import type { ErrorObject } from 'ajv/dist/2020';
import { TREATMENTS } from './config';
// Compiled ahead of time by scripts/compile-schema.mjs: Ajv would otherwise generate code at run time (new Function),
// which the site's Content Security Policy forbids.
import { SCHEMA_FINGERPRINT, validate as precompiled } from './config-validator.generated.js';

export interface Issue {
  level: 'error' | 'warning';
  path: string;
  message: string;
  source: 'schema' | 'model' | 'eligibility' | 'advice';
}

type Validate = ((data: unknown) => boolean) & { errors?: ErrorObject[] | null };

/** The same FNV-1a fingerprint as scripts/compile-schema.mjs, to notice a schema the module was not compiled from. */
export function schemaFingerprint(schema: object): string {
  const text = JSON.stringify(schema);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length}:${h.toString(16).padStart(8, '0')}`;
}

let checked: { schema: object; current: boolean } | null = null;
function isCurrent(schema: object): boolean {
  if (!checked || checked.schema !== schema) checked = { schema, current: schemaFingerprint(schema) === SCHEMA_FINGERPRINT };
  return checked.current;
}

function describe(e: ErrorObject): string {
  if (e.keyword === 'additionalProperties') return `unknown field “${(e.params as { additionalProperty: string }).additionalProperty}”`;
  if (e.keyword === 'enum') return `must be one of ${(e.params as { allowedValues: unknown[] }).allowedValues.map(String).join(', ')}`;
  return e.message ?? e.keyword;
}

export function validateConfig(schema: object, cfg: Record<string, unknown>): Issue[] {
  const issues: Issue[] = [];
  const fn = precompiled as Validate;
  if (!isCurrent(schema))
    issues.push({ level: 'warning', path: '/', message: 'this page’s validator was compiled from a different schema; run node scripts/compile-schema.mjs', source: 'advice' });
  if (!fn(cfg)) {
    for (const e of fn.errors ?? []) issues.push({ level: 'error', path: e.instancePath || '/', message: describe(e), source: 'schema' });
  }
  // ExperimentV3Config._check (src/ethosutra/v3/config.py)
  const cog = (cfg.cognition ?? {}) as Record<string, unknown>;
  const temps = (cog.laya_temperature_permille ?? {}) as Record<string, number>;
  for (const [k, v] of Object.entries(temps)) {
    if (!(v >= 500 && v <= 5000)) issues.push({ level: 'error', path: `/cognition/laya_temperature_permille/${k}`, message: 'outside the evaluated grid 500..5000', source: 'model' });
  }
  const treatments = (cfg.treatments ?? []) as string[];
  const unknown = treatments.filter((t) => !(TREATMENTS as readonly string[]).includes(t));
  if (unknown.length) issues.push({ level: 'error', path: '/treatments', message: `unknown treatments: ${unknown.join(', ')}`, source: 'model' });
  const profile = String(cfg.profile ?? 'chronicles');
  if (new Set(treatments).size !== treatments.length && !['test', 'reference', 'null'].includes(profile)) {
    issues.push({ level: 'error', path: '/treatments', message: 'a treatment may appear only once outside the test, reference and null profiles', source: 'model' });
  }
  if (treatments.length !== 6) issues.push({ level: 'warning', path: '/treatments', message: 'the atlas has six regions; Season One used exactly one treatment per region', source: 'advice' });

  // gateway/eligibility.py (decisions of 2026-12-08)
  const mode = String(cog.mode ?? 'external');
  const provider = String(cog.provider ?? 'codex');
  if (mode === 'external') {
    if (provider === 'antigravity')
      issues.push({ level: 'error', path: '/cognition/provider', message: 'prohibited as an inference backend by its Additional Terms, item 6(b) (eligibility record)', source: 'eligibility' });
    else if (provider === 'opencode')
      issues.push({ level: 'warning', path: '/cognition/provider', message: 'permitted with free models only, but never validated in a V3 run; the tier models must be OpenCode free models', source: 'eligibility' });
    else if (provider !== 'codex')
      issues.push({ level: 'error', path: '/cognition/provider', message: 'no eligibility decision is recorded for this provider; the gateway knows codex and opencode', source: 'eligibility' });
    const budget = Number(cog.external_budget ?? 0);
    if (budget > 0) issues.push({ level: 'warning', path: '/cognition/external_budget', message: `up to ${budget} requests to your own signed-in client`, source: 'advice' });
  }
  if (mode === 'mock' && !cfg.engineering_test_data)
    issues.push({ level: 'warning', path: '/engineering_test_data', message: 'mock cognition is engineering test data; label the run as such', source: 'advice' });
  if (cog.laya_enabled)
    issues.push({ level: 'warning', path: '/cognition/laya_enabled', message: 'needs the pinned Laya weights (≈843 MB) and the inference extra; the run refuses to start without them', source: 'advice' });
  const atlas = ((cfg.world as Record<string, unknown> | undefined)?.atlas ?? {}) as Record<string, unknown>;
  if (atlas.contact_introduction === 'nearest')
    issues.push({ level: 'warning', path: '/world/atlas/contact_introduction', message: 'a researcher intervention (ADR 0013): report the run as exploratory', source: 'advice' });
  const id = String(cfg.run_id ?? '');
  if (['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-local', 'v3-null-local', 'v3-chronicles-002-contact'].includes(id))
    issues.push({ level: 'warning', path: '/run_id', message: 'this is a Season One run id: a new run with it would collide with the recorded archive, so rename it', source: 'advice' });
  return issues;
}
