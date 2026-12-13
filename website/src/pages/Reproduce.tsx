import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Caveat, ErrorState, Loading, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { usePageMeta } from '../components/Layout';
import { destination } from '../lib/site';
import { useData } from '../lib/data';
import { fmt } from '../lib/format';
import { CLASS_META, commandGroups, type CommandClass } from './lab/commands';
import { PRESETS, TREATMENTS, toConfigObject, toYaml, type BuilderConfig } from './lab/config';
import { HARNESSES, buildPrompt, type HarnessId, type PathId } from './lab/harness';
import { CLONE_URL, DOCS_CHECKED, EXTERNAL_DOCS, REPO_URL } from './lab/links';
import { ClassBadge, CodeBlock, Terminal, download } from './lab/ui';
import { validateConfig } from './lab/validate';
import { useHashScroll } from './lab/hash';
import { Workbench } from './lab/Workbench';
import '../styles/pages/lab.css';

const REGIONS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];

interface PathInfo {
  id: PathId;
  name: string;
  tagline: string;
  needs: string[];
  gives: string;
  not: string;
  classes: CommandClass[];
  steps: string[];
}

const PATHS: PathInfo[] = [
  {
    id: 'A',
    name: 'Explore recorded history',
    tagline: 'Replay and verify what happened. No AI subscription, no new history.',
    needs: ['uv and the code', 'a run archive (archive.sqlite with its manifest)', 'any laptop; a hybrid archive is about 170 MB, a local one about 340 MB'],
    gives: 'Every event, decision and checkpoint of a finished run, verified against its hash chain and replayed in the observatory.',
    not: 'It cannot change history: replays serve recorded decisions and never ask a model again.',
    classes: ['setup', 'reads'],
    steps: [
      'Install uv, get the code and run `uv sync`.',
      'Restore each run directory to artifacts/runs/v3/<run_id>/ (archive.sqlite, manifest.json, config.yaml, checksums.sha256).',
      'Check the hash chain and re-run ten years from genesis: `chronicles verify RUN --years 10`.',
      'Compute the gates and outcomes: `chronicles evaluate RUN`.',
      'Open the observatory: `replay RUN --open`, or `live --open` for every run.',
    ],
  },
  {
    id: 'B',
    name: 'Run a local-rules world',
    tagline: 'A new history from a seed, decided entirely by local rules. No model requests.',
    needs: ['uv and the code', 'a multi-core machine (the engine was built for 16 cores and 16 GB)', 'Laya weights only if you enable Laya'],
    gives: 'A complete, verifiable century of your own: births, deaths, farms, institutions and technologies under the same physics.',
    not: 'Season One’s local rules never read belief text, so a curriculum changes nothing here. This does not reproduce the philosophical intervention.',
    classes: ['setup', 'creates', 'reads'],
    steps: [
      'Build a config below with cognition mode local_only and a fresh run id and seed.',
      'Validate it locally with the project’s own loader.',
      'Start it detached and follow `chronicles status`; it runs in hours of CPU time.',
      'Pause at any month boundary, resume exactly from the checkpoint.',
      'Evaluate, verify and replay it like any recorded run.',
    ],
  },
  {
    id: 'C',
    name: 'Run a hybrid AI world',
    tagline: 'Scored situations decided by a language model through your own eligible client.',
    needs: ['everything in Path B', 'an eligible client you are already signed in to (Codex validated)', 'the patience of allowance windows: the run pauses and resumes around them'],
    gives: 'The design of the experiment: curricula read by a model, policies written by its replies, under equal request envelopes per society.',
    not: 'A new hybrid run is a new history, not a copy of Season One: model sampling alone made one region 136 people in one world and 40 in the other.',
    classes: ['creates', 'allowance', 'auth'],
    steps: [
      'Read the provider’s eligibility record and your plan’s limits.',
      'Check readiness with `providers check` (it sends no prompt).',
      'Optionally send one tiny probe request per service level.',
      'Start the run under its supervisor; it waits out allowance pauses and never buys credits.',
      'Record the result exactly as it comes out, including a stop or a pause.',
    ],
  },
];

function num(v: string): number {
  const n = Number(v);
  return v.trim() === '' || !Number.isFinite(n) ? Number.NaN : Math.trunc(n);
}

function NumField({ label, value, onChange, min, max, hint }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input className="input" type="number" inputMode="numeric" value={Number.isNaN(value) ? '' : value} min={min} max={max} onChange={(e) => onChange(num(e.target.value))} />
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

function ConfigBuilder({ cfg, setCfg, presetId, setPresetId }: { cfg: BuilderConfig; setCfg: (c: BuilderConfig) => void; presetId: string; setPresetId: (id: string) => void }) {
  const schema = useData<{ source: string; schema: object }>('reproduction/config-schema.json');
  const originals = useData<{ source: string; configs: Record<string, string> }>('reproduction/season-one-configs.json');
  const [view, setView] = useState<'yaml' | 'original'>('yaml');
  const yaml = useMemo(() => toYaml(cfg), [cfg]);
  const issues = useMemo(() => (schema.data ? validateConfig(schema.data.schema, toConfigObject(cfg)) : []), [schema.data, cfg]);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');
  const preset = PRESETS.find((p) => p.id === presetId);
  const original = preset?.file ? originals.data?.configs[preset.file] : undefined;

  const set = (patch: Partial<BuilderConfig>) => setCfg({ ...cfg, ...patch });
  const setCog = (patch: Partial<BuilderConfig['cognition']>) => setCfg({ ...cfg, cognition: { ...cfg.cognition, ...patch } });
  const setAtlas = (patch: Partial<BuilderConfig['world']['atlas']>) => setCfg({ ...cfg, world: { atlas: { ...cfg.world.atlas, ...patch } } });
  const file = `configs/experiments/${cfg.run_id || 'my-run'}.yaml`;

  return (
    <div className="builder">
      <div className="builder-form">
        <label className="field">
          <span>Start from</span>
          <select
            className="input"
            value={presetId}
            onChange={(e) => {
              const p = PRESETS.find((x) => x.id === e.target.value);
              setPresetId(e.target.value);
              if (p) setCfg(JSON.parse(JSON.stringify(p.config)) as BuilderConfig);
            }}
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {preset && <small className="field-hint">{preset.blurb}</small>}
        </label>

        <fieldset className="builder-set">
          <legend>Identity</legend>
          <div className="builder-grid">
            <label className="field">
              <span>Run id</span>
              <input className="input mono" value={cfg.run_id} onChange={(e) => set({ run_id: e.target.value })} spellCheck={false} />
              <small className="field-hint">Directory: artifacts/runs/v3/{cfg.run_id || '…'}/ (fixed by the CLI)</small>
            </label>
            <label className="field">
              <span>Profile</span>
              <select className="input" value={cfg.profile} onChange={(e) => set({ profile: e.target.value as BuilderConfig['profile'] })}>
                {['chronicles', 'genesis', 'eternity', 'null', 'reference', 'test'].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <NumField label="Random seed" value={cfg.seed} min={0} onChange={(seed) => set({ seed })} hint="Season One: 20261213. A new seed draws a new world history." />
          </div>
        </fieldset>

        <fieldset className="builder-set">
          <legend>Founding population and time</legend>
          <div className="builder-grid">
            <NumField label="Founders per society" value={cfg.founders_per_society} min={2} max={200} onChange={(n) => set({ founders_per_society: n })} />
            <NumField label="Horizon (years)" value={cfg.horizon_years} min={1} max={1000} onChange={(n) => set({ horizon_years: n })} />
            <NumField label="Checkpoint every (years)" value={cfg.checkpoint_every_years} min={1} onChange={(n) => set({ checkpoint_every_years: n })} />
            <NumField label="Frame every (days)" value={cfg.frame_every_days} min={6} onChange={(n) => set({ frame_every_days: n })} />
            <label className="field">
              <span>Time mode</span>
              <select className="input" value={cfg.time_mode} onChange={(e) => set({ time_mode: e.target.value as BuilderConfig['time_mode'] })}>
                <option value="adaptive">adaptive (event to event)</option>
                <option value="reference">reference (every day; for verification)</option>
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={cfg.engineering_test_data} onChange={(e) => set({ engineering_test_data: e.target.checked })} />
              <span>Engineering test data (not a research run)</span>
            </label>
          </div>
        </fieldset>

        <fieldset className="builder-set">
          <legend>Curricula, one per region</legend>
          <div className="builder-regions">
            {REGIONS.map((r, i) => (
              <label key={r} className="field">
                <span>{r}</span>
                <select
                  className="input"
                  value={cfg.treatments[i] ?? 'control'}
                  onChange={(e) => {
                    const t = [...cfg.treatments];
                    t[i] = e.target.value;
                    set({ treatments: t });
                  }}
                >
                  {TREATMENTS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="micro faint">Region k studies treatments[k]. Repeating a curriculum is allowed only in the null, test and reference profiles.</p>
        </fieldset>

        <fieldset className="builder-set">
          <legend>Cognition</legend>
          <div className="seg" role="group" aria-label="Cognition mode">
            {(['local_only', 'external', 'mock'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={cfg.cognition.mode === m} onClick={() => setCog({ mode: m })}>
                {m === 'local_only' ? 'Local rules' : m === 'external' ? 'Hybrid (model)' : 'Mock (engineering)'}
              </button>
            ))}
          </div>
          {cfg.cognition.mode === 'external' && (
            <div className="builder-grid" style={{ marginTop: '1rem' }}>
              <label className="field">
                <span>Provider</span>
                <select className="input" value={cfg.cognition.provider} onChange={(e) => setCog({ provider: e.target.value })}>
                  <option value="codex">codex — validated in Season One</option>
                  <option value="opencode">opencode — implemented, not validated</option>
                  <option value="antigravity">antigravity — prohibited</option>
                </select>
              </label>
              <NumField label="External request budget" value={cfg.cognition.external_budget} min={0} onChange={(n) => setCog({ external_budget: n })} hint="Hard cap for the whole run. Season One: 600." />
              <NumField label="Education passages per founder" value={cfg.cognition.education_passages} min={1} max={8} onChange={(n) => setCog({ education_passages: n })} />
              <NumField label="Contact reserve per society" value={cfg.cognition.contact_reserve_per_society} min={0} onChange={(n) => setCog({ contact_reserve_per_society: n })} />
            </div>
          )}
          {cfg.cognition.mode === 'external' && (
            <p className="micro faint">
              Service levels stay as in Season One (luna, terra, sol, and astra = sol at high effort); edit the YAML by hand to change models.
            </p>
          )}
          <div className="builder-grid" style={{ marginTop: '0.8rem' }}>
            <label className="check">
              <input
                type="checkbox"
                checked={cfg.cognition.laya_enabled}
                onChange={(e) => setCog({ laya_enabled: e.target.checked, laya_categories: e.target.checked ? ['conflict_response'] : [] })}
              />
              <span>Laya (local decision model, pinned weights)</span>
            </label>
            {cfg.cognition.laya_enabled && (
              <label className="check">
                <input type="checkbox" checked={cfg.cognition.laya_shadow} onChange={(e) => setCog({ laya_shadow: e.target.checked })} />
                <span>Score belief stance in shadow</span>
              </label>
            )}
          </div>
        </fieldset>

        <fieldset className="builder-set">
          <legend>Contact</legend>
          <div className="builder-grid">
            <NumField label="Contact year" value={cfg.world.atlas.contact_year} min={1} onChange={(n) => setAtlas({ contact_year: n })} hint="Passes and sea become passable." />
            <label className="field">
              <span>Contact introduction</span>
              <select className="input" value={cfg.world.atlas.contact_introduction} onChange={(e) => setAtlas({ contact_introduction: e.target.value as 'none' | 'nearest' })}>
                <option value="none">none (pre-registered: meet by exploring)</option>
                <option value="nearest">nearest (exploratory: told of neighbours)</option>
              </select>
            </label>
          </div>
        </fieldset>

        <label className="field">
          <span>Notes</span>
          <textarea className="input" rows={2} value={cfg.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="What this run is for." />
        </label>
      </div>

      <div className="builder-out">
        <div className="builder-status" aria-live="polite">
          {schema.loading && <span className="faint small">Loading the schema…</span>}
          {schema.error && <ErrorState error={schema.error} what="the config schema" />}
          {schema.data && (
            <span className={`valid-chip ${errors.length ? 'bad' : 'ok'}`}>
              {errors.length ? `✕ ${errors.length} error${errors.length > 1 ? 's' : ''}` : '✓ Valid'} against ExperimentV3Config
              {warnings.length > 0 && <span className="faint"> · {warnings.length} note{warnings.length > 1 ? 's' : ''}</span>}
            </span>
          )}
        </div>
        {issues.length > 0 && (
          <ul className="issues">
            {issues.map((i, k) => (
              <li key={k} className={`issue ${i.level}`}>
                <code>{i.path}</code> {i.message} <span className="issue-src">{i.source}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="seg" role="group" aria-label="Preview">
          <button type="button" aria-pressed={view === 'yaml'} onClick={() => setView('yaml')}>
            Generated YAML
          </button>
          <button type="button" aria-pressed={view === 'original'} onClick={() => setView('original')} disabled={!preset?.file}>
            Season One original
          </button>
        </div>
        {view === 'yaml' || !original ? (
          <CodeBlock
            code={yaml}
            title={file}
            lang="yaml"
            actions={
              <button type="button" className="btn small" onClick={() => download(`${cfg.run_id || 'my-run'}.yaml`, yaml, 'text/yaml')}>
                ↓ Download
              </button>
            }
          />
        ) : (
          <CodeBlock code={original} title={`configs/experiments/${preset?.file}`} lang="yaml (verbatim)" />
        )}
        <div className="builder-local">
          <p className="small muted">
            The browser checks the object behind this YAML against the real JSON Schema (exported from the pydantic model), the model’s own rules and
            the recorded provider eligibility. The authoritative check is the project’s loader, on your machine:
          </p>
          <CodeBlock code={`uv run python -c "from ethosutra.v3.config import load_config; print(load_config('${file}').hash())"`} title="Validate locally" lang="shell" />
        </div>
      </div>
    </div>
  );
}

export default function Reproduce() {
  const d = destination('/reproduce');
  usePageMeta(d?.title ?? 'Reproduction Laboratory', d?.description);
  useHashScroll();
  const [path, setPath] = useState<PathId>('B');
  const [harnessId, setHarnessId] = useState<HarnessId>('codex');
  const [presetId, setPresetId] = useState('mine-local');
  const [cfg, setCfg] = useState<BuilderConfig>(() => JSON.parse(JSON.stringify(PRESETS[0]!.config)) as BuilderConfig);
  const [objective, setObjective] = useState('');
  const [withYaml, setWithYaml] = useState(true);
  const [filter, setFilter] = useState<CommandClass | null>(null);
  const help = useData<{ source: string; help: Record<string, string> }>('reproduction/cli-help.json');

  const harness = HARNESSES.find((h) => h.id === harnessId)!;
  const configFile = `configs/experiments/${cfg.run_id || 'my-run'}.yaml`;
  const yaml = useMemo(() => toYaml(cfg), [cfg]);
  const prompt = buildPrompt({ harness, path, objective, configFile, runId: path === 'A' ? 'v3-chronicles-002' : cfg.run_id || 'my-run', yaml: withYaml && path !== 'A' ? yaml : null });
  const groups = commandGroups('v3-chronicles-002', cfg.run_id || 'my-run', configFile, CLONE_URL);

  const choosePath = (p: PathId) => {
    setPath(p);
    if (p === 'B' && cfg.cognition.mode === 'external') {
      setPresetId('mine-local');
      setCfg(JSON.parse(JSON.stringify(PRESETS[0]!.config)) as BuilderConfig);
    }
    if (p === 'C' && cfg.cognition.mode !== 'external') setCfg({ ...cfg, run_id: cfg.run_id === 'my-local-run' ? 'my-hybrid-run' : cfg.run_id, cognition: { ...PRESETS[1]!.config.cognition } });
  };
  const choosePreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPresetId(id);
    setCfg(JSON.parse(JSON.stringify(p.config)) as BuilderConfig);
    if (path !== 'A') setPath(p.config.cognition.mode === 'external' ? 'C' : 'B');
  };

  return (
    <div className="page lab">
      <section className="wb-hero" aria-labelledby="lab-title">
        <div className="wb-intro">
          <nav aria-label="Breadcrumb" className="breadcrumbs">
            <Link to="/">Ethosutra</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{d?.title ?? 'Reproduction Laboratory'}</span>
          </nav>
          <p className="eyebrow wb-eyebrow">{`${d?.num ?? 'XI'} · Reproduction Laboratory`}</p>
          <h1 id="lab-title" className="wb-title">
            Your machine. Your seed. <em>Your century.</em>
          </h1>
          <p className="wb-lead">
            Check Season One, replay it, or grow a world of your own. The bench writes the commands, the configuration and the brief for your coding assistant.
            You read them, and you decide what runs.
          </p>
          <ul className="lab-safety" aria-label="Safety">
            <li>
              <b>Nothing runs from here.</b> Every command is text you copy, read and decide to run yourself.
            </li>
            <li>
              <b>Never paste keys or tokens</b> into this site. It has no server and collects nothing.
            </li>
            <li>
              <b>Hybrid runs use your allowance,</b> on your own signed-in client. Ethosutra pauses before limits and never buys credits.
            </li>
          </ul>
        </div>
        <Workbench
          path={path}
          choosePath={choosePath}
          harnessId={harnessId}
          setHarnessId={setHarnessId}
          presetId={presetId}
          choosePreset={choosePreset}
          cfg={cfg}
          setCfg={setCfg}
          prompt={prompt}
          harness={harness}
        />
      </section>

      <section className="section tight wrap" aria-labelledby="paths-title">
        <SectionTitle num="01" kicker="Three ways in" id="paths">
          <span id="paths-title">Choose how far to go.</span>
        </SectionTitle>
        <div className="paths" role="radiogroup" aria-label="Reproduction path">
          {PATHS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={path === p.id}
              className={`path-card${path === p.id ? ' on' : ''}`}
              onClick={() => choosePath(p.id)}
            >
              <span className="path-letter" aria-hidden="true">
                {p.id}
              </span>
              <span className="path-name">{p.name}</span>
              <span className="path-tag">{p.tagline}</span>
              <span className="path-badges">
                {p.classes.map((c) => (
                  <ClassBadge key={c} c={c} compact />
                ))}
              </span>
            </button>
          ))}
        </div>
        {PATHS.filter((p) => p.id === path).map((p) => (
          <div key={p.id} className="path-detail">
            <div>
              <h3>
                Path {p.id} — {p.name}
              </h3>
              <dl className="kv path-kv">
                <dt>You need</dt>
                <dd>
                  <ul>
                    {p.needs.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </dd>
                <dt>You get</dt>
                <dd>{p.gives}</dd>
                <dt>It is not</dt>
                <dd>{p.not}</dd>
              </dl>
            </div>
            <ol className="path-steps">
              {p.steps.map((s, i) => (
                <li key={i}>{s.split('`').map((part, k) => (k % 2 ? <code key={k}>{part}</code> : part))}</li>
              ))}
            </ol>
            {p.id === 'A' && (
              <Caveat title="Where the archives are">
                <p>
                  The five Season One archives (about 1.2 GB, 1.56 million events) are not in the Git repository: <code>artifacts/runs</code> is
                  ignored, and the runs are kept in the creator’s offline Season One snapshot. They are <b>not published yet</b>. Until they are, Path A
                  works on runs you make yourself, and the derived datasets behind this website can be downloaded from the{' '}
                  <Link to="/archive#datasets">research archive</Link>.
                </p>
              </Caveat>
            )}
            {p.id === 'B' && (
              <Caveat title="What a local run cannot show">
                <p>
                  In Season One the local twin and the local neutral world were identical event for event through year 99: the local rules never read
                  the curricula. A local run studies the world’s mechanics, demography and chance, not philosophy.
                </p>
              </Caveat>
            )}
            {p.id === 'C' && (
              <Caveat title="A subscription is not unlimited inference">
                <p>
                  Season One’s three hybrid histories used 1,260 model requests in total. Ethosutra paces calls (24 s apart, two at a time), counts
                  every request it sends, pauses before the client’s limits and never retries around them. Plan limits are the provider’s, and they
                  change: read them before you start.
                </p>
              </Caveat>
            )}
          </div>
        ))}
      </section>

      <section className="section tight wrap" aria-labelledby="harness-title">
        <SectionTitle num="02" kicker="Bring your own coding harness" id="harness">
          <span id="harness-title">Your assistant builds; an eligible client decides.</span>
        </SectionTitle>
        <p className="lead harness-lead">
          A coding assistant helps you read, test and operate Ethosutra. Deciding for simulated people is a different use: only a client with a
          recorded eligibility decision may do it.
        </p>
        <div className="harnesses" role="radiogroup" aria-label="Coding harness">
          {HARNESSES.map((h) => (
            <button key={h.id} type="button" role="radio" aria-checked={h.id === harnessId} className={`harness${h.id === harnessId ? ' on' : ''}`} onClick={() => setHarnessId(h.id)}>
              <span className="harness-name">{h.name}</span>
              <span className={`elig elig-${h.inference.status}`}>{h.inference.label}</span>
            </button>
          ))}
        </div>
        <div className="harness-detail">
          <div className="harness-cols">
            <div>
              <h3>As an engineering assistant</h3>
              <p className="small muted">{harness.engineering}</p>
              <p className="small muted">
                It should read first: <span className="mono small">{harness.reads}</span>
              </p>
              {harness.install && (
                <CodeBlock code={harness.install.sh === harness.install.ps ? harness.install.sh : `# Windows\n${harness.install.ps}\n# macOS / Linux\n${harness.install.sh}`} title={`Install ${harness.name}`} lang="shell" />
              )}
              {harness.docs ? (
                <p className="micro faint">
                  Official documentation: <a href={harness.docs} rel="noreferrer noopener" target="_blank">{harness.docs.replace('https://', '')}</a> · install
                  commands checked against public documentation on {DOCS_CHECKED}; providers change them, so follow their docs.
                </p>
              ) : (
                <p className="micro faint">No installation command is given here: follow the tool’s own documentation.</p>
              )}
            </div>
            <div>
              <h3>As a simulation inference provider</h3>
              <p className={`elig-big elig-${harness.inference.status}`}>{harness.inference.label}</p>
              <p className="small muted">{harness.inference.detail}</p>
              <p className="micro faint">Source: src/ethosutra/gateway/eligibility.py and ADR 0007 (decisions of 2026-12-08). A change of terms requires updating the record before any use.</p>
            </div>
          </div>
        </div>

        <div className="prompt-builder" id="prompt">
          <div className="prompt-form">
            <h3>The engineering prompt</h3>
            <p className="small muted">
              A brief for your assistant, built from the repository’s own rules. It tells it to inspect before acting and to start nothing without
              your authorization.
            </p>
            <label className="field">
              <span>Research objective</span>
              <textarea
                className="input"
                rows={3}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                placeholder="e.g. Replay the experiment and verify its integrity gates; or run a new local world with seed 7 and compare its demography with Season One."
              />
            </label>
            <div className="row">
              <span className="small faint">Path</span>
              <div className="seg" role="group" aria-label="Path for the prompt">
                {(['A', 'B', 'C'] as PathId[]).map((p) => (
                  <button key={p} type="button" aria-pressed={path === p} onClick={() => choosePath(p)}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <label className="check">
              <input type="checkbox" checked={withYaml} onChange={(e) => setWithYaml(e.target.checked)} disabled={path === 'A'} />
              <span>Include the config from the builder below</span>
            </label>
          </div>
          <CodeBlock
            code={prompt}
            title={`Prompt for ${harness.name}`}
            lang="markdown"
            actions={
              <button type="button" className="btn small" onClick={() => download('ethosutra-prompt.md', prompt, 'text/markdown')}>
                ↓ Download
              </button>
            }
          />
        </div>
      </section>

      <section className="section tight wrap" aria-labelledby="builder-title">
        <SectionTitle num="03" kicker="Experiment configuration" id="config">
          <span id="builder-title">Compose a world, field by field.</span>
        </SectionTitle>
        <p className="lead harness-lead">
          Only parameters the engine defines are offered. The preview updates as you type and is validated in your browser against the real schema.
        </p>
        <ConfigBuilder cfg={cfg} setCfg={setCfg} presetId={presetId} setPresetId={setPresetId} />
      </section>

      <section className="section tight wrap" aria-labelledby="term-title">
        <SectionTitle num="04" kicker="Quickstart terminal" id="quickstart">
          <span id="term-title">Every command, labelled before you run it.</span>
        </SectionTitle>
        <div className="class-legend" role="group" aria-label="Filter by kind of command">
          {(Object.keys(CLASS_META) as CommandClass[]).map((c) => (
            <button key={c} type="button" aria-pressed={filter === c} onClick={() => setFilter(filter === c ? null : c)} className="class-filter">
              <ClassBadge c={c} />
              <span className="micro faint">{CLASS_META[c].desc}</span>
            </button>
          ))}
        </div>
        <Terminal groups={groups} filter={filter} />
        <div className="term-foot">
          <p className="small muted">
            <Claim kind="recorded" compact /> Every <code>ethosutra</code> command and option above appears in the CLI’s own <code>--help</code>, captured when
            this site’s data was exported{help.data ? ` (${Object.keys(help.data.help).length} help pages)` : ''}. Placeholders follow the builder: your run is{' '}
            <code>{cfg.run_id || 'my-run'}</code>; the recorded run is <code>v3-chronicles-002</code>.
          </p>
          <p className="small muted">
            <b>Tested environments.</b> Season One ran on Windows 11 with uv and PowerShell (Git Bash for the quality gate). The bash variants call the
            same Python CLI but were not exercised in Season One: treat macOS and Linux as untested. While this website was built, only the{' '}
            <code>--help</code> pages were run; no simulation was started.
          </p>
          {!REPO_URL && <p className="micro faint">The repository URL is a placeholder until the project is published.</p>}
        </div>
        {help.loading && <Loading label="Reading the CLI help" />}
        {help.data && (
          <details className="help-pages">
            <summary>The captured help pages ({Object.keys(help.data.help).length})</summary>
            {Object.entries(help.data.help).map(([k, v]) => (
              <details key={k} className="help-page">
                <summary className="mono">{k} --help</summary>
                <pre tabIndex={0}>{v.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).join('\n')}</pre>
              </details>
            ))}
          </details>
        )}
      </section>

      <section className="section tight wrap" aria-labelledby="elig-title">
        <SectionTitle num="05" kicker="Provider eligibility" id="eligibility">
          <span id="elig-title">Permission is recorded, never assumed.</span>
        </SectionTitle>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Provider eligibility, scrollable">
          <table className="data-table elig-table">
            <caption>From src/ethosutra/gateway/eligibility.py (decisions of 2026-12-08, read from each provider’s published terms at the time).</caption>
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Decision</th>
                <th scope="col">Conditions enforced in code</th>
                <th scope="col">Recorded uncertainty</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Codex CLI (codex exec)</th>
                <td>
                  <span className="elig elig-validated">permitted, bounded</span>
                </td>
                <td>Own sign-in only, no API key; standard tier; pause well before the client’s rolling usage windows run out and whenever purchased credits exist; never retry around a limit; tool-free isolated contexts.</td>
                <td>Terms forbid programmatic extraction without defining it; read as scraping outside the supported clients, not use of the official CLI’s non-interactive mode.</td>
              </tr>
              <tr>
                <th scope="row">OpenCode (opencode run)</th>
                <td>
                  <span className="elig elig-implemented">permitted, bounded</span>
                </td>
                <td>Free models only; a reply reporting any cost pauses the run; pause on the free-usage limit until the server’s retry time; one account; deny-all tool permissions.</td>
                <td>Free-model prompts may be used by the model providers; Ethosutra prompts contain no personal data. Never validated in a run.</td>
              </tr>
              <tr>
                <th scope="row">Antigravity (agy)</th>
                <td>
                  <span className="elig elig-prohibited">prohibited</span>
                </td>
                <td>Readiness checks only (binary, version, model list); no prompt is ever sent.</td>
                <td>The terms do not draw the line between a permitted subagent and a prohibited inference backend; deciding for simulated people is treated as the prohibited use.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="micro faint" style={{ marginTop: '1rem' }}>
          Public documentation checked on {DOCS_CHECKED}:{' '}
          <a href={EXTERNAL_DOCS.codex} target="_blank" rel="noreferrer noopener">
            Codex CLI
          </a>
          ,{' '}
          <a href={EXTERNAL_DOCS.opencode} target="_blank" rel="noreferrer noopener">
            OpenCode CLI
          </a>
          ,{' '}
          <a href={EXTERNAL_DOCS.uv} target="_blank" rel="noreferrer noopener">
            uv installation
          </a>
          . The eligibility decisions themselves are the project’s, dated 2026-12-08; re-read each provider’s current terms before use.
        </p>
      </section>

      <section className="section tight wrap lab-closing">
        <p className="display lab-closing-line">
          Record what happens. <em>Especially when it is not what you hoped.</em>
        </p>
        <p className="small muted">
          A new run is a new history. Report the years it reached, the requests it used, every gate, and the pauses — as Season One did with its{' '}
          {fmt(1260)} requests, its stopped first launch and its resume defect. <Link to="/methodology">How Season One was judged →</Link>
        </p>
      </section>
    </div>
  );
}

