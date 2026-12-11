// Instanced, procedurally animated characters. Every body part is one InstancedMesh shared by
// all agents; per-agent pose is computed each frame from the simulation state.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AgentBase, Look } from '../sim/state';
import { productGeo, prodMat } from './furniture';
import { softShadowTex, stripeTex } from './textures';
import { RNG } from '../sim/rng';

// ------------------------------------------------------------------ geometry
function lath(pts: [number, number][], seg = 10, phiStart = 0, phiLen = Math.PI * 2) {
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg, phiStart, phiLen);
}
function ni(g: THREE.BufferGeometry, m?: THREE.Matrix4) {
  let x = g.index ? g.toNonIndexed() : g;
  if (m) x.applyMatrix4(m);
  if (!x.attributes.uv) x.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2));
  for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') x.deleteAttribute(k);
  return x;
}
function merge(list: THREE.BufferGeometry[]) { const g = mergeGeometries(list.map((x) => ni(x)), false)!; g.computeBoundingSphere(); return g; }
const MM = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

const HIP_Y = 0.33, THIGH = 0.15, SHIN = 0.14, SH_Y = 0.245, SH_X = 0.112, UARM = 0.13, FARM = 0.115, NECK = 0.29;

function geoms() {
  const G: Record<string, THREE.BufferGeometry> = {};
  G.thigh = merge([lath([[0, 0.012], [0.046, 0.0], [0.043, -0.08], [0.036, -THIGH], [0, -THIGH - 0.01]], 10)]);
  G.shin = merge([lath([[0, 0.01], [0.036, 0.0], [0.033, -0.07], [0.028, -SHIN], [0, -SHIN - 0.005]], 10)]);
  G.shoe = merge([new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).applyMatrix4(MM(0, -0.045, 0.018, 0, 0, 0, 0.8, 0.85, 1.35)), new THREE.CylinderGeometry(0.04, 0.04, 0.012, 10).applyMatrix4(MM(0, -0.046, 0.018, 0, 0, 0, 1, 1, 1.68))]);
  // torso: hips -> shoulders, slightly flattened front-back
  G.torso = merge([lath([[0, -0.04], [0.088, -0.03], [0.094, 0.02], [0.083, 0.09], [0.1, 0.18], [0.104, 0.22], [0.09, 0.265], [0.05, 0.29], [0, 0.295]], 14).applyMatrix4(MM(0, 0, 0, 0, 0, 0, 1, 1, 0.74))]);
  G.skirt = merge([lath([[0.09, 0.08], [0.1, 0.02], [0.15, -0.14], [0.152, -0.15]], 14).applyMatrix4(MM(0, 0, 0, 0, 0, 0, 1, 1, 0.82))]);
  G.apron = merge([new THREE.BoxGeometry(0.15, 0.27, 0.008).applyMatrix4(MM(0, 0.03, 0.074)), new THREE.BoxGeometry(0.11, 0.08, 0.008).applyMatrix4(MM(0, 0.2, 0.072, -0.1))]);
  G.uarm = merge([new THREE.SphereGeometry(0.038, 10, 6).applyMatrix4(MM(0, 0, 0)), lath([[0, 0], [0.034, -0.005], [0.03, -UARM], [0, -UARM - 0.005]], 9)]);
  G.farm = merge([lath([[0, 0], [0.028, -0.004], [0.024, -FARM + 0.02], [0, -FARM + 0.01]], 9), new THREE.SphereGeometry(0.032, 10, 8).applyMatrix4(MM(0, -FARM - 0.008, 0.004, 0, 0, 0, 0.9, 1.1, 0.8))]);
  G.head = merge([
    new THREE.CylinderGeometry(0.035, 0.04, 0.05, 10).applyMatrix4(MM(0, 0.0, 0)),
    new THREE.SphereGeometry(0.136, 20, 14).applyMatrix4(MM(0, 0.135, 0, 0, 0, 0, 1, 0.94, 0.96)),
    new THREE.SphereGeometry(0.03, 8, 6).applyMatrix4(MM(0.133, 0.125, -0.005, 0, 0, 0, 0.5, 1, 0.8)),
    new THREE.SphereGeometry(0.03, 8, 6).applyMatrix4(MM(-0.133, 0.125, -0.005, 0, 0, 0, 0.5, 1, 0.8)),
    new THREE.SphereGeometry(0.02, 8, 6).applyMatrix4(MM(0, 0.105, 0.13, 0, 0, 0, 1, 0.9, 0.8)),
  ]);
  G.eyes = merge([
    new THREE.SphereGeometry(0.017, 10, 8).applyMatrix4(MM(0.047, 0.137, 0.119, 0, 0, 0, 0.9, 1.25, 0.6)),
    new THREE.SphereGeometry(0.017, 10, 8).applyMatrix4(MM(-0.047, 0.137, 0.119, 0, 0, 0, 0.9, 1.25, 0.6)),
    new THREE.BoxGeometry(0.035, 0.008, 0.01).applyMatrix4(MM(0.05, 0.172, 0.118, 0, 0, 0.12)),
    new THREE.BoxGeometry(0.035, 0.008, 0.01).applyMatrix4(MM(-0.05, 0.172, 0.118, 0, 0, -0.12)),
  ]);
  G.blush = merge([
    new THREE.CircleGeometry(0.018, 10).applyMatrix4(MM(0.078, 0.1, 0.112, 0, 0.6)),
    new THREE.CircleGeometry(0.018, 10).applyMatrix4(MM(-0.078, 0.1, 0.112, 0, -0.6)),
    new THREE.TorusGeometry(0.016, 0.004, 4, 8, Math.PI).applyMatrix4(MM(0, 0.082, 0.127, Math.PI, 0, 0)),
  ]);
  // hair styles (relative to head pivot)
  const cap = () => new THREE.SphereGeometry(0.147, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5).applyMatrix4(MM(0, 0.142, -0.008, -0.38, 0, 0, 1, 1.02, 1.02));
  const fringe = () => new THREE.SphereGeometry(0.143, 16, 6, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.18, Math.PI * 0.2).applyMatrix4(MM(0, 0.14, 0.006));
  const backShell = (bottom: number) => lath([[0.0, 0.29], [0.1, 0.27], [0.15, 0.17], [0.152, 0.08], [0.14, bottom], [0.12, bottom - 0.01]], 14, Math.PI * 0.32, Math.PI * 1.36);
  G.hair0 = merge([cap(), fringe()]);
  G.hair1 = merge([cap(), fringe(), backShell(0.03)]);
  G.hair2 = merge([cap(), fringe(), new THREE.SphereGeometry(0.06, 10, 8).applyMatrix4(MM(0, 0.12, -0.17, 0.3, 0, 0, 0.8, 1.6, 0.8)), new THREE.TorusGeometry(0.025, 0.008, 4, 8).applyMatrix4(MM(0, 0.2, -0.155, 1.2))]);
  G.hair3 = merge([cap(), fringe(), new THREE.SphereGeometry(0.06, 12, 8).applyMatrix4(MM(0, 0.29, -0.05))]);
  G.hair4 = merge([cap(), fringe(), backShell(-0.07)]);
  // hats
  G.hat1 = merge([new THREE.SphereGeometry(0.152, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).applyMatrix4(MM(0, 0.165, 0, -0.12)), new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12, 1, false, -Math.PI / 2, Math.PI).applyMatrix4(MM(0, 0.17, 0.11, 0.18, 0, 0, 1, 1, 0.9))]);
  G.hat2 = merge([new THREE.SphereGeometry(0.16, 16, 8).applyMatrix4(MM(0.02, 0.255, -0.01, 0.1, 0, 0.25, 1, 0.38, 1)), new THREE.CylinderGeometry(0.008, 0.008, 0.03, 5).applyMatrix4(MM(0.02, 0.33, 0))]);
  G.hat3 = merge([lath([[0.0, 0.0], [0.13, 0.0], [0.125, 0.12], [0.14, 0.14]], 14).applyMatrix4(MM(0, 0.2, 0, -0.08)), new THREE.SphereGeometry(0.09, 10, 8).applyMatrix4(MM(0.05, 0.37, 0)), new THREE.SphereGeometry(0.09, 10, 8).applyMatrix4(MM(-0.05, 0.37, 0.02)), new THREE.SphereGeometry(0.085, 10, 8).applyMatrix4(MM(0, 0.38, -0.05))]);
  G.hat4 = merge([new THREE.TorusGeometry(0.142, 0.022, 6, 18).applyMatrix4(MM(0, 0.19, 0.0, Math.PI / 2 - 0.35)), new THREE.SphereGeometry(0.035, 8, 6).applyMatrix4(MM(0, 0.22, -0.15))]);
  G.bag = merge([new THREE.BoxGeometry(0.1, 0.09, 0.04).applyMatrix4(MM(0.13, -0.02, 0.0)), new THREE.TorusGeometry(0.17, 0.007, 4, 18, Math.PI * 0.9).applyMatrix4(MM(0.03, 0.12, 0.0, 0, Math.PI / 2, 2.2))]);
  // carried things (origin roughly at hands)
  G.crate = merge([new THREE.BoxGeometry(0.26, 0.15, 0.18)]);
  G.sack = merge([new THREE.SphereGeometry(0.12, 10, 8).applyMatrix4(MM(0, 0, 0, 0, 0, 0, 1.1, 0.75, 0.8))]);
  G.paperbag = merge([new THREE.BoxGeometry(0.1, 0.13, 0.06).applyMatrix4(MM(0, -0.08, 0)), new THREE.TorusGeometry(0.03, 0.005, 4, 8, Math.PI).applyMatrix4(MM(0, -0.01, 0))]);
  G.tray = merge([new THREE.CylinderGeometry(0.12, 0.12, 0.012, 16)]);
  G.plates = merge([new THREE.CylinderGeometry(0.075, 0.07, 0.05, 14)]);
  G.stick = merge([new THREE.CylinderGeometry(0.008, 0.008, 0.62, 5).applyMatrix4(MM(0, 0, 0)), new THREE.BoxGeometry(0.16, 0.05, 0.05).applyMatrix4(MM(0, -0.32, 0))]);
  G.umbrella = merge([new THREE.ConeGeometry(0.36, 0.14, 10, 1, true).applyMatrix4(MM(0, 0.66, 0)), new THREE.CylinderGeometry(0.008, 0.008, 0.6, 4).applyMatrix4(MM(0, 0.36, 0))]);
  G.shadow = new THREE.PlaneGeometry(0.42, 0.42).applyMatrix4(MM(0, 0.012, 0, -Math.PI / 2));
  G.ring = new THREE.RingGeometry(0.2, 0.25, 24).applyMatrix4(MM(0, 0.02, 0, -Math.PI / 2));
  return G;
}

function feltTex(): THREE.Texture {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const rng = new RNG(4);
  for (let i = 0; i < S * S; i++) { const v = 228 + rng.range(-16, 16) + ((i % S) % 4 === 0 ? -6 : 0); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ parts
class Part {
  mesh: THREE.InstancedMesh;
  n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, public max: number, cast = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = cast;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  }
  push(m: THREE.Matrix4, col: THREE.Color) {
    if (this.n >= this.max) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n, col);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.n = 0;
  }
}

export interface PoseCtx {
  y: number; // ground height
  seatH: number | null; // sitting: seat height; null = standing
  hipBack: number; // seat offset backward (bench)
  dist: number; // accumulated walking distance (for stride phase)
  t: number; // real seconds (scaled)
  moving: boolean;
  speedK: number;
  highlight: boolean;
  dim: number; // 1 normal, <1 fades (night far)
}

const tmpCol = new THREE.Color();
const C = (hex: number) => tmpCol.setHex(hex);

export class Crowd {
  group = new THREE.Group();
  private P: Record<string, Part> = {};
  private items = new Map<string, Part>();
  private mat: THREE.MeshStandardMaterial;
  private eyeMat: THREE.MeshStandardMaterial;
  private G: Record<string, THREE.BufferGeometry>;
  readonly max: number;
  detail: number;

  constructor(max = 160, detail = 2) {
    this.max = max;
    this.detail = detail;
    this.G = geoms();
    const felt = feltTex();
    this.mat = new THREE.MeshStandardMaterial({ map: felt, roughness: 0.8, metalness: 0 });
    this.eyeMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0 });
    const flat = new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true, opacity: 0.5, depthWrite: false });
    const umb = new THREE.MeshStandardMaterial({ map: stripeTex('#ffffff', '#dddddd', 10), roughness: 0.6, side: THREE.DoubleSide });
    const shadowMat = new THREE.MeshBasicMaterial({ map: softShadowTex(), transparent: true, depthWrite: false, color: 0x000000, opacity: 1 });
    shadowMat.color.setRGB(1, 1, 1);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
    const add = (k: string, g: string, mat: THREE.Material, mul = 1, cast = true) => { const p = new Part(this.G[g], mat, Math.ceil(max * mul), cast); this.P[k] = p; this.group.add(p.mesh); };
    for (const k of ['thighL', 'thighR', 'shinL', 'shinR']) add(k, k.slice(0, -1), this.mat);
    add('shoeL', 'shoe', this.mat); add('shoeR', 'shoe', this.mat);
    add('torso', 'torso', this.mat); add('skirt', 'skirt', this.mat, 0.6); add('apron', 'apron', this.mat, 0.5);
    add('uarmL', 'uarm', this.mat); add('uarmR', 'uarm', this.mat); add('farmL', 'farm', this.mat); add('farmR', 'farm', this.mat);
    add('head', 'head', this.mat); add('eyes', 'eyes', this.eyeMat, 1, false); add('blush', 'blush', flat, 1, false);
    for (let i = 0; i < 5; i++) add('hair' + i, 'hair' + i, this.mat, 0.6);
    for (let i = 1; i <= 4; i++) add('hat' + i, 'hat' + i, this.mat, 0.4);
    add('bag', 'bag', this.mat, 0.5);
    add('crate', 'crate', this.mat, 0.3); add('sack', 'sack', this.mat, 0.2); add('paperbag', 'paperbag', this.mat, 0.5);
    add('tray', 'tray', this.mat, 0.3); add('plates', 'plates', this.mat, 0.2); add('stick', 'stick', this.mat, 0.2);
    { const p = new Part(this.G.umbrella, umb, max); this.P.umbrella = p; this.group.add(p.mesh); }
    { const p = new Part(this.G.shadow, shadowMat, max, false); p.mesh.renderOrder = 1; this.P.shadow = p; this.group.add(p.mesh); }
    { const p = new Part(this.G.ring, ringMat, 8, false); this.P.ring = p; this.group.add(p.mesh); }
  }

  private item(pid: string): Part {
    let p = this.items.get(pid);
    if (!p) { p = new Part(productGeo(pid), prodMat(), 40); p.mesh.material = prodMat(); this.items.set(pid, p); this.group.add(p.mesh); }
    return p;
  }

  begin() { /* parts reset at end() */ }
  end() { for (const k in this.P) this.P[k].end(); for (const p of this.items.values()) p.end(); }

  // matrices (reused)
  private mRoot = new THREE.Matrix4(); private mHip = new THREE.Matrix4(); private mTorso = new THREE.Matrix4();
  private mA = new THREE.Matrix4(); private mB = new THREE.Matrix4(); private mC = new THREE.Matrix4(); private mL = new THREE.Matrix4();
  private eu = new THREE.Euler(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1);
  private loc(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sc = 1): THREE.Matrix4 {
    this.eu.set(rx, ry, rz, 'YXZ'); this.q.setFromEuler(this.eu); this.v.set(x, y, z); this.s.set(sc, sc, sc);
    return this.mL.compose(this.v, this.q, this.s);
  }
  private chain(out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sc = 1) {
    return out.multiplyMatrices(parent, this.loc(x, y, z, rx, ry, rz, sc));
  }

  /** add one agent's body to the batch */
  draw(a: AgentBase, ctx: PoseCtx, accent: number, isStaff: boolean) {
    const L: Look = a.look;
    const P = this.P;
    const t = ctx.t + a.phase * 10;
    // ---- pose params
    let hipY = HIP_Y, bob = 0, lean = 0, sideLean = 0, twist = 0;
    let thL = 0, thR = 0, knL = 0, knR = 0;
    let arL = 0.04, arR = 0.04, outL = 0.07, outR = 0.07, elL = -0.12, elR = -0.12;
    let hP = 0, hY = 0, hR = 0;
    let blink = (Math.sin(t * 0.9 + a.phase * 30) > 0.985) ? 0.15 : 1;
    const anim = a.anim;
    const sitting = ctx.seatH !== null;
    const walking = ctx.moving;
    // standing idle base
    const breathe = Math.sin(t * 2.2) * 0.006;
    if (!walking) {
      bob = breathe * 0.5;
      sideLean = Math.sin(t * 0.45) * 0.025;
      hY = Math.sin(t * 0.35) * 0.35 * Math.max(0, Math.sin(t * 0.13 + 1));
      arL += breathe; arR -= breathe;
    }
    if (walking) {
      const cyc = ctx.dist / 0.36 * Math.PI;
      const sw = Math.sin(cyc);
      const amp = Math.min(1, ctx.speedK);
      thL = -sw * 0.5 * amp; thR = sw * 0.5 * amp;
      knL = Math.max(0, Math.sin(cyc + 1.4)) * 0.75 * amp; knR = Math.max(0, Math.sin(cyc + 1.4 + Math.PI)) * 0.75 * amp;
      arL = sw * 0.42 * amp; arR = -sw * 0.42 * amp; elL = elR = -0.3;
      bob = Math.abs(Math.cos(cyc)) * 0.022 * amp - 0.01;
      lean = 0.06; twist = sw * 0.08;
      hP = -0.03;
    }
    if (sitting) {
      hipY = ctx.seatH! + 0.045;
      thL = thR = -Math.PI / 2 + 0.08; knL = knR = Math.PI / 2 - 0.05;
      arL = arR = -0.45; elL = elR = -0.75; outL = outR = 0.12;
      lean = 0.04; sideLean = 0; bob = breathe * 0.4;
    }
    switch (anim) {
      case 'wait': {
        const k = Math.sin(t * 0.7);
        if (k > 0.6 && !sitting) { arL = -0.5; elL = -1.5; outL = -0.15; hP = 0.35; hY = 0.25; }
        else if (!sitting) { thR = Math.max(0, Math.sin(t * 6)) * -0.12 * (k < -0.5 ? 1 : 0); }
        break;
      }
      case 'browse': hP = 0.3; hY = Math.sin(t * 0.8) * 0.5; if (Math.sin(t * 0.5) > 0.3) { arR = -0.95; elR = -0.35; outR = 0.0; } break;
      case 'work': hP = 0.32; arL = -0.65 + Math.sin(t * 6) * 0.14; arR = -0.65 - Math.sin(t * 6 + 1) * 0.14; elL = elR = -0.65; outL = outR = -0.05; lean = 0.1; break;
      case 'cook': hP = 0.35; arR = -0.8 + Math.sin(t * 5) * 0.16; outR = 0.12 + Math.cos(t * 5) * 0.14; elR = -0.7; arL = -0.7; elL = -0.5; lean = 0.12; break;
      case 'pay': arR = -1.15; elR = -0.25; outR = 0; hP = 0.12 + Math.sin(t * 3) * 0.05; break;
      case 'eat': {
        const k = (Math.sin(t * 2.0) + 1) / 2;
        arR = -0.7 - k * 0.6; elR = -0.9 - k * 1.0; outR = 0.05; hP = 0.12 - k * 0.1;
        arL = -0.55; elL = -0.6;
        break;
      }
      case 'rest': lean = -0.08; hY = Math.sin(t * 0.3) * 0.5; arL = arR = -0.25; elL = elR = -0.5; break;
      case 'happy': { const j = Math.max(0, Math.sin(t * 7)); bob += sitting ? 0 : j * 0.06; arL = arR = -0.4; outL = outR = 2.4 + Math.sin(t * 7) * 0.2; elL = elR = -0.3; hP = -0.15; break; }
      case 'angry': arL = arR = -0.5; elL = elR = -1.9; outL = outR = -0.3; hY = Math.sin(t * 9) * 0.25; hP = 0.1; lean = -0.03; break;
      case 'talk': arR = -0.35 + Math.sin(t * 3) * 0.25; elR = -0.9 + Math.sin(t * 4) * 0.3; hP = Math.sin(t * 2.5) * 0.07; hR = Math.sin(t * 1.3) * 0.06; break;
      case 'sweep': twist = Math.sin(t * 4) * 0.35; arL = -0.55; arR = -0.4; elL = -0.6; elR = -0.4; outL = outR = -0.1; lean = 0.18; hP = 0.3; break;
      case 'wave': outR = 2.5; arR = -0.2; elR = -0.4 + Math.sin(t * 9) * 0.45; hP = -0.08; break;
    }
    // carrying overrides arms
    const carry = a.carry;
    let carryKind = '';
    if (carry) {
      if (carry === 'box' || carry === 'dishes') { arL = arR = -0.75; elL = elR = -0.7; outL = outR = -0.05; carryKind = carry; }
      else if (carry === 'sack') { arR = -2.6; outR = 0.2; elR = -1.3; carryKind = 'sack'; }
      else if (carry === 'bag' || carry === 'flowers') { carryKind = carry; if (!walking) { arL = 0.05; } }
      else if (carry.startsWith('tray:')) { arR = -0.55; elR = -1.4; outR = 0.12; carryKind = 'tray'; }
      else if (carry.startsWith('item:')) { arR = -0.7; elR = -1.1; outR = 0.0; carryKind = 'item'; }
      else if (carry === 'broom' || carry === 'mop') { if (anim !== 'sweep') { arR = -0.5; elR = -0.6; } carryKind = 'stick'; }
    }
    if (a.umbrella && !sitting) { arL = -0.55; elL = -1.25; outL = -0.05; }
    // ---- matrices
    const sc = L.height;
    this.eu.set(0, a.heading, 0); this.q.setFromEuler(this.eu);
    let bx = a.x, bz = a.z;
    if (sitting && ctx.hipBack) { bx -= Math.sin(a.heading) * ctx.hipBack; bz -= Math.cos(a.heading) * ctx.hipBack; }
    this.mRoot.compose(this.v.set(bx, ctx.y, bz), this.q, this.s.set(sc, sc, sc));
    const root = this.mRoot;
    const hip = this.chain(this.mHip, root, 0, hipY + bob, 0, 0, twist * 0.4, sideLean);
    const torso = this.chain(this.mTorso, hip, 0, 0.0, 0, lean, twist, 0);
    // colors
    const skin = L.skin, top = L.top, bottom = L.bottom, hair = L.hair;
    const legCol = L.dress ? skin : bottom;
    // legs
    for (const side of [1, -1]) {
      const th = side > 0 ? thL : thR, kn = side > 0 ? knL : knR;
      const thigh = this.chain(this.mA, hip, side * 0.052, 0, 0, th, 0, 0);
      (side > 0 ? P.thighL : P.thighR).push(thigh, C(L.dress ? skin : bottom));
      const shin = this.chain(this.mB, thigh, 0, -THIGH, 0, kn, 0, 0);
      (side > 0 ? P.shinL : P.shinR).push(shin, C(legCol));
      if (this.detail >= 1) {
        const shoe = this.chain(this.mC, shin, 0, -SHIN + 0.005, 0, -(th + kn), 0, 0);
        (side > 0 ? P.shoeL : P.shoeR).push(shoe, C(isStaff ? 0x3a2a22 : (L.accent & 0x3f3f3f) + 0x202020));
      }
    }
    P.torso.push(torso, C(top));
    if (L.dress) P.skirt.push(this.chain(this.mA, hip, 0, 0.0, 0, lean * 0.5, twist * 0.5, 0), C(bottom));
    if (isStaff) P.apron.push(torso, C(accent));
    if (L.bag && !isStaff) P.bag.push(torso, C(L.accent));
    // arms
    for (const side of [1, -1]) {
      const ar = side > 0 ? arL : arR, out = side > 0 ? outL : outR, el = side > 0 ? elL : elR;
      const sh = this.chain(this.mA, torso, side * SH_X, SH_Y, 0, ar, 0, side * out);
      (side > 0 ? P.uarmL : P.uarmR).push(sh, C(top));
      const fa = this.chain(this.mB, sh, 0, -UARM, 0, el, 0, 0);
      (side > 0 ? P.farmL : P.farmR).push(fa, C(skin));
      // carried items in hands
      if (side < 0 && carryKind) {
        const hand = this.chain(this.mC, fa, 0, -FARM - 0.01, 0, 0, 0, 0);
        if (carryKind === 'tray') {
          const tr = this.mC.copy(hand).multiply(this.loc(0, 0, 0, -(ar + el) - lean, 0, 0));
          P.tray.push(tr, C(0x8a6a4a));
          const pid = carry!.slice(5);
          this.item(pid).push(this.mA.copy(tr).multiply(this.loc(0, 0.01, 0, 0, 0, 0, 1.3)), C(0xffffff));
        } else if (carryKind === 'item') {
          const pid = carry!.slice(5);
          this.item(pid).push(this.mA.copy(hand).multiply(this.loc(0, -0.02, 0.02, -(ar + el), 0, 0, 1.4)), C(0xffffff));
        } else if (carryKind === 'bag') {
          P.paperbag.push(this.mA.copy(hand).multiply(this.loc(0, 0, 0, -(ar + el) - lean, 0, 0)), C(0xc9a77a));
        } else if (carryKind === 'flowers') {
          this.item('bouquet').push(this.mA.copy(hand).multiply(this.loc(0, -0.04, 0.02, -(ar + el) + 0.4, 0, 0, 1.6)), C(0xffffff));
        } else if (carryKind === 'stick') {
          P.stick.push(this.mA.copy(hand).multiply(this.loc(0, -0.05, 0.05, -(ar + el) + 0.5, 0, 0.3)), C(carry === 'mop' ? 0x6a8aa8 : 0xc9a46a));
        }
      }
    }
    if (carryKind === 'box' || carryKind === 'dishes') {
      const m = this.chain(this.mA, torso, 0, 0.12, 0.2, -lean, 0, 0);
      if (carryKind === 'box') P.crate.push(m, C(0xc49a64)); else P.plates.push(m, C(0xf2ede4));
    }
    if (carryKind === 'sack') P.sack.push(this.chain(this.mA, torso, -0.08, 0.33, -0.04, 0, 0, 0.3), C(0xd8c8a0));
    if (a.umbrella && !sitting) P.umbrella.push(this.chain(this.mA, torso, 0.05, 0.12, 0.06, 0.12, 0, -0.1), C(L.accent));
    // head
    const head = this.chain(this.mA, torso, 0, NECK, 0, hP - lean * 0.5, hY, hR);
    P.head.push(head, C(skin));
    if (this.detail >= 1) {
      const em = this.mB.copy(head).multiply(this.loc(0, 0.137 * (1 - blink), 0, 0, 0, 0, 1));
      // blink: squash eyes vertically
      if (blink < 1) { em.multiply(new THREE.Matrix4().makeScale(1, blink, 1)); }
      P.eyes.push(em, C(0x2a1d16));
      if (this.detail >= 2) P.blush.push(head, C(anim === 'angry' ? 0xd04a3a : 0xf2a090));
    }
    const hat = L.hat;
    const hs = Math.max(0, Math.min(4, L.hairStyle | 0));
    if (hat !== 3) P['hair' + hs].push(head, C(hair));
    else P.hair0.push(head, C(hair));
    if (hat > 0) P['hat' + hat].push(head, C(hat === 3 ? 0xffffff : hat === 4 ? accent : L.accent));
    // shadow + ring
    this.mA.compose(this.v.set(bx, ctx.y, bz), this.q.identity(), this.s.set(sc * (sitting ? 1.15 : 1), 1, sc * (sitting ? 1.15 : 1)));
    P.shadow.push(this.mA, C(0xffffff));
    if (ctx.highlight) P.ring.push(this.mA, C(0xffe08a));
  }
}

export function markHighlight(r: THREE.Object3D) { void r; }
