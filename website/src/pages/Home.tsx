import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Claim } from '../components/Claim';
import { Reveal, useInView, usePrefersReducedMotion } from '../components/Bits';
import { Sigil } from '../components/Glyph';
import { BarRows, LineChart } from '../charts/core';
import { useData, populationSeries, runPath, type RunData } from '../lib/data';
import { CURRICULA, CURRICULUM_ORDER, EXPERIMENT_CURRICULUM, REGION_COLOR, REGIONS, RUN_BY_ID, type Region, type RunId } from '../lib/runs';
import { DESTINATIONS, SITE } from '../lib/site';
import { cap, fmt, yearOf } from '../lib/format';
import { hasWebGL } from '../three/webgl';
import { contactRoutes, layerColors, presenceMarks, settlementMarks, useFrame, useWorld, type ColorLayer } from '../three/worldData';
import RingMap2D from '../three/RingMap2D';
import type { CameraView } from '../three/WorldScene';
import { DIAL_RUNS, TimeDial, useCenturyPlayback } from './home/TimeDial';
import { TitleSequence, introSeen } from './home/TitleSequence';
import '../styles/pages/home.css';

const WorldScene = lazy(() => import('../three/WorldScene'));

interface StageState {
  run: RunId;
  month: number;
  layer: ColorLayer;
  regionTint: boolean;
  labels: 'none' | 'regions' | 'curricula' | 'control';
  view: CameraView;
  focus: number | null;
  dim: Region | null;
  people: boolean;
  settlements: boolean;
  rotate: boolean;
  caption: string;
}

const END = 1199;
const NEEDS_YEAR: ColorLayer[] = ['fertility', 'stock', 'known'];
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

// Screen areas the 3D labels keep clear of: the text column and the HUD on wide screens, the HUD on narrow ones.
const LABEL_AVOID_WIDE: [number, number, number, number][] = [
  [0, 0, 0.44, 1],
  [0.6, 0.83, 1, 1],
];
const LABEL_AVOID_NARROW: [number, number, number, number][] = [[0.2, 0, 1, 0.2]];

function stageFor(beat: number, progress: number, reduced: boolean): StageState {
  const base: StageState = {
    run: 'v3-chronicles-002',
    month: 0,
    layer: 'terrain',
    regionTint: false,
    labels: 'none',
    view: 'cinematic',
    focus: null,
    dim: null,
    people: false,
    settlements: true,
    rotate: true,
    caption: 'The recorded world on its first day',
  };
  switch (beat) {
    case 1:
      return { ...base, layer: 'regions', labels: 'regions', view: 'orbit', people: true, rotate: false, caption: 'Six regions, twenty founders each · day 0' };
    case 2:
      return { ...base, regionTint: true, view: 'top', people: true, rotate: false, caption: 'Six identical copies of one region · the same founding site in each' };
    case 3:
      return { ...base, layer: 'regions', labels: 'curricula', view: 'orbit', rotate: false, caption: 'Each region’s founders studied one curriculum · day 0' };
    case 4: {
      let m = Math.round(progress * END);
      if (reduced) m = Math.round(m / 120) * 120;
      return { ...base, month: Math.min(END, m), regionTint: true, view: 'orbit', people: true, rotate: false, caption: 'The experiment, month by month' };
    }
    case 5:
      return { ...base, month: END, regionTint: true, labels: 'curricula', view: 'orbit', people: true, rotate: false, caption: 'The experiment at year 100' };
    case 6:
      return { ...base, run: 'v3-null-hybrid', month: END, regionTint: true, labels: 'control', view: 'orbit', people: true, rotate: false, caption: 'The neutral world at year 100 · every region studied the control curriculum' };
    case 7:
      return { ...base, month: END, regionTint: true, labels: 'curricula', view: 'region', focus: 2, dim: 'r3', people: true, rotate: false, caption: 'Region r3 of the experiment at year 100' };
    case 8:
      return { ...base, run: 'v3-chronicles-local', month: END, regionTint: true, labels: 'curricula', view: 'cinematic', people: true, rotate: !reduced, caption: 'The local twin at year 100 · same founders, local rules only' };
    case 9:
      return { ...base, month: END, view: 'top', rotate: false, caption: 'The experiment at year 100' };
    case 10:
      return { ...base, month: END, regionTint: true, view: 'cinematic', rotate: !reduced, caption: 'The experiment at year 100' };
    default:
      return { ...base, rotate: !reduced };
  }
}

function Stage({ s, paused, hud = true, smooth = 0.8 }: { s: StageState; paused: boolean; hud?: boolean; smooth?: number }) {
  const { world, base } = useWorld();
  const { frame } = useFrame(s.run, s.month);
  const { data: run } = useData<RunData>(runPath(s.run, 'run.json'));
  // the land's colours only change with time for the yearly layers; the terrain itself is fixed
  const colorYear = NEEDS_YEAR.includes(s.layer) ? yearOf(s.month * 30) : 0;
  const colors = useMemo(
    () => (world && base ? layerColors({ base, world, layer: s.layer, regionTint: s.regionTint, year: colorYear, dimExcept: s.dim }) : null),
    [world, base, s.layer, s.regionTint, colorYear, s.dim],
  );
  const settlements = useMemo(() => (s.settlements ? settlementMarks(run, frame) : []), [s.settlements, run, frame]);
  const presence = useMemo(() => (s.people ? presenceMarks(frame) : []), [s.people, frame]);
  const routes = useMemo(() => contactRoutes(run, frame?.t ?? 0), [run, frame]);
  const labels = useMemo(() => {
    if (s.labels === 'none') return undefined;
    return REGIONS.map((r, k) => ({
      k,
      color: REGION_COLOR[r],
      text: s.labels === 'regions' ? r : s.labels === 'control' ? `${r} · control` : `${r} · ${EXPERIMENT_CURRICULUM[r]}`,
    }));
  }, [s.labels]);
  const [webgl] = useState(() => hasWebGL());
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth > 900);
  useEffect(() => {
    const on = () => setWide(window.innerWidth > 900);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  // at the end of the century show the report's end state (day 36,000), not the last monthly frame (day 35,970)
  const hero = s.view === 'hero' || s.view === 'sky';
  const atEnd = s.month >= END && !!run;
  const total = atEnd ? run!.end.total : frame ? frame.regions.reduce((a, r) => a + (r[0] ?? 0), 0) : null;

  return (
    <div className="home-stage-inner">
      {colors && world ? (
        webgl ? (
          <Suspense fallback={<div className="stage-loading" />}>
            <WorldScene
              ariaLabel={`${s.caption}. ${RUN_BY_ID[s.run].title}.`}
              world={world}
              colors={colors}
              settlements={settlements}
              presence={presence}
              routes={routes}
              view={s.view}
              focusRegion={s.focus}
              autoRotate={s.rotate}
              regionLabels={labels}
              paused={paused}
              interactive={false}
              offsetX={hero ? (wide ? -36 : 0) : wide && s.view !== 'region' ? -34 : 0}
              labelAvoid={wide ? LABEL_AVOID_WIDE : LABEL_AVOID_NARROW}
              offsetY={hero ? (wide ? 0 : -15) : wide ? 0 : -26}
              cameraSmooth={smooth}
            />
          </Suspense>
        ) : (
          <RingMap2D ariaLabel={s.caption} colors={colors} settlements={settlements} presence={presence} routes={routes} regionLabels={labels} />
        )
      ) : (
        <div className="stage-loading" />
      )}
      <div className={`stage-hud${hud ? '' : ' is-hidden'}`} aria-live="polite">
        <span className="stage-run" style={{ ['--c' as string]: RUN_BY_ID[s.run].color }}>
          {RUN_BY_ID[s.run].code} · {RUN_BY_ID[s.run].title}
        </span>
        <span className="stage-time">
          Year <b>{frame ? Math.min(100, yearOf(frame.t)) : 0}</b>
          {total !== null && (
            <>
              {' '}
              · <b>{fmt(total)}</b> alive{atEnd ? ' · end state, day 36,000' : ''}
            </>
          )}
        </span>
        <span className="stage-caption">{s.caption}</span>
        <span className="stage-claims">
          <Claim kind="recorded" compact /> terrain, settlements and people as recorded · <Claim kind="artistic" compact /> the disc layout, sea and light are display choices
        </span>
      </div>
    </div>
  );
}

function Beat({ i, onActive, children, tall = false, className = '', setProgress }: { i: number; onActive: (i: number) => void; children: ReactNode; tall?: boolean; className?: string; setProgress?: (p: number) => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && onActive(i), { rootMargin: '-48% 0px -48% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [i, onActive]);
  useEffect(() => {
    if (!setProgress) return;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const span = r.height - window.innerHeight;
        setProgress(Math.max(0, Math.min(1, span > 0 ? -r.top / span : 0)));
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
  }, [setProgress]);
  return (
    <section ref={ref} className={`beat${tall ? ' tall' : ''} ${className}`} data-beat={i}>
      <div className="beat-panel">{children}</div>
    </section>
  );
}

function PopulationDivergence() {
  const { data } = useData<RunData>(runPath('v3-chronicles-002', 'run.json'));
  if (!data) return <div style={{ height: 240 }} />;
  const x = Array.from({ length: 101 }, (_, i) => i);
  return (
    <LineChart
      label="Population of each region of the experiment, year 0 to 100"
      x={x}
      height={250}
      series={REGIONS.map((r) => ({ id: r, label: `${r} ${EXPERIMENT_CURRICULUM[r]}`, color: REGION_COLOR[r], values: populationSeries(data, r) }))}
      xTicks={[0, 25, 50, 75, 100]}
    />
  );
}

function NeutralBars() {
  const { data: a } = useData<RunData>(runPath('v3-chronicles-002', 'run.json'));
  const { data: b } = useData<RunData>(runPath('v3-null-hybrid', 'run.json'));
  if (!a || !b) return <div style={{ height: 200 }} />;
  const max = Math.max(...REGIONS.map((r) => Math.max(a.end.population[r], b.end.population[r])));
  return (
    <div className="twin-bars">
      {REGIONS.map((r) => (
        <div key={r} className="twin-row">
          <span className="rtag">
            <span className="rdot" style={{ ['--c' as string]: REGION_COLOR[r] }} />
            <b>{r}</b>
          </span>
          <BarRows
            max={max}
            rows={[
              { key: 'a', label: <span className="micro">{EXPERIMENT_CURRICULUM[r]}</span>, value: a.end.population[r], color: REGION_COLOR[r] },
              { key: 'b', label: <span className="micro faint">control</span>, value: b.end.population[r], color: 'rgba(241,235,221,0.45)', dash: true },
            ]}
          />
        </div>
      ))}
    </div>
  );
}

const WORLD_TOTALS: { run: RunId; total: number }[] = [
  { run: 'v3-chronicles-002', total: 304 },
  { run: 'v3-null-hybrid', total: 278 },
  { run: 'v3-chronicles-local', total: 2276 },
  { run: 'v3-null-local', total: 2276 },
];

export default function Home() {
  usePageMeta(SITE.title, DESTINATIONS[0]!.description);
  const reduced = usePrefersReducedMotion();
  const [beat, setBeat] = useState(0);
  const [progress, setProgress] = useState(0);
  const [narrRef, narrInView] = useInView<HTMLDivElement>('100px');

  // the opening: four recorded facts over the sky, once per visit; then the camera comes down to the world
  const [intro, setIntro] = useState<'play' | 'done'>(() => (!reduced && !introSeen() ? 'play' : 'done'));
  const [introStep, setIntroStep] = useState(0);
  const onIntroDone = useCallback(() => setIntro('done'), []);

  // the century dial: one world, its hundred recorded years; plays once by itself when motion is allowed
  const [dialRun, setDialRun] = useState<RunId>(DIAL_RUNS[0]!);
  const dial = useCenturyPlayback(reduced ? END : 0, 16);
  const { setPlaying: setDialPlaying } = dial;
  const autoplayed = useRef(false);
  useEffect(() => {
    if (intro !== 'done' || reduced || autoplayed.current) return;
    const id = window.setTimeout(() => {
      autoplayed.current = true;
      setDialPlaying(true);
    }, 900);
    return () => window.clearTimeout(id);
  }, [intro, reduced, setDialPlaying]);

  const heroView: CameraView = intro === 'play' && introStep < 2 ? 'sky' : 'hero';
  const s: StageState =
    beat === 0
      ? {
          ...stageFor(0, 0, reduced),
          run: dialRun,
          month: dial.month,
          view: heroView,
          people: true,
          rotate: !reduced,
          caption: `${RUN_BY_ID[dialRun].title}, year ${Math.min(100, Math.floor((dial.month * 30) / 360) + 1)}`,
        }
      : stageFor(beat, progress, reduced);

  return (
    <div className={`home${intro === 'play' ? ' intro-on' : ''}`}>
      <div className="home-narrative" ref={narrRef}>
        <div className="home-stage" aria-hidden={false}>
          <Stage s={s} paused={!narrInView} hud={beat !== 0} smooth={beat === 0 && intro !== 'done' ? 2.8 : beat === 0 ? 2.2 : 0.9} />
          <TimeDial
            run={dialRun}
            onRun={(r) => {
              // once the visitor has touched the dial, the one-time autoplay stands down
              autoplayed.current = true;
              setDialRun(r);
              if (!reduced) {
                dial.setMonth(0);
                dial.setPlaying(true);
              }
            }}
            month={dial.month}
            onMonth={(m) => {
              autoplayed.current = true;
              dial.setMonth(m);
            }}
            playing={dial.playing}
            onPlaying={(p) => {
              autoplayed.current = true;
              if (p && dial.month >= END) dial.setMonth(0);
              dial.setPlaying(p);
            }}
            hidden={beat !== 0 || intro === 'play'}
          />
          {intro === 'play' && <TitleSequence onStep={setIntroStep} onDone={onIntroDone} />}
        </div>

        <Beat i={0} onActive={setBeat} className="beat-hero">
          <p className="eyebrow">
            {SITE.season} · Ethosutra
          </p>
          <h1 className="hero-title">
            Different beliefs.
            <br />
            <em>Different worlds?</em>
          </h1>
          <p className="lead hero-lead">
            We created 120 artificial people in six societies, taught five of them a philosophical tradition and the
            sixth a neutral text, and let their descendants live for a hundred years. This is their world, as it was
            recorded.
          </p>
          <div className="row hero-ctas">
            <Link className="btn primary" to="/story">
              Enter the century <span className="arrow">→</span>
            </Link>
            <Link className="btn" to="/atlas">
              Explore the world
            </Link>
          </div>
          <nav className="hero-paths" aria-label="Or begin with">
            <span className="micro faint">Or begin with</span>
            <Link to="/universes">The parallel universes</Link>
            <Link to="/findings">The findings</Link>
            <Link to="/voices">What the models wrote</Link>
            <Link to="/beyond">Beyond the world</Link>
          </nav>
          <details className="drawn-note">
            <summary>How this world is drawn</summary>
            <ul>
              <li>
                <Claim kind="recorded" compact /> Recorded: the terrain, elevation and rivers of every tile, every
                settlement and its households (one small house each, up to 40), the people at work, populations and the
                year.
              </li>
              <li>
                <Claim kind="artistic" compact /> Display choices: the ring layout, the sea around and inside it, the
                sky (a photograph of the Milky Way over a dusk horizon), light and shadow, the terraced relief, the
                ground photographs on each terrain, where each house stands inside its tile, the trees on forest tiles,
                the hearth glow (it grows with the recorded population) and the slow turning of the world.
              </li>
              <li>
                Time moves in whole recorded months. Nothing is drawn between two frames; no state is invented.
              </li>
            </ul>
          </details>
        </Beat>

        <Beat i={0} onActive={setBeat} className="beat-statement">
          <p className="statement">
            We expected philosophy to shape their destiny.
            <br />
            <em>What we discovered was something more complicated.</em>
          </p>
        </Beat>

        <Beat i={1} onActive={setBeat}>
          <p className="eyebrow">
            <span className="beat-num">01</span> Six founding populations
          </p>
          <h2>Six lands in a ring. Twenty founders in each.</h2>
          <p className="muted">
            Ethosutra is an artificial world: six regions joined in a ring by mountain passes, each with forests,
            rivers, fertile plains and a shore. On the first day, twenty founders arrived in every region. Their
            descendants are the people of this archive.
          </p>
          <ul className="founder-chips" aria-label="The six regions">
            {REGIONS.map((r) => (
              <li key={r} style={{ ['--c' as string]: REGION_COLOR[r] }}>
                <b>{r}</b> 20 founders
              </li>
            ))}
          </ul>
        </Beat>

        <Beat i={2} onActive={setBeat}>
          <p className="eyebrow">
            <span className="beat-num">02</span> Identical beginnings
          </p>
          <h2>Everything was matched — except what they read.</h2>
          <div className="match-grid">
            <div>
              <span className="numeral">32 × 32</span>
              <span>tiles in each region, the same map six times</span>
            </div>
            <div>
              <span className="numeral">1</span>
              <span>founding site, at the same place in every region</span>
            </div>
            <div>
              <span className="numeral">20</span>
              <span>founders per region with the same traits and stores</span>
            </div>
            <div>
              <span className="numeral">1</span>
              <span>seed (20261213) and one set of rules for every world</span>
            </div>
          </div>
          <p className="micro faint">
            <Claim kind="recorded" compact /> The terrain shown is rebuilt from the seed and checked against the hash
            recorded in every run.
          </p>
        </Beat>

        <Beat i={3} onActive={setBeat}>
          <p className="eyebrow">
            <span className="beat-num">03</span> A philosophical education
          </p>
          <h2>Before the first harvest, each founder read four passages.</h2>
          <p className="muted">
            Five regions studied a philosophical tradition in public-domain translations. The sixth studied descriptive
            astronomy of the same era — a control with no moral teaching. What the founders took from their reading
            became their first beliefs.
          </p>
          <ol className="curricula-list">
            {CURRICULUM_ORDER.map((c, k) => (
              <li key={c} style={{ ['--c' as string]: REGION_COLOR[REGIONS[k]!] }}>
                <span className="cl-region">{REGIONS[k]}</span>
                <span className="cl-name">{CURRICULA[c].name}</span>
                <span className="cl-src">{CURRICULA[c].sources.split('(')[0]}</span>
              </li>
            ))}
          </ol>
        </Beat>

        <Beat i={4} onActive={setBeat} tall setProgress={beat === 4 ? setProgress : undefined}>
          <p className="eyebrow">
            <span className="beat-num">04</span> A century passes
          </p>
          <h2>
            <span className="numeral year-counter">Year {Math.min(100, Math.floor((s.month * 30) / 360) + 1)}</span>
          </h2>
          <p className="muted">
            Scroll to move through the experiment month by month. Each light is a settlement; each speck is a group of
            people at work, from the recorded monthly frames. Hunger came early: famine raised most of the situations that
            needed a decision.
          </p>
          <div className="century-bar" aria-hidden="true">
            <span style={{ width: `${(100 * s.month) / END}%` }} />
          </div>
        </Beat>

        <Beat i={5} onActive={setBeat}>
          <p className="eyebrow">
            <span className="beat-num">05</span> Divergence
          </p>
          <h2>A hundred years later: from 4 people to 136.</h2>
          <PopulationDivergence />
          <p className="muted small">
            The experiment ended with 304 people. The control region, r3, grew to 136; the buddhist region, r2, fell to
            4. Large — but is it philosophy?
          </p>
        </Beat>

        <Beat i={6} onActive={setBeat}>
          <p className="eyebrow">
            <span className="beat-num">06</span> A parallel universe
          </p>
          <h2>Then we ran the world again, with no philosophy at all.</h2>
          <p className="muted small">
            In the neutral world every region studied the control curriculum. Its six regions still ended between 15 and
            93 people. By the rules fixed before the run, the experiment’s population differences are compatible with
            chance.
          </p>
          <NeutralBars />
          <p className="micro faint">Solid: the experiment · hatched: the neutral world · end state, day 36,000</p>
        </Beat>

        <Beat i={7} onActive={setBeat}>
          <p className="eyebrow">
            <span className="beat-num">07</span> The butterfly effect
          </p>
          <h2>
            One region. The same inputs. <em>136 people — or 40.</em>
          </h2>
          <p className="muted">
            Region r3 read the same control curriculum in both model-driven worlds, word for word. The model’s replies
            differed from the first day, as a sampled model’s do; each set a policy that the rules carried out for years and
            that children copied. One r3 ended with 136 people, the other with 40: the largest difference of any region
            between the two worlds.
          </p>
          <Link className="btn" to="/universes">
            Compare the parallel universes <span className="arrow">→</span>
          </Link>
        </Beat>

        <Beat i={8} onActive={setBeat}>
          <p className="eyebrow">
            <span className="beat-num">08</span> A different kind of intelligence
          </p>
          <h2>Without the language model, the same founders became 2,276.</h2>
          <div className="world-totals">
            {WORLD_TOTALS.map((w) => (
              <div key={w.run} style={{ ['--c' as string]: RUN_BY_ID[w.run].color }}>
                <span className="wt-code">{RUN_BY_ID[w.run].code}</span>
                <span className="numeral">{fmt(w.total)}</span>
                <span className="wt-name">{RUN_BY_ID[w.run].title}</span>
              </div>
            ))}
          </div>
          <p className="muted small">
            With local rules alone, people kept about a month of food, all sought partners and raided three times. With
            the model deciding scored situations, they were honest, cautious, kept three to four months of reserves and
            often stopped seeking a partner. How decisions were made mattered far more than which curriculum was read.
          </p>
        </Beat>

        <Beat i={9} onActive={setBeat} className="beat-conclusion">
          <p className="eyebrow">
            <span className="beat-num">09</span> What we learned
          </p>
          <ol className="conclusions">
            <li>
              <b>How decisions are made</b> shaped these worlds far more than any curriculum.
            </li>
            <li>
              <b>Chance is large.</b> Six identical neutral societies ended with 15 to 93 people.
            </li>
            <li>
              <b>A single reply</b> can decide a family line — and with it a region’s fate.
            </li>
            <li>
              <b>Three candidate differences</b> remain, as hypotheses for replication only.
            </li>
            <li>
              <b>The world’s design</b> settled much: famine dominated, and no people ever met another.
            </li>
          </ol>
          <p className="micro faint">
            <Claim kind="interpretation" compact /> One history per region, no significance tests, not peer-reviewed. This
            does not show that philosophy is irrelevant, nor that any tradition is better than another.
          </p>
        </Beat>

        <Beat i={10} onActive={setBeat} className="beat-final">
          <Sigil size={54} title="" />
          <p className="final-principle display">
            We created the world,
            <br />
            <em>not its destiny.</em>
          </p>
        </Beat>
      </div>

      <section className="home-rooms wrap full section" aria-labelledby="rooms-title">
        <Reveal>
          <p className="eyebrow">The museum</p>
          <h2 id="rooms-title">{NUMBER_WORDS[DESTINATIONS.length - 1] ? `${cap(NUMBER_WORDS[DESTINATIONS.length - 1]!)} rooms` : 'The rooms'} of a recorded universe.</h2>
        </Reveal>
        <ol className="rooms">
          {DESTINATIONS.slice(1).map((d, i) => (
            <Reveal as="li" key={d.path} delay={(i % 4) * 70}>
              <Link to={d.path} className="room">
                <span className="room-num">{d.num}</span>
                <span className="room-title">{d.title}</span>
                <span className="room-blurb">{d.blurb}</span>
                <span className="room-go" aria-hidden="true">
                  →
                </span>
              </Link>
            </Reveal>
          ))}
        </ol>
      </section>
    </div>
  );
}
