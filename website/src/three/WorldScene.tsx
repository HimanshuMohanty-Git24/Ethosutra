// The ring world in three dimensions (React Three Fiber). The land, its settlements, people at work and contact
// routes come from the record; the sky, the moving sea, the photographic ground detail, the light and the trees on
// forest tiles are display choices. Renders on demand: a gentle ambient ticker (water, hearth flicker) runs only
// while motion is allowed, the page is visible and the device renders in hardware; otherwise frames are drawn only
// when something changes. Quality steps down on small or slow devices.

import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { CameraControls, Environment, Line, PerformanceMonitor } from '@react-three/drei';
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { usePrefersReducedMotion } from '../components/Bits';
import { N_TILES, R_IN, R_OUT, regionAngle, tileCenter, tileSector, type WorldTiles } from '../lib/world';
import { applyColors, buildTerrainGeometry, tileHeight, TRIS_PER_TILE, WATER_Y } from './terrain';
import { DUSK_HDR, loadSkyTextures, loadTerrainTextures, type SkyTextures } from './textures';
import { applyTerrainTextures, makeSkyMaterial, makeTerrainMaterial, makeWaterMaterial, skyUniforms } from './materials';
import { Presence, Routes, Settlements, Trees } from './life';

export type CameraView = 'orbit' | 'top' | 'cinematic' | 'region' | 'hero' | 'sky';
export type Quality = 'high' | 'medium' | 'low';

export interface SettlementMark {
  tile: number;
  pop: number;
  color: string;
  selected?: boolean;
  /** recorded households in this frame (one small house each, up to a cap) */
  households?: number;
}
export interface PresenceMark {
  tile: number;
  count: number;
  color: string;
  /** small deterministic offset inside the tile so activities on one tile do not stack */
  slot: number;
}
export interface RouteMark {
  from: number;
  to: number;
  color: string;
}

export interface WorldSceneProps {
  world: WorldTiles;
  colors: Float32Array;
  settlements?: SettlementMark[];
  presence?: PresenceMark[];
  routes?: RouteMark[];
  view?: CameraView;
  focusRegion?: number | null;
  focusTile?: number | null;
  autoRotate?: boolean;
  regionLabels?: { k: number; text: string; color: string }[];
  /** screen areas the labels must keep clear of, as fractions of the canvas: [left, top, right, bottom] */
  labelAvoid?: [number, number, number, number][];
  onHoverTile?: (tile: number | null) => void;
  onClickTile?: (tile: number) => void;
  highlightTile?: number | null;
  /** pause rendering (off-screen) */
  paused?: boolean;
  interactive?: boolean;
  /** overall slow reveal 0..1 for the homepage */
  reveal?: number;
  /** shift the view sideways / vertically (world units), e.g. to clear space for text */
  offsetX?: number;
  offsetY?: number;
  /** gentle ambient motion (sea, hearths, route dashes, slow drift) when motion is allowed; default true */
  ambient?: boolean;
  /** trees on recorded forest tiles; default true */
  trees?: boolean;
  /** strength of the photographic ground detail, 0..1; default 1 */
  detail?: number;
  /** rendering quality; 'auto' picks from the device and steps down if frames are slow */
  quality?: Quality | 'auto';
  /** camera damping in seconds (longer = slower, more cinematic flights); default 0.7 */
  cameraSmooth?: number;
  /** size of the hearth glow relative to the homepage's; default 1 */
  glow?: number;
  children?: ReactNode;
}

const SUN = new THREE.Vector3(-60, 75, -40);
const SUN_DIR = SUN.clone().normalize();
/** the colour the sea and land fade into at the horizon; also the sky's horizon */
const HORIZON = new THREE.Color('#55453e');

function Terrain({ world, colors, onHoverTile, onClickTile, reveal = 1, detail = 1 }: Pick<WorldSceneProps, 'world' | 'colors' | 'onHoverTile' | 'onClickTile' | 'reveal' | 'detail'>) {
  const { geometry } = useMemo(() => buildTerrainGeometry(world), [world]);
  const { material, uniforms } = useMemo(makeTerrainMaterial, []);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    applyColors(geometry, colors);
    invalidate();
  }, [geometry, colors, invalidate]);
  useEffect(() => {
    let alive = true;
    loadTerrainTextures().then(
      (t) => {
        if (!alive) return;
        applyTerrainTextures(uniforms, t);
        invalidate();
      },
      () => undefined, // the land still draws in its recorded colours without the photographs
    );
    return () => {
      alive = false;
    };
  }, [uniforms, invalidate]);
  useEffect(() => {
    uniforms.uDetail.value = Math.max(0, Math.min(1, detail));
    invalidate();
  }, [detail, uniforms, invalidate]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  const tileOf = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.faceIndex === undefined || e.faceIndex === null ? null : Math.floor(e.faceIndex / TRIS_PER_TILE));
  return (
    <mesh
      geometry={geometry}
      material={material}
      castShadow
      receiveShadow
      scale={[1, Math.max(0.001, reveal), 1]}
      onPointerMove={
        onHoverTile
          ? (e) => {
              e.stopPropagation();
              onHoverTile(tileOf(e));
            }
          : undefined
      }
      onPointerOut={onHoverTile ? () => onHoverTile(null) : undefined}
      onClick={
        onClickTile
          ? (e) => {
              e.stopPropagation();
              const t = tileOf(e);
              if (t !== null && t < N_TILES) onClickTile(t);
            }
          : undefined
      }
    />
  );
}

/** The sky (the Milky Way above a dusk horizon) and the sea that reflects it. Both are display choices. */
function SkyAndSea({ time }: { time: { value: number } }) {
  const invalidate = useThree((s) => s.invalidate);
  const u = useMemo(() => skyUniforms(null), []);
  const sky = useMemo(() => makeSkyMaterial(u), [u]);
  const water = useMemo(() => makeWaterMaterial(u, time), [u, time]);
  useEffect(() => {
    u.uHorizon.value.copy(HORIZON);
    water.uniforms.uSunDir!.value.copy(SUN_DIR);
    let alive = true;
    loadSkyTextures().then(
      (t: SkyTextures) => {
        if (!alive) return;
        u.uStars.value = t.stars;
        u.uDusk.value = t.dusk;
        u.uSkyOn.value = 1;
        invalidate();
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [u, water, invalidate]);
  useEffect(
    () => () => {
      sky.dispose();
      water.dispose();
    },
    [sky, water],
  );
  // fog starts beyond the world wherever the camera is, so the land stays crisp and only the far sea fades
  useFrame(({ camera, scene }) => {
    const f = scene.fog as THREE.Fog | null;
    if (!f) return;
    const d = camera.position.length();
    f.near = d + 30;
    f.far = d + 520;
  });
  return (
    <group>
      <mesh material={sky} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[800, 48, 24]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={WATER_Y} material={water}>
        <circleGeometry args={[760, 160]} />
      </mesh>
    </group>
  );
}

function TileHighlight({ world, tile }: { world: WorldTiles; tile: number }) {
  const { a0, a1, r0, r1 } = tileSector(tile);
  const h = tileHeight(world, tile) + 0.06;
  const pts: [number, number, number][] = [
    [Math.cos(a0) * r0, h, Math.sin(a0) * r0],
    [Math.cos(a1) * r0, h, Math.sin(a1) * r0],
    [Math.cos(a1) * r1, h, Math.sin(a1) * r1],
    [Math.cos(a0) * r1, h, Math.sin(a0) * r1],
    [Math.cos(a0) * r0, h, Math.sin(a0) * r0],
  ];
  return <Line points={pts} color="#fbf7ec" lineWidth={2.2} />;
}

function CameraRig({
  view = 'orbit',
  focusRegion,
  focusTile,
  world,
  interactive,
  offsetX = 0,
  offsetY = 0,
  smooth = 0.7,
}: {
  view?: CameraView;
  focusRegion?: number | null;
  focusTile?: number | null;
  world: WorldTiles;
  interactive?: boolean;
  offsetX?: number;
  offsetY?: number;
  smooth?: number;
}) {
  const ref = useRef<CameraControls>(null);
  // reduced motion: camera changes are cuts, not flights
  const animate = !usePrefersReducedMotion();
  useEffect(() => {
    ref.current?.setFocalOffset(offsetX, offsetY, 0, animate);
  }, [offsetX, offsetY, animate]);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  // narrower and portrait screens see less of the ring: move the camera back so the world and its labels still fit
  const k = aspect < 1.45 ? Math.min(2.4, 1.45 / Math.max(0.45, aspect)) : 1;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const look = (px: number, py: number, pz: number, tx: number, ty: number, tz: number) =>
      c.setLookAt(tx + (px - tx) * k, ty + (py - ty) * k, tz + (pz - tz) * k, tx, ty, tz, animate);
    if (focusTile !== null && focusTile !== undefined) {
      const [x, z] = tileCenter(focusTile);
      const h = tileHeight(world, focusTile);
      // a three-quarter view from outside the ring: the settlement, its houses and the land around it
      const out = Math.hypot(x, z) || 1;
      look(x + (x / out) * 21, h + 24, z + (z / out) * 21, x, h, z);
      return;
    }
    if (view === 'region' && focusRegion !== null && focusRegion !== undefined) {
      const a = regionAngle(focusRegion);
      const rm = (R_IN + R_OUT) / 2;
      const tx = Math.cos(a) * rm,
        tz = Math.sin(a) * rm;
      look(Math.cos(a) * (rm + 46), 54, Math.sin(a) * (rm + 46), tx, 0, tz);
      return;
    }
    if (view === 'top') look(0, 228, 0.01, 0, 0, 0);
    else if (view === 'cinematic') look(-66, 30, 104, 0, 0, 6);
    else if (view === 'hero') look(-68, 25, 100, 6, 7, -6);
    else if (view === 'sky') look(-68, 25, 100, 60, 150, -230);
    else look(0, 142, 132, 0, 0, 4);
  }, [view, focusRegion, focusTile, world, k, animate]);
  return (
    <CameraControls
      ref={ref}
      makeDefault
      enabled={interactive !== false}
      minDistance={8}
      maxDistance={260}
      maxPolarAngle={view === 'sky' ? Math.PI * 0.98 : view === 'hero' ? Math.PI * 0.495 : Math.PI * 0.47}
      smoothTime={smooth}
      draggingSmoothTime={0.12}
      dollySpeed={0.6}
    />
  );
}

function Drift({ on, groupRef }: { on: boolean; groupRef: React.RefObject<THREE.Group | null> }) {
  useFrame((_, dt) => {
    if (!on || !groupRef.current) return;
    groupRef.current.rotation.y += Math.min(dt, 0.1) * 0.03;
  });
  return null;
}

/** Requests frames at a modest rate while ambient motion is on and the tab is visible; drives the shared clock. */
function Ticker({ on, fps, time }: { on: boolean; fps: number; time: { value: number } }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!on) return;
    let id = 0;
    let last = 0;
    const loop = (now: number) => {
      id = requestAnimationFrame(loop);
      if (now - last >= 1000 / fps - 2) {
        last = now;
        time.value = now / 1000;
        invalidate();
      }
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [on, fps, time, invalidate]);
  return null;
}

function labelTexture(text: string, color: string): { tex: THREE.CanvasTexture; aspect: number } {
  const dpr = 2;
  const font = `500 ${22 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 64 * dpr;
  const h = 44 * dpr;
  c.width = w;
  c.height = h;
  ctx.font = font;
  ctx.fillStyle = 'rgba(10,13,11,0.78)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2 * dpr;
  const r = h / 2 - 2 * dpr;
  ctx.beginPath();
  ctx.roundRect(2 * dpr, 2 * dpr, w - 4 * dpr, h - 4 * dpr, r);
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(26 * dpr, h / 2, 6 * dpr, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f1ebdd';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 42 * dpr, h / 2 + 1 * dpr);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: w / h };
}

function Label({ text, color, position }: { text: string; color: string; position: [number, number, number] }) {
  const { tex, aspect } = useMemo(() => labelTexture(text, color), [text, color]);
  useEffect(() => () => tex.dispose(), [tex]);
  // A fixed size on screen (about 28 px tall with this camera), so labels stay legible and never balloon when the
  // camera comes close: with sizeAttenuation off, a sprite's scale is a fraction of the view height times tan(fov/2).
  const H = 0.019;
  return (
    <sprite position={position} scale={[H * aspect, H, 1]} renderOrder={10}>
      <spriteMaterial map={tex} transparent depthTest={false} depthWrite={false} toneMapped={false} sizeAttenuation={false} />
    </sprite>
  );
}

function Labels({ labels, avoid = [] }: { labels: { k: number; text: string; color: string }[]; avoid?: [number, number, number, number][] }) {
  const group = useRef<THREE.Group>(null);
  const v = useMemo(() => new THREE.Vector3(), []);
  // Hide a label whose anchor falls in a reserved area (text, a readout) or too close to the canvas edge, where it
  // would be cut off. Runs on every rendered frame, so it follows camera moves.
  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    for (const child of g.children) {
      child.getWorldPosition(v).project(camera);
      const x = (v.x + 1) / 2;
      const y = (1 - v.y) / 2;
      const onScreen = v.z < 1 && x > 0.07 && x < 0.93 && y > 0.05 && y < 0.96;
      child.visible = onScreen && !avoid.some(([l, t, r, b]) => x > l && x < r && y > t && y < b);
    }
  });
  return (
    <group ref={group}>
      {labels.map((l) => {
        const a = regionAngle(l.k);
        const r = R_OUT + 8.5;
        return <Label key={l.k} text={l.text} color={l.color} position={[Math.cos(a) * r, 4.5, Math.sin(a) * r]} />;
      })}
    </group>
  );
}

function Effects({ msaa }: { msaa: number }) {
  return (
    <EffectComposer multisampling={msaa}>
      <Bloom intensity={0.75} luminanceThreshold={0.86} luminanceSmoothing={0.18} mipmapBlur radius={0.72} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.26} darkness={0.66} />
      <Noise premultiply blendFunction={BlendFunction.ADD} opacity={0.12} />
    </EffectComposer>
  );
}

function Scene(p: WorldSceneProps & { quality: Quality; ambientOn: boolean; time: { value: number }; msaa: number }) {
  const group = useRef<THREE.Group>(null);
  const settlementTiles = useMemo(() => new Set((p.settlements ?? []).map((s) => s.tile)), [p.settlements]);
  const shadowSize = p.quality === 'high' ? 2048 : 1024;
  return (
    <>
      <color attach="background" args={[HORIZON.getStyle()]} />
      <fog attach="fog" args={[HORIZON.getStyle(), 200, 700]} />
      <hemisphereLight args={['#b9c6d8', '#15130f', 0.5]} />
      <directionalLight
        position={SUN.toArray()}
        intensity={2.1}
        color="#ffd6a4"
        castShadow={p.quality !== 'low'}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-75}
        shadow-camera-right={75}
        shadow-camera-top={75}
        shadow-camera-bottom={-75}
        shadow-camera-near={10}
        shadow-camera-far={260}
        shadow-bias={-0.0006}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[70, 26, 80]} intensity={0.42} color="#86a9c4" />
      <Suspense fallback={null}>
        <Environment files={DUSK_HDR} environmentIntensity={0.3} />
        <InvalidateOnMount />
      </Suspense>
      <SkyAndSea time={p.time} />
      <group ref={group}>
        <Terrain world={p.world} colors={p.colors} onHoverTile={p.onHoverTile} onClickTile={p.onClickTile} reveal={p.reveal} detail={p.detail} />
        {p.trees !== false && p.quality !== 'low' && <Trees world={p.world} skipTiles={settlementTiles} />}
        {p.settlements && p.settlements.length > 0 && <Settlements world={p.world} marks={p.settlements} time={p.time} flicker={p.ambientOn} glow={p.glow} />}
        {p.presence && p.presence.length > 0 && <Presence world={p.world} marks={p.presence} />}
        {p.routes && p.routes.length > 0 && <Routes world={p.world} routes={p.routes} animate={p.ambientOn} />}
        {p.highlightTile !== null && p.highlightTile !== undefined && <TileHighlight world={p.world} tile={p.highlightTile} />}
        {p.regionLabels && <Labels labels={p.regionLabels} avoid={p.labelAvoid} />}
        {p.children}
      </group>
      <Drift on={!!p.autoRotate && !p.paused && p.ambientOn} groupRef={group} />
      <CameraRig
        view={p.view}
        focusRegion={p.focusRegion}
        focusTile={p.focusTile}
        world={p.world}
        interactive={p.interactive}
        offsetX={p.offsetX}
        offsetY={p.offsetY}
        smooth={p.cameraSmooth}
      />
      {p.quality === 'high' && <Effects msaa={p.msaa} />}
    </>
  );
}

function InvalidateOnMount() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [invalidate]);
  return null;
}

function Invalidator({ deps }: { deps: unknown[] }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return null;
}

function startQuality(q: Quality | 'auto' | undefined): Quality {
  if (typeof window === 'undefined') return 'medium';
  const forced = new URLSearchParams(window.location.search).get('quality');
  if (forced === 'high' || forced === 'medium' || forced === 'low') return forced;
  if (q && q !== 'auto') return q;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const small = Math.min(window.innerWidth, window.innerHeight) < 560;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return coarse || small || (mem !== undefined && mem <= 4) ? 'medium' : 'high';
}

const DPR: Record<Quality, [number, number]> = { high: [1, 1.75], medium: [1, 1.35], low: [1, 1] };
// device pixels each quality may fill; past it the pixel ratio stops rising (never below 1)
const PIXEL_BUDGET: Record<Quality, number> = { high: 5e6, medium: 3.5e6, low: 2.5e6 };

function viewportPixels() {
  return typeof window === 'undefined' ? 1e6 : window.innerWidth * window.innerHeight;
}

function budgetDpr(q: Quality): [number, number] {
  const [lo, hi] = DPR[q];
  const cap = Math.max(1, Math.sqrt(PIXEL_BUDGET[q] / viewportPixels()));
  return [lo, Math.min(hi, cap)];
}

export default function WorldScene(props: WorldSceneProps & { className?: string; ariaLabel: string }) {
  const [quality, setQuality] = useState<Quality>(() => startQuality(props.quality));
  // software rendering (no GPU): keep the picture, but draw frames only when something changes
  const [software, setSoftware] = useState(false);
  const reduced = usePrefersReducedMotion();
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  const time = useMemo(() => ({ value: 0 }), []);
  const ambientOn = props.ambient !== false && !reduced && !software && !props.paused && visible;
  const autoQuality = (props.quality ?? 'auto') === 'auto';
  const dpr = useMemo(() => budgetDpr(quality), [quality]);
  // multisampling is the costliest pass on very large screens (4K and up): drop it there
  const msaa = useMemo(() => {
    const ratio = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, dpr[1]);
    return viewportPixels() * ratio * ratio > 4.5e6 ? 0 : 4;
  }, [dpr]);
  return (
    <div className={`world-canvas q-${quality} ${props.className ?? ''}`} role="img" aria-label={props.ariaLabel}>
      <Canvas
        frameloop={props.paused ? 'never' : 'demand'}
        dpr={dpr}
        shadows={quality === 'low' ? false : 'percentage'}
        camera={{ fov: 34, near: 0.5, far: 1200, position: [0, 142, 132] }}
        gl={{ antialias: quality !== 'high', powerPreference: 'high-performance', preserveDrawingBuffer: false }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.0;
          try {
            const ctx = gl.getContext();
            const ext = ctx.getExtension('WEBGL_debug_renderer_info');
            const name = String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER));
            if (/swiftshader|llvmpipe|software|basic render/i.test(name)) {
              setSoftware(true);
              // without a GPU, a large screen cannot afford the composer
              if (autoQuality && viewportPixels() > 2.2e6) setQuality((q) => (q === 'high' ? 'medium' : q));
            }
          } catch {
            /* the renderer name is optional */
          }
        }}
      >
        {autoQuality && ambientOn && (
          <PerformanceMonitor
            flipflops={3}
            onDecline={() => setQuality((q) => (q === 'high' ? 'medium' : 'low'))}
            onIncline={() => setQuality((q) => (q === 'low' ? 'medium' : q))}
          />
        )}
        <Scene {...props} quality={quality} ambientOn={ambientOn} time={time} msaa={msaa} />
        <Ticker on={ambientOn} fps={quality === 'high' ? 50 : 30} time={time} />
        <Invalidator deps={[props.paused, props.reveal, quality]} />
      </Canvas>
    </div>
  );
}
