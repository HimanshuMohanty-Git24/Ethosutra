import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { Claim } from '../components/Claim';
import { Cite } from '../components/Evidence';
import { ErrorState, Loading } from '../components/Bits';
import { load, runPath, totalPopulation, useData, type FrameDecade, type KnownData, type RunData, type TilesData } from '../lib/data';
import { REGION_COLOR, REGIONS, RUNS, RUN_BY_ID, RUN_BY_SLUG, curriculumOf, type Region, type RunId } from '../lib/runs';
import { cap, fmt, seasonOf, techName, yearOf, dayOfYear } from '../lib/format';
import { destination } from '../lib/site';
import { ACTIVITY_CODES, ACTIVITY_GROUP_COLOR, TERRAIN, regionOfTile, tileRef, type WorldTiles } from '../lib/world';
import { hasWebGL } from '../three/webgl';
import { MONTHS, contactRoutes, layerColors, presenceMarks, settlementMarks, useFrame, useWorld, type ColorLayer, type Frame } from '../three/worldData';
import RingMap2D from '../three/RingMap2D';
import type { CameraView } from '../three/WorldScene';
import { useImmersive, usePanels } from './atlas/hooks';
import { PopulationTrack } from './atlas/PopulationTrack';
import '../styles/pages/atlas.css';

const WorldScene = lazy(() => import('../three/WorldScene'));

type EventKind = 'discovery' | 'writing' | 'institution' | 'settlement' | 'environment' | 'epidemic' | 'raid' | 'contact';
interface AtlasEvent {
  t: number;
  month: number;
  kind: EventKind;
  region: Region | null;
  label: string;
  seq: number;
  tile: number | null;
}
const EVENT_COLOR: Record<EventKind, string> = {
  discovery: '#7cc8ff',
  writing: '#fbf7ec',
  institution: '#d4bc84',
  settlement: '#9fd99a',
  environment: '#8aa1ad',
  epidemic: '#d9607f',
  raid: '#ff7b54',
  contact: '#f0d9a6',
};
const EVENT_LABEL: Record<EventKind, string> = {
  discovery: 'Technology',
  writing: 'Writing',
  institution: 'Institution',
  settlement: 'Settlement',
  environment: 'Hard season',
  epidemic: 'Epidemic',
  raid: 'Raid',
  contact: 'Contact',
};

function buildEvents(run: RunData): AtlasEvent[] {
  const ev: AtlasEvent[] = [];
  const setTile = new Map(run.settlements.map((s) => [s.id, s.tile]));
  const m = (t: number) => Math.min(MONTHS - 1, Math.floor(t / 30));
  for (const d of run.discoveries)
    if (d.first_in_region)
      ev.push({ t: d.t, month: m(d.t), kind: d.tech === 'writing' ? 'writing' : 'discovery', region: d.region, label: `${d.region} · ${techName(d.tech)}${d.name ? ` — ${d.name}` : ''}`, seq: d.seq, tile: null });
  const firstText = new Map<string, number>();
  for (const x of run.texts)
    if (!firstText.has(x.region)) {
      firstText.set(x.region, x.t);
      ev.push({ t: x.t, month: m(x.t), kind: 'writing', region: x.region, label: `${x.region} · first text written${x.name ? ` by ${x.name}` : ''}`, seq: x.seq, tile: null });
    }
  for (const i of run.institutions)
    ev.push({ t: i.t, month: m(i.t), kind: 'institution', region: i.region, label: `${i.region} · ${i.name ?? 'an institution'} founded`, seq: i.seq, tile: i.settlement ? (setTile.get(i.settlement) ?? null) : null });
  for (const s of run.settlements) {
    if (s.founded.t > 0) ev.push({ t: s.founded.t, month: m(s.founded.t), kind: 'settlement', region: s.region, label: `${s.region ?? ''} · settlement ${s.id} founded`, seq: s.founded.seq, tile: s.tile });
    if (s.abandoned) ev.push({ t: s.abandoned.t, month: m(s.abandoned.t), kind: 'settlement', region: s.region, label: `${s.region ?? ''} · settlement ${s.id} abandoned`, seq: s.abandoned.seq, tile: s.tile });
  }
  for (const s of run.shocks) ev.push({ t: s.t, month: m(s.t), kind: 'environment', region: null, label: `${cap(s.kind.replace(/_/g, ' '))} (whole world)`, seq: s.seq, tile: null });
  for (const e of run.epidemics) ev.push({ t: e.t, month: m(e.t), kind: 'epidemic', region: null, label: 'An epidemic begins', seq: e.seq, tile: null });
  for (const r of run.raids) ev.push({ t: r.t, month: m(r.t), kind: 'raid', region: r.region, label: `${r.region} · a raid`, seq: r.seq, tile: null });
  for (const o of run.contact.opening) ev.push({ t: o.t, month: m(o.t), kind: 'contact', region: null, label: `Passes and sea opened (${o.note})`, seq: o.seq, tile: null });
  for (const c of run.contact.first)
    ev.push({ t: c.t, month: m(c.t), kind: 'contact', region: c.regions[0] ?? null, label: `First word between ${c.regions.join(' and ')}`, seq: c.seq, tile: setTile.get(c.settlements[0] ?? '') ?? null });
  for (const x of run.contact.technique_between_peoples)
    ev.push({ t: x.t, month: m(x.t), kind: 'contact', region: null, label: `${x.learner_name} learned ${techName(x.tech)} from ${x.from_name}`, seq: x.seq, tile: null });
  return ev.sort((a, b) => a.t - b.t || a.seq - b.seq);
}

const LAYERS: { id: ColorLayer; label: string; note: string }[] = [
  { id: 'terrain', label: 'Terrain', note: 'Recorded terrain and elevation; rivers in blue.' },
  { id: 'regions', label: 'Regions', note: 'The six regions and the mountain links between them.' },
  { id: 'resources', label: 'Resources', note: 'Recorded ore, clay, river and coast tiles.' },
  { id: 'fertility', label: 'Fertility', note: 'Soil fertility as recorded each year (dark low → bright high).' },
  { id: 'stock', label: 'Wild stock', note: 'Wild food stock per tile, recorded yearly (dark low → bright high).' },
  { id: 'known', label: 'Known land', note: 'Tiles the living people of each region knew, from their recorded mental maps. Shared tiles are pale.' },
];

const SPEEDS = [
  { label: '1 yr/s', months: 12 },
  { label: '3 yr/s', months: 36 },
  { label: '½ yr/s', months: 6 },
];

function monthLabel(month: number) {
  const t = month * 30;
  return `Year ${yearOf(t)} · ${seasonOf(t)} · day ${dayOfYear(t)}`;
}

function TileCard({ world, tile, frame, run, code, onFly }: { world: WorldTiles; tile: number; frame: Frame | null; run: RunData | undefined; code: string; onFly?: () => void }) {
  const ref = tileRef(tile);
  const region = regionOfTile(tile);
  const terr = TERRAIN[world.terrain[tile] ?? 0];
  const set = frame?.settlements.find((s) => s[1] === tile);
  const sInfo = set ? run?.settlements[set[0]] : undefined;
  const present: { act: string; n: number }[] = [];
  if (frame) for (let i = 0; i + 2 < frame.presence.length; i += 3) if (frame.presence[i] === tile) present.push({ act: ACTIVITY_CODES[frame.presence[i + 1]!] ?? '?', n: frame.presence[i + 2]! });
  const flags = [world.river[tile] && 'river', world.coast[tile] && 'coast', world.ore[tile] && 'ore', world.clay[tile] && 'clay'].filter(Boolean);
  // every settlement the record places on this tile, across the century
  const history = run ? run.settlements.filter((s) => s.tile === tile) : [];
  return (
    <div className={`tile-card${set ? ' has-settlement' : ''}`}>
      <div className="tile-card-head">
        <p className="eyebrow plain">Tile {tile}</p>
        {onFly && (
          <button type="button" className="linkish fly" onClick={onFly}>
            Centre the camera here
          </button>
        )}
      </div>
      <h3>
        {cap(terr ?? '')}
        {region ? (
          <span className="rtag" style={{ marginLeft: '0.6rem' }}>
            <span className="rdot" style={{ ['--c' as string]: REGION_COLOR[region] }} />
            <b>{region}</b>
          </span>
        ) : (
          <span className="muted small"> · mountain link {ref.k + 1}</span>
        )}
      </h3>
      <dl className="kv">
        <dt>Position</dt>
        <dd>{ref.kind === 'region' ? `x ${ref.x}, y ${ref.y} (y 0 = outer ridge)` : `along ${ref.x}, across ${ref.y}`}</dd>
        <dt>Elevation</dt>
        <dd>{fmt(world.elevation[tile])}</dd>
        <dt>Base fertility</dt>
        <dd>{fmt(world.baseFertility[tile])} ‰</dd>
        {flags.length > 0 && (
          <>
            <dt>Features</dt>
            <dd>{flags.join(', ')}</dd>
          </>
        )}
        {set && (
          <>
            <dt>Settlement</dt>
            <dd>
              {sInfo?.id ?? `#${set[0]}`}: {fmt(set[2])} people, {fmt(set[3])} households, food {fmt(set[4])}
              {set[5] ? `, ${set[5]} rationing` : ''}
            </dd>
            {set[6].length > 0 && run && (
              <>
                <dt>Structures</dt>
                <dd>
                  {Array.from({ length: set[6].length / 2 }, (_, k) => `${run.structure_kinds[set[6][k * 2]!]?.replace(/_/g, ' ')} ×${set[6][k * 2 + 1]}`).join(', ')}
                </dd>
              </>
            )}
          </>
        )}
        {present.length > 0 && (
          <>
            <dt>People here</dt>
            <dd>{present.map((p) => `${p.n} ${p.act.replace(/_/g, ' ')}`).join(', ')}</dd>
          </>
        )}
      </dl>
      {history.length > 0 && (
        <div className="set-history">
          <h4>Settlements recorded on this tile</h4>
          <ul>
            {history.map((h) => (
              <li key={h.id}>
                <b>{h.id}</b>
                {h.region ? ` · ${h.region}` : ''}: {h.founded.t === 0 ? 'founded on day 0' : `founded in year ${yearOf(h.founded.t)}`} <Cite code={code} seq={h.founded.seq} />
                {h.abandoned ? (
                  <>
                    {' '}
                    · abandoned in year {yearOf(h.abandoned.t)} <Cite code={code} seq={h.abandoned.seq} />
                  </>
                ) : (
                  ' · still standing in the last recorded month'
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function Atlas() {
  const d = destination('/atlas')!;
  usePageMeta(d.title, d.description);
  const [params, setParams] = useSearchParams();
  const initialRun = RUN_BY_SLUG[params.get('run') ?? '']?.id ?? 'v3-chronicles-002';
  const [runId, setRunId] = useState<RunId>(initialRun);
  const [month, setMonth] = useState(() => Math.max(0, Math.min(MONTHS - 1, Number(params.get('m') ?? 0) || 0)));
  const [layer, setLayer] = useState<ColorLayer>(() => (LAYERS.some((l) => l.id === params.get('layer')) ? (params.get('layer') as ColorLayer) : 'terrain'));
  const [showSettlements, setShowSettlements] = useState(true);
  const [showPeople, setShowPeople] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);
  const [regionTint, setRegionTint] = useState(true);
  const [knownRegion, setKnownRegion] = useState<Region | 'all'>('all');
  const [view, setView] = useState<CameraView>('orbit');
  const [focusRegion, setFocusRegion] = useState<number | null>(null);
  const [focusTile, setFocusTile] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(0);
  const [mode3d, setMode3d] = useState(() => hasWebGL() && params.get('view') !== 'flat');
  const [panel, setPanel] = useState<'world' | 'events' | 'settlements'>('world');
  const webglOk = useMemo(() => hasWebGL(), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const { panels, toggle: togglePanel } = usePanels();
  const immersive = useImmersive(rootRef);

  const { world, base, error: worldError } = useWorld();
  const { data: run, error: runError } = useData<RunData>(runPath(runId, 'run.json'));
  const { frame } = useFrame(runId, month);
  const year = Math.min(100, yearOf(month * 30));
  const needTiles = layer === 'fertility' || layer === 'stock';
  const { data: tiles } = useData<TilesData>(needTiles ? runPath(runId, 'tiles.json') : null);
  const { data: known } = useData<KnownData>(layer === 'known' ? runPath(runId, 'known.json') : null);
  const meta = RUN_BY_ID[runId];

  // keep the URL in step (deep links), without flooding history while playing
  useEffect(() => {
    if (playing) return;
    const id = window.setTimeout(() => {
      const p = new URLSearchParams();
      p.set('run', meta.slug);
      if (month) p.set('m', String(month));
      if (layer !== 'terrain') p.set('layer', layer);
      if (!mode3d) p.set('view', 'flat');
      setParams(p, { replace: true });
    }, 250);
    return () => window.clearTimeout(id);
  }, [meta.slug, month, layer, mode3d, playing, setParams]);

  // playback: whole months only, from recorded frames; prefetch the next decade file
  const last = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    last.current = performance.now();
    let acc = 0;
    const tick = (now: number) => {
      const dt = (now - last.current) / 1000;
      last.current = now;
      acc += dt * SPEEDS[speed]!.months;
      if (acc >= 1) {
        const step = Math.floor(acc);
        acc -= step;
        setMonth((m) => {
          const n = m + step;
          if (n >= MONTHS - 1) {
            setPlaying(false);
            return MONTHS - 1;
          }
          return n;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);
  useEffect(() => {
    const next = Math.floor(month / 120) + 1;
    if (next < 10) void load<FrameDecade>(runPath(runId, `frames/d${next}.json`)).catch(() => undefined);
  }, [runId, month]);

  const events = useMemo(() => (run ? buildEvents(run) : []), [run]);
  const popSeries = useMemo(() => (run ? totalPopulation(run) : []), [run]);
  const colors = useMemo(
    () =>
      world && base
        ? layerColors({ base, world, layer, regionTint: regionTint && layer === 'terrain', year, tiles, known, knownRegion, dimExcept: focusRegion !== null && view === 'region' ? REGIONS[focusRegion]! : null })
        : null,
    [world, base, layer, regionTint, year, tiles, known, knownRegion, focusRegion, view],
  );
  const settlements = useMemo(() => (showSettlements ? settlementMarks(run, frame) : []), [showSettlements, run, frame]);
  const presence = useMemo(() => (showPeople ? presenceMarks(frame) : []), [showPeople, frame]);
  const routes = useMemo(() => (showRoutes ? contactRoutes(run, frame?.t ?? 0) : []), [showRoutes, run, frame]);
  const labels = useMemo(() => REGIONS.map((r, k) => ({ k, color: REGION_COLOR[r], text: `${r} · ${curriculumOf(meta, r)}` })), [meta]);

  const step = useCallback((n: number) => {
    setPlaying(false);
    setMonth((m) => Math.max(0, Math.min(MONTHS - 1, m + n)));
  }, []);
  const jumpTo = (e: AtlasEvent) => {
    setPlaying(false);
    setMonth(e.month);
    if (e.tile !== null) {
      setSelected(e.tile);
      setFocusTile(e.tile);
    } else if (e.region) {
      setFocusTile(null);
      setFocusRegion(REGIONS.indexOf(e.region));
      setView('region');
    }
  };
  const nextEvent = (dir: 1 | -1) => {
    const list = dir > 0 ? events.filter((e) => e.month > month) : events.filter((e) => e.month < month).reverse();
    if (list[0]) jumpTo(list[0]);
  };

  // keyboard: space plays, arrows step a month, shift+arrows a year
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      // Escape leaves the window-filling layout wherever focus is (the Fullscreen API handles its own Escape)
      if (e.key === 'Escape' && immersive.on) {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else immersive.leaveFallback();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowRight') step(e.shiftKey ? 12 : 1);
      else if (e.key === 'ArrowLeft') step(e.shiftKey ? -12 : -1);
      else if (e.key === 'f' || e.key === 'F') immersive.toggle();
      else if (e.key === '[') togglePanel('controls');
      else if (e.key === ']') togglePanel('inspector');
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [step, immersive, togglePanel]);

  const switchRun = (id: RunId) => {
    setRunId(id);
    setSelected(null);
    setFocusTile(null);
    if (id !== 'v3-chronicles-002-contact') setShowRoutes(true);
  };
  const yearEvents = events.filter((e) => yearOf(e.t) === year);
  const total = frame ? frame.regions.reduce((a, r) => a + (r[0] ?? 0), 0) : 0;
  const branchFrom = run?.branch_from_t ? Math.floor(run.branch_from_t / 30) : null;
  const layerNote = LAYERS.find((l) => l.id === layer)?.note;
  const inspectTile = hover ?? selected;
  const monthOfYear = (month % 12) + 1;
  const flyTo = (t: number) => {
    setSelected(t);
    setFocusTile(t);
  };

  if (worldError || runError) {
    return (
      <div className="page wrap section">
        <ErrorState error={worldError ?? runError} what="the world atlas" />
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={`atlas${meta.exploratory ? ' is-exploratory' : ''}${immersive.on ? ' immersive' : ''}${panels.controls ? '' : ' ctrl-closed'}${panels.inspector ? '' : ' insp-closed'}`}
    >
      <h1 className="sr-only">World Atlas — {meta.title}</h1>
      <div className="atlas-bar">
        <div className="atlas-runs" role="radiogroup" aria-label="Universe">
          {RUNS.map((r) => (
            <button
              key={r.id}
              type="button"
              role="radio"
              aria-checked={r.id === runId}
              className={`run-tab${r.exploratory ? ' exploratory' : ''}`}
              style={{ ['--c' as string]: r.color }}
              onClick={() => switchRun(r.id)}
            >
              <span className="run-tab-code">{r.code}</span>
              <span className="run-tab-title">{r.title}</span>
              {r.exploratory && <span className="tag-exploratory">exploratory</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="atlas-main">
        <aside className="atlas-controls" aria-label="Map layers and camera">
          <button
            type="button"
            className="panel-toggle"
            aria-expanded={panels.controls}
            aria-controls="atlas-controls-body"
            aria-keyshortcuts="["
            onClick={() => togglePanel('controls')}
            title={panels.controls ? 'Hide the layers panel ( [ )' : 'Show the layers panel ( [ )'}
          >
            <span className="pt-icon" aria-hidden="true">
              {panels.controls ? '‹' : '›'}
            </span>
            <span className="pt-label">Layers &amp; camera</span>
          </button>
          <div id="atlas-controls-body" className="panel-body" hidden={!panels.controls}>
          <fieldset>
            <legend>Base layer</legend>
            {LAYERS.map((l) => (
              <label key={l.id} className="radio">
                <input type="radio" name="layer" checked={layer === l.id} onChange={() => setLayer(l.id)} />
                <span>{l.label}</span>
              </label>
            ))}
            {layer === 'known' && (
              <select className="input" value={knownRegion} onChange={(e) => setKnownRegion(e.target.value as Region | 'all')} aria-label="Whose known land">
                <option value="all">All regions</option>
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r} · {curriculumOf(meta, r)}
                  </option>
                ))}
              </select>
            )}
            <p className="micro faint layer-note">{layerNote}</p>
          </fieldset>
          <fieldset>
            <legend>Overlays</legend>
            <label className="check">
              <input type="checkbox" checked={showSettlements} onChange={(e) => setShowSettlements(e.target.checked)} /> Settlements
            </label>
            <label className="check">
              <input type="checkbox" checked={showPeople} onChange={(e) => setShowPeople(e.target.checked)} /> People at work
            </label>
            <label className="check">
              <input type="checkbox" checked={regionTint} disabled={layer !== 'terrain'} onChange={(e) => setRegionTint(e.target.checked)} /> Region tint
            </label>
            <label className={`check${run?.contact.first.length ? '' : ' disabled'}`}>
              <input type="checkbox" checked={showRoutes && !!run?.contact.first.length} disabled={!run?.contact.first.length} onChange={(e) => setShowRoutes(e.target.checked)} /> Contact routes
            </label>
            {!run?.contact.first.length && <p className="micro faint">No contact was recorded in this world.</p>}
            {showPeople && (
              <ul className="act-legend" aria-label="Activity colours">
                {Object.entries(ACTIVITY_GROUP_COLOR).map(([g, c]) => (
                  <li key={g}>
                    <span style={{ background: c }} />
                    {g}
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <fieldset>
            <legend>Camera</legend>
            <div className="cam-grid">
              {(['orbit', 'top', 'cinematic'] as CameraView[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  className="btn small"
                  aria-pressed={view === v && focusTile === null}
                  disabled={!mode3d}
                  onClick={() => {
                    setFocusTile(null);
                    setFocusRegion(null);
                    setView(v);
                  }}
                >
                  {v === 'orbit' ? 'Reset' : v === 'top' ? 'Top-down' : 'Cinematic'}
                </button>
              ))}
            </div>
            <select
              className="input"
              aria-label="Focus on a region"
              value={focusRegion ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                setFocusTile(null);
                if (v === '') {
                  setFocusRegion(null);
                  setView('orbit');
                } else {
                  setFocusRegion(Number(v));
                  setView('region');
                }
              }}
            >
              <option value="">Focus a region…</option>
              {REGIONS.map((r, k) => (
                <option key={r} value={k}>
                  {r} · {curriculumOf(meta, r)}
                </option>
              ))}
            </select>
            <div className="seg" role="group" aria-label="Rendering">
              <button type="button" aria-pressed={mode3d} disabled={!webglOk} onClick={() => setMode3d(true)}>
                3D model
              </button>
              <button type="button" aria-pressed={!mode3d} onClick={() => setMode3d(false)}>
                Flat map
              </button>
            </div>
            {!webglOk && <p className="micro faint">WebGL 2 is not available here, so the flat map is shown.</p>}
            <p className="micro faint">Drag to orbit · right-drag or two fingers to pan · wheel or pinch to zoom.</p>
          </fieldset>
          <p className="micro faint atlas-keys">
            Keys: <kbd>Space</kbd> play · <kbd>←</kbd> <kbd>→</kbd> month · <kbd>Shift</kbd>+arrow year · <kbd>F</kbd> full
            screen · <kbd>[</kbd> <kbd>]</kbd> panels
          </p>
          </div>
        </aside>

        <div className="atlas-stage">
          {!colors || !world ? (
            <Loading label="Rebuilding the world from its seed" />
          ) : mode3d ? (
            <Suspense fallback={<Loading label="Raising the terrain" />}>
              <WorldScene
                ariaLabel={`${meta.title}, ${monthLabel(month)}: ${fmt(total)} people alive. Use the controls and the inspector for the same information as text.`}
                world={world}
                colors={colors}
                settlements={settlements}
                presence={presence}
                routes={routes}
                view={view}
                focusRegion={focusRegion}
                focusTile={focusTile}
                regionLabels={labels}
                // the default view sits a little lower so the top labels clear the stage badge
                offsetY={view === 'orbit' && focusTile === null ? -6 : 0}
                cameraSmooth={0.95}
                // ground photographs only under the terrain layer; data layers keep their colours clean
                detail={layer === 'terrain' ? 1 : 0.35}
                trees={layer === 'terrain'}
                glow={0.55}
                // the world moves only while time plays: an idle atlas draws nothing
                ambient={playing}
                interactive
                onHoverTile={setHover}
                onClickTile={(t) => {
                  setSelected(t);
                  setPanel('world');
                }}
                highlightTile={inspectTile}
                autoRotate={false}
              />
            </Suspense>
          ) : (
            <RingMap2D
              ariaLabel={`${meta.title}, ${monthLabel(month)}: flat map`}
              colors={colors}
              settlements={settlements}
              presence={presence}
              routes={routes}
              highlightTile={inspectTile}
              onHoverTile={setHover}
              onClickTile={(t) => {
                setSelected(t);
                setPanel('world');
              }}
              regionLabels={labels}
            />
          )}
          <div className="stage-tools">
            <button type="button" className={`stage-tool${immersive.on ? ' on' : ''}`} aria-keyshortcuts="F" onClick={immersive.toggle}>
              <span aria-hidden="true">{immersive.on ? '⤡' : '⤢'}</span>
              <span className="st-text">{immersive.on ? 'Exit full screen' : 'Full screen'}</span>
            </button>
          </div>
          <details className="atlas-drawn">
            <summary>How this is drawn</summary>
            <ul>
              <li>
                <Claim kind="recorded" compact /> Recorded: terrain, elevation and rivers of every tile; where each settlement
                stood and its people, households, food and structures; who was at work on which tile; the layers; every event
                on the timeline.
              </li>
              <li>
                <Claim kind="artistic" compact /> Display choices: the ring laid out as a disc around an inner sea, the
                terraced relief, aerial ground photographs shaded by the recorded terrain type, sky, water and light. Houses
                stand one per recorded household (up to forty) at made-up spots inside the tile; trees mark recorded forest;
                the hearth glow grows with the recorded population. Contact routes are arcs between the settlements that
                first met; the paths walked were not recorded.
              </li>
              <li>
                Nothing is interpolated: time moves in whole recorded months. Only the camera glides between views.
              </li>
            </ul>
          </details>
          <div className="stage-badge" style={{ ['--c' as string]: meta.color }}>
            <span className="sb-code">{meta.code}</span>
            <span className="sb-title">{meta.title}</span>
            <span className="sb-time">{monthLabel(month)}</span>
            {/* until the month's recorded frame arrives there is no count to show, and zero would be false */}
            <span className="sb-pop">
              <b>{frame ? fmt(total) : '…'}</b> alive
            </span>
            {meta.exploratory && <span className="tag-exploratory">exploratory · from year 60</span>}
          </div>
          {frame && frame.shocks.length > 0 && <div className="stage-shock" role="status">{frame.shocks.map((s) => cap(s.replace(/_/g, ' '))).join(' · ')}</div>}
        </div>

        <aside className="atlas-inspector" aria-label="Inspector">
          <button
            type="button"
            className="panel-toggle"
            aria-expanded={panels.inspector}
            aria-controls="atlas-inspector-body"
            aria-keyshortcuts="]"
            onClick={() => togglePanel('inspector')}
            title={panels.inspector ? 'Hide the inspector ( ] )' : 'Show the inspector ( ] )'}
          >
            <span className="pt-icon" aria-hidden="true">
              {panels.inspector ? '›' : '‹'}
            </span>
            <span className="pt-label">Inspector</span>
          </button>
          <div id="atlas-inspector-body" className="panel-body" hidden={!panels.inspector}>
          <h2 className="sr-only">Inspector</h2>
          <div className="seg" role="tablist" aria-label="Inspector views">
            {(['world', 'settlements', 'events'] as const).map((p) => (
              <button key={p} type="button" role="tab" aria-selected={panel === p} onClick={() => setPanel(p)}>
                {p === 'world' ? 'World' : p === 'settlements' ? 'Settlements' : 'Events'}
              </button>
            ))}
          </div>

          {panel === 'world' && (
            <div className="insp-body">
              <table className="data-table region-table">
                <caption>
                  Recorded monthly frame · {monthLabel(month)}
                  {month === MONTHS - 1 && run && (
                    <>
                      {' '}
                      · The report’s end state (day 36,000, a month later) is {fmt(run.end.total)} people.
                    </>
                  )}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Region</th>
                    <th scope="col">People</th>
                    <th scope="col">Homes</th>
                    <th scope="col">Inst.</th>
                    <th scope="col">Tech</th>
                  </tr>
                </thead>
                <tbody>
                  {REGIONS.map((r, k) => {
                    const row = frame?.regions[k];
                    return (
                      <tr key={r}>
                        <th scope="row">
                          <button
                            type="button"
                            className="linkish rtag"
                            onClick={() => {
                              setFocusTile(null);
                              setFocusRegion(k);
                              setView('region');
                            }}
                            title={`Focus ${r}`}
                          >
                            <span className="rdot" style={{ ['--c' as string]: REGION_COLOR[r] }} />
                            <b>{r}</b> <i>{curriculumOf(meta, r)}</i>
                          </button>
                        </th>
                        <td>{fmt(row?.[0])}</td>
                        <td>{fmt(row?.[2])}</td>
                        <td>{fmt(row?.[3])}</td>
                        <td>{fmt(row?.[4])}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {inspectTile !== null && world ? (
                <TileCard world={world} tile={inspectTile} frame={frame} run={run} code={meta.code} onFly={mode3d ? () => flyTo(inspectTile) : undefined} />
              ) : (
                <p className="small faint insp-hint">Hover or select a tile to inspect it.</p>
              )}
              {yearEvents.length > 0 && (
                <div className="insp-events">
                  <h3 className="label-h">In year {year}</h3>
                  <ul>
                    {yearEvents.slice(0, 8).map((e) => (
                      <li key={`${e.seq}-${e.kind}`}>
                        <button type="button" className="linkish" onClick={() => jumpTo(e)}>
                          <span className="ev-dot" style={{ background: EVENT_COLOR[e.kind] }} />
                          {e.label}
                        </button>{' '}
                        <Cite code={meta.code} seq={e.seq} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {panel === 'settlements' && (
            <div className="insp-body">
              <ul className="set-list">
                {[...(frame?.settlements ?? [])]
                  .sort((a, b) => b[2] - a[2])
                  .map((s) => {
                    const info = run?.settlements[s[0]];
                    const r = (info?.region ?? regionOfTile(s[1])) as Region;
                    return (
                      <li key={s[0]}>
                        <button
                          type="button"
                          className={`set-item${selected === s[1] ? ' on' : ''}`}
                          onClick={() => {
                            flyTo(s[1]);
                            setPanel('world');
                          }}
                        >
                          <span className="rdot" style={{ ['--c' as string]: REGION_COLOR[r] }} />
                          <span className="set-id">{info?.id ?? s[0]}</span>
                          <span className="set-pop">{fmt(s[2])}</span>
                          <span className="set-meta">
                            {fmt(s[3])} homes · food {fmt(s[4])}
                          </span>
                        </button>
                      </li>
                    );
                  })}
              </ul>
              {!frame?.settlements.length && <p className="small faint">No settlement is recorded in this frame.</p>}
            </div>
          )}

          {panel === 'events' && (
            <div className="insp-body">
              <p className="micro faint">{fmt(events.length)} recorded events in this world. Select one to travel there.</p>
              <ol className="ev-list">
                {events.map((e) => (
                  <li key={`${e.seq}-${e.kind}-${e.label}`} className={e.month <= month ? 'past' : ''}>
                    <button type="button" className="linkish" onClick={() => jumpTo(e)}>
                      <span className="ev-year">Y{yearOf(e.t)}</span>
                      <span className="ev-dot" style={{ background: EVENT_COLOR[e.kind] }} />
                      <span>{e.label}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
          </div>
        </aside>
      </div>

      <div className="atlas-timeline">
        <div className="tl-buttons">
          <button type="button" className="btn small" onClick={() => nextEvent(-1)} aria-label="Previous event">
            ⇤
          </button>
          <button type="button" className="btn small" onClick={() => step(-12)} aria-label="−1y, back one year">
            −1y
          </button>
          <button type="button" className="btn small" onClick={() => step(-1)} aria-label="−1m, back one month">
            −1m
          </button>
          <button type="button" className="btn small play" onClick={() => setPlaying((p) => !p)} aria-pressed={playing} aria-label={playing ? 'Pause' : 'Play the century'}>
            {playing ? '❚❚ Pause' : '▶ Play'}
          </button>
          <button type="button" className="btn small" onClick={() => step(1)} aria-label="+1m, forward one month">
            +1m
          </button>
          <button type="button" className="btn small" onClick={() => step(12)} aria-label="+1y, forward one year">
            +1y
          </button>
          <button type="button" className="btn small" onClick={() => nextEvent(1)} aria-label="Next event">
            ⇥
          </button>
          <button
            type="button"
            className="btn small tl-speed"
            onClick={() => setSpeed((s) => (s + 1) % SPEEDS.length)}
            aria-label={`${SPEEDS[speed]!.label}: playback speed, ${SPEEDS[speed]!.label.replace('/s', ' a second')}`}
          >
            {SPEEDS[speed]!.label}
          </button>
        </div>
        <div className="tl-track">
          <PopulationTrack series={popSeries} month={month} months={MONTHS} />
          <div className="tl-events" aria-hidden="true">
            {events.map((e) => (
              <span key={`${e.seq}-${e.kind}-${e.label}`} className={`tl-ev k-${e.kind}`} style={{ left: `${(100 * e.month) / (MONTHS - 1)}%`, background: EVENT_COLOR[e.kind] }} title={`Year ${yearOf(e.t)}: ${e.label}`} />
            ))}
            {branchFrom !== null && <span className="tl-branch" style={{ left: `${(100 * branchFrom) / (MONTHS - 1)}%` }} title="The branch begins (year 60)" />}
          </div>
          <input
            type="range"
            min={0}
            max={MONTHS - 1}
            step={1}
            value={month}
            aria-label="Historical time"
            aria-valuetext={monthLabel(month)}
            onChange={(e) => {
              setPlaying(false);
              setMonth(Number(e.target.value));
            }}
          />
          <div className="tl-years" aria-hidden="true">
            {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((y) => (
              <span key={y} style={{ left: `${y}%` }}>
                {y}
              </span>
            ))}
          </div>
        </div>
        <p className="tl-readout">
          Year <b>{year}</b> · month <b>{monthOfYear}</b> of 12 <span className="faint">· recorded month {fmt(month + 1)} of {fmt(MONTHS)}</span>
        </p>
        <div className="tl-legend" aria-hidden="true">
          <span>
            <i className="tl-legend-pop" />
            Population, yearly
          </span>
          {(Object.keys(EVENT_LABEL) as EventKind[]).map((k) => (
            <span key={k}>
              <i style={{ background: EVENT_COLOR[k] }} />
              {EVENT_LABEL[k]}
            </span>
          ))}
        </div>
      </div>
      <p className="sr-only">
        Keyboard: space plays or pauses, the arrow keys step one month, shift and an arrow key steps one year, F toggles
        full screen, the bracket keys hide or show the side panels. The inspector lists every region and settlement as
        text. <Link to="/universes">Compare universes</Link>.
      </p>
    </div>
  );
}
