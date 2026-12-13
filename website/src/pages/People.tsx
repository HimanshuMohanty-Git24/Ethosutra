import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Caveat, ErrorState, Loading, RegionTag } from '../components/Bits';
import { Claim } from '../components/Claim';
import { PersonGlyph } from '../components/Glyph';
import { FLAG } from '../lib/data';
import { REGION_COLOR, REGIONS, RUNS, RUN_BY_SLUG, curriculumOf, type Region } from '../lib/runs';
import { fmt } from '../lib/format';
import { destination } from '../lib/site';
import Loom from './people/Loom';
import Constellation from './people/Constellation';
import { FLAG_LABELS, lifeSpanShort, personPath, usePeopleArchive, type Person } from './people/model';
import '../styles/pages/people.css';

type SortKey = 'index' | 'name' | 'born' | 'died' | 'age' | 'children' | 'gen';
const SORTS: { key: SortKey; label: string }[] = [
  { key: 'index', label: 'Archive order' },
  { key: 'name', label: 'Name' },
  { key: 'born', label: 'Born' },
  { key: 'died', label: 'Died' },
  { key: 'age', label: 'Age' },
  { key: 'children', label: 'Children' },
  { key: 'gen', label: 'Generation' },
];

const ROW_H = 64;

/** Renders only the rows near the viewport, so a world of 4,801 people stays light. */
function WindowedList({ people, runSlug }: { people: Person[]; runSlug: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const [range, setRange] = useState<[number, number]>([0, 40]);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const start = Math.max(0, Math.floor(-r.top / ROW_H) - 8);
        const end = Math.min(people.length, start + Math.ceil(window.innerHeight / ROW_H) + 16);
        setRange((old) => (old[0] === start && old[1] === end ? old : [start, end]));
      });
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, [people.length]);

  const run = RUN_BY_SLUG[runSlug]!;
  const slice = people.slice(range[0], range[1]);
  return (
    <ol className="plist" ref={ref} style={{ height: people.length * ROW_H }} aria-label={`${fmt(people.length)} people`}>
      {slice.map((p, k) => {
        const i = range[0] + k;
        const share = ((p.deathT ?? 36000) - Math.max(0, p.birthT)) / 36000;
        return (
          <li key={p.id} style={{ top: i * ROW_H }} aria-posinset={i + 1} aria-setsize={people.length}>
            <Link to={personPath(runSlug, p.id)} className="prow">
              <PersonGlyph id={p.id} region={p.region} generation={p.gen} lifeShare={share} alive={p.alive} founder={p.founder} size={38} />
              <span className="prow-name">
                <b>{p.name}</b>
                <code>{p.id}</code>
              </span>
              <span className="prow-region">
                <RegionTag run={run.id} region={p.region} />
              </span>
              <span className="prow-life mono">{lifeSpanShort(p)}</span>
              <span className="prow-age">
                {p.alive ? <span className="alive-dot" title="Alive at the end" /> : null}
                {p.age} <span className="faint">yrs</span>
              </span>
              <span className="prow-kids">
                {p.children} <span className="faint">{p.children === 1 ? 'child' : 'children'}</span>
              </span>
              <span className="prow-flags">
                {FLAG_LABELS.filter((f) => f.key !== 'alive_at_end' && f.key !== 'founder' && p.flags & FLAG[f.key]).map((f) => (
                  <span key={f.key} className={`ptag ptag-${f.key}`}>
                    {f.short}
                  </span>
                ))}
                {p.founder && <span className="ptag ptag-founder">founder</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export default function People() {
  const dest = destination('/people')!;
  usePageMeta(dest.title, dest.description);
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const runSlug = RUN_BY_SLUG[sp.get('run') ?? ''] ? sp.get('run')! : 'experiment';
  const run = RUN_BY_SLUG[runSlug]!;
  const { archive, loading, error } = usePeopleArchive(run.id);

  const q = sp.get('q') ?? '';
  const regions = (sp.get('regions') ?? '').split(',').filter((r): r is Region => (REGIONS as string[]).includes(r));
  const sex = sp.get('sex') ?? '';
  const status = sp.get('status') ?? '';
  const gen = sp.get('gen') ?? '';
  const flags = (sp.get('flags') ?? '').split(',').filter((f) => f in FLAG) as (keyof typeof FLAG)[];
  const sort = (sp.get('sort') as SortKey) || 'index';
  const desc = sp.get('dir') === 'desc';

  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(sp);
    if (v === null || v === '') next.delete(k);
    else next.set(k, v);
    setSp(next, { replace: true, preventScrollReset: true });
  };
  const toggleIn = (k: string, list: string[], v: string) => set(k, (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]).join(','));

  const [query, setQuery] = useState(q);
  useEffect(() => setQuery(q), [q]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (query !== q) set('q', query.trim());
    }, 180);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const maxGen = useMemo(() => (archive ? Math.max(...archive.people.map((p) => p.gen)) : 0), [archive]);

  const filtered = useMemo(() => {
    if (!archive) return [];
    const needle = q.trim().toLowerCase();
    let out = archive.people.filter((p) => {
      if (needle && !p.name.toLowerCase().includes(needle) && !p.id.toLowerCase().includes(needle)) return false;
      if (regions.length && !regions.includes(p.region)) return false;
      if (sex && p.sex !== sex) return false;
      if (status === 'alive' && !p.alive) return false;
      if (status === 'died' && p.alive) return false;
      if (gen !== '' && p.gen !== Number(gen)) return false;
      for (const f of flags) if (!(p.flags & FLAG[f])) return false;
      return true;
    });
    const key: Record<SortKey, (p: Person) => number | string> = {
      index: (p) => p.i,
      name: (p) => p.name,
      born: (p) => p.birthT,
      died: (p) => p.deathT ?? Infinity,
      age: (p) => p.age,
      children: (p) => p.children,
      gen: (p) => p.gen,
    };
    const f = key[sort] ?? key.index;
    out = [...out].sort((a, b) => {
      const x = f(a),
        y = f(b);
      const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number);
      return (desc ? -c : c) || a.i - b.i;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archive, q, sp]);

  const stats = useMemo(() => {
    if (!archive) return null;
    const ppl = archive.people;
    return {
      total: ppl.length,
      founders: ppl.filter((p) => p.founder).length,
      born: ppl.filter((p) => !p.founder).length,
      alive: ppl.filter((p) => p.alive).length,
      maxAge: Math.max(...ppl.map((p) => p.age)),
    };
  }, [archive]);

  const highlight = useMemo(() => {
    if (!archive) return null;
    if (filtered.length === archive.people.length) return null;
    return new Set(filtered.map((p) => p.id));
  }, [archive, filtered]);

  const anyFilter = !!(q || regions.length || sex || status || gen || flags.length);

  return (
    <div className="page people-page">
      <section className="people-hero" aria-labelledby="people-title">
        <div className="phx-intro">
          <nav aria-label="Breadcrumb" className="breadcrumbs">
            <Link to="/">Ethosutra</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{dest.title}</span>
          </nav>
          <p className="eyebrow">{`${dest.num} · ${dest.title}`}</p>
          <h1 id="people-title">
            Every life, <em>recorded.</em>
          </h1>
          <p className="phx-lead">
            Each point is one simulated person of <b>{run.title}</b>
            {stats ? <>: {fmt(stats.total)} lives, from the {fmt(stats.founders)} founders at the centre outwards to the end of year 100</> : null}. The
            sector is the region, the distance from the centre is the day of birth, and gold marks the {stats ? fmt(stats.alive) : ''} still alive at the end.
          </p>
        </div>
        <div className="phx-controls">
          <div className="run-picker" role="group" aria-label="Choose a world">
            {RUNS.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={r.slug === runSlug}
                className={`run-pick${r.exploratory ? ' exploratory' : ''}`}
                style={{ ['--c' as string]: r.color }}
                onClick={() => {
                  const next = new URLSearchParams(sp);
                  next.set('run', r.slug);
                  next.delete('gen');
                  setSp(next, { replace: true, preventScrollReset: true });
                }}
              >
                <span className="rp-code">{r.code}</span>
                <span className="rp-title">{r.title}</span>
                <span className="rp-sub">{r.subtitle}</span>
                {r.exploratory && <span className="tag-exploratory">exploratory</span>}
              </button>
            ))}
          </div>
          {run.caveat && <p className="small muted run-caveat">{run.caveat}</p>}
          {run.slug === 'contact' && (
            <p className="small muted run-caveat">Its people up to year 60 are the experiment’s people: the branch began from the experiment’s state on day 21,240.</p>
          )}
          {run.slug === 'local-neutral' && (
            <p className="small muted run-caveat">Its people match the local twin’s event for event through year 99; only the day-0 belief text differs.</p>
          )}
          {stats && (
            <dl className="people-stats">
              <div>
                <dt>People ever alive</dt>
                <dd className="numeral">{fmt(stats.total)}</dd>
              </div>
              <div>
                <dt>Founders</dt>
                <dd className="numeral">{fmt(stats.founders)}</dd>
              </div>
              <div>
                <dt>Born in the world</dt>
                <dd className="numeral">{fmt(stats.born)}</dd>
              </div>
              <div>
                <dt>Alive at day 36,000</dt>
                <dd className="numeral">{fmt(stats.alive)}</dd>
              </div>
              <div>
                <dt>Longest life</dt>
                <dd className="numeral">
                  {stats.maxAge}
                  <small> yrs</small>
                </dd>
              </div>
            </dl>
          )}
        </div>
        <div className="phx-sky">
          {archive ? (
            <Constellation
              archive={archive}
              highlight={highlight}
              onOpen={(id) => navigate(personPath(runSlug, id))}
              label={`Constellation of the ${fmt(archive.people.length)} people of ${run.title}${highlight ? `, ${fmt(filtered.length)} matching the filters` : ''}`}
              curriculum={(r) => curriculumOf(run, r)}
            />
          ) : (
            <Loading label="Opening the hall" />
          )}
          <p className="phx-legend micro">
            <span className="lg-dot alive" /> alive at the end <span className="lg-dot dead" /> died (region colour) <span className="lg-dot founder" /> founder ·{' '}
            <Claim kind="recorded" compact /> births, deaths and parents · <Claim kind="artistic" compact label="Layout" /> position inside a family’s band. Hover or use the
            arrow keys to trace a family.
          </p>
        </div>
      </section>

      <section className="wrap people-filters" aria-label="Search and filters">
        <div className="pf-row">
          <label className="field pf-search">
            <span>Search by name or id</span>
            <input className="input" type="search" placeholder="e.g. Fadatun, r1-p0007" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label className="field">
            <span>Sex</span>
            <select className="input" value={sex} onChange={(e) => set('sex', e.target.value)}>
              <option value="">All</option>
              <option value="f">Female</option>
              <option value="m">Male</option>
            </select>
          </label>
          <label className="field">
            <span>Status at the end</span>
            <select className="input" value={status} onChange={(e) => set('status', e.target.value)}>
              <option value="">All</option>
              <option value="alive">Alive at day 36,000</option>
              <option value="died">Died</option>
            </select>
          </label>
          <label className="field">
            <span>Generation</span>
            <select className="input" value={gen} onChange={(e) => set('gen', e.target.value)}>
              <option value="">All</option>
              {Array.from({ length: maxGen + 1 }, (_, g) => (
                <option key={g} value={g}>
                  {g === 0 ? '0 · founders' : g}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span id="sort-label">Sort</span>
            <div className="pf-sort">
              <select className="input" aria-labelledby="sort-label" value={sort} onChange={(e) => set('sort', e.target.value === 'index' ? '' : e.target.value)}>
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button type="button" className="btn small" onClick={() => set('dir', desc ? '' : 'desc')} aria-label={desc ? 'Sort ascending' : 'Sort descending'}>
                {desc ? '↓' : '↑'}
              </button>
            </div>
          </div>
        </div>
        <div className="pf-row pf-chips">
          <span className="pf-label">Region</span>
          {REGIONS.map((r) => (
            <button key={r} type="button" className="chip" aria-pressed={regions.includes(r)} style={{ ['--c' as string]: REGION_COLOR[r] }} onClick={() => toggleIn('regions', regions, r)}>
              <span className="rdot" aria-hidden="true" /> {r} <i>{curriculumOf(run, r)}</i>
            </button>
          ))}
        </div>
        <div className="pf-row pf-chips">
          <span className="pf-label">Recorded roles</span>
          {FLAG_LABELS.filter((f) => f.key !== 'alive_at_end').map((f) => (
            <button key={f.key} type="button" className="chip" aria-pressed={flags.includes(f.key)} onClick={() => toggleIn('flags', flags, f.key)}>
              {f.label}
            </button>
          ))}
          {anyFilter && (
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                const next = new URLSearchParams();
                next.set('run', runSlug);
                setQuery('');
                setSp(next, { replace: true, preventScrollReset: true });
              }}
            >
              Clear filters ×
            </button>
          )}
        </div>
      </section>

      {loading && !archive && <Loading label="Opening the hall" />}
      {error && (
        <div className="wrap">
          <ErrorState error={error} what="the people of this world" />
        </div>
      )}

      {archive && (
        <>
          <section className="wrap full loom-section" aria-labelledby="loom-title">
            <div className="loom-head">
              <div>
                <p className="eyebrow">The loom of lives</p>
                <h2 id="loom-title">
                  {fmt(filtered.length)} {filtered.length === 1 ? 'life' : 'lives'}, <em>one thread each.</em>
                </h2>
              </div>
              <p className="small muted">
                <Claim kind="recorded" compact /> Birth and death days from the run’s final checkpoint. Filters above
                {highlight ? ' brighten the matching threads.' : ' select the threads shown.'} Wheel or pinch to zoom, drag to
                pan, click a thread to open that life.
              </p>
            </div>
            <Loom archive={archive} people={archive.people} highlight={highlight} onOpen={(id) => navigate(personPath(runSlug, id))} height={typeof window !== 'undefined' && window.innerWidth < 700 ? 440 : 560} />
          </section>

          <section className="wrap people-results" aria-labelledby="list-title">
            <div className="pr-head">
              <h2 id="list-title" className="pr-title">
                {fmt(filtered.length)} <span className="muted">of {fmt(archive.people.length)} people</span>
              </h2>
              <p className="micro faint">
                Identity marks are abstract — drawn from each id, generation and lifespan. They are not portraits.
              </p>
            </div>
            {filtered.length ? (
              <WindowedList people={filtered} runSlug={runSlug} />
            ) : (
              <p className="muted empty">No one in this world matches these filters.</p>
            )}
          </section>

          <section className="wrap section tight">
            <Caveat title="Who these people are">
              <p>
                They are simulated agents: names are generated, lives are the output of the engine’s rules and, in the hybrid
                worlds, of a language model deciding scored situations. We make no claim that they were conscious. Nothing here describes any
                real person or tradition.
              </p>
            </Caveat>
          </section>
        </>
      )}
    </div>
  );
}
