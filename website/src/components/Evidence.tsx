import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { dataUrl } from '../lib/data';
import { RUN_BY_ID, type RunId } from '../lib/runs';
import { Claim, type ClaimKind } from './Claim';

export interface EvidenceSpec {
  /** stable id, used for deep links: #evidence-<id> */
  id: string;
  title: string;
  claim?: ClaimKind;
  definition: ReactNode;
  runs: RunId[];
  timeRange: string;
  source: ReactNode;
  limitations?: ReactNode[];
  downloads?: { label: string; path: string }[];
  children?: ReactNode;
}

/** An archive drawer: the records behind a claim or a chart, one click away and deep-linkable. */
export function Evidence({ spec, label = 'Evidence' }: { spec: EvidenceSpec; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === `#evidence-${spec.id}`) setOpen(true);
  }, [spec.id]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button type="button" className="evidence-btn" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="evidence-btn-icon" aria-hidden="true">
          ⌸
        </span>
        {label}
      </button>
      <dialog
        ref={ref}
        className="evidence-drawer"
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === ref.current) setOpen(false);
        }}
      >
        {open && (
          <div className="evidence-inner">
            <header>
              <p className="eyebrow plain">Evidence drawer</p>
              <h2 id={titleId}>{spec.title}</h2>
              {spec.claim && <Claim kind={spec.claim} />}
              <button type="button" className="evidence-close" onClick={() => setOpen(false)} aria-label="Close evidence">
                ×
              </button>
            </header>
            <dl className="evidence-card">
              <dt>Metric</dt>
              <dd>{spec.definition}</dd>
              <dt>Run{spec.runs.length > 1 ? 's' : ''}</dt>
              <dd>
                {spec.runs.map((r) => (
                  <span key={r} className="evidence-run">
                    <code>{r}</code> <span className="muted">— {RUN_BY_ID[r].title}</span>
                    {RUN_BY_ID[r].exploratory && <span className="tag-exploratory">exploratory</span>}
                  </span>
                ))}
              </dd>
              <dt>Time range</dt>
              <dd>{spec.timeRange}</dd>
              <dt>Source</dt>
              <dd>{spec.source}</dd>
              {spec.limitations && spec.limitations.length > 0 && (
                <>
                  <dt>Limitations</dt>
                  <dd>
                    <ul>
                      {spec.limitations.map((l, i) => (
                        <li key={i}>{l}</li>
                      ))}
                    </ul>
                  </dd>
                </>
              )}
              {spec.downloads && spec.downloads.length > 0 && (
                <>
                  <dt>Data</dt>
                  <dd className="row">
                    {spec.downloads.map((d) => (
                      <a key={d.path} className="btn small" href={dataUrl(d.path)} download>
                        ↓ {d.label}
                      </a>
                    ))}
                  </dd>
                </>
              )}
            </dl>
            {spec.children && <div className="evidence-body">{spec.children}</div>}
            <p className="micro faint evidence-link">
              Direct link: <code>#evidence-{spec.id}</code>
            </p>
          </div>
        )}
      </dialog>
    </>
  );
}

/** An event citation in the report's form: [002 #149547]. */
export function Cite({ code, seq, title }: { code: string; seq: number | null | undefined; title?: string }) {
  if (seq === null || seq === undefined) return null;
  return (
    <span className="cite" title={title ?? `Event ${seq.toLocaleString('en-GB')} in the ${code} archive (SELECT * FROM events WHERE seq = ${seq})`}>
      [{code} #{seq}]
    </span>
  );
}
