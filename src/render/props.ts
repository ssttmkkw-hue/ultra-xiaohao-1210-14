// Outdoor props players can place: benches, lamps, trees, parasols, fountain...
import * as THREE from 'three';
import { Builder, M, rbox, cyl, lathe, sphere, blob, extrude } from './kit';
import { stripeTex } from './textures';
import { PROPS } from '../sim/defs';

export interface PropView { group: THREE.Group; light: THREE.Vector3 | null; water: THREE.Mesh | null; spray: THREE.Vector3 | null; key: string; anim: THREE.Object3D | null }

const IRON = 0x2b3130, WOOD = 0xa8774c, WOOD_D = 0x6e4a30;

function bench(b: Builder) {
  // seat toward +z, backrest at -z; footprint 1.5 x 0.5
  for (let i = 0; i < 4; i++) b.add('wood', rbox(1.36, 0.03, 0.07, 0.01, 1), M(0, 0.2, 0.0 + i * 0.075 - 0.04), WOOD);
  for (let i = 0; i < 3; i++) b.add('wood', rbox(1.36, 0.06, 0.025, 0.01, 1), M(0, 0.3 + i * 0.08, -0.12, 0, -0.18), WOOD);
  for (const s of [-1, 1]) {
    b.add('metal', extrude([[-0.14, 0], [0.18, 0], [0.16, 0.2], [-0.1, 0.2], [-0.16, 0.5], [-0.19, 0.5]], 0.04, 0.008), M(s * 0.6, 0, 0.02, Math.PI / 2), IRON);
    b.add('metal', rbox(0.04, 0.03, 0.3, 0.01, 1), M(s * 0.6, 0.27, 0.06), IRON);
  }
}
function streetLamp(b: Builder, h = 1.55) {
  b.add('metal', cyl(0.08, 0.1, 0.1, 10), M(0, 0.05, 0), IRON);
  b.add('metal', lathe([[0.05, 0], [0.04, 0.2], [0.03, 0.25], [0.028, h - 0.1]], 10), M(0, 0.1, 0), IRON);
  b.add('metal', rbox(0.2, 0.02, 0.02, 0.005, 1), M(0, h - 0.05, 0), IRON);
  // lantern
  b.add('metal', lathe([[0.0, 0.0], [0.07, 0.0], [0.09, 0.03], [0.09, 0.05]], 6), M(0, h - 0.03, 0), IRON);
  b.add('glow', lathe([[0.075, 0.0], [0.09, 0.2], [0.0, 0.2]], 6), M(0, h + 0.02, 0), 0xfff2cc);
  b.add('metal', lathe([[0.11, 0.0], [0.06, 0.08], [0.0, 0.14]], 6), M(0, h + 0.22, 0), IRON);
  b.add('metal', sphere(0.02, 6, 4), M(0, h + 0.37, 0), IRON);
}
function tree(b: Builder, seed: number) {
  b.add('stone', rbox(0.9, 0.06, 0.9, 0.02, 1), M(0, 0.03, 0), 0x9a9286);
  b.add('plain', cyl(0.38, 0.38, 0.02, 16), M(0, 0.065, 0), 0x5a4232);
  b.add('wood', lathe([[0.11, 0], [0.08, 0.3], [0.07, 0.9], [0.05, 1.2]], 8), M(0, 0.05, 0), 0x6a4a34);
  for (const [a, l] of [[0.6, 0.5], [2.4, 0.45], [4.3, 0.4]]) b.add('wood', cyl(0.025, 0.04, l, 6), M(Math.cos(a) * 0.12, 1.0, Math.sin(a) * 0.12, a, 0, 0.7), 0x6a4a34);
  const cols = [0x4f7d34, 0x5d8c3c, 0x6b9a44, 0x45722f];
  const r = 0.62;
  const pts: [number, number, number, number][] = [[0, 1.55, 0, r], [0.35, 1.35, 0.15, r * 0.75], [-0.35, 1.4, -0.1, r * 0.75], [0.05, 1.95, -0.05, r * 0.65], [-0.15, 1.3, 0.35, r * 0.6], [0.2, 1.4, -0.35, r * 0.6]];
  pts.forEach(([x, y, z, rr], i) => b.add('foliage', blob(rr, 1, 0.28, seed * 7 + i), M(x, y, z), cols[(i + seed) % cols.length]));
}
function planter(b: Builder, seed: number) {
  b.add('wood', rbox(0.94, 0.28, 0.42, 0.02, 1), M(0, 0.14, 0), 0x8a6040);
  for (let i = 0; i < 6; i++) b.add('wood', rbox(0.02, 0.26, 0.01, 0.005, 1), M(-0.4 + i * 0.16, 0.14, 0.212), 0x6a4630);
  b.add('plain', rbox(0.88, 0.04, 0.36, 0.01, 1), M(0, 0.27, 0), 0x4a3426);
  const cols = [0xe85d75, 0xf2c14e, 0xffffff, 0xb57edc, 0xff8a5a];
  for (let i = 0; i < 7; i++) {
    const x = -0.36 + i * 0.12;
    b.add('foliage', blob(0.09, 0, 0.3, seed + i), M(x, 0.33, (i % 2) * 0.08 - 0.04), 0x4f8a3a);
    for (let k = 0; k < 3; k++) b.add('plain', sphere(0.028, 6, 4), M(x + Math.cos(k * 2.1 + i) * 0.05, 0.4 + k * 0.012, Math.sin(k * 2.1 + i) * 0.05), cols[(i + k + seed) % cols.length]);
  }
}
function bin(b: Builder) {
  b.add('metal', lathe([[0.0, 0.0], [0.14, 0.0], [0.15, 0.42], [0.16, 0.44], [0.0, 0.44]], 14), M(0, 0.02, 0), 0x3a5a4a);
  for (let i = 0; i < 8; i++) b.add('metal', rbox(0.015, 0.38, 0.01, 0.004, 1), M(Math.cos(i * 0.785) * 0.148, 0.23, Math.sin(i * 0.785) * 0.148, -i * 0.785 + Math.PI / 2), 0x2c473a);
  b.add('metal', lathe([[0.0, 0.08], [0.15, 0.04], [0.17, 0.0]], 14), M(0, 0.46, 0), 0x2c473a);
}
function flowerbed(b: Builder, seed: number) {
  b.add('stone', lathe([[0, 0], [0.7, 0], [0.72, 0.18], [0.66, 0.22], [0, 0.2]], 8), M(0, 0, 0, Math.PI / 8, 0, 0, 1.02, 1, 1.02), 0xbcb2a0);
  b.add('plain', cyl(0.62, 0.62, 0.04, 16), M(0, 0.2, 0), 0x4a3426);
  const cols = [0xe85d75, 0xf2c14e, 0xffffff, 0xb57edc, 0xff8a5a, 0xf49ab0];
  for (let i = 0; i < 30; i++) {
    const a = i * 2.399, r = Math.sqrt(i / 30) * 0.55;
    b.add('foliage', blob(0.08, 0, 0.3, seed + i), M(Math.cos(a) * r, 0.25, Math.sin(a) * r), 0x4a8238);
    b.add('plain', sphere(0.03, 6, 4), M(Math.cos(a) * r, 0.32 + (i % 3) * 0.02, Math.sin(a) * r), cols[Math.floor(i / 5 + seed) % cols.length]);
  }
  b.add('foliage', blob(0.2, 1, 0.3, seed), M(0, 0.42, 0, 0, 0, 0, 1, 1.4, 1), 0x3f7a35);
}
function bikerack(b: Builder) {
  for (let i = 0; i < 3; i++) b.add('metal', new THREE.TorusGeometry(0.16, 0.012, 6, 12, Math.PI), M(-0.32 + i * 0.32, 0.04, 0), 0x8a9396);
  // a bicycle
  const x = 0.0;
  for (const s of [-1, 1]) b.add('dark', new THREE.TorusGeometry(0.13, 0.012, 6, 16), M(x + s * 0.2, 0.15, 0.12, 0), 0x222222);
  b.add('plain', cyl(0.012, 0.012, 0.42, 5), M(x, 0.22, 0.12, 0, 0, Math.PI / 2 - 0.2), 0x3a7ab8);
  b.add('plain', cyl(0.012, 0.012, 0.25, 5), M(x - 0.05, 0.2, 0.12, 0, 0, 0.6), 0x3a7ab8);
  b.add('dark', rbox(0.1, 0.02, 0.05, 0.01, 1), M(x - 0.12, 0.33, 0.12), 0x5a3a2a);
  b.add('metal', rbox(0.02, 0.02, 0.18, 0.005, 1), M(x + 0.17, 0.35, 0.12), 0x8a9396);
}
function stringPole(b: Builder) {
  b.add('wood', cyl(0.035, 0.045, 1.9, 8), M(0, 0.95, 0), 0x6e4a30);
  b.add('metal', rbox(0.06, 0.06, 0.06, 0.01, 1), M(0, 1.9, 0), IRON);
}
function musician(b: Builder) {
  b.add('wood', rbox(0.9, 0.12, 0.9, 0.03, 1), M(0, 0.06, 0), 0x8a6040);
  b.add('cloth', cyl(0.35, 0.35, 0.01, 18), M(0, 0.125, 0), 0x7a2430);
  b.add('wood', rbox(0.24, 0.24, 0.24, 0.02, 1), M(-0.15, 0.25, -0.1), 0xa8774c); // stool box
  b.add('metal', cyl(0.12, 0.1, 0.12, 12, true), M(0.25, 0.19, 0.25), 0x8a6a3a); // hat / tip tin
  b.add('metal', cyl(0.008, 0.008, 0.7, 4), M(0.3, 0.48, -0.3), IRON);
  b.add('plain', rbox(0.2, 0.15, 0.01, 0.005, 1), M(0.3, 0.85, -0.3, 0, -0.4), 0xf4ead2);
}

function parasol(): { b: Builder; canopy: THREE.Mesh } {
  const b = new Builder();
  b.add('wood', cyl(0.36, 0.36, 0.03, 18), M(0, 0.32, 0), 0xe9dcc4);
  b.add('metal', cyl(0.02, 0.02, 0.3, 6), M(0, 0.16, 0), IRON);
  b.add('metal', cyl(0.12, 0.14, 0.02, 10), M(0, 0.01, 0), IRON);
  b.add('wood', cyl(0.018, 0.018, 1.5, 6), M(0, 0.75, 0), 0xe8e0d0);
  const chair = (x: number, z: number, ry: number) => {
    b.add('wood', rbox(0.2, 0.03, 0.2, 0.01, 1), M(x, 0.17, z, ry), 0xc9a06a);
    const bx = x - Math.sin(ry) * 0.1, bz = z - Math.cos(ry) * 0.1;
    b.add('wood', rbox(0.2, 0.18, 0.025, 0.01, 1), M(bx, 0.3, bz, ry, -0.1), 0xc9a06a);
    for (const [lx, lz] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) b.add('metal', cyl(0.008, 0.008, 0.17, 4), M(x + lx, 0.085, z + lz), IRON);
  };
  chair(0, -0.5, 0); chair(0, 0.5, Math.PI); chair(-0.5, 0, Math.PI / 2); chair(0.5, 0, -Math.PI / 2);
  const tex = stripeTex('#f6efe2', '#d9534f', 12);
  const cg = new THREE.ConeGeometry(0.95, 0.32, 12, 1, true);
  const canopy = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, side: THREE.DoubleSide }));
  canopy.position.y = 1.5;
  canopy.castShadow = true;
  canopy.userData.own = true;
  return { b, canopy };
}

function fountain(): { b: Builder; water: THREE.Mesh } {
  const b = new Builder();
  b.add('stone', lathe([[0, 0], [1.2, 0], [1.22, 0.28], [1.1, 0.34], [1.0, 0.3], [0, 0.12]], 24), M(0, 0, 0), 0xc4baa8);
  b.add('stone', lathe([[0.18, 0], [0.12, 0.4], [0.1, 0.7], [0.16, 0.75]], 16), M(0, 0.12, 0), 0xcfc5b4);
  b.add('stone', lathe([[0, 0], [0.48, 0.0], [0.5, 0.08], [0.42, 0.1], [0, 0.04]], 20), M(0, 0.86, 0), 0xcfc5b4);
  b.add('stone', lathe([[0.06, 0], [0.04, 0.25], [0.08, 0.3], [0.0, 0.38]], 12), M(0, 0.92, 0), 0xd8cfbf);
  for (let i = 0; i < 8; i++) b.add('stone', rbox(0.3, 0.05, 0.12, 0.02, 1), M(Math.cos(i * 0.785) * 1.12, 0.33, Math.sin(i * 0.785) * 1.12, -i * 0.785), 0xd8cfbf);
  const wm = new THREE.MeshStandardMaterial({ color: 0x6aa6b0, roughness: 0.12, transparent: true, opacity: 0.82 });
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.02, 28), wm);
  water.rotation.x = -Math.PI / 2; water.position.y = 0.27;
  return { b, water };
}

export function buildProp(def: string, seed: number): PropView {
  const group = new THREE.Group();
  const b = new Builder();
  let light: THREE.Vector3 | null = null, water: THREE.Mesh | null = null, spray: THREE.Vector3 | null = null, anim: THREE.Object3D | null = null;
  switch (def) {
    case 'bench': bench(b); break;
    case 'lamp': streetLamp(b); light = new THREE.Vector3(0, 1.62, 0); break;
    case 'tree': tree(b, seed); break;
    case 'planter': planter(b, seed); break;
    case 'bin': bin(b); break;
    case 'flowerbed': flowerbed(b, seed); break;
    case 'bikerack': bikerack(b); break;
    case 'stringlights': stringPole(b); light = new THREE.Vector3(0, 1.85, 0); break;
    case 'musician': musician(b); spray = new THREE.Vector3(0, 0.9, 0); break;
    case 'parasol': { const p = parasol(); group.add(p.b.build()); group.add(p.canopy); anim = p.canopy; break; }
    case 'fountain': { const f = fountain(); group.add(f.b.build()); group.add(f.water); water = f.water; spray = new THREE.Vector3(0, 1.3, 0); break; }
  }
  if (!b.isEmpty()) group.add(b.build());
  void PROPS;
  return { group, light, water, spray, key: def, anim };
}

/** catenary string lights between two points (world) */
export function stringLightGeo(a: THREE.Vector3, c: THREE.Vector3, sag = 0.25): { wire: THREE.BufferGeometry; bulbs: THREE.Vector3[] } {
  const pts: THREE.Vector3[] = [];
  const bulbs: THREE.Vector3[] = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(c, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    pts.push(p);
    if (i > 0 && i < n) bulbs.push(p.clone().add(new THREE.Vector3(0, -0.04, 0)));
  }
  const wire = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.006, 3, false);
  return { wire, bulbs };
}
