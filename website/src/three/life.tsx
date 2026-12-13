// What lives on the land, drawn from the recorded monthly frames: settlements (one small house per recorded
// household, a hearth light sized by the recorded population), people at work, contact routes. Trees stand on
// recorded forest tiles; their number and placement are a display choice.

import { useFrame, useThree } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { N_TILES, tileCenter, tileSector, type WorldTiles } from '../lib/world';
import { tileHeight } from './terrain';
import type { PresenceMark, RouteMark, SettlementMark } from './WorldScene';

/** Houses drawn per settlement at most; larger settlements keep their recorded number in the text views. */
export const MAX_HOUSES = 40;

// a soft round point sprite with per-point size, colour and flicker phase
const pointVert = /* glsl */ `
  attribute float size;
  attribute vec3 color;
  attribute float phase;
  varying vec3 vColor;
  uniform float uScale;
  uniform float uMax;
  uniform float uTime;
  uniform float uFlicker;
  void main() {
    float f = 1.0 + uFlicker * (0.07 * sin(uTime * 2.3 + phase * 6.2831) + 0.04 * sin(uTime * 5.1 + phase * 17.0));
    vColor = color * f;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(uMax, size * f * uScale / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const pointFrag = /* glsl */ `
  varying vec3 vColor;
  uniform float uSoft;
  uniform float uCore;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.5 - uSoft, d);
    // an optional bright core with a long soft falloff, like a fire seen from far away
    a = mix(a, a * a * 0.55 + exp(-d * d * 60.0) * 0.9, uCore);
    gl_FragColor = vec4(vColor, a);
  }
`;

export function Points({
  positions,
  colors,
  sizes,
  phases,
  soft = 0.25,
  additive = false,
  core = false,
  scale = 900,
  maxPx = 24,
  time,
  flicker = false,
}: {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  phases?: Float32Array;
  soft?: number;
  additive?: boolean;
  core?: boolean;
  scale?: number;
  maxPx?: number;
  time?: { value: number };
  flicker?: boolean;
}) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('phase', new THREE.BufferAttribute(phases ?? new Float32Array(sizes.length), 1));
    return g;
  }, [positions, colors, sizes, phases]);
  useEffect(() => () => geo.dispose(), [geo]);
  const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: pointVert,
        fragmentShader: pointFrag,
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uScale: { value: scale * dpr },
          uSoft: { value: soft },
          uMax: { value: maxPx * dpr },
          uCore: { value: core ? 1 : 0 },
          uFlicker: { value: flicker ? 1 : 0 },
          uTime: time ?? { value: 0 },
        },
      }),
    [additive, soft, scale, maxPx, core, flicker, time, dpr],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  return <points geometry={geo} material={mat} frustumCulled={false} />;
}

const hash = (i: number, k: number) => ((((i + 1) * 2654435761) ^ ((k + 7) * 40503)) >>> 0) / 4294967296;

function houseGeometry(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(1, 0.62, 1);
  body.translate(0, 0.31, 0);
  const roof = new THREE.ConeGeometry(0.82, 0.5, 4, 1);
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 0.62 + 0.25, 0);
  const g = mergeGeometries([body.toNonIndexed(), roof.toNonIndexed()])!;
  body.dispose();
  roof.dispose();
  g.computeVertexNormals();
  return g;
}

const _o = new THREE.Object3D();
const _c = new THREE.Color();
const WARM = new THREE.Color('#d2b48a');
const EMBER = new THREE.Color('#ffc27a');

/** Settlements: one house per recorded household (up to MAX_HOUSES) around a hearth sized by the recorded population. */
export function Settlements({
  world,
  marks,
  time,
  flicker,
  glow = 1,
}: {
  world: WorldTiles;
  marks: SettlementMark[];
  time: { value: number };
  flicker: boolean;
  glow?: number;
}) {
  const houses = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const geo = useMemo(houseGeometry, []);
  useEffect(() => () => geo.dispose(), [geo]);
  const capacity = 160 * MAX_HOUSES;

  useEffect(() => {
    const m = houses.current;
    if (!m) return;
    let n = 0;
    for (const s of marks.slice(0, 160)) {
      const [cx, cz] = tileCenter(s.tile);
      const h = tileHeight(world, s.tile);
      const count = Math.max(1, Math.min(MAX_HOUSES, s.households ?? Math.ceil(s.pop / 4)));
      const size = Math.max(0.1, Math.min(0.22, 0.62 / Math.sqrt(count)));
      _c.set(s.color).lerp(WARM, 0.55);
      for (let k = 0; k < count && n < capacity; k++) {
        // sunflower spiral inside the tile, so houses never spill onto a neighbour of another height
        const r = 0.42 * Math.sqrt((k + 0.5) / count);
        const a = k * 2.39996 + hash(s.tile, 1) * 6.28;
        _o.position.set(cx + Math.cos(a) * r, h, cz + Math.sin(a) * r);
        _o.rotation.set(0, a + hash(s.tile, k) * 0.6, 0);
        const v = 0.86 + hash(s.tile, k + 99) * 0.3;
        _o.scale.set(size, size * v, size);
        _o.updateMatrix();
        m.setMatrixAt(n, _o.matrix);
        m.setColorAt(n, _c);
        n++;
      }
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
  }, [marks, world, invalidate, capacity]);

  const embers = useMemo(() => {
    const n = marks.length;
    const p = new Float32Array(n * 3),
      c = new Float32Array(n * 3),
      s = new Float32Array(n),
      ph = new Float32Array(n);
    marks.forEach((m, i) => {
      const [x, z] = tileCenter(m.tile);
      p.set([x, tileHeight(world, m.tile) + 0.32, z], i * 3);
      _c.set(m.color).lerp(EMBER, 0.62);
      // dimmer where the glow is drawn smaller (the atlas), so close views do not blow out to white
      const k = (m.selected ? 2.6 : 1.7) * Math.sqrt(Math.min(1, glow));
      c.set([_c.r * k, _c.g * k * 0.92, _c.b * k * 0.7], i * 3);
      s[i] = 2.6 + Math.sqrt(m.pop) * 1.35 + (m.selected ? 4 : 0);
      ph[i] = hash(m.tile, 3);
    });
    return { p, c, s, ph };
  }, [marks, world, glow]);

  return (
    <group>
      <instancedMesh ref={houses} args={[geo, undefined, capacity]} castShadow receiveShadow frustumCulled={false}>
        <meshStandardMaterial flatShading roughness={0.85} metalness={0} />
      </instancedMesh>
      {marks.length > 0 && <Points positions={embers.p} colors={embers.c} sizes={embers.s} phases={embers.ph} additive core scale={1250 * glow} maxPx={64 * Math.max(0.3, glow)} time={time} flicker={flicker} />}
    </group>
  );
}

const TREE_GREENS = ['#2d4729', '#34512e', '#283f25', '#3b5733', '#30492c'].map((c) => new THREE.Color(c));

/** Trees on the recorded forest tiles (two or three per tile, placed deterministically); none where a settlement stands. */
export function Trees({ world, skipTiles }: { world: WorldTiles; skipTiles: Set<number> }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const forest = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < N_TILES; i++) if (world.terrain[i] === 4) out.push(i);
    return out;
  }, [world]);
  const geo = useMemo(() => {
    const crown = new THREE.ConeGeometry(0.2, 0.62, 6, 1);
    crown.translate(0, 0.42, 0);
    const lower = new THREE.ConeGeometry(0.26, 0.4, 6, 1);
    lower.translate(0, 0.24, 0);
    const g = mergeGeometries([crown.toNonIndexed(), lower.toNonIndexed()])!;
    crown.dispose();
    lower.dispose();
    g.computeVertexNormals();
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  const capacity = forest.length * 3;

  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    let n = 0;
    for (const tile of forest) {
      if (skipTiles.has(tile)) continue;
      const { a0, a1, r0, r1 } = tileSector(tile);
      const h = tileHeight(world, tile);
      const count = 2 + (hash(tile, 5) > 0.55 ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const fa = 0.18 + hash(tile, k * 2) * 0.64;
        const fr = 0.18 + hash(tile, k * 2 + 1) * 0.64;
        const a = a0 + (a1 - a0) * fa;
        const r = r0 + (r1 - r0) * fr;
        _o.position.set(Math.cos(a) * r, h, Math.sin(a) * r);
        _o.rotation.set(0, hash(tile, k + 11) * 6.28, 0);
        const sc = (0.72 + hash(tile, k + 21) * 0.55) * 0.66;
        _o.scale.set(sc, sc * (0.9 + hash(tile, k + 31) * 0.35), sc);
        _o.updateMatrix();
        m.setMatrixAt(n, _o.matrix);
        _c.copy(TREE_GREENS[Math.floor(hash(tile, k + 41) * TREE_GREENS.length)]!);
        m.setColorAt(n, _c);
        n++;
      }
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    invalidate();
  }, [forest, skipTiles, world, invalidate]);

  return (
    <instancedMesh ref={ref} args={[geo, undefined, Math.max(1, capacity)]} castShadow receiveShadow frustumCulled={false}>
      <meshStandardMaterial flatShading roughness={0.92} metalness={0} />
    </instancedMesh>
  );
}

export function Presence({ world, marks }: { world: WorldTiles; marks: PresenceMark[] }) {
  const data = useMemo(() => {
    const n = marks.length;
    const p = new Float32Array(n * 3),
      c = new Float32Array(n * 3),
      s = new Float32Array(n);
    marks.forEach((m, i) => {
      const { a0, a1, r0, r1 } = tileSector(m.tile);
      const fa = 0.25 + ((m.slot * 37) % 50) / 100;
      const fr = 0.25 + ((m.slot * 61) % 50) / 100;
      const a = a0 + (a1 - a0) * fa;
      const r = r0 + (r1 - r0) * fr;
      p.set([Math.cos(a) * r, tileHeight(world, m.tile) + 0.5, Math.sin(a) * r], i * 3);
      _c.set(m.color).multiplyScalar(1.25);
      c.set([_c.r, _c.g, _c.b], i * 3);
      s[i] = 1.7 + Math.sqrt(m.count) * 1.2;
    });
    return { p, c, s };
  }, [marks, world]);
  if (!marks.length) return null;
  return <Points positions={data.p} colors={data.c} sizes={data.s} soft={0.22} scale={1150} maxPx={11} />;
}

type LineHandle = { material?: { dashOffset: number } };

export function Routes({ world, routes, animate }: { world: WorldTiles; routes: RouteMark[]; animate: boolean }) {
  const refs = useRef<(LineHandle | null)[]>([]);
  useFrame((_, dt) => {
    if (!animate) return;
    for (const l of refs.current) if (l?.material) l.material.dashOffset -= dt * 0.9;
  });
  return (
    <group>
      {routes.map((r, i) => {
        const [x0, z0] = tileCenter(r.from);
        const [x1, z1] = tileCenter(r.to);
        const h0 = tileHeight(world, r.from) + 0.6;
        const h1 = tileHeight(world, r.to) + 0.6;
        const mid = new THREE.Vector3((x0 + x1) / 2, Math.max(h0, h1) + 7, (z0 + z1) / 2);
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x0, h0, z0), mid, new THREE.Vector3(x1, h1, z1));
        return (
          <Line
            key={i}
            ref={(el) => {
              refs.current[i] = el as unknown as LineHandle | null;
            }}
            points={curve.getPoints(48)}
            color={r.color}
            lineWidth={2}
            dashed
            dashSize={0.8}
            gapSize={0.5}
            transparent
            opacity={0.95}
          />
        );
      })}
    </group>
  );
}
