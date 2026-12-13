// The opening exhibit of the Six Peoples page: the same land six times, one clock, and each people's recorded
// century unfolding on it — where they settled, how many lived, what they wrote, discovered and founded.

import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import { useData, type RunData } from '../../lib/data';
import { CURRICULA, CURRICULUM_ORDER, REGION_COLOR, REGION_OF_CURRICULUM, type Curriculum, type Region, type RunId } from '../../lib/runs';
import { fmt, techName } from '../../lib/format';
import { popSeries } from '../compare/data';
import { LAST_MONTH, useClock, useClockInstance, type Clock } from './clock';
import { frameAt, useFrames } from './frames';
import { useLand, type Template } from './land';
import { ClockBar, EventStrip, RegionMap, Trajectory, useAutoplay, type StripEvent, type StripKind } from './Portrait';

const EXP: RunId = 'v3-chronicles-002';
const HYB: RunId = 'v3-null-hybrid';

export interface TechsFile {
  techs: { id: string; name: string }[];
}
export function useTechNames(): (id: string) => string {
  const { data } = useData<TechsFile>('world/techs.json');
  return useMemo(() => {
    const m = new Map((data?.techs ?? []).map((t) => [t.id, t.name]));
    return (id: string) => m.get(id) ?? techName(id);
  }, [data]);
}

export const EVENT_KINDS: StripKind[] = [
  { key: 'text', label: 'texts written', color: '#d4bc84', shape: 'tick' },
  { key: 'disc', label: 'first discoveries', color: '#f1ebdd', shape: 'diamond' },
  { key: 'inst', label: 'institutions founded', color: '#7aa6c8', shape: 'dot' },
];

const CARD_KINDS: StripKind[] = EVENT_KINDS.map((k) => ({ ...k, label: k.label.split(' ')[k.key === 'disc' ? 1 : 0]! }));

export function regionEvents(d: RunData, r: Region, name: (id: string) => string): StripEvent[] {
  const who = (n: string | null) => n ?? 'a founder';
  return [
    ...d.texts.filter((x) => x.region === r).map((x) => ({ t: x.t, kind: 'text', title: `A text written by ${who(x.name)}, year ${x.year}` })),
    ...d.discoveries.filter((x) => x.region === r && x.first_in_region).map((x) => ({ t: x.t, kind: 'disc', title: `${name(x.tech)}, first found by ${who(x.name)}, year ${x.year}` })),
    ...d.institutions.filter((x) => x.region === r).map((x) => ({ t: x.t, kind: 'inst', title: `${x.name ?? 'An institution'} founded by ${who(x.founder_name)}, year ${x.year}` })),
  ];
}

/** Keep the frames of the clock's month (and the next decade) loading; returns the version to redraw on. */
export function useFollowFrames(clock: Clock, runs: RunId[]) {
  const { ensure, version } = useFrames(runs);
  useEffect(() => {
    ensure(clock.month);
    return clock.subscribe(() => ensure(clock.month));
  }, [clock, ensure]);
  return version;
}

function AliveNow({ clock, d, r, version }: { clock: Clock; d: RunData; r: Region; version: number }) {
  const month = useClock(clock, (s) => s.month);
  const f = frameAt(EXP, month);
  void version;
  const k = Number(r.slice(1)) - 1;
  const alive = month >= LAST_MONTH ? d.end.population[r] : (f?.regions[k]?.[0] ?? popSeries(d, r)[Math.floor(month / 12)] ?? 0);
  const settlements = f ? f.settlements.filter(([, tile]) => Math.floor(tile / 1024) === k && tile < 6144).length : null;
  return (
    <p className="lc-alive">
      <span className="numeral">{fmt(alive)}</span>
      <span className="lc-alive-l">
        alive{settlements !== null && (
          <>
            {' · '}
            {settlements} {settlements === 1 ? 'settlement' : 'settlements'}
          </>
        )}
      </span>
    </p>
  );
}

function LandCard({ c, tpl, exp, hyb, clock, version, yMax, name }: { c: Curriculum; tpl: Template; exp: RunData; hyb: RunData; clock: Clock; version: number; yMax: number; name: (id: string) => string }) {
  const r = REGION_OF_CURRICULUM[c];
  const meta = CURRICULA[c];
  const color = REGION_COLOR[r];
  const events = useMemo(() => regionEvents(exp, r, name), [exp, r, name]);
  return (
    <article className="land-card" style={{ ['--c' as string]: color }} aria-labelledby={`lc-${c}`}>
      <div className="lc-map">
        <RegionMap
          tpl={tpl}
          run={exp}
          runId={EXP}
          region={r}
          color={color}
          clock={clock}
          version={version}
          label={`Region ${r} of the experiment on the century clock: the shared land, its recorded settlements and people at work`}
        />
        <span className="lc-code mono" aria-hidden="true">
          {r}
        </span>
      </div>
      <div className="lc-body">
        <h2 id={`lc-${c}`} className="lc-name">
          <Link to={`/civilizations/${c}`}>
            The <em>{meta.adjective}</em> curriculum
          </Link>
        </h2>
        <AliveNow clock={clock} d={exp} r={r} version={version} />
        <Trajectory
          clock={clock}
          height={58}
          hint={false}
          className="lc-traj"
          yMax={yMax}
          label={`Population of region ${r}: experiment against the same region of the neutral world, years 0 to 100`}
          series={[
            { id: 'hyb', label: 'neutral', color: 'rgba(241,235,221,0.55)', values: popSeries(hyb, r), dash: '3 3', width: 1.3 },
            { id: 'exp', label: 'experiment', color, values: popSeries(exp, r), width: 2 },
          ]}
        />
        <EventStrip clock={clock} events={events} kinds={CARD_KINDS} rows={false} label={`Texts, first discoveries and institutions of region ${r} over the century`} className="lc-strip" />
        <p className="lc-end micro">
          <span>
            end <b>{fmt(exp.end.population[r])}</b>
          </span>
          <span className="faint">
            neutral world, same land: <b>{fmt(hyb.end.population[r])}</b>
          </span>
          <Link to={`/civilizations/${c}`} className="lc-go" aria-label={`Enter the history of region ${r}, the ${meta.adjective} curriculum`}>
            Enter →
          </Link>
        </p>
      </div>
    </article>
  );
}

export function SixLands({ runs, num, title }: { runs: Partial<Record<RunId, RunData>>; num: string; title: string }) {
  const clock = useClockInstance(LAST_MONTH, 3);
  const { tpl } = useLand();
  const version = useFollowFrames(clock, [EXP]);
  const name = useTechNames();
  const stage = useRef<HTMLDivElement>(null);
  useAutoplay(clock, stage, !!tpl);
  const exp = runs[EXP],
    hyb = runs[HYB];
  const yMax = exp && hyb ? Math.max(...(['r1', 'r2', 'r3', 'r4', 'r5', 'r6'] as Region[]).flatMap((r) => [...popSeries(exp, r), ...popSeries(hyb, r)])) : 1;
  return (
    <section className="six-stage" aria-labelledby="six-title">
      <div className="six-head wrap full">
        <div className="six-title">
          <p className="eyebrow">
            {num} · {title}
          </p>
          <h1 id="six-title">
            Six peoples. <em>One land, read six ways.</em>
          </h1>
        </div>
        <div className="six-intro">
          <p className="six-lead">
            The same 32 × 32 valley, six times. The same twenty founders, landing on the same tile on day 0. Only what they read was
            different. Press play and watch six histories separate.
          </p>
          <ClockBar clock={clock} label="Year of the century" className="six-clock" />
        </div>
      </div>
      <div className="six-grid wrap full" ref={stage}>
        {tpl && exp && hyb ? (
          CURRICULUM_ORDER.map((c) => <LandCard key={c} c={c} tpl={tpl} exp={exp} hyb={hyb} clock={clock} version={version} yMax={yMax} name={name} />)
        ) : (
          <p className="six-wait mono micro faint">Surveying six regions…</p>
        )}
      </div>
      <p className="wrap full render-note micro six-note">
        <Claim kind="recorded" compact /> Settlements, people at work, populations and events are the experiment’s monthly frames and
        records (<code>v3-chronicles-002</code>); dashed lines are the same region of the neutral world, where everyone read the control
        texts. <b>Rendering:</b> relief shading, contour lines, the glow of a settlement and the photographic ground texture (CC0, Poly
        Haven) are drawn for legibility; the land itself is the recorded template. Gold cross: the founding site. Dashed rings:
        settlements abandoned by that month.
      </p>
    </section>
  );
}
