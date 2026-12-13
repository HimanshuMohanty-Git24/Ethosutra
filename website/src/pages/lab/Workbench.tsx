// The first viewport of /reproduce: a working bench. Choose a path, a coding harness and a world; the bench validates
// the configuration against the exported JSON Schema and writes the commands, the YAML and the engineering prompt, each
// one copyable. It writes text only: nothing on this page runs, and nothing is sent anywhere.
import { useMemo, useState } from 'react';
import { useData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { commandGroups, type Cmd } from './commands';
import { PRESETS, toConfigObject, toYaml, type BuilderConfig } from './config';
import { HARNESSES, type Harness, type HarnessId, type PathId } from './harness';
import { CLONE_URL } from './links';
import { CodeBlock, download } from './ui';
import { validateConfig } from './validate';

const PATH_LABEL: Record<PathId, { name: string; sub: string }> = {
  A: { name: 'Replay recorded history', sub: 'verify and explore; no model, no new history' },
  B: { name: 'Run a local-rules world', sub: 'a new century from your seed; no model requests' },
  C: { name: 'Run a hybrid AI world', sub: 'a language model decides scored moments, through your own client' },
};

type Tab = 'commands' | 'yaml' | 'prompt';
type Shell = 'powershell' | 'bash';

function script(cmds: Cmd[], shell: Shell): string {
  return cmds
    .map((c) => {
      const body = shell === 'powershell' ? c.ps : c.sh;
      return `# ${c.title}\n${body}`;
    })
    .join('\n\n');
}

export interface WorkbenchProps {
  path: PathId;
  choosePath: (p: PathId) => void;
  harnessId: HarnessId;
  setHarnessId: (h: HarnessId) => void;
  presetId: string;
  choosePreset: (id: string) => void;
  cfg: BuilderConfig;
  setCfg: (c: BuilderConfig) => void;
  prompt: string;
  harness: Harness;
}

export function Workbench({ path, choosePath, harnessId, setHarnessId, presetId, choosePreset, cfg, setCfg, prompt, harness }: WorkbenchProps) {
  const schema = useData<{ source: string; schema: object }>('reproduction/config-schema.json');
  const [tab, setTab] = useState<Tab>('commands');
  const [shell, setShell] = useState<Shell>('powershell');
  const yaml = useMemo(() => toYaml(cfg), [cfg]);
  const issues = useMemo(() => (schema.data ? validateConfig(schema.data.schema, toConfigObject(cfg)) : []), [schema.data, cfg]);
  const errors = issues.filter((i) => i.level === 'error');
  const runId = cfg.run_id || 'my-run';
  const configFile = `configs/experiments/${runId}.yaml`;
  const groups = commandGroups('v3-chronicles-002', runId, configFile, CLONE_URL);
  const pick = (id: string) => groups.find((g) => g.id === id)?.cmds ?? [];
  const setup = pick('setup').filter((c) => c.id !== 'check');
  const cmds: Cmd[] =
    path === 'A'
      ? [...setup, ...pick('history').slice(0, 4)]
      : path === 'B'
        ? [...setup, ...pick('local').filter((c) => !/laya/i.test(c.id)), ...pick('results').slice(0, 1)]
        : [...setup, ...pick('hybrid'), ...pick('results').slice(0, 1)];
  const commandText = script(cmds, shell);
  const presets = PRESETS.filter((p) => (path === 'C' ? p.config.cognition.mode === 'external' : path === 'B' ? p.config.cognition.mode !== 'external' : true));
  const hybrid = cfg.cognition.mode === 'external';
  const provider = harness.inference.status === 'validated' || harness.inference.status === 'implemented';

  return (
    <div className="wb" role="region" aria-label="Laboratory workbench">
      <div className="wb-head">
        <span className="wb-light" aria-hidden="true" />
        <span className="mono micro">ETHOSUTRA · LABORATORY BENCH</span>
        <span className="spacer" />
        <span className="micro faint">writes text only · runs nothing</span>
      </div>

      <div className="wb-controls">
        <fieldset className="wb-step">
          <legend>
            <span className="wb-n">1</span> Path
          </legend>
          <div className="wb-paths" role="radiogroup" aria-label="Path">
            {(['A', 'B', 'C'] as PathId[]).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={path === p} className={`wb-path${path === p ? ' on' : ''}`} onClick={() => choosePath(p)}>
                <b>{p}</b>
                <span>{PATH_LABEL[p].name}</span>
                <small>{PATH_LABEL[p].sub}</small>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="wb-step">
          <legend>
            <span className="wb-n">2</span> Coding harness
          </legend>
          <div className="wb-harness" role="radiogroup" aria-label="Coding harness for the bench">
            {HARNESSES.map((h) => (
              <button key={h.id} type="button" role="radio" aria-checked={h.id === harnessId} className={`wb-chip${h.id === harnessId ? ' on' : ''}`} onClick={() => setHarnessId(h.id)}>
                <i className={`elig-dot elig-${h.inference.status}`} aria-hidden="true" /> {h.name}
              </button>
            ))}
          </div>
          <p className="micro wb-elig">
            As a simulation provider: <span className={`elig elig-${harness.inference.status}`}>{harness.inference.label}</span>
          </p>
        </fieldset>

        <fieldset className="wb-step">
          <legend>
            <span className="wb-n">3</span> World
          </legend>
          <div className="wb-world">
            <label className="field">
              <span>Start from</span>
              <select className="input" value={presets.some((p) => p.id === presetId) ? presetId : ''} onChange={(e) => choosePreset(e.target.value)} aria-label="Simulation profile to start from">
                {!presets.some((p) => p.id === presetId) && <option value="">Your edited world</option>}
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Seed of your world</span>
              <input
                className="input mono"
                type="number"
                inputMode="numeric"
                value={Number.isNaN(cfg.seed) ? '' : cfg.seed}
                min={0}
                onChange={(e) => setCfg({ ...cfg, seed: e.target.value.trim() === '' ? Number.NaN : Math.trunc(Number(e.target.value)) })}
              />
            </label>
            <label className="field">
              <span>Run name</span>
              <input className="input mono" value={cfg.run_id} spellCheck={false} onChange={(e) => setCfg({ ...cfg, run_id: e.target.value })} />
            </label>
          </div>
        </fieldset>
      </div>

      <div className={`wb-status${errors.length ? ' bad' : ''}`} aria-live="polite">
        {schema.loading ? (
          <span>Loading the schema…</span>
        ) : errors.length ? (
          <span>
            ✕ {errors.length} {errors.length === 1 ? 'problem' : 'problems'}: {errors[0]!.message} <a href="#config">fix it in the builder ↓</a>
          </span>
        ) : (
          <span>✓ Valid configuration</span>
        )}
        <span className="wb-facts mono micro">
          {cfg.profile} · {cfg.treatments.length} regions × {fmt(cfg.founders_per_society)} founders · {fmt(cfg.horizon_years)} years ·{' '}
          {hybrid ? `hybrid, at most ${fmt(cfg.cognition.external_budget)} model requests` : 'local rules, 0 model requests'}
        </span>
      </div>

      <div className="wb-tabs">
        <div className="wb-tablist" role="tablist" aria-label="Bench output">
          {(
            [
              ['commands', 'Commands'],
              ['yaml', 'Config YAML'],
              ['prompt', `Prompt for ${harness.name}`],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" id={`wb-tab-${id}`} aria-selected={tab === id} aria-controls="wb-panel" className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'commands' && (
          <span className="wb-shell seg" role="group" aria-label="Shell">
            <button type="button" aria-pressed={shell === 'powershell'} onClick={() => setShell('powershell')}>
              PowerShell
            </button>
            <button type="button" aria-pressed={shell === 'bash'} onClick={() => setShell('bash')}>
              bash
            </button>
          </span>
        )}
      </div>
      <div className="wb-panel" id="wb-panel" role="tabpanel" aria-labelledby={`wb-tab-${tab}`}>
        {tab === 'commands' && <CodeBlock code={commandText} title={`Path ${path}: ${PATH_LABEL[path].name.toLowerCase()}`} lang={shell === 'powershell' ? 'PowerShell' : 'bash (untested in Season One)'} />}
        {tab === 'yaml' && (
          <CodeBlock
            code={yaml}
            title={configFile}
            lang="yaml"
            actions={
              <button type="button" className="btn small" onClick={() => download(`${runId}.yaml`, yaml, 'text/yaml')}>
                ↓ Download
              </button>
            }
          />
        )}
        {tab === 'prompt' && (
          <CodeBlock
            code={prompt}
            title={`Engineering prompt for ${harness.name}`}
            lang="markdown"
            actions={
              <button type="button" className="btn small" onClick={() => download('ethosutra-prompt.md', prompt, 'text/markdown')}>
                ↓ Download
              </button>
            }
          />
        )}
      </div>

      <p className="wb-foot small">
        {path === 'C' ? (
          provider ? (
            <>
              <b>Budget.</b> A hybrid run asks the model only for scored moments, inside a fixed budget ({fmt(cfg.cognition.external_budget)} requests here; each Season One
              world had 600, 100 per society), paced 24 seconds apart through your own signed-in {harness.name}. It pauses before the client’s limits and never
              buys credits.
            </>
          ) : (
            <>
              <b>{harness.name} cannot decide for simulated people.</b> {harness.inference.detail} Use it to build and operate the run; the decisions need an eligible
              client (Codex CLI validated, OpenCode implemented for free models only).
            </>
          )
        ) : path === 'B' ? (
          <>
            <b>No allowance needed.</b> The local rules decide everything, so a local run makes no model request and never contacts a provider.
          </>
        ) : (
          <>
            <b>Read-only.</b> Replays serve recorded decisions and refuse any new request. The Season One archives are not published yet; Path A works on runs you make
            yourself.
          </>
        )}
      </p>
    </div>
  );
}
