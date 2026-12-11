// Furniture & product models. Displays show their real stock; tables show real dishes.
import * as THREE from 'three';
import { Builder, M, rbox, cyl, lathe, sphere, blob, extrude, mats } from './kit';
import { FURN, PRODUCTS, type ShopType } from '../sim/defs';
import type { Building, Furniture } from '../sim/building';
import { fdef } from '../sim/building';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WOOD = 0xb98a5e, WOOD_D = 0x6e4a30, WOOD_L = 0xd9b48a;

// ------------------------------------------------------------------ products
const prodCache = new Map<string, THREE.BufferGeometry>();
function colored(g: THREE.BufferGeometry, m: THREE.Matrix4, col: number): THREE.BufferGeometry {
  let x = g.index ? g.toNonIndexed() : g.clone();
  x.applyMatrix4(m);
  const c = new THREE.Color(col);
  const n = x.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  x.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') x.deleteAttribute(k);
  return x;
}
/** small product model, origin at its base centre, ~0.1 units big */
export function productGeo(pid: string): THREE.BufferGeometry {
  let g = prodCache.get(pid);
  if (g) return g;
  const P: THREE.BufferGeometry[] = [];
  const add = (geo: THREE.BufferGeometry, m: THREE.Matrix4, col: number) => P.push(colored(geo, m, col));
  const cup = (col: number, lid: number, h = 0.09) => {
    add(lathe([[0, 0], [0.028, 0], [0.036, h], [0.0, h]], 10), M(), col);
    add(cyl(0.038, 0.038, 0.01, 10), M(0, h, 0), lid);
  };
  switch (pid) {
    case 'lemonade': cup(0xf7e27a, 0xf2f2f2); add(cyl(0.004, 0.004, 0.06, 4), M(0.01, 0.12, 0, 0, 0, 0.3), 0xe04a3a); break;
    case 'gingertea': cup(0xc8743a, 0xf0e6d8); break;
    case 'icedtea': cup(0xd98a3a, 0xffffff); break;
    case 'onigiri':
      add(extrude([[-0.045, 0], [0.045, 0], [0, 0.075]], 0.035, 0.012), M(0, 0.008, 0), 0xf7f3ea);
      add(rbox(0.05, 0.03, 0.05, 0.004, 1), M(0, 0.018, 0), 0x2f3a2a);
      break;
    case 'americano': case 'latte': case 'cocoa':
      add(cyl(0.05, 0.05, 0.008, 12), M(0, 0.004, 0), 0xf5f2ea);
      add(lathe([[0, 0], [0.026, 0], [0.034, 0.05], [0, 0.05]], 10), M(0, 0.008, 0), 0xf5f2ea);
      add(cyl(0.031, 0.031, 0.004, 10), M(0, 0.055, 0), pid === 'latte' ? 0xd9b58c : 0x3a2418);
      break;
    case 'cheesecake':
      add(extrude([[0, 0], [0.07, -0.03], [0.07, 0.03]], 0.04, 0.006), M(-0.03, 0.02, 0, 0, Math.PI / 2), 0xf6e3a8);
      add(cyl(0.05, 0.05, 0.006, 12), M(0, 0.003, 0), 0xf5f2ea);
      break;
    case 'toast': add(rbox(0.11, 0.06, 0.06, 0.02, 2), M(0, 0.03, 0), 0xd99a4e); add(sphere(0.034, 8, 6), M(-0.025, 0.06, 0, 0, 0, 0, 1, 0.6, 1.6), 0xb8742e); add(sphere(0.034, 8, 6), M(0.025, 0.06, 0, 0, 0, 0, 1, 0.6, 1.6), 0xb8742e); break;
    case 'croissant': add(new THREE.TorusGeometry(0.035, 0.018, 6, 10, Math.PI * 1.2), M(0, 0.018, 0, 0, -Math.PI / 2, 0.9), 0xd48a3a); break;
    case 'creambun': add(sphere(0.04, 10, 8), M(0, 0.02, 0, 0, 0, 0, 1, 0.65, 1), 0xe0a85a); add(sphere(0.02, 6, 4), M(0, 0.045, 0), 0xfaf3e3); break;
    case 'tart':
      add(lathe([[0, 0], [0.04, 0], [0.045, 0.025], [0.04, 0.028], [0, 0.028]], 12), M(), 0xd9a25a);
      for (let i = 0; i < 4; i++) add(sphere(0.012, 6, 4), M(Math.cos(i * 1.6) * 0.02, 0.03, Math.sin(i * 1.6) * 0.02), [0xd9304a, 0x6a3fa0, 0xf2b23a, 0x7fae3d][i]);
      break;
    case 'friedrice': case 'vegsoup': case 'beefstew': case 'setmeal': {
      const bowl = pid === 'vegsoup' || pid === 'beefstew';
      if (bowl) { add(lathe([[0, 0], [0.03, 0], [0.05, 0.04], [0.047, 0.042], [0, 0.03]], 12), M(), 0xf4efe6); add(cyl(0.044, 0.044, 0.004, 12), M(0, 0.036, 0), pid === 'vegsoup' ? 0x8bb04a : 0xb8452e); }
      else {
        add(cyl(0.065, 0.06, 0.01, 14), M(0, 0.005, 0), 0xf4efe6);
        add(sphere(0.04, 10, 6), M(0, 0.012, 0, 0, 0, 0, 1, 0.5, 1), pid === 'setmeal' ? 0xf2efe6 : 0xf2c65a);
        if (pid === 'setmeal') { add(rbox(0.04, 0.02, 0.03, 0.006, 1), M(0.03, 0.02, 0.02), 0x8a3b28); add(sphere(0.015, 6, 4), M(-0.03, 0.02, 0.02), 0x5f9a3a); }
        else for (let i = 0; i < 3; i++) add(sphere(0.008, 4, 3), M(Math.cos(i * 2) * 0.02, 0.03, Math.sin(i * 2) * 0.02), 0x5f9a3a);
      }
      break;
    }
    case 'g_snack': add(rbox(0.06, 0.08, 0.025, 0.006, 1), M(0, 0.04, 0), 0xe24a3b); add(rbox(0.04, 0.02, 0.027, 0.003, 1), M(0, 0.05, 0), 0xf2d43a); break;
    case 'g_goods': add(lathe([[0, 0], [0.022, 0], [0.022, 0.07], [0.01, 0.09], [0, 0.09]], 8), M(), 0x5aa6d0); add(cyl(0.008, 0.008, 0.015, 6), M(0, 0.095, 0), 0xffffff); break;
    case 'g_fruit': add(sphere(0.03, 8, 6), M(-0.02, 0.03, 0), 0xd94b3b); add(sphere(0.03, 8, 6), M(0.025, 0.03, 0.01), 0xe05a3a); add(sphere(0.028, 8, 6), M(0, 0.03, -0.025), 0xf2b23a); break;
    case 'g_milk': add(rbox(0.04, 0.08, 0.04, 0.004, 1), M(0, 0.04, 0), 0xf8f8f4); add(extrude([[-0.02, 0], [0.02, 0], [0, 0.02]], 0.04, 0), M(0, 0.08, 0), 0x5aa6d0); break;
    case 'posy': case 'bouquet': {
      const big = pid === 'bouquet';
      add(lathe([[0, 0], [big ? 0.05 : 0.035, big ? 0.12 : 0.09], [0, big ? 0.12 : 0.09]], 8), M(), big ? 0xf4e6d4 : 0xe8d4c0);
      const n = big ? 7 : 4;
      for (let i = 0; i < n; i++) add(sphere(big ? 0.026 : 0.022, 6, 4), M(Math.cos(i * 2.4) * 0.03, (big ? 0.13 : 0.1) + (i % 2) * 0.015, Math.sin(i * 2.4) * 0.03), [0xe85d75, 0xff8fa3, 0xffffff, 0xf2c14e, 0xb57edc][i % 5]);
      add(sphere(0.03, 6, 4), M(0, big ? 0.115 : 0.09, 0, 0, 0, 0, 1.4, 0.5, 1.4), 0x5f8f4a);
      break;
    }
    case 'potted': add(lathe([[0, 0], [0.03, 0], [0.04, 0.05], [0.042, 0.055], [0, 0.05]], 10), M(), 0xc0643f); add(blob(0.04, 0, 0.3, 4), M(0, 0.08, 0), 0x4f8a3a); break;
    case 'cup': add(lathe([[0, 0], [0.026, 0], [0.034, 0.05], [0, 0.05]], 10), M(0, 0.0, 0), 0xf5f2ea); break;
    case 'dirty': add(cyl(0.06, 0.055, 0.008, 12), M(0, 0.004, 0), 0xe9e4d8); add(sphere(0.012, 4, 3), M(0.015, 0.01, 0), 0xb89060); add(rbox(0.008, 0.004, 0.07, 0.002, 1), M(-0.03, 0.01, 0, 0.4), 0xb0b0b0); break;
    default: add(rbox(0.06, 0.06, 0.06, 0.01, 1), M(0, 0.03, 0), 0xc8a070);
  }
  g = mergeGeometries(P, false)!;
  g.computeVertexNormals();
  prodCache.set(pid, g);
  return g;
}

let _prodMat: THREE.MeshStandardMaterial | null = null;
export function prodMat() {
  if (!_prodMat) _prodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  return _prodMat;
}

// ------------------------------------------------------------------ chairs & tables
function chair(b: Builder, x: number, z: number, face: number, col = WOOD) {
  // face: direction the sitter looks (0 +z,1 +x,2 -z,3 -x)
  const ry = [0, Math.PI / 2, Math.PI, -Math.PI / 2][face];
  const m = (lx: number, ly: number, lz: number) => { const v = new THREE.Vector3(lx, ly, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry); return [x + v.x, ly, z + v.z] as const; };
  const seat = m(0, 0.16, 0);
  b.add('wood', rbox(0.2, 0.03, 0.2, 0.01, 1), M(seat[0], seat[1], seat[2], ry), col);
  for (const [lx, lz] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) { const p = m(lx, 0.08, lz); b.add('wood', cyl(0.011, 0.009, 0.16, 5), M(p[0], p[1], p[2]), WOOD_D); }
  const back = m(0, 0.3, -0.095);
  b.add('wood', rbox(0.2, 0.2, 0.025, 0.01, 1), M(back[0], back[1], back[2], ry), col);
  for (const lx of [-0.06, 0, 0.06]) { const p = m(lx, 0.28, -0.093); b.add('dark', rbox(0.012, 0.12, 0.028, 0.004, 1), M(p[0], p[1], p[2], ry), 0x000000); }
}
function roundTable(b: Builder, x: number, z: number, r: number, cloth = 0) {
  b.add('wood', cyl(r, r, 0.03, 18), M(x, 0.3, z), cloth || WOOD_L);
  if (cloth) b.add('cloth', cyl(r + 0.01, r + 0.05, 0.08, 18, true), M(x, 0.27, z), cloth);
  b.add('metal', cyl(0.02, 0.02, 0.28, 6), M(x, 0.15, z), 0x3a3a3a);
  b.add('metal', cyl(0.1, 0.11, 0.02, 10), M(x, 0.01, z), 0x3a3a3a);
}

// ------------------------------------------------------------------ furniture builder
export interface FurnView {
  group: THREE.Group;
  displays: { pid: string; mesh: THREE.InstancedMesh; slots: THREE.Matrix4[] }[];
  dishes: (THREE.Mesh | null)[];
  dishPid: (string | null)[];
  glow: THREE.Mesh | null; // oven / stove glow
  key: string;
  steam: THREE.Vector3 | null;
  crates: THREE.InstancedMesh | null;
  pickup: THREE.InstancedMesh | null;
}

function displaySlots(def: string, n: number, w: number): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  const cols = Math.ceil(n / 3);
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    let x = -w / 2 + 0.12 + (col + 0.5) * (w - 0.24) / cols;
    let y = 0, z = 0;
    if (def === 'display') { y = 0.24 + row * 0.12; z = 0.02 - row * 0.02; }
    else if (def === 'shelf') { y = 0.08 + row * 0.26; z = -0.02; }
    else if (def === 'fridge') { y = 0.1 + row * 0.24; z = 0.0; }
    else if (def === 'flowerstand') { y = 0.12 + row * 0.16; z = 0.1 - row * 0.1; }
    x += ((i * 37) % 7 - 3) * 0.004;
    out.push(M(x, y, z, ((i * 53) % 9 - 4) * 0.08));
  }
  return out;
}

export function buildFurniture(b: Building, f: Furniture, type: ShopType): FurnView {
  const d = FURN[f.def];
  const W = d.fw / 2, Dp = d.fd / 2; // units
  const bl = new Builder();
  const group = new THREE.Group();
  const view: FurnView = { group, displays: [], dishes: [], dishPid: [], glow: null, key: '', steam: null, crates: null, pickup: null };
  const accent = ({ cafe: 0x2f5d50, bakery: 0xb8442f, restaurant: 0x7a2430, grocery: 0x2c4f7c, florist: 0x5c6e4a, stall: 0xc8553d } as const)[type];
  switch (f.def) {
    case 'counter': {
      bl.add('wood', rbox(W - 0.06, 0.4, Dp - 0.2, 0.02, 1), M(0, 0.2, 0.02), WOOD);
      for (let i = 0; i < 4; i++) bl.add('wood', rbox((W - 0.2) / 4 - 0.04, 0.26, 0.02, 0.01, 1), M(-W / 2 + 0.13 + (i + 0.5) * (W - 0.2) / 4, 0.2, Dp / 2 - 0.08), accent);
      bl.add('stone', rbox(W, 0.04, Dp - 0.12, 0.012, 1), M(0, 0.42, 0.02), 0xece6da);
      // register
      bl.add('metal', rbox(0.2, 0.08, 0.16, 0.02, 2), M(-W / 2 + 0.3, 0.48, -0.02), 0x46505a);
      bl.add('dark', rbox(0.14, 0.08, 0.01, 0.004, 1), M(-W / 2 + 0.3, 0.56, -0.07, 0, -0.5), 0x1c2a33);
      bl.add('gold', cyl(0.035, 0.03, 0.07, 10), M(-W / 2 + 0.55, 0.475, 0.08), 0xe0c070);
      if (type === 'cafe' || type === 'bakery') {
        bl.add('wood', cyl(0.11, 0.11, 0.02, 14), M(W / 2 - 0.35, 0.45, 0.0), WOOD_D);
        bl.add('glass', sphere(0.1, 12, 8), M(W / 2 - 0.35, 0.46, 0.0, 0, 0, 0, 1, 0.8, 1), 0xdde8ea);
      }
      if (type === 'florist') { bl.add('plain', cyl(0.05, 0.05, 0.06, 10), M(W / 2 - 0.3, 0.47, 0), 0xe85d75); bl.add('metal', rbox(0.1, 0.005, 0.03, 0.002, 1), M(W / 2 - 0.45, 0.445, 0.05), 0xb0b0b0); }
      // pickup items (counter mode)
      const pk = new THREE.InstancedMesh(productGeo('cup'), prodMat(), 6);
      pk.count = 0; pk.castShadow = true;
      group.add(pk);
      view.pickup = pk;
      break;
    }
    case 'espresso': {
      bl.add('wood', rbox(W - 0.04, 0.4, Dp - 0.04, 0.02, 1), M(0, 0.2, 0), WOOD_D);
      bl.add('stone', rbox(W, 0.04, Dp, 0.012, 1), M(0, 0.42, 0), 0x30363a);
      // machine
      bl.add('metal', rbox(0.42, 0.24, 0.22, 0.03, 2), M(-0.1, 0.56, -0.02), 0xd9dcdc);
      bl.add('metal', rbox(0.44, 0.03, 0.24, 0.01, 1), M(-0.1, 0.69, -0.02), 0x8a8f91);
      for (const s of [-1, 1]) { bl.add('metal', cyl(0.025, 0.02, 0.06, 8), M(-0.1 + s * 0.1, 0.44 + 0.04, 0.1), 0x555555); bl.add('dark', rbox(0.08, 0.015, 0.015, 0.004, 1), M(-0.1 + s * 0.1, 0.47, 0.14), 0x111111); }
      bl.add('gold', sphere(0.03, 8, 6), M(-0.1, 0.62, 0.1), 0xd8b45a);
      // grinder
      bl.add('metal', cyl(0.05, 0.06, 0.16, 10), M(0.26, 0.52, -0.03), 0x2f2f2f);
      bl.add('glass', lathe([[0.02, 0], [0.07, 0.1], [0.075, 0.12], [0, 0.12]], 10), M(0.26, 0.6, -0.03), 0x6b4a32);
      // cup stack
      for (let i = 0; i < 3; i++) bl.add('ceramic', lathe([[0, 0], [0.026, 0], [0.034, 0.045], [0, 0.045]], 10), M(0.55, 0.44 + i * 0.035, 0.0), 0xf5f2ea);
      view.steam = new THREE.Vector3(-0.1, 0.62, 0.12);
      break;
    }
    case 'oven': {
      bl.add('stone', rbox(W - 0.04, 0.32, Dp - 0.06, 0.03, 1), M(0, 0.16, -0.02), 0xc9bfae);
      bl.add('brick', lathe([[0, 0.5], [0.2, 0.46], [0.36, 0.32], [0.44, 0.12], [0.46, 0]], 18), M(0, 0.32, -0.03), 0xc26a4a);
      bl.add('stone', rbox(0.36, 0.06, 0.12, 0.02, 1), M(0, 0.62, 0.36), 0xd8cfc0);
      bl.add('brick', rbox(0.38, 0.26, 0.18, 0.02, 1), M(0, 0.45, 0.33), 0xb35a3c);
      bl.add('metal', cyl(0.06, 0.06, 0.6, 8), M(0.0, 1.05, -0.12), 0x3a3a3a);
      bl.add('wood', rbox(0.06, 0.04, 0.7, 0.01, 1), M(0.42, 0.25, 0.2, 0.6, 0.6), WOOD_L);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.0 }));
      glow.position.set(0, 0.38, 0.425);
      group.add(glow);
      view.glow = glow;
      const dark = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x1a1210 }));
      dark.position.set(0, 0.38, 0.423);
      group.add(dark);
      view.steam = new THREE.Vector3(0, 1.4, -0.12);
      break;
    }
    case 'kneader': {
      bl.add('wood', rbox(W - 0.04, 0.04, Dp - 0.04, 0.01, 1), M(0, 0.4, 0), WOOD_L);
      for (const [x, z] of [[-W / 2 + 0.06, -Dp / 2 + 0.06], [W / 2 - 0.06, -Dp / 2 + 0.06], [-W / 2 + 0.06, Dp / 2 - 0.06], [W / 2 - 0.06, Dp / 2 - 0.06]]) bl.add('wood', rbox(0.04, 0.4, 0.04, 0.01, 1), M(x, 0.2, z), WOOD_D);
      bl.add('wood', rbox(W - 0.1, 0.02, Dp - 0.1, 0.008, 1), M(0, 0.12, 0), WOOD);
      if (type === 'florist') {
        bl.add('plain', cyl(0.04, 0.04, 0.03, 12), M(-0.2, 0.44, 0), 0xe85d75);
        for (let i = 0; i < 5; i++) bl.add('plain', sphere(0.025, 6, 4), M(0.05 + i * 0.05, 0.44, 0.02 * (i % 2)), [0xffffff, 0xf2c14e, 0xe85d75][i % 3]);
        bl.add('foliage', blob(0.05, 0, 0.3, 3), M(0.2, 0.45, -0.05), 0x5f8f4a);
      } else {
        bl.add('plain', sphere(0.07, 10, 8), M(-0.1, 0.44, 0, 0, 0, 0, 1.3, 0.5, 1), 0xf3e6cc);
        bl.add('wood', cyl(0.018, 0.018, 0.28, 8), M(0.18, 0.44, 0.03, 0.3, 0, Math.PI / 2), WOOD_L);
        bl.add('ceramic', lathe([[0, 0], [0.06, 0], [0.09, 0.06], [0.085, 0.065], [0, 0.04]], 12), M(0.35, 0.42, -0.05), 0xe8e0d0);
        bl.add('plain', cyl(0.07, 0.07, 0.003, 10), M(-0.2, 0.422, 0.05), 0xffffff);
      }
      break;
    }
    case 'stove': {
      bl.add('metal', rbox(W - 0.04, 0.4, Dp - 0.04, 0.02, 1), M(0, 0.2, 0), 0xb8bcbd);
      bl.add('dark', rbox(W, 0.03, Dp, 0.01, 1), M(0, 0.415, 0), 0x2a2a2a);
      for (const s of [-1, 1]) {
        bl.add('metal', new THREE.TorusGeometry(0.06, 0.01, 6, 14), M(s * 0.3, 0.435, 0, 0, Math.PI / 2), 0x222222);
        bl.add('metal', lathe([[0, 0], [0.09, 0], [0.1, 0.1], [0.105, 0.105]], 14), M(s * 0.3, 0.44, 0), s > 0 ? 0x8a8f91 : 0x3a3a3a);
      }
      bl.add('wood', rbox(0.05, 0.02, 0.2, 0.005, 1), M(-0.3 + 0.14, 0.53, 0.05, 0.5), WOOD_D);
      for (let i = 0; i < 4; i++) bl.add('dark', cyl(0.018, 0.018, 0.02, 8), M(-0.45 + i * 0.3, 0.3, Dp / 2), 0x111111);
      // hood
      bl.add('metal', lathe([[0.0, 0.25], [0.12, 0.25], [0.35, 0.0], [0.36, -0.02]], 4), M(0, 0.95, -0.05, Math.PI / 4, 0, 0, 1.9, 1, 0.8), 0xc9cdce);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.07, 14), new THREE.MeshBasicMaterial({ color: 0x4aa0ff, transparent: true, opacity: 0 }));
      glow.rotation.x = -Math.PI / 2; glow.position.set(-0.3, 0.432, 0);
      group.add(glow);
      view.glow = glow;
      view.steam = new THREE.Vector3(0.3, 0.6, 0);
      break;
    }
    case 'pass': {
      bl.add('metal', rbox(W - 0.04, 0.42, Dp - 0.04, 0.02, 1), M(0, 0.21, 0), 0xc9cdce);
      bl.add('metal', rbox(W, 0.03, Dp, 0.01, 1), M(0, 0.435, 0), 0xe1e4e5);
      bl.add('metal', rbox(0.03, 0.4, 0.03, 0.01, 1), M(-W / 2 + 0.05, 0.65, 0), 0x777777);
      bl.add('metal', rbox(0.03, 0.4, 0.03, 0.01, 1), M(W / 2 - 0.05, 0.65, 0), 0x777777);
      bl.add('glow', rbox(W - 0.1, 0.04, 0.1, 0.01, 1), M(0, 0.85, 0), 0xff9a5a);
      const pk = new THREE.InstancedMesh(productGeo('friedrice'), prodMat(), 6);
      pk.count = 0; group.add(pk); view.pickup = pk;
      break;
    }
    case 'display': {
      bl.add('wood', rbox(W - 0.04, 0.22, Dp - 0.04, 0.02, 1), M(0, 0.11, 0), WOOD);
      bl.add('wood', rbox(W - 0.1, 0.16, 0.02, 0.01, 1), M(0, 0.11, Dp / 2 - 0.02), accent);
      bl.add('glass', rbox(W - 0.06, 0.28, Dp - 0.06, 0.01, 1), M(0, 0.36, 0), 0xe6f0f2);
      bl.add('wood', rbox(W - 0.1, 0.015, Dp - 0.12, 0.004, 1), M(0, 0.35, -0.02), WOOD_L);
      bl.add('metal', rbox(W - 0.04, 0.02, Dp - 0.04, 0.006, 1), M(0, 0.51, 0), 0xb59a58);
      break;
    }
    case 'shelf': {
      bl.add('wood', rbox(W - 0.04, 0.82, 0.04, 0.01, 1), M(0, 0.41, -Dp / 2 + 0.04), WOOD_D);
      for (const s of [-1, 1]) bl.add('wood', rbox(0.04, 0.85, Dp - 0.06, 0.01, 1), M(s * (W / 2 - 0.04), 0.42, 0), WOOD);
      for (let r = 0; r < 3; r++) bl.add('wood', rbox(W - 0.06, 0.03, Dp - 0.08, 0.008, 1), M(0, 0.06 + r * 0.26, 0), WOOD_L);
      bl.add('plain', rbox(W - 0.1, 0.08, 0.01, 0.003, 1), M(0, 0.84, Dp / 2 - 0.05), 0xf2c14e);
      break;
    }
    case 'fridge': {
      bl.add('metal', rbox(W - 0.04, 0.85, Dp - 0.04, 0.03, 2), M(0, 0.425, 0), 0xeef0ee);
      bl.add('glass', rbox(W - 0.12, 0.66, 0.02, 0.006, 1), M(0, 0.45, Dp / 2 - 0.03), 0xcfe8f2);
      bl.add('glow', rbox(W - 0.14, 0.03, 0.02, 0.006, 1), M(0, 0.8, Dp / 2 - 0.04), 0xe8f6ff);
      bl.add('metal', rbox(0.02, 0.25, 0.03, 0.006, 1), M(W / 2 - 0.1, 0.45, Dp / 2), 0x8a8f91);
      break;
    }
    case 'flowerstand': {
      for (let r = 0; r < 3; r++) bl.add('wood', rbox(W - 0.04, 0.04, 0.16, 0.01, 1), M(0, 0.08 + r * 0.16, 0.12 - r * 0.1), WOOD_L);
      for (const s of [-1, 1]) bl.add('wood', extrude([[0.2, 0], [-0.2, 0], [-0.2, 0.5], [-0.12, 0.5]], 0.04, 0.005), M(s * (W / 2 - 0.03), 0, 0.0, Math.PI / 2), WOOD_D);
      for (let i = 0; i < 6; i++) bl.add('metal', lathe([[0, 0], [0.04, 0], [0.05, 0.08], [0.052, 0.085]], 8), M(-W / 2 + 0.16 + (i % 3) * (W - 0.3) / 2, 0.1 + Math.floor(i / 3) * 0.32, 0.12 - Math.floor(i / 3) * 0.2), 0x8aa0a8);
      break;
    }
    case 'storage': {
      for (const s of [-1, 1]) for (const zz of [-1, 1]) bl.add('wood', rbox(0.04, 0.9, 0.04, 0.01, 1), M(s * (W / 2 - 0.05), 0.45, zz * (Dp / 2 - 0.1)), WOOD_D);
      for (let r = 0; r < 3; r++) bl.add('wood', rbox(W - 0.06, 0.03, Dp - 0.12, 0.008, 1), M(0, 0.05 + r * 0.32, 0), WOOD);
      const cr = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xc9a06a, roughness: 0.85, map: null }), 12);
      cr.count = 0; cr.castShadow = true;
      group.add(cr);
      view.crates = cr;
      break;
    }
    case 'sink': {
      bl.add('wood', rbox(W - 0.04, 0.4, Dp - 0.04, 0.02, 1), M(0, 0.2, 0), 0xe8e4da);
      bl.add('metal', rbox(W, 0.04, Dp, 0.01, 1), M(0, 0.42, 0), 0xc9cdce);
      bl.add('metal', rbox(0.4, 0.06, 0.26, 0.02, 1), M(-0.15, 0.42, 0), 0x6f7577);
      bl.add('metal', cyl(0.012, 0.012, 0.22, 6), M(-0.15, 0.53, -0.15), 0xb0b4b5);
      bl.add('metal', cyl(0.01, 0.01, 0.1, 6), M(-0.15, 0.63, -0.1, 0, Math.PI / 2), 0xb0b4b5);
      for (let i = 0; i < 4; i++) bl.add('ceramic', cyl(0.06, 0.055, 0.008, 12), M(0.28, 0.44 + i * 0.012, 0), 0xf4efe6);
      break;
    }
    case 'table2': {
      roundTable(bl, 0, 0, 0.17, type === 'restaurant' ? 0xf4efe6 : 0);
      chair(bl, -0.5, 0, 1); chair(bl, 0.5, 0, 3);
      break;
    }
    case 'table4': {
      roundTable(bl, 0, 0, 0.26, type === 'restaurant' ? 0xf1e7da : 0);
      chair(bl, 0, -0.5, 0); chair(bl, 0.5, 0, 3); chair(bl, 0, 0.5, 2); chair(bl, -0.5, 0, 1);
      if (type === 'restaurant') { bl.add('ceramic', cyl(0.025, 0.03, 0.07, 10), M(0, 0.35, 0), 0x7a2430); bl.add('foliage', blob(0.03, 0, 0.3, 2), M(0, 0.4, 0), 0x6e9b50); }
      break;
    }
    case 'plant': {
      bl.add('ceramic', lathe([[0, 0], [0.1, 0], [0.13, 0.22], [0.12, 0.23], [0, 0.2]], 12), M(0, 0, 0), 0xe0d6c4);
      for (let i = 0; i < 6; i++) bl.add('foliage', blob(0.1, 1, 0.35, i + f.id), M(Math.cos(i) * 0.06, 0.36 + (i % 3) * 0.07, Math.sin(i) * 0.06, i, 0, 0, 1, 0.75, 1), i % 2 ? 0x3f7a3a : 0x4f8a42);
      break;
    }
    case 'lamp': {
      bl.add('metal', cyl(0.08, 0.09, 0.02, 12), M(0, 0.01, 0), 0x2f2f2f);
      bl.add('metal', cyl(0.01, 0.01, 0.7, 6), M(0, 0.36, 0), 0x2f2f2f);
      bl.add('cloth', lathe([[0.06, 0.12], [0.12, 0], [0.0, 0]], 14), M(0, 0.68, 0), 0xf3e6c8);
      bl.add('glow', sphere(0.035, 8, 6), M(0, 0.72, 0), 0xfff0c8);
      break;
    }
    case 'rug': {
      bl.add('cloth', cyl(0.45, 0.45, 0.012, 24), M(0, 0.006, 0, 0, 0, 0, W / 0.95, 1, Dp / 0.95), 0xc8553d);
      bl.add('cloth', cyl(0.34, 0.34, 0.014, 24), M(0, 0.007, 0, 0, 0, 0, W / 0.95, 1, Dp / 0.95), 0xe9d8b4);
      bl.add('cloth', cyl(0.2, 0.2, 0.016, 24), M(0, 0.008, 0, 0, 0, 0, W / 0.95, 1, Dp / 0.95), 0x5c6e4a);
      break;
    }
  }
  if (!bl.isEmpty()) group.add(bl.build({ receive: true }));
  // displays
  if (d.role === 'display') {
    const cap = d.capacity ?? 10;
    const prods = f.products.length ? f.products : [];
    const per = Math.max(1, Math.floor(cap / Math.max(1, prods.length)));
    const allSlots = displaySlots(f.def, Math.min(cap, per * Math.max(1, prods.length)), W);
    prods.forEach((pid, pi) => {
      const slots = allSlots.slice(pi * per, (pi + 1) * per);
      const im = new THREE.InstancedMesh(productGeo(pid), prodMat(), slots.length);
      slots.forEach((m, i) => im.setMatrixAt(i, m));
      im.count = 0; im.castShadow = true;
      group.add(im);
      view.displays.push({ pid, mesh: im, slots });
    });
  }
  // dish placeholders on tables
  if (d.role === 'table') {
    d.spots.forEach((s) => {
      view.dishes.push(null);
      view.dishPid.push(null);
      void s;
    });
  }
  view.key = f.def + ':' + f.products.join(',');
  void b; void fdef; void PRODUCTS;
  return view;
}

/** position on the table in front of a seat (furniture-local, units, origin at footprint centre) */
export function dishSpot(f: Furniture, si: number): THREE.Vector3 {
  const d = FURN[f.def];
  const s = d.spots[si];
  const cx = d.fw / 4, cz = d.fd / 4;
  const sx = s.x / 2 - cx, sz = s.z / 2 - cz;
  // move 35% from seat toward centre
  return new THREE.Vector3(sx * 0.55, 0.32, sz * 0.55);
}

void mats;
