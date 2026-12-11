// Syncs simulation state into the 3D scene every frame: buildings (with cutaway), furniture
// contents, props, characters, vehicles, effects, lighting and the day/night cycle.
import * as THREE from 'three';
import type { Game } from '../sim/game';
import { propCenter, propSpot, MIN_PER_SEC } from '../sim/game';
import type { Building, Furniture } from '../sim/building';
import { bToWorld, bFoot, furnWorld, spotWorld, fdef, invTotal, storageCap } from '../sim/building';
import { FURN, PROPS, SHOPS } from '../sim/defs';
import { RES } from '../sim/nav';
import { W, D, T } from '../sim/world';
import type { AgentBase, Customer, Staff } from '../sim/state';
import { Engine } from './engine';
import { CameraRig } from './camera';
import { Ground, tileH } from './ground';
import { buildBuilding, buildConstruction, type BuildingView, WALL_H } from './buildings';
import { buildFurniture, dishSpot, productGeo, prodMat, type FurnView } from './furniture';
import { buildProp, stringLightGeo, type PropView } from './props';
import { Crowd } from './characters';
import { Effects, Traffic, Birds } from './effects';
import { mats, GLOBAL, disposeGroup } from './kit';
import { glowTex } from './textures';

const FLOOR_Y = 0.09;
const BASE_Y = 0.07;

interface BRec { b: Building; view: BuildingView | null; con: THREE.Group | null; conKey: number; key: string; furn: Map<number, { f: Furniture; v: FurnView; key: string }>; fg: THREE.Group; dishMeshes: THREE.Group; doorOpen: number; topLift: number }

export type Pick = { kind: 'building'; id: number } | { kind: 'agent'; id: number } | { kind: 'prop'; id: number } | { kind: 'ground'; x: number; z: number } | null;

export class View {
  engine: Engine;
  rig: CameraRig;
  ground: Ground;
  crowd: Crowd;
  fx: Effects;
  traffic = new Traffic();
  birds = new Birds();
  private recs = new Map<number, BRec>();
  private props = new Map<number, { v: PropView; key: string }>();
  private stringGroup = new THREE.Group();
  private stringKey = '';
  private litter: THREE.InstancedMesh;
  private lampPts: THREE.Points;
  private lampPos: Float32Array;
  private pools: THREE.InstancedMesh;
  private plights: THREE.PointLight[] = [];
  private agentMem = new Map<number, { x: number; z: number; dist: number; moving: number }>();
  private fxCursor = 0;
  private time = 0;
  selected: Pick = null;
  hover: Pick = null;
  cutaway: 'auto' | 'on' | 'off' = 'auto';
  private selBox: THREE.LineSegments;
  ghost = new THREE.Group();
  dayNight = { night: 0, warm: 0 };
  private chimAcc = 0;
  private seasonTint = new THREE.Color(1, 1, 1);
  private ray = new THREE.Raycaster();

  constructor(public game: Game, canvas: HTMLCanvasElement, quality: 0 | 1 | 2) {
    this.engine = new Engine(canvas, quality);
    const sc = this.engine.scene;
    this.rig = new CameraRig(this.engine.camera, canvas);
    this.ground = new Ground(quality);
    sc.add(this.ground.group);
    this.crowd = new Crowd(220, quality);
    sc.add(this.crowd.group);
    this.fx = new Effects(quality);
    sc.add(this.fx.group);
    sc.add(this.traffic.group, this.birds.group, this.stringGroup, this.ghost);
    // litter
    const lg = new THREE.IcosahedronGeometry(0.05, 0); lg.scale(1, 0.6, 1);
    this.litter = new THREE.InstancedMesh(lg, new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.9 }), 80);
    this.litter.count = 0; sc.add(this.litter);
    // night lamp glows (one draw call) and light pools on the ground
    this.lampPos = new Float32Array(400 * 3);
    const lgeo = new THREE.BufferGeometry(); lgeo.setAttribute('position', new THREE.BufferAttribute(this.lampPos, 3));
    this.lampPts = new THREE.Points(lgeo, new THREE.PointsMaterial({ map: glowTex(), size: 0.9, color: 0xffc777, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    this.lampPts.frustumCulled = false; this.lampPts.renderOrder = 4;
    sc.add(this.lampPts);
    const poolGeo = new THREE.PlaneGeometry(1, 1); poolGeo.rotateX(-Math.PI / 2);
    this.pools = new THREE.InstancedMesh(poolGeo, new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xffb060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }), 200);
    this.pools.count = 0; this.pools.renderOrder = 1; sc.add(this.pools);
    const nl = quality >= 2 ? 8 : quality === 1 ? 5 : 2;
    for (let i = 0; i < nl; i++) { const l = new THREE.PointLight(0xffb870, 0, 4.2, 1.6); this.plights.push(l); sc.add(l); }
    // selection box
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 3 * 2 * 3), 3));
    this.selBox = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, depthTest: false }));
    this.selBox.renderOrder = 20; this.selBox.visible = false; sc.add(this.selBox);
    this.fxCursor = game.fx.length;
  }

  heightAt(x: number, z: number): number {
    for (const r of this.recs.values()) {
      const b = r.b;
      if (b.type === 'stall' || b.construct > 0) continue;
      const [fw, fd] = bFoot(b);
      const cx = x * RES, cz = z * RES;
      if (cx >= b.ox && cx < b.ox + fw && cz >= b.oz && cz < b.oz + fd) return FLOOR_Y;
    }
    return tileH(this.game.tiles, Math.floor(x), Math.floor(z));
  }

  // ------------------------------------------------------------ buildings
  private syncBuildings() {
    const g = this.game;
    const sc = this.engine.scene;
    const seen = new Set<number>();
    for (const b of g.buildings) {
      seen.add(b.id);
      let r = this.recs.get(b.id);
      if (!r) {
        r = { b, view: null, con: null, conKey: -1, key: '', furn: new Map(), fg: new THREE.Group(), dishMeshes: new THREE.Group(), doorOpen: 0, topLift: 0 };
        sc.add(r.fg); r.fg.add(r.dishMeshes);
        this.recs.set(b.id, r);
      }
      r.b = b;
      const origin = bToWorld(b, 0, 0);
      if (b.construct > 0) {
        const total = 150;
        const prog = Math.max(0, Math.min(1, 1 - b.construct / total));
        const k = Math.floor(prog * 8);
        if (r.view) { sc.remove(r.view.group); disposeGroup(r.view.group); r.view = null; r.key = ''; }
        if (k !== r.conKey) {
          if (r.con) { sc.remove(r.con); disposeGroup(r.con); }
          r.con = buildConstruction(b, prog); r.conKey = k; sc.add(r.con);
        }
        r.con!.position.set(origin.x, BASE_Y - 0.06, origin.z); r.con!.rotation.y = b.rot * Math.PI / 2;
        r.fg.visible = false;
        continue;
      }
      if (r.con) { sc.remove(r.con); disposeGroup(r.con); r.con = null; r.conKey = -1; }
      const key = `${b.type}|${b.level}|${b.rot}|${b.ox}|${b.oz}|${b.w}|${b.d}|${b.name}`;
      if (key !== r.key) {
        if (r.view) { sc.remove(r.view.group); disposeGroup(r.view.group); }
        r.view = buildBuilding(b);
        r.key = key;
        sc.add(r.view.group);
      }
      const v = r.view!;
      v.group.position.set(origin.x, b.type === 'stall' ? 0.0 : BASE_Y, origin.z);
      v.group.rotation.y = b.rot * Math.PI / 2;
      r.fg.visible = true;
      this.syncFurniture(r);
    }
    for (const [id, r] of this.recs) if (!seen.has(id)) {
      if (r.view) { sc.remove(r.view.group); disposeGroup(r.view.group); }
      if (r.con) { sc.remove(r.con); disposeGroup(r.con); }
      sc.remove(r.fg); disposeGroup(r.fg);
      this.recs.delete(id);
    }
  }

  private syncFurniture(r: BRec) {
    const b = r.b;
    const seen = new Set<number>();
    const yb = b.type === 'stall' ? tileH(this.game.tiles, Math.floor(bToWorld(b, 1, 1).x), Math.floor(bToWorld(b, 1, 1).z)) : FLOOR_Y;
    for (const f of b.furniture) {
      seen.add(f.id);
      if (b.type === 'stall' && f.def === 'cart') continue; // the cart is part of the stall model
      let fr = r.furn.get(f.id);
      const key = `${f.def}|${f.products.join(',')}|${f.tier}`;
      if (!fr || fr.key !== key) {
        if (fr) { r.fg.remove(fr.v.group); disposeGroup(fr.v.group); }
        fr = { f, v: buildFurniture(b, f, b.type), key };
        r.fg.add(fr.v.group);
        r.furn.set(f.id, fr);
      }
      fr.f = f;
      const w = furnWorld(b, f);
      fr.v.group.position.set(w.x, yb, w.z);
      fr.v.group.rotation.y = w.rot * Math.PI / 2;
      // dynamic contents
      for (const d of fr.v.displays) d.mesh.count = Math.min(d.slots.length, Math.max(0, Math.round(f.stock[d.pid] ?? 0)));
      if (fr.v.glow) {
        const m = fr.v.glow.material as THREE.MeshBasicMaterial;
        let on = 0;
        if (f.def === 'oven') on = f.bake ? 0.85 + Math.sin(this.time * 7) * 0.1 : 0.12;
        else for (const sid of b.staff) { const s = this.game.staff.get(sid); if (s && s.anim === 'cook' && Math.hypot(s.x - w.x, s.z - w.z) < 1.2) on = 0.9; }
        m.opacity += (on - m.opacity) * 0.1;
      }
      if (fr.v.crates) {
        const cap = storageCap(b), tot = invTotal(b);
        const n = Math.min(12, Math.ceil((tot / Math.max(1, cap)) * 12));
        const cm = fr.v.crates;
        const m = new THREE.Matrix4();
        for (let i = 0; i < n; i++) {
          const shelf = Math.floor(i / 4), k = i % 4;
          m.compose(new THREE.Vector3(-0.3 + (k % 2) * 0.32 + (shelf % 2) * 0.04, 0.13 + shelf * 0.32, -0.15 + Math.floor(k / 2) * 0.32), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i * 37 % 7 - 3) * 0.04), new THREE.Vector3(0.28, 0.17, 0.26));
          cm.setMatrixAt(i, m);
          cm.setColorAt(i, new THREE.Color().setHSL(0.08 + (i % 3) * 0.02, 0.45, 0.55 + (i % 2) * 0.08));
        }
        cm.count = n; cm.instanceMatrix.needsUpdate = true; if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
      }
      if (fr.v.pickup) {
        const items = f.def === 'pass' ? b.orders.filter((o) => o.state === 'ready') : fdef(f).role === 'counter' ? b.pickup : [];
        const n = Math.min(6, items.length);
        const m = new THREE.Matrix4();
        for (let i = 0; i < n; i++) { m.makeTranslation(-0.35 + i * 0.16, f.def === 'pass' ? 0.45 : 0.44, 0.15); fr.v.pickup.setMatrixAt(i, m); }
        fr.v.pickup.count = n; fr.v.pickup.instanceMatrix.needsUpdate = true;
      }
      if (f.broken && Math.random() < 0.08) this.fx.puff(w.x, yb + 0.6, w.z, { n: 1, color: 0x555555, size: 0.2, up: 0.5, a: 0.5 });
    }
    for (const [id, fr] of r.furn) if (!seen.has(id)) { r.fg.remove(fr.v.group); disposeGroup(fr.v.group); r.furn.delete(id); }
    // dishes on tables (rebuilt cheaply each frame from a small pool)
    const dm = r.dishMeshes;
    let di = 0;
    for (const f of b.furniture) {
      if (FURN[f.def].role !== 'table') continue;
      const w = furnWorld(b, f);
      f.dishes.forEach((pid, si) => {
        if (!pid) return;
        let mesh = dm.children[di] as THREE.Mesh | undefined;
        if (!mesh) { mesh = new THREE.Mesh(productGeo(pid), prodMat()); mesh.castShadow = true; dm.add(mesh); }
        if (mesh.userData.pid !== pid) { mesh.geometry = productGeo(pid); mesh.userData.pid = pid; }
        const p = dishSpot(f, si);
        const a = w.rot * Math.PI / 2;
        mesh.position.set(w.x + p.x * Math.cos(a) + p.z * Math.sin(a), yb + p.y, w.z - p.x * Math.sin(a) + p.z * Math.cos(a));
        mesh.scale.setScalar(1.25);
        mesh.visible = true;
        di++;
      });
    }
    for (let i = di; i < dm.children.length; i++) dm.children[i].visible = false;
  }

  /** wall cutaway & roof lifting so interiors stay visible */
  private updateCutaway(dt: number) {
    const cam = this.engine.camera.position;
    const dist = this.rig.smoothedDist;
    const autoCut = this.cutaway === 'on' || (this.cutaway === 'auto' && dist < 26);
    for (const r of this.recs.values()) {
      const v = r.view; if (!v) continue;
      const b = r.b;
      const [fw, fd] = bFoot(b);
      const cx = (b.ox + fw / 2) / RES, cz = (b.oz + fd / 2) / RES;
      const sel = this.selected?.kind === 'building' && this.selected.id === b.id;
      const cutThis = autoCut || sel;
      for (let s = 0; s < v.sides.length; s++) {
        const face = (s + b.rot) & 3;
        const n = [[0, 1], [1, 0], [0, -1], [-1, 0]][face];
        const toCam = (cam.x - cx) * n[0] + (cam.z - cz) * n[1];
        const want = cutThis && toCam > 0.5 ? 1 : 0;
        v.cut[s] += (want - v.cut[s]) * Math.min(1, dt * 6);
        const k = v.cut[s];
        v.sides[s].scale.y = 1 - k * 0.82;
        v.sides[s].visible = true;
        if (s === 0) { v.front.visible = k < 0.5; }
      }
      // roof lifts away when looking inside
      const wantTop = cutThis ? 1 : 0;
      v.topFade += (wantTop - v.topFade) * Math.min(1, dt * 5);
      v.top.position.y = v.topFade * 1.6;
      v.top.visible = v.topFade < 0.6;
      // doors open when someone is near
      if (v.door) {
        const leaves = v.door.userData.leaves as THREE.Object3D[];
        const o = b._doorOut;
        let near = false;
        if (o) for (const a of this.game.agents.values()) { if (Math.abs(a.x - o.x) < 1.0 && Math.abs(a.z - o.z) < 1.4) { near = true; break; } }
        r.doorOpen += ((near ? 1 : 0) - r.doorOpen) * Math.min(1, dt * 6);
        leaves[0].rotation.y = -r.doorOpen * 1.3; leaves[1].rotation.y = r.doorOpen * 1.3;
      }
      const blade = v.front.userData.blade as THREE.Object3D | undefined;
      const sw = blade?.userData?.swing as THREE.Object3D | undefined;
      if (sw) sw.rotation.x = Math.sin(this.time * 1.7 + b.id) * 0.08 * (0.4 + GLOBAL.uWind.value);
    }
  }

  // ------------------------------------------------------------ props
  private syncProps() {
    const g = this.game, sc = this.engine.scene;
    const seen = new Set<number>();
    let sk = '';
    for (const p of g.props) {
      seen.add(p.id);
      let r = this.props.get(p.id);
      const key = p.def;
      if (!r || r.key !== key) {
        if (r) { sc.remove(r.v.group); disposeGroup(r.v.group); }
        r = { v: buildProp(p.def, p.id), key };
        this.props.set(p.id, r);
        sc.add(r.v.group);
      }
      const c = propCenter(p);
      r.v.group.position.set(c.x, tileH(g.tiles, Math.floor(c.x), Math.floor(c.z)), c.z);
      r.v.group.rotation.y = p.rot * Math.PI / 2;
      if (p.def === 'stringlights') sk += `${p.id}:${p.x},${p.z};`;
      if (r.v.anim) r.v.anim.rotation.y = Math.sin(this.time * 0.8 + p.id) * 0.03;
    }
    for (const [id, r] of this.props) if (!seen.has(id)) { sc.remove(r.v.group); disposeGroup(r.v.group); this.props.delete(id); }
    if (sk !== this.stringKey) { this.stringKey = sk; this.buildStrings(); }
  }
  private stringBulbs: THREE.Vector3[] = [];
  private buildStrings() {
    while (this.stringGroup.children.length) { const c = this.stringGroup.children.pop()!; disposeGroup(c); }
    this.stringBulbs = [];
    const poles = this.game.props.filter((p) => p.def === 'stringlights').map((p) => { const c = propCenter(p); return new THREE.Vector3(c.x, tileH(this.game.tiles, Math.floor(c.x), Math.floor(c.z)) + 1.88, c.z); });
    const mat = new THREE.MeshStandardMaterial({ color: 0x222222 });
    const bulbMat = mats().glow;
    const done = new Set<string>();
    for (let i = 0; i < poles.length; i++) {
      // connect to the two nearest poles (and to nearby shop fronts)
      const near = poles.map((p, j) => ({ j, d: p.distanceTo(poles[i]) })).filter((x) => x.j !== i && x.d < 9).sort((a, b) => a.d - b.d).slice(0, 2);
      for (const n of near) {
        const k = [Math.min(i, n.j), Math.max(i, n.j)].join('-');
        if (done.has(k)) continue;
        done.add(k);
        const { wire, bulbs } = stringLightGeo(poles[i], poles[n.j], 0.3);
        this.stringGroup.add(new THREE.Mesh(wire, mat));
        const bg = new THREE.SphereGeometry(0.035, 6, 4);
        const im = new THREE.InstancedMesh(bg, bulbMat, bulbs.length);
        bulbs.forEach((b, bi) => { im.setMatrixAt(bi, new THREE.Matrix4().makeTranslation(b.x, b.y, b.z)); im.setColorAt(bi, new THREE.Color([0xffe2a0, 0xffb0a0, 0xfff6d0, 0xa0d8ff][bi % 4])); });
        this.stringGroup.add(im);
        this.stringBulbs.push(...bulbs);
      }
    }
  }

  // ------------------------------------------------------------ characters
  private syncAgents(dtReal: number, gameDt: number) {
    const g = this.game;
    const crowd = this.crowd;
    crowd.begin();
    const seen = new Set<number>();
    const tAnim = this.time;
    const selId = this.selected?.kind === 'agent' ? this.selected.id : -1;
    for (const a of g.agents.values()) {
      if (!a.visible) continue;
      seen.add(a.id);
      let mem = this.agentMem.get(a.id);
      if (!mem) { mem = { x: a.x, z: a.z, dist: Math.random() * 3, moving: 0 }; this.agentMem.set(a.id, mem); }
      const d = Math.hypot(a.x - mem.x, a.z - mem.z);
      mem.dist += d < 1 ? d : 0;
      const speedNow = dtReal > 0 ? d / dtReal : 0;
      mem.moving = d > 1e-4 ? 1 : Math.max(0, mem.moving - dtReal * 6);
      mem.x = a.x; mem.z = a.z;
      let seatH: number | null = null, hipBack = 0;
      let y = this.heightAt(a.x, a.z);
      const c = a as Customer;
      const sitAnim = a.anim === 'sit' || a.anim === 'eat' || a.anim === 'rest';
      if (a.kind === 'customer' && c.seat && sitAnim && a.pathI >= a.path.length) {
        if (c.seat.kind === 'f') { seatH = 0.175; y = this.heightAt(a.x, a.z); }
        else {
          const p = g.props.find((x) => x.id === c.seat!.f);
          if (p) { const def = p.def; seatH = def === 'fountain' ? 0.32 : def === 'parasol' ? 0.185 : 0.215; hipBack = def === 'bench' ? 0.2 : def === 'fountain' ? 0.1 : 0.0; if (def === 'parasol') hipBack = 0; }
        }
      }
      const st = a as Staff;
      if (a.kind === 'staff' && st.state === 'break' && (st as any)._breakSeat && a.pathI >= a.path.length) {
        const [pid, si] = (st as any)._breakSeat;
        const p = g.props.find((x) => x.id === pid);
        if (p) { const sp = propSpot(p, si); if (Math.hypot(sp.x - a.x, sp.z - a.z) < 0.2) { seatH = p.def === 'fountain' ? 0.32 : 0.215; hipBack = p.def === 'bench' ? 0.2 : 0.1; } }
      }
      const isStaff = a.kind === 'staff' || a.kind === 'courier';
      let accent = a.look.accent;
      if (a.kind === 'staff') { const b = g.building(st.shop); if (b) accent = parseInt(SHOPS[b.type].palette.accent.slice(1), 16); }
      crowd.draw(a, { y, seatH, hipBack, dist: mem.dist, t: tAnim, moving: mem.moving > 0.5, speedK: Math.min(1.2, speedNow / Math.max(0.2, 0.5 * g.speed)), highlight: a.id === selId, dim: 1 }, accent, isStaff);
      if (a.bubble) this.fx.bubble(a.id, a.bubble.icon, a.x, y + (seatH !== null ? 1.05 : 1.28) * a.look.height, a.z, 1);
    }
    crowd.end();
    this.fx.endBubbles();
    for (const id of this.agentMem.keys()) if (!seen.has(id)) this.agentMem.delete(id);
    void gameDt;
  }

  // ------------------------------------------------------------ lighting & time of day
  private updateLighting() {
    const g = this.game, e = this.engine;
    const h = g.hour;
    const season = g.season;
    const rise = [6, 5.2, 6.2, 7][season], set = [18.6, 19.8, 18.2, 17.4][season];
    const maxEl = [0.95, 1.1, 0.85, 0.6][season];
    const k = (h - rise) / (set - rise);
    const day = k > 0 && k < 1;
    const el = day ? Math.sin(k * Math.PI) * maxEl : -0.2;
    const az = Math.PI * (day ? k : 0.5);
    const sinEl = Math.sin(el);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.max(0.12, sinEl), 0.55 * Math.sin(az) * Math.cos(el) + 0.35).normalize();
    const twilight = THREE.MathUtils.smoothstep(sinEl, -0.15, 0.25);
    const night = 1 - twilight;
    const golden = day ? Math.max(0, 1 - sinEl / 0.45) : 0;
    const cloud = g.cloud, rain = g.rain, snow = g.snow;
    const overcast = Math.max(cloud * 0.8, rain);
    const sunCol = new THREE.Color(0xfff2de).lerp(new THREE.Color(0xff9a52), golden * 0.85);
    e.sun.color.copy(sunCol);
    e.sun.intensity = (day ? 2.7 * THREE.MathUtils.smoothstep(sinEl, 0.0, 0.2) : 0) * (1 - overcast * 0.72);
    // moon light at night
    const moon = night * 0.34;
    if (!day || e.sun.intensity < 0.3) {
      dir.set(-0.4, 0.8, 0.45).normalize();
      e.sun.color.set(0x9db4e8);
      e.sun.intensity = Math.max(e.sun.intensity, moon);
    }
    e.hemi.intensity = 0.36 + twilight * 0.74 + overcast * 0.35 * twilight;
    e.hemi.color.set(0xcfe0ff).lerp(new THREE.Color(0x3a4a78), night * 0.85).lerp(new THREE.Color(0xd0d4d8), overcast * 0.5);
    e.hemi.groundColor.set(0x7a6a50).lerp(new THREE.Color(0x1e1a24), night * 0.8);
    e.fill.intensity = 0.3 * twilight;
    e.scene.environmentIntensity = 0.12 + twilight * 0.38;
    const bgDay = new THREE.Color(0xe6dac3), bgDusk = new THREE.Color(0xe7ad8c), bgNight = new THREE.Color(0x161d30), bgGrey = new THREE.Color(0xa9adb2), bgSnow = new THREE.Color(0xdfe6ee);
    const bg = bgDay.clone().lerp(bgDusk, golden * 0.75).lerp(bgNight, night).lerp(bgGrey, overcast * 0.55 * twilight).lerp(bgSnow, snow * 0.5 * twilight);
    (e.scene.background as THREE.Color).copy(bg);
    (e.scene.fog as THREE.Fog).color.copy(bg);
    (e.scene.fog as THREE.Fog).near = 70 - rain * 30;
    e.renderer.toneMappingExposure = 1.0 + night * 0.12;
    const t = this.rig.smoothedTarget;
    e.fitShadow(t.x, t.z, Math.min(30, this.rig.smoothedDist * 0.75 + 4), dir);
    GLOBAL.uNight.value = night;
    GLOBAL.uWet.value += ((rain > 0.05 ? Math.min(1, 0.4 + rain) : snow > 0.1 ? 0.2 : 0) - GLOBAL.uWet.value) * 0.004;
    GLOBAL.uSnow.value += (snow * 0.85 - GLOBAL.uSnow.value) * 0.003;
    GLOBAL.uWind.value = 0.35 + rain * 0.8 + cloud * 0.3;
    // emissive materials
    const M = mats();
    (M.glass as THREE.MeshStandardMaterial).emissiveIntensity = night * 0.95;
    (M.glow as THREE.MeshStandardMaterial).emissiveIntensity = 0.25 + night * 2.6;
    // seasonal foliage tint
    const tints = [new THREE.Color(1.0, 1.02, 0.95), new THREE.Color(0.92, 1.05, 0.85), new THREE.Color(1.45, 0.95, 0.5), new THREE.Color(0.78, 0.84, 0.82)];
    this.seasonTint.lerp(tints[season], 0.02);
    (M.foliage as THREE.MeshStandardMaterial).color.copy(this.seasonTint);
    // signs glow at night
    for (const r of this.recs.values()) {
      if (!r.view) continue;
      r.view.group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && (m as any).userData?.signGlow !== undefined) m.emissiveIntensity = night * (m as any).userData.signGlow * (r.b.open ? 1 : 0.3);
      });
    }
    this.dayNight.night = night;
    this.dayNight.warm = golden * 0.8 + 0.25;
    return { night, dir };
  }

  private updateLamps(night: number) {
    const g = this.game;
    const pts: THREE.Vector3[] = [];
    for (const r of this.props.values()) if (r.v.light) pts.push(r.v.light.clone().applyMatrix4(r.v.group.matrixWorld));
    for (const rec of this.recs.values()) {
      if (!rec.view) continue;
      rec.view.group.updateMatrixWorld();
      if (rec.b.open || rec.b.type === 'stall') for (const l of rec.view.lights) pts.push(l.clone().applyMatrix4(rec.view.group.matrixWorld));
    }
    for (const b of this.stringBulbs) if (Math.random() < 1) pts.push(b);
    const n = Math.min(400, pts.length);
    for (let i = 0; i < n; i++) { this.lampPos[i * 3] = pts[i].x; this.lampPos[i * 3 + 1] = pts[i].y; this.lampPos[i * 3 + 2] = pts[i].z; }
    this.lampPts.geometry.setDrawRange(0, n);
    (this.lampPts.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.lampPts.material as THREE.PointsMaterial).opacity = night * 0.85;
    this.lampPts.visible = night > 0.02;
    // pools on the ground under real lamps & windows
    let pi = 0;
    const m = new THREE.Matrix4();
    for (const p of pts) {
      if (pi >= 200) break;
      if (p.y > 2.6) continue;
      const s = p.y > 1.4 ? 3.2 : 2.0;
      m.compose(new THREE.Vector3(p.x, this.heightAt(p.x, p.z) + 0.012, p.z), new THREE.Quaternion(), new THREE.Vector3(s, 1, s));
      this.pools.setMatrixAt(pi++, m);
    }
    // interior glow of open shops
    for (const r of this.recs.values()) {
      if (!r.view || r.b.type === 'stall' || !r.b.open) continue;
      if (pi >= 200) break;
      const c = r.view.interiorLight.clone().applyMatrix4(r.view.group.matrixWorld);
      m.compose(new THREE.Vector3(c.x, FLOOR_Y + 0.012, c.z), new THREE.Quaternion(), new THREE.Vector3(r.b.w * 1.1, 1, r.b.d * 1.1));
      this.pools.setMatrixAt(pi++, m);
    }
    this.pools.count = pi; this.pools.instanceMatrix.needsUpdate = true;
    (this.pools.material as THREE.MeshBasicMaterial).opacity = night * 0.38;
    this.pools.visible = night > 0.02;
    // real point lights: nearest to the camera target
    const t = this.rig.smoothedTarget;
    const sorted = pts.filter((p) => p.y < 2.6).sort((a, b) => (a.x - t.x) ** 2 + (a.z - t.z) ** 2 - ((b.x - t.x) ** 2 + (b.z - t.z) ** 2));
    for (let i = 0; i < this.plights.length; i++) {
      const l = this.plights[i];
      const p = sorted[i];
      if (p && night > 0.05) { l.position.copy(p); l.position.y -= 0.1; l.intensity = night * 2.2; }
      else l.intensity = 0;
    }
    void g;
  }

  // ------------------------------------------------------------ fx from the sim
  private consumeFx() {
    const g = this.game;
    // the sim keeps a rolling buffer; process new entries
    if (this.fxCursor > g.fx.length) this.fxCursor = 0;
    for (let i = this.fxCursor; i < g.fx.length; i++) {
      const e = g.fx[i];
      this.fx.fx(e.kind, e.x, e.z, this.heightAt(e.x, e.z), e.text, e.value);
      this.onFx?.(e.kind, e);
    }
    // trim to avoid unbounded growth (sim also caps)
    if (g.fx.length > 200) { g.fx.splice(0, g.fx.length - 50); }
    this.fxCursor = g.fx.length;
  }
  onFx: ((kind: string, e: any) => void) | null = null;

  // ------------------------------------------------------------ picking
  pick(sx: number, sy: number): Pick {
    const e = this.engine;
    const rect = e.renderer.domElement.getBoundingClientRect();
    const nx = ((sx - rect.left) / rect.width) * 2 - 1, ny = -((sy - rect.top) / rect.height) * 2 + 1;
    // characters: screen-space distance to projected body centre
    let best: { id: number; d: number } | null = null;
    const v = new THREE.Vector3();
    const pxPerUnit = rect.height / (2 * Math.tan((e.camera.fov * Math.PI) / 360) * this.rig.smoothedDist);
    for (const a of this.game.agents.values()) {
      if (!a.visible) continue;
      v.set(a.x, this.heightAt(a.x, a.z) + 0.5, a.z).project(e.camera);
      const dx = (v.x - nx) * rect.width / 2, dy = (v.y - ny) * rect.height / 2;
      const d = Math.hypot(dx, dy * 0.7);
      const r = Math.max(14, pxPerUnit * 0.35);
      if (d < r && (!best || d < best.d)) best = { id: a.id, d };
    }
    if (best) return { kind: 'agent', id: best.id };
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), e.camera);
    // buildings
    const objs: THREE.Object3D[] = [];
    for (const r of this.recs.values()) { if (r.view) objs.push(r.view.group); if (r.con) objs.push(r.con); objs.push(r.fg); }
    for (const r of this.props.values()) objs.push(r.v.group);
    const hits = this.ray.intersectObjects(objs, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o) {
        for (const [id, r] of this.recs) if (o === r.view?.group || o === r.con || o === r.fg) return { kind: 'building', id };
        for (const [id, r] of this.props) if (o === r.v.group) return { kind: 'prop', id };
        o = o.parent;
      }
    }
    const gp = this.groundPoint(sx, sy);
    if (gp) {
      // clicking a building's floor area also selects it
      for (const b of this.game.buildings) { const [fw, fd] = bFoot(b); if (gp.x * RES >= b.ox && gp.x * RES < b.ox + fw && gp.z * RES >= b.oz && gp.z * RES < b.oz + fd) return { kind: 'building', id: b.id }; }
      return { kind: 'ground', x: gp.x, z: gp.z };
    }
    return null;
  }
  groundPoint(sx: number, sy: number, y = 0.06): THREE.Vector3 | null {
    const e = this.engine;
    const rect = e.renderer.domElement.getBoundingClientRect();
    const n = new THREE.Vector2(((sx - rect.left) / rect.width) * 2 - 1, -((sy - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(n, e.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p)) return null;
    if (p.x < 0 || p.z < 0 || p.x >= W || p.z >= D) return null;
    return p;
  }
  /** screen position of a world point (for DOM overlays) */
  toScreen(x: number, y: number, z: number): { x: number; y: number; vis: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.engine.camera);
    const rect = this.engine.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height, vis: v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 };
  }

  private updateSelection() {
    const s = this.selected;
    let box: [number, number, number, number, number] | null = null;
    if (s?.kind === 'building') { const b = this.game.building(s.id); if (b) { const [fw, fd] = bFoot(b); box = [b.ox / RES, b.oz / RES, (b.ox + fw) / RES, (b.oz + fd) / RES, 0.1]; } }
    if (!box) { this.selBox.visible = false; return; }
    const [x0, z0, x1, z1, y] = box;
    const pad = 0.12;
    const a = [x0 - pad, z0 - pad, x1 + pad, z1 + pad];
    const pts = [[a[0], a[1]], [a[2], a[1]], [a[2], a[3]], [a[0], a[3]]];
    const arr = this.selBox.geometry.attributes.position.array as Float32Array;
    let k = 0;
    const pulse = 0.08 + Math.sin(this.time * 4) * 0.03;
    for (let i = 0; i < 4; i++) {
      const p = pts[i], q = pts[(i + 1) % 4];
      arr[k++] = p[0]; arr[k++] = y + pulse; arr[k++] = p[1]; arr[k++] = q[0]; arr[k++] = y + pulse; arr[k++] = q[1];
    }
    this.selBox.geometry.setDrawRange(0, 8);
    (this.selBox.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.selBox.visible = true;
  }

  // ------------------------------------------------------------ main update
  update(dtReal: number) {
    const g = this.game;
    const speed = g.paused ? 0 : g.speed;
    // animation clock: runs with game speed (but never stops completely so idles breathe)
    this.time += dtReal * (g.paused ? 0.25 : Math.min(2.2, 0.6 + speed * 0.4));
    this.rig.update(dtReal);
    this.ground.sync(g.tiles, g.parcels);
    {
      const occ = new Set<string>();
      for (const b of g.buildings) { const [fw, fd] = bFoot(b); for (const p of g.parcels) if (b.ox / RES < p.x1 && (b.ox + fw) / RES > p.x0 && b.oz / RES < p.z1 && (b.oz + fd) / RES > p.z0) occ.add(p.id); }
      this.ground.setOccupied(occ);
      const cells = new Set<number>();
      for (const b of g.buildings) { if (b.type === 'stall') continue; const [fw, fd] = bFoot(b); for (let z = Math.floor(b.oz / RES); z < Math.ceil((b.oz + fd) / RES); z++) for (let x = Math.floor(b.ox / RES); x < Math.ceil((b.ox + fw) / RES); x++) cells.add(z * W + x); }
      this.ground.setBlocked(cells);
    }
    this.syncBuildings();
    this.syncProps();
    this.updateCutaway(dtReal);
    this.syncAgents(dtReal, dtReal * speed * MIN_PER_SEC);
    const { night } = this.updateLighting();
    this.updateLamps(night);
    this.consumeFx();
    // chimneys & ambient particles
    this.chimAcc += dtReal * (speed > 0 ? Math.min(3, speed) : 0.3);
    if (this.chimAcc > 0.25) {
      this.chimAcc = 0;
      for (const r of this.recs.values()) {
        if (!r.view || !r.b.open) continue;
        if (!g.isShopHours(r.b)) continue;
        for (const s of r.view.smoke) { const p = s.clone().applyMatrix4(r.view.group.matrixWorld); this.fx.chimney(p.x, p.y, p.z, GLOBAL.uWind.value); }
      }
      if (night > 0.6 && g.season === 1 && Math.random() < 0.6) this.fx.firefly(Math.random() * W, 0.4 + Math.random() * 0.6, 25 + Math.random() * 3);
      if (g.season === 2 && Math.random() < 0.5) {
        const trees = g.props.filter((p) => p.def === 'tree');
        const t = trees[Math.floor(Math.random() * trees.length)];
        if (t) { const c = propCenter(t); this.fx.leaf(c.x + Math.random() - 0.5, 1.6, c.z + Math.random() - 0.5, Math.random() < 0.5 ? 0xd9822b : 0xc8502a); }
      }
      if (g.season === 0 && Math.random() < 0.3) { const c = this.rig.smoothedTarget; this.fx.leaf(c.x + (Math.random() - 0.5) * 16, 3, c.z + (Math.random() - 0.5) * 10, 0xf7c6d4); }
    }
    // fountain spray
    for (const r of this.props.values()) if (r.v.water && Math.random() < 0.5 * (speed > 0 ? 1 : 0.3)) { const p = r.v.group.position; this.fx.soft.add({ x: p.x + (Math.random() - 0.5) * 0.1, y: p.y + 1.25, z: p.z + (Math.random() - 0.5) * 0.1, vx: (Math.random() - 0.5) * 0.9, vy: 1.4, vz: (Math.random() - 0.5) * 0.9, max: 1.1, size: 0.07, r: 0.85, g: 0.95, b: 1, a: 0.6, grav: 3.5 }); }
    // litter
    const lm = new THREE.Matrix4();
    const ln = Math.min(80, g.litter.length);
    for (let i = 0; i < ln; i++) { const l = g.litter[i]; lm.compose(new THREE.Vector3(l.x, this.heightAt(l.x, l.z) + 0.02, l.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(l.id, l.id * 2, 0)), new THREE.Vector3(1, 1, 1)); this.litter.setMatrixAt(i, lm); }
    this.litter.count = ln; this.litter.instanceMatrix.needsUpdate = true;
    // traffic
    let pedOn = false;
    for (const a of g.agents.values()) if (a.z > 12 && a.z < 15 && a.x > 18.6 && a.x < 21.4) { pedOn = true; break; }
    this.traffic.sync(g.trucks, dtReal, speed, night, pedOn, 0.5 + g.stage * 0.25);
    const ag: { x: number; z: number }[] = [];
    for (const a of g.agents.values()) if (a.z > 17 && a.z < 24) ag.push(a);
    this.birds.update(dtReal * (speed > 0 ? 1 : 0.3), this.time, ag, night, g.rain);
    this.fx.update(dtReal * (speed > 0 ? Math.min(2, speed) : 0.25), g.rain, g.snow, GLOBAL.uWind.value - 0.35);
    this.fx.setViewport(this.engine.height * this.engine.pixelRatio);
    this.updateSelection();
    // tilt-shift focus follows zoom
    const z = THREE.MathUtils.clamp((this.rig.smoothedDist - 6) / 40, 0, 1);
    this.engine.render(this.time, { warm: this.dayNight.warm, night, focusY: 0.5, band: 0.12 + z * 0.16, blur: 1.0 - z * 0.55 });
  }
}

export { WALL_H, T, PROPS, spotWorld };
