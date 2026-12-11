// The diorama base: painted tile map, curbs, canal with animated water, bridge,
// gardens, grass tufts and the wooden plinth the whole street sits on.
import * as THREE from 'three';
import { W, D, T, ROW, BRIDGE_X0, BRIDGE_X1, type Parcel } from '../sim/world';
import { RNG } from '../sim/rng';
import { Builder, M, rbox, cyl, lathe, sphere, blob, extrude, GLOBAL, weatherize, hex } from './kit';
import { soilTex, maxAniso, signTex } from './textures';

export const TILE_H: Record<number, number> = {
  [T.Grass]: 0.05, [T.Sidewalk]: 0.09, [T.Road]: 0, [T.Plaza]: 0.09, [T.Water]: -0.46, [T.Bridge]: 0.09,
  [T.Crosswalk]: 0, [T.Garden]: 0.05, [T.Path]: 0.085, [T.Dirt]: 0.06,
};
export const WATER_Y = -0.17;
export const BASE_BOTTOM = -1.15;

export function tileH(tiles: Uint8Array, tx: number, tz: number): number {
  if (tx < 0 || tz < 0 || tx >= W || tz >= D) return 0.05;
  return TILE_H[tiles[tz * W + tx]] ?? 0.05;
}

// ------------------------------------------------------------------ painting
function hsl(h: number, s: number, l: number) { return `hsl(${h},${s}%,${l}%)`; }

function paintTile(ctx: CanvasRenderingContext2D, tiles: Uint8Array, tx: number, tz: number, S: number) {
  const t = tiles[tz * W + tx];
  const x0 = tx * S, y0 = tz * S;
  const rng = new RNG(tx * 7919 + tz * 104729 + t * 13);
  const nb = (dx: number, dz: number) => { const x = tx + dx, z = tz + dz; if (x < 0 || z < 0 || x >= W || z >= D) return -1; return tiles[z * W + x]; };
  const isRoad = (v: number) => v === T.Road || v === T.Crosswalk;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, S, S); ctx.clip();
  switch (t) {
    case T.Grass: case T.Garden: {
      const base = t === T.Garden ? [96, 38, 34] : [88, 34, 40];
      ctx.fillStyle = hsl(base[0], base[1], base[2]); ctx.fillRect(x0, y0, S, S);
      for (let i = 0; i < S * 1.6; i++) {
        const l = base[2] + rng.range(-7, 8);
        ctx.fillStyle = hsl(base[0] + rng.range(-10, 14), base[1] + rng.range(-6, 8), l);
        const r = rng.range(S * 0.02, S * 0.09);
        ctx.beginPath(); ctx.ellipse(x0 + rng.range(0, S), y0 + rng.range(0, S), r * 1.3, r, rng.range(0, 3), 0, Math.PI * 2); ctx.fill();
      }
      for (let i = 0; i < S * 0.8; i++) { ctx.strokeStyle = hsl(base[0] + rng.range(-12, 12), 40, base[2] + rng.range(-12, 10)); ctx.lineWidth = 1; const x = x0 + rng.range(0, S), y = y0 + rng.range(0, S); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rng.range(-2, 2), y - rng.range(2, 5)); ctx.stroke(); }
      if (rng.chance(0.35)) for (let i = 0; i < rng.int(2, 7); i++) { ctx.fillStyle = rng.pick(['#fff6e0', '#ffe27a', '#f3b0c3', '#c9b6ff']); ctx.beginPath(); ctx.arc(x0 + rng.range(0, S), y0 + rng.range(0, S), S * 0.018, 0, Math.PI * 2); ctx.fill(); }
      // soft darker edge next to paving
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const v = nb(dx, dz);
        if (v === T.Sidewalk || v === T.Plaza || v === T.Path || v === T.Dirt) {
          const g = ctx.createLinearGradient(x0 + (dx > 0 ? S : 0), y0 + (dz > 0 ? S : 0), x0 + (dx > 0 ? S - S * 0.18 : dx < 0 ? S * 0.18 : 0), y0 + (dz > 0 ? S - S * 0.18 : dz < 0 ? S * 0.18 : 0));
          g.addColorStop(0, 'rgba(40,50,20,0.35)'); g.addColorStop(1, 'rgba(40,50,20,0)');
          ctx.fillStyle = g; ctx.fillRect(x0, y0, S, S);
        }
      }
      break;
    }
    case T.Sidewalk: case T.Bridge: {
      if (t === T.Bridge) {
        ctx.fillStyle = '#8e8273'; ctx.fillRect(x0, y0, S, S);
        const n = 4;
        for (let i = 0; i < n; i++) { ctx.fillStyle = hsl(30, 14, 52 + rng.range(-6, 6)); ctx.fillRect(x0 + 1, y0 + i * S / n + 1, S - 2, S / n - 2); }
        break;
      }
      ctx.fillStyle = '#a49b8c'; ctx.fillRect(x0, y0, S, S);
      const pw = S / 2, ph = S / 3;
      for (let r = 0; r < 3; r++) for (let c = -1; c < 3; c++) {
        const off = r % 2 ? pw / 2 : 0;
        const px = x0 + c * pw + off, py = y0 + r * ph;
        ctx.fillStyle = hsl(36 + rng.range(-6, 6), 14 + rng.range(-4, 6), 74 + rng.range(-6, 5));
        ctx.beginPath(); ctx.roundRect(px + 1.2, py + 1.2, pw - 2.4, ph - 2.4, 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(px + 2, py + 2, pw - 5, 2);
      }
      // curb band toward road
      for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        if (!isRoad(nb(dx, dz))) continue;
        const bw = S * 0.16;
        const rx = dx > 0 ? x0 + S - bw : x0, ry = dz > 0 ? y0 + S - bw : y0;
        const rw = dx !== 0 ? bw : S, rh = dz !== 0 ? bw : S;
        ctx.fillStyle = '#c9c4ba'; ctx.fillRect(rx, ry, rw, rh);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        if (dz !== 0) for (let i = 0; i < 2; i++) ctx.fillRect(x0 + i * S / 2, ry, 1.5, rh); else for (let i = 0; i < 2; i++) ctx.fillRect(rx, y0 + i * S / 2, rw, 1.5);
      }
      break;
    }
    case T.Road: case T.Crosswalk: {
      ctx.fillStyle = '#4a4540'; ctx.fillRect(x0, y0, S, S);
      const n = 5, cs = S / n;
      for (let r = 0; r < n; r++) for (let c = -1; c <= n; c++) {
        const off = r % 2 ? cs / 2 : 0;
        const px = x0 + c * cs + off, py = y0 + r * cs;
        const l = 44 + rng.range(-7, 7) + (tz === 13 ? 3 : 0);
        ctx.fillStyle = hsl(28 + rng.range(-8, 8), 7 + rng.range(0, 5), l);
        ctx.beginPath(); ctx.roundRect(px + 1.3, py + 1.3, cs - 2.6, cs - 2.6, cs * 0.3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.beginPath(); ctx.roundRect(px + 2.5, py + 2, cs - 6, cs * 0.3, 2); ctx.fill();
      }
      // wheel-worn tracks
      const wz = (tz - ROW.road0) * S;
      for (const lane of [0.85, 2.15]) for (const o of [-0.3, 0.3]) {
        const cy = ROW.road0 * S + (lane + o) * S - y0 + y0;
        if (cy > y0 - S * 0.2 && cy < y0 + S * 1.2) { ctx.fillStyle = 'rgba(20,16,14,0.12)'; ctx.fillRect(x0, cy - S * 0.06, S, S * 0.12); }
      }
      void wz;
      if (t === T.Crosswalk) {
        ctx.fillStyle = 'rgba(244,240,228,0.92)';
        for (let i = 0; i < 4; i++) {
          const py = y0 + S * 0.08 + i * S * 0.25;
          ctx.beginPath(); ctx.roundRect(x0 + (tx === 19 ? S * 0.15 : 0), py, S - (tx === 19 ? S * 0.15 : S * 0.15), S * 0.13, 2); ctx.fill();
        }
        ctx.fillStyle = 'rgba(60,50,40,0.18)';
        for (let i = 0; i < 30; i++) ctx.fillRect(x0 + rng.range(0, S), y0 + rng.range(0, S), rng.range(1, 4), rng.range(1, 3));
      }
      // manhole cover
      if (t === T.Road && (tx === 9 || tx === 31) && tz === 13) {
        ctx.fillStyle = '#3c3936'; ctx.beginPath(); ctx.arc(x0 + S / 2, y0 + S / 2, S * 0.26, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#5c5650'; ctx.lineWidth = 2; for (let r = 0.1; r < 0.26; r += 0.06) { ctx.beginPath(); ctx.arc(x0 + S / 2, y0 + S / 2, S * r, 0, Math.PI * 2); ctx.stroke(); }
      }
      break;
    }
    case T.Plaza: case T.Path: {
      ctx.fillStyle = t === T.Plaza ? '#9c8d78' : '#a08f7a'; ctx.fillRect(x0, y0, S, S);
      // herringbone bricks
      const bw = S / 4, bh = S / 8;
      for (let i = -2; i < 10; i++) for (let j = -2; j < 10; j++) {
        const px = x0 + i * bw - j * bh, py = y0 + j * bw + i * bh;
        ctx.fillStyle = hsl(24 + rng.range(-5, 8), 26 + rng.range(-6, 8), 62 + rng.range(-8, 6));
        ctx.save(); ctx.translate(px, py);
        ctx.fillRect(1, 1, bw - 2, bh - 2);
        ctx.fillRect(bw + 1, -bw + bh + 1, bh - 2, bw - 2);
        ctx.restore();
      }
      break;
    }
    case T.Dirt: {
      ctx.fillStyle = '#a68a68'; ctx.fillRect(x0, y0, S, S);
      for (let i = 0; i < S * 1.2; i++) { ctx.fillStyle = hsl(30 + rng.range(-6, 6), 25 + rng.range(-8, 8), 52 + rng.range(-10, 12)); const r = rng.range(S * 0.01, S * 0.05); ctx.beginPath(); ctx.ellipse(x0 + rng.range(0, S), y0 + rng.range(0, S), r * 1.5, r, rng.range(0, 3), 0, Math.PI * 2); ctx.fill(); }
      for (let i = 0; i < 8; i++) { ctx.fillStyle = hsl(30, 8, rng.range(55, 75)); ctx.beginPath(); ctx.arc(x0 + rng.range(0, S), y0 + rng.range(0, S), rng.range(1, 2.5), 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case T.Water: {
      ctx.fillStyle = '#3d4a3c'; ctx.fillRect(x0, y0, S, S);
      for (let i = 0; i < 20; i++) { ctx.fillStyle = hsl(80 + rng.range(-20, 20), 12, 25 + rng.range(-6, 8)); ctx.beginPath(); ctx.arc(x0 + rng.range(0, S), y0 + rng.range(0, S), rng.range(2, 6), 0, Math.PI * 2); ctx.fill(); }
      break;
    }
  }
  ctx.restore();
}

// ------------------------------------------------------------------ water
function waterMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x2f5f5a, roughness: 0.16, metalness: 0.0, transparent: true, opacity: 0.9, envMapIntensity: 1.2 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBAL.uTime; sh.uniforms.uWet = GLOBAL.uWet; sh.uniforms.uNight = GLOBAL.uNight; sh.uniforms.uSnow = GLOBAL.uSnow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uTime; uniform float uWet; uniform float uNight; uniform float uSnow; varying vec3 vWP;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      vec2 rings(vec2 p, float t){
        vec2 cell = floor(p*1.5); vec2 f = fract(p*1.5)-0.5; vec2 acc = vec2(0.0);
        float rnd = hh(cell); float ph = fract(t*0.8 + rnd);
        vec2 o = vec2(hh(cell+3.1), hh(cell+7.7))-0.5; vec2 d = f - o*0.5;
        float r = length(d); float w = sin((r - ph*0.5)*60.0) * smoothstep(0.5,0.0,ph) * smoothstep(0.05,0.0,abs(r-ph*0.5));
        return d/max(r,1e-3) * w;
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float edge = smoothstep(0.0, 0.5, min(abs(vWP.z - ${ROW.water0.toFixed(1)}), abs(vWP.z - ${ROW.water1.toFixed(1)})));
        diffuseColor.rgb = mix(vec3(0.33,0.42,0.30), diffuseColor.rgb, edge);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82,0.88,0.92), uSnow*0.25);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 p = vWP.xz; float t = uTime;
          vec2 g = vec2(sin(p.x*3.3 + t*1.2) + 0.6*sin(p.x*1.4 - p.y*2.7 + t*0.8) + 0.3*sin(p.x*7.0+p.y*5.0+t*2.3),
                        cos(p.y*3.9 - t*1.0) + 0.5*cos(p.x*2.2 + p.y*1.6 + t*1.6) + 0.3*cos(p.y*8.0-p.x*4.0+t*2.0)) * 0.05;
          g += rings(p, t) * uWet * 0.6;
          normal = normalize(normal + (viewMatrix * vec4(g.x, 0.0, g.y, 0.0)).xyz);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0,0.75,0.4) * uNight * 0.05 * (0.5+0.5*sin(vWP.x*2.0+uTime));`);
  };
  m.customProgramCacheKey = () => 'water1';
  return m;
}

// ------------------------------------------------------------------ vacant lot vegetation
function wildLot(p: Parcel, quality: number): THREE.Group {
  const rng = new RNG(p.x0 * 31 + p.z0 * 7 + 5);
  const b = new Builder();
  const w = p.x1 - p.x0, d = p.z1 - p.z0;
  const y = 0.05;
  const inLot = (m: number) => [p.x0 + m + rng.range(0, w - m * 2), p.z0 + m + rng.range(0, d - m * 2)];
  const greens = [0x5f8a45, 0x6f9a4c, 0x557d3e, 0x7aa356, 0x4c7438];
  // shrubs in loose clusters near the back and edges
  const nShrub = quality >= 1 ? 9 : 5;
  for (let i = 0; i < nShrub; i++) {
    const back = rng.chance(0.65);
    const x = p.x0 + 0.6 + rng.range(0, w - 1.2);
    const z = back ? (p.facing === 0 ? p.z0 + rng.range(0.5, 2.2) : p.z1 - rng.range(0.5, 2.2)) : p.z0 + rng.range(0.8, d - 0.8);
    const r = rng.range(0.25, 0.5);
    b.add('foliage', blob(r, 2, 0.3, rng.int(1, 999)), M(x, y + r * 0.7, z, 0, 0, 0, 1, rng.range(0.75, 1.15), 1), greens[rng.int(0, greens.length - 1)]);
    if (rng.chance(0.5)) b.add('foliage', blob(r * 0.7, 1, 0.35, rng.int(1, 999)), M(x + r * 0.8, y + r * 0.45, z + rng.range(-0.2, 0.2)), greens[rng.int(0, greens.length - 1)]);
    if (rng.chance(0.35)) for (let k = 0; k < 5; k++) b.add('plain', sphere(0.035, 6, 4), M(x + rng.range(-r, r) * 0.8, y + r * (0.9 + rng.range(0, 0.6)), z + rng.range(-r, r) * 0.8), [0xf4f0e6, 0xe9a0b8, 0xf2d06a][i % 3]);
  }
  // a young tree or two
  for (let i = 0; i < (rng.chance(0.6) ? 2 : 1); i++) {
    const [x, z] = inLot(1.2);
    const h = rng.range(1.1, 1.7);
    b.add('wood', cyl(0.035, 0.055, h, 6), M(x, y + h / 2, z), 0x6b4f3a);
    b.add('foliage', blob(0.5, 2, 0.28, rng.int(1, 999)), M(x, y + h + 0.25, z), greens[rng.int(0, 3)]);
    b.add('foliage', blob(0.34, 1, 0.3, rng.int(1, 999)), M(x + 0.25, y + h + 0.05, z + 0.15), greens[rng.int(0, 3)]);
  }
  // mossy rocks
  for (let i = 0; i < 4; i++) { const [x, z] = inLot(0.5); const r = rng.range(0.08, 0.2); b.add('stone', blob(r, 1, 0.25, rng.int(1, 999)), M(x, y + r * 0.3, z, 0, rng.range(0, 3), 0, 1, 0.6, 1), rng.chance(0.5) ? 0x9a948a : 0x8a9478); }
  // wildflower drifts
  const fl = [0xf4f0e6, 0xe9c34a, 0xd96f8f, 0x9a83d8, 0xf09a5a];
  for (let c = 0; c < 4; c++) {
    const [cx, cz] = inLot(0.8);
    const col = fl[rng.int(0, fl.length - 1)];
    for (let k = 0; k < (quality >= 1 ? 14 : 7); k++) {
      const x = cx + rng.range(-0.6, 0.6), z = cz + rng.range(-0.45, 0.45), h = rng.range(0.1, 0.22);
      b.add('foliage', cyl(0.006, 0.006, h, 3), M(x, y + h / 2, z), 0x5c8a40);
      b.add('plain', sphere(0.03, 5, 4), M(x, y + h, z, 0, 0, 0, 1, 0.6, 1), col);
    }
  }
  // a forgotten wheelbarrow or a stack of old crates gives each lot a story
  const [ox, oz] = inLot(1.0);
  if (rng.chance(0.5)) {
    b.add('wood', rbox(0.5, 0.18, 0.36, 0.02, 1), M(ox, y + 0.3, oz, 0.1, 0.4), 0x8a6a4a);
    b.add('metal', new THREE.TorusGeometry(0.1, 0.025, 6, 14), M(ox + 0.3 * Math.cos(0.4), y + 0.12, oz - 0.3 * Math.sin(0.4), 0, 0.4 + Math.PI / 2), 0x4a4a4a);
    for (const s2 of [-1, 1]) b.add('wood', cyl(0.015, 0.015, 0.6, 5), M(ox - 0.35 * Math.cos(0.4) + s2 * 0.12 * Math.sin(0.4), y + 0.3, oz + 0.35 * Math.sin(0.4) + s2 * 0.12 * Math.cos(0.4), 0, 0.4, Math.PI / 2 - 0.3), 0x7a5a3a);
  } else {
    b.add('wood', rbox(0.4, 0.28, 0.32, 0.02, 1), M(ox, y + 0.14, oz, 0, 0.3), 0x9c7a52);
    b.add('wood', rbox(0.36, 0.26, 0.3, 0.02, 1), M(ox + 0.05, y + 0.41, oz + 0.02, 0, 0.6), 0xa8865c);
    b.add('wood', rbox(0.38, 0.26, 0.3, 0.02, 1), M(ox + 0.42, y + 0.13, oz + 0.1, 0, -0.2), 0x8f6e48);
  }
  const g = b.build({ cast: true, receive: true, name: 'wild-' + p.id });
  const grp = new THREE.Group();
  grp.add(g);
  return grp;
}

// ------------------------------------------------------------------ class
export class Ground {
  group = new THREE.Group();
  private tilesKey = '';
  private parcelKey = '';
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private surf: THREE.Mesh | null = null;
  private sides: THREE.Group | null = null;
  private lotGroup = new THREE.Group();
  private wild = new Map<string, THREE.Group>();
  private grass: THREE.Group | null = null;
  readonly S: number;
  topMat: THREE.MeshStandardMaterial;
  quality: number;

  constructor(quality: number) {
    this.quality = quality;
    this.S = quality >= 2 ? 48 : quality === 1 ? 36 : 24;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W * this.S; this.canvas.height = D * this.S;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = maxAniso;
    this.topMat = weatherize(new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.86, vertexColors: false }), { snow: true, wet: true });
    this.group.add(this.lotGroup);
    this.buildStatic();
  }

  /** rebuild surface if tiles changed */
  sync(tiles: Uint8Array, parcels: Parcel[]) {
    let key = '';
    for (let i = 0; i < tiles.length; i++) key += tiles[i];
    if (key !== this.tilesKey) {
      const full = !this.tilesKey;
      const prev = this.tilesKey;
      this.tilesKey = key;
      for (let tz = 0; tz < D; tz++) for (let tx = 0; tx < W; tx++) {
        const i = tz * W + tx;
        if (!full) {
          // repaint changed tiles and their neighbours (for edges)
          let changed = false;
          for (let dz = -1; dz <= 1 && !changed; dz++) for (let dx = -1; dx <= 1; dx++) { const j = (tz + dz) * W + tx + dx; if (j >= 0 && j < tiles.length && prev[j] !== key[j]) { changed = true; break; } }
          if (!changed) continue;
        }
        paintTile(this.ctx, tiles, tx, tz, this.S);
        void i;
      }
      this.tex.needsUpdate = true;
      this.buildSurface(tiles);
      this.lastTiles = tiles;
      this.buildGrass(tiles);
    }
    const pk = parcels.map((p) => (p.owned ? 1 : 0)).join('');
    if (pk !== this.parcelKey) { this.parcelKey = pk; this.buildLots(parcels); }
    if (!this.wild.size) for (const p of parcels) if (p.id !== 'PLAZA') { const g = wildLot(p, this.quality); this.wild.set(p.id, g); this.group.add(g); }
  }
  /** vacant lots keep their shrubs and wildflowers until something is built on them */
  setOccupied(ids: Set<string>) { for (const [id, g] of this.wild) g.visible = !ids.has(id); }
  private blocked = new Set<number>();
  private blockedKey = '';
  private lastTiles: Uint8Array | null = null;
  /** tiles covered by buildings get no grass tufts poking through the floor */
  setBlocked(cells: Set<number>) {
    const key = [...cells].sort((a, b) => a - b).join(',');
    if (key === this.blockedKey) return;
    this.blockedKey = key; this.blocked = cells;
    if (this.lastTiles) this.buildGrass(this.lastTiles);
  }

  private buildSurface(tiles: Uint8Array) {
    if (this.surf) { this.group.remove(this.surf); this.surf.geometry.dispose(); }
    if (this.sides) { this.group.remove(this.sides); this.sides.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
    const pos: number[] = [], uv: number[] = [], nor: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], n: number[]) => {
      for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], p[2]); uv.push(p[0] / W, 1 - p[2] / D); nor.push(n[0], n[1], n[2]); }
    };
    // merge horizontal runs of equal height per row
    for (let tz = 0; tz < D; tz++) {
      let tx = 0;
      while (tx < W) {
        const h = tileH(tiles, tx, tz);
        let e = tx + 1;
        while (e < W && tileH(tiles, e, tz) === h) e++;
        quad([tx, h, tz], [tx, h, tz + 1], [e, h, tz + 1], [e, h, tz], [0, 1, 0]);
        tx = e;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.surf = new THREE.Mesh(g, this.topMat);
    this.surf.receiveShadow = true;
    this.surf.name = 'ground';
    this.group.add(this.surf);
    // vertical faces (curbs, canal walls) – stone
    const b = new Builder();
    for (let tz = 0; tz < D; tz++) for (let tx = 0; tx < W; tx++) {
      const h = tileH(tiles, tx, tz);
      const t = tiles[tz * W + tx];
      for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const nx = tx + dx, nz = tz + dz;
        const outside = nx < 0 || nz < 0 || nx >= W || nz >= D;
        if (outside && t === T.Water) continue;
        const nh = outside ? -0.012 : tileH(tiles, nx, nz);
        if (nh >= h - 0.001) continue;
        const hh = h - nh;
        const isCanal = !outside && tiles[nz * W + nx] === T.Water;
        const col = isCanal ? 0x8f877a : (t === T.Sidewalk ? 0xb7b1a6 : t === T.Grass || t === T.Garden ? 0x6f5a44 : 0xa39888);
        const cx = tx + 0.5 + dx * 0.5, cz = tz + 0.5 + dz * 0.5;
        const thick = 0.06;
        if (dx !== 0) b.add('stone', new THREE.BoxGeometry(thick, hh, 1), M(cx - dx * thick / 2, nh + hh / 2, cz), col);
        else b.add('stone', new THREE.BoxGeometry(1, hh, thick), M(cx, nh + hh / 2, cz - dz * thick / 2), col);
        if (isCanal) {
          // coping stones on top of canal wall
          if (dz !== 0) b.add('stone', rbox(1.0, 0.06, 0.2, 0.02, 1), M(cx, h + 0.01, cz - dz * 0.08), 0xc4bcae);
        }
      }
    }
    this.sides = b.build({ cast: false });
    this.group.add(this.sides);
  }

  private buildGrass(tiles: Uint8Array) {
    if (this.grass) { this.group.remove(this.grass); this.grass.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
    const grp = new THREE.Group();
    const rng = new RNG(99);
    const per = this.quality >= 2 ? 3.2 : this.quality === 1 ? 1.8 : 0.7;
    const cells: [number, number][] = [];
    for (let tz = 0; tz < D; tz++) for (let tx = 0; tx < W; tx++) { const t = tiles[tz * W + tx]; if ((t === T.Grass || t === T.Garden) && !this.blocked.has(tz * W + tx)) cells.push([tx, tz]); }
    // tuft geometry: a few thin cones
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const c = new THREE.ConeGeometry(0.012, 0.09 + (i % 3) * 0.025, 3, 1);
      c.translate(0, 0.045, 0);
      c.rotateZ((i - 2.5) * 0.12); c.rotateX(((i * 7) % 5 - 2) * 0.1);
      c.translate(Math.cos(i * 2.1) * 0.025, 0, Math.sin(i * 2.1) * 0.025);
      parts.push(c.toNonIndexed());
    }
    const tuft = mergeSimple(parts);
    const mat = weatherize(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), { wind: 0.6, snow: true });
    const n = Math.floor(cells.length * per);
    const im = new THREE.InstancedMesh(tuft, mat, n);
    const col = new THREE.Color();
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const [tx, tz] = rng.pick(cells);
      const x = tx + rng.range(0.05, 0.95), z = tz + rng.range(0.05, 0.95);
      const s = rng.range(0.7, 1.4);
      m.compose(new THREE.Vector3(x, tileH(tiles, tx, tz), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng.range(0, 6.28), 0)), new THREE.Vector3(s, s * rng.range(0.8, 1.3), s));
      im.setMatrixAt(i, m);
      im.setColorAt(i, col.setHSL(rng.range(0.2, 0.28), rng.range(0.35, 0.5), rng.range(0.28, 0.4)));
    }
    im.receiveShadow = true;
    grp.add(im);
    // wild flowers
    const fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.022, 0), new THREE.MeshStandardMaterial({ roughness: 0.7 }), Math.floor(n * 0.12));
    for (let i = 0; i < fl.count; i++) {
      const [tx, tz] = rng.pick(cells);
      m.makeTranslation(tx + rng.range(0.05, 0.95), tileH(tiles, tx, tz) + rng.range(0.05, 0.1), tz + rng.range(0.05, 0.95));
      fl.setMatrixAt(i, m);
      fl.setColorAt(i, col.set(rng.pick([0xfff3d6, 0xffd85a, 0xf49ab0, 0xb9a3ff, 0xffffff])));
    }
    grp.add(fl);
    this.grass = grp;
    this.group.add(grp);
  }

  /** fences and for-sale signs on parcels not yet owned */
  private buildLots(parcels: Parcel[]) {
    while (this.lotGroup.children.length) { const c = this.lotGroup.children[0]; this.lotGroup.remove(c); c.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
    const b = new Builder();
    for (const p of parcels) {
      if (p.owned || p.id === 'PLAZA') continue;
      const y = 0.05;
      const post = (x: number, z: number) => { b.add('wood', rbox(0.06, 0.32, 0.06, 0.01, 1), M(x, y + 0.16, z), 0x9a7a58); b.add('wood', cyl(0.0, 0.045, 0.05, 4), M(x, y + 0.345, z, Math.PI / 4), 0x9a7a58); };
      const ins = 0.18;
      const xs = [p.x0 + ins, p.x1 - ins], zs = [p.z0 + ins, p.z1 - ins];
      for (let x = xs[0]; x <= xs[1] + 0.01; x += (xs[1] - xs[0]) / 6) for (const z of zs) post(x, z);
      for (let z = zs[0] + (zs[1] - zs[0]) / 5; z < zs[1] - 0.01; z += (zs[1] - zs[0]) / 5) for (const x of xs) post(x, z);
      // rope
      for (const z of zs) b.add('fabric', cyl(0.008, 0.008, xs[1] - xs[0], 4), M((xs[0] + xs[1]) / 2, y + 0.25, z, 0, 0, Math.PI / 2), 0xe8dcc0);
      for (const x of xs) b.add('fabric', cyl(0.008, 0.008, zs[1] - zs[0], 4), M(x, y + 0.25, (zs[0] + zs[1]) / 2, 0, Math.PI / 2), 0xe8dcc0);
      // sign
      const sx = (p.x0 + p.x1) / 2, sz = p.facing === 0 ? p.z1 - 0.5 : p.z0 + 0.5;
      b.add('wood', rbox(0.06, 0.7, 0.06, 0.01, 1), M(sx - 0.35, y + 0.35, sz), 0x7a5a3c);
      b.add('wood', rbox(0.06, 0.7, 0.06, 0.01, 1), M(sx + 0.35, y + 0.35, sz), 0x7a5a3c);
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.4), new THREE.MeshStandardMaterial({ map: signTex(`出售 ¥${p.price}`, '#f4ead2', '#7a3b22', 'board', '🏷️'), roughness: 0.8 }));
      sg.position.set(sx, y + 0.58, sz + (p.facing === 0 ? 0.035 : -0.035));
      if (p.facing === 2) sg.rotation.y = Math.PI;
      sg.castShadow = true;
      this.lotGroup.add(sg);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.42, 0.05), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.9 }));
      back.position.set(sx, y + 0.58, sz);
      back.castShadow = true;
      this.lotGroup.add(back);
      // a few weeds / wildflower clumps inside
      const rng = new RNG(p.x0 * 31 + p.z0);
      for (let i = 0; i < 6; i++) b.add('foliage', blob(rng.range(0.1, 0.2), 0, 0.35, i + p.x0), M(rng.range(p.x0 + 0.7, p.x1 - 0.7), y + 0.06, rng.range(p.z0 + 0.7, p.z1 - 0.7), 0, 0, 0, 1.3, 0.6, 1.3), rng.pick([0x5f8a3e, 0x6f9a48, 0x557d38]));
    }
    if (!b.isEmpty()) this.lotGroup.add(b.build());
  }

  // ------------------------------------------------------------ static scenery
  private buildStatic() {
    const g = this.group;
    // diorama base: soil cross-section + wooden plinth + brass plaque
    const soil = soilTex().clone(); soil.needsUpdate = true;
    soil.repeat.set(4, 1);
    const sideMat = new THREE.MeshStandardMaterial({ map: soil, roughness: 0.95 });
    const top = -0.46;
    const mk = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, top - BASE_BOTTOM, d), sideMat);
      m.position.set(x, (top + BASE_BOTTOM) / 2, z); m.receiveShadow = true; g.add(m); return m;
    };
    mk(W, D, W / 2, D / 2);
    // fill under raised tiles (block between base top and tile tops) – a thin slab at -0.46..0
    // the fill box would cover the canal: build it in two parts around the canal instead
    const north = new THREE.Mesh(new THREE.BoxGeometry(W, 0.46, ROW.water0), sideMat);
    north.position.set(W / 2, -0.24, ROW.water0 / 2);
    const south = new THREE.Mesh(new THREE.BoxGeometry(W, 0.46, D - ROW.water1), sideMat);
    south.position.set(W / 2, -0.24, (ROW.water1 + D) / 2);
    north.receiveShadow = south.receiveShadow = true;
    g.add(north, south);
    // canal end caps (glass-like cut water at the diorama edge)
    const capMat = new THREE.MeshStandardMaterial({ color: 0x3e6e74, roughness: 0.1, transparent: true, opacity: 0.75 });
    for (const x of [0.001, W - 0.001]) {
      const cap = new THREE.Mesh(new THREE.PlaneGeometry(ROW.water1 - ROW.water0, WATER_Y + 0.46), capMat);
      cap.position.set(x, (WATER_Y - 0.46) / 2, (ROW.water0 + ROW.water1) / 2);
      cap.rotation.y = x < 1 ? -Math.PI / 2 : Math.PI / 2;
      g.add(cap);
    }
    const b = new Builder();
    // plinth
    b.add('wood', rbox(W + 0.9, 0.42, D + 0.9, 0.08, 2), M(W / 2, BASE_BOTTOM - 0.2, D / 2), 0x5a3a26);
    b.add('wood', rbox(W + 0.6, 0.08, D + 0.6, 0.03, 1), M(W / 2, BASE_BOTTOM + 0.02, D / 2), 0x6e4a30);
    b.add('gold', rbox(4.2, 0.24, 0.03, 0.02, 1), M(W / 2, BASE_BOTTOM - 0.2, D + 0.46), 0xd2ac5c);
    // canal floor
    b.add('stone', new THREE.BoxGeometry(W, 0.02, ROW.water1 - ROW.water0), M(W / 2, -0.455, (ROW.water0 + ROW.water1) / 2), 0x4a5646);
    // bridge: arch + parapets
    const bx0 = BRIDGE_X0, bx1 = BRIDGE_X1, bz0 = ROW.water0, bz1 = ROW.water1;
    const archShape: [number, number][] = [];
    const span = bz1 - bz0;
    archShape.push([0, 0.09], [0, -0.46]);
    for (let i = 0; i <= 12; i++) { const a = Math.PI - (i / 12) * Math.PI; archShape.push([span / 2 + Math.cos(a) * span * 0.42, -0.46 + Math.sin(a) * 0.4]); }
    archShape.push([span, -0.46], [span, 0.09]);
    const arch = extrude(archShape, bx1 - bx0 - 0.02, 0.0);
    b.add('stone', arch, M(bx0 + (bx1 - bx0) / 2, 0, bz0, -Math.PI / 2), 0xb3a896);
    for (const x of [bx0 + 0.08, bx1 - 0.08]) {
      b.add('stone', rbox(0.16, 0.3, span + 0.5, 0.03, 1), M(x, 0.24, (bz0 + bz1) / 2), 0xbdb2a0);
      b.add('stone', rbox(0.2, 0.05, span + 0.56, 0.02, 1), M(x, 0.41, (bz0 + bz1) / 2), 0xd0c6b6);
      for (const z of [bz0 - 0.25, bz1 + 0.25]) { b.add('stone', rbox(0.24, 0.46, 0.24, 0.03, 1), M(x, 0.29, z), 0xc8bdaa); b.add('stone', sphere(0.09, 10, 8), M(x, 0.58, z), 0xd8cfbf); }
    }
    // canal-side: reeds, lily pads, a moored boat, mooring posts
    const rng = new RNG(5);
    for (let i = 0; i < 46; i++) {
      const x = rng.range(0.5, W - 0.5);
      if (x > bx0 - 0.6 && x < bx1 + 0.6) continue;
      const side = rng.chance(0.5) ? ROW.water0 + 0.12 : ROW.water1 - 0.12;
      for (let k = 0; k < 5; k++) b.add('foliage', cyl(0.004, 0.012, rng.range(0.25, 0.5), 3), M(x + rng.range(-0.12, 0.12), WATER_Y + 0.15, side + rng.range(-0.05, 0.05), 0, rng.range(-0.15, 0.15), rng.range(-0.2, 0.2)), rng.pick([0x6e8c3a, 0x8a9a4a, 0x5c7a32]));
      if (rng.chance(0.4)) b.add('dark', cyl(0.01, 0.01, 0.07, 4), M(x, WATER_Y + 0.37, side), 0x5a3a20);
    }
    for (let i = 0; i < 22; i++) {
      const x = rng.range(1, W - 1);
      if (x > bx0 - 0.4 && x < bx1 + 0.4) continue;
      b.add('foliage', cyl(rng.range(0.07, 0.12), rng.range(0.07, 0.12), 0.01, 10), M(x, WATER_Y + 0.006, rng.range(ROW.water0 + 0.3, ROW.water1 - 0.3)), rng.pick([0x5f8f3e, 0x6c9a4a]));
      if (rng.chance(0.3)) b.add('plain', sphere(0.025, 6, 4), M(x + 0.02, WATER_Y + 0.03, ROW.water0 + 1), 0xf6c6d6);
    }
    // boat
    const boat = lathe([[0, 0.0], [0.16, 0.0], [0.24, 0.1], [0.26, 0.16]], 14);
    b.add('wood', boat, M(30.5, WATER_Y - 0.05, ROW.water0 + 0.55, 0, 0, 0, 4.2, 1, 1.4), 0x8a5a36);
    b.add('wood', rbox(0.18, 0.03, 0.3, 0.01, 1), M(30.2, WATER_Y + 0.07, ROW.water0 + 0.55), 0xb88a5a);
    b.add('wood', rbox(0.18, 0.03, 0.3, 0.01, 1), M(30.9, WATER_Y + 0.07, ROW.water0 + 0.55), 0xb88a5a);
    for (const x of [29.2, 31.8, 8.5, 12]) { b.add('wood', cyl(0.05, 0.05, 0.62, 8), M(x, -0.12, ROW.water0 + 0.12), 0x6a4a30); b.add('metal', cyl(0.055, 0.055, 0.03, 8), M(x, 0.2, ROW.water0 + 0.12), 0x333333); }
    // promenade railing (between promenade and canal) – low chain posts
    for (let x = 0.5; x < W; x += 1.5) {
      if (x > bx0 - 0.4 && x < bx1 + 0.4) continue;
      b.add('metal', cyl(0.025, 0.03, 0.32, 8), M(x, 0.25, ROW.water0 - 0.08), 0x2e3433);
      b.add('metal', sphere(0.035, 8, 6), M(x, 0.42, ROW.water0 - 0.08), 0x2e3433);
    }
    // back gardens: picket fence along north lots, hedges, beds, sheds, fruit trees
    for (let x = 0.2; x < W; x += 0.32) {
      b.add('wood', rbox(0.07, 0.34, 0.03, 0.01, 1), M(x, 0.22, ROW.backEnd - 0.08), 0xf2ece0);
      b.add('wood', extrude([[-0.035, 0], [0.035, 0], [0, 0.05]], 0.03, 0), M(x, 0.39, ROW.backEnd - 0.08), 0xf2ece0);
    }
    for (const y of [0.15, 0.31]) b.add('wood', rbox(W, 0.04, 0.02, 0.01, 1), M(W / 2, y, ROW.backEnd - 0.1), 0xe8e0d0);
    for (let x = 1; x < W - 1; x += rng.range(3.5, 6)) {
      const kind = rng.int(0, 3);
      if (kind === 0) {
        // vegetable bed
        b.add('wood', rbox(1.6, 0.14, 0.8, 0.02, 1), M(x + 0.8, 0.1, 1.6), 0x7a5a3c);
        b.add('plain', rbox(1.5, 0.05, 0.7, 0.02, 1), M(x + 0.8, 0.16, 1.6), 0x5a4030);
        for (let i = 0; i < 8; i++) b.add('foliage', blob(0.08, 0, 0.3, i), M(x + 0.2 + (i % 4) * 0.4, 0.22, 1.4 + Math.floor(i / 4) * 0.4), rng.pick([0x6aa040, 0x82b84a, 0x4f8a3a]));
      } else if (kind === 1) {
        // shed
        b.add('wood', rbox(1.1, 0.75, 0.8, 0.02, 1), M(x + 0.6, 0.42, 1.3), rng.pick([0x8aa0a8, 0xc8a07a, 0xa8b890]));
        b.add('roof', extrude([[-0.66, 0], [0.66, 0], [0, 0.35]], 0.95, 0.01), M(x + 0.6, 0.8, 1.3), 0x7a4a3a);
        b.add('wood', rbox(0.34, 0.55, 0.03, 0.01, 1), M(x + 0.6, 0.33, 1.71), 0x6a4a30);
      } else {
        // fruit tree
        b.add('wood', cyl(0.06, 0.09, 0.8, 7), M(x + 0.5, 0.45, 1.4), 0x6a4a30);
        b.add('foliage', blob(0.5, 1, 0.25, x | 0), M(x + 0.5, 1.05, 1.4), 0x4f7d34);
        for (let i = 0; i < 6; i++) b.add('plain', sphere(0.05, 6, 4), M(x + 0.5 + Math.cos(i) * 0.38, 0.95 + (i % 3) * 0.12, 1.4 + Math.sin(i) * 0.38), rng.pick([0xe0802a, 0xd94a3a, 0xf2c14e]));
      }
      // hedge pieces
      b.add('foliage', rbox(1.2, 0.36, 0.4, 0.15, 2), M(x + 2.6, 0.22, 0.5), 0x3f6e33);
    }
    // backdrop row of houses at the far north edge (low so they never hide the street)
    for (let x = 1.5; x < W - 1; x += 4.2) {
      const h = rng.range(0.6, 0.95), w = rng.range(2.2, 3.2);
      const col = rng.pick([0xe8dcc4, 0xd9c6a8, 0xc9d0c0, 0xe6d0c8, 0xd0c4b0]);
      b.add('plaster', rbox(w, h, 0.9, 0.02, 1), M(x + w / 2, h / 2 + 0.05, 0.45), col);
      b.add('roof', extrude([[-w / 2 - 0.12, 0], [w / 2 + 0.12, 0], [0, 0.55]], 1.1, 0.01), M(x + w / 2, h + 0.05, 0.45), rng.pick([0x8a4a3a, 0x6a5a6a, 0x9a5a3a]));
      for (let i = 0; i < Math.floor(w / 0.7); i++) b.add('glass', rbox(0.22, 0.26, 0.02, 0.005, 1), M(x + 0.45 + i * 0.7, h * 0.55 + 0.05, 0.91), 0xc8d8e0);
    }
    // far side (south of canal): hedge row, benches and lamps along the towpath
    for (let x = 0.6; x < W; x += 2.4) {
      if (x > bx0 - 0.8 && x < bx1 + 0.8) continue;
      b.add('foliage', rbox(1.4, 0.26, 0.36, 0.12, 2), M(x + 0.7, 0.18, D - 0.35), rng.pick([0x426f35, 0x4b7a3a]));
    }
    for (const x of [4, 12, 28, 36]) {
      b.add('metal', cyl(0.025, 0.035, 0.9, 8), M(x, 0.5, 27.6), 0x2b3130);
      b.add('glow', sphere(0.06, 10, 8), M(x, 0.98, 27.6), 0xfff0c8);
      b.add('metal', lathe([[0, 0.1], [0.08, 0.02], [0.09, 0]], 8), M(x, 1.0, 27.6), 0x2b3130);
    }
    for (const x of [7, 33]) {
      const tr = rng.range(0.5, 0.7);
      b.add('wood', cyl(0.07, 0.1, 0.9, 7), M(x, 0.5, 29.2), 0x5a3e2a);
      b.add('foliage', blob(tr, 1, 0.25, x), M(x, 1.15, 29.2), 0x5b8a3a);
      b.add('foliage', blob(tr * 0.7, 1, 0.25, x + 1), M(x + 0.3, 1.45, 29.1), 0x6a9a44);
    }
    // street furniture: hydrant, mailbox, street sign near the crosswalk
    b.add('plain', cyl(0.06, 0.07, 0.28, 10), M(18.5, 0.23, 15.35), 0xc8402f);
    b.add('plain', sphere(0.065, 10, 6), M(18.5, 0.37, 15.35), 0xc8402f);
    b.add('plain', rbox(0.24, 0.42, 0.2, 0.04, 2), M(22.0, 0.3, 11.6), 0x2f6a4a);
    b.add('metal', cyl(0.02, 0.02, 1.2, 6), M(18.6, 0.69, 11.7), 0x5a5f5e);
    b.add('plain', rbox(0.5, 0.14, 0.02, 0.01, 1), M(18.6, 1.2, 11.7), 0x2c5a8a);
    g.add(b.build());
    // water surface
    const water = new THREE.Mesh(new THREE.PlaneGeometry(W, ROW.water1 - ROW.water0, 1, 1), waterMaterial());
    water.rotation.x = -Math.PI / 2;
    water.position.set(W / 2, WATER_Y, (ROW.water0 + ROW.water1) / 2);
    water.receiveShadow = true;
    water.name = 'water';
    g.add(water);
    // plaque text
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 0.22), new THREE.MeshStandardMaterial({ map: signTex('微光街 · Lantern Lane', '#c9a14f', '#4a3112'), metalness: 0.6, roughness: 0.35 }));
    pl.position.set(W / 2, BASE_BOTTOM - 0.2, D + 0.477);
    g.add(pl);
    void hex;
  }
}

function mergeSimple(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
