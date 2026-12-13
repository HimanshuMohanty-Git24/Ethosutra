// Shaders for the ring world: the terrain (the standard physical material with photographic detail added), the
// sea and the sky. Rendering only: nothing here adds a fact to the world. Colours of the land still come from the
// recorded terrain or the chosen data layer; the textures, the moving water and the sky are display choices.

import * as THREE from 'three';
import { COAST_LAYER, TEX_LAYERS, type SkyTextures, type TerrainTextures } from './textures';

export interface TerrainUniforms {
  uDiff: { value: THREE.DataArrayTexture | null };
  uNor: { value: THREE.DataArrayTexture | null };
  uMeans: { value: THREE.Vector3[] };
  uTexOn: { value: number };
  uDetail: { value: number };
  uScale: { value: number };
  uNormalScale: { value: number };
}

const N_LAYERS = TEX_LAYERS.length;

/** The land: per-tile colours (vertex colours), flat-shaded terraces, plus aerial detail and normal maps. */
export function makeTerrainMaterial(): { material: THREE.MeshStandardMaterial; uniforms: TerrainUniforms } {
  const uniforms: TerrainUniforms = {
    uDiff: { value: null },
    uNor: { value: null },
    uMeans: { value: Array.from({ length: N_LAYERS }, () => new THREE.Vector3(0.5, 0.5, 0.5)) },
    uTexOn: { value: 0 },
    uDetail: { value: 1 },
    uScale: { value: 1 / 6.5 },
    uNormalScale: { value: 0.9 },
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.32 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aLayer;
attribute float aFlags;
varying vec3 vTW;
varying vec3 vTN;
varying float vTL;
varying float vTF;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vTW = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTN = normalize(mat3(modelMatrix) * normal);
vTL = aLayer;
vTF = aFlags;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform highp sampler2DArray uDiff;
uniform highp sampler2DArray uNor;
uniform vec3 uMeans[${N_LAYERS}];
uniform float uTexOn;
uniform float uDetail;
uniform float uScale;
uniform float uNormalScale;
varying vec3 vTW;
varying vec3 vTN;
varying float vTL;
varying float vTF;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float tTop = step(0.5, vTN.y);
// tops use a plan projection, walls a vertical one; each layer is offset so neighbouring types do not line up
vec2 tUv = mix(vec2(vTW.x + vTW.z, vTW.y * 1.7), vTW.xz, tTop) * uScale + vec2(vTL * 0.37, vTL * 0.61);
int tL = int(vTL + 0.5);
float tRiver = mod(vTF, 2.0) * tTop;
float tCoast = mod(floor(vTF / 2.0), 2.0) * tTop;
if (uTexOn > 0.5) {
  vec3 ta = texture(uDiff, vec3(tUv, vTL)).rgb;
  vec3 tb = texture(uDiff, vec3(tUv * 0.29 + vec2(0.31, 0.17), vTL)).rgb;
  vec3 det = clamp(mix(ta, tb, 0.4) / max(uMeans[tL], vec3(0.012)), 0.0, 2.4);
  if (tCoast > 0.5) {
    vec3 sand = texture(uDiff, vec3(tUv * 1.3, ${COAST_LAYER}.0)).rgb / max(uMeans[${COAST_LAYER}], vec3(0.012));
    det = mix(det, clamp(sand, 0.0, 2.0), 0.5);
  }
  // mostly light and shade from the photograph, only a little of its colour: the hue stays the recorded terrain's
  float tl = dot(det, vec3(0.299, 0.587, 0.114));
  det = pow(mix(vec3(tl), det, 0.38), vec3(1.12));
  diffuseColor.rgb *= mix(vec3(1.0), det, uDetail);
}
// river tiles: darker and wetter (lower roughness below), still the recorded colour
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.7, 0.85), tRiver * 0.5);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.28, tRiver);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (uTexOn > 0.5 && tTop > 0.5) {
  vec3 nm = texture(uNor, vec3(tUv, vTL)).xyz * 2.0 - 1.0;
  nm.xy *= uNormalScale * (1.0 - tRiver * 0.8);
  vec3 nw = normalize(vec3(nm.x, nm.z, nm.y));
  normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
}`,
      );
  };
  material.customProgramCacheKey = () => 'ethosutra-terrain-v1';
  return { material, uniforms };
}

export function applyTerrainTextures(u: TerrainUniforms, t: TerrainTextures | null) {
  u.uDiff.value = t?.diff ?? null;
  u.uNor.value = t?.nor ?? null;
  if (t) u.uMeans.value = t.means;
  u.uTexOn.value = t ? 1 : 0;
}

// ------------------------------------------------------------------------------------------------ sky

/** Direction → panorama lookups shared by the sky and the sea's reflections. */
const SKY_FUNCS = /* glsl */ `
uniform sampler2D uStars;
uniform sampler2D uDusk;
uniform float uStarYaw;
uniform float uDuskYaw;
uniform float uStarK;
uniform float uDuskK;
uniform float uSkyOn;
uniform vec3 uHorizon;
uniform vec3 uDuskTint;
// crisp point stars over the photograph (which is soft when magnified): one in a few hundred cells of a fine grid
float pointStars(vec3 d) {
  vec3 p = d * 520.0;
  vec3 i = floor(p);
  float h = fract(sin(dot(i, vec3(127.1, 311.7, 74.7))) * 43758.5453);
  if (h < 0.9965) return 0.0;
  vec3 o = vec3(fract(h * 13.1), fract(h * 71.7), fract(h * 37.3)) * 0.6 + 0.2;
  float dd = length(fract(p) - o);
  float b = fract(h * 91.3);
  return smoothstep(0.16 + 0.1 * b, 0.0, dd) * (0.25 + 0.75 * b * b);
}
vec3 skyColor(vec3 d, float pts) {
  d = normalize(d);
  float e = clamp(asin(clamp(d.y, -1.0, 1.0)) / 1.5707963, 0.0, 1.0);
  float az = atan(d.z, d.x) / 6.2831853;
  vec3 dusk = texture2D(uDusk, vec2(fract(az + uDuskYaw), 0.5 + 0.5 * e)).rgb;
  // the photograph's horizon is rocky: map the sky above it onto ours, starting a little over the rocks
  vec3 stars = texture2D(uStars, vec2(fract(az + uStarYaw), 1.0 - 0.37 * (1.0 - e))).rgb;
  // a warm band of dusk that hugs the horizon, the Milky Way above it
  float hi = smoothstep(0.0, 0.16, e);
  vec3 col = dusk * uDuskTint * uDuskK * exp(-e * 6.5) + stars * uStarK * hi + vec3(0.95, 0.92, 1.0) * (pts > 0.0 ? pointStars(d) * pts : 0.0) * hi * 1.4;
  return mix(uHorizon, col, uSkyOn);
}
`;

export function skyUniforms(sky: SkyTextures | null) {
  return {
    uStars: { value: sky?.stars ?? null },
    uDusk: { value: sky?.dusk ?? null },
    uStarYaw: { value: 0.6 },
    uDuskYaw: { value: 0.95 },
    uStarK: { value: 1.35 },
    uDuskK: { value: 0.62 },
    uDuskTint: { value: new THREE.Vector3(1.0, 0.76, 0.52) },
    uSkyOn: { value: sky ? 1 : 0 },
    uHorizon: { value: new THREE.Color('#1b2226') },
  };
}

export function makeSkyMaterial(u: ReturnType<typeof skyUniforms>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: u,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // on the far plane
      }`,
    fragmentShader: /* glsl */ `
      ${SKY_FUNCS}
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float below = smoothstep(0.02, -0.04, d.y);
        vec3 col = mix(skyColor(d, 1.0), uHorizon, below);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ------------------------------------------------------------------------------------------------ sea

export function makeWaterMaterial(u: ReturnType<typeof skyUniforms>, time: { value: number }): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uSunDir: { value: new THREE.Vector3(-0.55, 0.62, -0.37).normalize() },
        uSunCol: { value: new THREE.Color('#ffd7a3') },
        uDeep: { value: new THREE.Color('#08151a') },
        uMid: { value: new THREE.Color('#10262e') },
      },
    ]),
    fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      ${SKY_FUNCS}
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      varying vec3 vW;
      // a few long swells and many small ripples: sums of directional waves, returned as the slope (dh/dx, dh/dz)
      vec2 slope(vec2 p, float t, float fp) {
        vec2 g = vec2(0.0);
        vec2 dirs[6];
        dirs[0] = vec2(0.94, 0.33); dirs[1] = vec2(-0.42, 0.91); dirs[2] = vec2(0.71, -0.7);
        dirs[3] = vec2(-0.86, -0.51); dirs[4] = vec2(0.2, 0.98); dirs[5] = vec2(0.99, -0.12);
        float amp = 0.05; float freq = 0.3;
        for (int i = 0; i < 6; i++) {
          float ph = dot(dirs[i], p) * freq + t * (0.55 + 0.17 * float(i));
          // drop a wave once it is finer than a pixel can show (no moire on the far sea)
          float aa = clamp(1.0 - fp * freq * 0.9, 0.0, 1.0);
          g += dirs[i] * cos(ph) * amp * freq * aa;
          amp *= 0.7; freq *= 1.8;
        }
        return g;
      }
      void main() {
        float dist = length(cameraPosition - vW);
        // ripples fade with distance so the far sea is a calm mirror rather than noise
        float k = 1.0 - smoothstep(60.0, 420.0, dist);
        float fp = length(fwidth(vW.xz));
        vec2 g = slope(vW.xz, uTime, fp) * mix(0.3, 1.0, k);
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vW);
        float fres = 0.025 + 0.975 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 r = reflect(-v, n);
        r.y = abs(r.y);
        // point stars are left out of the reflection: on moving water they only read as noise
        vec3 refl = skyColor(r, 0.0);
        float spec = pow(max(dot(r, uSunDir), 0.0), 220.0) * 0.75 + pow(max(dot(r, uSunDir), 0.0), 18.0) * 0.06;
        vec3 body = mix(uDeep, uMid, 0.35 + 0.65 * smoothstep(0.2, 1.0, n.y) * (1.0 - k * 0.4));
        vec3 col = mix(body, refl, fres) + uSunCol * spec;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  Object.assign(material.uniforms, u, { uTime: time });
  return material;
}
