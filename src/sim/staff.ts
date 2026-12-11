// Staff behaviour: task claiming, step scripts, shifts, breaks.
import type { Game } from './game';
import { propSpot, propCenter } from './game';
import { clamp } from './rng';
import { PRODUCTS, SHOPS, FURN, PROPS } from './defs';
import { GATES } from './world';
import type { Staff, Task, Step, Customer, Anim } from './state';
import { type Building, type Furniture, fdef, spotWorld, takeIngredients, invCount, bToWorld, doorIn } from './building';
import { counterOrder, waitForPickup, notifyPickup, checkout, takeTableOrder, foodServed, payTable, bubble, lost, leaveShopAndExit } from './customer';

const SECONDARY: Record<string, { types: string[]; pen: number }> = {
  cashier: { types: ['restock', 'clean', 'bill', 'mop', 'prep', 'takeOrder', 'serve'], pen: 3 },
  waiter: { types: ['mop', 'counter', 'restock'], pen: 3 },
  stocker: { types: ['clean', 'mop', 'unload', 'counter'], pen: 3 },
  chef: { types: ['unload', 'restock', 'counter', 'takeOrder', 'serve', 'bill'], pen: 4 },
  cleaner: { types: ['restock', 'serve', 'counter'], pen: 4 },
};

export function canDo(s: Staff, t: Task): number | null {
  if (s.isOwner) return 0;
  if (s.role === 'manager') return 1;
  if (t.roles.includes(s.role)) return 0;
  const sec = SECONDARY[s.role];
  if (sec && sec.types.includes(t.type)) return sec.pen;
  return null;
}

function eff(g: Game, s: Staff, b: Building | undefined, kind: 'work' | 'talk' = 'work'): number {
  let e = 0.7 + s.skill * 0.12;
  if (s.stamina < 30) e *= 0.75;
  if (s.trait === 'hasty') e *= 1.2;
  if (s.trait === 'perfectionist') e *= 0.86;
  if (s.trait === 'clumsy') e *= 1.08;
  if (s.trait === 'chatty' && kind === 'talk') e *= 0.85;
  if (s.role === 'manager' && !s.isOwner) e *= 0.95;
  if (b && b.staff.some((id) => { const m = g.staff.get(id); return m && m !== s && m.role === 'manager' && m.onDuty; })) e *= 1.12;
  // busy shops make people hurry a little
  if (b && b.queue.length > 4) e *= 1.1;
  return e;
}

export function staffArrive(g: Game, s: Staff, instant = false) {
  const b = g.building(s.shop);
  if (!b) return;
  s.onDuty = true; s.visible = true; s.steps = []; s.task = 0; s.carry = null;
  s.umbrella = g.rain > 0.2;
  const target = homeSpot(g, s, b);
  if (instant) {
    s.x = target.x; s.z = target.z; s.state = 'idle'; s.path = [];
    return;
  }
  const o = b._doorOut!;
  let best = GATES[0], bd = 1e9;
  for (const gt of GATES.slice(0, 4)) { const d = Math.hypot(gt.x - o.x, gt.z - o.z); if (d < bd) { bd = d; best = gt; } }
  s.x = best.x; s.z = best.z;
  s.state = 'arriving';
  if (!g.goTo(s, target, target.face)) { s.x = target.x; s.z = target.z; s.state = 'idle'; }
}

function homeSpot(g: Game, s: Staff, b: Building): { x: number; z: number; face: number | null } {
  const counter = b.furniture.find((f) => fdef(f).role === 'counter');
  const pick = (f: Furniture | undefined, si = 0) => (f ? spotWorld(b, f, si) : null);
  let p: { x: number; z: number; face: number } | null = null;
  const role = s.isOwner ? (b.type === 'restaurant' ? 'chef' : b.type === 'grocery' ? 'cashier' : b.type === 'stall' ? 'cashier' : 'chef') : s.role;
  switch (role) {
    case 'cashier': p = pick(counter); break;
    case 'chef': {
      const st = b.furniture.find((f) => fdef(f).role === 'station');
      p = pick(st) ?? pick(counter); break;
    }
    case 'stocker': p = pick(b.furniture.find((f) => fdef(f).role === 'storage')); break;
    case 'waiter': p = pick(b.furniture.find((f) => fdef(f).role === 'pass'), 1) ?? pick(counter, 2); break;
    default: break;
  }
  if (!p) {
    const di = b._doorIn ?? b._doorOut!;
    const c = bToWorld(b, b.w, b.d * 1.1);
    p = { x: (di.x * 2 + c.x) / 3, z: (di.z * 2 + c.z) / 3, face: (b.rot + 2) & 3 };
  }
  return p;
}

export function releaseTask(g: Game, t: Task, remove = false) {
  if (t.claimed) {
    const s = g.staff.get(t.claimed);
    if (s && s.task === t.id) { s.task = 0; s.steps = []; s.stepT = 0; if (s.carry && s.carry !== 'umbrella') s.carry = null; if (s.state === 'working') s.state = 'idle'; }
    if (s) freeStation(g, s);
  }
  t.claimed = 0;
  if (remove) g.removeTask(t);
}

function abortTask(g: Game, s: Staff) {
  const t = g.tasks.find((x) => x.id === s.task);
  freeStation(g, s);
  s.steps = []; s.task = 0; s.stepT = 0; s.carry = null; s.state = 'idle';
  if (t) {
    t.claimed = 0;
    if ((t as any)._cancel || (t as any)._done || t.type === 'counter' || t.type === 'takeOrder' || t.type === 'bill') g.removeTask(t);
  }
}
function finishTask(g: Game, s: Staff) {
  const t = g.tasks.find((x) => x.id === s.task);
  if (t) g.removeTask(t);
  freeStation(g, s);
  s.task = 0; s.steps = []; s.stepT = 0; s.state = 'idle';
  s.served++;
}
function freeStation(g: Game, s: Staff) {
  const b = g.building(s.shop);
  if (!b) return;
  for (const f of b.furniture) {
    const spots = FURN[f.def].spots;
    for (let i = 0; i < spots.length; i++) if (spots[i].kind === 'staff' && f.occ[i] === s.id) f.occ[i] = 0;
  }
}

// ---------------------------------------------------------------- update
export function updateStaff(g: Game, s: Staff, dt: number) {
  s.animT += dt;
  if (!s.onDuty) { s.visible = false; return; }
  if (s.bubble && s.bubble.until < g.time) s.bubble = null;
  const b = g.building(s.shop);
  if (!b) { goHome(g, s); }
  const busy = b ? b.queue.length > 3 || b.waitList.length > 1 : false;
  g.moveAgent(s, dt, (busy ? 1.15 : 1) * (s.stamina < 25 ? 0.85 : 1));
  if (!g.arrived(s) && g.time - s.lastProgress > 5) { g.unstick(s); if (s.dest) g.goTo(s, s.dest, s.destFace); }
  // umbrella when walking outside in rain
  s.umbrella = g.rain > 0.3 && !!b && !insideBuilding(g, s, b) && s.state !== 'working';
  switch (s.state) {
    case 'arriving':
      if (g.arrived(s)) s.state = 'idle';
      return;
    case 'leaving':
      if (g.arrived(s)) { s.onDuty = false; s.visible = false; s.state = 'off'; s.carry = null; }
      return;
    case 'break':
      s.anim = 'rest';
      s.stamina = Math.min(100, s.stamina + dt * 1.6);
      if (s.stamina > 88 || (b && b.queue.length > 5 && s.stamina > 45)) { releaseBreakSeat(g, s); s.state = 'idle'; }
      return;
  }
  if (!b) return;
  // run current script
  if (s.steps.length) {
    s.state = 'working';
    runSteps(g, s, b, dt);
    s.stamina = Math.max(0, s.stamina - dt * (s.trait === 'diligent' ? 0.07 : 0.1));
    return;
  }
  s.stamina = Math.max(0, s.stamina - dt * 0.015);
  // end of shift?
  if (g.hour >= b.closeH || g.hour < 4 || !b.open) {
    const customersLeft = [...g.customers.values()].some((c) => c.shop === b.id);
    const tasksLeft = g.tasks.some((t) => t.shop === b.id && t.type !== 'mop' && t.type !== 'sweep');
    if ((!customersLeft && !tasksLeft) || g.hour >= b.closeH + 1.5 || g.hour < 4) { goHome(g, s); return; }
  }
  const t = pickTask(g, s, b);
  if (t) { startTask(g, s, b, t); return; }
  // idle behaviour
  if (s.stamina < 32 && b.queue.length < 3) { takeBreak(g, s, b); return; }
  idle(g, s, b);
}

function insideBuilding(_g: Game, s: Staff, b: Building) {
  if (b.type === 'stall') return b.level >= 2;
  const [lx, lz] = [s.x, s.z];
  const p0 = bToWorld(b, 0, 0), p1 = bToWorld(b, b.w * 2, b.d * 2);
  return lx > Math.min(p0.x, p1.x) && lx < Math.max(p0.x, p1.x) && lz > Math.min(p0.z, p1.z) && lz < Math.max(p0.z, p1.z);
}

function goHome(g: Game, s: Staff) {
  if (s.state === 'leaving') return;
  const t = g.tasks.find((x) => x.id === s.task);
  if (t) releaseTask(g, t);
  releaseBreakSeat(g, s);
  s.steps = []; s.task = 0; s.carry = null;
  let best = GATES[0], bd = 1e9;
  for (const gt of GATES.slice(0, 4)) { const d = Math.hypot(gt.x - s.x, gt.z - s.z); if (d < bd) { bd = d; best = gt; } }
  s.state = 'leaving';
  if (!g.goTo(s, best)) { s.onDuty = false; s.visible = false; s.state = 'off'; }
}

function idle(g: Game, s: Staff, b: Building) {
  const home = homeSpot(g, s, b);
  const wander = (s.role === 'cleaner' || s.role === 'manager') && !s.isOwner;
  const key = '_idleNext';
  const next = (s as any)[key] ?? 0;
  if (g.arrived(s)) {
    s.anim = 'idle';
    if (g.time > next) {
      (s as any)[key] = g.time + g.rng.range(wander ? 8 : 18, wander ? 20 : 40);
      if (wander || g.rng.chance(0.25)) {
        const di = b._doorIn ?? b._doorOut!;
        const p = { x: di.x + g.rng.range(-1.2, 1.2), z: di.z + g.rng.range(-1.2, 1.2) };
        if (g.nav.passableCell(Math.floor(p.x * 2), Math.floor(p.z * 2))) g.goTo(s, p);
      } else if (Math.hypot(home.x - s.x, home.z - s.z) > 0.2) g.goTo(s, home, home.face);
    }
  }
  if (!s.dest || (g.arrived(s) && Math.hypot(home.x - s.x, home.z - s.z) > 3 && !wander)) g.goTo(s, home, home.face);
}

function takeBreak(g: Game, s: Staff, b: Building) {
  // nearest free public seat, else stand inside
  let best: { p: any; si: number } | null = null, bd = 9;
  const o = b._doorOut!;
  for (const p of g.props) {
    const d = PROPS[p.def]; if (!d.seats) continue;
    const c = propCenter(p); const dist = Math.hypot(c.x - o.x, c.z - o.z);
    if (dist > bd) continue;
    for (let si = 0; si < d.seats.length; si++) if (!p.occ[si]) { best = { p, si }; bd = dist; break; }
  }
  s.state = 'break';
  bubble(g, s, '☕', 10);
  if (best) {
    best.p.occ[best.si] = s.id;
    (s as any)._breakSeat = [best.p.id, best.si];
    const sp = propSpot(best.p, best.si);
    g.goTo(s, sp, sp.face);
  } else {
    const home = homeSpot(g, s, b);
    g.goTo(s, home, home.face);
  }
}
function releaseBreakSeat(g: Game, s: Staff) {
  const bs = (s as any)._breakSeat;
  if (bs) { const p = g.props.find((x) => x.id === bs[0]); if (p && p.occ[bs[1]] === s.id) p.occ[bs[1]] = 0; (s as any)._breakSeat = null; }
}

function pickTask(g: Game, s: Staff, b: Building): Task | null {
  let best: Task | null = null, bs = -1e9;
  for (const t of g.tasks) {
    if (t.shop !== b.id || t.claimed) continue;
    const pen = canDo(s, t);
    if (pen === null) continue;
    let score = t.prio - pen + (g.time - t.created) * 0.06;
    if (t.type === 'counter') score += b.queue.length * 0.3;
    if (t.type === 'sweep' && t.x !== undefined) score -= Math.hypot(t.x - s.x, t.z! - s.z) * 0.1;
    if (score > bs) { bs = score; best = t; }
  }
  return best;
}

function startTask(g: Game, s: Staff, b: Building, t: Task) {
  const steps = buildSteps(g, s, b, t);
  if (!steps) { g.removeTask(t); return; }
  t.claimed = s.id;
  s.task = t.id;
  s.steps = steps;
  s.stepT = 0;
  (s as any)._stepInit = false;
  s.state = 'working';
}

function runSteps(g: Game, s: Staff, b: Building, dt: number) {
  const t = g.tasks.find((x) => x.id === s.task);
  if (!t || (t as any)._cancel) { abortTask(g, s); return; }
  const st = s.steps[0];
  const init = (s as any)._stepInit;
  if (st.k === 'go') {
    if (!init) {
      (s as any)._stepInit = true;
      if (!g.goTo(s, st.p, st.face ?? null)) { abortTask(g, s); return; }
    }
    if (g.arrived(s)) nextStep(s);
  } else if (st.k === 'work') {
    if (!init) { (s as any)._stepInit = true; s.stepT = 0; s.anim = st.anim; s.animT = 0; }
    s.anim = st.anim;
    s.stepT += dt * eff(g, s, b, st.anim === 'talk' ? 'talk' : 'work');
    if (st.fx && g.rng.chance(dt * 0.8)) g.emit({ kind: st.fx, x: s.x, z: s.z, shop: b.id });
    if (s.stepT >= st.t) nextStep(s);
  } else {
    const r = st.fn() as boolean | 'wait';
    if (r === 'wait') {
      s.anim = 'idle';
      (s as any)._waitT = ((s as any)._waitT ?? 0) + dt;
      if ((s as any)._waitT > 8) { (s as any)._waitT = 0; abortTask(g, s); }
      return;
    }
    (s as any)._waitT = 0;
    if (!r) { const t = g.tasks.find((x) => x.id === s.task); if (t) (t as any)._cancel = true; abortTask(g, s); return; }
    nextStep(s);
  }
  if (!s.steps.length) finishTask(g, s);
}
function nextStep(s: Staff) { s.steps.shift(); (s as any)._stepInit = false; s.stepT = 0; }

function quality(g: Game, s: Staff, ingQ: number, f: Furniture | undefined): number {
  let q = ingQ + (s.skill - 3) * 0.28 + (f && f.tier > 1 ? 0.4 : 0) + (s.trait === 'perfectionist' ? 0.5 : 0);
  void g;
  return clamp(q, 1, 5);
}

function reserveStation(b: Building, f: Furniture, s: Staff): boolean | 'wait' {
  const si = FURN[f.def].spots.findIndex((sp) => sp.kind === 'staff');
  if (si < 0) return true;
  if (f.occ[si] && f.occ[si] !== s.id) return 'wait';
  f.occ[si] = s.id;
  void b;
  return true;
}

// ---------------------------------------------------------------- step builders
function buildSteps(g: Game, s: Staff, b: Building, t: Task): Step[] | null {
  const mode = SHOPS[b.type].mode;
  const fById = (id?: number) => b.furniture.find((f) => f.id === id);
  const spot = (f: Furniture, kind: string) => { const i = FURN[f.def].spots.findIndex((x) => x.kind === kind); return i >= 0 ? spotWorld(b, f, i) : null; };
  const counter = b.furniture.find((f) => fdef(f).role === 'counter');
  switch (t.type) {
    case 'counter': {
      const f = fById(t.f) ?? counter;
      if (!f) return null;
      const sp = spot(f, 'staff')!;
      let cust: Customer | undefined;
      let workT = 2.4;
      return [
        { k: 'go', p: sp, face: sp.face },
        { k: 'do', fn: () => {
          const id = b.queue[0];
          cust = id ? g.customers.get(id) : undefined;
          if (!cust) return false;
          if (cust.state !== 'atCounter') return 'wait' as any;
          workT = mode === 'retail' ? 1.4 + cust.basket.length * 0.7 + (b.type === 'florist' ? 2.5 : 0) : 2.2;
          (s.steps[1] as any).t = workT;
          cust.anim = 'pay';
          return true;
        } },
        { k: 'work', t: workT, anim: 'talk' },
        { k: 'do', fn: () => {
          if (!cust || !g.customers.has(cust.id) || cust.state !== 'atCounter') return false;
          if (mode === 'retail') { checkout(g, cust, b); return true; }
          const before = { ...cust };
          void before;
          const item = counterOrder(g, cust, b, 3);
          if (!item) {
            const reason = cust.lostReason || 'price';
            bubble(g, cust, reason === 'soldout' ? '❌' : '💸', 6);
            leaveShopAndExit(g, cust, reason);
            return true;
          }
          const q0 = takeIngredients(b, PRODUCTS[item.pid].recipe);
          const extra = cust.basket.splice(0);
          for (const e of extra) takeIngredients(b, PRODUCTS[e.pid].recipe);
          const order = { id: g.id(), cust: cust.id, pid: item.pid, q: q0 < 0 ? 2 : q0, state: 'queued' as const, created: g.time };
          b.orders.push(order);
          g.addTask({ shop: b.id, type: 'prep', roles: ['chef'], prio: 9, order: order.id, pid: item.pid });
          waitForPickup(g, cust, b);
          return true;
        } },
      ];
    }
    case 'prep': {
      const order = b.orders.find((o) => o.id === t.order);
      if (!order) return null;
      const pd = PRODUCTS[order.pid];
      const stations = b.furniture.filter((f) => fdef(f).station === pd.station && !f.broken);
      if (!stations.length) { if (b.furniture.some((f) => fdef(f).station === pd.station)) return null; return null; }
      // free station first, nearest
      stations.sort((a, c) => (a.occ.some((o) => o) ? 1 : 0) - (c.occ.some((o) => o) ? 1 : 0));
      const st = stations[0];
      const sp = spot(st, 'staff')!;
      const handoff = mode === 'table' ? b.furniture.find((f) => fdef(f).role === 'pass') : counter;
      const hp = handoff ? spot(handoff, 'staff') : null;
      let q = order.q;
      const steps: Step[] = [
        { k: 'go', p: sp, face: sp.face },
        { k: 'do', fn: () => (reserveStation(b, st, s) as any) },
        { k: 'work', t: pd.prep * (st.tier > 1 ? 0.7 : 1), anim: 'cook', fx: pd.station === 'espresso' ? 'steam' : pd.station === 'stove' ? 'sizzle' : pd.station === 'grill' ? 'smoke' : undefined, furn: st.id },
        { k: 'do', fn: () => {
          freeStation(g, s);
          if (!b.orders.includes(order)) return false;
          q = quality(g, s, order.q, st);
          order.q = q;
          s.carry = 'item:' + order.pid;
          return true;
        } },
      ];
      if (hp) steps.push({ k: 'go', p: hp, face: hp.face });
      steps.push({ k: 'do', fn: () => {
        s.carry = null;
        if (!b.orders.includes(order)) return true;
        order.state = 'ready';
        if (mode === 'table') {
          g.addTask({ shop: b.id, type: 'serve', roles: ['waiter'], prio: 8, order: order.id, pid: order.pid });
        } else {
          b.pickup.push({ cust: order.cust, pid: order.pid, q });
          notifyPickup(g, b, order.cust);
          g.emit({ kind: 'ready', x: s.x, z: s.z, shop: b.id });
        }
        return true;
      } });
      return steps;
    }
    case 'serve': {
      const order = b.orders.find((o) => o.id === t.order);
      if (!order) return null;
      const pass = b.furniture.find((f) => fdef(f).role === 'pass');
      const table = b.furniture.find((f) => f.id === order.table);
      if (!pass || !table) return null;
      const pp = spot(pass, 'serve')!;
      const tp = spot(table, 'serve')!;
      return [
        { k: 'go', p: pp, face: pp.face },
        { k: 'do', fn: () => { if (!b.orders.includes(order)) return false; s.carry = 'plate:' + order.pid; return true; } },
        { k: 'go', p: tp, face: tp.face },
        { k: 'work', t: 0.6, anim: 'work' },
        { k: 'do', fn: () => {
          s.carry = null;
          if (!b.orders.includes(order)) return true;
          if (s.trait === 'clumsy' && g.rng.chance(0.05)) {
            g.emit({ kind: 'crash', x: s.x, z: s.z, shop: b.id });
            bubble(g, s, '💦', 5);
            order.state = 'queued';
            // dish lost: needs remaking (if ingredients allow)
            const r = takeIngredients(b, PRODUCTS[order.pid].recipe);
            if (r >= 0) g.addTask({ shop: b.id, type: 'prep', roles: ['chef'], prio: 9, order: order.id, pid: order.pid });
            else { b.orders = b.orders.filter((o) => o !== order); const c = g.customers.get(order.cust); if (c) { c.order = null; c.satAdj -= 20; } }
            return true;
          }
          order.state = 'served';
          foodServed(g, b, order.cust, order.pid, order.q);
          b.orders = b.orders.filter((o) => o !== order);
          return true;
        } },
      ];
    }
    case 'takeOrder': {
      const c = g.customers.get(t.cust!);
      const table = fById(t.f);
      if (!c || !table || c.state !== 'wantOrder') return null;
      const tp = spot(table, 'serve')!;
      const n = 1 + c.members.length;
      return [
        { k: 'go', p: tp, face: tp.face },
        { k: 'work', t: 1.6 + n * 0.7, anim: 'talk' },
        { k: 'do', fn: () => {
          const cc = g.customers.get(t.cust!);
          if (!cc || cc.state !== 'wantOrder') return false;
          takeTableOrder(g, cc, b, 3);
          return true;
        } },
      ];
    }
    case 'bill': {
      const c = g.customers.get(t.cust!);
      const table = fById(t.f);
      if (!c || !table || c.state !== 'wantBill') return null;
      const tp = spot(table, 'serve')!;
      return [
        { k: 'go', p: tp, face: tp.face },
        { k: 'work', t: 1.4, anim: 'talk' },
        { k: 'do', fn: () => {
          const cc = g.customers.get(t.cust!);
          if (!cc || cc.state !== 'wantBill') return false;
          payTable(g, cc, s.attitude);
          return true;
        } },
      ];
    }
    case 'clean': {
      const table = fById(t.f);
      if (!table) return null;
      const tp = spot(table, 'serve') ?? spotWorld(b, table, 0);
      const sink = b.furniture.find((f) => fdef(f).role === 'sink');
      const steps: Step[] = [
        { k: 'go', p: tp, face: tp.face },
        { k: 'work', t: 1.2, anim: 'work' },
        { k: 'do', fn: () => {
          let n = 0;
          table.dishes = table.dishes.map((d, i) => { if (d && !table.occ[i]) { n++; return null; } return d; });
          if (!n) return true;
          s.carry = 'dishes';
          return true;
        } },
      ];
      if (sink) {
        const sp = spot(sink, 'staff')!;
        steps.push({ k: 'go', p: sp, face: sp.face }, { k: 'work', t: 1.6, anim: 'work', fx: 'wash' }, { k: 'do', fn: () => { s.carry = null; b.clean = Math.min(100, b.clean + 1); return true; } });
      } else steps.push({ k: 'do', fn: () => { s.carry = null; return true; } });
      return steps;
    }
    case 'mop': {
      const pts: Step[] = [];
      for (let i = 0; i < 3; i++) {
        let p = null;
        for (let k = 0; k < 10 && !p; k++) {
          const q = bToWorld(b, g.rng.range(1, b.w * 2 - 1), g.rng.range(1, b.d * 2 - 1));
          if (g.nav.passableCell(Math.floor(q.x * 2), Math.floor(q.z * 2))) p = q;
        }
        if (!p) continue;
        pts.push({ k: 'go', p }, { k: 'work', t: 2.2, anim: 'sweep' }, { k: 'do', fn: () => { b.clean = Math.min(100, b.clean + 9); s.carry = 'mop'; return true; } });
      }
      pts.push({ k: 'do', fn: () => { s.carry = null; return true; } });
      return pts.length > 1 ? pts : null;
    }
    case 'sweep': {
      const l = g.litter.find((x) => x.x === t.x && x.z === t.z);
      if (!l) return null;
      return [
        { k: 'do', fn: () => { s.carry = 'broom'; return true; } },
        { k: 'go', p: { x: l.x + 0.3, z: l.z } },
        { k: 'work', t: 1.2, anim: 'sweep' },
        { k: 'do', fn: () => { g.litter = g.litter.filter((x) => x !== l); s.carry = null; g.recalcAppeal(); return true; } },
      ];
    }
    case 'produce': {
      const pd = PRODUCTS[t.pid!];
      const storage = b.furniture.find((f) => fdef(f).role === 'storage');
      const stations = b.furniture.filter((f) => fdef(f).station === pd.station && !f.broken);
      const kneader = pd.station === 'oven' ? b.furniture.find((f) => fdef(f).station === 'bench' && !f.broken) : undefined;
      if (!storage || !stations.length) return null;
      const st = stations.find((f) => !f.bake && !f.occ.some((o) => o)) ?? stations.find((f) => !f.bake);
      if (!st) return null; // all ovens busy
      const ssp = spot(storage, 'staff')!;
      const stp = spot(st, 'staff')!;
      // bake a partial batch when ingredients run low instead of failing outright
      let batch = Math.round((pd.batch ?? 4) * (st.tier > 1 ? 1.5 : 1));
      let ingQ = 2;
      const steps: Step[] = [
        { k: 'go', p: ssp, face: ssp.face },
        { k: 'work', t: 0.6, anim: 'work' },
        { k: 'do', fn: () => {
          for (const [ing, n] of Object.entries(pd.recipe)) batch = Math.min(batch, Math.floor(invCount(b, ing) / n));
          if (batch <= 0) { g.flagShortage(b, pd.id); return false; }
          ingQ = takeIngredients(b, pd.recipe, batch); if (ingQ < 0) { g.flagShortage(b, pd.id); return false; } s.carry = 'sack'; return true; } },
      ];
      if (kneader) {
        const kp = spot(kneader, 'staff')!;
        steps.push({ k: 'go', p: kp, face: kp.face }, { k: 'do', fn: () => (reserveStation(b, kneader, s) as any) }, { k: 'work', t: pd.prep * 0.6, anim: 'cook', fx: 'flour', furn: kneader.id }, { k: 'do', fn: () => { freeStation(g, s); s.carry = 'tray:' + pd.id; return true; } });
      }
      steps.push({ k: 'go', p: stp, face: stp.face });
      if (pd.station === 'oven') {
        steps.push({ k: 'do', fn: () => { if (st.bake) return 'wait' as any; return true; } });
        steps.push({ k: 'work', t: 1, anim: 'work' });
        steps.push({ k: 'do', fn: () => {
          s.carry = null;
          st.bake = { pid: pd.id, qty: batch, q: quality(g, s, ingQ, st), done: g.time + pd.prep * 2.2 * (st.tier > 1 ? 0.75 : 1) };
          g.emit({ kind: 'ovenOn', x: stp.x, z: stp.z, shop: b.id });
          return true;
        } });
      } else {
        steps.push({ k: 'do', fn: () => (reserveStation(b, st, s) as any) });
        steps.push({ k: 'work', t: pd.prep * (st.tier > 1 ? 0.7 : 1), anim: 'cook', fx: b.type === 'florist' ? 'petal' : undefined, furn: st.id });
        let q = 2;
        steps.push({ k: 'do', fn: () => { freeStation(g, s); q = quality(g, s, ingQ, st); s.carry = 'tray:' + pd.id; return true; } });
        const disp = b.furniture.find((f) => f.id === t.f) ?? b.furniture.find((f) => f.products.includes(pd.id));
        if (!disp) return null;
        const dp = spotWorld(b, disp, 0);
        steps.push({ k: 'go', p: dp, face: dp.face }, { k: 'work', t: 0.8, anim: 'work' }, { k: 'do', fn: () => { addStock(disp, pd.id, batch, q); s.carry = null; g.emit({ kind: 'stocked', x: dp.x, z: dp.z, shop: b.id }); return true; } });
      }
      return steps;
    }
    case 'unload': {
      const oven = fById(t.f);
      if (!oven || !oven.bake) return null;
      const op = spot(oven, 'staff')!;
      let load: { pid: string; qty: number; q: number } | null = null;
      return [
        { k: 'go', p: op, face: op.face },
        { k: 'work', t: 0.8, anim: 'work' },
        { k: 'do', fn: () => { if (!oven.bake) return false; load = { ...oven.bake }; oven.bake = null; s.carry = 'tray:' + load.pid; g.emit({ kind: 'bread', x: op.x, z: op.z, shop: b.id }); return true; } },
        { k: 'do', fn: () => {
          // retarget to a display that has the product
          const disp = b.furniture.filter((f) => f.products.includes(load!.pid)).sort((a, c) => (a.stock[load!.pid] ?? 0) - (c.stock[load!.pid] ?? 0))[0];
          if (!disp) { s.carry = null; return false; }
          const dp = spotWorld(b, disp, 0);
          s.steps.splice(1, 0, { k: 'go', p: dp, face: dp.face }, { k: 'work', t: 0.8, anim: 'work' }, { k: 'do', fn: () => { addStock(disp, load!.pid, load!.qty, load!.q); s.carry = null; g.emit({ kind: 'stocked', x: dp.x, z: dp.z, shop: b.id }); return true; } });
          return true;
        } },
      ];
    }
    case 'restock': {
      const disp = fById(t.f);
      const storage = b.furniture.find((f) => fdef(f).role === 'storage');
      if (!disp || !storage) return null;
      const pd = PRODUCTS[t.pid!];
      const ing = Object.keys(pd.recipe)[0];
      const ssp = spot(storage, 'staff')!;
      const dp = spotWorld(b, disp, 0);
      let n = 0, q = 2;
      return [
        { k: 'go', p: ssp, face: ssp.face },
        { k: 'work', t: 0.7, anim: 'work' },
        { k: 'do', fn: () => {
          const cap = Math.floor((fdef(disp).capacity ?? 10) / Math.max(1, disp.products.length));
          const want = Math.max(0, cap - (disp.stock[pd.id] ?? 0));
          const have = b.inv.filter((x) => x.ing === ing).reduce((a, x) => a + x.qty, 0);
          n = Math.min(want, have, 10);
          if (n <= 0) return false;
          q = takeIngredients(b, { [ing]: n });
          s.carry = 'box';
          return true;
        } },
        { k: 'go', p: dp, face: dp.face },
        { k: 'work', t: 0.6 + n * 0.12, anim: 'work' },
        { k: 'do', fn: () => { addStock(disp, pd.id, n, q); s.carry = null; g.emit({ kind: 'stocked', x: dp.x, z: dp.z, shop: b.id }); return true; } },
      ];
    }
    case 'repair':
      return null;
  }
  return null;
}

export function addStock(f: Furniture, pid: string, n: number, q: number) {
  const cur = f.stock[pid] ?? 0;
  const cq = f.stockQ[pid] ?? q;
  f.stock[pid] = cur + n;
  f.stockQ[pid] = (cur * cq + n * q) / Math.max(1, cur + n);
}
void doorIn; void lost; void ({} as Anim);
