// The opening of a people's page: its region on the century clock beside its population, its record of events and
// the ledger of what it found and founded first. All marks are the experiment's records for that region.

import { useMemo, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import type { RunData } from '../../lib/data';
import { REGIONS, REGION_COLOR, type Region, type RunId } from '../../lib/runs';
import { fmt } from '../../lib/format';
import { distinctTechs, popSeries, rangeBand, total } from '../compare/data';
import { LAST_MONTH, useClock, useClockInstance, type Clock } from './clock';
import { frameAt } from './frames';
import { useLand } from './land';
import { ClockBar, EventStrip, RegionMap, Trajectory, useAutoplay, type StripKind } from './Portrait';
import { EVENT_KINDS, regionEvents, useFollowFrames, useTechNames } from './SixLands';

const EXP: RunId = 'v3-chronicles-002';
const HYB: RunId = 'v3-null-hybrid';

const STAGE_KINDS: StripKind[] = [...EVENT_KINDS, { key: 'hard', label: 'droughts, harsh winters, epidemics (every world)', color: 'rgba(241,235,221,0.5)', shape: 'tick' }];

function NowReadout({ clock, d, r, version }: { clock: Clock; d: RunData; r: Region; version: number }) {
  const month = useClock(clock, (s) => s.month);
  void version;
  const k = Number(r.slice(1)) - 1;
  const f = frameAt(EXP, month);
  const done = month >= LAST_MONTH ? 100 : Math.floor(month / 12);
  const alive = month >= LAST_MONTH ? d.end.population[r] : (f?.regions[k]?.[0] ?? popSeries(d, r)[done] ?? 0);
  const settlements = f ? f.settlements.filter(([, tile, p]) => tile < 6144 && Math.floor(tile / 1024) === k && p > 0).length : null;
  const sumTo = (arr: number[]) => arr.slice(0, done).reduce((s, v) => s + v, 0);
  const items: [string, ReactNode][] = [
    ['alive', fmt(alive)],
    ['settlements', settlements === null ? '…' : fmt(settlements)],
    [done ? `born, years 1–${done}` : 'born', fmt(sumTo(d.annual.births[r]))],
    [done ? `died, years 1–${done}` : 'died', fmt(sumTo(d.annual.deaths[r]))],
  ];
  return (
    <dl className="cs-now">
      {items.map(([kk, v], i) => (
        <div key={kk} className={i === 0 ? 'lead-stat' : undefined}>
          <dt>{kk}</dt>
          <dd className="numeral">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Firsts({ d, r }: { d: RunData; r: Region }) {
  const name = useTechNames();
  const disc = d.discoveries.filter((x) => x.region === r && x.first_in_region).sort((a, b) => a.t - b.t);
  const inst = d.institutions.filter((x) => x.region === r).sort((a, b) => a.t - b.t);
  const texts = d.texts.filter((x) => x.region === r).sort((a, b) => a.t - b.t);
  const person = (id: string, n: string | null) => (
    <Link to={`/people/experiment/${id}`} className="ff-who">
      {n ?? id}
    </Link>
  );
  return (
    <div className="cs-firsts">
      <div className="ff-lane">
        <p className="ff-h mono micro">
          <i className="sk sk-diamond" style={{ ['--c' as string]: '#f1ebdd' }} aria-hidden="true" /> First found here · {disc.length}
        </p>
        <ol className="ff-list">
          {disc.map((x) => (
            <li key={x.seq}>
              <span className="ff-y mono">y{x.year}</span> <b>{name(x.tech)}</b> {person(x.person, x.name)}
              {x.new_to_world && <span className="ff-tag micro">first in the world</span>}
            </li>
          ))}
        </ol>
      </div>
      <div className="ff-lane">
        <p className="ff-h mono micro">
          <i className="sk sk-dot" style={{ ['--c' as string]: '#7aa6c8' }} aria-hidden="true" /> Institutions founded · {inst.length}
        </p>
        <ol className="ff-list">
          {inst.map((x) => (
            <li key={x.iid}>
              <span className="ff-y mono">y{x.year}</span> <b>{x.name ?? 'An institution'}</b> {person(x.founder, x.founder_name)}
              {x.dissolved && <span className="ff-tag micro">dissolved</span>}
            </li>
          ))}
        </ol>
      </div>
      <div className="ff-lane">
        <p className="ff-h mono micro">
          <i className="sk sk-tick" style={{ ['--c' as string]: '#d4bc84' }} aria-hidden="true" /> Texts written · {texts.length}
        </p>
        {texts.length ? (
          <p className="ff-text small">
            The first in year {texts[0]!.year} by {person(texts[0]!.person, texts[0]!.name)}; the last in year {texts[texts.length - 1]!.year}. Written by{' '}
            {new Set(texts.map((x) => x.person)).size} {new Set(texts.map((x) => x.person)).size === 1 ? 'person' : 'people'}.
          </p>
        ) : (
          <p className="ff-text small muted">No text was recorded as written in this region during the century.</p>
        )}
      </div>
    </div>
  );
}

export function CivStage({
  r,
  runs,
  eyebrow,
  title,
  lead,
  crumbs,
}: {
  r: Region;
  runs: Partial<Record<RunId, RunData>> | undefined;
  eyebrow: string;
  title: ReactNode;
  lead: string;
  crumbs: ReactNode;
}) {
  const clock = useClockInstance(LAST_MONTH, 3);
  const { tpl } = useLand();
  const version = useFollowFrames(clock, [EXP]);
  const name = useTechNames();
  const mapRef = useRef<HTMLDivElement>(null);
  const exp = runs?.[EXP],
    hyb = runs?.[HYB];
  useAutoplay(clock, mapRef, !!tpl && !!exp);
  const color = REGION_COLOR[r];
  const events = useMemo(() => {
    if (!exp) return [];
    return [
      ...regionEvents(exp, r, name),
      ...exp.shocks.map((s) => ({ t: s.t, kind: 'hard', title: `${s.kind.replace('_', ' ')}, year ${s.year}` })),
      ...exp.epidemics.map((e) => ({ t: e.t, kind: 'hard', title: `epidemic, year ${e.year}` })),
    ];
  }, [exp, r, name]);
  const band = hyb ? rangeBand(REGIONS.map((g) => popSeries(hyb, g))) : undefined;
  return (
    <section className="civ-stage" aria-labelledby="civ-title" style={{ ['--c' as string]: color }}>
      <div className="wrap full cs-grid">
        <div className="cs-map" ref={mapRef}>
          {tpl ? (
            <RegionMap
              tpl={tpl}
              run={exp}
              runId={EXP}
              region={r}
              color={color}
              clock={clock}
              version={version}
              label={`Region ${r} of the experiment on the century clock: the shared land with this region's recorded settlements, people at work and abandoned sites`}
            />
          ) : (
            <div className="region-map" />
          )}
          <p className="cs-map-key micro">
            <span>
              <i className="mk mk-s" aria-hidden="true" /> settlement, sized by its people
            </span>
            <span>
              <i className="mk mk-p" aria-hidden="true" /> people at work
            </span>
            <span>
              <i className="mk mk-r" aria-hidden="true" /> abandoned
            </span>
            <span>
              <i className="mk mk-f" aria-hidden="true" /> founding site
            </span>
          </p>
        </div>
        <div className="cs-text">
          {crumbs}
          <p className="eyebrow">{eyebrow}</p>
          <h1 id="civ-title">{title}</h1>
          <p className="cs-lead">{lead}</p>
          <ClockBar clock={clock} label="Year of the century" className="cs-clock" />
          {exp && <NowReadout clock={clock} d={exp} r={r} version={version} />}
          {exp && hyb && (
            <Trajectory
              clock={clock}
              height={128}
              label={`Population of region ${r} in the experiment against the same region of the neutral world, with the range of all six neutral regions, years 0 to 100`}
              band={band}
              markers={[{ x: 60, label: 'passes open' }]}
              series={[
                { id: 'hyb', label: `neutral ${r}`, color: 'rgba(241,235,221,0.6)', values: popSeries(hyb, r), dash: '4 3', width: 1.4 },
                { id: 'exp', label: `experiment ${r}`, color, values: popSeries(exp, r), width: 2.2 },
              ]}
            />
          )}
          {exp && <EventStrip clock={clock} events={events} kinds={STAGE_KINDS} label={`Recorded events of region ${r} over the century`} />}
          {exp && (
            <p className="cs-end micro">
              <span>
                end of year 100 <b>{fmt(exp.end.population[r])}</b> alive
              </span>
              <span>
                born <b>{fmt(total(exp, 'births', r))}</b>
              </span>
              <span>
                died <b>{fmt(total(exp, 'deaths', r))}</b>
              </span>
              <span>
                unions <b>{fmt(total(exp, 'unions', r))}</b>
              </span>
              <span>
                technologies <b>{distinctTechs(exp, r)}</b>
              </span>
              {hyb && (
                <span className="faint">
                  neutral world, same land: <b>{fmt(hyb.end.population[r])}</b>
                </span>
              )}
            </p>
          )}
        </div>
      </div>
      {exp && (
        <div className="wrap full">
          <Firsts d={exp} r={r} />
          <p className="render-note micro cs-note">
            <Claim kind="recorded" compact /> Experiment <code>v3-chronicles-002</code>: monthly frames, year-end summaries and the event
            records of region {r}. Solid line: this region; dashed: the same region of the neutral world, which read the control texts;
            grey band: the range of all six neutral regions. <b>Rendering:</b> relief, contours, glow and ground texture are drawn; every
            region is the same recorded land. Colour identifies the region, not the tradition.
          </p>
        </div>
      )}
    </section>
  );
}
