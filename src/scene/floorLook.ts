import * as THREE from 'three';
import type { Floor, FloorKind } from '../core/floor';
import { cutReach, MadeFloor } from '../core/made';

export const LOOKS: Record<FloorKind | 'made', number> = { slab: 0, terrace: 1, boards: 2, cellar: 3, lawn: 4, tiles: 5, made: 6 };
export const lookOf = (f: Floor): number => (f instanceof MadeFloor ? LOOKS.made : LOOKS[f.kind]);

export const RIPPLES = 6;
export const CUTS = 6;

export interface FloorUniforms {
  [name: string]: THREE.IUniform;
  uE: { value: number };
  uInk: { value: THREE.Color };
  uBlue: { value: THREE.Color };
  uHide: { value: number };
  uLines: { value: number };
  uBase: { value: number };
  uLook: { value: number };
  uLookOld: { value: number };
  /** 0: the floor that was here before. 1: the present one. */
  uMorph: { value: number };
  /** Grows out from the middle when a page opens. */
  uGrow: { value: number };
  uReach: { value: number };
  uStill: { value: number };
  uMap: { value: THREE.DataTexture | null };
  uHalf: { value: THREE.Vector2 };
  uFeet: { value: THREE.Vector2[] };
  uRip: { value: THREE.Vector4[] };
  uCut: { value: THREE.Vector4[] };
}

export function floorUniforms(): FloorUniforms {
  return {
    uE: { value: 14 },
    uInk: { value: new THREE.Color() },
    uBlue: { value: new THREE.Color() },
    uHide: { value: 0 },
    uLines: { value: 1 },
    uBase: { value: -0.17 },
    uLook: { value: 0 },
    uLookOld: { value: 0 },
    uMorph: { value: 1 },
    uGrow: { value: 1 },
    uReach: { value: 1.2 },
    uStill: { value: 0 },
    uMap: { value: null },
    uHalf: { value: new THREE.Vector2(1.95, 1.95) },
    uFeet: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
    uRip: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 9, 0)) },
    uCut: { value: Array.from({ length: CUTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  };
}

const RISE = `
attribute float aH; attribute float aP; uniform float uE; uniform float uHide; uniform float uMorph; uniform float uGrow; uniform float uReach;
float rise(vec2 p){ return smoothstep(0.0, 1.0, (uGrow * 1.55 - length(p) / uReach) / 0.55); }
float drop(vec2 p){ return smoothstep(0.0, 1.0, uMorph * 1.6 - 0.6 * length(p) / uReach); }`;

const PATTERN = `
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y); }
float line(float v, float step, float px){ float d = abs(fract(v/step - 0.5) - 0.5) * step; float w = fwidth(v); return 1.0 - smoothstep(px*w*0.5, px*w*0.5 + w, d); }
vec3 surface(float look, vec2 p){
  float grit = vnoise(p * 90.0) * 0.6 + vnoise(p * 260.0) * 0.4;
  float cloud = vnoise(p * 4.0);
  float speck = step(0.93, vnoise(p * 150.0 + 7.0));
  vec3 c = vec3(0.93 + 0.09 * grit + 0.05 * (cloud - 0.5));
  if (look < 0.5) {
    c *= 1.0 - 0.38 * 0.55 * speck;
  } else if (look < 1.5) {
    vec2 g = p / vec2(0.150, 0.112); g.x += 0.5 * mod(floor(g.y), 2.0) + 0.2 * hash21(vec2(floor(g.y), 3.0));
    vec2 id = floor(g); vec2 f = fract(g) - 0.5 + (vec2(hash21(id), hash21(id + 7.0)) - 0.5) * 0.05;
    float d = length(max(abs(f) - vec2(0.36, 0.33), 0.0)) - 0.085; float w = fwidth(p.x) / 0.150 + 0.015;
    float joint = smoothstep(-0.01, w + 0.02, d);
    c *= vec3(1.02, 0.99, 0.95) * mix((0.88 + 0.2 * hash21(id + 3.0)) * (1.0 - 0.1 * smoothstep(0.2, 0.5, max(abs(f.x), abs(f.y)))), 0.68, joint);
  } else if (look < 2.5) {
    float u = p.x / 0.145; float i = floor(u); float f = fract(u); float v = p.y / 1.25 + hash21(vec2(i, 5.0)); float j = floor(v); float e = fract(v);
    float tone = hash21(vec2(i, j) + 2.0);
    float grain = vnoise(vec2(p.x * 190.0 + 9.0 * vnoise(vec2(p.x * 9.0, p.y * 1.7 + tone * 30.0)), p.y * 5.0 + tone * 60.0));
    float w = fwidth(u);
    float gap = 1.0 - smoothstep(0.012, 0.026 + w, min(f, 1.0 - f)); float butt = 1.0 - smoothstep(0.0016, 0.0032 + fwidth(p.y) / 1.25, min(e, 1.0 - e));
    float nail = (1.0 - smoothstep(0.0035, 0.0055, length(vec2((abs(f - 0.5) - 0.32) * 0.145, (min(e, 1.0 - e) - 0.022) * 1.25))));
    c *= mix(vec3(1.13, 0.96, 0.74), vec3(0.98, 0.78, 0.56), tone) * (0.86 + 0.2 * grain);
    c *= 1.0 - 0.62 * max(gap, butt) - 0.5 * nail;
  } else if (look < 3.5) {
    float row = floor(p.y / 0.31); float u = p.x / (0.4 + 0.12 * hash21(vec2(row, 1.0))) + hash21(vec2(row, 8.0)); vec2 id = vec2(floor(u), row);
    vec2 f = vec2(fract(u), fract(p.y / 0.31)); float d = min(min(f.x, 1.0 - f.x) * 0.42, min(f.y, 1.0 - f.y) * 0.31);
    float joint = 1.0 - smoothstep(0.003, 0.008 + fwidth(p.x), d + 0.003 * (vnoise(p * 60.0) - 0.5));
    c *= vec3(0.97, 0.94, 0.9) * (0.82 + 0.24 * hash21(id + 4.0) + 0.1 * (vnoise(p * 16.0) - 0.5));
    c *= 1.0 - 0.42 * joint;
    float r = length(p); float bars = smoothstep(0.35, 0.5, abs(fract(p.x / 0.018) - 0.5) * 2.0);
    c = mix(c, vec3(0.34 + 0.2 * bars), (1.0 - smoothstep(0.066, 0.068, r)));
    c *= 1.0 - 0.5 * (smoothstep(0.066, 0.068, r) * (1.0 - smoothstep(0.076, 0.079, r)));
  } else if (look < 4.5) {
    float a = vnoise(p * 7.0); float blade = vnoise(vec2(p.x * 210.0 + 5.0 * a, p.y * 46.0)) * 0.6 + vnoise(vec2(p.x * 70.0, p.y * 190.0 + 8.0 * a)) * 0.4;
    c = mix(vec3(0.60, 0.69, 0.50), vec3(0.88, 0.94, 0.72), blade) * (0.82 + 0.3 * a);
    c = mix(c, vec3(0.78, 0.7, 0.55), smoothstep(0.7, 0.86, vnoise(p * 3.1 + 11.0)) * 0.55);
  } else if (look < 5.5) {
    vec2 g = p / 0.45; vec2 id = floor(g); vec2 f = fract(g); float d = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 0.45;
    float odd = mod(id.x + id.y, 2.0); float joint = 1.0 - smoothstep(0.002, 0.0035 + fwidth(p.x) * 1.2, d);
    c *= mix(vec3(1.07, 1.06, 1.02), vec3(0.62, 0.67, 0.66), odd) * (0.95 + 0.1 * hash21(id + 9.0));
    c *= 1.0 - 0.5 * joint;
  } else {
    c = vec3(1.05, 1.035, 1.0) * (0.97 + 0.05 * vnoise(p * 34.0) + 0.05 * (cloud - 0.5));
  }
  return c;
}`;

const HEAD = `
uniform vec3 uInk; uniform vec3 uBlue; uniform float uHide; uniform float uLines; uniform float uLook; uniform float uLookOld; uniform float uMorph; uniform float uReach;
uniform float uStill; uniform sampler2D uMap; uniform vec2 uHalf; uniform vec2 uFeet[4]; uniform vec4 uRip[${RIPPLES}]; uniform vec4 uCut[${CUTS}];
varying float vH; varying vec2 vP; varying float vG;
float ground(vec2 p){ return texture2D(uMap, (p + uHalf) / (2.0 * uHalf)).r; }
${PATTERN}`;

const PAINT = `
vec3 skin = surface(uLook, vP);
if (uMorph < 0.999) skin = mix(surface(uLookOld, vP), skin, smoothstep(0.0, 1.0, uMorph * 1.6 - 0.6 * length(vP) / uReach));
diffuseColor.rgb *= skin;
float on = (1.0 - uHide) * uLines * vG;
float fade = 1.0 - smoothstep(0.35, 0.9, fwidth(vH));
float soft = 1.0 - 0.72 * uStill;
diffuseColor.rgb = mix(diffuseColor.rgb, uBlue, line(vH, 1.0, 0.7) * 0.34 * on * fade * soft);
diffuseColor.rgb = mix(diffuseColor.rgb, uBlue, line(vH, 5.0, 1.5) * 0.62 * on * soft);
for (int i = 0; i < ${CUTS}; i++) {
  vec4 k = uCut[i]; float len = length(k.zw); if (len < 0.001) continue;
  vec2 u = k.zw / len; vec2 d = vP - k.xy; float along = dot(d, u) / len; float off = abs(dot(d, vec2(-u.y, u.x)));
  float wide = 0.0055 * (1.0 - along * along); if (abs(along) < 1.0) diffuseColor.rgb = mix(diffuseColor.rgb, uInk, 0.9 * (1.0 - smoothstep(wide, wide + fwidth(off) * 1.4 + 0.001, off)));
}
if (uStill > 0.001) {
  float w = ground(vP + uFeet[0]) + ground(vP + uFeet[2]) - ground(vP + uFeet[1]) - ground(vP + uFeet[3]);
  float px = max(fwidth(w), 1e-4); float s = uStill * (1.0 - uHide) * vG;
  diffuseColor.rgb = mix(diffuseColor.rgb, uBlue, s * 0.2 * (1.0 - smoothstep(0.3 - px, 0.3 + px, abs(w))));
  diffuseColor.rgb = mix(diffuseColor.rgb, uBlue, s * (1.0 - smoothstep(1.5, 2.6, abs(w) / px)));
  diffuseColor.rgb *= 1.0 - s * 0.075 * step(w, 0.0);
}
for (int i = 0; i < ${RIPPLES}; i++) {
  vec4 k = uRip[i]; if (k.z > 1.0) continue;
  float r = length(vP - k.xy); float ring = k.z * 0.52; float band = 0.013 + 0.03 * k.z;
  float a = (1.0 - smoothstep(band * 0.4, band, abs(r - ring))) * k.w * (1.0 - k.z);
  diffuseColor.rgb = mix(diffuseColor.rgb, uBlue, a * (1.0 - uHide * 0.4));
}`;

export function floorMaterial(u: FloorUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${RISE}\nattribute vec2 aG; attribute vec2 aPG; varying float vH; varying vec2 vP; varying float vG;`)
      .replace('#include <beginnormal_vertex>', `vec2 at0 = vec2(position.x, -position.z); float up = rise(at0); float dm = drop(at0); vec2 gr = mix(aPG, aG, dm);\nfloat ex = uE * (1.0 - uHide) * 0.001 * up;\nvec3 objectNormal = normalize(vec3(-gr.x * ex, 1.0, gr.y * ex));`)
      .replace('#include <begin_vertex>', `float hh = mix(aP, aH, dm);\nvec3 transformed = vec3(position.x, hh * ex, position.z);\nvH = hh; vP = at0; vG = up;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}`).replace('#include <color_fragment>', `#include <color_fragment>\n${PAINT}`);
  };
  return m;
}

/** The cut side of the floor, with its stones. */
export function wallMaterial(u: FloorUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${RISE}\nattribute float aTop; attribute float aS; uniform float uBase; varying vec2 vW;`)
      .replace('#include <begin_vertex>', `vec2 at0 = vec2(position.x, -position.z);\nvec3 transformed = position; transformed.y = mix(uBase, mix(aP, aH, drop(at0)) * uE * (1.0 - uHide) * 0.001 * rise(at0), aTop); vW = vec2(aS, transformed.y);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vW; float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec2 q = vec2(vW.x * 52.0, vW.y * 70.0);
vec2 cell = floor(q);
vec2 inner = fract(q) - 0.5;
float pebble = step(length(inner + (vec2(h1(cell), h1(cell + 3.0)) - 0.5) * 0.5), 0.12 + 0.3 * h1(cell + 9.0)) * step(0.35, h1(cell + 5.0));
diffuseColor.rgb *= 0.8;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.72 + 0.6 * h1(cell + 1.0)), pebble * 0.8);`,
      );
  };
  return m;
}

/** Heights as a picture the graphics chip can look up, for drawing where a table would stand. */
export class HeightMap {
  readonly tex: THREE.DataTexture;
  private readonly data: Float32Array | Uint16Array;
  private readonly fine: boolean;

  constructor(
    renderer: THREE.WebGLRenderer,
    readonly nx: number,
    readonly ny: number,
    readonly halfX: number,
    readonly halfY: number,
  ) {
    this.fine = !!renderer.getContext().getExtension('OES_texture_float_linear');
    this.data = this.fine ? new Float32Array(nx * ny) : new Uint16Array(nx * ny);
    this.tex = new THREE.DataTexture(this.data, nx, ny, THREE.RedFormat, this.fine ? THREE.FloatType : THREE.HalfFloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
  }

  fill(h: (x: number, y: number) => number): void {
    const { nx, ny, halfX, halfY, data } = this;
    for (let j = 0; j < ny; j++) {
      const y = -halfY + ((j + 0.5) / ny) * 2 * halfY;
      for (let i = 0; i < nx; i++) {
        const v = h(-halfX + ((i + 0.5) / nx) * 2 * halfX, y);
        data[j * nx + i] = this.fine ? v : THREE.DataUtils.toHalfFloat(v);
      }
    }
    this.tex.needsUpdate = true;
  }
}

export function setCuts(u: FloorUniforms, f: Floor): void {
  const cuts = f instanceof MadeFloor ? f.lines.slice(-CUTS) : [];
  u.uCut.value.forEach((v, i) => {
    const c = cuts[i];
    if (c) v.set(c.x, c.y, Math.cos(c.a) * cutReach, Math.sin(c.a) * cutReach);
    else v.set(0, 0, 0, 0);
  });
}

export function addRipple(u: FloorUniforms, x: number, y: number, strength: number): void {
  let old = 0;
  u.uRip.value.forEach((v, i) => {
    if (v.z > u.uRip.value[old].z) old = i;
  });
  u.uRip.value[old].set(x, y, 0, Math.min(1, strength));
}

/** Returns true while any ring is still spreading. */
export function ageRipples(u: FloorUniforms, dt: number): boolean {
  let live = false;
  for (const v of u.uRip.value) {
    if (v.z > 1) continue;
    v.z += dt * 1.7;
    live = true;
  }
  return live;
}
