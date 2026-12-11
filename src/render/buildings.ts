// Procedural shop buildings in miniature-diorama style. Each building is split into groups
// (4 wall sides, front extras, roof/upper floor, stubs) so the camera can cut it away.
import * as THREE from 'three';
import { Builder, M, rbox, cyl, blob, extrude, lathe, sphere, hex, shadeColor, mats, GLOBAL, weatherize } from './kit';
import { stripeTex, signTex } from './textures';
import { SHOPS, type ShopType } from '../sim/defs';
import type { Building } from '../sim/building';

export const WALL_H = 1.75;
export const UPPER_H = 1.3;
const T = 0.12;
const ROT_Y = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const OUT: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export interface BuildingView {
  group: THREE.Group;
  sides: THREE.Group[]; // full walls per face (0 front, 1 +x, 2 back, 3 -x)
  front: THREE.Group; // awning/sign/extras (hidden with front wall)
  top: THREE.Group; // roof + upper floor
  door: THREE.Object3D | null;
  sign: THREE.Object3D | null;
  smoke: THREE.Vector3[]; // local chimney points
  lights: THREE.Vector3[]; // local positions for night glow pools
  cut: number[]; // current cut amount per side (0 = full, 1 = cut)
  topFade: number;
  key: string;
  interiorLight: THREE.Vector3;
}

const SIGN_ICON: Record<ShopType, string> = { stall: '🍋', cafe: '☕', bakery: '🥐', restaurant: '🍲', grocery: '🧺', florist: '💐' };

interface Ctx { W: number; D: number; H: number; type: ShopType; level: number; pal: (typeof SHOPS)['cafe']['palette']; style: string; seed: number }

function wp(c: Ctx, side: number, u: number, y: number, off: number): THREE.Vector3 {
  switch (side) {
    case 0: return new THREE.Vector3(u, y, c.D - T / 2 + off);
    case 2: return new THREE.Vector3(u, y, T / 2 - off);
    case 1: return new THREE.Vector3(c.W - T / 2 + off, y, u);
    default: return new THREE.Vector3(T / 2 - off, y, u);
  }
}
function placeBox(b: Builder, fam: any, c: Ctx, side: number, u: number, y: number, off: number, w: number, h: number, d: number, color: any, r = 0.01) {
  const p = wp(c, side, u, y, off);
  b.add(fam, rbox(w, h, d, r, 1), M(p.x, p.y, p.z, ROT_Y[side]), color);
}

interface Opening { u0: number; u1: number; y0: number; y1: number; kind: 'door' | 'window' | 'shop' | 'round' }

function wallFam(c: Ctx) { return c.style === 'brick' ? 'brick' : c.style === 'stone' ? 'stone' : c.style === 'wood' ? 'wood' : 'plaster'; }

function buildWall(b: Builder, c: Ctx, side: number, u0: number, u1: number, y0: number, h: number, ops: Opening[]) {
  const fam = wallFam(c);
  const col = c.style === 'wood' ? shadeColor(c.pal.wall, 1.0) : hex(c.pal.wall);
  const len = u1 - u0;
  const sorted = [...ops].sort((a, d) => a.u0 - d.u0);
  let cur = u0;
  const seg = (a: number, bb: number, ya: number, yb: number) => {
    if (bb - a < 0.005 || yb - ya < 0.005) return;
    placeBox(b, fam, c, side, (a + bb) / 2, y0 + (ya + yb) / 2, 0, bb - a, yb - ya, T, col, 0.004);
  };
  for (const o of sorted) {
    seg(cur, o.u0, 0, h);
    seg(o.u0, o.u1, 0, o.y0);
    seg(o.u0, o.u1, o.y1, h);
    cur = o.u1;
  }
  seg(cur, u0 + len, 0, h);
  // wooden siding boards
  if (c.style === 'wood') {
    for (let y = 0.12; y < h - 0.05; y += 0.16) {
      const p = wp(c, side, (u0 + u1) / 2, y0 + y, T / 2 + 0.004);
      // board lip: thin strip (skips openings visually because glass/frames sit in front)
      let a = u0;
      for (const o of sorted) {
        if (y > o.y0 - 0.02 && y < o.y1 + 0.02) { if (o.u0 - a > 0.02) { const q = wp(c, side, (a + o.u0) / 2, y0 + y, T / 2 + 0.006); b.add('wood', rbox(o.u0 - a, 0.03, 0.02, 0.008, 1), M(q.x, q.y, q.z, ROT_Y[side]), shadeColor(c.pal.wall, 0.85)); } a = o.u1; }
      }
      if (u1 - a > 0.02) { const q = wp(c, side, (a + u1) / 2, y0 + y, T / 2 + 0.006); b.add('wood', rbox(u1 - a, 0.03, 0.02, 0.008, 1), M(q.x, q.y, q.z, ROT_Y[side]), shadeColor(c.pal.wall, 0.85)); }
      void p;
    }
  }
  // timber framing overlay
  if (c.style === 'timber') {
    const beam = hex(c.pal.trim);
    const bw = 0.07;
    placeBox(b, 'wood', c, side, (u0 + u1) / 2, y0 + h - 0.05, T / 2 + 0.01, len, bw * 1.2, 0.03, beam);
    placeBox(b, 'wood', c, side, (u0 + u1) / 2, y0 + 0.62, T / 2 + 0.01, len, bw * 0.8, 0.03, beam);
    const posts: number[] = [u0 + 0.06, u1 - 0.06];
    for (const o of sorted) { posts.push(o.u0 - 0.05, o.u1 + 0.05); }
    for (const pu of posts) if (pu > u0 && pu < u1) placeBox(b, 'wood', c, side, pu, y0 + h / 2, T / 2 + 0.012, bw, h, 0.03, beam);
    // diagonal braces in wide blank panels
    let a = u0 + 0.1;
    for (const o of [...sorted, { u0: u1 - 0.1, u1: u1, y0: 0, y1: 0, kind: 'window' as const }]) {
      const gap = o.u0 - a;
      if (gap > 0.55) {
        const p = wp(c, side, a + gap / 2, y0 + 1.15, T / 2 + 0.014);
        const ang = Math.atan2(h - 0.7, gap) * (side === 1 || side === 2 ? -1 : 1);
        b.add('wood', rbox(Math.hypot(gap, h - 0.75) * 0.95, bw * 0.8, 0.03, 0.01, 1), M(p.x, p.y, p.z, ROT_Y[side], 0, ang), beam);
      }
      a = o.u1 + 0.1;
    }
  }
  // brick lintels
  if (c.style === 'brick') {
    for (const o of sorted) if (o.kind !== 'door') placeBox(b, 'stone', c, side, (o.u0 + o.u1) / 2, y0 + o.y1 + 0.05, T / 2 + 0.01, o.u1 - o.u0 + 0.14, 0.1, 0.05, 0xe8e0d2);
  }
}

function addWindow(b: Builder, c: Ctx, side: number, o: Opening, y0: number, flowerbox: boolean, shutters: boolean) {
  const trim = hex(c.pal.trim);
  const w = o.u1 - o.u0, h = o.y1 - o.y0;
  const uc = (o.u0 + o.u1) / 2, yc = y0 + (o.y0 + o.y1) / 2;
  const f = 0.045;
  // frame
  placeBox(b, 'wood', c, side, uc, y0 + o.y1 + f / 2, 0.01, w + f * 2, f, T + 0.04, trim);
  placeBox(b, 'wood', c, side, uc, y0 + o.y0 - f / 2, 0.01, w + f * 2, f, T + 0.04, trim);
  placeBox(b, 'wood', c, side, o.u0 - f / 2, yc, 0.01, f, h, T + 0.04, trim);
  placeBox(b, 'wood', c, side, o.u1 + f / 2, yc, 0.01, f, h, T + 0.04, trim);
  // mullions
  const mul = 0.025;
  if (o.kind === 'shop') {
    const n = Math.max(2, Math.round(w / 0.45));
    for (let i = 1; i < n; i++) placeBox(b, 'wood', c, side, o.u0 + (w * i) / n, yc, 0.02, mul, h, 0.03, trim);
    placeBox(b, 'wood', c, side, uc, y0 + o.y1 - h * 0.22, 0.02, w, mul, 0.03, trim);
  } else {
    placeBox(b, 'wood', c, side, uc, yc, 0.02, mul, h, 0.03, trim);
    placeBox(b, 'wood', c, side, uc, yc + h * 0.1, 0.02, w, mul, 0.03, trim);
  }
  // glass
  const gp = wp(c, side, uc, yc, -0.0);
  b.add('glass', new THREE.BoxGeometry(w, h, 0.02), M(gp.x, gp.y, gp.z, ROT_Y[side]), 0x9fb8c4);
  // sill
  placeBox(b, 'stone', c, side, uc, y0 + o.y0 - f - 0.025, 0.06, w + 0.16, 0.05, T + 0.12, 0xe6dfd2);
  if (flowerbox && o.kind !== 'door') {
    placeBox(b, 'wood', c, side, uc, y0 + o.y0 - 0.15, T / 2 + 0.09, w * 0.92, 0.13, 0.14, shadeColor(c.pal.trim, 1.1));
    const n = Math.max(3, Math.round(w / 0.12));
    for (let i = 0; i < n; i++) {
      const p = wp(c, side, o.u0 + 0.05 + (w - 0.1) * (i + 0.5) / n, y0 + o.y0 - 0.06, T / 2 + 0.09);
      b.add('foliage', blob(0.075, 0, 0.3, i + c.seed), M(p.x, p.y, p.z), i % 2 ? 0x5d8a46 : 0x6e9b50);
      const flowerCols = [0xe85d75, 0xf2c14e, 0xffffff, 0xb57edc, 0xf28f3b];
      const q = wp(c, side, o.u0 + 0.05 + (w - 0.1) * (i + 0.5) / n, y0 + o.y0 + 0.0, T / 2 + 0.11);
      b.add('plain', sphere(0.03, 6, 4), M(q.x, q.y, q.z), flowerCols[(i + c.seed) % flowerCols.length]);
    }
  }
  if (shutters && o.kind === 'window') {
    for (const s of [-1, 1]) {
      const u = s < 0 ? o.u0 - f - w * 0.25 : o.u1 + f + w * 0.25;
      placeBox(b, 'wood', c, side, u, yc, T / 2 + 0.02, w * 0.45, h + 0.05, 0.025, shadeColor(c.pal.accent, 0.95));
      for (let k = 0; k < 5; k++) placeBox(b, 'wood', c, side, u, yc - h / 2 + (k + 0.5) * h / 5, T / 2 + 0.035, w * 0.4, 0.012, 0.01, shadeColor(c.pal.accent, 0.75));
    }
  }
}

function addDoorFrame(b: Builder, c: Ctx, o: Opening) {
  const trim = hex(c.pal.trim);
  const w = o.u1 - o.u0;
  const uc = (o.u0 + o.u1) / 2;
  placeBox(b, 'wood', c, 0, uc, o.y1 + 0.04, 0.02, w + 0.14, 0.08, T + 0.06, trim);
  placeBox(b, 'wood', c, 0, o.u0 - 0.035, o.y1 / 2, 0.02, 0.07, o.y1, T + 0.06, trim);
  placeBox(b, 'wood', c, 0, o.u1 + 0.035, o.y1 / 2, 0.02, 0.07, o.y1, T + 0.06, trim);
  // step
  const p = wp(c, 0, uc, 0.03, T / 2 + 0.12);
  b.add('stone', rbox(w + 0.25, 0.06, 0.26, 0.015, 1), M(p.x, p.y, p.z), 0xd8d0c2);
  // transom glass
  const gp = wp(c, 0, uc, o.y1 - 0.1, 0);
  void gp;
}

function doorLeaf(c: Ctx, w: number, h: number): THREE.Group {
  const b = new Builder();
  const col = shadeColor(c.pal.accent, 0.9);
  b.add('wood', rbox(w, h, 0.05, 0.01, 1), M(w / 2, h / 2, 0), col);
  b.add('glass', new THREE.BoxGeometry(w * 0.6, h * 0.4, 0.055), M(w / 2, h * 0.68, 0), 0x9fb8c4);
  b.add('wood', rbox(w * 0.7, 0.03, 0.06, 0.008, 1), M(w / 2, h * 0.46, 0), shadeColor(col, 0.8));
  b.add('gold', sphere(0.025, 8, 6), M(w * 0.85, h * 0.45, 0.04), 0xd9b25a);
  const g = b.build();
  return g;
}

function addCorners(b: Builder, c: Ctx, h: number, y0 = 0) {
  const trim = c.style === 'brick' ? hex(0xe8e0d2) : hex(c.pal.trim);
  const fam = c.style === 'brick' ? 'stone' : 'wood';
  const s = 0.13;
  for (const [x, z] of [[0, 0], [c.W, 0], [0, c.D], [c.W, c.D]]) {
    b.add(fam as any, rbox(s, h, s, 0.015, 1), M(x + (x === 0 ? s / 2 - 0.02 : -s / 2 + 0.02), y0 + h / 2, z + (z === 0 ? s / 2 - 0.02 : -s / 2 + 0.02)), trim);
  }
}

function sideGeom(c: Ctx, side: number, y0: number, h: number, upper: boolean): { b: Builder; door: Opening | null } {
  const b = new Builder();
  const len = side === 0 || side === 2 ? c.W : c.D;
  const u0 = side === 0 || side === 2 ? 0 : T;
  const u1 = side === 0 || side === 2 ? c.W : c.D - T;
  const ops: Opening[] = [];
  let door: Opening | null = null;
  const lv2 = c.level >= 2;
  if (side === 0 && !upper) {
    const dw = 0.9;
    door = { u0: c.W / 2 - dw / 2, u1: c.W / 2 + dw / 2, y0: 0, y1: 1.22, kind: 'door' };
    ops.push(door);
    const sw = Math.min(1.7, (c.W - dw) / 2 - 0.45);
    if (sw > 0.4) {
      ops.push({ u0: c.W / 2 - dw / 2 - 0.22 - sw, u1: c.W / 2 - dw / 2 - 0.22, y0: 0.3, y1: 1.25, kind: 'shop' });
      ops.push({ u0: c.W / 2 + dw / 2 + 0.22, u1: c.W / 2 + dw / 2 + 0.22 + sw, y0: 0.3, y1: 1.25, kind: 'shop' });
    }
  } else {
    const ww = upper ? 0.5 : 0.62;
    const n = Math.max(1, Math.floor((len - 0.6) / (upper ? 1.3 : 1.6)));
    const step = (len - 0.4) / n;
    for (let i = 0; i < n; i++) {
      if (side === 2 && !upper && i % 2 === 1) continue;
      const uc = 0.2 + step * (i + 0.5);
      ops.push({ u0: uc - ww / 2, u1: uc + ww / 2, y0: upper ? 0.35 : 0.55, y1: upper ? 1.0 : 1.3, kind: 'window' });
    }
  }
  buildWall(b, c, side, u0, u1, y0, h, ops);
  for (const o of ops) {
    if (o.kind === 'door') addDoorFrame(b, c, o);
    else addWindow(b, c, side, o, y0, lv2 && o.kind === 'window' && side !== 2, (c.type === 'bakery' || c.type === 'florist' || upper) && o.kind === 'window' && side !== 2);
  }
  // baseboard / plinth
  placeBox(b, 'stone', c, side, (u0 + u1) / 2, y0 + 0.07, 0.012, u1 - u0 + (side === 0 || side === 2 ? 0.06 : 0), 0.14, T + 0.03, 0xb9b1a4);
  // cornice
  placeBox(b, 'wood', c, side, (u0 + u1) / 2, y0 + h - 0.04, 0.03, u1 - u0 + (side === 0 || side === 2 ? 0.1 : 0), 0.08, T + 0.07, shadeColor(c.pal.trim, 1.05));
  return { b, door };
}

function stubGeom(c: Ctx): Builder {
  const b = new Builder();
  const h = 0.32;
  const fam = wallFam(c);
  for (let side = 0; side < 4; side++) {
    const horizontal = side === 0 || side === 2;
    const u0 = horizontal ? 0 : T, u1 = horizontal ? c.W : c.D - T;
    if (side === 0) {
      const dw = 0.9;
      for (const [a, bb] of [[u0, c.W / 2 - dw / 2], [c.W / 2 + dw / 2, u1]]) {
        const p = wp(c, side, (a + bb) / 2, h / 2, 0);
        b.add(fam as any, new THREE.BoxGeometry(bb - a, h, T - 0.012), M(p.x, p.y, p.z, ROT_Y[side]), hex(c.pal.wall));
        const q = wp(c, side, (a + bb) / 2, h + 0.012, 0);
        b.add('wood', rbox(bb - a, 0.024, T + 0.02, 0.008, 1), M(q.x, q.y, q.z, ROT_Y[side]), hex(c.pal.trim));
      }
    } else {
      const p = wp(c, side, (u0 + u1) / 2, h / 2, 0);
      b.add(fam as any, new THREE.BoxGeometry(u1 - u0, h, T - 0.012), M(p.x, p.y, p.z, ROT_Y[side]), hex(c.pal.wall));
      const q = wp(c, side, (u0 + u1) / 2, h + 0.012, 0);
      b.add('wood', rbox(u1 - u0, 0.024, T + 0.02, 0.008, 1), M(q.x, q.y, q.z, ROT_Y[side]), hex(c.pal.trim));
    }
  }
  return b;
}

function awning(c: Ctx, width: number, x0: number, y: number, depth: number, drop: number): THREE.Mesh {
  const segU = 24, segV = 8;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= segV; j++) {
    const v = j / segV;
    const ang = v * Math.PI / 2;
    const zz = Math.sin(ang) * depth;
    const yy = y - (1 - Math.cos(ang)) * drop;
    for (let i = 0; i <= segU; i++) {
      const u = i / segU;
      const sag = Math.sin(u * Math.PI * 6) * 0.004 * v;
      pos.push(x0 + u * width, yy + sag, c.D + zz + 0.02);
      uv.push(u * width * 1.2, v);
    }
  }
  // valance with scallops
  const base = (segV + 1) * (segU + 1);
  const vy = y - drop;
  const scal = Math.max(4, Math.round(width / 0.18));
  const segS = scal * 6;
  for (let i = 0; i <= segS; i++) {
    const u = i / segS;
    const phase = (u * scal) % 1;
    const dip = 0.05 + Math.sin(phase * Math.PI) * 0.045;
    pos.push(x0 + u * width, vy, c.D + depth + 0.02);
    pos.push(x0 + u * width, vy - dip, c.D + depth + 0.02);
    uv.push(u * width * 1.2, 0.9, u * width * 1.2, 1);
  }
  for (let j = 0; j < segV; j++) for (let i = 0; i < segU; i++) {
    const a = j * (segU + 1) + i, b = a + 1, d = a + segU + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  for (let i = 0; i < segS; i++) {
    const a = base + i * 2, b = a + 1, d = a + 2, e = a + 3;
    idx.push(a, b, d, d, b, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const tex = stripeTex(c.pal.awning[0], c.pal.awning[1], 2).clone();
  tex.needsUpdate = true;
  tex.repeat.set(1.6, 1);
  const m = weatherize(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, side: THREE.DoubleSide }));
  (m as any).userData.own = true;
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

function signBoard(c: Ctx, name: string, w: number, h: number, lit: boolean): THREE.Group {
  const g = new THREE.Group();
  const b = new Builder();
  b.add('wood', rbox(w + 0.08, h + 0.08, 0.06, 0.02, 2), M(0, 0, 0), hex(c.pal.trim));
  if (lit) for (let i = 0; i < 5; i++) b.add('glow', sphere(0.022, 6, 4), M(-w / 2 + (w * (i + 0.5)) / 5, h / 2 + 0.07, 0.04), 0xfff1c4);
  g.add(b.build());
  const tex = signTex(name, c.pal.sign, '#f6ecd6', 'board', SIGN_ICON[c.type]);
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: new THREE.Color(0xffffff), emissiveMap: tex, emissiveIntensity: 0 });
  (m as any).userData.own = true; (m as any).userData.signGlow = lit ? 0.55 : 0.18;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  p.position.z = 0.032;
  g.add(p);
  return g;
}

function bladeSign(c: Ctx): THREE.Group {
  const g = new THREE.Group();
  const b = new Builder();
  b.add('metal', rbox(0.5, 0.025, 0.025, 0.008, 1), M(0.25, 0, 0), 0x2b2b2b);
  b.add('metal', cyl(0.008, 0.008, 0.12, 6), M(0.12, -0.06, 0), 0x2b2b2b);
  b.add('metal', cyl(0.008, 0.008, 0.12, 6), M(0.4, -0.06, 0), 0x2b2b2b);
  g.add(b.build());
  const swing = new THREE.Group();
  swing.position.set(0.26, -0.12, 0);
  const tex = signTex('', c.pal.sign, '#f6ecd6', 'round', SIGN_ICON[c.type]);
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
  (m as any).userData.own = true;
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 24), [new THREE.MeshStandardMaterial({ color: c.pal.trim }), m, m]);
  disc.rotation.x = Math.PI / 2;
  disc.rotation.y = Math.PI / 2;
  disc.position.y = -0.17;
  disc.castShadow = true;
  // CylinderGeometry groups: 0 side, 1 top, 2 bottom -> faces become the two sides after rotation
  swing.add(disc);
  g.add(swing);
  g.userData.swing = swing;
  return g;
}

function roofGeom(c: Ctx, y0: number, kind: 'gable' | 'gableSide' | 'flat' | 'glass'): { b: Builder; chimney: THREE.Vector3[] } {
  const b = new Builder();
  const chim: THREE.Vector3[] = [];
  const roofCol = hex(c.pal.roof);
  const trim = hex(c.pal.trim);
  const ov = 0.22;
  if (kind === 'flat') {
    // parapet + cornice + rooftop details
    const ph = 0.3;
    b.add('brick', rbox(c.W, 0.06, c.D, 0.01, 1), M(c.W / 2, y0 + 0.03, c.D / 2), 0x6b5e57);
    for (const [x, z, w, d] of [[c.W / 2, 0.08, c.W, 0.16], [c.W / 2, c.D - 0.08, c.W, 0.16], [0.08, c.D / 2, 0.16, c.D], [c.W - 0.08, c.D / 2, 0.16, c.D]] as const) {
      b.add(wallFam(c) as any, rbox(w, ph, d, 0.01, 1), M(x, y0 + ph / 2, z), hex(c.pal.wall));
      b.add('stone', rbox(w + 0.06, 0.06, d + 0.06, 0.015, 1), M(x, y0 + ph + 0.03, z), 0xe7dfcf);
    }
    // water tank
    const tx = c.W * 0.75, tz = c.D * 0.3;
    for (const [dx, dz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) b.add('wood', rbox(0.05, 0.5, 0.05, 0.01, 1), M(tx + dx, y0 + 0.25, tz + dz), 0x6b4a32);
    b.add('wood', cyl(0.36, 0.36, 0.55, 14), M(tx, y0 + 0.78, tz), 0x9a6b45);
    b.add('wood', lathe([[0, 0.3], [0.4, 0], [0.42, -0.02], [0, -0.02]], 14), M(tx, y0 + 1.07, tz), 0x5a4a3c);
    for (const yy of [0.6, 0.95]) b.add('metal', cyl(0.365, 0.365, 0.03, 14, true), M(tx, y0 + yy, tz), 0x333333);
    // AC unit / vent
    b.add('metal', rbox(0.5, 0.3, 0.35, 0.03, 2), M(c.W * 0.3, y0 + 0.2, c.D * 0.35), 0xb8bcbd);
    chim.push(new THREE.Vector3(c.W * 0.3, y0 + 0.4, c.D * 0.35));
    return { b, chimney: chim };
  }
  if (kind === 'gable' || kind === 'glass') {
    const rh = kind === 'glass' ? 0.8 : 0.95;
    const halfD = c.D / 2 + ov;
    const slope = Math.atan2(rh, halfD);
    const L = Math.hypot(halfD, rh) + 0.04;
    const fam = kind === 'glass' ? 'glass' : 'roof';
    for (const s of [-1, 1]) {
      const zc = c.D / 2 + s * halfD / 2;
      const yc = y0 + rh / 2 + 0.03;
      b.add(fam as any, rbox(c.W + ov * 1.4, 0.07, L, 0.02, 1), M(c.W / 2, yc, zc, 0, s * slope), kind === 'glass' ? 0xcfe3e6 : roofCol);
      // fascia board
      b.add('wood', rbox(c.W + ov * 1.4, 0.08, 0.04, 0.01, 1), M(c.W / 2, y0 - 0.0, c.D / 2 + s * (halfD - 0.02)), trim);
      if (kind === 'glass') for (let i = 0; i <= 6; i++) b.add('metal', rbox(0.03, 0.03, L, 0.006, 1), M(-ov * 0.7 + (c.W + ov * 1.4) * i / 6, yc + 0.04, zc, 0, s * slope), 0x4a5a48);
    }
    b.add('wood', rbox(c.W + ov * 1.5, 0.07, 0.12, 0.02, 1), M(c.W / 2, y0 + rh + 0.06, c.D / 2), shadeColor(c.pal.roof, 0.7));
    // gable ends
    for (const x of [T / 2, c.W - T / 2]) {
      const tri = extrude([[-c.D / 2, 0], [c.D / 2, 0], [0, rh]], T, 0);
      b.add(wallFam(c) as any, tri, M(x, y0, c.D / 2, Math.PI / 2), hex(c.pal.wall));
      // round vent window
      b.add('wood', new THREE.TorusGeometry(0.13, 0.025, 6, 16), M(x + (x < 1 ? -0.07 : 0.07), y0 + rh * 0.42, c.D / 2, Math.PI / 2), trim);
      b.add('glass', new THREE.CircleGeometry(0.12, 16), M(x + (x < 1 ? -0.065 : 0.065), y0 + rh * 0.42, c.D / 2, x < 1 ? -Math.PI / 2 : Math.PI / 2), 0x9fb8c4);
    }
    if (kind !== 'glass') {
      // dormer on the front slope
      if (c.W >= 5 && c.type !== 'grocery') {
        const dz = c.D - 0.65, dx = c.W / 2, dy = y0 + rh * 0.35;
        b.add(wallFam(c) as any, rbox(0.7, 0.55, 0.7, 0.01, 1), M(dx, dy + 0.2, dz - 0.15), hex(c.pal.wall));
        b.add('glass', new THREE.BoxGeometry(0.36, 0.32, 0.02), M(dx, dy + 0.22, dz + 0.21), 0x9fb8c4);
        b.add('wood', rbox(0.42, 0.04, 0.04, 0.01, 1), M(dx, dy + 0.4, dz + 0.22), trim);
        b.add('wood', rbox(0.42, 0.04, 0.04, 0.01, 1), M(dx, dy + 0.05, dz + 0.22), trim);
        for (const s of [-1, 1]) b.add('roof', rbox(0.5, 0.05, 0.85, 0.01, 1), M(dx + s * 0.2, dy + 0.6, dz - 0.12, 0, 0, s * -0.7), roofCol);
      }
      if (c.type === 'bakery' || c.type === 'restaurant' || c.type === 'cafe') {
        const cx = c.W * (c.type === 'cafe' ? 0.22 : 0.78), cz = c.D * 0.32;
        const fam = c.type === 'cafe' ? 'plaster' : 'brick';
        const chimCol = c.type === 'cafe' ? 0xd8cfc0 : 0xb5654a;
        b.add(fam as any, rbox(0.34, rh + 0.65, 0.34, 0.02, 1), M(cx, y0 + (rh + 0.65) / 2 + 0.1, cz), chimCol);
        b.add('stone', rbox(0.42, 0.07, 0.42, 0.015, 1), M(cx, y0 + rh + 0.8, cz), 0xd8d0c2);
        b.add('metal', cyl(0.06, 0.06, 0.12, 8), M(cx, y0 + rh + 0.88, cz), 0x3a3a3a);
        chim.push(new THREE.Vector3(cx, y0 + rh + 0.95, cz));
      }
    }
    return { b, chimney: chim };
  }
  // gableSide: ridge runs front-to-back, triangular gable faces the street
  const rh = 1.05;
  const halfW = c.W / 2 + 0.18;
  const slope = Math.atan2(rh, halfW);
  const L = Math.hypot(halfW, rh) + 0.04;
  for (const s of [-1, 1]) {
    b.add('roof', rbox(L, 0.07, c.D + ov * 2, 0.02, 1), M(c.W / 2 + s * halfW / 2, y0 + rh / 2 + 0.03, c.D / 2, 0, 0, -s * slope), roofCol);
    b.add('wood', rbox(0.04, 0.08, c.D + ov * 2, 0.01, 1), M(c.W / 2 + s * (halfW - 0.02), y0, c.D / 2), trim);
  }
  b.add('wood', rbox(0.12, 0.07, c.D + ov * 2.1, 0.02, 1), M(c.W / 2, y0 + rh + 0.06, c.D / 2), shadeColor(c.pal.roof, 0.7));
  for (const [z, s] of [[T / 2, -1], [c.D - T / 2, 1]] as const) {
    const tri = extrude([[-c.W / 2, 0], [c.W / 2, 0], [0, rh]], T, 0);
    b.add(wallFam(c) as any, tri, M(c.W / 2, y0, z), hex(c.pal.wall));
    // bargeboards
    for (const k of [-1, 1]) b.add('wood', rbox(L, 0.07, 0.05, 0.01, 1), M(c.W / 2 + k * halfW / 2, y0 + rh / 2 + 0.02, z + s * 0.09, 0, 0, -k * slope), trim);
    if (s > 0) {
      b.add('wood', new THREE.TorusGeometry(0.18, 0.03, 6, 20), M(c.W / 2, y0 + rh * 0.42, z + 0.07), trim);
      b.add('glass', new THREE.CircleGeometry(0.17, 20), M(c.W / 2, y0 + rh * 0.42, z + 0.065), 0x9fb8c4);
    }
  }
  if (c.type === 'bakery') {
    const cx = c.W * 0.8, cz = c.D * 0.3;
    b.add('brick', rbox(0.36, rh + 0.5, 0.36, 0.02, 1), M(cx, y0 + (rh + 0.5) / 2 + 0.1, cz), 0xb5654a);
    b.add('stone', rbox(0.44, 0.07, 0.44, 0.015, 1), M(cx, y0 + rh + 0.65, cz), 0xd8d0c2);
    chim.push(new THREE.Vector3(cx, y0 + rh + 0.75, cz));
  }
  return { b, chimney: chim };
}

function upperFloor(c: Ctx, y0: number): Builder {
  const b = new Builder();
  for (let side = 0; side < 4; side++) {
    const r = sideGeom({ ...c }, side, y0, UPPER_H, true);
    for (const [fam, list] of r.b.parts) for (const g of list) { let arr = b.parts.get(fam); if (!arr) { arr = []; b.parts.set(fam, arr); } arr.push(g); }
  }
  addCorners(b, c, UPPER_H, y0);
  // floor slab band
  b.add('wood', rbox(c.W + 0.1, 0.1, c.D + 0.1, 0.02, 1), M(c.W / 2, y0, c.D / 2), shadeColor(c.pal.trim, 1.05));
  // balcony
  const bw = Math.min(c.W - 1, 3), bx = c.W / 2;
  b.add('stone', rbox(bw, 0.07, 0.55, 0.02, 1), M(bx, y0 + 0.02, c.D + 0.27), 0xe2dace);
  for (let i = 0; i <= Math.round(bw / 0.14); i++) b.add('metal', cyl(0.01, 0.01, 0.36, 5), M(bx - bw / 2 + i * 0.14, y0 + 0.22, c.D + 0.52), 0x2f3a35);
  b.add('metal', rbox(bw, 0.025, 0.03, 0.008, 1), M(bx, y0 + 0.41, c.D + 0.52), 0x2f3a35);
  for (const s of [-1, 1]) { b.add('metal', rbox(0.025, 0.025, 0.5, 0.008, 1), M(bx + s * bw / 2, y0 + 0.41, c.D + 0.27), 0x2f3a35); }
  for (let i = 0; i < 3; i++) {
    const px = bx - bw / 2 + 0.3 + i * (bw - 0.6) / 2;
    b.add('ceramic', lathe([[0, 0], [0.08, 0], [0.1, 0.12], [0.09, 0.13]], 10), M(px, y0 + 0.05, c.D + 0.3), 0xc0643f);
    b.add('foliage', blob(0.13, 1, 0.3, i + 3), M(px, y0 + 0.24, c.D + 0.3), 0x5f8f4a);
  }
  // little bunting along balcony
  return b;
}

function exteriorExtras(c: Ctx, b: Builder) {
  const D = c.D;
  const rnd = (i: number) => ((Math.sin(i * 91.7 + c.seed * 13.3) + 1) / 2);
  switch (c.type) {
    case 'cafe': {
      // chalkboard + potted olive trees
      const x = c.W / 2 + 1.25;
      b.add('wood', rbox(0.34, 0.5, 0.03, 0.01, 1), M(x, 0.25, D + 0.45, 0, -0.15), 0x6b4a32);
      b.add('dark', rbox(0.28, 0.36, 0.035, 0.005, 1), M(x, 0.28, D + 0.455, 0, -0.15), 0x2d3a35);
      for (const s of [-1, 1]) {
        const px = c.W / 2 + s * 0.72;
        b.add('ceramic', lathe([[0, 0], [0.11, 0], [0.14, 0.2], [0.12, 0.21]], 12), M(px, 0, D + 0.28), 0xe8e2d4);
        b.add('wood', cyl(0.015, 0.02, 0.35, 5), M(px, 0.35, D + 0.28), 0x6b4a32);
        b.add('foliage', blob(0.17, 1, 0.3, 5 + s), M(px, 0.62, D + 0.28), 0x7a9a5a);
      }
      break;
    }
    case 'bakery': {
      b.add('wood', rbox(0.5, 0.18, 0.3, 0.02, 1), M(c.W / 2 + 1.3, 0.22, D + 0.35), 0x9a6b45);
      for (const s of [-1, 1]) b.add('wood', rbox(0.04, 0.22, 0.25, 0.01, 1), M(c.W / 2 + 1.3 + s * 0.22, 0.11, D + 0.35), 0x7a5236);
      for (let i = 0; i < 5; i++) b.add('plain', lathe([[0, 0], [0.04, 0.0], [0.045, 0.03], [0.03, 0.05], [0, 0.055]], 8), M(c.W / 2 + 1.12 + i * 0.09, 0.31, D + 0.33 + (i % 2) * 0.05, 0, Math.PI / 2, 0, 1.6, 1, 1), 0xd39a52);
      b.add('wood', rbox(0.9, 0.05, 0.25, 0.02, 1), M(c.W / 2 - 1.4, 0.24, D + 0.32), 0x8a5a3c);
      for (const s of [-1, 1]) b.add('wood', rbox(0.05, 0.24, 0.2, 0.01, 1), M(c.W / 2 - 1.4 + s * 0.38, 0.12, D + 0.32), 0x6b4a32);
      break;
    }
    case 'restaurant': {
      b.add('wood', rbox(0.05, 0.6, 0.05, 0.01, 1), M(c.W / 2 + 1.0, 0.3, D + 0.4), 0x3a2a22);
      b.add('dark', rbox(0.3, 0.38, 0.03, 0.005, 1), M(c.W / 2 + 1.0, 0.6, D + 0.42), 0x2a2a2a);
      for (const s of [-1, 1]) {
        b.add('glow', lathe([[0, 0], [0.07, 0.02], [0.09, 0.1], [0.07, 0.18], [0, 0.2]], 10), M(c.W / 2 + s * 0.72, 1.2, D + 0.15), 0xd8453a);
      }
      break;
    }
    case 'grocery': {
      for (let k = 0; k < 3; k++) {
        const x = c.W / 2 - 1.6 + k * 0.42 + (k > 1 ? 2.4 : 0);
        b.add('wood', rbox(0.36, 0.2, 0.3, 0.015, 1), M(x, 0.24, D + 0.32, 0, -0.2), 0xb8875a);
        for (const s of [-1, 1]) b.add('wood', rbox(0.03, 0.24, 0.26, 0.01, 1), M(x + s * 0.14, 0.12, D + 0.32), 0x8a6a4a);
        const col = [0xd94b3b, 0xf2b23a, 0x7fae3d][k];
        for (let i = 0; i < 6; i++) b.add('plain', sphere(0.045, 8, 6), M(x - 0.1 + (i % 3) * 0.1, 0.36 + Math.floor(i / 3) * 0.04, D + 0.28 + Math.floor(i / 3) * 0.08), col);
      }
      break;
    }
    case 'florist': {
      for (let k = 0; k < 7; k++) {
        const x = c.W / 2 - 1.7 + k * 0.5 + (k >= 3 ? 0.4 : 0);
        if (Math.abs(x - c.W / 2) < 0.6) continue;
        b.add('metal', lathe([[0, 0], [0.09, 0], [0.11, 0.18], [0.115, 0.19]], 10), M(x, 0, D + 0.3 + (k % 2) * 0.12), 0x8aa0a8);
        const cols = [0xe85d75, 0xf2c14e, 0xffffff, 0xb57edc, 0xf28f3b, 0xff8fa3];
        b.add('foliage', blob(0.12, 0, 0.3, k), M(x, 0.27, D + 0.3 + (k % 2) * 0.12), 0x5f8f4a);
        for (let i = 0; i < 5; i++) b.add('plain', sphere(0.035, 6, 4), M(x + Math.cos(i * 1.3) * 0.08, 0.32 + rnd(i + k) * 0.06, D + 0.3 + (k % 2) * 0.12 + Math.sin(i * 1.3) * 0.08), cols[(k + i) % cols.length]);
      }
      break;
    }
  }
}

function addWallLamps(c: Ctx, b: Builder, lights: THREE.Vector3[]) {
  for (const s of [-1, 1]) {
    const x = c.W / 2 + s * 0.62;
    b.add('metal', rbox(0.04, 0.12, 0.1, 0.01, 1), M(x, 1.32, c.D + 0.06), 0x2b2b2b);
    b.add('metal', lathe([[0, 0], [0.06, 0.02], [0.05, 0.12], [0, 0.14]], 8), M(x, 1.22, c.D + 0.14), 0x2b2b2b);
    b.add('glow', sphere(0.035, 8, 6), M(x, 1.27, c.D + 0.14), 0xfff0c0);
    lights.push(new THREE.Vector3(x, 1.2, c.D + 0.4));
  }
}

function stringLights(c: Ctx, b: Builder, y: number) {
  const n = Math.round(c.W / 0.22);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const sag = Math.sin(t * Math.PI * 2 % Math.PI) * 0.12;
    const x = t * c.W;
    b.add('glow', sphere(0.025, 6, 4), M(x, y - sag, c.D + 0.25), [0xffe2a0, 0xffc0a0, 0xfff6d0][i % 3]);
  }
}

// ------------------------------------------------------------------ stall
function buildStall(b: Building): BuildingView {
  const pal = SHOPS.stall.palette;
  const group = new THREE.Group();
  const front = new THREE.Group();
  const top = new THREE.Group();
  const base = new Builder();
  const lv = b.level;
  const W = 2, D = 2;
  // cart occupies local z 0.5..1.5 (nav 1..3), customers stand at z~1.8, owner behind at z~0.25
  const wood = 0xb98a5e, woodD = 0x7a5236;
  const cz = 1.0;
  if (lv === 1) {
    // trestle table with cloth
    base.add('wood', rbox(1.7, 0.05, 0.62, 0.015, 1), M(1, 0.42, cz), wood);
    for (const sx of [-1, 1]) {
      base.add('wood', rbox(0.04, 0.44, 0.04, 0.008, 1), M(1 + sx * 0.75, 0.21, cz - 0.24, 0, 0.12), woodD);
      base.add('wood', rbox(0.04, 0.44, 0.04, 0.008, 1), M(1 + sx * 0.75, 0.21, cz + 0.24, 0, -0.12), woodD);
    }
    // red-and-cream gingham cloth: woven checks + a scalloped front drop
    const GX = 12, GZ = 5;
    for (let i = 0; i < GX; i++) for (let j = 0; j < GZ; j++) {
      const a = (i + j) % 2 === 0;
      base.add('cloth', new THREE.PlaneGeometry(1.74 / GX, 0.66 / GZ).rotateX(-Math.PI / 2), M(1 - 0.87 + (i + 0.5) * 1.74 / GX, 0.452, cz - 0.33 + (j + 0.5) * 0.66 / GZ), a ? 0xb8513c : 0xe4d4b4);
    }
    for (let i = 0; i < GX; i++) base.add('cloth', new THREE.PlaneGeometry(1.74 / GX, 0.2), M(1 - 0.87 + (i + 0.5) * 1.74 / GX, 0.35, cz + 0.331), i % 2 ? 0xb8513c : 0xe4d4b4);
    for (let i = 0; i < GX; i++) base.add('cloth', new THREE.CircleGeometry(1.74 / GX / 2, 8, Math.PI, Math.PI), M(1 - 0.87 + (i + 0.5) * 1.74 / GX, 0.25, cz + 0.332), i % 2 ? 0xb8513c : 0xe4d4b4);
    // crates of fruit and a burlap rice sack
    for (const [x, z, r] of [[0.25, 0.25, 0.2], [1.75, 0.3, -0.3]]) {
      base.add('wood', rbox(0.34, 0.24, 0.28, 0.015, 1), M(x, 0.12, z, r), 0xc49a6a);
      for (let k = 0; k < 6; k++) base.add('plain', sphere(0.045, 8, 6), M(x + ((k % 3) - 1) * 0.09, 0.25, z + (k < 3 ? -0.05 : 0.06), 0, 0, 0, 1.2, 1, 1), x < 1 ? 0xf2d43a : 0x9bbf4a);
    }
    base.add('cloth', blob(0.17, 1, 0.15, 5), M(0.05, 0.2, 1.4, 0.3, 0, 0, 1, 1.35, 1), 0xcdb58a);
    base.add('cloth', cyl(0.06, 0.09, 0.08, 8), M(0.05, 0.43, 1.4), 0xbfa57a);
    // hand-written chalkboard on a little A-frame
    for (const s2 of [-1, 1]) base.add('wood', rbox(0.34, 0.46, 0.025, 0.008, 1), M(1.78, 0.23, cz + 0.72 + s2 * 0.06, s2 * 0.16, -0.35), 0x7a5236);
    base.add('dark', rbox(0.28, 0.36, 0.03, 0.004, 1), M(1.78, 0.25, cz + 0.79, 0.16, -0.35), 0x2f3a33);
    for (let k = 0; k < 4; k++) base.add('plain', rbox(0.14 + (k % 2) * 0.06, 0.018, 0.005, 0.002, 1), M(1.78 - Math.sin(0.35) * 0.0, 0.36 - k * 0.07, cz + 0.81, 0.16, -0.35), k === 0 ? 0xf2d43a : 0xf0ece0);  } else {
    // wooden cart with wheels
    base.add('wood', rbox(1.8, 0.5, 0.7, 0.03, 2), M(1, 0.38, cz), wood);
    for (let i = 0; i < 6; i++) base.add('wood', rbox(0.02, 0.48, 0.02, 0.005, 1), M(0.14 + i * 0.34, 0.38, cz + 0.36), woodD);
    base.add('wood', rbox(1.92, 0.05, 0.8, 0.015, 1), M(1, 0.65, cz), shadeColor(wood, 1.1));
    for (const s of [-1, 1]) {
      base.add('wood', new THREE.TorusGeometry(0.2, 0.03, 8, 20), M(1 + s * 0.6, 0.2, cz + 0.4), woodD);
      for (let k = 0; k < 4; k++) base.add('wood', rbox(0.02, 0.38, 0.02, 0.004, 1), M(1 + s * 0.6, 0.2, cz + 0.4, 0, 0, k * Math.PI / 4), woodD);
    }
    // canopy poles
    for (const [x, z] of [[0.12, cz - 0.42], [1.88, cz - 0.42], [0.12, cz + 0.42], [1.88, cz + 0.42]]) base.add('wood', cyl(0.025, 0.025, 1.5, 6), M(x, 0.75 + 0.05, z), woodD);
  }
  // grill
  base.add('metal', rbox(0.42, 0.16, 0.3, 0.02, 1), M(1.45, (lv === 1 ? 0.53 : 0.75), cz - 0.08), 0x3b3b3b);
  base.add('glow', rbox(0.36, 0.02, 0.24, 0.005, 1), M(1.45, (lv === 1 ? 0.62 : 0.84), cz - 0.08), 0xff7a3a);
  base.add('metal', rbox(0.4, 0.01, 0.28, 0.003, 1), M(1.45, (lv === 1 ? 0.635 : 0.855), cz - 0.08), 0x555555);
  // goods: lemons in basket, rice balls
  const ty = lv === 1 ? 0.46 : 0.68;
  base.add('wood', lathe([[0, 0], [0.13, 0.0], [0.16, 0.08], [0.15, 0.09]], 10), M(0.45, ty, cz + 0.05), 0xc49a6a);
  for (let i = 0; i < 7; i++) base.add('plain', sphere(0.04, 8, 6), M(0.45 + Math.cos(i) * 0.07, ty + 0.08 + (i > 4 ? 0.04 : 0), cz + 0.05 + Math.sin(i) * 0.07, 0, 0, 0, 1.2, 1, 1), 0xf2d43a);
  base.add('glass', lathe([[0, 0], [0.1, 0], [0.11, 0.05], [0.11, 0.2], [0.08, 0.24], [0.08, 0.26]], 14), M(0.8, ty, cz - 0.1), 0xe8f4f0);
  base.add('plain', cyl(0.095, 0.098, 0.15, 14), M(0.8, ty + 0.085, cz - 0.1), 0xf6d860);
  for (let k = 0; k < 3; k++) base.add('plain', cyl(0.045, 0.045, 0.008, 10), M(0.8 + (k - 1) * 0.04, ty + 0.06 + k * 0.04, cz - 0.04, Math.PI / 2, 0, k), 0xfff3a0);
  base.add('wood', cyl(0.085, 0.085, 0.025, 12), M(0.8, ty + 0.27, cz - 0.1), 0x9c6b42);
  base.add('metal', cyl(0.012, 0.012, 0.06, 6), M(0.8, ty + 0.04, cz - 0.0, Math.PI / 2), 0xb8b8b8);
  for (let i = 0; i < 4; i++) base.add('plain', extrude([[-0.05, 0], [0.05, 0], [0, 0.08]], 0.05, 0.012), M(1.05 + i * 0.12, ty + 0.01, cz + 0.12), 0xf3f0e8);
  base.add('metal', rbox(0.16, 0.08, 0.12, 0.01, 1), M(1.8, ty + 0.04, cz - 0.15), 0x6b7c86);
  // stool for owner
  base.add('wood', cyl(0.11, 0.11, 0.04, 10), M(0.35, 0.3, 0.25), wood);
  for (let i = 0; i < 3; i++) base.add('wood', cyl(0.015, 0.015, 0.3, 5), M(0.35 + Math.cos(i * 2.1) * 0.07, 0.15, 0.25 + Math.sin(i * 2.1) * 0.07), woodD);
  const lights: THREE.Vector3[] = [new THREE.Vector3(1, 1.4, 1)];
  const smoke = [new THREE.Vector3(1.45, ty + 0.25, cz - 0.08)];
  group.add(base.build());
  let sign: THREE.Object3D | null = null;
  if (lv >= 2) {
    // striped canopy
    const c: Ctx = { W: 2.1, D: -0.2, H: 1.5, type: 'stall', level: lv, pal, style: 'wood', seed: 1 };
    const aw = awning(c, 2.1, -0.05, 1.62, 1.25, 0.1);
    aw.position.z = cz - 0.62;
    front.add(aw);
    const sb = signBoard({ ...c, D: 0 }, '小林小摊', 1.0, 0.26, lv >= 3);
    sb.position.set(1, 1.72, cz + 0.62);
    front.add(sb);
    sign = sb;
    const ex = new Builder();
    // hanging lanterns
    for (const s of [-1, 1]) {
      ex.add('metal', cyl(0.005, 0.005, 0.15, 4), M(1 + s * 0.8, 1.45, cz + 0.55), 0x333333);
      ex.add('glow', lathe([[0, 0], [0.06, 0.02], [0.075, 0.09], [0.06, 0.16], [0, 0.18]], 10), M(1 + s * 0.8, 1.28, cz + 0.55), 0xe04a3a);
      lights.push(new THREE.Vector3(1 + s * 0.8, 1.3, cz + 0.8));
    }
    // menu board on a little easel
    ex.add('wood', rbox(0.32, 0.4, 0.03, 0.01, 1), M(1.95, 0.32, cz + 0.85, -0.4, -0.18), 0x6b4a32);
    ex.add('dark', rbox(0.26, 0.3, 0.035, 0.004, 1), M(1.95, 0.34, cz + 0.856, -0.4, -0.18), 0x2d3a35);
    if (lv >= 3) {
      // shelf with jars, potted plants, string lights, side stools
      ex.add('wood', rbox(0.9, 0.04, 0.2, 0.01, 1), M(1, 1.05, cz - 0.4), woodD);
      for (let i = 0; i < 5; i++) ex.add('glass', cyl(0.05, 0.05, 0.12, 10), M(0.65 + i * 0.18, 1.13, cz - 0.4), 0xe8d49a);
      for (const s of [-1, 1]) {
        ex.add('ceramic', lathe([[0, 0], [0.1, 0], [0.12, 0.18], [0.11, 0.19]], 10), M(1 + s * 1.12, 0, cz + 0.45), 0xc0643f);
        ex.add('foliage', blob(0.16, 1, 0.3, 8 + s), M(1 + s * 1.12, 0.33, cz + 0.45), 0x5f8f4a);
      }
      const n = 12;
      for (let i = 0; i <= n; i++) { const t = i / n; ex.add('glow', sphere(0.022, 6, 4), M(-0.05 + t * 2.1, 1.55 - Math.sin(t * Math.PI) * 0.1, cz + 0.68), [0xffe2a0, 0xffc0a0, 0xfff6d0][i % 3]); }
    }
    front.add(ex.build());
  } else {
    const ex = new Builder();
    // small paper lantern on a pole
    ex.add('wood', cyl(0.02, 0.02, 1.2, 6), M(1.85, 0.6, cz - 0.25), woodD);
    ex.add('glow', lathe([[0, 0], [0.06, 0.02], [0.07, 0.08], [0.06, 0.14], [0, 0.16]], 10), M(1.85, 1.12, cz - 0.25), 0xf2e4c0);
    front.add(ex.build());
    lights.push(new THREE.Vector3(1.85, 1.1, cz));
  }
  group.add(front);
  group.add(top);
  return { group, sides: [], front, top, door: null, sign, smoke, lights, cut: [0, 0, 0, 0], topFade: 0, key: '', interiorLight: new THREE.Vector3(1, 1.2, 1) };
}

// ------------------------------------------------------------------ main
export function buildBuilding(b: Building): BuildingView {
  if (b.type === 'stall') return buildStall(b);
  const def = SHOPS[b.type];
  const c: Ctx = { W: b.w, D: b.d, H: WALL_H, type: b.type, level: b.level, pal: def.palette, style: def.style, seed: b.id };
  const group = new THREE.Group();
  // floor
  const fb = new Builder();
  const floorFam = b.type === 'cafe' ? 'checker' : b.type === 'restaurant' || b.type === 'florist' ? 'tile' : 'floor';
  fb.add(floorFam as any, rbox(c.W - 0.05, 0.04, c.D - 0.05, 0.01, 1), M(c.W / 2, 0.0, c.D / 2), b.type === 'grocery' ? 0xe8e2d8 : 0xffffff);
  // stone plinth skirt
  for (const [x, z, w, d] of [[c.W / 2, c.D + 0.02, c.W + 0.12, 0.1], [c.W / 2, -0.02, c.W + 0.12, 0.1], [-0.02, c.D / 2, 0.1, c.D], [c.W + 0.02, c.D / 2, 0.1, c.D]] as const) fb.add('stone', rbox(w, 0.1, d, 0.02, 1), M(x, 0.05, z), 0xa89f92);
  group.add(fb.build({ cast: false }));
  // walls
  const sides: THREE.Group[] = [];
  let doorOp: Opening | null = null;
  for (let s = 0; s < 4; s++) {
    const { b: wb, door } = sideGeom(c, s, 0, WALL_H, false);
    if (door) doorOp = door;
    if (s === 0 || s === 1) {
      // corners attached to front & right sides
    }
    const g = wb.build();
    g.userData.side = s;
    sides.push(g);
    group.add(g);
  }
  const cb = new Builder(); addCorners(cb, c, WALL_H); const corners = cb.build(); group.add(corners);
  sides[0].add(corners); // corners hide with the front wall
  const stub = stubGeom(c).build();
  group.add(stub);
  // door leaf
  let door: THREE.Object3D | null = null;
  if (doorOp) {
    const dl = doorLeaf(c, (doorOp.u1 - doorOp.u0) / 2 - 0.01, doorOp.y1 - 0.02);
    const dl2 = doorLeaf(c, (doorOp.u1 - doorOp.u0) / 2 - 0.01, doorOp.y1 - 0.02);
    const pivotL = new THREE.Group(); pivotL.position.set(doorOp.u0 + 0.005, 0.01, c.D - T / 2); pivotL.add(dl);
    const pivotR = new THREE.Group(); pivotR.position.set(doorOp.u1 - 0.005, 0.01, c.D - T / 2); dl2.scale.x = -1; pivotR.add(dl2);
    const d = new THREE.Group(); d.add(pivotL, pivotR); d.userData.leaves = [pivotL, pivotR];
    sides[0].add(d);
    door = d;
  }
  // front extras: awning, signs, lamps, props
  const front = new THREE.Group();
  const fx = new Builder();
  const lights: THREE.Vector3[] = [];
  let sign: THREE.Object3D | null = null;
  if (b.level >= 2) {
    const aw = awning(c, c.W - 0.4, 0.2, WALL_H - 0.2, 0.62, 0.3);
    front.add(aw);
    addWallLamps(c, fx, lights);
    const bs = bladeSign(c);
    bs.position.set(c.W - 0.08, WALL_H - 0.35, c.D + 0.05);
    bs.rotation.y = -Math.PI / 2;
    bs.position.x = c.W + 0.02; bs.position.z = c.D - 0.1;
    bs.rotation.y = 0;
    // blade sign sticks out from the front wall corner toward the street
    bs.rotation.y = -Math.PI / 2; bs.position.set(c.W - 0.25, WALL_H - 0.28, c.D + 0.02);
    front.add(bs);
    front.userData.blade = bs;
  } else {
    lights.push(new THREE.Vector3(c.W / 2, 1.0, c.D + 0.4));
    // tiny entrance canopy
    fx.add('wood', rbox(1.3, 0.05, 0.4, 0.015, 1), M(c.W / 2, 1.42, c.D + 0.18), hex(c.pal.trim));
    for (const s of [-1, 1]) fx.add('wood', rbox(0.04, 0.04, 0.42, 0.01, 1), M(c.W / 2 + s * 0.55, 1.36, c.D + 0.18, 0, 0.6), hex(c.pal.trim));
  }
  const signW = Math.min(c.W - 1.2, b.level >= 2 ? 3.0 : 2.2), signH = b.level >= 2 ? 0.36 : 0.3;
  const sb = signBoard(c, b.name.replace(/ \d+号店$/, ''), signW, signH, b.level >= 3);
  sb.position.set(c.W / 2, b.level >= 2 ? WALL_H + 0.05 : 1.55, c.D + (b.level >= 2 ? 0.1 : 0.08));
  front.add(sb);
  sign = sb;
  if (b.level >= 3) stringLights(c, fx, WALL_H - 0.25);
  exteriorExtras(c, fx);
  if (!fx.isEmpty()) front.add(fx.build());
  group.add(front);
  // roof / upper floor
  const top = new THREE.Group();
  let roofY = WALL_H;
  if (b.level >= 3) {
    const ub = upperFloor(c, WALL_H);
    top.add(ub.build());
    roofY = WALL_H + UPPER_H;
    lights.push(new THREE.Vector3(c.W / 2, WALL_H + 0.6, c.D + 0.4));
  } else {
    // ceiling slab edge
    const eb = new Builder();
    eb.add('wood', rbox(c.W + 0.08, 0.06, c.D + 0.08, 0.015, 1), M(c.W / 2, WALL_H + 0.03, c.D / 2), shadeColor(c.pal.trim, 1.05));
    top.add(eb.build());
  }
  const roofKind = b.type === 'restaurant' ? 'flat' : b.type === 'florist' ? 'glass' : b.type === 'bakery' ? 'gableSide' : 'gable';
  const { b: rb, chimney } = roofGeom(c, roofY + 0.05, roofKind as any);
  top.add(rb.build());
  // pendant lamps inside (visible through windows) – part of the top so they vanish with the roof
  const pl = new Builder();
  for (let i = 0; i < 2; i++) {
    const x = c.W * (i === 0 ? 0.33 : 0.67), z = c.D * 0.55;
    pl.add('metal', cyl(0.004, 0.004, 0.45, 4), M(x, WALL_H - 0.22, z), 0x222222);
    pl.add('metal', lathe([[0, 0.12], [0.03, 0.12], [0.12, 0.0], [0.13, -0.01], [0, -0.01]], 12), M(x, WALL_H - 0.55, z), hex(c.pal.accent));
    pl.add('glow', sphere(0.04, 8, 6), M(x, WALL_H - 0.57, z), 0xfff0c8);
  }
  top.add(pl.build({ cast: false }));
  group.add(top);
  return {
    group, sides, front, top, door, sign, smoke: chimney, lights, cut: [0, 0, 0, 0], topFade: 0, key: '',
    interiorLight: new THREE.Vector3(c.W / 2, 1.3, c.D / 2),
  };
}

// ------------------------------------------------------------------ construction site
export function buildConstruction(b: Building, progress: number): THREE.Group {
  const g = new THREE.Group();
  const W = b.w, D = b.d;
  const bl = new Builder();
  // foundation & rising walls
  bl.add('stone', rbox(W, 0.12, D, 0.02, 1), M(W / 2, 0.06, D / 2), 0xb0a798);
  const h = 0.2 + progress * 1.4;
  const wcol = SHOPS[b.type].palette.wall;
  for (const [x, z, w, d] of [[W / 2, 0.06, W, 0.12], [W / 2, D - 0.06, W, 0.12], [0.06, D / 2, 0.12, D], [W - 0.06, D / 2, 0.12, D]] as const) bl.add('brick', rbox(w, h, d, 0.01, 1), M(x, 0.12 + h / 2, z), wcol);
  // scaffold
  const poleCol = 0x9a7550;
  for (let x = -0.2; x <= W + 0.25; x += Math.max(0.9, (W + 0.4) / 5)) for (const z of [-0.25, D + 0.25]) bl.add('wood', cyl(0.025, 0.025, 2.1, 5), M(x, 1.05, z), poleCol);
  for (const y of [0.7, 1.4, 2.0]) for (const z of [-0.25, D + 0.25]) bl.add('wood', rbox(W + 0.5, 0.04, 0.22, 0.01, 1), M(W / 2, y, z), 0xc49a6a);
  // material piles
  for (let i = 0; i < 4; i++) bl.add('wood', rbox(0.9, 0.06, 0.18, 0.01, 1), M(W + 0.5, 0.03 + i * 0.065, D * 0.5, 0.1 * i), 0xd8b07a);
  bl.add('brick', rbox(0.5, 0.3, 0.4, 0.01, 1), M(-0.55, 0.15, D * 0.4), 0xb5654a);
  // safety cones & sign
  for (const s of [-1, 1]) { bl.add('plain', cyl(0.01, 0.07, 0.22, 10), M(W / 2 + s * 1.1, 0.11, D + 0.6), 0xff7f2a); bl.add('plain', cyl(0.045, 0.06, 0.04, 10), M(W / 2 + s * 1.1, 0.1, D + 0.6), 0xffffff); }
  bl.add('plain', rbox(0.6, 0.4, 0.03, 0.01, 1), M(W / 2, 0.5, D + 0.6), 0xf2c14e);
  bl.add('wood', cyl(0.02, 0.02, 0.35, 5), M(W / 2, 0.17, D + 0.6), 0x6b4a32);
  g.add(bl.build());
  return g;
}

export function stallSignName(name: string) { return name; }
void GLOBAL; void mats;
