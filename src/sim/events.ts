// Weather plans, random events with real world effects, special orders and review texts.
import type { Game } from './game';
import { PRODUCTS, INGREDIENTS, SHOPS, ARCHETYPES, type ShopType } from './defs';
import type { Customer, GameEvent, SpecialOrder } from './state';
import { type Building, bToWorld, fdef, spotWorld } from './building';
import { spawnCustomer, bubble } from './customer';
import { GATES } from './world';
import { clamp } from './rng';

export type WeatherKind = 'sunny' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'festival';
export const WEATHER_NAMES: Record<WeatherKind, string> = { sunny: '晴', cloudy: '多云', rain: '小雨', storm: '暴雨', snow: '雪', festival: '晴·节日' };
export const WEATHER_ICONS: Record<WeatherKind, string> = { sunny: '☀️', cloudy: '⛅', rain: '🌦️', storm: '⛈️', snow: '❄️', festival: '🎏' };
export const SEASON_NAMES = ['春', '夏', '秋', '冬'];

export function dailyWeather(g: Game, day: number): { from: number; to: number; kind: WeatherKind }[] {
  const r = g.rng;
  const season = Math.floor((day - 1) / 7) % 4;
  if (day <= 2) return [{ from: 0, to: 24, kind: 'sunny' }];
  const base: WeatherKind = r.chance([0.6, 0.65, 0.5, 0.45][season]) ? 'sunny' : 'cloudy';
  const plan: { from: number; to: number; kind: WeatherKind }[] = [{ from: 0, to: 24, kind: base }];
  const wetP = [0.32, 0.3, 0.28, 0.34][season];
  if (r.chance(wetP)) {
    const from = r.int(7, 16), len = r.int(3, 7);
    let kind: WeatherKind = season === 3 ? (r.chance(0.7) ? 'snow' : 'rain') : season === 1 && r.chance(0.45) ? 'storm' : 'rain';
    if (g.flags.stormTomorrow === day) kind = 'storm';
    plan.push({ from, to: Math.min(24, from + len), kind });
  } else if (g.flags.stormTomorrow === day) plan.push({ from: 11, to: 18, kind: 'storm' });
  return plan;
}

// ------------------------------------------------------------------ events
interface EventDef {
  kind: string; weight: (g: Game) => number;
  make: (g: Game) => GameEvent | null;
}
const H = 60;

function playerShops(g: Game) { return g.shops().filter((b) => b.open); }
function anyProduct(g: Game): { b: Building; pid: string } | null {
  const opts: { b: Building; pid: string }[] = [];
  for (const b of playerShops(g)) for (const [pid, m] of Object.entries(b.menu)) if (m.on) opts.push({ b, pid });
  return opts.length ? g.rng.pick(opts) : null;
}

const EVENTS: EventDef[] = [
  {
    kind: 'festival', weight: (g) => (g.stage >= 2 ? 1 : 0.2) * (g.strategy === 'themed' ? 2.2 : 1),
    make: (g) => ({
      id: g.id(), kind: 'festival', icon: '🏮', title: '街区节日市集', desc: '居委会今天在微光街办节日市集，人流会明显增加，大家想吃点好的、买点花。',
      start: g.time, until: g.time + 15 * H, data: {},
      choices: [{ label: '赞助市集（¥160）', desc: '挂上你的招牌：所有店铺获得新鲜感，客流再提升', cost: 160 }, { label: '顺其自然', desc: '照常营业' }],
    }),
  },
  {
    kind: 'viral', weight: (g) => (g.totalSales > 60 ? 1 : 0) * (g.strategy === 'themed' ? 2.2 : 1),
    make: (g) => {
      const p = anyProduct(g); if (!p) return null;
      return {
        id: g.id(), kind: 'viral', icon: '📱', title: `「${PRODUCTS[p.pid].name}」在网上走红`, desc: `有博主发了${p.b.name}的${PRODUCTS[p.pid].name}，接下来两天会有很多尝鲜的客人专门来买。`,
        start: g.time, until: g.time + 36 * H, data: { pid: p.pid, shop: p.b.id }, focus: p.b._doorOut,
        choices: [{ label: '趁热涨价 20%', desc: '利润更高，但口碑提升变慢' }, { label: '保持原价', desc: '口碑更好，需要备足原料' }],
      };
    },
  },
  {
    kind: 'supplier', weight: (g) => (g.day > 3 ? 0.8 : 0),
    make: (g) => {
      const ings = new Set<string>();
      for (const b of playerShops(g)) for (const i of SHOPS[b.type].ingredients) ings.add(i);
      if (!ings.size) return null;
      const ing = g.rng.pick([...ings]);
      return {
        id: g.id(), kind: 'supplier', icon: '📈', title: `${INGREDIENTS[ing].name}涨价`, desc: `批发市场的${INGREDIENTS[ing].name}未来三天涨价 60%。`,
        start: g.time, until: g.time + 72 * H, data: { ing },
        choices: [{ label: '涨价前抢购 20 份', desc: '立刻按原价购入（需要仓储空间）' }, { label: '接受涨价', desc: '照常采购' }],
      };
    },
  },
  {
    kind: 'breakdown', weight: (g) => (g.shops().some((b) => b.furniture.some((f) => fdef(f).role === 'station')) && g.day > 2 ? 0.9 : 0),
    make: (g) => {
      const cands: { b: Building; fid: number }[] = [];
      for (const b of playerShops(g)) for (const f of b.furniture) if (fdef(f).role === 'station' && !f.broken && b.furniture.filter((o) => fdef(o).station === fdef(f).station).length >= 1 && b.type !== 'stall') cands.push({ b, fid: f.id });
      if (!cands.length) return null;
      const c = g.rng.pick(cands);
      const f = c.b.furniture.find((x) => x.id === c.fid)!;
      f.broken = true;
      return {
        id: g.id(), kind: 'breakdown', icon: '🔧', title: `${c.b.name}的${fdef(f).name}坏了`, desc: '冒着黑烟罢工了，相关商品暂时做不了。', start: g.time, until: g.time + 24 * H,
        data: { shop: c.b.id, fid: f.id }, focus: spotWorld(c.b, f, 0),
        choices: [{ label: '马上叫师傅（¥120）', desc: '约一小时内修好', cost: 120 }, { label: '明早再修', desc: '免费，但今天受影响' }],
      };
    },
  },
  {
    kind: 'sick', weight: (g) => ([...g.staff.values()].filter((s) => !s.isOwner).length >= 2 ? 0.7 : 0),
    make: (g) => {
      const st = [...g.staff.values()].filter((s) => !s.isOwner);
      const s = g.rng.pick(st);
      s.absentDay = g.day;
      return {
        id: g.id(), kind: 'sick', icon: '🤒', title: `${s.name} 生病请假`, desc: '今天少了一个人手，考虑临时调整岗位。', start: g.time, until: g.time + 18 * H,
        data: { staff: s.id }, choices: [{ label: '带薪病假', desc: '照付工资，员工更忠诚（态度+1）' }, { label: '扣当天工资', desc: '省一笔钱，但态度-1' }],
      };
    },
  },
  {
    kind: 'critic', weight: (g) => (g.shops().some((b) => b.type !== 'stall') ? 0.6 : 0.15),
    make: (g) => {
      const shops = playerShops(g).filter((b) => SHOPS[b.type].mode !== 'retail' || b.type === 'bakery');
      if (!shops.length) return null;
      const b = shops.sort((a, c) => c.level - a.level || c.rep - a.rep)[0];
      return {
        id: g.id(), kind: 'critic', icon: '🎩', title: '美食评论家将要到访', desc: `听说著名评论家「老饕」今天会去${b.name}。服务快、品质高就能大涨声望，反之……`,
        start: g.time, until: g.time + 12 * H, data: { shop: b.id, at: Math.max(g.hour + 1, 11) + g.rng.range(0, 4), spawned: false }, focus: b._doorOut,
      };
    },
  },
  {
    kind: 'rival', weight: (g) => (g.stage >= 3 && !g.flags.rivalActive ? 0.6 : 0),
    make: (g) => {
      const mine = playerShops(g).filter((b) => b.type !== 'stall');
      if (!mine.length) return null;
      const target = g.rng.pick(mine);
      const parcel = g.parcels.filter((p) => !p.owned && p.id !== 'PLAZA').sort((a, c) => Math.abs((a.x0 + a.x1) / 2 - target._doorOut!.x) - Math.abs((c.x0 + c.x1) / 2 - target._doorOut!.x))[0];
      if (!parcel) return null;
      g.flags.rivalActive = 1;
      return {
        id: g.id(), kind: 'rival', icon: '🏪', title: `连锁${SHOPS[target.type].name}在对面开业`, desc: `一家连锁店在${parcel.name}开张，会分走你${SHOPS[target.type].name}的客人。把声望提高到 70 以上，它就撑不下去了。`,
        start: g.time, until: g.time + 6 * 24 * H, data: { type: target.type, parcel: parcel.id, shop: target.id }, focus: { x: (parcel.x0 + parcel.x1) / 2, z: (parcel.z0 + parcel.z1) / 2 },
        choices: [{ label: '开业酬宾（打八折两天）', desc: '用价格留住客人' }, { label: '专注品质', desc: '不打价格战' }],
      };
    },
  },
  {
    kind: 'tour', weight: (g) => (g.stage >= 2 ? 0.8 : 0.2),
    make: (g) => ({
      id: g.id(), kind: 'tour', icon: '🚩', title: '旅行团来逛街', desc: '一队游客会在午后从桥那边过来，他们喜欢尝鲜，也愿意花钱。', start: g.time, until: g.time + 12 * H,
      data: { at: Math.max(g.hour + 1, 13) + g.rng.range(0, 2), spawned: false }, focus: { x: 20, z: 27 },
    }),
  },
  {
    kind: 'order', weight: (g) => (playerShops(g).some((b) => b.type !== 'stall') ? 1 : 0.4),
    make: (g) => { makeSpecialOrder(g, 'local'); return null; },
  },
  {
    kind: 'roadwork', weight: (g) => (g.day > 4 ? 0.4 : 0),
    make: (g) => {
      const x0 = g.rng.pick([4, 10, 26, 32]);
      return {
        id: g.id(), kind: 'roadwork', icon: '🚧', title: '人行道施工', desc: '北侧人行道有一段要施工一天，行人会绕路，客流分布会变化。', start: g.time, until: g.time + 14 * H,
        data: { x0, x1: x0 + 4 }, focus: { x: x0 + 2, z: 11 },
        choices: [{ label: '赞助施工队加班（¥200）', desc: '中午前完工', cost: 200 }, { label: '等它完工', desc: '' }],
      };
    },
  },
  {
    kind: 'investor', weight: (g) => (g.stage >= 2 && g.stage <= 4 && !g.flags.loan ? 0.35 : 0),
    make: (g) => ({
      id: g.id(), kind: 'investor', icon: '💼', title: '有投资人找上门', desc: '对方愿意马上借你 ¥2500，接下来十天每天从营业额里抽 12% 作为回报。', start: g.time, until: g.time + 10 * H,
      data: {}, choices: [{ label: '接受投资', desc: '立刻获得 ¥2500' }, { label: '婉拒', desc: '' }],
    }),
  },
  {
    kind: 'stormwarn', weight: (g) => (g.day > 3 && g.season !== 3 ? 0.35 : 0),
    make: (g) => {
      g.flags.stormTomorrow = g.day + 1;
      return { id: g.id(), kind: 'stormwarn', icon: '⛈️', title: '明天有暴雨', desc: '气象台预报明天午后暴雨。露天小摊生意会很差，室内店铺和热饮会更受欢迎。', start: g.time, until: g.time + 8 * H, data: {} };
    },
  },
];

export function rollDailyEvents(g: Game) {
  if (g.day < 2) return;
  const n = g.rng.chance(0.75) ? 1 : 0;
  const extra = g.stage >= 4 && g.rng.chance(0.35) ? 1 : 0;
  for (let i = 0; i < n + extra; i++) {
    const def = g.rng.weighted(EVENTS, (e) => e.weight(g));
    if (!def || def.weight(g) <= 0) continue;
    const e = def.make(g);
    if (e) startEvent(g, e);
  }
  // scheduled second-day effects
  if (g.flags.stormTomorrow === g.day) { /* handled in weather */ }
}

export function startEvent(g: Game, e: GameEvent) {
  g.events.push(e);
  g.toast(`${e.icon} ${e.title}`, 'event', e.focus);
  g.emit({ kind: 'event', x: e.focus?.x ?? 20, z: e.focus?.z ?? 15 });
  recomputeMods(g);
}

export function forceEvent(g: Game, kind: string) {
  const def = EVENTS.find((e) => e.kind === kind);
  if (!def) return;
  const e = def.make(g);
  if (e) startEvent(g, e);
}

export function chooseEvent(g: Game, e: GameEvent, idx: number) {
  if (e.chosen !== undefined) return;
  const ch = e.choices?.[idx];
  if (ch?.cost && g.cash < ch.cost) { g.toast('资金不足', 'bad'); return; }
  e.chosen = idx;
  if (ch?.cost) { g.cash -= ch.cost; g.today.other += ch.cost; }
  switch (e.kind) {
    case 'festival':
      if (idx === 0) for (const b of g.shops()) b.novelty = Math.min(1, b.novelty + 0.5);
      break;
    case 'viral': {
      const b = g.building(e.data.shop);
      if (b && idx === 0) b.menu[e.data.pid].price = Math.round(b.menu[e.data.pid].price * 1.2);
      if (b && idx === 1) b.rep = clamp(b.rep + 4, 0, 100);
      break;
    }
    case 'supplier':
      if (idx === 0) {
        const ing = e.data.ing;
        const b = g.shops().find((x) => SHOPS[x.type].ingredients.includes(ing));
        if (b) {
          const cost = Math.round(INGREDIENTS[ing].cost * 20);
          if (g.cash >= cost) { g.cash -= cost; g.today.purchase += cost; b.day.purchase += cost; g.deliverItems(b, { [ing]: 20 }, { [ing]: 2 }, true); }
        }
      }
      break;
    case 'breakdown':
      if (idx === 0) { e.data.repairAt = g.time + g.rng.range(30, 60); spawnRepairman(g, e); }
      break;
    case 'sick': {
      const s = g.staff.get(e.data.staff);
      if (s) {
        if (idx === 0) s.attitude = Math.min(5, s.attitude + 1);
        else { s.attitude = Math.max(1, s.attitude - 1); }
      }
      break;
    }
    case 'rival':
      if (idx === 0) { const b = g.building(e.data.shop); if (b) b.promo = { kind: 'discount', until: g.time + 48 * H }; }
      break;
    case 'roadwork':
      if (idx === 0) e.until = Math.min(e.until, g.time - (g.time % 1440) + 12 * H);
      break;
    case 'investor':
      if (idx === 0) { g.cash += 2500; g.flags.loan = g.day + 10; g.toast('获得投资 ¥2500，未来十天每天抽成 12%', 'info'); }
      break;
  }
  recomputeMods(g);
}

function spawnRepairman(g: Game, e: GameEvent) {
  const b = g.building(e.data.shop);
  if (!b) return;
  const f = b.furniture.find((x) => x.id === e.data.fid);
  if (!f) return;
  const target = spotWorld(b, f, 0);
  const gate = GATES[0];
  const a: any = {
    id: g.id(), kind: 'courier', name: '维修师傅', x: gate.x, z: gate.z, heading: 0, path: [], pathI: 0, dest: null, destFace: null, speed: 0.26,
    anim: 'walk', animT: 0, carry: 'toolbox', umbrella: g.rain > 0.3, look: { ...g.randomLook(true), top: 0x3d5a80, bottom: 0x2b3a55, hat: 1, accent: 0xe9c46a }, bubble: null,
    stuck: 0, lastProgress: g.time, visible: true, seatKey: null, phase: 1,
    job: { shop: b.id, items: {}, q: {}, trips: 1, phase: 'toShop', truck: 0, home: { x: gate.x, z: gate.z } },
  };
  // the courier logic will "deliver" nothing; we hook repair on arrival through data
  a.repair = { shop: b.id, fid: f.id, until: 0 };
  g.agents.set(a.id, a);
  g.goTo(a, target, target.face);
  e.data.repairman = a.id;
}

export function updateEvents(g: Game, dt: number) {
  const k = '_evAcc';
  (g as any)[k] = ((g as any)[k] ?? 0) + dt;
  // repairman progress
  for (const e of g.events) {
    if (e.kind === 'breakdown' && e.data.repairman) {
      const a: any = g.agents.get(e.data.repairman);
      if (a && a.repair && a.job.phase === 'toShop' && g.arrived(a)) {
        a.anim = 'work';
        a.repair.until ||= g.time + 25;
        if (g.rng.chance(dt * 0.6)) g.emit({ kind: 'spark', x: a.x, z: a.z });
        if (g.time > a.repair.until) {
          fixBreakdown(g, e);
          a.job.phase = 'back'; a.carry = 'toolbox';
          g.goTo(a, a.job.home);
          a.repair = null;
        }
        a.path = a.job.phase === 'toShop' ? [] : a.path;
      }
    }
  }
  if ((g as any)[k] < 1) return;
  (g as any)[k] = 0;
  for (const e of [...g.events]) {
    if (e.kind === 'critic' && !e.data.spawned && g.hour >= e.data.at) {
      e.data.spawned = true;
      const b = g.building(e.data.shop);
      if (b) {
        const c = spawnCustomer(g, { arch: 'gourmet', special: 'critic', group: 0, gate: b._doorOut!.x < 20 ? 0 : 1 });
        if (c) { c.look = { ...c.look, hat: 2, top: 0x2f2a3a, bottom: 0x2f2a3a, accent: 0xb33a3a }; c.budget = 200; c.patience = 22; c.needs = { food: 1, drink: 1, coffee: 1, bread: 1, sweet: 1, flower: 1, grocery: 1 }; c.considered = g.buildings.filter((x) => x.id !== b.id).map((x) => x.id); c.name = '评论家·老饕'; bubble(g, c, '🎩', 30); }
      }
    }
    if (e.kind === 'tour' && !e.data.spawned && g.hour >= e.data.at) {
      e.data.spawned = true;
      const leader = spawnCustomer(g, { arch: 'trendy', special: 'tour', gate: 6, group: 0 });
      if (leader) {
        leader.look = { ...leader.look, hat: 1, accent: 0xe63946, top: 0xe63946 };
        leader.name = '导游小周';
        for (let i = 0; i < 6; i++) {
          const m = spawnCustomer(g, { arch: g.rng.pick(['trendy', 'leisure', 'impulse', 'gourmet'] as const), special: 'tour', gate: 6, group: 0 });
          if (m) { m.budget *= 1.5; m.patience *= 1.2; m.look = { ...m.look, hat: 1, accent: 0xf4a261 }; m.x += g.rng.range(-1, 1); }
        }
        g.toast('🚩 旅行团从石桥那边过来了！', 'event', { x: 20, z: 27 });
      }
    }
    if (e.kind === 'rival') {
      const b = g.building(e.data.shop);
      if (b && b.rep >= 70 && g.time > e.start + 24 * H) { e.until = g.time; g.toast(`对面的连锁店经营不善关门了！${b.name}赢下了这一局`, 'good', e.focus); }
    }
    if (e.until <= g.time) {
      if (e.kind === 'breakdown' && !e.resolved) fixBreakdown(g, e);
      if (e.kind === 'rival') g.flags.rivalActive = 0;
      if (e.choices && e.chosen === undefined) e.chosen = e.choices.length - 1;
      g.events = g.events.filter((x) => x !== e);
    }
  }
  // breakdown fixed overnight
  for (const e of g.events) if (e.kind === 'breakdown' && e.chosen === 1 && g.hour >= 6 && g.hour < 7 && g.time > e.start + 6 * H) { fixBreakdown(g, e); e.until = g.time; }
  // loan payback
  if (g.flags.loan && g.day <= g.flags.loan) {
    const key = 'loanPaid_' + g.day;
    if (!g.flags[key] && g.hour >= 23.5) {
      g.flags[key] = 1;
      const rev = g.buildings.reduce((a, b) => a + b.day.rev, 0);
      const cut = Math.round(rev * 0.12);
      g.cash -= cut; g.today.other += cut;
    }
  }
  // special orders
  updateSpecialOrders(g);
  recomputeMods(g);
}

function fixBreakdown(g: Game, e: GameEvent) {
  const b = g.building(e.data.shop);
  const f = b?.furniture.find((x) => x.id === e.data.fid);
  if (f && f.broken) { f.broken = false; g.toast(`${b!.name}的${fdef(f).name}修好了`, 'good'); }
  e.resolved = true;
}

export function recomputeMods(g: Game) {
  const m = { demand: {} as Record<string, number>, spawnMul: 1, costMul: {} as Record<string, number>, blockedRoad: null as { x0: number; x1: number } | null };
  let roadChanged = false;
  for (const e of g.events) {
    if (e.kind === 'festival') { m.spawnMul *= e.chosen === 0 ? 2 : 1.7; m.demand.festival = 1; }
    if (e.kind === 'viral') { m.demand[e.data.pid] = 2.6; m.demand.trend = 1; }
    if (e.kind === 'supplier') m.costMul[e.data.ing] = 1.6;
    if (e.kind === 'tour') { /* spawned directly */ }
    if (e.kind === 'rival') { m.demand['rival_' + e.data.type] = 1; }
    if (e.kind === 'roadwork') m.blockedRoad = { x0: e.data.x0, x1: e.data.x1 };
  }
  const prev = g.mods.blockedRoad;
  if ((prev?.x0 ?? -1) !== (m.blockedRoad?.x0 ?? -1)) roadChanged = true;
  g.mods = m;
  if (roadChanged) { g.flags.roadwork = m.blockedRoad ? m.blockedRoad.x0 : -1; g.rebuildNav(); }
}

// ------------------------------------------------------------------ special orders
const ORDER_TEMPLATES: Record<ShopType, { title: string; who: string; items: string[]; guests?: [number, number] }[]> = {
  stall: [{ title: '工地午餐', who: '隔壁工地的王师傅', items: ['onigiri'], guests: [3, 4] }],
  cafe: [{ title: '读书会下午茶', who: '街角书店的苏老师', items: ['latte', 'americano', 'cheesecake'], guests: [4, 6] }, { title: '生日小聚', who: '熟客林小雨', items: ['latte', 'icedtea'], guests: [3, 5] }],
  bakery: [{ title: '公司早会面包', who: '对面写字楼的行政', items: ['croissant', 'creambun', 'toast'] }, { title: '幼儿园点心', who: '幼儿园的何老师', items: ['creambun'] }],
  restaurant: [{ title: '生日宴', who: '熟客陈阿姨', items: ['friedrice', 'beefstew', 'vegsoup'], guests: [4, 6] }, { title: '同学聚会', who: '一群老同学', items: ['setmeal', 'beefstew'], guests: [5, 7] }],
  grocery: [{ title: '社区活动采购', who: '居委会的赵大姐', items: ['g_snack', 'g_fruit'] }],
  florist: [{ title: '婚礼花束', who: '新娘的朋友', items: ['bouquet', 'posy'] }, { title: '开业花篮', who: '新开的书店', items: ['posy', 'potted'] }],
};

export function makeSpecialOrder(g: Game, source: 'local' | 'ai', preset?: Partial<SpecialOrder>): SpecialOrder | null {
  const shops = playerShops(g);
  if (!shops.length) return null;
  const b = preset?.shop ? g.building(preset.shop) : g.rng.pick(shops);
  if (!b) return null;
  const tpl = g.rng.pick(ORDER_TEMPLATES[b.type]);
  const items: Record<string, number> = {};
  const isParty = !!tpl.guests;
  const guests = tpl.guests ? g.rng.int(tpl.guests[0], tpl.guests[1]) : 0;
  if (!isParty) {
    const menuItems = tpl.items.filter((p) => b.menu[p]?.on);
    if (!menuItems.length) return null;
    for (const p of menuItems) items[p] = g.rng.int(3, 7);
  } else {
    for (const p of tpl.items) if (b.menu[p]?.on) items[p] = 1;
  }
  let value = 0;
  for (const [p, n] of Object.entries(items)) value += (b.menu[p]?.price ?? PRODUCTS[p].ref) * n;
  const so: SpecialOrder = {
    id: g.id(), shop: b.id, title: preset?.title ?? tpl.title, desc: preset?.desc ?? (isParty ? `${tpl.who}想带 ${guests} 位朋友来${b.name}，希望明天${'下午'}有位置、出餐快。` : `${tpl.who}想在明天下午前取走一批货。`),
    guests: preset?.guests ?? guests, items: preset?.items ?? items, due: preset?.due ?? (g.time - (g.time % 1440) + 1440 + (isParty ? 15 : 14) * 60),
    reward: preset?.reward ?? Math.round(isParty ? 60 + guests * 25 : value * 0.45 + 40), state: 'offer', source, customer: tpl.who,
  };
  g.specialOrders.push(so);
  g.toast(`📋 新订单：${so.title}（${b.name}）`, 'event', b._doorOut);
  return so;
}

export function respondOrder(g: Game, so: SpecialOrder, accept: boolean) {
  if (so.state !== 'offer') return;
  so.state = accept ? 'accepted' : 'declined';
  if (accept) g.toast(`已接下订单「${so.title}」，记得提前备好原料`, 'info');
}

function updateSpecialOrders(g: Game) {
  for (const so of g.specialOrders) {
    if (so.state === 'offer' && g.time > so.due - 12 * H) so.state = 'declined';
    if (so.state !== 'accepted' && so.state !== 'arrived') continue;
    const b = g.building(so.shop);
    if (!b) { so.state = 'failed'; continue; }
    if (so.state === 'accepted' && g.time >= so.due) {
      if (so.guests > 0) {
        // the party arrives as a group heading to the shop
        const gate = b._doorOut!.x < 20 ? 0 : 1;
        const leader = spawnCustomer(g, { arch: 'leisure', gate, group: 0, party: so.id });
        if (leader) {
          leader.name = so.customer ?? leader.name; leader.budget = 300; leader.patience = 60;
          leader.needs = { food: 1, drink: 1, coffee: 1, sweet: 1 };
          for (let i = 1; i < so.guests; i++) {
            const m = spawnCustomer(g, { arch: 'leisure', gate, group: 0, party: so.id });
            if (m) { m.leader = leader.id; m.state = 'follow'; m.budget = 200; m.patience = 60; m.needs = { ...leader.needs }; leader.members.push(m.id); }
          }
          leader.considered = g.buildings.filter((x) => x.id !== b.id).map((x) => x.id);
          bubble(g, leader, '🎉', 30);
        }
        so.state = 'arrived';
        (so as any)._arrived = g.time;
        g.toast(`🎉 「${so.title}」的客人到了！`, 'event', b._doorOut);
      } else {
        // bulk pickup: take items from displays
        let ok = true;
        for (const [pid, n] of Object.entries(so.items)) {
          const have = b.furniture.reduce((a, f) => a + (f.stock[pid] ?? 0), 0);
          if (have < n) ok = false;
        }
        if (ok) {
          for (const [pid, n0] of Object.entries(so.items)) {
            let n = n0;
            for (const f of b.furniture) { const t = Math.min(n, f.stock[pid] ?? 0); if (t > 0) { f.stock[pid] -= t; n -= t; } }
          }
          const value = Object.entries(so.items).reduce((a, [p, n]) => a + (b.menu[p]?.price ?? 0) * n, 0);
          g.cash += value + so.reward; b.day.rev += value + so.reward;
          b.rep = clamp(b.rep + 5, 0, 100);
          so.state = 'done';
          g.emit({ kind: 'coin', ...b._doorOut!, value: Math.round(value + so.reward), shop: b.id });
          g.toast(`✅ 订单「${so.title}」顺利交付！收入 ¥${Math.round(value + so.reward)}`, 'good', b._doorOut);
        } else if (g.time > so.due + 3 * H) {
          so.state = 'failed'; b.rep = clamp(b.rep - 8, 0, 100);
          g.toast(`❌ 订单「${so.title}」没能按时备齐，客户很失望`, 'bad', b._doorOut);
        }
      }
    }
    if (so.state === 'arrived' && g.time > ((so as any)._arrived ?? 0) + 3 * H) {
      const n = (so as any)._n ?? 0;
      const avg = n ? (so as any)._sat / n : 0;
      if (n > 0 && avg >= 55) { g.cash += so.reward; b.day.rev += so.reward; so.state = 'done'; b.rep = clamp(b.rep + 4, 0, 100); g.toast(`✅ 「${so.title}」宾主尽欢，额外答谢 ¥${so.reward}`, 'good', b._doorOut); }
      else { so.state = 'failed'; b.rep = clamp(b.rep - 5, 0, 100); g.toast(`「${so.title}」的客人不太满意，答谢金泡汤了`, 'bad', b._doorOut); }
    }
  }
  if (g.specialOrders.length > 20) g.specialOrders = g.specialOrders.filter((o) => o.state === 'offer' || o.state === 'accepted' || o.state === 'arrived').concat(g.specialOrders.slice(-8));
}

/** extra production demand from accepted bulk orders */
export function bulkDemand(g: Game, b: Building, pid: string): number {
  let n = 0;
  for (const so of g.specialOrders) if (so.shop === b.id && so.state === 'accepted' && so.guests === 0 && so.due - g.time < 24 * H) n += so.items[pid] ?? 0;
  return n;
}

// ------------------------------------------------------------------ reviews
export function reviewText(g: Game, c: Customer, b: Building, sat: number): string {
  const r = g.rng;
  const it = c.order ?? c.basket[0];
  const pname = it ? PRODUCTS[it.pid].name : '东西';
  const A = ARCHETYPES[c.arch];
  if (c.special === 'critic') return sat >= 70 ? `「${pname}」火候精准，服务从容。微光街值得专程一来。` : `「${pname}」只能算平庸，等待时间也太长了。`;
  if (sat >= 84) return r.pick([`${pname}太好吃了！会再来的～`, `环境舒服，店员也很亲切，${pname}五星推荐。`, `每天路过都想来一份${pname}。`, `性价比很高，${pname}超出预期！`]);
  if (sat >= 65) return r.pick([`${pname}不错，下次带朋友来。`, `挺好的小店，就是人有点多。`, `味道可以，价格合理。`]);
  if (sat >= 45) return r.pick([`${pname}一般般吧。`, `还行，等得有点久。`, `中规中矩。`]);
  if (c.waited > c.patience * 0.8) return r.pick(['等了好久，下次不来了。', '排队太久，店员忙不过来。', '服务太慢了！']);
  if (A.priceSens > 0.6) return r.pick(['太贵了，不值这个价。', `${pname}这个价格有点离谱。`]);
  if (b.clean < 55) return r.pick(['桌子都没人收拾，好脏。', '店里有点乱。']);
  return r.pick([`${pname}有点失望。`, '体验不太好。']);
}

export function eventFocus(e: GameEvent) { return e.focus; }
void bToWorld;
