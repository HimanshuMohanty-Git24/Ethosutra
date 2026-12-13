// The quickstart's command catalogue. Every `ethosutra` command and option below appears in the CLI help captured
// by the export pipeline (public/data/reproduction/cli-help.json) or in the final report's reproduction section;
// nothing here is run by the website. Each command carries the classes a reader needs before running it.

export type CommandClass = 'setup' | 'local' | 'reads' | 'creates' | 'allowance' | 'auth';

export const CLASS_META: Record<CommandClass, { label: string; short: string; desc: string }> = {
  setup: { label: 'Changes your environment', short: 'setup', desc: 'Installs a tool, clones code or installs packages.' },
  local: { label: 'Local only', short: 'local', desc: 'Runs on your machine; no model, no recorded history touched.' },
  reads: { label: 'Reads recorded history', short: 'reads history', desc: 'Opens a run archive read-only (it may write a report beside it). No model calls.' },
  creates: { label: 'Creates or advances an experiment', short: 'new experiment', desc: 'Starts, advances, pauses or branches a run of your own. Ask before you run it.' },
  allowance: { label: 'May consume model allowance', short: 'uses allowance', desc: 'Sends requests to your own signed-in model client and counts against its limits.' },
  auth: { label: 'Requires existing sign-in', short: 'needs sign-in', desc: 'Needs a client you have already signed in to yourself. The website never sees credentials.' },
};

export type Shell = 'powershell' | 'bash';

export interface Cmd {
  id: string;
  title: string;
  ps: string;
  sh: string;
  classes: CommandClass[];
  note?: string;
}

export interface CmdGroup {
  id: string;
  title: string;
  intro: string;
  cmds: Cmd[];
}

const same = (s: string) => ({ ps: s, sh: s });

export function commandGroups(history: string, run: string, config: string, clone: string): CmdGroup[] {
  return [
    {
      id: 'setup',
      title: 'Environment',
      intro: 'Python ≥ 3.11 through uv. Node.js is only needed to rebuild the dashboard or this website.',
      cmds: [
        {
          id: 'uv',
          title: 'Install uv (the project’s Python manager)',
          ps: 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"',
          sh: 'curl -LsSf https://astral.sh/uv/install.sh | sh',
          classes: ['setup'],
          note: 'From uv’s documentation; check it before piping any script into a shell.',
        },
        {
          id: 'clone',
          title: 'Get the code',
          ...same(`git clone ${clone} ethosutra\ncd ethosutra`),
          classes: ['setup'],
          note: clone.startsWith('<') ? 'The repository is not public yet: the URL is a placeholder until it is published.' : undefined,
        },
        { id: 'sync', title: 'Install the packages', ...same('uv sync --extra analysis --extra corpus'), classes: ['setup'] },
        {
          id: 'check',
          title: 'Run the quality gate (ruff, mypy --strict, pytest)',
          ps: 'bash scripts/check.sh > check.log 2>&1',
          sh: 'bash scripts/check.sh > check.log 2>&1',
          classes: ['local'],
          note: 'On Windows this needs Git Bash on the PATH. Read check.log afterwards; never pipe the gate.',
        },
        { id: 'doctor', title: 'Interpreter, packages, corpus integrity and providers', ...same('uv run ethosutra doctor'), classes: ['local'] },
      ],
    },
    {
      id: 'history',
      title: 'Recorded history (Path A)',
      intro: 'Read-only. These need a run archive under artifacts/runs/v3/<run_id>/.',
      cmds: [
        { id: 'status', title: 'A run’s recorded status', ...same(`uv run ethosutra chronicles status ${history}`), classes: ['reads'] },
        {
          id: 'verify',
          title: 'Verify the hash chain and re-run ten years from genesis',
          ...same(`uv run ethosutra chronicles verify ${history} --years 10`),
          classes: ['reads'],
          note: 'Replays recorded decisions; it never asks a model again.',
        },
        {
          id: 'evaluate',
          title: 'Integrity gates and descriptive outcomes',
          ...same(`uv run ethosutra chronicles evaluate ${history}`),
          classes: ['reads'],
          note: 'Writes its report to RUN/evaluation (or --out).',
        },
        { id: 'replay', title: 'Open the observatory over a recorded run', ...same(`uv run ethosutra replay ${history} --open`), classes: ['reads'], note: 'Serves on 127.0.0.1:8766. No inference and no controls.' },
        {
          id: 'live',
          title: 'Ethosutra Live (all runs)',
          ...same('uv run ethosutra live --open'),
          classes: ['reads'],
          note: 'Loopback only (port 8765). Its pause, stop and resume controls act on runs, so leave them alone over the Season One archives.',
        },
        {
          id: 'resumecheck',
          title: 'Check that a resume reproduces the uninterrupted history',
          ...same(`uv run python scripts/v3_resume_check.py ${history} 60 3`),
          classes: ['reads'],
          note: 'Arguments: RUN AT_YEAR [YEARS]. Works on a copy; no model calls.',
        },
      ],
    },
    {
      id: 'local',
      title: 'A local-rules run (Path B)',
      intro: 'No model requests. The local rules never read belief text, so this does not reproduce the philosophical intervention.',
      cmds: [
        {
          id: 'laya',
          title: 'Optional: where the pinned Laya weights live',
          ps: '$env:ETHOSUTRA_LAYA_DIR = "D:\\models\\laya-55cf4c4"',
          sh: 'export ETHOSUTRA_LAYA_DIR="$HOME/models/laya-55cf4c4"',
          classes: ['setup'],
          note: 'Only for configs with laya_enabled: true. Default folder: %LOCALAPPDATA%\\ethosutra\\models\\laya-55cf4c4 (or XDG_DATA_HOME). A Laya-enabled run refuses to start without the weights.',
        },
        {
          id: 'startlocal',
          title: 'Start your run in the background',
          ...same(`uv run ethosutra chronicles start ${config} --detach`),
          classes: ['creates'],
          note: 'Writes artifacts/runs/v3/<run_id>/ (log: runner.log).',
        },
        { id: 'statuslocal', title: 'Follow its progress', ...same(`uv run ethosutra chronicles status ${run}`), classes: ['reads'] },
        { id: 'pause', title: 'Pause at the next month boundary (a checkpoint is written)', ...same(`uv run ethosutra chronicles pause ${run} --reason operator`), classes: ['creates'] },
        { id: 'resume', title: 'Resume from the last checkpoint', ...same(`uv run ethosutra chronicles resume ${run} --detach`), classes: ['creates'], note: 'Recorded decisions are replayed, never asked again.' },
        { id: 'stop', title: 'Stop it for good', ...same(`uv run ethosutra chronicles stop ${run} --reason operator`), classes: ['creates'] },
      ],
    },
    {
      id: 'hybrid',
      title: 'A hybrid run with a model (Path C)',
      intro: 'Uses your own signed-in client within its limits. Ethosutra pauses before limits; it never switches provider or buys credits.',
      cmds: [
        { id: 'plist', title: 'Eligibility record and installation of every provider', ...same('uv run ethosutra providers list'), classes: ['local'], note: 'No network, no inference.' },
        {
          id: 'pcheck',
          title: 'Readiness: binary, version, sign-in, models, allowance',
          ...same('uv run ethosutra providers check'),
          classes: ['auth'],
          note: 'Reads your client’s sign-in state and allowance. Sends no prompt.',
        },
        {
          id: 'probe',
          title: 'One tiny request per service level',
          ...same('uv run ethosutra chronicles probe --tiers luna'),
          classes: ['allowance', 'auth'],
          note: 'Reads the allowance before and after. Writes research/reports/v3-provider-probe.json unless you pass --out.',
        },
        {
          id: 'starthybrid',
          title: 'Start the hybrid run under its supervisor',
          ...same(`uv run ethosutra chronicles start ${config} --detach`),
          classes: ['creates', 'allowance', 'auth'],
          note: 'The supervisor waits out allowance pauses for up to --max-wait-hours (default 72).',
        },
        {
          id: 'resumehybrid',
          title: 'Resume after a pause',
          ...same(`uv run ethosutra chronicles resume ${run} --detach`),
          classes: ['creates', 'allowance', 'auth'],
        },
      ],
    },
    {
      id: 'results',
      title: 'Evaluate and export',
      intro: 'After a run finishes: the gates, the evidence pack and this website’s datasets, all from the archives.',
      cmds: [
        { id: 'evalout', title: 'Gates and outcomes into a folder of your choice', ...same(`uv run ethosutra chronicles evaluate ${history} --out results/${history}`), classes: ['reads'] },
        {
          id: 'evidence',
          title: 'Season One evidence pack (per-run JSON)',
          ...same(
            'uv run python scripts/v3_chronicle_evidence.py v3-chronicles-002 v3-null-hybrid v3-chronicles-local v3-null-local v3-chronicles-002-contact --out research/season-one/evidence',
          ),
          classes: ['reads'],
          note: 'Needs all five Season One archives.',
        },
        {
          id: 'site',
          title: 'Regenerate and check this website’s datasets',
          ...same('uv run python website/pipeline/export_site_data.py\nuv run python website/pipeline/check_site_data.py'),
          classes: ['reads'],
          note: 'Opens the archives read-only and writes website/public/data/ only.',
        },
      ],
    },
  ];
}
