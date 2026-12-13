// Engineering harnesses (coding assistants that help you build and operate Ethosutra) and their separate status as
// simulation inference providers, from src/ethosutra/gateway/eligibility.py and ADR 0007 (decisions of 2026-12-08).

import { EXTERNAL_DOCS } from './links';

export type HarnessId = 'claude-code' | 'codex' | 'opencode' | 'antigravity' | 'other';

export interface Harness {
  id: HarnessId;
  name: string;
  launch: string;
  docs: string | null;
  install: { ps: string; sh: string } | null;
  engineering: string;
  inference: { status: 'validated' | 'implemented' | 'prohibited' | 'none'; label: string; detail: string };
  reads: string;
}

export const HARNESSES: Harness[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    launch: 'claude',
    docs: EXTERNAL_DOCS.claudeCode,
    install: null,
    engineering: 'An engineering assistant in your terminal or editor. The repository is set up for it: CLAUDE.md points to the working rules.',
    inference: {
      status: 'none',
      label: 'Not an inference provider',
      detail: 'Ethosutra’s gateway has no Claude Code backend. Use it to read, change, test and operate the code, not to decide for simulated people.',
    },
    reads: 'CLAUDE.md, which points to AGENTS.md (the working rules) and PROJECT_STATUS.md.',
  },
  {
    id: 'codex',
    name: 'Codex CLI',
    launch: 'codex',
    docs: EXTERNAL_DOCS.codex,
    install: { ps: 'npm install -g @openai/codex', sh: 'npm install -g @openai/codex' },
    engineering: 'An engineering assistant, and separately the client Ethosutra calls non-interactively (codex exec) for hybrid runs.',
    inference: {
      status: 'validated',
      label: 'Validated in Season One',
      detail:
        'Permitted within your own plan’s included limits: no API key, standard service tier, pauses well before the client’s rolling usage windows run out, and pauses whenever purchased credits are present (the client could spend them automatically). Every hybrid run of Season One used it.',
    },
    reads: 'AGENTS.md and PROJECT_STATUS.md.',
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    launch: 'opencode',
    docs: EXTERNAL_DOCS.opencode,
    install: { ps: 'npm install -g opencode-ai', sh: 'curl -fsSL https://opencode.ai/install | bash' },
    engineering: 'An engineering assistant. Ethosutra can also call it non-interactively (opencode run) with free models.',
    inference: {
      status: 'implemented',
      label: 'Implemented, not validated',
      detail:
        'Permitted with free models only (opencode/*-free); a reply reporting any cost pauses the run. The account’s free-usage limit was reached before any request succeeded, so no Ethosutra run has used it.',
    },
    reads: 'AGENTS.md and PROJECT_STATUS.md.',
  },
  {
    id: 'antigravity',
    name: 'Google Antigravity',
    launch: 'agy',
    docs: null,
    install: null,
    engineering: 'Usable as an engineering assistant under its own terms.',
    inference: {
      status: 'prohibited',
      label: 'Prohibited as an inference backend',
      detail:
        'Its Additional Terms, item 6(b), prohibit “repurposing the Antigravity harness to act as a raw model proxy for an external agent loop or inference backend”. Generating the decisions of simulated individuals is treated as that use, so Ethosutra only checks its readiness and never sends it a prompt.',
    },
    reads: 'AGENTS.md and PROJECT_STATUS.md.',
  },
  {
    id: 'other',
    name: 'Another assistant',
    launch: '<your assistant>',
    docs: null,
    install: null,
    engineering: 'Any terminal coding assistant that can read files and run commands with your approval.',
    inference: {
      status: 'none',
      label: 'No eligibility record',
      detail: 'Ethosutra records eligibility per provider before any use; an unlisted client has no gateway and no permission. CLI support alone is not permission.',
    },
    reads: 'AGENTS.md and PROJECT_STATUS.md.',
  },
];

export type PathId = 'A' | 'B' | 'C';

export interface PromptInput {
  harness: Harness;
  path: PathId;
  objective: string;
  configFile: string;
  runId: string;
  yaml: string | null;
}

/** The engineering prompt: an instruction to the visitor's own assistant, grounded in the repository's rules. */
export function buildPrompt(p: PromptInput): string {
  const pathText: Record<PathId, string> = {
    A: `Path A — explore recorded history (read-only). Restore the run archive(s) under artifacts/runs/v3/<run_id>/, then verify and replay them (chronicles status, chronicles verify RUN --years 10, chronicles evaluate RUN, replay RUN). Make no model requests and create no runs.`,
    B: `Path B — a local-rules run (no model requests). Prepare ${p.configFile} with cognition.mode local_only, validate it, estimate CPU time and disk, and only then start it with \`uv run ethosutra chronicles start ${p.configFile} --detach\`. Remember that Season One's local rules never read belief text: this run does not reproduce the philosophical intervention.`,
    C: `Path C — a hybrid run with a model. Use only a provider whose record in src/ethosutra/gateway/eligibility.py permits it (Season One validated Codex; OpenCode is implemented but unvalidated; Antigravity is prohibited as an inference backend). Check readiness with \`uv run ethosutra providers check\` (sends no prompt), and explain how many requests ${p.configFile} may send and what that means for my allowance before anything is started.`,
  };
  const lines = [
    `You are helping me reproduce or extend Ethosutra, an artificial-life research instrument, on my own computer.`,
    ``,
    `My objective: ${p.objective.trim() || '(describe your research objective here)'}`,
    `Chosen path: ${pathText[p.path]}`,
    ``,
    `Work in this order, and stop to ask me before any step marked [ask]:`,
    `1. Inspect the repository and its documentation first: ${p.harness.reads} Then README.md, research/season-one/final-report.md (§9 Reproduction), docs/decisions/0009–0013 and research/protocols/v3-chronicles.md. Follow AGENTS.md's rules throughout.`,
    `2. Verify the environment: Python ≥ 3.11 through uv, \`uv sync --extra analysis --extra corpus\`, then \`uv run ethosutra doctor\`. Report what is missing instead of working around it.`,
    `3. Respect provider terms and limits. Never use a paid API, buy credits, switch accounts or providers, or retry around a limit. Never print or commit credentials.`,
    `4. Validate the proposed configuration (${p.configFile}) with the project's own loader — \`uv run python -c "from ethosutra.v3.config import load_config; print(load_config('${p.configFile}').hash())"\` — and explain any error before editing it. Use only fields ExperimentV3Config defines and only CLI options shown by \`--help\`; never invent flags.`,
    `5. Run the automated tests: \`bash scripts/check.sh > check.log 2>&1\`, then read check.log. Do not pipe the gate.`,
    `6. Estimate the computational requirements (CPU time, memory — Laya needs about 2–3 GB per process — disk for the archive, and model requests for a hybrid run) and tell me before starting.`,
    `7. [ask] Start an experiment only after I explicitly authorize it. Run ids must not reuse a Season One run id.`,
    `8. Record genuine results only: read every number from the run's archive (chronicles status, chronicles evaluate) and keep the run's manifest, config and logs with it.`,
    `9. Preserve reproducibility: do not edit configs, code or recorded archives of a running or finished run; a change is a new run with a new id. Verify finished runs with \`uv run ethosutra chronicles verify ${p.runId} --years 10\`.`,
    `10. Never fabricate historical outcomes, conversations or individuals, and never present a local-rules or exploratory run as the pre-registered experiment.`,
  ];
  if (p.yaml) {
    lines.push('', `Proposed configuration for ${p.configFile} (a draft from the Ethosutra website; validate it before use):`, '```yaml', p.yaml.trimEnd(), '```');
  }
  return lines.join('\n') + '\n';
}
