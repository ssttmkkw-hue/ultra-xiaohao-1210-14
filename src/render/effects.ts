// Particles, floating pop-ups, speech bubbles, rain/snow, vehicles and birds.
import * as THREE from 'three';
import { smokeTex, glowTex, textTex, bubbleTex } from './textures';
import { Builder, M, rbox, cyl, sphere } from './kit';
import type { Truck } from '../sim/state';
import { W, D } from '../sim/world';
import { RNG } from '../sim/rng';

// ------------------------------------------------------------------ particles
interface Pt { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number; drag: number; grav: number }

class PointSystem {
  points: THREE.Points;
  private pos: Float32Array; private col: Float32Array; private siz: Float32Array;
  private list: Pt[] = [];
  constructor(public max: number, tex: THREE.Texture, additive: boolean) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.siz = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uScale: { value: 400 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float uScale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb, vC.a * t.a * max(t.r, 0.0)); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }
  setScale(h: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = h * 0.5; }
  add(p: Partial<Pt> & { x: number; y: number; z: number }) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.2, grow: 0, r: 1, g: 1, b: 1, a: 1, drag: 0, grav: 0, ...p });
  }
  update(dt: number) {
    let n = 0;
    const keep: Pt[] = [];
    for (const p of this.list) {
      p.life += dt;
      if (p.life >= p.max) continue;
      p.vy -= p.grav * dt;
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      keep.push(p);
      const k = p.life / p.max;
      const fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.col[n * 4] = p.r; this.col[n * 4 + 1] = p.g; this.col[n * 4 + 2] = p.b; this.col[n * 4 + 3] = p.a * fade;
      this.siz[n] = p.size + p.grow * p.life;
      n++;
    }
    this.list = keep;
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.size as THREE.BufferAttribute).needsUpdate = true;
  }
  get count() { return this.list.length; }
}

// ------------------------------------------------------------------ pop-ups & bubbles
interface Pop { s: THREE.Sprite; t: number; max: number; vy: number }

export class Effects {
  group = new THREE.Group();
  soft: PointSystem; glow: PointSystem;
  private pops: Pop[] = [];
  private popPool: THREE.Sprite[] = [];
  private bubbles = new Map<number, THREE.Sprite>();
  private bubbleSeen = new Set<number>();
  private rain: THREE.LineSegments; private rainPos: Float32Array; private rainN: number;
  private snow: PointSystem;
  rng = new RNG(77);
  quality: number;

  constructor(quality: number) {
    this.quality = quality;
    this.soft = new PointSystem(quality >= 1 ? 900 : 300, smokeTex(), false);
    this.glow = new PointSystem(quality >= 1 ? 700 : 250, glowTex(), true);
    this.snow = new PointSystem(quality >= 1 ? 1200 : 400, glowTex(), false);
    this.group.add(this.soft.points, this.glow.points, this.snow.points);
    this.rainN = quality >= 2 ? 1400 : quality === 1 ? 900 : 400;
    this.rainPos = new Float32Array(this.rainN * 6);
    for (let i = 0; i < this.rainN; i++) this.seedRain(i, true);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xb8c8d8, transparent: true, opacity: 0.0, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.group.add(this.rain);
  }
  setViewport(h: number) { this.soft.setScale(h); this.glow.setScale(h); this.snow.setScale(h); }

  private seedRain(i: number, any: boolean) {
    const x = Math.random() * W, z = Math.random() * D, y = any ? Math.random() * 9 : 9 + Math.random() * 2;
    const p = this.rainPos;
    p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z; p[i * 6 + 3] = x + 0.05; p[i * 6 + 4] = y + 0.35; p[i * 6 + 5] = z + 0.02;
  }

  // ---- emitters
  puff(x: number, y: number, z: number, opts: { n?: number; color?: number; size?: number; spread?: number; up?: number; life?: number; a?: number } = {}) {
    const c = new THREE.Color(opts.color ?? 0xffffff);
    for (let i = 0; i < (opts.n ?? 6); i++) {
      const s = opts.spread ?? 0.3;
      this.soft.add({ x: x + this.rng.range(-s, s) * 0.3, y, z: z + this.rng.range(-s, s) * 0.3, vx: this.rng.range(-s, s), vy: (opts.up ?? 0.5) * this.rng.range(0.6, 1.2), vz: this.rng.range(-s, s), max: (opts.life ?? 1.4) * this.rng.range(0.7, 1.2), size: (opts.size ?? 0.25) * this.rng.range(0.7, 1.3), grow: (opts.size ?? 0.25) * 0.8, r: c.r, g: c.g, b: c.b, a: opts.a ?? 0.5, drag: 1.2 });
    }
  }
  sparkle(x: number, y: number, z: number, color = 0xffd36a, n = 14, speed = 1.4) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, Math.PI * 2), e = this.rng.range(0.3, 1.2);
      this.glow.add({ x, y, z, vx: Math.cos(a) * speed * Math.cos(e), vy: Math.sin(e) * speed * 1.3, vz: Math.sin(a) * speed * Math.cos(e), max: this.rng.range(0.6, 1.2), size: this.rng.range(0.08, 0.16), r: c.r, g: c.g, b: c.b, a: 1, drag: 2.0, grav: 2.2 });
    }
  }
  confetti(x: number, y: number, z: number, n = 50) {
    const cols = [0xff6b6b, 0xffd166, 0x06d6a0, 0x4cc9f0, 0xf72585, 0xffffff];
    for (let i = 0; i < n; i++) {
      const c = new THREE.Color(cols[i % cols.length]);
      const a = this.rng.range(0, Math.PI * 2);
      this.soft.add({ x, y, z, vx: Math.cos(a) * this.rng.range(0.5, 2.2), vy: this.rng.range(2, 4.5), vz: Math.sin(a) * this.rng.range(0.5, 2.2), max: this.rng.range(1.6, 2.8), size: 0.07, r: c.r, g: c.g, b: c.b, a: 1, drag: 1.6, grav: 3.2 });
    }
  }
  popText(text: string, x: number, y: number, z: number, color = '#ffd35a', stroke = '#6a4210', scale = 1) {
    let s = this.popPool.pop();
    if (!s) { s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false })); s.renderOrder = 10; }
    (s.material as THREE.SpriteMaterial).map = textTex(text, color, stroke);
    (s.material as THREE.SpriteMaterial).needsUpdate = true;
    s.position.set(x, y, z);
    s.scale.set(1.1 * scale, 0.41 * scale, 1);
    this.group.add(s);
    this.pops.push({ s, t: 0, max: 1.6, vy: 0.55 });
  }

  /** handle one simulation FX event */
  fx(kind: string, x: number, z: number, y: number, text?: string, value?: number) {
    switch (kind) {
      case 'coin': this.popText(`+¥${value}`, x, y + 1.3, z); this.sparkle(x, y + 1.0, z, 0xffd36a, 6, 0.8); break;
      case 'refund': this.popText(`-¥${Math.abs(value ?? 0)}`, x, y + 1.3, z, '#ff8a7a', '#5a1a10'); break;
      case 'regular': this.popText('♥ 回头客', x, y + 1.4, z, '#ff9fb5', '#6a1a3a', 0.9); break;
      case 'event': this.sparkle(x, 1.5, z, 0xfff0a0, 30, 2.2); break;
      case 'spark': this.sparkle(x, y + 0.6, z, 0x9ad8ff, 6, 1.6); break;
      case 'hammer': this.puff(x, 0.2, z, { n: 3, color: 0xd8c8a8, size: 0.25, spread: 0.6, up: 0.3 }); break;
      case 'build': case 'buyland': this.puff(x, 0.2, z, { n: 16, color: 0xe8dcc4, size: 0.5, spread: 1.4, up: 0.6, life: 1.8 }); this.sparkle(x, 1, z, 0xffe9a0, 20); break;
      case 'built': case 'upgrade': this.confetti(x, 1.8, z, 60); this.sparkle(x, 1.5, z, 0xfff0b0, 30, 2.4); break;
      case 'place': this.puff(x, 0.15, z, { n: 8, color: 0xf0e6d0, size: 0.25, spread: 0.6, up: 0.4 }); break;
      case 'ding': this.sparkle(x, y + 0.9, z, 0xffe9a0, 8, 1.0); break;
      case 'delivery': this.popText(text ?? '到货', x, y + 1.4, z, '#bfe8ff', '#1a3a5a', 0.9); break;
      case 'stage': this.confetti(x, 3, z, 160); this.confetti(x - 6, 2.5, z, 80); this.confetti(x + 6, 2.5, z, 80); break;
      case 'steam': this.puff(x, y + 0.75, z, { n: 1, color: 0xffffff, size: 0.12, spread: 0.08, up: 0.35, a: 0.35, life: 1.2 }); break;
      case 'smoke': this.puff(x, y + 0.8, z, { n: 1, color: 0xc8c0b8, size: 0.14, spread: 0.1, up: 0.4, a: 0.3 }); break;
      case 'sizzle': this.puff(x, y + 0.7, z, { n: 1, color: 0xf8f4ee, size: 0.12, spread: 0.15, up: 0.45, a: 0.35 }); this.sparkle(x, y + 0.6, z, 0xffa040, 2, 0.6); break;
      case 'wash': this.puff(x, y + 0.6, z, { n: 1, color: 0xdff0ff, size: 0.08, spread: 0.2, up: 0.3, a: 0.5, life: 0.6 }); break;
      case 'petal': { const c = new THREE.Color(0xf49ab0); this.soft.add({ x, y: y + 0.6, z, vx: this.rng.range(-0.3, 0.3), vy: 0.2, vz: this.rng.range(-0.3, 0.3), max: 1.2, size: 0.05, r: c.r, g: c.g, b: c.b, a: 1, grav: 0.5, drag: 1 }); break; }
      case 'crash': this.sparkle(x, y + 0.3, z, 0xffffff, 10, 1.2); this.popText('哐当！', x, y + 1.2, z, '#ffffff', '#7a2a1a', 0.8); break;
      case 'ovenOn': this.sparkle(x, y + 0.5, z, 0xff9040, 6, 0.6); break;
      case 'ready': this.sparkle(x, y + 0.9, z, 0xfff0a0, 4, 0.6); break;
      case 'stocked': this.sparkle(x, y + 0.5, z, 0xc8ffd0, 4, 0.6); break;
    }
  }

  chimney(x: number, y: number, z: number, wind: number, dark = false) {
    this.soft.add({ x, y, z, vx: wind * 0.25 + this.rng.range(-0.04, 0.04), vy: 0.35, vz: this.rng.range(-0.05, 0.05), max: 3.5, size: 0.22, grow: 0.25, r: dark ? 0.35 : 0.85, g: dark ? 0.33 : 0.83, b: dark ? 0.32 : 0.82, a: dark ? 0.6 : 0.32, drag: 0.2 });
  }
  firefly(x: number, y: number, z: number) {
    this.glow.add({ x, y, z, vx: this.rng.range(-0.15, 0.15), vy: this.rng.range(-0.05, 0.08), vz: this.rng.range(-0.15, 0.15), max: this.rng.range(2, 4), size: 0.07, r: 0.8, g: 1, b: 0.45, a: 0.9, drag: 0.1 });
  }
  leaf(x: number, y: number, z: number, color: number) {
    const c = new THREE.Color(color);
    this.soft.add({ x, y, z, vx: this.rng.range(0.05, 0.3), vy: -0.25, vz: this.rng.range(-0.1, 0.1), max: 5, size: 0.06, r: c.r, g: c.g, b: c.b, a: 1, drag: 0.2 });
  }

  // ---- bubbles (one sprite per agent with a bubble)
  bubble(id: number, icon: string, x: number, y: number, z: number, scale: number) {
    let s = this.bubbles.get(id);
    if (!s) { s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })); s.renderOrder = 9; this.bubbles.set(id, s); this.group.add(s); s.userData.icon = ''; }
    if (s.userData.icon !== icon) { (s.material as THREE.SpriteMaterial).map = bubbleTex(icon); (s.material as THREE.SpriteMaterial).needsUpdate = true; s.userData.icon = icon; s.userData.born = performance.now(); }
    const age = (performance.now() - s.userData.born) / 1000;
    const pop = Math.min(1, age * 5);
    const k = (0.42 + Math.sin(age * 3) * 0.01) * scale * (pop < 1 ? 0.6 + pop * 0.4 + Math.sin(pop * Math.PI) * 0.2 : 1);
    s.position.set(x, y, z);
    s.scale.set(k, k, 1);
    this.bubbleSeen.add(id);
  }
  endBubbles() {
    for (const [id, s] of this.bubbles) if (!this.bubbleSeen.has(id)) { this.group.remove(s); (s.material as THREE.Material).dispose(); this.bubbles.delete(id); }
    this.bubbleSeen.clear();
  }

  update(dt: number, rain: number, snow: number, wind: number) {
    this.soft.update(dt); this.glow.update(dt); this.snow.update(dt);
    for (const p of [...this.pops]) {
      p.t += dt;
      p.s.position.y += p.vy * dt * (1 - p.t / p.max);
      const m = p.s.material as THREE.SpriteMaterial;
      m.opacity = p.t < 0.2 ? p.t / 0.2 : 1 - Math.max(0, (p.t - 1.0) / (p.max - 1.0));
      if (p.t >= p.max) { this.group.remove(p.s); this.pops.splice(this.pops.indexOf(p), 1); this.popPool.push(p.s); }
    }
    // rain
    const rm = this.rain.material as THREE.LineBasicMaterial;
    rm.opacity = Math.min(0.32, rain * 0.35);
    this.rain.visible = rain > 0.02;
    if (this.rain.visible) {
      const n = Math.floor(this.rainN * Math.min(1, rain * 1.2));
      const p = this.rainPos;
      const fall = (9 + rain * 4) * dt;
      for (let i = 0; i < this.rainN; i++) {
        if (i >= n) { p[i * 6 + 1] = p[i * 6 + 4] = -10; continue; }
        p[i * 6 + 1] -= fall; p[i * 6 + 4] -= fall; p[i * 6] += wind * 0.6 * dt; p[i * 6 + 3] += wind * 0.6 * dt;
        if (p[i * 6 + 1] < 0.05) {
          if (Math.random() < 0.08 && this.soft.count < this.soft.max - 50) this.soft.add({ x: p[i * 6], y: 0.12, z: p[i * 6 + 2], vy: 0.3, max: 0.25, size: 0.05, grow: 0.3, r: 0.85, g: 0.9, b: 1, a: 0.35 });
          this.seedRain(i, false);
        }
      }
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    // snow
    if (snow > 0.02) {
      const want = snow * 18 * dt * (this.quality >= 1 ? 1 : 0.4) * 60;
      for (let i = 0; i < want; i++) this.snow.add({ x: Math.random() * W, y: 7 + Math.random() * 2, z: Math.random() * D, vx: wind * 0.3, vy: -0.6 - Math.random() * 0.3, vz: 0, max: 12, size: 0.07 + Math.random() * 0.05, r: 1, g: 1, b: 1, a: 0.9 });
    }
  }
}

// ------------------------------------------------------------------ vehicles
function truckModel(color: number): THREE.Group {
  const b = new Builder();
  // box body (rear) + cab (front +x)
  b.add('plain', rbox(1.5, 0.82, 0.86, 0.05, 2), M(-0.25, 0.62, 0), 0xf1ebe0);
  b.add('plain', rbox(1.52, 0.18, 0.88, 0.04, 1), M(-0.25, 0.32, 0), color);
  b.add('plain', rbox(0.66, 0.66, 0.84, 0.12, 3), M(0.85, 0.55, 0), color);
  b.add('glass', rbox(0.04, 0.3, 0.72, 0.02, 1), M(1.17, 0.7, 0, 0, 0, 0.25), 0x9ab8c8);
  b.add('glass', rbox(0.36, 0.26, 0.02, 0.02, 1), M(0.86, 0.7, 0.425), 0x9ab8c8);
  b.add('glass', rbox(0.36, 0.26, 0.02, 0.02, 1), M(0.86, 0.7, -0.425), 0x9ab8c8);
  b.add('metal', rbox(0.1, 0.12, 0.84, 0.03, 1), M(1.19, 0.3, 0), 0x888888);
  b.add('glow', rbox(0.03, 0.08, 0.12, 0.02, 1), M(1.2, 0.42, 0.3), 0xfff4d0);
  b.add('glow', rbox(0.03, 0.08, 0.12, 0.02, 1), M(1.2, 0.42, -0.3), 0xfff4d0);
  for (const x of [-0.6, 0.75]) for (const z of [-0.42, 0.42]) {
    b.add('dark', cyl(0.17, 0.17, 0.12, 14), M(x, 0.17, z, 0, Math.PI / 2), 0x1e1e1e);
    b.add('metal', cyl(0.08, 0.08, 0.13, 10), M(x, 0.17, z, 0, Math.PI / 2), 0xbbbbbb);
  }
  // logo stripe
  b.add('plain', rbox(0.9, 0.12, 0.01, 0.02, 1), M(-0.25, 0.7, 0.435), color);
  b.add('plain', rbox(0.9, 0.12, 0.01, 0.02, 1), M(-0.25, 0.7, -0.435), color);
  const g = b.build();
  const w = new THREE.Group(); w.add(g);
  return w;
}
function carModel(color: number): THREE.Group {
  const b = new Builder();
  b.add('plain', rbox(1.25, 0.34, 0.66, 0.12, 3), M(0, 0.3, 0), color);
  b.add('plain', rbox(0.66, 0.3, 0.6, 0.12, 3), M(-0.08, 0.56, 0), color);
  b.add('glass', rbox(0.68, 0.2, 0.62, 0.08, 2), M(-0.08, 0.58, 0), 0x9ab8c8);
  for (const x of [-0.4, 0.4]) for (const z of [-0.32, 0.32]) b.add('dark', cyl(0.13, 0.13, 0.1, 12), M(x, 0.13, z, 0, Math.PI / 2), 0x1e1e1e);
  b.add('glow', sphere(0.05, 8, 6), M(0.62, 0.35, 0.22), 0xfff4d0); b.add('glow', sphere(0.05, 8, 6), M(0.62, 0.35, -0.22), 0xfff4d0);
  const g = new THREE.Group(); g.add(b.build()); return g;
}
function bikeModel(color: number): THREE.Group {
  const b = new Builder();
  for (const x of [-0.22, 0.22]) b.add('dark', new THREE.TorusGeometry(0.14, 0.014, 6, 16), M(x, 0.15, 0), 0x222222);
  b.add('plain', cyl(0.014, 0.014, 0.46, 5), M(0, 0.24, 0, 0, 0, Math.PI / 2 - 0.15), color);
  b.add('plain', cyl(0.014, 0.014, 0.28, 5), M(-0.05, 0.24, 0, 0, 0, 0.5), color);
  // rider (simple stylised)
  b.add('fabric', rbox(0.14, 0.26, 0.16, 0.05, 2), M(-0.05, 0.55, 0, 0, 0, -0.25), 0x4a6a8a);
  b.add('plain', sphere(0.085, 10, 8), M(0.0, 0.75, 0), 0xf0c8a0);
  b.add('plain', sphere(0.09, 10, 6), M(-0.01, 0.79, 0, 0, 0, 0, 1, 0.6, 1), 0x3a2a20);
  b.add('fabric', rbox(0.06, 0.22, 0.06, 0.02, 1), M(0.02, 0.35, 0.06, 0, 0, 0.4), 0x2a3a4a);
  b.add('plain', rbox(0.16, 0.12, 0.14, 0.02, 1), M(0.28, 0.34, 0), 0xc9a06a);
  const g = new THREE.Group(); g.add(b.build()); return g;
}

interface Ambient { g: THREE.Group; x: number; z: number; dir: number; v: number; kind: string; wait: number }

export class Traffic {
  group = new THREE.Group();
  private trucks = new Map<number, THREE.Group>();
  private ambient: Ambient[] = [];
  private nextSpawn = 2;
  rng = new RNG(31);
  headlights: THREE.Vector3[] = [];

  sync(trucks: Truck[], dt: number, gameSpeed: number, night: number, pedOnCrossing: boolean, density: number) {
    const seen = new Set<number>();
    this.headlights = [];
    for (const t of trucks) {
      seen.add(t.id);
      let g = this.trucks.get(t.id);
      if (!g) { g = truckModel(t.color); this.trucks.set(t.id, g); this.group.add(g); }
      const px = g.position.x;
      g.position.set(t.x + 1.1, 0, t.z);
      const moving = Math.abs(px - g.position.x) > 1e-4;
      g.rotation.z = moving ? Math.sin(performance.now() * 0.02) * 0.004 : 0;
      if (night > 0.3) this.headlights.push(new THREE.Vector3(t.x + 2.4, 0.4, t.z));
    }
    for (const [id, g] of this.trucks) if (!seen.has(id)) { this.group.remove(g); this.trucks.delete(id); }
    // ambient bikes & cars (visual only), yield to pedestrians at the crosswalk
    this.nextSpawn -= dt * gameSpeed;
    if (this.nextSpawn <= 0 && this.ambient.length < 5) {
      this.nextSpawn = this.rng.range(6, 16) / Math.max(0.3, density);
      const dir = this.rng.chance(0.5) ? 1 : -1;
      const kind = this.rng.chance(0.55) ? 'bike' : 'car';
      const col = this.rng.pick([0x7a9ab8, 0xc85a4a, 0xe8d8b0, 0x5a7a5a, 0xf2c14e, 0x8a6aa0]);
      const g = kind === 'bike' ? bikeModel(col) : carModel(col);
      const z = dir > 0 ? 14.45 : 12.7;
      g.rotation.y = dir > 0 ? 0 : Math.PI;
      this.group.add(g);
      this.ambient.push({ g, x: dir > 0 ? -2 : W + 2, z, dir, v: kind === 'bike' ? 1.0 : 1.6, kind, wait: 0 });
    }
    for (const a of [...this.ambient]) {
      let v = a.v;
      const nextX = a.x + a.dir * 1.0;
      if (pedOnCrossing && ((a.dir > 0 && a.x < 18.3 && nextX > 17.9) || (a.dir < 0 && a.x > 21.7 && nextX < 22.1))) v = 0;
      // don't drive through a parked delivery truck
      for (const t of trucks) if (a.dir > 0 && Math.abs(a.z - t.z) < 0.9 && a.x < t.x && a.x + 1.2 > t.x - 0.2) v = 0;
      for (const o of this.ambient) if (o !== a && o.dir === a.dir && (o.x - a.x) * a.dir > 0 && Math.abs(o.x - a.x) < 1.6) v = Math.min(v, 0);
      a.x += a.dir * v * dt * gameSpeed * 0.9;
      a.g.position.set(a.x, 0, a.z);
      if (night > 0.3 && a.kind === 'car') this.headlights.push(new THREE.Vector3(a.x + a.dir * 0.8, 0.35, a.z));
      if (a.x < -3 || a.x > W + 3) { this.group.remove(a.g); this.ambient.splice(this.ambient.indexOf(a), 1); }
    }
  }
}

// ------------------------------------------------------------------ birds
export class Birds {
  group = new THREE.Group();
  private flock: THREE.InstancedMesh;
  private pigeons: THREE.InstancedMesh;
  private pg: { x: number; z: number; tx: number; tz: number; hop: number; fly: number; h: number }[] = [];
  private fl: { cx: number; cz: number; r: number; a: number; s: number; h: number }[] = [];
  rng = new RNG(8);
  private m = new THREE.Matrix4();
  constructor() {
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.08, -0.16, 0.02, -0.02, 0, 0, -0.06, 0, 0, 0.08, 0, 0, -0.06, 0.16, 0.02, -0.02], 3));
    wing.computeVertexNormals();
    this.flock = new THREE.InstancedMesh(wing, new THREE.MeshStandardMaterial({ color: 0x3a3632, side: THREE.DoubleSide }), 14);
    for (let i = 0; i < 14; i++) this.fl.push({ cx: 20 + this.rng.range(-8, 8), cz: 12 + this.rng.range(-5, 5), r: this.rng.range(5, 11), a: this.rng.range(0, 6.28), s: this.rng.range(0.25, 0.4), h: this.rng.range(5, 8) });
    const body = new THREE.SphereGeometry(0.06, 8, 6); body.scale(0.8, 0.75, 1.3);
    const head = new THREE.SphereGeometry(0.035, 8, 6); head.translate(0, 0.05, 0.07);
    const pgeo = mergeTwo(body, head);
    this.pigeons = new THREE.InstancedMesh(pgeo, new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.8 }), 8);
    this.pigeons.castShadow = true;
    for (let i = 0; i < 8; i++) { const x = this.rng.range(17, 23), z = this.rng.range(19, 23); this.pg.push({ x, z, tx: x, tz: z, hop: 0, fly: 0, h: 0 }); }
    this.group.add(this.flock, this.pigeons);
  }
  update(dt: number, t: number, agents: { x: number; z: number }[], night: number, rain: number) {
    const show = night < 0.6 && rain < 0.5;
    this.flock.visible = show;
    for (let i = 0; i < this.fl.length; i++) {
      const f = this.fl[i];
      f.a += f.s * dt * 0.4;
      const x = f.cx + Math.cos(f.a) * f.r, z = f.cz + Math.sin(f.a) * f.r * 0.6, y = f.h + Math.sin(t * 0.7 + i) * 0.3;
      const flap = Math.sin(t * 12 + i * 2) * 0.6;
      this.m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -f.a, flap * 0.2)), new THREE.Vector3(1, 1 + flap, 1));
      this.flock.setMatrixAt(i, this.m);
    }
    this.flock.instanceMatrix.needsUpdate = true;
    this.pigeons.visible = night < 0.5;
    for (let i = 0; i < this.pg.length; i++) {
      const p = this.pg[i];
      if (p.fly > 0) {
        p.fly -= dt;
        p.x += (p.tx - p.x) * dt * 1.2; p.z += (p.tz - p.z) * dt * 1.2; p.h = Math.sin(Math.min(1, p.fly / 1.5) * Math.PI) * 1.6;
      } else {
        p.h = 0;
        p.hop -= dt;
        if (p.hop <= 0) { p.hop = this.rng.range(0.6, 2.5); p.tx = p.x + this.rng.range(-0.3, 0.3); p.tz = p.z + this.rng.range(-0.3, 0.3); }
        p.x += (p.tx - p.x) * dt * 2; p.z += (p.tz - p.z) * dt * 2;
        for (const a of agents) if (Math.abs(a.x - p.x) < 0.7 && Math.abs(a.z - p.z) < 0.7) { p.fly = 1.5; p.tx = this.rng.range(16.5, 23.5); p.tz = this.rng.range(18.5, 23.5); break; }
      }
      const peck = p.fly > 0 ? 0 : Math.max(0, Math.sin(t * 6 + i * 3)) * 0.4;
      this.m.compose(new THREE.Vector3(p.x, 0.1 + p.h + 0.04, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(peck, Math.atan2(p.tx - p.x, p.tz - p.z), 0)), new THREE.Vector3(1, 1, 1));
      this.pigeons.setMatrixAt(i, this.m);
    }
    this.pigeons.instanceMatrix.needsUpdate = true;
  }
}
function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const x = a.toNonIndexed(), y = b.toNonIndexed();
  const pos = new Float32Array(x.attributes.position.count * 3 + y.attributes.position.count * 3);
  pos.set(x.attributes.position.array as Float32Array, 0); pos.set(y.attributes.position.array as Float32Array, x.attributes.position.count * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
