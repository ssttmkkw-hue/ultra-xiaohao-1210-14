// Building & furniture data, coordinate transforms and default layouts.
import { FURN, PRODUCTS, SHOPS, type ShopType, type SupplierId, type Role, type FurnDef } from './defs';
import { RES, type P } from './nav';

export interface Batch { ing: string; qty: number; exp: number; q: number }
export interface MenuItem { price: number; on: boolean }
export interface PlanItem { target: number; sup: SupplierId }
export interface DayStats {
  rev: number; cogs: number; served: number; lost: number; satSum: number; satN: number;
  items: Record<string, number>; waste: number; wages: number; maint: number; purchase: number;
  lostReasons: Record<string, number>;
}
export const newDay = (): DayStats => ({ rev: 0, cogs: 0, served: 0, lost: 0, satSum: 0, satN: 0, items: {}, waste: 0, wages: 0, maint: 0, purchase: 0, lostReasons: {} });

export interface Furniture {
  id: number; def: string; x: number; z: number; rot: number; tier: number;
  broken: boolean;
  stock: Record<string, number>; // display stock
  stockQ: Record<string, number>; // average quality of display stock
  products: string[]; // products assigned to this display
  occ: number[]; // occupant per spot (0 = free)
  dirty: boolean;
  dishes: (string | null)[]; // per spot index: item on table in front of the seat
  bake: { pid: string; qty: number; q: number; done: number } | null;
}

export interface PickupItem { cust: number; pid: string; q: number }
export interface Order { id: number; cust: number; pid: string; q: number; table?: number; seat?: number; state: 'queued' | 'cooking' | 'ready' | 'served'; created: number }

export interface Building {
  id: number; type: ShopType; name: string;
  ox: number; oz: number; w: number; d: number; rot: number; level: number;
  furniture: Furniture[]; nextFid: number;
  open: boolean; openH: number; closeH: number;
  menu: Record<string, MenuItem>;
  inv: Batch[]; plan: Record<string, PlanItem>; pending: Record<string, number>;
  queue: number[]; pickup: PickupItem[]; orders: Order[]; waitList: number[];
  clean: number; rep: number; visits: number; novelty: number; qual: number; appeal: number;
  day: DayStats; history: DayStats[];
  staff: number[];
  promo: { kind: string; until: number } | null;
  discountEvening: boolean;
  builtDay: number;
  construct: number; // remaining construction minutes (0 = ready)
  // derived (not saved)
  _queueSlots?: P[];
  _doorIn?: P; _doorOut?: P;
}

export const fdef = (f: Furniture): FurnDef => FURN[f.def];

/** rotate a point inside a sw x sd rectangle by rot (quarter turns, front +z -> face rot) */
export function rotPt(px: number, pz: number, sw: number, sd: number, rot: number): [number, number] {
  switch (rot & 3) {
    case 0: return [px, pz];
    case 1: return [pz, sw - px];
    case 2: return [sw - px, sd - pz];
    default: return [sd - pz, px];
  }
}
export function rotSize(sw: number, sd: number, rot: number): [number, number] {
  return rot & 1 ? [sd, sw] : [sw, sd];
}
export const bLocalW = (b: Building) => b.w * RES;
export const bLocalD = (b: Building) => b.d * RES;
export function bFoot(b: Building): [number, number] { return rotSize(b.w * RES, b.d * RES, b.rot); }

/** building-local nav coords -> world units */
export function bToWorld(b: Building, lx: number, lz: number): P {
  const [rx, rz] = rotPt(lx, lz, b.w * RES, b.d * RES, b.rot);
  return { x: (b.ox + rx) / RES, z: (b.oz + rz) / RES };
}
/** world units -> building-local nav coords */
export function worldToB(b: Building, x: number, z: number): [number, number] {
  const rx = x * RES - b.ox, rz = z * RES - b.oz;
  const sw = b.w * RES, sd = b.d * RES;
  switch (b.rot & 3) {
    case 0: return [rx, rz];
    case 1: return [sw - rz, rx];
    case 2: return [sw - rx, sd - rz];
    default: return [rz, sd - rx];
  }
}
/** furniture-local -> building-local nav coords */
export function fToB(f: Furniture, px: number, pz: number): [number, number] {
  const d = FURN[f.def];
  const [rx, rz] = rotPt(px, pz, d.fw, d.fd, f.rot);
  return [f.x + rx, f.z + rz];
}
export function fSize(f: Furniture): [number, number] { const d = FURN[f.def]; return rotSize(d.fw, d.fd, f.rot); }

export function spotWorld(b: Building, f: Furniture, si: number): { x: number; z: number; face: number } {
  const s = FURN[f.def].spots[si];
  const [lx, lz] = fToB(f, s.x, s.z);
  const p = bToWorld(b, lx, lz);
  return { x: p.x, z: p.z, face: (s.face + f.rot + b.rot) & 3 };
}
/** centre of furniture in world units + its world rotation */
export function furnWorld(b: Building, f: Furniture): { x: number; z: number; rot: number } {
  const d = FURN[f.def];
  const [lx, lz] = fToB(f, d.fw / 2, d.fd / 2);
  const p = bToWorld(b, lx, lz);
  return { x: p.x, z: p.z, rot: (f.rot + b.rot) & 3 };
}
/** world nav cells covered by furniture, with blocked flag */
export function furnCells(b: Building, f: Furniture): { cx: number; cz: number; blocked: boolean }[] {
  const d = FURN[f.def];
  const out: { cx: number; cz: number; blocked: boolean }[] = [];
  for (let j = 0; j < d.fd; j++) for (let i = 0; i < d.fw; i++) {
    const blocked = d.blocked === 'all' ? true : d.blocked.some(([bx, bz]) => bx === i && bz === j);
    const [lx, lz] = fToB(f, i + 0.5, j + 0.5);
    const p = bToWorld(b, lx, lz);
    out.push({ cx: Math.floor(p.x * RES), cz: Math.floor(p.z * RES), blocked });
  }
  return out;
}
/** local cells (building-local integer cells) covered by furniture */
export function furnLocalCells(f: Furniture): [number, number][] {
  const d = FURN[f.def];
  const out: [number, number][] = [];
  for (let j = 0; j < d.fd; j++) for (let i = 0; i < d.fw; i++) {
    const [lx, lz] = fToB(f, i + 0.5, j + 0.5);
    out.push([Math.floor(lx), Math.floor(lz)]);
  }
  return out;
}

export function doorLocal(b: Building): { lx: number; lz: number } {
  return { lx: (b.w * RES) / 2, lz: b.d * RES };
}
export function doorIn(b: Building): P { const d = doorLocal(b); return bToWorld(b, d.lx, d.lz - 0.6); }
export function doorOut(b: Building): P { const d = doorLocal(b); return bToWorld(b, d.lx, d.lz + 0.9); }

export function makeFurniture(id: number, def: string, x: number, z: number, rot: number): Furniture {
  const d = FURN[def];
  return {
    id, def, x, z, rot, tier: 1, broken: false, stock: {}, stockQ: {}, products: [],
    occ: d.spots.map(() => 0), dirty: false, dishes: d.spots.map(() => null), bake: null,
  };
}

type L = [string, number, number, number];
export function defaultLayout(type: ShopType): L[] {
  switch (type) {
    case 'stall':
      return [['cart', 0, 1, 0]];
    case 'cafe':
      return [
        ['espresso', 0, 0, 0], ['sink', 7, 0, 0], ['storage', 8, 2, 0], ['counter', 3, 2, 0],
        ['table2', 0, 6, 0], ['table2', 0, 8, 0], ['table2', 7, 6, 0], ['table2', 7, 8, 0], ['plant', 9, 9, 0], ['plant', 0, 3, 0],
      ];
    case 'bakery':
      return [
        ['oven', 0, 0, 0], ['kneader', 3, 0, 0], ['storage', 8, 0, 0], ['counter', 6, 3, 0],
        ['display', 0, 3, 1], ['display', 0, 6, 1], ['plant', 9, 9, 0],
      ];
    case 'restaurant':
      return [
        ['stove', 0, 0, 0], ['storage', 4, 0, 0], ['sink', 7, 0, 0], ['pass', 0, 3, 0],
        ['table4', 4, 4, 0], ['table4', 8, 4, 0], ['table2', 0, 7, 0], ['table2', 0, 9, 0], ['table4', 8, 8, 0], ['plant', 11, 11, 0],
      ];
    case 'grocery':
      return [
        ['storage', 8, 0, 0], ['shelf', 0, 0, 0], ['shelf', 3, 0, 0], ['shelf', 0, 3, 1], ['fridge', 0, 7, 1],
        ['counter', 6, 4, 0], ['plant', 9, 9, 0],
      ];
    case 'florist':
      return [
        ['kneader', 3, 0, 0], ['storage', 8, 0, 0], ['counter', 6, 3, 0], ['flowerstand', 0, 3, 1], ['flowerstand', 0, 6, 1],
        ['plant', 0, 0, 0], ['plant', 9, 9, 0], ['rug', 3, 6, 0],
      ];
  }
}

export function newBuilding(id: number, type: ShopType, ox: number, oz: number, rot: number, day: number): Building {
  const def = SHOPS[type];
  const menu: Record<string, MenuItem> = {};
  for (const p of Object.values(PRODUCTS)) if (p.shop === type) menu[p.id] = { price: p.ref, on: !p.unlock };
  const plan: Record<string, PlanItem> = {};
  const T: Record<string, Record<string, number>> = {
    stall: { fruit: 36, rice: 34, tea: 0 },
    cafe: { beans: 32, milk: 22, tea: 10, fruit: 10, flour: 0, egg: 0 },
    bakery: { flour: 34, milk: 12, egg: 14, fruit: 0 },
    restaurant: { rice: 12, egg: 12, veg: 18, meat: 10 },
    grocery: { snack: 16, goods: 14, fruit: 14, milk: 10 },
    florist: { flower: 30, plant: 12 },
  };
  for (const ing of def.ingredients) plan[ing] = { target: T[type]?.[ing] ?? 12, sup: 'market' };
  const b: Building = {
    id, type, name: def.name, ox, oz, w: def.size.w, d: def.size.d, rot, level: 1,
    furniture: [], nextFid: 1, open: true, openH: type === 'restaurant' ? 10 : type === 'bakery' ? 7 : 8, closeH: type === 'restaurant' ? 21 : 20,
    menu, inv: [], plan, pending: {}, queue: [], pickup: [], orders: [], waitList: [],
    clean: 100, rep: 40, visits: 0, novelty: 1, qual: 2.5, appeal: 20, day: newDay(), history: [], staff: [], promo: null, discountEvening: false, builtDay: day, construct: 0,
  };
  for (const [def2, x, z, r] of defaultLayout(type)) {
    b.furniture.push(makeFurniture(b.nextFid++, def2, x, z, r));
  }
  assignDisplays(b);
  return b;
}

/** Distribute enabled products over display furniture. */
export function assignDisplays(b: Building) {
  const displays = b.furniture.filter((f) => FURN[f.def].role === 'display');
  const prods = Object.keys(b.menu).filter((p) => b.menu[p].on);
  for (const f of displays) f.products = [];
  if (!displays.length) return;
  // fridge takes cold drinks / milk first
  prods.forEach((p, i) => {
    let target = displays[i % displays.length];
    if (p === 'g_milk') target = displays.find((f) => f.def === 'fridge') ?? target;
    else if (b.type === 'grocery') {
      const nonFridge = displays.filter((f) => f.def !== 'fridge');
      if (nonFridge.length) target = nonFridge[i % nonFridge.length];
    }
    target.products.push(p);
  });
  // any empty display gets a copy of the first product so it isn't useless
  for (const f of displays) if (!f.products.length && prods.length) f.products.push(prods[0]);
  for (const f of displays) for (const k of Object.keys(f.stock)) if (!f.products.includes(k) && f.stock[k] <= 0) delete f.stock[k];
}

export function stationOf(b: Building, station: string): Furniture[] {
  return b.furniture.filter((f) => FURN[f.def].station === station && !f.broken);
}
export function furnOfRole(b: Building, role: string): Furniture[] {
  return b.furniture.filter((f) => FURN[f.def].role === role);
}
export function invCount(b: Building, ing: string): number {
  let n = 0;
  for (const bt of b.inv) if (bt.ing === ing) n += bt.qty;
  return n;
}
export function invTotal(b: Building): number { let n = 0; for (const bt of b.inv) n += bt.qty; return n; }
export function storageCap(b: Building): number {
  let c = b.type === 'stall' ? 60 + (b.level - 1) * 20 : 0;
  for (const f of b.furniture) if (FURN[f.def].role === 'storage') c += (FURN[f.def].capacity ?? 0);
  return c;
}
/** take ingredients FIFO by expiry; returns average quality or -1 if insufficient */
export function takeIngredients(b: Building, recipe: Record<string, number>, mult = 1): number {
  for (const [ing, n] of Object.entries(recipe)) if (invCount(b, ing) < n * mult) return -1;
  let qs = 0, qn = 0;
  for (const [ing, n0] of Object.entries(recipe)) {
    let n = n0 * mult;
    const batches = b.inv.filter((x) => x.ing === ing).sort((a, c) => a.exp - c.exp);
    for (const bt of batches) {
      if (n <= 0) break;
      const t = Math.min(bt.qty, n);
      bt.qty -= t; n -= t; qs += bt.q * t; qn += t;
    }
  }
  b.inv = b.inv.filter((x) => x.qty > 0);
  return qn ? qs / qn : 2;
}
export function canMake(b: Building, pid: string, mult = 1): boolean {
  const r = PRODUCTS[pid].recipe;
  for (const [ing, n] of Object.entries(r)) if (invCount(b, ing) < n * mult) return false;
  return true;
}
export function staffRolesNeeded(type: ShopType): Role[] { return SHOPS[type].roles; }
