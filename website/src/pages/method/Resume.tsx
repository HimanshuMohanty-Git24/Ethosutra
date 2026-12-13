import { useEffect, useState } from 'react';
import { useInView, usePrefersReducedMotion } from '../../components/Bits';
import type { RunData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { RUNS, type RunId } from '../../lib/runs';

// The resume defect, drawn from its recorded cause: `imitate` drew a role model's priority changes in
// stored key order. A running world stores them in the engine's order (PRIORITIES in v3/policy.py); a
// checkpoint stores keys sorted, so a resumed world drew the same chances onto different priorities.

const ENGINE = ['security', 'family', 'community', 'knowledge', 'craft', 'exploration', 'status', 'leisure', 'devotion'];
const SORTED = [...ENGINE].sort();
const STEP_MS = 1100;

export function ResumeDefect({ runs }: { runs: Partial<Record<RunId, RunData>> }) {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>();
  const [k, setK] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (reduced || held || !inView) return;
    const id = window.setInterval(() => setK((x) => (x + 1) % ENGINE.length), STEP_MS);
    return () => window.clearInterval(id);
  }, [reduced, held, inView]);

  const resumes = RUNS.flatMap((r) =>
    (runs[r.id]?.sessions ?? []).filter((s) => s.resumed_from_t).map((s) => ({ run: r, t: s.resumed_from_t!, commit: s.git_commit.slice(0, 7) })),
  );

  const row = (label: string, order: string[], cls: string) => (
    <div className={`rd-row ${cls}`}>
      <span className="rd-rl">{label}</span>
      <ol className="rd-chips">
        {order.map((p, i) => (
          <li key={p} className={i === k ? 'now' : ''}>
            <button type="button" onClick={() => (setK(i), setHeld(true))} aria-label={`Draw ${i + 1}: ${p}`} aria-pressed={i === k}>
              <span className="rd-i mono">{i + 1}</span> {p}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <div className="rd" ref={ref}>
      <div className="rd-head">
        <h3 className="method-h3">The resume defect</h3>
        <p className="small muted">
          When a person imitates a role model, the engine draws changes to their priorities one by one, in the order the priorities are stored. Draw{' '}
          <b className="mono">{k + 1}</b> lands on <b>{ENGINE[k]}</b> in a world that has run without a pause, and on <b>{SORTED[k]}</b> in a world loaded from a
          checkpoint, which stores keys alphabetically. The same chances fell on different priorities, and the resumed history drifted from the uninterrupted one.
        </p>
      </div>
      {row('Running world · engine order', ENGINE, 'run')}
      {row('Loaded from a checkpoint · sorted', SORTED, 'load')}
      <dl className="rd-facts">
        <div>
          <dt>Resumed runs, read from the run summaries</dt>
          <dd>
            {resumes.length === 0
              ? 'Reading…'
              : resumes.map((x) => (
                  <span key={`${x.run.id}-${x.t}`} className="rd-res">
                    <b className="mono">{x.run.code}</b> resumed at day {fmt(x.t)} (end of year {fmt(Math.round(x.t / 360))}) on commit{' '}
                    <span className="mono">{x.commit}</span>
                  </span>
                ))}
          </dd>
        </div>
        <div>
          <dt>Affected</dt>
          <dd>
            The Local Twin’s year 100. The Contact Branch from its first day: its first difference from the Experiment is an imitation at the start of year 60,
            before any contact event. Both histories are kept as recorded.
          </dd>
        </div>
        <div>
          <dt>Unaffected</dt>
          <dd>
            The Experiment and the Local Neutral world ran without a pause. The Neutral World ran on the fixed code and restarted from day 0, never from a
            checkpoint.
          </dd>
        </div>
        <div>
          <dt>Fixed 2026-12-11 · commit 9639250 · ADR 0009 rule (d)</dt>
          <dd>
            Draws now follow the fixed engine order, which leaves uninterrupted runs unchanged. Resumed copies reproduce the uninterrupted histories exactly, every
            event and every end-of-year hash, from 12 checkpoints (16 simulated years).
          </dd>
        </div>
      </dl>
      <p className="micro faint">Recorded in: protocol v3-chronicles, entries of 2026-12-11 · src/ethosutra/v3/policy.py (PRIORITIES) · run.json → sessions</p>
    </div>
  );
}
