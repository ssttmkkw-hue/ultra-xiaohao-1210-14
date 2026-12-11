// A simple scripted "player" used by the headless balance test and by the in-browser
// fast-forward used for visual testing. It only calls the public game API a player would use.
import type { Game } from './game';
import { SHOPS, FURN, type ShopType } from './defs';
import { RES } from './nav';
import { respondOrder } from './events';
import { storageCap, invCount } from './building';

export function parcelSpot(g: Game, type: ShopType, parcelId: string): { ox: number; oz: number; rot: number } {
  const p = g.parcels.find((x) => x.id === parcelId)!;
  const def = SHOPS[type];
  const rot = p.facing;
  const ox = (Math.floor((p.x0 + p.x1) / 2) - Math.floor(def.size.w / 2)) * RES;
  const oz = rot === 0 ? (p.z1 - def.size.d) * RES : p.z0 * RES;
  return { ox, oz, rot };
}

export class AutoPlayer {
  plan: [ShopType, string, number][] = [['cafe', 'S2', 820 + 240], ['bakery', 'S3', 1400 + 550], ['restaurant', 'N3', 2600 + 700], ['grocery', 'N2', 1500 + 800], ['florist', 'N4', 1500 + 800]];
  planI = 0;
  private seenHist = new Map<number, unknown>();
  private storageTried = new Map<number, number>();
  log: (...a: unknown[]) => void = () => {};
  onMark: (k: string) => void = () => {};
  constructor(public g: Game, public policy = 'normal') {}

  tryBuild(type: ShopType, parcelId: string) {
    const g = this.g;
    const p = g.parcels.find((x) => x.id === parcelId)!;
    if (!p.owned) { if (!g.buyParcel(p)) return false; }
    const { ox, oz, rot } = parcelSpot(g, type, parcelId);
    const err = g.canPlaceBuilding(type, ox, oz, rot);
    if (err) { this.log('cannot build', type, err); return false; }
    return !!g.buildShop(type, ox, oz, rot);
  }

  addStorage(b: import('./building').Building) {
    const g = this.g;
    if (this.storageTried.get(b.id) === g.day || b.furniture.filter((f) => FURN[f.def].role !== 'decor').length >= g.furnCap(b)) return;
    this.storageTried.set(b.id, g.day);
    for (let z = b.d * RES - 3; z >= 0; z--) for (let x = 0; x <= b.w * RES - 2; x++) {
      if (!g.canPlaceFurn(b, 'storage', x, z, 0) && g.placeFurn(b, 'storage', x, z, 0)) { this.log('storage added', b.name); return; }
    }
  }
  tick() {
    const g = this.g;
    const stall = g.buildings.find((b) => b.type === 'stall');
    if (stall && this.policy === 'normal') {
      const h = stall.history[stall.history.length - 1];
      if (h && h !== this.seenHist.get(stall.id)) { this.seenHist.set(stall.id, h); const so = h.lostReasons.soldout ?? 0; if (so > 3) for (const ing of ['fruit', 'rice']) stall.plan[ing].target = Math.min(38, stall.plan[ing].target + Math.ceil(so / 2)); }
    }
    if (stall && stall.level === 1 && g.cash > 320) { g.upgradeBuilding(stall); this.onMark('stall lv2'); }
    if (this.planI < this.plan.length) {
      const [type, parcel, need] = this.plan[this.planI];
      const p = g.parcels.find((x) => x.id === parcel)!;
      if (g.cash > need + 150 && p.stage <= g.stage && SHOPS[type].unlockStage <= g.stage) { if (this.tryBuild(type, parcel)) { this.onMark('built ' + type); this.planI++; } }
    }
    for (const b of g.shops()) {
      if (b.type === 'stall') continue;
      const roles = b.staff.map((id) => g.staff.get(id)!.role);
      const want = SHOPS[b.type].mode === 'table' ? ['chef', 'waiter'] : b.type === 'grocery' ? ['cashier', 'stocker'] : ['cashier', 'chef'];
      for (const r of want) if (!roles.includes(r as any)) {
        const c = g.candidates.find((x) => x.role === r) ?? g.candidates[0];
        if (c && g.cash > c.wage * 2) { c.role = r as any; g.hire(c, b.id); roles.push(r as any); }
      }
      if (b.level === 1 && g.cash > SHOPS[b.type].levelCost[0] + 800 + (this.planI < this.plan.length && this.planI < 2 ? this.plan[this.planI][2] : 0)) g.upgradeBuilding(b);
      // a sensible player reacts to yesterday's report: restock what sold out, trim what spoiled
      const h = b.history[b.history.length - 1];
      if (h && h !== this.seenHist.get(b.id) && this.policy === 'normal') {
        this.seenHist.set(b.id, h);
        const so = h.lostReasons.soldout ?? 0;
        const cap = storageCap(b);
        // raise targets of the ingredients that ran low (storage is added below if needed)
        if (so > 3) for (const ing of Object.keys(b.plan)) if (b.plan[ing].target > 0 && invCount(b, ing) < b.plan[ing].target * 0.3) b.plan[ing].target = Math.min(cap * 2, b.plan[ing].target + Math.ceil(so / 2) + 4);
      }
      // add a storage rack once targets outgrow storage (what the shop diagnostics suggest)
      const tgt = Object.values(b.plan).reduce((a, p) => a + p.target, 0);
      if (tgt > storageCap(b) && g.cash > 600 && this.policy === 'normal') this.addStorage(b);
      if (this.policy === 'overstock') for (const ing of Object.keys(b.plan)) b.plan[ing].target = 60;
      if (this.policy === 'cheap') for (const m of Object.values(b.menu)) m.price = Math.round(m.price * 0.8 * 10) / 10;
      if (this.policy === 'pricey') for (const m of Object.values(b.menu)) m.price = Math.round(m.price * 1.5 * 10) / 10;
    }
    // decorate the street a little once there is money
    if (g.stage >= 2 && g.cash > 900 && g.props.filter((p) => p.def === 'tree').length < 4) {
      for (const [def, x, z] of [['tree', 12 * RES, 15 * RES + 1], ['tree', 28 * RES, 15 * RES + 1], ['lamp', 26 * RES, 11 * RES], ['lamp', 14 * RES, 11 * RES], ['planter', 33 * RES, 10 * RES + 1]] as const) g.placeProp(def, x, z, 0);
    }
    if (g.stage >= 3 && g.cash > 1500 && !g.props.some((p) => p.def === 'parasol')) {
      for (const [def, x, z] of [['parasol', 17 * RES + 1, 19 * RES + 1], ['parasol', 21 * RES, 19 * RES + 1], ['stringlights', 16 * RES + 1, 17 * RES], ['stringlights', 23 * RES, 17 * RES], ['flowerbed', 19 * RES, 21 * RES + 1]] as const) g.placeProp(def, x, z, 0);
    }
    for (const so of g.specialOrders) if (so.state === 'offer') respondOrder(g, so, true);
  }
}
