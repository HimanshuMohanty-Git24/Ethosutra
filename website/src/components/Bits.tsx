import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { REGION_COLOR, RUN_BY_ID, curriculumOf, type Region, type RunId } from '../lib/runs';
import { Claim } from './Claim';

export function Loading({ label = 'Opening the archive' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div>
        <div className="orbit" style={{ margin: '0 auto 1rem' }} />
        {label}…
      </div>
    </div>
  );
}

export function ErrorState({ error, what = 'this part of the archive' }: { error: Error | undefined; what?: string }) {
  return (
    <div className="error-box" role="alert">
      <p className="eyebrow plain" style={{ color: 'var(--danger)' }}>
        Could not open {what}
      </p>
      <p className="small muted" style={{ marginTop: '0.6rem' }}>
        {error?.message ?? 'Unknown error.'} The site reads static files from <code>/data</code>; if you built it
        yourself, run <code>npm run data</code> first (see the website README).
      </p>
    </div>
  );
}

export function RegionTag({ run, region, showCurriculum = true }: { run: RunId; region: Region; showCurriculum?: boolean }) {
  const meta = RUN_BY_ID[run];
  return (
    <span className="rtag">
      <span className="rdot" style={{ ['--c' as string]: REGION_COLOR[region] }} aria-hidden="true" />
      <b>{region}</b>
      {showCurriculum && <i>{curriculumOf(meta, region)}</i>}
    </span>
  );
}

export function RunBadge({ run, short = false }: { run: RunId; short?: boolean }) {
  const m = RUN_BY_ID[run];
  return (
    <span className={`run-badge${m.exploratory ? ' exploratory' : ''}`} style={{ ['--c' as string]: m.color }}>
      <span className="run-badge-code">{m.code}</span>
      {!short && <span>{m.title}</span>}
      {m.exploratory && <span className="tag-exploratory">exploratory</span>}
    </span>
  );
}

/** A model-written reply, always labelled as such, with its archive id. */
export function ModelQuote({
  children,
  id,
  who,
  tier,
  run,
  seq,
}: {
  children: ReactNode;
  id: string;
  who?: ReactNode;
  tier?: string | null;
  run?: RunId;
  seq?: number | null;
}) {
  return (
    <figure className="model-quote">
      <blockquote>
        <p>{children}</p>
      </blockquote>
      <figcaption>
        <span className="mq-label">Model-written reply{tier ? ` · ${tier}` : ''}</span>
        {who && <span className="mq-who">{who}</span>}
        <code className="mq-id">
          {id.startsWith('reply:') ? id : `reply:${id}`}
          {run && seq ? ` · ${RUN_BY_ID[run].code} #${seq}` : ''}
        </code>
      </figcaption>
    </figure>
  );
}

/** Adds .in when the element scrolls into view (CSS handles the transition; reduced motion shows it at once). */
export function useReveal<T extends HTMLElement>(threshold = 0.15) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      el.classList.add('in');
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      },
      { threshold, rootMargin: '0px 0px -8% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return ref;
}

export function Reveal({ children, as: As = 'div', className = '', delay = 0 }: { children: ReactNode; as?: 'div' | 'section' | 'li' | 'figure'; className?: string; delay?: number }) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <As ref={ref as never} className={`reveal ${className}`} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </As>
  );
}

/** Tracks whether an element is on screen (for pausing animation and WebGL). */
export function useInView<T extends HTMLElement>(rootMargin = '0px') {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting), { rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin]);
  return [ref, inView] as const;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('no-motion')),
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduced(mq.matches || document.documentElement.classList.contains('no-motion'));
    mq.addEventListener('change', on);
    window.addEventListener('ethosutra:motion', on);
    return () => {
      mq.removeEventListener('change', on);
      window.removeEventListener('ethosutra:motion', on);
    };
  }, []);
  return reduced;
}

export function PageHero({
  eyebrow,
  title,
  lead,
  crumbs,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  lead?: ReactNode;
  crumbs?: { to?: string; label: string }[];
  children?: ReactNode;
}) {
  return (
    <header className="page-hero wrap">
      {crumbs && (
        <nav aria-label="Breadcrumb" className="breadcrumbs">
          <Link to="/">Ethosutra</Link>
          {crumbs.map((c, i) => (
            <span key={i} style={{ display: 'contents' }}>
              <span aria-hidden="true">/</span>
              {c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <p className="eyebrow" style={{ marginTop: crumbs ? '2.2rem' : 0 }}>
        {eyebrow}
      </p>
      <h1>{title}</h1>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </header>
  );
}

/** A short caution set in the margin: the limitation is part of the content, not a footnote. */
export function Caveat({ children, title = 'What this does not show' }: { children: ReactNode; title?: string }) {
  return (
    <aside className="caveat">
      <p className="caveat-title">
        <Claim kind="unsupported" compact /> {title}
      </p>
      <div className="caveat-body">{children}</div>
    </aside>
  );
}

export function SectionTitle({ num, kicker, children, id }: { num?: string; kicker?: string; children: ReactNode; id?: string }) {
  return (
    <div className="section-title" id={id}>
      {(num || kicker) && (
        <p className="eyebrow">
          {num && <span className="section-num">{num}</span>}
          {kicker}
        </p>
      )}
      <h2>{children}</h2>
    </div>
  );
}

export function useCopy(): [string | null, (text: string, key?: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string, key = 'copied') => {
    const done = () => {
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1600);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text) && done());
    else if (fallbackCopy(text)) done();
  };
  return [copied, copy];
}
function fallbackCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
