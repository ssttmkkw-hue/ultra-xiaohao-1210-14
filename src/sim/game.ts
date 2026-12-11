// The simulation core. No rendering here: the renderer reads this state every frame.
import { RNG, clamp } from './rng';
import { Nav, RES, type P } from './nav';
import { W, D, T, TILE_COST, makeTiles, makeParcels, GATES, type Parcel, ROW } from './world';
import {
  FURN, PROPS, SHOPS, PRODUCTS, INGREDIENTS, SUPPLIERS, ARCHETYPES, NAMES_FAMILY, NAMES_GIVEN, TRAITS, UNLOCKS, PROMOS, STRATEGIES,
  type ShopType, type Role, type Trait, type Strategy, type SupplierId,
} from './defs';
import {
  type Building, type Furniture, newBuilding, bFoot, furnCells, spotWorld, doorIn, doorOut, makeFurniture, assignDisplays,
  invCount, invTotal, storageCap, newDay, fdef, furnLocalCells, bToWorld, doorLocal,
} from './building';
import type {
  AgentBase, Customer, Staff, Task, Litter, Regular, Review, GameEvent, Truck, FxEvent, DayReport, SpecialOrder, Look, WorldMods,
} from './state';
import { updateCustomer, spawnCustomer, despawnCustomer, releaseCustomerFromShop } from './customer';
import { updateStaff, releaseTask, staffArrive } from './staff';
import { updateEvents, rollDailyEvents, dailyWeather, bulkDemand, type WeatherKind } from './events';

export interface PropInst { id: number; def: string; x: number; z: number; rot: number; occ: number[] }

export const MIN_PER_SEC = 4; // game minutes per real second at 1x
export const DAY = 1440;

export interface Toast { id: number; text: string; kind: 'info' | 'good' | 'bad' | 'event'; focus?: P; t: number }

export class Game {
  rng: RNG;
  time = 6 * 60 + 30; // day 1, 06:30
  speed = 1;
  paused = false;
  tiles: Uint8Array;
  parcels: Parcel[];
  nav: Nav;
  buildings: Building[] = [];
  props: PropInst[] = [];
  agents = new Map<number, AgentBase>();
  customers = new Map<number, Customer>();
  staff = new Map<number, Staff>();
  tasks: Task[] = [];
  litter: Litter[] = [];
  trucks: Truck[] = [];
  nextId = 1;
  cash = 260;
  stage = 1;
  strategy: Strategy = 'none';
  unlocks: Record<string, boolean> = {};
  totalSales = 0;
  totalRevenue = 0;
  // weather
  weather: WeatherKind = 'sunny';
  forecast: WeatherKind[] = [];
  rain = 0; // 0..1 visual/gameplay intensity
  snow = 0;
  cloud = 0;
  temp = 20;
  weatherPlan: { from: number; to: number; kind: WeatherKind }[] = [];
  events: GameEvent[] = [];
  regulars: Regular[] = [];
  reviews: Review[] = [];
  reports: DayReport[] = [];
  specialOrders: SpecialOrder[] = [];
  candidates: Staff[] = [];
  toasts: Toast[] = [];
  fx: FxEvent[] = [];
  mods: WorldMods = { demand: {}, spawnMul: 1, costMul: {}, blockedRoad: null };
  today = { visitors: 0, other: 0, purchase: 0, startCash: 0 };
  spawnAcc = 0;
  private scanAcc = 0;
  private hourMark = -1;
  streetAppeal = 0;
  townRep = 40;
  flags: Record<string, number> = {};
  hints: Record<string, boolean> = {};
  owner = 0;
  lastSpeed = 1;

  constructor(seed = 20261211) {
    this.rng = new RNG(seed);
    this.tiles = makeTiles();
    this.parcels = makeParcels();
    this.nav = new Nav(W * RES, D * RES);
  }

  // ---------------- setup ----------------
  newGame() {
    // the stall sits at the front of the plaza, facing the north sidewalk
    const stall = this.placeBuildingRaw('stall', 19 * RES, ROW.southLotStart * RES, 2);
    stall.inv.push({ ing: 'fruit', qty: 14, exp: this.day + 4, q: 2 }, { ing: 'rice', qty: 14, exp: this.day + 20, q: 2 }, { ing: 'tea', qty: 8, exp: this.day + 30, q: 2 });
    stall.plan.fruit.target = 28; stall.plan.rice.target = 28; stall.plan.tea.target = 0;
    stall.openH = 7; stall.closeH = 20;
    // starter decoration
    this.addPropRaw('planter', 17 * RES, 17 * RES + 1, 0);
    this.addPropRaw('bench', 22 * RES, 18 * RES + 2, 2);
    this.addPropRaw('lamp', 16 * RES + 1, 16 * RES + 2, 0);
    this.addPropRaw('lamp', 24 * RES - 2, 16 * RES + 2, 0);
    this.addPropRaw('tree', 16 * RES + 1, 22 * RES, 0);
    this.addPropRaw('bin', 21 * RES + 3, 17 * RES + 1, 0);
    // owner
    const owner = this.makeStaff('owner', true);
    owner.name = '你（店主）';
    owner.shop = stall.id;
    stall.staff.push(owner.id);
    this.staff.set(owner.id, owner);
    this.agents.set(owner.id, owner);
    this.owner = owner.id;
    this.rebuildNav();
    this.weatherPlan = dailyWeather(this, 1);
    this.forecast = [this.weatherPlan[0]?.kind ?? 'sunny'];
    this.refreshCandidates();
    this.today.startCash = this.cash;
    staffArrive(this, owner, true);
    this.toast('欢迎来到微光街！你的小摊已经支起来了，客人会在人行道上停下购买。', 'info');
  }

  get day() { return Math.floor(this.time / DAY) + 1; }
  get hour() { return (this.time % DAY) / 60; }
  get season(): number { return Math.floor((this.day - 1) / 7) % 4; } // 0 spring 1 summer 2 autumn 3 winter
  id() { return this.nextId++; }

  toast(text: string, kind: Toast['kind'] = 'info', focus?: P) {
    this.toasts.push({ id: this.id(), text, kind, focus, t: this.time });
    if (this.toasts.length > 60) this.toasts.shift();
  }
  emit(e: FxEvent) { this.fx.push(e); if (this.fx.length > 300) this.fx.shift(); }

  building(id: number) { return this.buildings.find((b) => b.id === id); }
  shops() { return this.buildings.filter((b) => b.construct <= 0); }

  // ---------------- main loop ----------------
  update(realDt: number) {
    if (this.paused) return;
    let night = 1;
    const h = this.hour;
    if ((h >= 0.5 && h < 5.5) && this.customers.size === 0) night = 8;
    let gdt = Math.min(realDt, 0.1) * MIN_PER_SEC * this.speed * night;
    while (gdt > 0) {
      const dt = Math.min(0.25, gdt);
      this.step(dt);
      gdt -= dt;
    }
  }

  step(dt: number) {
    const prevDay = this.day;
    this.time += dt;
    if (this.day !== prevDay) this.onNewDay();
    const hr = Math.floor(this.time / 60);
    if (hr !== this.hourMark) { this.hourMark = hr; this.onHour(); }
    this.updateWeather(dt);
    this.spawnTick(dt);
    for (const a of [...this.agents.values()]) {
      if (a.kind === 'customer') updateCustomer(this, a as Customer, dt);
      else if (a.kind === 'staff') updateStaff(this, a as Staff, dt);
      else this.updateCourier(a, dt);
    }
    this.updateTrucks(dt);
    for (const b of this.buildings) this.updateOvens(b);
    this.scanAcc += dt;
    if (this.scanAcc >= 1) { this.scanAcc = 0; for (const b of this.shops()) this.scanShop(b); this.sweepScan(); }
    for (const b of this.buildings) if (b.construct > 0) {
      b.construct -= dt;
      if (Math.random() < dt * 0.3) this.emit({ kind: 'hammer', ...bToWorld(b, b.w, b.d) });
      if (b.construct <= 0) { b.construct = 0; this.onBuilt(b); }
    }
    updateEvents(this, dt);
  }

  // ---------------- movement helpers ----------------
  goTo(a: AgentBase, p: P, face: number | null = null): boolean {
    const path = this.nav.findPath(a.x, a.z, p.x, p.z);
    if (!path) { a.path = []; a.dest = null; return false; }
    a.path = path; a.pathI = 0; a.dest = { x: p.x, z: p.z }; a.destFace = face;
    (a as any)._navv = this.nav.version;
    a.lastProgress = this.time; a.stuck = 0;
    return true;
  }
  arrived(a: AgentBase) { return a.path.length === 0 || a.pathI >= a.path.length; }
  moveAgent(a: AgentBase, dt: number, speedMul = 1) {
    if ((a as any)._navv !== this.nav.version && a.dest && a.pathI < a.path.length) {
      // the world changed: re-plan
      const d = a.dest, f = a.destFace;
      if (!this.goTo(a, d, f)) { this.unstick(a); }
    }
    if (a.pathI >= a.path.length) {
      if (a.anim === 'walk') a.anim = 'idle';
      if (a.destFace !== null && a.destFace !== undefined) {
        const target = faceAngle(a.destFace);
        a.heading = turnToward(a.heading, target, dt * 0.6);
      }
      return;
    }
    let move = a.speed * speedMul * dt;
    if (this.rain > 0.3 && a.kind === 'customer' && !a.umbrella) move *= 1.25;
    while (move > 0 && a.pathI < a.path.length) {
      const t = a.path[a.pathI];
      const dx = t.x - a.x, dz = t.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) { a.pathI++; continue; }
      const want = Math.atan2(dx, dz);
      a.heading = turnToward(a.heading, want, dt * 1.6);
      if (dist <= move) { a.x = t.x; a.z = t.z; move -= dist; a.pathI++; }
      else { a.x += (dx / dist) * move; a.z += (dz / dist) * move; move = 0; }
      a.lastProgress = this.time;
    }
    if (a.anim !== 'walk' && a.pathI < a.path.length) { a.anim = 'walk'; }
    if (a.pathI >= a.path.length && a.destFace !== null) a.anim = 'idle';
  }
  unstick(a: AgentBase) {
    const c = this.nav.nearestPassable(Math.floor(a.x * RES), Math.floor(a.z * RES), 10);
    if (c) { const p = this.nav.center(c[0], c[1]); a.x = p.x; a.z = p.z; }
    a.path = []; a.pathI = 0;
  }

  // ---------------- nav ----------------
  rebuildNav() {
    const nav = this.nav;
    nav.base.fill(0); nav.block.fill(0); nav.soft.fill(0); nav.wall.fill(0);
    for (let cz = 0; cz < nav.h; cz++) for (let cx = 0; cx < nav.w; cx++) {
      const tx = Math.floor(cx / RES), tz = Math.floor(cz / RES);
      const t = this.tiles[tz * W + tx];
      let c = TILE_COST[t] ?? 1;
      if (t === T.Grass) { const p = this.parcelAt(tx, tz); if (p && !p.owned) c = 4; }
      nav.base[cz * nav.w + cx] = c;
    }
    if (this.mods.blockedRoad) {
      for (let cz = ROW.road0 * RES; cz < ROW.road1 * RES; cz++) for (let cx = this.mods.blockedRoad.x0 * RES; cx < this.mods.blockedRoad.x1 * RES; cx++) nav.block[cz * nav.w + cx] = 1;
    }
    for (const b of this.buildings) this.stampBuilding(b);
    for (const p of this.props) this.stampProp(p);
    nav.version++;
    for (const b of this.buildings) this.computeQueue(b);
  }
  private stampBuilding(b: Building) {
    const nav = this.nav;
    const [fw, fd] = bFoot(b);
    if (b.construct > 0) {
      for (let j = 0; j < fd; j++) for (let i = 0; i < fw; i++) if (nav.inside(b.ox + i, b.oz + j)) nav.block[nav.idx(b.ox + i, b.oz + j)] = 1;
      return;
    }
    for (let j = 0; j < fd; j++) for (let i = 0; i < fw; i++) {
      const cx = b.ox + i, cz = b.oz + j;
      if (!nav.inside(cx, cz)) continue;
      nav.base[nav.idx(cx, cz)] = 1;
    }
    if (b.type !== 'stall') {
      // perimeter walls, except door
      const dl = doorLocal(b);
      const doorCells = new Set<number>();
      for (const lx of [dl.lx - 1, dl.lx]) {
        const p = bToWorld(b, lx + 0.5, dl.lz - 0.5);
        doorCells.add(nav.idx(Math.floor(p.x * RES), Math.floor(p.z * RES)));
      }
      for (let j = 0; j < fd; j++) for (let i = 0; i < fw; i++) {
        const cx = b.ox + i, cz = b.oz + j;
        const id = nav.idx(cx, cz);
        if (j === 0) nav.addWall(cx, cz, 2);
        if (j === fd - 1 && !(doorCells.has(id) && b.rot === 0)) nav.addWall(cx, cz, 0);
        if (i === 0 && !(doorCells.has(id) && b.rot === 3)) nav.addWall(cx, cz, 3);
        if (i === fw - 1 && !(doorCells.has(id) && b.rot === 1)) nav.addWall(cx, cz, 1);
        if (j === 0 && doorCells.has(id) && b.rot === 2) { nav.wall[id] &= ~1; const ni = nav.idx(cx, cz - 1); if (nav.inside(cx, cz - 1)) nav.wall[ni] &= ~4; }
      }
    }
    for (const f of b.furniture) {
      for (const c of furnCells(b, f)) {
        if (!nav.inside(c.cx, c.cz)) continue;
        if (c.blocked) nav.block[nav.idx(c.cx, c.cz)] = 1;
      }
      const d = fdef(f);
      d.spots.forEach((s, si) => {
        if (s.kind !== 'seat') return;
        const p = spotWorld(b, f, si);
        const cx = Math.floor(p.x * RES), cz = Math.floor(p.z * RES);
        if (nav.inside(cx, cz)) nav.soft[nav.idx(cx, cz)] += 5;
      });
    }
  }
  private stampProp(p: PropInst) {
    const d = PROPS[p.def];
    const nav = this.nav;
    for (const c of propCells(p)) {
      if (!nav.inside(c.cx, c.cz)) continue;
      if (c.blocked) nav.block[nav.idx(c.cx, c.cz)] = 1;
    }
    (d.seats ?? []).forEach((_, si) => {
      const s = propSpot(p, si);
      const cx = Math.floor(s.x * RES), cz = Math.floor(s.z * RES);
      if (nav.inside(cx, cz)) nav.soft[nav.idx(cx, cz)] += 3;
    });
  }

  /** Queue slots: from the counter's customer spot back towards the door and then along the street. */
  computeQueue(b: Building) {
    b._doorIn = b.type === 'stall' ? undefined : doorIn(b);
    b._doorOut = doorOut(b);
    const counter = b.furniture.find((f) => fdef(f).role === 'counter');
    if (!counter) { b._queueSlots = []; return; }
    const start = spotWorld(b, counter, 1);
    const slots: P[] = [{ x: start.x, z: start.z }];
    const goal = b._doorOut!;
    const path = this.nav.findPath(start.x, start.z, goal.x, goal.z) ?? [];
    const pts = [{ x: start.x, z: start.z }, ...path];
    const spacing = 0.46;
    let acc = 0;
    for (let i = 1; i < pts.length && slots.length < 14; i++) {
      const a = pts[i - 1], c = pts[i];
      const seg = Math.hypot(c.x - a.x, c.z - a.z);
      let t = spacing - acc;
      while (t <= seg && slots.length < 14) {
        slots.push({ x: a.x + (c.x - a.x) * (t / seg), z: a.z + (c.z - a.z) * (t / seg) });
        t += spacing;
      }
      acc = seg - (t - spacing);
    }
    // continue outside along the facade
    const last = slots[slots.length - 1];
    const side = (b.rot + 1) & 3;
    const dx = [0, 1, 0, -1][side], dz = [1, 0, -1, 0][side];
    let px = last.x, pz = last.z;
    while (slots.length < 16) {
      px += dx * spacing; pz += dz * spacing;
      if (!this.nav.passableCell(Math.floor(px * RES), Math.floor(pz * RES))) break;
      slots.push({ x: px, z: pz });
    }
    b._queueSlots = slots;
  }

  parcelAt(x: number, z: number): Parcel | undefined {
    return this.parcels.find((p) => x >= p.x0 && x < p.x1 && z >= p.z0 && z < p.z1);
  }
  ownedTile(x: number, z: number) { const p = this.parcelAt(x, z); return !!p && p.owned; }
  tileAt(x: number, z: number) { if (x < 0 || z < 0 || x >= W || z >= D) return -1; return this.tiles[z * W + x]; }

  // ---------------- building API ----------------
  placeBuildingRaw(type: ShopType, ox: number, oz: number, rot: number): Building {
    const b = newBuilding(this.id(), type, ox, oz, rot, this.day);
    this.buildings.push(b);
    return b;
  }
  buildingCells(type: ShopType, ox: number, oz: number, rot: number, w?: number, d?: number) {
    const def = SHOPS[type];
    const bw = (w ?? def.size.w) * RES, bd = (d ?? def.size.d) * RES;
    const [fw, fd] = rot & 1 ? [bd, bw] : [bw, bd];
    return { fw, fd };
  }
  canPlaceBuilding(type: ShopType, ox: number, oz: number, rot: number, ignore = 0, w?: number, d?: number): string | null {
    const { fw, fd } = this.buildingCells(type, ox, oz, rot, w, d);
    if (ox % RES || oz % RES) return '需要对齐网格';
    for (let j = 0; j < fd; j++) for (let i = 0; i < fw; i++) {
      const cx = ox + i, cz = oz + j;
      const tx = Math.floor(cx / RES), tz = Math.floor(cz / RES);
      const t = this.tileAt(tx, tz);
      if (t < 0) return '超出地图';
      if (type === 'stall') {
        if (!(t === T.Dirt || t === T.Path || t === T.Plaza || t === T.Grass) || !this.ownedTile(tx, tz)) return '小摊只能摆在自己的空地或广场上';
      } else {
        const p = this.parcelAt(tx, tz);
        if (!p || !p.owned) return '需要先购买这块地';
        if (p.id === 'PLAZA') return '广场是公共空间，不能盖店铺';
        if (!(t === T.Grass || t === T.Path || t === T.Dirt)) return '这里不能建造';
      }
      for (const b of this.buildings) {
        if (b.id === ignore) continue;
        const [bw, bd] = bFoot(b);
        if (cx >= b.ox && cx < b.ox + bw && cz >= b.oz && cz < b.oz + bd) return '与其他建筑重叠';
      }
      for (const p of this.props) for (const c of propCells(p)) if (c.cx === cx && c.cz === cz) return '有装饰物挡住了';
    }
    // door must open onto something walkable
    const tmp = newBuilding(0, type, ox, oz, rot, 0);
    if (w) tmp.w = w; if (d) tmp.d = d;
    const out = doorOut(tmp);
    const ocx = Math.floor(out.x * RES), ocz = Math.floor(out.z * RES);
    const ot = this.tileAt(Math.floor(out.x), Math.floor(out.z));
    if (!this.nav.inside(ocx, ocz) || ot === T.Water || ot === T.Road || ot === T.Garden || ot < 0) return '门口必须朝向可以行走的地面';
    return null;
  }
  buildShop(type: ShopType, ox: number, oz: number, rot: number): Building | null {
    const def = SHOPS[type];
    const err = this.canPlaceBuilding(type, ox, oz, rot);
    if (err) { this.toast(err, 'bad'); return null; }
    if (this.cash < def.cost) { this.toast('资金不足', 'bad'); return null; }
    if (def.unlockStage > this.stage && !this.unlocks['shop_' + type]) { this.toast('尚未解锁', 'bad'); return null; }
    this.cash -= def.cost; this.today.other += def.cost;
    const b = this.placeBuildingRaw(type, ox, oz, rot);
    b.construct = 150; // game minutes of construction
    b.open = false;
    let n = 1; for (const o of this.buildings) if (o.type === type && o !== b) n++;
    if (n > 1) b.name = def.name + ' ' + n + '号店';
    this.rebuildNav();
    this.emit({ kind: 'build', ...bToWorld(b, b.w, b.d), shop: b.id });
    this.toast(`${def.name} 开始施工！`, 'info', bToWorld(b, b.w, b.d));
    return b;
  }
  onBuilt(b: Building) {
    b.open = true;
    b.novelty = 1;
    // starter stock
    for (const ing of SHOPS[b.type].ingredients) {
      const q = b.plan[ing]?.target ?? 12;
      if (q > 0) b.inv.push({ ing, qty: q, exp: this.day + INGREDIENTS[ing].shelf, q: 2 });
    }
    this.rebuildNav();
    this.emit({ kind: 'built', ...bToWorld(b, b.w, b.d), shop: b.id });
    this.toast(`${b.name} 落成开业！记得为它安排员工。`, 'good', bToWorld(b, b.w, b.d));
    this.checkStage();
  }
  moveBuilding(b: Building, ox: number, oz: number, rot: number): boolean {
    const err = this.canPlaceBuilding(b.type, ox, oz, rot, b.id, b.w, b.d);
    if (err) { this.toast(err, 'bad'); return false; }
    const cost = b.type === 'stall' ? 20 : Math.round(SHOPS[b.type].cost * 0.12);
    if (this.cash < cost) { this.toast('资金不足（搬迁费 ¥' + cost + '）', 'bad'); return false; }
    this.cash -= cost; this.today.other += cost;
    this.evictShop(b);
    b.ox = ox; b.oz = oz; b.rot = rot;
    this.rebuildNav();
    this.relocateStaffOf(b);
    this.toast(`${b.name} 已搬迁（¥${cost}）`, 'info');
    return true;
  }
  /** Kick all customers out (used when layout changes drastically) */
  evictShop(b: Building) {
    for (const c of [...this.customers.values()]) if (c.shop === b.id) releaseCustomerFromShop(this, c, 'closed', true);
    for (const t of this.tasks.filter((t) => t.shop === b.id)) releaseTask(this, t, true);
    this.tasks = this.tasks.filter((t) => t.shop !== b.id);
    b.queue = []; b.pickup = []; b.orders = []; b.waitList = [];
    for (const f of b.furniture) { f.occ = f.occ.map(() => 0); }
  }
  relocateStaffOf(b: Building) {
    for (const sid of b.staff) {
      const s = this.staff.get(sid);
      if (!s || !s.onDuty) continue;
      s.steps = []; s.task = 0; s.state = 'idle'; s.carry = null;
      const p = b._doorIn ?? b._doorOut!;
      s.x = p.x; s.z = p.z; s.path = [];
    }
  }
  upgradeBuilding(b: Building): boolean {
    if (b.level >= 3) return false;
    const cost = SHOPS[b.type].levelCost[b.level - 1];
    if (this.cash < cost) { this.toast('资金不足', 'bad'); return false; }
    if (b.type === 'stall' && b.level === 2 && this.stage < 2) { this.toast('小摊三级需要商业阶段2', 'bad'); return false; }
    this.cash -= cost; this.today.other += cost;
    b.level++;
    if (b.type === 'stall' && b.level === 2) { this.unlocks.stallTea = true; b.menu.gingertea.on = true; b.plan.tea.target = 10; }
    this.emit({ kind: 'upgrade', ...bToWorld(b, b.w, b.d), shop: b.id });
    this.toast(`${b.name} 升级到 ${b.level} 级！外观焕然一新。`, 'good', bToWorld(b, b.w, b.d));
    this.checkStage();
    return true;
  }
  extendBuilding(b: Building, dir: 'deep' | 'wide'): boolean {
    const def = SHOPS[b.type];
    const nw = dir === 'wide' ? b.w + 2 : b.w, nd = dir === 'deep' ? b.d + 1 : b.d;
    if (nw > def.maxSize.w || nd > def.maxSize.d) { this.toast('已经达到最大面积', 'bad'); return false; }
    // compute new origin so that the front/door stays on the street side and centred
    const old = { ox: b.ox, oz: b.oz, w: b.w, d: b.d };
    const tmp = { ...b, w: nw, d: nd } as Building;
    // anchor: front-centre point must stay
    const frontOld = bToWorld(b, (b.w * RES) / 2, b.d * RES);
    tmp.ox = 0; tmp.oz = 0;
    const frontNew0 = bToWorld(tmp, (nw * RES) / 2, nd * RES);
    const ox = Math.round((frontOld.x - frontNew0.x) * RES), oz = Math.round((frontOld.z - frontNew0.z) * RES);
    const err = this.canPlaceBuilding(b.type, ox, oz, b.rot, b.id, nw, nd);
    if (err) { this.toast('无法扩建：' + err, 'bad'); return false; }
    const cost = Math.round(def.cost * 0.35 * (dir === 'wide' ? 1.3 : 1));
    if (this.cash < cost) { this.toast('资金不足（扩建 ¥' + cost + '）', 'bad'); return false; }
    this.cash -= cost; this.today.other += cost;
    this.evictShop(b);
    const dx = dir === 'wide' ? RES : 0, dz = dir === 'deep' ? RES : 0;
    for (const f of b.furniture) { f.x += dx; f.z += dz; }
    b.w = nw; b.d = nd; b.ox = ox; b.oz = oz;
    void old;
    this.rebuildNav();
    this.relocateStaffOf(b);
    this.emit({ kind: 'upgrade', ...bToWorld(b, b.w, b.d), shop: b.id });
    this.toast(`${b.name} 扩建完成，可以摆放更多家具了！`, 'good', bToWorld(b, b.w, b.d));
    return true;
  }
  demolish(b: Building) {
    if (b.type === 'stall' && this.buildings.filter((x) => x.type !== 'stall').length === 0) { this.toast('这是你唯一的生意，不能拆掉', 'bad'); return; }
    this.evictShop(b);
    const refund = Math.round(SHOPS[b.type].cost * 0.4);
    this.cash += refund;
    for (const sid of [...b.staff]) {
      const s = this.staff.get(sid); if (!s) continue;
      const other = this.buildings.find((x) => x !== b);
      if (other) this.assignStaff(s, other.id, s.role);
    }
    this.buildings = this.buildings.filter((x) => x !== b);
    this.rebuildNav();
    this.toast(`${b.name} 已拆除，回收 ¥${refund}`, 'info');
    this.checkStage();
  }

  // ---------------- furniture API ----------------
  canPlaceFurn(b: Building, def: string, x: number, z: number, rot: number, ignore = 0): string | null {
    const fd = FURN[def];
    const f = makeFurniture(-1, def, x, z, rot);
    const bw = b.w * RES, bd = b.d * RES;
    const cells = furnLocalCells(f);
    const dl = doorLocal(b);
    for (const [cx, cz] of cells) {
      if (cx < 0 || cz < 0 || cx >= bw || cz >= bd) return '超出店铺范围';
      if (cz >= bd - 1 && Math.abs(cx + 0.5 - dl.lx) < 1.6) return '不能挡住门口';
    }
    for (const o of b.furniture) {
      if (o.id === ignore) continue;
      const oc = furnLocalCells(o);
      for (const [ax, az] of cells) for (const [bx, bz] of oc) if (ax === bx && az === bz) return '与其他家具重叠';
    }
    // spots must be inside the building
    for (let si = 0; si < fd.spots.length; si++) {
      const s = fd.spots[si];
      const [lx, lz] = [f.x, f.z];
      void lx; void lz;
      const pt = rotLocalSpot(f, s.x, s.z);
      if (b.type !== 'stall' && (pt[0] < 0 || pt[1] < 0 || pt[0] > bw || pt[1] > bd)) return '使用位置在墙外';
    }
    return null;
  }
  /** Validates that every spot of every furniture is reachable from the door. */
  layoutReachable(b: Building): boolean {
    const start = b._doorOut ?? doorOut(b);
    for (const f of b.furniture) {
      const d = fdef(f);
      for (let si = 0; si < d.spots.length; si++) {
        const p = spotWorld(b, f, si);
        const path = this.nav.findPath(start.x, start.z, p.x, p.z, 8000);
        if (!path) return false;
        const end = path[path.length - 1];
        if (Math.hypot(end.x - p.x, end.z - p.z) > 0.3) return false;
      }
    }
    return true;
  }
  placeFurn(b: Building, def: string, x: number, z: number, rot: number): boolean {
    const d = FURN[def];
    const err = this.canPlaceFurn(b, def, x, z, rot);
    if (err) { this.toast(err, 'bad'); return false; }
    if (this.cash < d.cost) { this.toast('资金不足', 'bad'); return false; }
    const cap = this.furnCap(b);
    if (d.role !== 'decor' && b.furniture.filter((f) => fdef(f).role !== 'decor').length >= cap) { this.toast(`店铺空间有限（${cap}件），升级或扩建可以放更多`, 'bad'); return false; }
    const f = makeFurniture(b.nextFid++, def, x, z, rot);
    b.furniture.push(f);
    this.rebuildNav();
    if (!this.layoutReachable(b)) {
      b.furniture.pop(); this.rebuildNav();
      this.toast('这样摆放会挡住通道', 'bad');
      return false;
    }
    this.cash -= d.cost; this.today.other += d.cost;
    assignDisplays(b);
    this.emit({ kind: 'place', ...furnCenterW(b, f) });
    return true;
  }
  /** would this placement cut off a work spot or seat? (used by the placement preview) */
  furnBlocksAisle(b: Building, def: string, x: number, z: number, rot: number, ignore = 0): boolean {
    const ver = this.nav.version;
    const moving = ignore ? b.furniture.find((f) => f.id === ignore) : undefined;
    let ok: boolean;
    if (moving) {
      const o = [moving.x, moving.z, moving.rot];
      moving.x = x; moving.z = z; moving.rot = rot;
      this.rebuildNav(); ok = this.layoutReachable(b);
      [moving.x, moving.z, moving.rot] = o;
    } else {
      b.furniture.push(makeFurniture(-1, def, x, z, rot));
      this.rebuildNav(); ok = this.layoutReachable(b);
      b.furniture.pop();
    }
    this.rebuildNav();
    this.nav.version = ver; // grid is identical to before: agents need not re-plan
    return !ok;
  }
  moveFurn(b: Building, f: Furniture, x: number, z: number, rot: number): boolean {
    const err = this.canPlaceFurn(b, f.def, x, z, rot, f.id);
    if (err) { this.toast(err, 'bad'); return false; }
    const ox = f.x, oz = f.z, or = f.rot;
    if (f.occ.some((o) => o)) { this.evictShop(b); }
    f.x = x; f.z = z; f.rot = rot;
    this.rebuildNav();
    if (!this.layoutReachable(b)) { f.x = ox; f.z = oz; f.rot = or; this.rebuildNav(); this.toast('这样摆放会挡住通道', 'bad'); return false; }
    this.relocateStaffOf(b);
    return true;
  }
  removeFurn(b: Building, f: Furniture): boolean {
    const d = fdef(f);
    const same = b.furniture.filter((o) => fdef(o).role === d.role && (d.role !== 'station' || fdef(o).station === d.station));
    const essential = (d.role === 'counter' && b.type !== 'restaurant') || d.role === 'storage' || d.role === 'station' || (d.role === 'display' && SHOPS[b.type].mode === 'retail') || d.role === 'pass';
    if (essential && same.length <= 1) { this.toast(`至少需要保留一个${d.name}`, 'bad'); return false; }
    if (f.occ.some((o) => o) || f.bake) { this.evictShop(b); }
    // return display stock to nothing (lost)
    b.furniture = b.furniture.filter((o) => o !== f);
    this.cash += Math.round(d.cost * 0.5);
    this.rebuildNav();
    assignDisplays(b);
    this.relocateStaffOf(b);
    return true;
  }
  furnCap(b: Building): number {
    const area = b.w * b.d;
    return Math.floor(area * 0.4) + (b.level - 1) * 3;
  }
  upgradeStation(b: Building, f: Furniture): boolean {
    const d = fdef(f);
    if (!d.tierCost || f.tier >= 2) return false;
    if (this.cash < d.tierCost) { this.toast('资金不足', 'bad'); return false; }
    this.cash -= d.tierCost; this.today.other += d.tierCost;
    f.tier = 2;
    this.toast(`${d.name} 升级完成，工作效率提升！`, 'good');
    this.emit({ kind: 'upgrade', ...furnCenterW(b, f) });
    return true;
  }

  // ---------------- props & paving ----------------
  addPropRaw(def: string, x: number, z: number, rot: number): PropInst {
    const p: PropInst = { id: this.id(), def, x, z, rot, occ: (PROPS[def].seats ?? []).map(() => 0) };
    this.props.push(p);
    return p;
  }
  canPlaceProp(def: string, x: number, z: number, rot: number, ignore = 0): string | null {
    const p: PropInst = { id: -1, def, x, z, rot, occ: [] };
    for (const c of propCells(p)) {
      if (!this.nav.inside(c.cx, c.cz)) return '超出地图';
      const tx = Math.floor(c.cx / RES), tz = Math.floor(c.cz / RES);
      const t = this.tileAt(tx, tz);
      const owned = this.ownedTile(tx, tz);
      const publicOk = t === T.Sidewalk || t === T.Plaza;
      if (!(owned || publicOk)) return '只能放在自己的土地、广场或人行道上';
      if (t === T.Road || t === T.Water || t === T.Crosswalk || t === T.Bridge || t === T.Garden) return '这里不能放置';
      for (const b of this.buildings) {
        const [bw, bd] = bFoot(b);
        if (c.cx >= b.ox && c.cx < b.ox + bw && c.cz >= b.oz && c.cz < b.oz + bd) return '与建筑重叠';
        const o = b._doorOut;
        if (o && Math.abs(c.cx + 0.5 - o.x * RES) < 2 && Math.abs(c.cz + 0.5 - o.z * RES) < 2) return '不能挡住店门';
      }
      for (const o of this.props) {
        if (o.id === ignore) continue;
        for (const oc of propCells(o)) if (oc.cx === c.cx && oc.cz === c.cz) return '与其他物体重叠';
      }
      // keep the sidewalks passable: don't fill a sidewalk cross section
    }
    return null;
  }
  placeProp(def: string, x: number, z: number, rot: number): boolean {
    const d = PROPS[def];
    const err = this.canPlaceProp(def, x, z, rot);
    if (err) { this.toast(err, 'bad'); return false; }
    if (this.cash < d.cost) { this.toast('资金不足', 'bad'); return false; }
    const p = this.addPropRaw(def, x, z, rot);
    this.rebuildNav();
    if (!this.connectivityOk()) { this.props = this.props.filter((o) => o !== p); this.rebuildNav(); this.toast('会阻断道路', 'bad'); return false; }
    this.cash -= d.cost; this.today.other += d.cost;
    this.emit({ kind: 'place', x: (x + d.fw / 2) / RES, z: (z + d.fd / 2) / RES });
    this.recalcAppeal();
    return true;
  }
  moveProp(p: PropInst, x: number, z: number, rot: number): boolean {
    const err = this.canPlaceProp(p.def, x, z, rot, p.id);
    if (err) { this.toast(err, 'bad'); return false; }
    this.freePropSeats(p);
    const o = { x: p.x, z: p.z, rot: p.rot };
    p.x = x; p.z = z; p.rot = rot;
    this.rebuildNav();
    if (!this.connectivityOk()) { Object.assign(p, o); this.rebuildNav(); this.toast('会阻断道路', 'bad'); return false; }
    this.recalcAppeal();
    return true;
  }
  removeProp(p: PropInst) {
    this.freePropSeats(p);
    this.props = this.props.filter((o) => o !== p);
    this.cash += Math.round(PROPS[p.def].cost * 0.5);
    this.rebuildNav();
    this.recalcAppeal();
  }
  freePropSeats(p: PropInst) {
    for (const c of this.customers.values()) if (c.seat && c.seat.kind === 'p' && c.seat.f === p.id) { c.seat = null; c.state = 'stroll'; c.nextThink = 0; this.sendToExit(c); }
    p.occ = p.occ.map(() => 0);
  }
  connectivityOk(): boolean {
    // all shop doors reachable from the west sidewalk gate, and both sides of the street connected
    const g = GATES[0];
    for (const b of this.buildings) {
      if (b.construct > 0) continue;
      const o = b._doorOut ?? doorOut(b);
      if (!this.nav.findPath(g.x, g.z, o.x, o.z, 12000)) return false;
    }
    for (const gg of GATES) if (!this.nav.findPath(g.x, g.z, gg.x, gg.z, 12000)) return false;
    return true;
  }
  pave(tx: number, tz: number, on: boolean): boolean {
    const t = this.tileAt(tx, tz);
    if (!this.ownedTile(tx, tz)) return false;
    for (const b of this.buildings) {
      const [bw, bd] = bFoot(b);
      if (tx * RES >= b.ox && tx * RES < b.ox + bw && tz * RES >= b.oz && tz * RES < b.oz + bd) return false;
    }
    if (on && (t === T.Grass || t === T.Dirt)) {
      if (this.cash < 6) return false;
      this.cash -= 6; this.today.other += 6;
      this.tiles[tz * W + tx] = T.Path;
      return true;
    }
    if (!on && t === T.Path) {
      const p = this.parcelAt(tx, tz);
      this.tiles[tz * W + tx] = p?.id === 'PLAZA' ? T.Dirt : T.Grass;
      return true;
    }
    return false;
  }
  buyParcel(p: Parcel): boolean {
    if (p.owned) return false;
    if (p.stage > this.stage) { this.toast(`需要达到商业阶段 ${p.stage}`, 'bad'); return false; }
    if (this.cash < p.price) { this.toast('资金不足', 'bad'); return false; }
    this.cash -= p.price; this.today.other += p.price;
    p.owned = true;
    this.rebuildNav();
    this.toast(`购得 ${p.name}！可以在上面建造店铺了。`, 'good', { x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 });
    this.emit({ kind: 'buyland', x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 });
    return true;
  }

  // ---------------- staff ----------------
  makeStaff(role: Role, isOwner = false): Staff {
    const rng = this.rng;
    const name = isOwner ? '你' : rng.pick(NAMES_FAMILY) + rng.pick(NAMES_GIVEN);
    const skill = isOwner ? 3 : clamp(Math.round(rng.range(1, 4.6)), 1, 5);
    const attitude = isOwner ? 4 : clamp(Math.round(rng.range(1.5, 5)), 1, 5);
    const speedS = isOwner ? 1.05 : +rng.range(0.85, 1.25).toFixed(2);
    const traits = Object.keys(TRAITS) as Trait[];
    const trait: Trait = isOwner ? 'steady' : rng.pick(traits);
    const wage = isOwner ? 0 : Math.round(24 + skill * 8 + attitude * 3 + (speedS - 1) * 40 + rng.range(-4, 5));
    const s: Staff = {
      id: this.id(), kind: 'staff', name, x: 0, z: 11, heading: 0, path: [], pathI: 0, dest: null, destFace: null,
      speed: 0.22 * speedS, anim: 'idle', animT: 0, carry: null, umbrella: false, look: this.randomLook(true, isOwner), bubble: null,
      stuck: 0, lastProgress: 0, visible: false, seatKey: null, phase: rng.next() * 10,
      role, shop: 0, speedS, skill, attitude, stamina: 100, exp: 0, wage, trait, hiredDay: this.day, absentDay: 0,
      onDuty: false, state: 'off', task: 0, steps: [], stepT: 0, served: 0, isOwner,
    };
    return s;
  }
  refreshCandidates() {
    const roles: Role[] = ['cashier', 'chef', 'waiter', 'stocker', 'cleaner'];
    if (this.stage >= 3) roles.push('manager');
    this.candidates = [];
    for (let i = 0; i < 4; i++) {
      const r = this.rng.pick(roles);
      const s = this.makeStaff(r);
      if (r === 'manager') { s.skill = Math.max(3, s.skill); s.wage += 35; }
      this.candidates.push(s);
    }
  }
  hire(c: Staff, shopId: number): boolean {
    const fee = Math.round(c.wage * 0.5);
    if (this.cash < fee) { this.toast('资金不足（招聘费 ¥' + fee + '）', 'bad'); return false; }
    this.cash -= fee; this.today.other += fee;
    this.candidates = this.candidates.filter((x) => x !== c);
    c.hiredDay = this.day;
    this.staff.set(c.id, c);
    this.agents.set(c.id, c);
    this.assignStaff(c, shopId, c.role);
    const b = this.building(shopId);
    if (b && b.open && this.isShopHours(b, this.hour + 1)) staffArrive(this, c);
    this.toast(`${c.name} 加入了 ${b?.name ?? ''}，担任${roleName(c.role, b?.type)}`, 'good');
    this.checkStage();
    return true;
  }
  fire(s: Staff) {
    if (s.isOwner) return;
    const t = this.tasks.find((t) => t.id === s.task);
    if (t) releaseTask(this, t);
    const b = this.building(s.shop);
    if (b) b.staff = b.staff.filter((x) => x !== s.id);
    this.staff.delete(s.id);
    this.agents.delete(s.id);
    this.toast(`${s.name} 离开了团队`, 'info');
  }
  assignStaff(s: Staff, shopId: number, role: Role) {
    const t = this.tasks.find((t) => t.id === s.task);
    if (t) releaseTask(this, t);
    s.steps = []; s.task = 0; s.carry = null;
    const old = this.building(s.shop);
    if (old) old.staff = old.staff.filter((x) => x !== s.id);
    const b = this.building(shopId);
    s.shop = shopId; s.role = s.isOwner ? 'owner' : role;
    if (b && !b.staff.includes(s.id)) b.staff.push(s.id);
    if (s.onDuty && b) { s.state = 'idle'; const p = b._doorOut!; this.goTo(s, p); }
  }

  randomLook(staff = false, owner = false): Look {
    const r = this.rng;
    const skins = [0xf6d7c0, 0xeec3a0, 0xe0ad84, 0xc98f66, 0x9c6a48, 0xf9e0cf];
    const tops = [0xd9674e, 0x4f7cac, 0xe2b04a, 0x6a9a6b, 0xb5739d, 0xf0ead8, 0x3e5a7a, 0xd98c5f, 0x7b6aa8, 0x5aa6a0, 0xc94f6d, 0x8fa35b, 0xe8d8b8];
    const bottoms = [0x3b4a63, 0x5a4636, 0x2e3a46, 0x8a7a64, 0x4b5d4b, 0x6b5b7b, 0x2f2f35, 0xa38f74];
    const hairs = [0x2a1d17, 0x4a3022, 0x6d4630, 0x1b1b1f, 0xa8794d, 0xd9b77e, 0x8a4b2f, 0x5d5d66, 0xc9c3bd];
    return {
      skin: r.pick(skins), top: r.pick(tops), bottom: r.pick(bottoms), hair: r.pick(hairs), accent: r.pick(tops),
      hairStyle: r.int(0, 4), dress: r.chance(0.28), hat: owner ? 4 : staff ? 0 : r.chance(0.12) ? 1 : r.chance(0.08) ? 2 : 0,
      height: r.range(0.92, 1.08), bag: !staff && r.chance(0.3),
    };
  }

  isShopHours(b: Building, h = this.hour) {
    return h >= b.openH && h < b.closeH;
  }
  shopAcceptsCustomers(b: Building) {
    return b.open && b.construct <= 0 && this.isShopHours(b) && this.staffPresent(b) > 0;
  }
  staffPresent(b: Building) {
    let n = 0;
    for (const id of b.staff) { const s = this.staff.get(id); if (s && s.onDuty && (s.state !== 'arriving' && s.state !== 'leaving' && s.state !== 'off')) n++; }
    return n;
  }

  // ---------------- ovens / stations ----------------
  updateOvens(b: Building) {
    for (const f of b.furniture) {
      if (f.bake && f.bake.done <= this.time && f.bake.qty > 0) {
        if (!this.tasks.some((t) => t.type === 'unload' && t.f === f.id && t.shop === b.id)) {
          this.addTask({ shop: b.id, type: 'unload', roles: ['chef', 'stocker'], prio: 9, f: f.id, pid: f.bake.pid });
          this.emit({ kind: 'ding', ...furnCenterW(b, f), shop: b.id });
        }
      }
    }
  }

  // ---------------- tasks ----------------
  addTask(t: Omit<Task, 'id' | 'claimed' | 'created'>): Task {
    const task: Task = { ...t, id: this.id(), claimed: 0, created: this.time };
    this.tasks.push(task);
    return task;
  }
  removeTask(t: Task) { this.tasks = this.tasks.filter((x) => x !== t); }

  /** Periodic per-shop scan that creates maintenance/production tasks. */
  scanShop(b: Building) {
    if (b.construct > 0) return;
    const def = SHOPS[b.type];
    const working = this.staffPresent(b) > 0;
    // takeOrder/bill tasks whose customers moved on
    for (const t of this.tasks.filter((t) => t.shop === b.id && !t.claimed && (t.type === 'takeOrder' || t.type === 'bill'))) {
      const c = this.customers.get(t.cust!);
      if (!c || c.shop !== b.id || c.state !== (t.type === 'takeOrder' ? 'wantOrder' : 'wantBill')) this.removeTask(t);
    }
    if (!working) return;
    const has = (type: string, pred: (t: Task) => boolean = () => true) => this.tasks.some((t) => t.shop === b.id && t.type === type && pred(t));
    // sanity: queues only hold live customers of this shop
    b.queue = b.queue.filter((id) => { const c = this.customers.get(id); return !!c && c.shop === b.id && (c.state === 'queue' || c.state === 'atCounter'); });
    b.waitList = b.waitList.filter((id) => { const c = this.customers.get(id); return !!c && c.shop === b.id && c.state === 'tableWait'; });
    // counter
    const counter = b.furniture.find((f) => fdef(f).role === 'counter');
    if (counter && b.queue.length && !has('counter')) this.addTask({ shop: b.id, type: 'counter', roles: ['cashier'], prio: 8, f: counter.id });
    // displays
    if (def.mode === 'retail') {
      for (const f of b.furniture) {
        const fd = fdef(f);
        if (fd.role !== 'display' || !f.products.length) continue;
        const cap = Math.floor((fd.capacity ?? 10) / f.products.length);
        for (const pid of f.products) {
          if (!b.menu[pid]?.on) continue;
          const pd = PRODUCTS[pid];
          const cur = f.stock[pid] ?? 0;
          const baking = b.furniture.some((o) => o.bake && o.bake.pid === pid) ? (pd.batch ?? 4) : 0;
          const lowMark = Math.max(2, Math.floor(cap * 0.45)) + bulkDemand(this, b, pid);
          if (cur + baking >= lowMark) continue;
          // stop producing for the day near closing time
          if (def.produced && this.hour > b.closeH - 1.5) continue;
          if (def.produced) {
            if (has('produce', (t) => t.pid === pid) || has('unload', (t) => t.pid === pid)) continue;
            const pending = this.tasks.filter((t) => t.shop === b.id && t.type === 'produce').length;
            const stations = b.furniture.filter((o) => fdef(o).station === pd.station && !o.broken).length;
            if (pending >= Math.max(1, stations)) continue;
            const mult = 1;
            let ok = true;
            for (const [ing, n] of Object.entries(pd.recipe)) if (invCount(b, ing) < n * mult) ok = false;
            if (!ok) { this.flagShortage(b, pid); continue; }
            this.addTask({ shop: b.id, type: 'produce', roles: ['chef'], prio: 6 + (cur === 0 ? 3 : 0), pid, f: f.id });
          } else {
            if (has('restock', (t) => t.f === f.id && t.pid === pid)) continue;
            const ing = Object.keys(pd.recipe)[0];
            if (invCount(b, ing) <= 0) { this.flagShortage(b, pid); continue; }
            this.addTask({ shop: b.id, type: 'restock', roles: ['stocker', 'cashier'], prio: 5 + (cur === 0 ? 4 : 0), pid, f: f.id });
          }
        }
      }
    }
    // dirty tables
    for (const f of b.furniture) {
      if (fdef(f).role !== 'table') continue;
      const hasDish = f.dishes.some((d, si) => d && f.occ[si] === 0);
      if (hasDish && !has('clean', (t) => t.f === f.id)) this.addTask({ shop: b.id, type: 'clean', roles: ['cleaner', 'waiter'], prio: 5, f: f.id });
    }
    // floor
    if (b.clean < 72 && !has('mop') && b.type !== 'stall') this.addTask({ shop: b.id, type: 'mop', roles: ['cleaner'], prio: 2 + (b.clean < 45 ? 4 : 0) });
  }
  flagShortage(b: Building, pid: string) {
    const k = 'short_' + b.id + '_' + pid;
    if ((this.flags[k] ?? -1e9) > this.time - 240) return;
    this.flags[k] = this.time;
    this.toast(`${b.name}：${PRODUCTS[pid].name} 原料不足，去「采购」补货吧`, 'bad', bToWorld(b, b.w, b.d));
  }
  sweepScan() {
    if (!this.litter.length) return;
    for (const l of this.litter) {
      if (this.tasks.some((t) => t.type === 'sweep' && t.x === l.x && t.z === l.z)) continue;
      // nearest shop with a cleaner
      let best: Building | null = null, bd = 14;
      for (const b of this.shops()) {
        const hasCleaner = b.staff.some((id) => { const s = this.staff.get(id); return s && s.onDuty && (s.role === 'cleaner' || s.role === 'manager'); });
        if (!hasCleaner) continue;
        const o = b._doorOut!;
        const d = Math.hypot(o.x - l.x, o.z - l.z);
        if (d < bd) { bd = d; best = b; }
      }
      if (best) this.addTask({ shop: best.id, type: 'sweep', roles: ['cleaner'], prio: 1, x: l.x, z: l.z });
    }
  }

  // ---------------- customers spawn ----------------
  spawnRate(): number {
    const h = this.hour;
    // people per game hour
    const curve =
      h < 6 ? 0.05 : h < 7 ? 0.35 : h < 9 ? 0.95 : h < 11 ? 0.6 : h < 13.5 ? 1.0 : h < 16.5 ? 0.62 : h < 19.5 ? 0.95 : h < 21.5 ? (this.unlocks.nightMarket ? 0.85 : 0.55) : h < 23 ? (this.unlocks.nightMarket ? 0.5 : 0.25) : 0.08;
    const stageBase = [0, 15, 21, 28, 38, 50, 62][this.stage];
    let mul = (0.55 + this.townRep / 90) * (1 + (this.flags.fame ?? 0));
    mul *= 1 + this.streetAppeal / 160;
    mul *= this.mods.spawnMul;
    if (this.strategy === 'mass') mul *= 1.45;
    if (this.strategy === 'themed') mul *= 0.9;
    if (this.strategy === 'premium') mul *= 0.8;
    if (this.strategy === 'diverse') mul *= 1 + 0.08 * new Set(this.shops().map((b) => b.type)).size;
    if (this.rain > 0.6) mul *= 0.6; else if (this.rain > 0.2) mul *= 0.82;
    if (this.snow > 0.3) mul *= 0.75;
    const lampBonus = (h > 18.5 || h < 6) ? 0.6 + Math.min(0.6, this.props.filter((p) => p.def === 'lamp' || p.def === 'stringlights').length * 0.06) : 1;
    return stageBase * curve * mul * lampBonus;
  }
  spawnTick(dt: number) {
    const rate = this.spawnRate();
    this.spawnAcc += (rate / 60) * dt;
    const cap = 70 + this.stage * 8;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.customers.size >= cap) continue;
      spawnCustomer(this);
    }
  }
  /** after loading a save, put passers-by back on the street (customers are not persisted) */
  prewarm() {
    if (this.hour < 6 || this.hour > 22) return;
    const n = Math.min(60, Math.round(this.spawnRate() * 3));
    for (let i = 0; i < n; i++) {
      const c = spawnCustomer(this);
      if (!c || c.path.length < 3) continue;
      const k = Math.floor(this.rng.range(0, c.path.length * 0.7));
      const p = c.path[k];
      c.x = p.x; c.z = p.z; c.pathI = k;
    }
  }
  sendToExit(c: Customer) {
    const g = GATES[c.exitGate];
    c.state = 'leave';
    if (!this.goTo(c, { x: g.x, z: g.z + this.rng.range(-g.w / 2, g.w / 2) * 0.6 })) {
      // fall back to any gate
      for (const gg of GATES) if (this.goTo(c, gg)) return;
      despawnCustomer(this, c);
    }
  }

  // ---------------- couriers & trucks ----------------
  updateCourier(a: AgentBase, dt: number) {
    const c = a as AgentBase & { job: { shop: number; items: Record<string, number>; q: Record<string, number>; trips: number; phase: 'toShop' | 'back' | 'leave'; truck: number; home: P } };
    if (!c.job) { this.agents.delete(a.id); return; }
    if ((c as any).repair) { this.moveAgent(c, dt, 1.2); return; }
    this.moveAgent(c, dt, 1.25);
    if (!this.arrived(c)) {
      if (this.time - c.lastProgress > 6) { this.unstick(c); if (c.dest) this.goTo(c, c.dest); }
      return;
    }
    const j = c.job;
    const b = this.building(j.shop);
    if (j.phase === 'toShop') {
      if (b) this.deliverItems(b, j.items, j.q, true);
      c.carry = null;
      j.phase = 'back';
      if (!this.goTo(c, j.home)) { c.x = j.home.x; c.z = j.home.z; }
    } else if (j.phase === 'back') {
      if (j.truck) {
        const t = this.trucks.find((t) => t.id === j.truck);
        if (t) { t.state = 'drive'; t.stopI++; t.courier = 0; }
        this.agents.delete(c.id);
      } else { this.agents.delete(c.id); }
    }
  }
  deliverItems(b: Building, items: Record<string, number>, q: Record<string, number>, announce: boolean) {
    let total = 0;
    const cap = storageCap(b);
    for (const [ing, n0] of Object.entries(items)) {
      let n = n0;
      const space = cap - invTotal(b);
      if (n > space) { n = Math.max(0, space); }
      if (n > 0) b.inv.push({ ing, qty: n, exp: this.day + INGREDIENTS[ing].shelf, q: q[ing] ?? 2 });
      b.pending[ing] = Math.max(0, (b.pending[ing] ?? 0) - n0);
      total += n;
    }
    if (announce && total) {
      const sp = b.furniture.find((f) => fdef(f).role === 'storage');
      const p = sp ? spotWorld(b, sp, 0) : bToWorld(b, b.w, b.d);
      this.emit({ kind: 'delivery', x: p.x, z: p.z, text: `+${total} 原料`, shop: b.id });
    }
  }
  startDeliveryRun() {
    const stops: Truck['stops'] = [];
    for (const b of this.shops()) {
      const items: Record<string, number> = {}, q: Record<string, number> = {};
      let any = false;
      for (const [ing, n] of Object.entries(b.pending)) {
        if (n <= 0) continue;
        const plan = b.plan[ing];
        const sup = SUPPLIERS[plan?.sup ?? 'market'];
        let got = n;
        if (this.rng.next() > sup.reliability) got = Math.max(0, Math.floor(n * this.rng.range(0.5, 0.85)));
        items[ing] = got; q[ing] = sup.quality; any = true;
        if (got < n) { this.toast(`${b.name}：${sup.name}的${INGREDIENTS[ing].name}只送来 ${got}/${n}`, 'bad'); b.pending[ing] = got; }
      }
      if (any) stops.push({ shop: b.id, items, q });
    }
    if (!stops.length) return;
    stops.sort((a, c) => (this.building(a.shop)!._doorOut!.x) - (this.building(c.shop)!._doorOut!.x));
    const t: Truck = { id: this.id(), x: -3, z: 13.75, stops, stopI: 0, state: 'drive', courier: 0, speed: 0.9, dir: 1, color: 0xd9673e, kind: 'truck' };
    this.trucks.push(t);
  }
  updateTrucks(dt: number) {
    for (const t of [...this.trucks]) {
      if (t.state === 'drive') {
        const stop = t.stops[t.stopI];
        if (!stop) { t.state = 'leave'; continue; }
        const b = this.building(stop.shop);
        if (!b) { t.stopI++; continue; }
        const tx = clamp(b._doorOut!.x, 1, W - 1);
        // crosswalk yield
        let blocked = false;
        if (t.x < 21.6 && t.x + 2.2 > 18.4) for (const c of this.customers.values()) { if (c.z > 12 && c.z < 15 && c.x > 18.8 && c.x < 21.2) { blocked = true; break; } }
        const v = blocked && t.x < 18.6 ? 0 : t.speed;
        if (t.x < tx) { t.x = Math.min(tx, t.x + v * dt); }
        if (Math.abs(t.x - tx) < 0.01) {
          t.state = 'unload';
          const home = { x: t.x, z: 15.3 };
          const cour = this.spawnCourier(home, b, stop.items, stop.q, t.id);
          t.courier = cour ? cour.id : 0;
          if (!cour) { this.deliverItems(b, stop.items, stop.q, true); t.state = 'drive'; t.stopI++; }
        }
      } else if (t.state === 'unload') {
        if (!t.courier || !this.agents.has(t.courier)) { t.state = 'drive'; if (t.stops[t.stopI]) t.stopI++; }
      } else {
        let blocked = false;
        if (t.x < 21.6 && t.x + 2.2 > 18.4) for (const c of this.customers.values()) { if (c.z > 12 && c.z < 15 && c.x > 18.8 && c.x < 21.2) { blocked = true; break; } }
        if (!(blocked && t.x < 18.6)) t.x += t.speed * 1.2 * dt;
        if (t.x > W + 4) this.trucks = this.trucks.filter((x) => x !== t);
      }
    }
  }
  spawnCourier(from: P, b: Building, items: Record<string, number>, q: Record<string, number>, truck: number) {
    const sp = b.furniture.find((f) => fdef(f).role === 'storage') ?? b.furniture.find((f) => fdef(f).role === 'counter');
    if (!sp) return null;
    const target = spotWorld(b, sp, 0);
    const a: any = {
      id: this.id(), kind: 'courier', name: '送货员', x: from.x, z: from.z, heading: 0, path: [], pathI: 0, dest: null, destFace: null,
      speed: 0.26, anim: 'walk', animT: 0, carry: 'box', umbrella: this.rain > 0.3, look: { ...this.randomLook(true), top: 0xd9673e, accent: 0xd9673e, hat: 1 }, bubble: null,
      stuck: 0, lastProgress: this.time, visible: true, seatKey: null, phase: Math.random() * 10,
      job: { shop: b.id, items, q, trips: 1, phase: 'toShop', truck, home: from },
    };
    this.agents.set(a.id, a);
    if (!this.goTo(a, target, target.face)) { this.agents.delete(a.id); return null; }
    return a as AgentBase;
  }
  /** Express order: delivered by a runner from the nearest gate within the hour. */
  expressOrder(b: Building, ing: string, qty: number): boolean {
    const cost = Math.round(INGREDIENTS[ing].cost * SUPPLIERS.express.costMul * qty * (this.mods.costMul[ing] ?? 1));
    if (this.cash < cost) { this.toast('资金不足', 'bad'); return false; }
    if (invTotal(b) + qty > storageCap(b)) { this.toast('仓储空间不足', 'bad'); return false; }
    this.cash -= cost; b.day.purchase += cost; this.today.purchase += cost;
    const o = b._doorOut!;
    let best = GATES[0]; let bd = 1e9;
    for (const g of GATES) { const d = Math.hypot(g.x - o.x, g.z - o.z); if (d < bd) { bd = d; best = g; } }
    const a = this.spawnCourier({ x: best.x, z: best.z }, b, { [ing]: qty }, { [ing]: SUPPLIERS.express.quality }, 0);
    if (!a) this.deliverItems(b, { [ing]: qty }, { [ing]: 2 }, true);
    else (a as any).look.top = 0x4f8a6b;
    this.toast(`已下加急单：${INGREDIENTS[ing].name}×${qty}（¥${cost}），跑腿正在路上`, 'info');
    return true;
  }

  /** Nightly ordering according to each shop's plan. */
  placeNightlyOrders() {
    for (const b of this.shops()) {
      let cost = 0;
      const cap = storageCap(b);
      let room = cap - invTotal(b) - Object.values(b.pending).reduce((a, c) => a + c, 0);
      for (const [ing, plan] of Object.entries(b.plan)) {
        const have = invCount(b, ing) + (b.pending[ing] ?? 0);
        let need = Math.max(0, plan.target - have);
        need = Math.min(need, Math.max(0, room));
        if (need <= 0) continue;
        const sup = SUPPLIERS[plan.sup];
        const unit = INGREDIENTS[ing].cost * sup.costMul * (this.mods.costMul[ing] ?? 1);
        const c = Math.round(unit * need * 100) / 100;
        if (this.cash - c < -200) continue;
        this.cash -= c; cost += c; room -= need;
        b.pending[ing] = (b.pending[ing] ?? 0) + need;
      }
      if (cost > 0) { b.day.purchase += cost; this.today.purchase += cost; }
    }
  }

  // ---------------- time callbacks ----------------
  onHour() {
    const h = Math.round(this.hour);
    if (h === 6) this.startDeliveryRun();
    if (h === 21) this.placeNightlyOrders();
    // staff shifts
    for (const s of this.staff.values()) {
      const b = this.building(s.shop);
      if (!b) continue;
      const arriveH = Math.max(5, b.openH - 1);
      if (!s.onDuty && h === arriveH && b.open && b.construct <= 0 && s.absentDay !== this.day) staffArrive(this, s);
    }
    this.recalcAppeal();
    this.checkStage();
    if (h === 12 || h === 18) this.refreshCandidatesMaybe();
  }
  refreshCandidatesMaybe() { if (this.candidates.length < 2) this.refreshCandidates(); }

  onNewDay() {
    // settle at midnight: wages, maintenance, spoilage
    const d = this.day - 1;
    let wages = 0, maint = 0, waste = 0;
    for (const s of this.staff.values()) {
      if (s.isOwner) continue;
      const b = this.building(s.shop);
      const hours = b ? Math.max(4, b.closeH - b.openH + 1) : 10;
      const w = s.absentDay === d ? 0 : Math.round(s.wage * hours / 10);
      wages += w; if (b) b.day.wages += w;
      s.stamina = Math.min(100, s.stamina + 60);
    }
    for (const b of this.buildings) {
      if (b.construct > 0) continue;
      let m = SHOPS[b.type].maintenance * [1, 1.5, 2.2][b.level - 1] + b.furniture.length * 0.8 + (b.closeH - b.openH) * 0.9;
      if (this.strategy === 'diverse') m *= 1.15;
      if (this.unlocks.nightMarket) m *= 1.2;
      m = Math.round(m); maint += m; b.day.maint += m;
      // spoilage
      for (const bt of b.inv) {
        if (bt.exp <= this.day) {
          const loss = bt.qty * INGREDIENTS[bt.ing].cost; waste += loss; b.day.waste += loss; bt.qty = 0;
          this.toast(`${b.name}：${INGREDIENTS[bt.ing].name}×${Math.round(bt.qty || 0) || ''} 过期报废`, 'bad');
        }
      }
      b.inv = b.inv.filter((x) => x.qty > 0);
      // produced display goods go stale
      for (const f of b.furniture) {
        for (const pid of Object.keys(f.stock)) {
          const pd = PRODUCTS[pid];
          if (pd.shelfDays && pd.shelfDays <= 1 && f.stock[pid] > 0) {
            const n = f.stock[pid];
            const loss = n * Object.entries(pd.recipe).reduce((a, [ing, k]) => a + INGREDIENTS[ing].cost * k, 0) / (pd.batch ?? 1) * (pd.batch ?? 1);
            waste += loss; b.day.waste += loss; f.stock[pid] = 0;
          }
        }
      }
      b.novelty = Math.max(0, b.novelty - 0.12);
      // reputation drifts slowly toward 50
      b.rep += (50 - b.rep) * 0.03;
      const rec = { ...b.day };
      b.history.push(rec); if (b.history.length > 14) b.history.shift();
    }
    waste = Math.round(waste);
    this.cash -= wages + maint;
    let rev = 0, cogs = 0, served = 0, lost = 0, satS = 0, satN = 0;
    for (const b of this.buildings) { rev += b.day.rev; cogs += b.day.cogs; served += b.day.served; lost += b.day.lost; satS += b.day.satSum; satN += b.day.satN; }
    const rep: DayReport = {
      day: d, rev: Math.round(rev), cogs: Math.round(cogs), purchase: Math.round(this.today.purchase), wages, maint, waste, other: Math.round(this.today.other),
      served, lost, sat: satN ? Math.round(satS / satN) : 0, rep: Math.round(this.townRep), visitors: this.today.visitors, cash: Math.round(this.cash),
    };
    this.reports.push(rep); if (this.reports.length > 30) this.reports.shift();
    for (const b of this.buildings) b.day = newDay();
    this.today = { visitors: 0, other: 0, purchase: 0, startCash: this.cash };
    this.flags.reportReady = d;
    this.weatherPlan = dailyWeather(this, this.day);
    rollDailyEvents(this);
    this.refreshCandidates();
    for (const s of this.staff.values()) { s.exp += 1; if (s.exp >= 6 * s.skill && s.skill < 5) { s.skill++; s.exp = 0; this.toast(`${s.name} 熟练度提升到 ${s.skill} 级`, 'good'); } }
    if (this.cash < 0) this.toast('现金为负！暂停采购会更难经营，考虑降低成本。', 'bad');
  }

  // ---------------- weather ----------------
  updateWeather(dt: number) {
    const h = this.hour;
    let kind: WeatherKind = 'sunny';
    for (const w of this.weatherPlan) if (h >= w.from && h < w.to) kind = w.kind;
    this.weather = kind;
    const rainT = kind === 'storm' ? 1 : kind === 'rain' ? 0.55 : 0;
    const snowT = kind === 'snow' ? 0.8 : 0;
    const cloudT = kind === 'sunny' ? 0.05 : kind === 'cloudy' ? 0.6 : kind === 'festival' ? 0.1 : 0.85;
    const k = Math.min(1, dt * 0.05);
    this.rain += (rainT - this.rain) * k;
    this.snow += (snowT - this.snow) * k;
    this.cloud += (cloudT - this.cloud) * k;
    const seasonT = [17, 29, 19, 3][this.season];
    const daily = Math.sin(((h - 9) / 24) * Math.PI * 2) * 4;
    this.temp = seasonT + daily - this.rain * 4 - this.snow * 3;
  }

  // ---------------- appeal / reputation ----------------
  recalcAppeal() {
    let street = 0;
    for (const p of this.props) street += PROPS[p.def].appeal;
    street -= this.litter.length * 2;
    this.streetAppeal = Math.max(0, street);
    for (const b of this.buildings) {
      let a = [12, 30, 48][b.level - 1];
      if (b.type === 'stall') a = [10, 26, 40][b.level - 1];
      for (const f of b.furniture) a += fdef(f).appeal;
      const o = b._doorOut ?? doorOut(b);
      for (const p of this.props) {
        const d = PROPS[p.def];
        const dist = Math.hypot((p.x + d.fw / 2) / RES - o.x, (p.z + d.fd / 2) / RES - o.z);
        if (dist < d.radius) a += d.appeal * (1 - dist / d.radius) * 1.4;
      }
      a += (b.clean - 70) * 0.3;
      a += (b.w * b.d - 25) * 0.4;
      b.appeal = clamp(a, 0, 100);
    }
    const shops = this.shops();
    if (shops.length) {
      let rs = 0, wsum = 0;
      for (const b of shops) { const w = b.type === 'stall' ? 0.6 : 1 + b.level * 0.3; rs += b.rep * w; wsum += w; }
      this.townRep = clamp(rs / wsum * 0.85 + Math.min(15, this.streetAppeal / 8), 0, 100);
    }
  }

  // ---------------- player decisions: research, promotions, strategy ----------------
  buyUnlock(id: string): boolean {
    const u = UNLOCKS.find((x) => x.id === id);
    if (!u || this.unlocks[id]) return false;
    if (u.stage > this.stage) { this.toast(`需要商业阶段 ${u.stage}`, 'bad'); return false; }
    if (this.cash < u.cost) { this.toast('资金不足', 'bad'); return false; }
    this.cash -= u.cost; this.today.other += u.cost;
    this.unlocks[id] = true;
    if (u.product) for (const b of this.buildings) if (b.menu[u.product]) b.menu[u.product].on = true;
    this.toast(`解锁「${u.name}」！`, 'good');
    return true;
  }
  launchPromo(b: Building, kind: string): boolean {
    const p = PROMOS[kind];
    if (!p) return false;
    if (b.promo && b.promo.until > this.time) { this.toast('这家店已经有进行中的活动', 'bad'); return false; }
    if (this.cash < p.cost) { this.toast('资金不足', 'bad'); return false; }
    this.cash -= p.cost; this.today.other += p.cost;
    b.promo = { kind, until: this.time + p.hours * 60 };
    this.toast(`${b.name}：${p.name}开始！`, 'good', b._doorOut);
    this.emit({ kind: 'event', x: b._doorOut!.x, z: b._doorOut!.z });
    return true;
  }
  setStrategy(s: Strategy): boolean {
    if (s === this.strategy) return false;
    const cost = this.strategy === 'none' ? 0 : 800;
    if (this.stage < 3) { this.toast('商业阶段 3 后才能确定街区定位', 'bad'); return false; }
    if (this.cash < cost) { this.toast('资金不足（转型费 ¥' + cost + '）', 'bad'); return false; }
    this.cash -= cost; this.today.other += cost;
    this.strategy = s;
    this.toast(`商业街定位：${STRATEGIES[s].name}`, 'good');
    this.checkStage();
    return true;
  }

  // ---------------- progression ----------------
  goals(): { text: string; done: boolean }[] {
    const nonStall = this.shops().filter((b) => b.type !== 'stall');
    const hired = [...this.staff.values()].filter((s) => !s.isOwner).length;
    const types = new Set(nonStall.map((b) => b.type)).size;
    const lastRev = this.reports.length ? this.reports[this.reports.length - 1].rev : 0;
    const visitors = this.reports.length ? this.reports[this.reports.length - 1].visitors : 0;
    switch (this.stage) {
      case 1: return [
        { text: '完成第一笔交易', done: this.totalSales >= 1 },
        { text: '累计售出 25 份', done: this.totalSales >= 25 },
        { text: '为小摊加装遮阳棚（升级到2级）', done: (this.buildings.find((b) => b.type === 'stall')?.level ?? 1) >= 2 },
        { text: '买下隔壁地块并建一家固定店铺', done: nonStall.length >= 1 },
      ];
      case 2: return [
        { text: '雇佣 2 名员工', done: hired >= 2 },
        { text: '把一家店铺升级到 2 级', done: nonStall.some((b) => b.level >= 2) },
        { text: '声望达到 45', done: this.townRep >= 45 },
      ];
      case 3: return [
        { text: '经营 3 家不同类型的店铺', done: types >= 3 },
        { text: '单日营业额达到 ¥1500', done: lastRev >= 1500 },
      ];
      case 4: return [
        { text: '拥有 4 家固定店铺', done: nonStall.length >= 4 },
        { text: '声望达到 60', done: this.townRep >= 60 },
        { text: '街道环境分达到 50', done: this.streetAppeal >= 50 },
        { text: '单日客流达到 140 人', done: visitors >= 140 },
      ];
      case 5: return [
        { text: '拥有 6 家固定店铺', done: nonStall.length >= 6 },
        { text: '建成石砌喷泉', done: this.props.some((p) => p.def === 'fountain') },
        { text: '选择商业街定位路线', done: this.strategy !== 'none' },
        { text: '声望达到 75', done: this.townRep >= 75 },
        { text: '单日营业额达到 ¥4000', done: lastRev >= 4000 },
      ];
      default: return [{ text: '自由经营：打造独一无二的商业社区', done: false }];
    }
  }
  checkStage() {
    if (this.stage >= 6) return;
    const g = this.goals();
    const done = g.every((x) => x.done);
    if (done) {
      this.stage++;
      this.emit({ kind: 'stage', x: 20, z: 15, value: this.stage });
      this.toast(`商业街进入新阶段：${STAGE_NAMES[this.stage - 1]}！`, 'good');
      this.refreshCandidates();
      this.flags.stageUp = this.stage;
    }
  }
}

export const STAGE_NAMES = ['路边小摊', '第一家店铺', '扩建与雇佣', '多店经营', '热闹商业街', '繁华商业社区'];

export function roleName(r: Role, t?: ShopType) {
  if (r === 'chef' && t) return ({ stall: '摊主', cafe: '咖啡师', bakery: '烘焙师', restaurant: '厨师', grocery: '理货员', florist: '花艺师' } as const)[t];
  return ({ owner: '店主', cashier: '收银员', chef: '制作员', waiter: '服务员', stocker: '补货员', cleaner: '清洁员', manager: '店长' } as const)[r];
}

export function faceAngle(face: number) { return [0, Math.PI / 2, Math.PI, -Math.PI / 2][face & 3]; }
export function turnToward(cur: number, want: number, k: number) {
  let d = want - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + d * Math.min(1, k * 4);
}

export function propCells(p: PropInst): { cx: number; cz: number; blocked: boolean }[] {
  const d = PROPS[p.def];
  const out: { cx: number; cz: number; blocked: boolean }[] = [];
  const [w, h] = p.rot & 1 ? [d.fd, d.fw] : [d.fw, d.fd];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    // unrotate to check blocked
    let li = i, lj = j;
    switch (p.rot & 3) { case 1: li = d.fw - 1 - j; lj = i; break; case 2: li = d.fw - 1 - i; lj = d.fd - 1 - j; break; case 3: li = j; lj = d.fd - 1 - i; break; }
    const blocked = d.blocked === 'all' ? true : d.blocked.some(([bx, bz]) => bx === li && bz === lj);
    out.push({ cx: p.x + i, cz: p.z + j, blocked });
  }
  return out;
}
export function propSpot(p: PropInst, si: number): { x: number; z: number; face: number } {
  const d = PROPS[p.def];
  const s = d.seats![si];
  let x = s.x, z = s.z;
  switch (p.rot & 3) { case 1: [x, z] = [s.z, d.fw - s.x]; break; case 2: [x, z] = [d.fw - s.x, d.fd - s.z]; break; case 3: [x, z] = [d.fd - s.z, s.x]; break; }
  return { x: (p.x + x) / RES, z: (p.z + z) / RES, face: (s.face + p.rot) & 3 };
}
export function propCenter(p: PropInst): P {
  const d = PROPS[p.def];
  const [w, h] = p.rot & 1 ? [d.fd, d.fw] : [d.fw, d.fd];
  return { x: (p.x + w / 2) / RES, z: (p.z + h / 2) / RES };
}
export function furnCenterW(b: Building, f: Furniture): P {
  const d = fdef(f);
  const [lx, lz] = rotLocalSpot(f, d.fw / 2, d.fd / 2);
  return bToWorld(b, lx, lz);
}
function rotLocalSpot(f: Furniture, px: number, pz: number): [number, number] {
  const d = FURN[f.def];
  let x = px, z = pz;
  switch (f.rot & 3) { case 1: [x, z] = [pz, d.fw - px]; break; case 2: [x, z] = [d.fw - px, d.fd - pz]; break; case 3: [x, z] = [d.fd - pz, px]; break; }
  return [f.x + x, f.z + z];
}
export type { SupplierId };
void ARCHETYPES;
