// Save / load. Transient agents (customers, couriers) are not saved: on load the street
// starts empty and fills naturally. Everything with money/stock attached is normalised so that
// state stays consistent (no paid-but-lost orders, no half-claimed tasks).
import { Game } from './game';
import { staffArrive } from './staff';
import type { Staff } from './state';
import { recomputeMods } from './events';

const VERSION = 3;

export function serialize(g: Game): string {
  const buildings = g.buildings.map((b) => {
    const { _queueSlots, _doorIn, _doorOut, ...rest } = b;
    void _queueSlots; void _doorIn; void _doorOut;
    return {
      ...rest,
      queue: [], pickup: [], orders: [], waitList: [],
      furniture: b.furniture.map((f) => ({ ...f, occ: f.occ.map(() => 0), dishes: f.dishes.map((d) => (d ? 'dirty' : null)) })),
    };
  });
  const staff = [...g.staff.values()].map((s) => ({
    id: s.id, name: s.name, role: s.role, shop: s.shop, speedS: s.speedS, skill: s.skill, attitude: s.attitude, stamina: s.stamina, exp: s.exp,
    wage: s.wage, trait: s.trait, hiredDay: s.hiredDay, absentDay: s.absentDay, served: s.served, isOwner: s.isOwner, look: s.look,
  }));
  const data = {
    v: VERSION, time: g.time, speed: g.speed, cash: g.cash, stage: g.stage, strategy: g.strategy, unlocks: g.unlocks, totalSales: g.totalSales,
    totalRevenue: g.totalRevenue, tiles: Array.from(g.tiles), parcels: g.parcels.map((p) => ({ id: p.id, owned: p.owned })), buildings,
    props: g.props.map((p) => ({ ...p, occ: p.occ.map(() => 0) })), staff, regulars: g.regulars, reviews: g.reviews.slice(0, 20), reports: g.reports,
    specialOrders: g.specialOrders.filter((o) => o.state === 'offer' || o.state === 'accepted'), events: g.events.map((e) => ({ ...e, data: { ...e.data, repairman: 0 } })),
    flags: g.flags, rng: g.rng.s, weatherPlan: g.weatherPlan, litter: g.litter, nextId: g.nextId, today: g.today, owner: g.owner, hints: g.hints,
    candidates: g.candidates.map((s) => ({ ...s, path: [], steps: [] })),
  };
  return JSON.stringify(data);
}

export function deserialize(json: string): Game {
  const d = JSON.parse(json);
  if (!d || typeof d !== 'object' || !Array.isArray(d.buildings)) throw new Error('存档格式不正确');
  const g = new Game();
  g.time = d.time; g.speed = d.speed ?? 1; g.cash = d.cash; g.stage = d.stage; g.strategy = d.strategy ?? 'none'; g.unlocks = d.unlocks ?? {};
  g.totalSales = d.totalSales ?? 0; g.totalRevenue = d.totalRevenue ?? 0;
  g.tiles = Uint8Array.from(d.tiles);
  for (const p of d.parcels) { const q = g.parcels.find((x) => x.id === p.id); if (q) q.owned = p.owned; }
  g.buildings = d.buildings;
  for (const b of g.buildings) {
    b.queue = []; b.pickup = []; b.orders = []; b.waitList = [];
    for (const f of b.furniture) { f.occ = f.occ.map(() => 0); f.stockQ ??= {}; }
  }
  g.props = d.props;
  g.regulars = d.regulars ?? []; g.reviews = d.reviews ?? []; g.reports = d.reports ?? [];
  g.specialOrders = d.specialOrders ?? []; g.events = d.events ?? []; g.flags = d.flags ?? {};
  g.rng.s = d.rng ?? 1; g.weatherPlan = d.weatherPlan ?? []; g.litter = d.litter ?? []; g.nextId = d.nextId; g.today = d.today; g.owner = d.owner; g.hints = d.hints ?? {};
  for (const sd of d.staff) {
    const s = g.makeStaff(sd.role, sd.isOwner);
    Object.assign(s, sd);
    s.speed = 0.22 * s.speedS;
    s.onDuty = false; s.state = 'off'; s.task = 0; s.steps = []; s.visible = false; s.carry = null;
    g.staff.set(s.id, s); g.agents.set(s.id, s);
  }
  g.candidates = (d.candidates ?? []).map((c: Staff) => ({ ...c, path: [], steps: [], onDuty: false, state: 'off' }));
  // staff lists must reference existing staff only
  for (const b of g.buildings) b.staff = b.staff.filter((id) => g.staff.has(id));
  for (const s of g.staff.values()) { const b = g.building(s.shop); if (b && !b.staff.includes(s.id)) b.staff.push(s.id); }
  recomputeMods(g);
  g.rebuildNav();
  // deliveries that would have arrived while "away"
  const h = g.hour;
  if (h >= 6.5) for (const b of g.buildings) { const items: Record<string, number> = {}; for (const [k, v] of Object.entries(b.pending)) if (v > 0) items[k] = v; if (Object.keys(items).length) g.deliverItems(b, items, {}, false); }
  for (const s of g.staff.values()) {
    const b = g.building(s.shop);
    if (b && b.open && b.construct <= 0 && h >= b.openH - 1 && h < b.closeH && s.absentDay !== g.day) staffArrive(g, s, true);
  }
  g.recalcAppeal();
  return g;
}

const KEY = 'lantern-lane-save';
export function saveLocal(g: Game) {
  try { localStorage.setItem(KEY, serialize(g)); return true; } catch { return false; }
}
export function loadLocal(): Game | null {
  try { const s = localStorage.getItem(KEY); if (!s) return null; return deserialize(s); } catch (e) { console.warn('load failed', e); return null; }
}
export function hasLocal() { try { return !!localStorage.getItem(KEY); } catch { return false; } }
export function clearLocal() { try { localStorage.removeItem(KEY); } catch { /* */ } }
