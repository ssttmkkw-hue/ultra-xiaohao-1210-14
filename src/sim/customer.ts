// Customer behaviour: utility-based shop choice + per-service-mode state machines.
import type { Game, PropInst } from './game';
import { propSpot, propCenter, faceAngle } from './game';
import { clamp } from './rng';
import { ARCHETYPES, PRODUCTS, PROPS, SHOPS, NAMES_FAMILY, NAMES_GIVEN, type Archetype, type Need } from './defs';
import { GATES } from './world';
import type { Customer, BasketItem } from './state';
import { type Building, type Furniture, fdef, spotWorld, canMake, bToWorld } from './building';
import { reviewText } from './events';

const THINK = 1.4;

// --------------------------------------------------------------- spawning
export function spawnCustomer(g: Game, opts: Partial<{ arch: Archetype; gate: number; special: Customer['special']; group: number; regular: number; target: number; party: number }> = {}): Customer | null {
  const rng = g.rng;
  const h = g.hour;
  let reg = opts.regular ? g.regulars.find((r) => r.id === opts.regular) : undefined;
  if (!reg && !opts.arch && !opts.special && g.regulars.length && rng.chance(Math.min(0.3, g.regulars.length * 0.025))) {
    const cand = g.regulars.filter((r) => r.lastDay !== g.day || rng.chance(0.15));
    if (cand.length) reg = rng.pick(cand);
  }
  let arch: Archetype = opts.arch ?? reg?.arch ?? pickArchetype(g);
  const A = ARCHETYPES[arch];
  // gates: favour the sidewalks
  const gate = opts.gate ?? rng.weighted([0, 1, 2, 3, 4, 5, 6, 7], (i) => (i < 4 ? 3 : 1));
  let exit = rng.weighted([0, 1, 2, 3, 4, 5, 6, 7], (i) => (i === gate ? 0 : (GATES[i].x > 20) !== (GATES[gate].x > 20) ? 3 : 0.6));
  const G = GATES[gate];
  const look = reg ? reg.look : g.randomLook(false);
  const c: Customer = {
    id: g.id(), kind: 'customer', name: reg ? reg.name : rng.pick(NAMES_FAMILY) + rng.pick(NAMES_GIVEN),
    x: G.x, z: G.z + rng.range(-G.w / 2, G.w / 2) * 0.8, heading: G.x < 20 ? Math.PI / 2 : -Math.PI / 2,
    path: [], pathI: 0, dest: null, destFace: null,
    speed: 0.2 * (arch === 'office' ? 1.22 : arch === 'leisure' ? 0.82 : arch === 'student' ? 1.08 : 1) * rng.range(0.92, 1.08),
    anim: 'walk', animT: 0, carry: null, umbrella: false, look, bubble: null, stuck: 0, lastProgress: g.time, visible: true, seatKey: null,
    phase: rng.next() * 10,
    arch, budget: rng.range(A.budget[0], A.budget[1]) * (g.strategy === 'premium' && arch === 'gourmet' ? 1.3 : 1), spent: 0,
    needs: rollNeeds(g, arch), patience: A.patience * rng.range(0.8, 1.25), waited: 0, mood: 65,
    state: 'stroll', stateT: g.time, shop: 0, considered: [], visitedShops: 0, exitGate: exit, leader: 0, members: [],
    basket: [], order: null, seat: null, consumeUntil: 0, regular: reg ? reg.id : 0, special: opts.special ?? '', partyId: opts.party ?? 0,
    satAdj: 0, lostReason: '', dineIn: rng.chance(A.dineIn), nextThink: g.time + rng.range(0.5, 2), litter: false, sheltering: false, wantsRest: rng.chance(0.15),
  };
  if (reg) { reg.lastDay = g.day; c.patience *= 1.25; }
  c.umbrella = g.rain > 0.15 && rng.chance(0.75);
  g.customers.set(c.id, c);
  g.agents.set(c.id, c);
  g.today.visitors++;
  if (opts.target) c.considered.push(-1);
  if (!g.goTo(c, { x: GATES[exit].x, z: GATES[exit].z })) {
    // pick another exit
    for (let i = 0; i < GATES.length; i++) if (i !== gate && g.goTo(c, GATES[i])) { c.exitGate = i; break; }
  }
  if (!c.path.length) { despawnCustomer(g, c); return null; }
  // companions
  const groupN = opts.group ?? (rng.chance(arch === 'student' || arch === 'leisure' || arch === 'trendy' ? 0.35 : 0.12) ? rng.int(1, 2) : 0);
  for (let i = 0; i < groupN; i++) {
    const m = spawnCustomer(g, { arch: rng.chance(0.6) ? arch : pickArchetype(g), gate, group: 0, party: opts.party });
    if (!m) continue;
    m.leader = c.id; m.exitGate = c.exitGate; m.state = 'follow'; m.special = c.special === 'tour' ? 'tour' : '';
    m.x = c.x - Math.sin(c.heading) * 0.5 * (i + 1) + rng.range(-0.2, 0.2); m.z = c.z + rng.range(-0.3, 0.3);
    m.needs = { ...c.needs };
    c.members.push(m.id);
  }
  return c;
}

function pickArchetype(g: Game): Archetype {
  const h = g.hour;
  const w: Record<Archetype, number> = { thrifty: 1.2, gourmet: 0.6 + g.stage * 0.1, office: 0.4, leisure: 1, impulse: 0.8, trendy: 0.5, picky: 0.5, student: 0.3 };
  if (h >= 7 && h < 9.5) { w.office = 3; w.student = 0.8; }
  if (h >= 11.5 && h < 13.5) w.office = 2;
  if (h >= 15.5 && h < 18) w.student = 2.2;
  if (h >= 17.5 && h < 19.5) w.office = 2.2;
  if (h >= 9.5 && h < 16) { w.leisure = 2; w.picky = 0.9; }
  if (g.strategy === 'premium') { w.gourmet *= 2.6; w.picky *= 2; w.thrifty *= 0.4; w.student *= 0.5; }
  if (g.strategy === 'mass') { w.thrifty *= 2.2; w.student *= 2; w.gourmet *= 0.5; }
  if (g.strategy === 'themed') { w.trendy *= 3; w.impulse *= 1.5; }
  if (g.strategy === 'diverse') { w.leisure *= 1.5; w.impulse *= 1.3; }
  if (g.mods.demand.trend) w.trendy *= 2.5;
  const arr = Object.keys(w) as Archetype[];
  return g.rng.weighted(arr, (a) => w[a]);
}

function rollNeeds(g: Game, arch: Archetype): Partial<Record<Need, number>> {
  const r = g.rng, h = g.hour;
  const n: Partial<Record<Need, number>> = {};
  const add = (k: Need, v: number) => (n[k] = clamp((n[k] ?? 0) + v, 0, 1));
  add('drink', r.range(0, 0.5));
  add('food', r.range(0, 0.35));
  add('sweet', r.range(0, 0.35));
  add('grocery', r.range(0, 0.3));
  add('flower', r.range(0, 0.12));
  if (h < 10) { add('coffee', r.range(0.3, 0.9)); add('bread', r.range(0.3, 0.9)); }
  else if (h < 14) { add('food', r.range(0.4, 1)); add('drink', 0.2); }
  else if (h < 17) { add('sweet', r.range(0.2, 0.7)); add('coffee', r.range(0.1, 0.6)); add('flower', r.range(0, 0.4)); }
  else if (h < 20.5) { add('food', r.range(0.3, 0.9)); add('grocery', r.range(0.2, 0.8)); add('bread', r.range(0, 0.5)); add('flower', r.range(0, 0.25)); }
  else { add('food', r.range(0.2, 0.6)); add('drink', r.range(0.2, 0.6)); }
  if (arch === 'office') { add('coffee', 0.35); }
  if (arch === 'student') { add('sweet', 0.3); add('drink', 0.2); }
  if (arch === 'gourmet') { add('food', 0.2); add('flower', 0.15); }
  if (arch === 'leisure') { add('coffee', 0.2); add('flower', 0.15); add('sweet', 0.2); }
  if (g.temp > 26) add('drink', 0.3);
  if (g.mods.demand.festival) { add('food', 0.25); add('sweet', 0.25); add('flower', 0.2); }
  return n;
}

// --------------------------------------------------------------- utilities
export function effectivePrice(g: Game, b: Building, pid: string): number {
  let p = b.menu[pid]?.price ?? PRODUCTS[pid].ref;
  if (b.promo && b.promo.kind === 'discount' && b.promo.until > g.time) p *= 0.8;
  if (b.discountEvening && g.hour >= 18 && PRODUCTS[pid].shelfDays === 1) p *= 0.6;
  if (g.unlocks.memberCard) p *= 0.97;
  return Math.round(p * 10) / 10;
}

function productNeed(g: Game, c: Customer, pid: string): number {
  const pd = PRODUCTS[pid];
  let v = 0;
  for (const n of pd.needs) v = Math.max(v, c.needs[n] ?? 0);
  if (pd.temp === 'cold') v *= g.temp > 24 ? 1.45 : g.temp < 10 ? 0.45 : 1;
  if (pd.temp === 'hot') v *= g.temp < 12 ? 1.5 : g.temp > 26 ? 0.55 : 1;
  const trend = g.mods.demand[pid];
  if (trend) v *= trend;
  return v;
}

function priceTolerance(g: Game, c: Customer, b: Building): number {
  const A = ARCHETYPES[c.arch];
  let t = 1 + (1 - A.priceSens) * 0.75 + (b.qual - 3) * 0.14 * (0.4 + A.qualityDemand) + (b.rep - 50) / 220;
  if (g.strategy === 'premium') t += 0.3;
  if (g.strategy === 'mass') t -= 0.2;
  if (c.regular) t += 0.1;
  return t;
}

function acceptProb(g: Game, c: Customer, b: Building, pid: string): number {
  const price = effectivePrice(g, b, pid);
  if (price > c.budget - c.spent) return 0;
  const ratio = price / PRODUCTS[pid].ref;
  const tol = priceTolerance(g, c, b);
  return 1 / (1 + Math.exp(-(tol - ratio) * 7));
}

export function shopUtility(g: Game, c: Customer, b: Building): number {
  if (!g.shopAcceptsCustomers(b)) return 0;
  const A = ARCHETYPES[c.arch];
  let need = 0;
  let priceF = 0;
  for (const pid of Object.keys(b.menu)) {
    if (!b.menu[pid].on) continue;
    const n = productNeed(g, c, pid);
    if (n > need) { need = n; priceF = acceptProb(g, c, b, pid); }
  }
  if (need < 0.12) return 0;
  let u = need * (0.35 + 0.65 * priceF);
  u *= 0.55 + b.rep / 100;
  u *= 1 + (b.qual - 3) * 0.12 * A.qualityDemand;
  u *= 1 + ((b.appeal - 40) / 100) * (0.3 + A.ambience);
  if (b.clean < 50) u *= 0.75 + A.ambience * -0.2 + 0.2;
  // queue / crowd
  const waiting = b.queue.length + b.waitList.length;
  const tolerable = c.patience / 4;
  if (waiting > tolerable) u *= Math.max(0.1, 1 - (waiting - tolerable) * 0.18);
  else if (waiting > 0) u *= 1 + Math.min(0.25, waiting * 0.05); // "popular place" pull
  // novelty
  u *= 1 + b.novelty * 0.35 * A.novelty;
  // weather
  if (g.rain > 0.25) u *= b.type === 'stall' ? (b.level >= 2 ? 0.75 : 0.45) : 1.2;
  if (g.snow > 0.3 && b.type === 'stall') u *= 0.6;
  // regular loyalty
  if (c.regular) { const r = g.regulars.find((x) => x.id === c.regular); if (r && r.fav === b.id) u *= 1.6 + r.loyalty * 0.1; }
  // promotion
  if (b.promo && b.promo.until > g.time) u *= b.promo.kind === 'flyer' ? 1.35 : b.promo.kind === 'discount' ? 1.2 : 1.1;
  if (c.visitedShops > 0) u *= g.strategy === 'diverse' ? 0.85 : 0.5;
  if (g.mods.demand['rival_' + b.type]) u *= 0.7;
  return u;
}

// --------------------------------------------------------------- main update
export function updateCustomer(g: Game, c: Customer, dt: number) {
  c.animT += dt;
  if (c.bubble && c.bubble.until < g.time) c.bubble = null;
  const seated = c.state === 'consume' || c.state === 'toRestSeated' || c.state === 'atTable' || c.state === 'rest' || c.state === 'menu' || c.state === 'wantOrder' || c.state === 'waitFood' || c.state === 'eating' || c.state === 'wantBill';
  if (!seated) g.moveAgent(c, dt);
  // stuck handling
  if (!g.arrived(c) && g.time - c.lastProgress > 5) {
    g.unstick(c);
    if (c.dest) { if (!g.goTo(c, c.dest, c.destFace)) leaveShopAndExit(g, c, 'stuck'); }
  }
  if (g.time - c.stateT > 600 && c.state !== 'leave') { releaseCustomerFromShop(g, c, 'timeout', true); g.sendToExit(c); }
  switch (c.state) {
    case 'stroll': return stroll(g, c);
    case 'follow': return follow(g, c, dt);
    case 'leave': if (g.arrived(c)) despawnCustomer(g, c); return;
    case 'toShop': if (g.arrived(c)) arriveShop(g, c); return;
    case 'queue': return queueing(g, c, dt);
    case 'atCounter': c.waited += dt * 0.7; c.anim = 'wait'; if (c.waited > c.patience * 1.3) leaveShopAndExit(g, c, 'wait'); return;
    case 'waitPickup': if (!g.arrived(c)) return; c.waited += dt * 0.5; c.anim = 'wait';
      if (c.waited > c.patience * 1.8) { refundAndLeave(g, c); return; }
      if (g.time > c.stateT + 2 && c.waited > c.patience && !c.bubble) bubble(g, c, '⏳', 6);
      return;
    case 'collect': if (g.arrived(c)) collect(g, c); return;
    case 'toSeat': if (g.arrived(c)) sitDown(g, c); return;
    case 'consume': c.anim = 'eat';
      if (g.time >= c.consumeUntil) finishConsume(g, c);
      return;
    case 'toDisplay': if (g.arrived(c)) { setState(g, c, 'browsing'); c.anim = 'browse'; } return;
    case 'browsing': c.anim = 'browse'; if (g.time - c.stateT > 3 + g.rng.next() * 0.2) pickFromDisplay(g, c); return;
    case 'tableWait': if (g.arrived(c)) c.waited += dt; c.anim = 'wait';
      if (c.waited > c.patience) { leaveShopAndExit(g, c, 'wait'); return; }
      tryRestaurantSeat(g, c); return;
    case 'toTable': if (g.arrived(c)) sitAtTable(g, c); return;
    case 'atTable': c.anim = c.order ? 'eat' : 'sit'; return; // members: driven by leader
    case 'menu': c.anim = 'sit'; if (g.time - c.stateT > 3) wantOrder(g, c); return;
    case 'wantOrder': c.anim = 'wave'; c.waited += dt; if (c.waited > c.patience * 1.2) leaveShopAndExit(g, c, 'wait'); return;
    case 'waitFood': c.anim = 'sit'; c.waited += dt * 0.6; if (c.waited > c.patience * 2.2) leaveShopAndExit(g, c, 'wait'); return;
    case 'eating': c.anim = 'eat'; checkTableDone(g, c); return;
    case 'wantBill': c.anim = 'wave'; if (g.time - c.stateT > 40) { payTable(g, c, null); } return;
    case 'rest': c.anim = c.carry ? 'eat' : 'sit';
      if (g.time > c.consumeUntil) standUp(g, c); return;
    case 'toRest': handleToRest(g, c); return;
    case 'toShelter': if (g.arrived(c)) setState(g, c, 'shelter'); return;
    case 'shelter': c.anim = 'wait';
      if (g.rain < 0.15 || g.time - c.stateT > 120) { c.sheltering = false; setState(g, c, 'stroll'); g.sendToExit(c); c.state = 'stroll'; }
      return;
  }
}

function setState(g: Game, c: Customer, s: string) { c.state = s; c.stateT = g.time; }
export function bubble(g: Game, c: { bubble: { icon: string; until: number } | null }, icon: string, dur = 8) { c.bubble = { icon, until: g.time + dur }; }

function stroll(g: Game, c: Customer) {
  if (g.arrived(c)) { despawnCustomer(g, c); return; }
  if (g.time < c.nextThink) return;
  c.nextThink = g.time + THINK * g.rng.range(0.8, 1.2);
  // rain: look for shelter
  if (g.rain > 0.35 && !c.umbrella && !c.sheltering) {
    if (findShelter(g, c)) return;
  }
  // shops in view
  let best: Building | null = null, bu = 0;
  for (const b of g.buildings) {
    if (c.considered.includes(b.id)) continue;
    const o = b._doorOut; if (!o) continue;
    const d = Math.hypot(o.x - c.x, o.z - c.z);
    if (d > 9) continue;
    c.considered.push(b.id);
    let u = shopUtility(g, c, b);
    u *= 1 - d / 22;
    if (u > bu) { bu = u; best = b; }
  }
  if (best && g.rng.next() < clamp(bu * 1.05, 0, 0.95)) { goShop(g, c, best); return; }
  // leisure: rest on a bench
  if ((c.wantsRest || c.arch === 'leisure') && g.rng.chance(0.06)) restNearby(g, c, false);
}

function follow(g: Game, c: Customer, _dt: number) {
  const L = g.customers.get(c.leader);
  if (!L) { c.leader = 0; setState(g, c, 'stroll'); g.sendToExit(c); c.state = 'stroll'; return; }
  if (L.state === 'leave') { c.leader = 0; g.sendToExit(c); return; }
  if (g.time < c.nextThink) return;
  c.nextThink = g.time + 0.6;
  const d = Math.hypot(L.x - c.x, L.z - c.z);
  if (d > 0.9) {
    const back = 0.55;
    const tx = L.x - Math.sin(L.heading) * back + Math.cos(L.heading) * 0.35 * (c.id % 2 ? 1 : -1);
    const tz = L.z - Math.cos(L.heading) * back - Math.sin(L.heading) * 0.35 * (c.id % 2 ? 1 : -1);
    if (!g.goTo(c, { x: tx, z: tz })) g.goTo(c, { x: L.x, z: L.z });
  }
}

function goShop(g: Game, c: Customer, b: Building) {
  const o = b._doorOut!;
  c.shop = b.id;
  setState(g, c, 'toShop');
  if (!g.goTo(c, o)) { c.shop = 0; setState(g, c, 'stroll'); g.sendToExit(c); c.state = 'stroll'; return; }
  for (const mid of c.members) {
    const m = g.customers.get(mid);
    if (m && m.state === 'follow') { m.shop = b.id; setState(g, m, 'toShop'); g.goTo(m, { x: o.x + g.rng.range(-0.4, 0.4), z: o.z + g.rng.range(-0.3, 0.3) }); }
  }
}

function arriveShop(g: Game, c: Customer) {
  const b = g.building(c.shop);
  if (!b || !g.shopAcceptsCustomers(b)) { c.shop = 0; bubble(g, c, '🔒'); afterVisit(g, c); return; }
  const mode = SHOPS[b.type].mode;
  b.visits++;
  if (mode === 'table') {
    if (c.leader) {
      // members are seated by their leader; wait at door
      const L = g.customers.get(c.leader);
      if (!L || L.shop !== b.id) { c.leader = 0; c.shop = 0; afterVisit(g, c); return; }
      setState(g, c, 'tableWait');
      return;
    }
    setState(g, c, 'tableWait');
    c.waited = 0;
    if (!b.waitList.includes(c.id)) b.waitList.push(c.id);
    const di = b._doorIn!;
    g.goTo(c, { x: di.x + g.rng.range(-0.3, 0.3), z: di.z + g.rng.range(-0.2, 0.2) });
    tryRestaurantSeat(g, c);
    return;
  }
  // counter / retail: check queue tolerance
  const ql = b.queue.length;
  const A = ARCHETYPES[c.arch];
  const willWait = ql * 3.2 <= c.patience * (0.6 + A.patience / 100);
  if (!willWait) { bubble(g, c, '😩'); lost(g, b, c, 'queue'); c.shop = 0; afterVisit(g, c); return; }
  c.waited = 0;
  if (mode === 'retail') {
    startBrowsing(g, c, b);
  } else {
    joinQueue(g, c, b);
  }
}

// ------------------------- counter queue
export function joinQueue(g: Game, c: Customer, b: Building) {
  const slots = b._queueSlots ?? [];
  if (!slots.length) { lost(g, b, c, 'closed'); c.shop = 0; afterVisit(g, c); return; }
  if (b.queue.length >= slots.length) { bubble(g, c, '😩'); lost(g, b, c, 'queue'); c.shop = 0; afterVisit(g, c); return; }
  b.queue.push(c.id);
  setState(g, c, 'queue');
  const i = b.queue.indexOf(c.id);
  const p = slots[i];
  g.goTo(c, p, faceToward(p, slots[Math.max(0, i - 1)], b));
}
function faceToward(p: { x: number; z: number }, q: { x: number; z: number }, b: Building): number {
  const dx = q.x - p.x, dz = q.z - p.z;
  if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) return (b.rot + 2) & 3;
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? 1 : 3;
  return dz > 0 ? 0 : 2;
}
function queueing(g: Game, c: Customer, dt: number) {
  const b = g.building(c.shop);
  if (!b) { setState(g, c, 'stroll'); g.sendToExit(c); return; }
  if (g.arrived(c)) c.waited += dt;
  const i = b.queue.indexOf(c.id);
  if (i < 0) { afterVisit(g, c); return; }
  const slots = b._queueSlots ?? [];
  const p = slots[Math.min(i, slots.length - 1)];
  if (c.dest && (Math.abs(c.dest.x - p.x) > 0.05 || Math.abs(c.dest.z - p.z) > 0.05)) g.goTo(c, p, faceToward(p, slots[Math.max(0, i - 1)], b));
  if (g.arrived(c)) c.anim = 'wait';
  if (i === 0 && g.arrived(c)) { setState(g, c, 'atCounter'); c.anim = 'wait'; return; }
  const A = ARCHETYPES[c.arch];
  if (c.waited > c.patience * 0.7 && !c.bubble) bubble(g, c, '😤', 6);
  if (c.waited > c.patience * (1 + A.patience / 200)) leaveShopAndExit(g, c, 'wait');
}

/** Staff calls this when serving the front-of-queue customer in counter mode. Returns false if nothing purchased. */
export function counterOrder(g: Game, c: Customer, b: Building, staffQ: number): BasketItem | null {
  const pid = chooseProduct(g, c, b, (p) => canMake(b, p));
  if (!pid) return null;
  const price = effectivePrice(g, b, pid);
  c.spent += price;
  pay(g, b, c, price, pid);
  const item: BasketItem = { pid, price, q: staffQ };
  c.order = item;
  // impulse: one more
  const A = ARCHETYPES[c.arch];
  if (g.rng.chance(A.impulse * 0.5)) {
    const p2 = chooseProduct(g, c, b, (p) => p !== pid && canMake(b, p), 0.05);
    if (p2) { const pr2 = effectivePrice(g, b, p2); c.spent += pr2; pay(g, b, c, pr2, p2); c.basket.push({ pid: p2, price: pr2, q: staffQ }); }
  }
  return item;
}

export function chooseProduct(g: Game, c: Customer, b: Building, avail: (pid: string) => boolean, minNeed = 0.08): string | null {
  const A = ARCHETYPES[c.arch];
  let best: string | null = null, bs = 0, reason = 'need';
  let anyWanted = false, anyAvail = false;
  for (const pid of Object.keys(b.menu)) {
    if (!b.menu[pid].on) continue;
    const need = productNeed(g, c, pid) + 0.08;
    if (need < minNeed) continue;
    anyWanted = true;
    if (!avail(pid)) continue;
    anyAvail = true;
    const acc = acceptProb(g, c, b, pid);
    let s = need * acc * (1 + (A.novelty * (g.mods.demand[pid] ? 1 : 0)));
    s *= g.rng.range(0.7, 1.3);
    if (s > bs) { bs = s; best = pid; }
  }
  if (!anyWanted) reason = 'need';
  else if (!anyAvail) reason = 'soldout';
  else if (!best || bs < 0.12) reason = 'price';
  if (!best || bs < 0.12) {
    c.lostReason = reason;
    return null;
  }
  return best;
}

export function pay(g: Game, b: Building, c: Customer | null, price: number, pid: string) {
  b.day.rev += price;
  const pd = PRODUCTS[pid];
  const cogs = Object.entries(pd.recipe).reduce((a, [ing, n]) => a + (g.mods.costMul[ing] ?? 1) * n * ingredientCost(ing), 0) / (pd.batch && SHOPS[b.type].produced ? 1 : 1);
  b.day.cogs += cogs;
  b.day.items[pid] = (b.day.items[pid] ?? 0) + 1;
  g.cash += price;
  g.totalSales++;
  g.totalRevenue += price;
  if (c) g.emit({ kind: 'coin', x: c.x, z: c.z, value: price, shop: b.id });
  if (g.totalSales === 1) g.toast('🎉 第一笔交易完成！叮——收入 ¥' + price, 'good');
}
function ingredientCost(ing: string) {
  const m: Record<string, number> = { fruit: 1.6, rice: 1, tea: 0.8, flour: 0.9, egg: 1.2, milk: 1.4, beans: 2.6, veg: 1.5, meat: 4.5, flower: 3, plant: 9, snack: 2.2, goods: 4 };
  return m[ing] ?? 1;
}

/** after counter order: go wait near the pickup point */
export function waitForPickup(g: Game, c: Customer, b: Building) {
  const i = b.queue.indexOf(c.id);
  if (i >= 0) b.queue.splice(i, 1);
  setState(g, c, 'waitPickup');
  c.waited *= 0.5;
  const counter = b.furniture.find((f) => fdef(f).role === 'counter');
  if (!counter) return;
  const sp = spotWorld(b, counter, 2);
  // spread around the serve spot
  const k = b.orders.filter((o) => o.state !== 'served').length;
  const ang = (k * 2.1) % (Math.PI * 2);
  const r = 0.35 + (k % 3) * 0.2;
  let p = { x: sp.x + Math.cos(ang) * r, z: sp.z + Math.sin(ang) * r * 0.6 + (b.type === 'stall' ? -0.3 * Math.sign(Math.cos(faceAngle(b.rot))) : 0) };
  if (!g.nav.passableCell(Math.floor(p.x * 2), Math.floor(p.z * 2))) p = { x: sp.x, z: sp.z };
  g.goTo(c, p, sp.face);
}

export function notifyPickup(g: Game, b: Building, custId: number) {
  const c = g.customers.get(custId);
  if (!c || c.shop !== b.id) return;
  const counter = b.furniture.find((f) => fdef(f).role === 'counter');
  if (!counter) return;
  const sp = spotWorld(b, counter, 2);
  setState(g, c, 'collect');
  g.goTo(c, sp, sp.face);
}

function collect(g: Game, c: Customer) {
  const b = g.building(c.shop);
  if (!b) { afterVisit(g, c); return; }
  const i = b.pickup.findIndex((p) => p.cust === c.id);
  if (i < 0) { setState(g, c, 'waitPickup'); return; }
  const it = b.pickup[i];
  b.pickup.splice(i, 1);
  const o = b.orders.find((o) => o.cust === c.id && o.state === 'ready');
  if (o) o.state = 'served';
  b.orders = b.orders.filter((o) => o.state !== 'served');
  c.carry = 'item:' + it.pid;
  if (c.order) c.order.q = it.q;
  const sat = computeSat(g, c, b, it.q);
  c.mood = sat;
  bubble(g, c, moodIcon(sat), 6);
  recordSat(g, b, c, sat);
  // sit?
  const pd = PRODUCTS[it.pid];
  if (pd.consume > 0 && c.dineIn) {
    if (seatInShop(g, c, b)) return;
  }
  // takeaway: maybe enjoy it on a public bench
  if (pd.consume > 0 && g.rng.chance(c.arch === 'leisure' ? 0.6 : 0.3)) {
    c.shop = 0;
    if (restNearby(g, c, true)) return;
  }
  c.shop = 0;
  afterVisit(g, c);
}

function seatInShop(g: Game, c: Customer, b: Building): boolean {
  for (const f of b.furniture) {
    if (fdef(f).role !== 'table') continue;
    const spots = fdef(f).spots;
    for (let si = 0; si < spots.length; si++) {
      if (spots[si].kind !== 'seat' || f.occ[si] || f.dishes[si]) continue;
      f.occ[si] = c.id;
      c.seat = { kind: 'f', b: b.id, f: f.id, s: si };
      const p = spotWorld(b, f, si);
      setState(g, c, 'toSeat');
      if (!g.goTo(c, p, p.face)) { f.occ[si] = 0; c.seat = null; return false; }
      return true;
    }
  }
  return false;
}
function sitDown(g: Game, c: Customer) {
  const pid = c.carry?.startsWith('item:') ? c.carry.slice(5) : c.order?.pid;
  setState(g, c, 'consume');
  c.anim = 'eat';
  const pd = pid ? PRODUCTS[pid] : null;
  c.consumeUntil = g.time + (pd ? pd.consume : 15) * g.rng.range(0.8, 1.25) * (c.arch === 'leisure' ? 1.4 : c.arch === 'office' ? 0.6 : 1);
  snapToSeat(g, c);
  if (c.seat?.kind === 'f') {
    const b = g.building(c.seat.b); const f = b?.furniture.find((x) => x.id === c.seat!.f);
    if (f && pid) { f.dishes[c.seat.s] = pid; c.carry = null; }
  }
}
function snapToSeat(g: Game, c: Customer) {
  if (!c.seat) return;
  let p: { x: number; z: number; face: number } | null = null;
  if (c.seat.kind === 'f') {
    const b = g.building(c.seat.b); const f = b?.furniture.find((x) => x.id === c.seat!.f);
    if (b && f) p = spotWorld(b, f, c.seat.s);
  } else {
    const pr = g.props.find((x) => x.id === c.seat!.f);
    if (pr) p = propSpot(pr, c.seat.s);
  }
  if (p) { c.x = p.x; c.z = p.z; c.heading = faceAngle(p.face); }
}
function finishConsume(g: Game, c: Customer) {
  // leave the cup/plate on the table
  if (c.seat && c.seat.kind === 'f') {
    const b = g.building(c.seat.b); const f = b?.furniture.find((x) => x.id === c.seat!.f);
    if (f && b) {
      f.dishes[c.seat.s] = 'dirty';
      f.occ[c.seat.s] = 0;
      b.clean = Math.max(0, b.clean - 0.8);
    }
  }
  c.seat = null; c.carry = null;
  c.shop = 0;
  afterVisit(g, c);
}

// ------------------------- retail
function startBrowsing(g: Game, c: Customer, b: Building) {
  // pick target product by need
  const pid = chooseProduct(g, c, b, () => true);
  if (!pid) { lost(g, b, c, c.lostReason || 'need'); c.shop = 0; afterVisit(g, c); return; }
  const disp = b.furniture.filter((f) => fdef(f).role === 'display' && f.products.includes(pid));
  if (!disp.length) { lost(g, b, c, 'soldout'); c.shop = 0; afterVisit(g, c); return; }
  disp.sort((a, d) => (d.stock[pid] ?? 0) - (a.stock[pid] ?? 0));
  const f = disp[0];
  (c as any)._want = pid; (c as any)._disp = f.id;
  const sp = spotWorld(b, f, 0);
  const n = countBrowsers(g, b, f.id);
  const off = (n % 3 - 1) * 0.36;
  const side = (sp.face + 1) & 3;
  const p = { x: sp.x + [0, 1, 0, -1][side] * off, z: sp.z + [1, 0, -1, 0][side] * off };
  setState(g, c, 'toDisplay');
  if (!g.goTo(c, p, sp.face)) g.goTo(c, sp, sp.face);
}
function countBrowsers(g: Game, b: Building, fid: number) {
  let n = 0;
  for (const o of g.customers.values()) if (o.shop === b.id && (o as any)._disp === fid && (o.state === 'toDisplay' || o.state === 'browsing')) n++;
  return n;
}
function pickFromDisplay(g: Game, c: Customer) {
  const b = g.building(c.shop);
  if (!b) { afterVisit(g, c); return; }
  const pid: string = (c as any)._want;
  const f = b.furniture.find((x) => x.id === (c as any)._disp);
  (c as any)._disp = 0;
  const have = f ? (f.stock[pid] ?? 0) : 0;
  if (have <= 0) {
    // try any other display item that suits
    const alt = chooseProduct(g, c, b, (p) => b.furniture.some((o) => (o.stock[p] ?? 0) > 0) && !c.basket.some((x) => x.pid === p));
    if (alt && g.rng.chance(0.6)) { (c as any)._want = alt; const ff = b.furniture.find((o) => (o.stock[alt] ?? 0) > 0)!; (c as any)._disp = ff.id; const sp = spotWorld(b, ff, 0); setState(g, c, 'toDisplay'); g.goTo(c, sp, sp.face); c.satAdj -= 6; return; }
    bubble(g, c, '❌', 6);
    c.satAdj -= 15;
    if (!c.basket.length) { lost(g, b, c, 'soldout'); c.shop = 0; afterVisit(g, c); return; }
  } else {
    const price = effectivePrice(g, b, pid);
    if (price <= c.budget - c.spent) {
      f!.stock[pid] = have - 1;
      const q = f!.stockQ[pid] ?? 3;
      c.basket.push({ pid, price, q });
      c.spent += price;
      c.anim = 'browse';
    }
  }
  // impulse: one more?
  const A = ARCHETYPES[c.arch];
  if (c.basket.length < 4 && g.rng.chance(A.impulse + (g.strategy === 'diverse' ? 0.05 : 0))) {
    const more = chooseProduct(g, c, b, (p) => b.furniture.some((o) => (o.stock[p] ?? 0) > 0), 0.02);
    if (more) { (c as any)._want = more; const ff = b.furniture.filter((o) => (o.stock[more] ?? 0) > 0)[0]; (c as any)._disp = ff.id; const sp = spotWorld(b, ff, 0); setState(g, c, 'toDisplay'); g.goTo(c, sp, sp.face); return; }
  }
  if (!c.basket.length) { lost(g, b, c, c.lostReason || 'price'); c.shop = 0; afterVisit(g, c); return; }
  joinQueue(g, c, b);
}

/** checkout for retail baskets */
export function checkout(g: Game, c: Customer, b: Building) {
  let total = 0;
  for (const it of c.basket) { pay(g, b, null, it.price, it.pid); total += it.price; }
  g.emit({ kind: 'coin', x: c.x, z: c.z, value: Math.round(total * 10) / 10, shop: b.id });
  const i = b.queue.indexOf(c.id);
  if (i >= 0) b.queue.splice(i, 1);
  const q = c.basket.reduce((a, x) => a + x.q, 0) / Math.max(1, c.basket.length);
  const sat = computeSat(g, c, b, q);
  c.mood = sat; bubble(g, c, moodIcon(sat), 6);
  recordSat(g, b, c, sat);
  c.carry = b.type === 'florist' ? 'flowers' : 'bag';
  c.basket = [];
  c.shop = 0;
  b.clean = Math.max(0, b.clean - 0.4);
  afterVisit(g, c);
}

// ------------------------- restaurant
function tableFits(f: Furniture, n: number) {
  const seats = fdef(f).spots.map((s, i) => [s, i] as const).filter(([s, i]) => s.kind === 'seat' && !f.occ[i] && !f.dishes[i]);
  return seats.length >= n && f.occ.every((o) => !o) && f.dishes.every((d) => !d);
}
function tryRestaurantSeat(g: Game, c: Customer) {
  const b = g.building(c.shop);
  if (!b) return;
  if (c.leader) return;
  if (b.waitList[0] !== c.id) return;
  const n = 1 + c.members.filter((m) => g.customers.has(m)).length;
  const tables = b.furniture.filter((f) => fdef(f).role === 'table' && tableFits(f, n));
  if (!tables.length) { if (!c.bubble && c.waited > 3) bubble(g, c, '🪑', 5); return; }
  tables.sort((a, d) => fdef(a).spots.length - fdef(d).spots.length);
  const t = tables[0];
  b.waitList.shift();
  const group = [c, ...c.members.map((m) => g.customers.get(m)).filter((x): x is Customer => !!x)];
  const seats = fdef(t).spots.map((s, i) => [s, i] as const).filter(([s]) => s.kind === 'seat').map(([, i]) => i);
  group.forEach((m, k) => {
    const si = seats[k];
    t.occ[si] = m.id;
    m.seat = { kind: 'f', b: b.id, f: t.id, s: si };
    m.shop = b.id;
    const p = spotWorld(b, t, si);
    setState(g, m, 'toTable');
    g.goTo(m, p, p.face);
  });
}
function sitAtTable(g: Game, c: Customer) {
  snapToSeat(g, c);
  if (c.leader) { setState(g, c, 'atTable'); return; }
  setState(g, c, 'menu');
}
function wantOrder(g: Game, c: Customer) {
  // wait for all members seated
  const members = c.members.map((m) => g.customers.get(m)).filter((x): x is Customer => !!x);
  if (members.some((m) => m.state === 'toTable' || m.state === 'tableWait')) return;
  setState(g, c, 'wantOrder');
  c.waited = 0;
  bubble(g, c, '🙋', 10);
  const b = g.building(c.shop)!;
  g.addTask({ shop: b.id, type: 'takeOrder', roles: ['waiter'], prio: 7, cust: c.id, f: c.seat?.f });
}
/** waiter takes the order for the whole table */
export function takeTableOrder(g: Game, leader: Customer, b: Building, waiterQ: number): number {
  const group = [leader, ...leader.members.map((m) => g.customers.get(m)).filter((x): x is Customer => !!x)];
  let n = 0;
  for (const m of group) {
    const pid = chooseProduct(g, m, b, (p) => canMake(b, p));
    if (!pid) { m.satAdj -= m.lostReason === 'soldout' ? 18 : 8; bubble(g, m, m.lostReason === 'soldout' ? '❌' : '💸', 6); continue; }
    const pd = PRODUCTS[pid];
    // reserve ingredients
    const inv = b.inv; void inv;
    const q = takeForOrder(g, b, pid);
    if (q < 0) continue;
    const price = effectivePrice(g, b, pid);
    m.order = { pid, price, q: q + waiterQ * 0 };
    m.spent += price;
    const order = { id: g.id(), cust: m.id, pid, q, table: m.seat?.f, seat: m.seat?.s, state: 'queued' as const, created: g.time };
    b.orders.push(order);
    g.addTask({ shop: b.id, type: 'prep', roles: ['chef'], prio: 7, order: order.id, pid });
    void pd;
    n++;
  }
  if (n === 0) {
    for (const m of group) bubble(g, m, '😞', 6);
    leaveShopAndExit(g, leader, leader.lostReason || 'soldout');
    return 0;
  }
  for (const m of group) { if (m.order) { setState(g, m, m === leader ? 'waitFood' : 'atTable'); } else if (m !== leader) setState(g, m, 'atTable'); }
  setState(g, leader, 'waitFood');
  leader.waited = 0;
  return n;
}
function takeForOrder(g: Game, b: Building, pid: string): number {
  const r = PRODUCTS[pid].recipe;
  let qs = 0, qn = 0;
  for (const [ing, n0] of Object.entries(r)) {
    let n = n0;
    const batches = b.inv.filter((x) => x.ing === ing).sort((a, c) => a.exp - c.exp);
    for (const bt of batches) { if (n <= 0) break; const t = Math.min(bt.qty, n); bt.qty -= t; n -= t; qs += bt.q * t; qn += t; }
  }
  b.inv = b.inv.filter((x) => x.qty > 0);
  void g;
  return qn ? qs / qn : 2;
}
/** called by waiter when food reaches a seat */
export function foodServed(g: Game, b: Building, custId: number, pid: string, q: number) {
  const m = g.customers.get(custId);
  if (!m || !m.seat) return;
  const f = b.furniture.find((x) => x.id === m.seat!.f);
  if (f) f.dishes[m.seat.s] = pid;
  if (m.order) m.order.q = q;
  m.consumeUntil = g.time + PRODUCTS[pid].consume * g.rng.range(0.8, 1.2);
  bubble(g, m, '😋', 4);
  const leader = m.leader ? g.customers.get(m.leader) : m;
  if (leader && leader.state === 'waitFood') setState(g, leader, 'eating');
  if (m !== leader) setState(g, m, 'atTable');
}
function checkTableDone(g: Game, leader: Customer) {
  const group = [leader, ...leader.members.map((m) => g.customers.get(m)).filter((x): x is Customer => !!x)];
  const b = g.building(leader.shop);
  if (!b) return;
  const pending = b.orders.some((o) => group.some((m) => m.id === o.cust) && o.state !== 'served');
  if (pending) return;
  const eating = group.some((m) => m.order && g.time < m.consumeUntil);
  if (eating) return;
  // done: plates become dirty, ask for the bill
  for (const m of group) if (m.seat) { const f = b.furniture.find((x) => x.id === m.seat!.f); if (f && f.dishes[m.seat.s]) f.dishes[m.seat.s] = 'dirty'; }
  setState(g, leader, 'wantBill');
  bubble(g, leader, '🧾', 10);
  g.addTask({ shop: b.id, type: 'bill', roles: ['waiter', 'cashier'], prio: 8, cust: leader.id, f: leader.seat?.f });
}
/** waiter/cashier collects payment */
export function payTable(g: Game, leader: Customer, staffAtt: number | null) {
  const b = g.building(leader.shop);
  if (!b) return;
  const group = [leader, ...leader.members.map((m) => g.customers.get(m)).filter((x): x is Customer => !!x)];
  let total = 0;
  for (const m of group) {
    if (m.order) { pay(g, b, null, m.order.price, m.order.pid); total += m.order.price; }
  }
  if (staffAtt === null) { for (const m of group) m.satAdj -= 15; }
  g.emit({ kind: 'coin', x: leader.x, z: leader.z, value: Math.round(total), shop: b.id });
  for (const m of group) {
    const q = m.order?.q ?? 2;
    if (m.order) {
      const sat = computeSat(g, m, b, q);
      m.mood = sat; bubble(g, m, moodIcon(sat), 6); recordSat(g, b, m, sat);
    } else { lost(g, b, m, m.lostReason || 'soldout'); }
    // free seat (plates stay -> needs cleaning)
    if (m.seat) { const f = b.furniture.find((x) => x.id === m.seat!.f); if (f) f.occ[m.seat.s] = 0; m.seat = null; }
    m.order = null;
    m.shop = 0;
  }
  b.clean = Math.max(0, b.clean - 1.2 * group.length);
  for (const m of group) { if (m !== leader) { m.state = 'follow'; } }
  afterVisit(g, leader);
}

// ------------------------- public seating & shelter
export function restNearby(g: Game, c: Customer, withFood: boolean): boolean {
  let best: { p: PropInst; si: number } | null = null, bd = withFood ? 10 : 7;
  for (const p of g.props) {
    const d = PROPS[p.def];
    if (!d.seats) continue;
    const ctr = propCenter(p);
    const dist = Math.hypot(ctr.x - c.x, ctr.z - c.z);
    if (dist > bd) continue;
    for (let si = 0; si < d.seats.length; si++) if (!p.occ[si]) { best = { p, si }; bd = dist; break; }
  }
  if (!best) return false;
  best.p.occ[best.si] = c.id;
  c.seat = { kind: 'p', b: 0, f: best.p.id, s: best.si };
  const sp = propSpot(best.p, best.si);
  setState(g, c, 'toSeat');
  if (!g.goTo(c, sp, sp.face)) { best.p.occ[best.si] = 0; c.seat = null; return false; }
  (c as any)._restFood = withFood;
  // override sitDown via state
  c.state = 'toRest';
  return true;
}
// "toRest" uses the same arrival as toSeat but different behaviour
const _origUpdate = updateCustomer;
void _origUpdate;
export function handleToRest(g: Game, c: Customer) {
  if (!g.arrived(c)) return;
  snapToSeat(g, c);
  setState(g, c, 'rest');
  const food = (c as any)._restFood;
  c.consumeUntil = g.time + (food ? 18 : 10) * g.rng.range(0.8, 1.5);
}
function standUp(g: Game, c: Customer) {
  if (c.seat && c.seat.kind === 'p') { const p = g.props.find((x) => x.id === c.seat!.f); if (p) p.occ[c.seat.s] = 0; }
  if ((c as any)._restFood && c.carry) {
    // litter if no bin around
    const bin = g.props.some((p) => PROPS[p.def].bin && Math.hypot(propCenter(p).x - c.x, propCenter(p).z - c.z) < PROPS[p.def].radius);
    if (!bin && g.rng.chance(0.4)) { g.litter.push({ id: g.id(), x: c.x + g.rng.range(-0.3, 0.3), z: c.z + g.rng.range(-0.3, 0.3), t: g.time }); }
    else if (bin) g.emit({ kind: 'bin', x: c.x, z: c.z });
  }
  c.carry = c.carry?.startsWith('item:') ? null : c.carry;
  c.seat = null;
  (c as any)._restFood = false;
  setState(g, c, 'stroll');
  g.sendToExit(c);
  c.state = 'stroll';
}
function findShelter(g: Game, c: Customer): boolean {
  // awnings of shops with level >= 2 and parasols
  let best: { x: number; z: number } | null = null, bd = 8;
  for (const b of g.buildings) {
    if (b.level < 2 && b.type !== 'stall') continue;
    if (b.type === 'stall' && b.level < 2) continue;
    const o = b._doorOut!;
    const off = (g.rng.next() - 0.5) * 1.6;
    const side = (b.rot + 1) & 3;
    const p = { x: o.x + [0, 1, 0, -1][side] * off - [0, 1, 0, -1][b.rot] * 0.35, z: o.z + [1, 0, -1, 0][side] * off - [1, 0, -1, 0][b.rot] * 0.35 };
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    if (d < bd && g.nav.passableCell(Math.floor(p.x * 2), Math.floor(p.z * 2))) { bd = d; best = p; }
  }
  if (!best) return false;
  c.sheltering = true;
  setState(g, c, 'toShelter');
  g.goTo(c, best, null);
  return true;
}

// ------------------------- leaving / bookkeeping
function moodIcon(s: number) { return s >= 82 ? '😍' : s >= 65 ? '😊' : s >= 45 ? '😐' : s >= 28 ? '😕' : '😠'; }

export function computeSat(g: Game, c: Customer, b: Building, q: number): number {
  const A = ARCHETYPES[c.arch];
  let s = 67;
  const expect = 2 + A.qualityDemand * 2;
  s += (q - expect) * 9;
  const it = c.order ?? c.basket[0];
  if (it) {
    const ratio = it.price / PRODUCTS[it.pid].ref;
    s -= Math.max(0, ratio - 1) * 34 * A.priceSens;
    s += Math.max(0, 1 - ratio) * 18;
  }
  s += (b.appeal - 40) * 0.22 * A.ambience;
  s += (b.clean - 75) * 0.25 * (0.4 + A.ambience);
  const wr = c.waited / Math.max(1, c.patience);
  s -= Math.max(0, wr - 0.45) * 36;
  // staff attitude
  let att = 0, n = 0;
  for (const id of b.staff) { const st = g.staff.get(id); if (st && st.onDuty) { att += st.attitude + (st.trait === 'cheerful' ? 1.5 : st.trait === 'hasty' ? -0.7 : st.trait === 'chatty' ? 0.8 : 0); n++; } }
  if (n) s += (att / n - 3) * 3;
  if (g.rain > 0.4 && b.type === 'stall' && b.level < 2) s -= 10;
  s += c.satAdj;
  if (b.promo && b.promo.kind === 'tasting' && b.promo.until > g.time && !c.regular) s += 6;
  if (c.special === 'critic') s -= 8;
  return clamp(Math.round(s + g.rng.range(-4, 4)), 0, 100);
}
function recordSat(g: Game, b: Building, c: Customer, sat: number) {
  b.day.served++;
  b.day.satSum += sat; b.day.satN++;
  const w = (g.strategy === 'premium' ? 2 : 1) * (c.special === 'critic' ? 6 : 1) * 0.045;
  b.rep = clamp(b.rep + (sat - b.rep) * w, 0, 100);
  const q = c.order?.q ?? c.basket[0]?.q;
  if (q) b.qual += (q - b.qual) * 0.08;
  // regular memory
  if (c.regular) {
    const r = g.regulars.find((x) => x.id === c.regular);
    if (r) { r.visits++; r.loyalty = clamp(r.loyalty + (sat - 60) / 25, -3, 5); if (r.loyalty < -2) g.regulars = g.regulars.filter((x) => x !== r); else if (sat > 70) r.fav = b.id; }
  } else if (sat >= 70 && g.rng.chance(0.25 * (g.unlocks.memberCard ? 1.6 : 1) * (b.promo?.kind === 'tasting' && b.promo.until > g.time ? 1.4 : 1)) && g.regulars.length < 60 && c.special === '') {
    g.regulars.push({ id: g.id(), name: c.name, arch: c.arch, look: c.look, fav: b.id, loyalty: 1, visits: 1, lastDay: g.day });
    c.regular = g.regulars[g.regulars.length - 1].id;
    g.emit({ kind: 'regular', x: c.x, z: c.z, shop: b.id, text: c.name });
  }
  // reviews for notable experiences
  if (sat >= 84 || sat <= 35 || c.special === 'critic' || g.rng.chance(0.08)) {
    const stars = sat >= 84 ? 5 : sat >= 68 ? 4 : sat >= 50 ? 3 : sat >= 35 ? 2 : 1;
    g.reviews.unshift({ day: g.day, time: g.time, shop: b.id, name: c.name, stars, text: reviewText(g, c, b, sat), arch: c.arch });
    if (g.reviews.length > 40) g.reviews.pop();
  }
  if (c.special === 'critic') {
    const good = sat >= 70;
    b.rep = clamp(b.rep + (good ? 14 : -12), 0, 100);
    g.toast(good ? `美食评论家对 ${b.name} 赞不绝口！声望大涨` : `美食评论家对 ${b.name} 很失望……声望下降`, good ? 'good' : 'bad', { x: c.x, z: c.z });
    if (good) g.flags.fame = (g.flags.fame ?? 0) + 0.06;
  }
  if (c.partyId) {
    const so = g.specialOrders.find((o) => o.id === c.partyId);
    if (so && so.state === 'arrived') { (so as any)._sat = ((so as any)._sat ?? 0) + sat; (so as any)._n = ((so as any)._n ?? 0) + 1; }
  }
  if (sat < 35) c.mood = sat;
}
export function lost(g: Game, b: Building, c: Customer, reason: string) {
  b.day.lost++;
  b.day.lostReasons[reason] = (b.day.lostReasons[reason] ?? 0) + 1;
  if (reason === 'wait' || reason === 'soldout') b.rep = clamp(b.rep - 0.8, 0, 100);
  const icon: Record<string, string> = { queue: '😩', wait: '😠', soldout: '❌', price: '💸', need: '🤷', closed: '🔒' };
  bubble(g, c, icon[reason] ?? '😕', 7);
  c.mood = Math.min(c.mood, 30);
  if (c.regular) { const r = g.regulars.find((x) => x.id === c.regular); if (r) r.loyalty -= 0.7; }
  const k = 'lost_' + b.id + '_' + reason;
  if ((g.flags[k] ?? -1e9) < g.time - 180 && b.day.lostReasons[reason] >= 3) {
    g.flags[k] = g.time;
    const msg: Record<string, string> = {
      queue: '队伍太长，客人看了一眼就走了', wait: '客人等得不耐烦离开了', soldout: '商品缺货，客人失望离开', price: '客人嫌价格太贵', closed: '客人发现店没开',
    };
    if (msg[reason]) g.toast(`${b.name}：${msg[reason]}`, 'bad', b._doorOut);
  }
}
function refundAndLeave(g: Game, c: Customer) {
  const b = g.building(c.shop);
  if (b && c.order) {
    g.cash -= c.order.price; b.day.rev -= c.order.price;
    g.emit({ kind: 'refund', x: c.x, z: c.z, value: -c.order.price, shop: b.id });
    b.orders = b.orders.filter((o) => o.cust !== c.id);
    for (const t of g.tasks.filter((t) => t.shop === b.id && t.type === 'prep' && !b.orders.some((o) => o.id === t.order))) g.removeTask(t);
  }
  c.order = null;
  leaveShopAndExit(g, c, 'wait');
}
export function leaveShopAndExit(g: Game, c: Customer, reason: string) {
  const b = g.building(c.shop);
  if (b) {
    lost(g, b, c, reason);
    releaseCustomerFromShop(g, c, reason, true);
  }
  // group: members leave too
  for (const mid of c.members) { const m = g.customers.get(mid); if (m && m.shop) { releaseCustomerFromShop(g, m, reason, true); bubble(g, m, '😕', 5); g.sendToExit(m); } }
  c.shop = 0;
  g.sendToExit(c);
}
/** Clean up every reference to c in its current shop. */
export function releaseCustomerFromShop(g: Game, c: Customer, _reason: string, silent: boolean) {
  const b = g.building(c.shop);
  if (b) {
    b.queue = b.queue.filter((x) => x !== c.id);
    b.waitList = b.waitList.filter((x) => x !== c.id);
    b.pickup = b.pickup.filter((p) => p.cust !== c.id);
    const cancelled = b.orders.filter((o) => o.cust === c.id && o.state !== 'served');
    b.orders = b.orders.filter((o) => o.cust !== c.id);
    for (const t of g.tasks.filter((t) => t.shop === b.id && ((t.cust === c.id) || (t.order && cancelled.some((o) => o.id === t.order))))) {
      if (t.claimed) (t as any)._cancel = true; else g.removeTask(t);
    }
    for (const f of b.furniture) f.occ = f.occ.map((o) => (o === c.id ? 0 : o));
    if (c.seat && c.seat.kind === 'f') {
      const f = b.furniture.find((x) => x.id === c.seat!.f);
      if (f && f.dishes[c.seat.s] && f.dishes[c.seat.s] !== 'dirty') f.dishes[c.seat.s] = 'dirty';
    }
  }
  if (c.seat && c.seat.kind === 'p') { const p = g.props.find((x) => x.id === c.seat!.f); if (p) p.occ[c.seat.s] = 0; }
  c.seat = null;
  c.order = null;
  c.basket = [];
  c.shop = 0;
  if (!silent) g.sendToExit(c);
}
function afterVisit(g: Game, c: Customer) {
  c.visitedShops++;
  c.shop = 0;
  c.waited = 0;
  c.satAdj = 0;
  if (c.leader) { const L = g.customers.get(c.leader); if (L) { setState(g, c, 'follow'); return; } c.leader = 0; }
  // the needs that were satisfied drop
  for (const k of Object.keys(c.needs) as Need[]) c.needs[k] = (c.needs[k] ?? 0) * 0.35;
  setState(g, c, 'stroll');
  const G = GATES[c.exitGate];
  if (!g.goTo(c, { x: G.x, z: G.z })) { g.sendToExit(c); return; }
  c.nextThink = g.time + 2;
  // members re-follow
  for (const mid of c.members) { const m = g.customers.get(mid); if (m && m.state !== 'leave') { m.shop = 0; setState(g, m, 'follow'); } }
}
export function despawnCustomer(g: Game, c: Customer) {
  releaseCustomerFromShop(g, c, 'gone', true);
  for (const mid of c.members) { const m = g.customers.get(mid); if (m) { m.leader = 0; if (m.state === 'follow') { setState(g, m, 'stroll'); g.sendToExit(m); } } }
  if (c.leader) { const L = g.customers.get(c.leader); if (L) L.members = L.members.filter((x) => x !== c.id); }
  g.customers.delete(c.id);
  g.agents.delete(c.id);
}

// extra states with arrival handling
export function updateCustomerExtra(g: Game, c: Customer) {
  if (c.state === 'toRest') handleToRest(g, c);
  else if (c.state === 'toShelter') { if (g.arrived(c)) { setState(g, c, 'shelter'); } }
}
void bToWorld;
