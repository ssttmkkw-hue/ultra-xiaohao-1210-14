// Shared materials (with weather shading), geometry helpers and a merge-builder that turns
// hundreds of small parts into a handful of draw calls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Safety net for the HDR pipeline: a single Inf/NaN pixel from an extreme specular
// highlight (half-float overflow) would be smeared over the whole screen by bloom.
// Clamp every lit material's output to a sane HDR range.
if (!THREE.ShaderChunk.opaque_fragment.includes('LANTERN_CLAMP')) {
  THREE.ShaderChunk.opaque_fragment = '// LANTERN_CLAMP\noutgoingLight = clamp(outgoingLight, vec3(0.0), vec3(24.0));\n' + THREE.ShaderChunk.opaque_fragment;
}
import { woodTex, plasterTex, brickTex, stoneTex, roofTex, plankTex, tileFloorTex } from './textures';

export const GLOBAL = {
  uTime: { value: 0 },
  uWet: { value: 0 },
  uSnow: { value: 0 },
  uWind: { value: 0.5 },
  uNight: { value: 0 },
};

/** Inject wet / snow shading (+ optional wind sway) into a standard material. */
export function weatherize<T extends THREE.MeshStandardMaterial>(mat: T, opts: { wind?: number; snow?: boolean; wet?: boolean } = {}): T {
  const wind = opts.wind ?? 0;
  const snow = opts.snow ?? true;
  const wet = opts.wet ?? true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBAL.uTime; sh.uniforms.uWet = GLOBAL.uWet; sh.uniforms.uSnow = GLOBAL.uSnow; sh.uniforms.uWind = GLOBAL.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime; uniform float uWind; varying vec3 vWN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${wind > 0 ? `{
          vec4 wp0 = modelMatrix * vec4(position, 1.0);
          #ifdef USE_INSTANCING
            wp0 = modelMatrix * instanceMatrix * vec4(position, 1.0);
          #endif
          float h = max(0.0, position.y) * ${wind.toFixed(3)};
          float s = sin(uTime * 1.6 + wp0.x * 0.7 + wp0.z * 0.5) * 0.6 + sin(uTime * 3.1 + wp0.x * 1.9) * 0.25;
          transformed.x += s * h * uWind;
          transformed.z += cos(uTime * 1.3 + wp0.z * 0.8) * h * uWind * 0.5;
        }` : ''}`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>\n vWN = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWet; uniform float uSnow; varying vec3 vWN;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float upF = smoothstep(0.3, 0.85, vWN.y);
        ${wet ? 'diffuseColor.rgb *= 1.0 - uWet * 0.3 * (0.35 + 0.65 * upF);' : ''}
        ${snow ? `float snF = uSnow * smoothstep(0.5, 0.92, vWN.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 1.0), snF);` : 'float snF = 0.0;'}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        ${wet ? 'roughnessFactor = mix(roughnessFactor, 0.16, uWet * upF * 0.85);' : ''}
        roughnessFactor = mix(roughnessFactor, 0.85, snF);`);
  };
  mat.customProgramCacheKey = () => `wz${wind}${snow}${wet}`;
  return mat;
}

function std(p: THREE.MeshStandardMaterialParameters, w: { wind?: number; snow?: boolean; wet?: boolean } = {}) {
  return weatherize(new THREE.MeshStandardMaterial(p), w);
}

export type Family = 'plain' | 'wood' | 'plaster' | 'brick' | 'stone' | 'roof' | 'metal' | 'glass' | 'glow' | 'foliage' | 'fabric' | 'floor' | 'tile' | 'checker' | 'cloth' | 'ceramic' | 'gold' | 'dark' | 'water';

let _mats: Record<Family, THREE.Material> | null = null;
export function mats(): Record<Family, THREE.Material> {
  if (_mats) return _mats;
  const w = woodTex(), pl = plasterTex(), br = brickTex(), st = stoneTex(), rf = roofTex(), pk = plankTex();
  _mats = {
    plain: std({ vertexColors: true, roughness: 0.82 }),
    wood: std({ vertexColors: true, map: w, bumpMap: w, bumpScale: 0.6, roughness: 0.72 }),
    plaster: std({ vertexColors: true, map: pl, bumpMap: pl, bumpScale: 0.5, roughness: 0.92 }),
    brick: std({ vertexColors: true, map: br, bumpMap: br, bumpScale: 1.2, roughness: 0.88 }),
    stone: std({ vertexColors: true, map: st, bumpMap: st, bumpScale: 1.2, roughness: 0.9 }),
    roof: std({ vertexColors: true, map: rf, bumpMap: rf, bumpScale: 1.5, roughness: 0.78 }),
    metal: std({ vertexColors: true, metalness: 0.75, roughness: 0.38 }, { snow: false }),
    gold: std({ vertexColors: true, metalness: 0.9, roughness: 0.3, color: 0xffffff }, { snow: false }),
    glass: std({ vertexColors: true, metalness: 0.1, roughness: 0.12, envMapIntensity: 1.6, emissive: new THREE.Color(0xffb35c), emissiveIntensity: 0, transparent: true, opacity: 0.72 }, { snow: false }),
    glow: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffc77a, emissiveIntensity: 0.2, roughness: 0.5 }),
    foliage: std({ vertexColors: true, roughness: 0.88 }, { wind: 0.06 }),
    fabric: std({ vertexColors: true, roughness: 0.95 }),
    cloth: std({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    floor: std({ vertexColors: true, map: pk, bumpMap: pk, bumpScale: 0.5, roughness: 0.6 }, { snow: false }),
    tile: std({ vertexColors: true, map: tileFloorTex('terracotta'), roughness: 0.55 }, { snow: false }),
    checker: std({ vertexColors: true, map: tileFloorTex('checker'), roughness: 0.35 }, { snow: false }),
    ceramic: std({ vertexColors: true, roughness: 0.25 }),
    dark: std({ vertexColors: true, roughness: 0.6 }),
    water: std({ vertexColors: true, roughness: 0.1, metalness: 0.1 }),
  };
  return _mats;
}
export const UV_SCALE: Partial<Record<Family, number>> = {
  wood: 0.9, plaster: 0.45, brick: 0.75, stone: 0.7, roof: 0.75, floor: 0.5, tile: 0.5, checker: 0.5,
};

// ------------------------------------------------------------------ geometry helpers
export function rbox(w: number, h: number, d: number, r = 0.02, seg = 2): THREE.BufferGeometry {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  if (r <= 0.002) return new THREE.BoxGeometry(w, h, d);
  return new RoundedBoxGeometry(w, h, d, seg, r);
}
export function cyl(rt: number, rb: number, h: number, seg = 12, open = false) {
  return new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
}
export function lathe(pts: [number, number][], seg = 16) {
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
}
export function sphere(r: number, ws = 12, hs = 8) { return new THREE.SphereGeometry(r, ws, hs); }
/** irregular blob (foliage, bushes, rocks) */
export function blob(r: number, detail = 1, jitter = 0.22, seed = 1): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(r, detail);
  ico.deleteAttribute('normal'); ico.deleteAttribute('uv');
  const g = mergeVertices(ico);
  const p = g.attributes.position as THREE.BufferAttribute;
  const map = new Map<string, number>();
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let m = map.get(k);
    if (m === undefined) { m = 1 + (rnd() - 0.5) * jitter * 2; map.set(k, m); }
    p.setXYZ(i, p.getX(i) * m, p.getY(i) * m * 0.92, p.getZ(i) * m);
  }
  g.computeVertexNormals();
  return g;
}
/** prism from a 2D outline (x,y) extruded along z by depth, centred */
export function extrude(shape: [number, number][], depth: number, bevel = 0.01): THREE.BufferGeometry {
  const s = new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
export function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, new THREE.Vector3(sx, sy, sz));
}

function boxUV(g: THREE.BufferGeometry, scale: number) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u: number, v: number;
    if (ny >= nx && ny >= nz) { u = pos.getX(i); v = pos.getZ(i); }
    else if (nx >= nz) { u = pos.getZ(i); v = pos.getY(i); }
    else { u = pos.getX(i); v = pos.getY(i); }
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export class Builder {
  parts = new Map<Family, THREE.BufferGeometry[]>();
  add(fam: Family, geo: THREE.BufferGeometry, m?: THREE.Matrix4, color: THREE.ColorRepresentation = 0xffffff, opts: { uv?: 'box' | 'keep'; uvScale?: number; shade?: number } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    if (!g.attributes.normal) g.computeVertexNormals();
    const scale = opts.uvScale ?? UV_SCALE[fam];
    if (opts.uv !== 'keep' && scale) boxUV(g, scale);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const c = new THREE.Color(color);
    const col = new Float32Array(g.attributes.position.count * 3);
    const pos = g.attributes.position as THREE.BufferAttribute;
    // subtle vertical ambient-occlusion-ish gradient baked into vertex colours
    const shade = opts.shade ?? 0;
    for (let i = 0; i < pos.count; i++) {
      const k = shade ? 1 - shade * Math.max(0, 1 - pos.getY(i) * 2.5) : 1;
      col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') g.deleteAttribute(k);
    let arr = this.parts.get(fam);
    if (!arr) { arr = []; this.parts.set(fam, arr); }
    arr.push(g);
    return this;
  }
  isEmpty() { return this.parts.size === 0; }
  build(opts: { cast?: boolean; receive?: boolean; name?: string } = {}): THREE.Group {
    const grp = new THREE.Group();
    const M = mats();
    for (const [fam, list] of this.parts) {
      if (!list.length) continue;
      const g = mergeGeometries(list, false);
      if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, M[fam]);
      mesh.castShadow = opts.cast ?? (fam !== 'glass' && fam !== 'glow');
      mesh.receiveShadow = opts.receive ?? true;
      mesh.name = fam;
      grp.add(mesh);
      for (const l of list) l.dispose();
    }
    this.parts.clear();
    if (opts.name) grp.name = opts.name;
    return grp;
  }
}

export function hex(s: string | number) { return new THREE.Color(s as any); }
export function shadeColor(c: THREE.ColorRepresentation, k: number) { return new THREE.Color(c).multiplyScalar(k); }
export function mixColor(a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, t: number) { return new THREE.Color(a).lerp(new THREE.Color(b), t); }

export function disposeGroup(o: THREE.Object3D) {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (mat && !Array.isArray(mat) && (mat as any).userData?.own) mat.dispose();
  });
}
