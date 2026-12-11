// Grid navigation with edge walls, 8-way A*, and line-of-sight path smoothing.
// Coordinates passed in/out are world units; the grid has RES cells per unit.

export const RES = 2;
export const DIR_BIT = [4, 2, 1, 8]; // face 0:+z(S) 1:+x(E) 2:-z(N) 3:-x(W)
export const DIR_DX = [0, 1, 0, -1];
export const DIR_DZ = [1, 0, -1, 0];

export interface P { x: number; z: number }

class Heap {
  ids: Int32Array;
  keys: Float32Array;
  n = 0;
  constructor(cap: number) {
    this.ids = new Int32Array(cap);
    this.keys = new Float32Array(cap);
  }
  push(id: number, k: number) {
    if (this.n >= this.ids.length) {
      const ni = new Int32Array(this.ids.length * 2); ni.set(this.ids); this.ids = ni;
      const nk = new Float32Array(this.keys.length * 2); nk.set(this.keys); this.keys = nk;
    }
    let i = this.n++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= k) break;
      this.ids[i] = this.ids[p]; this.keys[i] = this.keys[p]; i = p;
    }
    this.ids[i] = id; this.keys[i] = k;
  }
  pop(): number {
    const top = this.ids[0];
    const lid = this.ids[--this.n], lk = this.keys[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && this.keys[c + 1] < this.keys[c]) c++;
      if (this.keys[c] >= lk) break;
      this.ids[i] = this.ids[c]; this.keys[i] = this.keys[c]; i = c;
    }
    this.ids[i] = lid; this.keys[i] = lk;
    return top;
  }
}

export class Nav {
  w: number; h: number;
  base: Float32Array; // terrain cost (0 = impassable)
  block: Uint8Array; // furniture / props block
  soft: Float32Array; // extra cost (seats etc)
  wall: Uint8Array; // edge walls bitmask
  version = 0;
  private g: Float32Array; private came: Int32Array; private stamp: Uint32Array; private closed: Uint32Array; private cur = 1;
  private heap: Heap;
  constructor(w: number, h: number) {
    this.w = w; this.h = h;
    const n = w * h;
    this.base = new Float32Array(n);
    this.block = new Uint8Array(n);
    this.soft = new Float32Array(n);
    this.wall = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.came = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Heap(1024);
  }
  inside(cx: number, cz: number) { return cx >= 0 && cz >= 0 && cx < this.w && cz < this.h; }
  idx(cx: number, cz: number) { return cz * this.w + cx; }
  cost(i: number): number {
    if (this.block[i] || this.base[i] <= 0) return 0;
    return this.base[i] + this.soft[i];
  }
  passableCell(cx: number, cz: number) { return this.inside(cx, cz) && this.cost(this.idx(cx, cz)) > 0; }
  addWall(cx: number, cz: number, face: number) {
    if (!this.inside(cx, cz)) return;
    this.wall[this.idx(cx, cz)] |= DIR_BIT[face];
    const nx = cx + DIR_DX[face], nz = cz + DIR_DZ[face];
    if (this.inside(nx, nz)) this.wall[this.idx(nx, nz)] |= DIR_BIT[(face + 2) % 4];
  }
  // orthogonal step allowed? (ignores destination passability)
  private orthoOpen(cx: number, cz: number, face: number) {
    return (this.wall[this.idx(cx, cz)] & DIR_BIT[face]) === 0;
  }
  canStep(ax: number, az: number, bx: number, bz: number): boolean {
    if (!this.passableCell(bx, bz)) return false;
    const dx = bx - ax, dz = bz - az;
    if (dx === 0 && dz === 0) return true;
    if (Math.abs(dx) > 1 || Math.abs(dz) > 1) return false;
    const fx = dx > 0 ? 1 : 3, fz = dz > 0 ? 0 : 2;
    if (dz === 0) return this.orthoOpen(ax, az, fx);
    if (dx === 0) return this.orthoOpen(ax, az, fz);
    // diagonal: both L-shaped routes must be open
    if (!this.passableCell(ax + dx, az) || !this.passableCell(ax, az + dz)) return false;
    return this.orthoOpen(ax, az, fx) && this.orthoOpen(ax + dx, az, fz) && this.orthoOpen(ax, az, fz) && this.orthoOpen(ax, az + dz, fx);
  }
  nearestPassable(cx: number, cz: number, maxR = 12): [number, number] | null {
    if (this.passableCell(cx, cz)) return [cx, cz];
    for (let r = 1; r <= maxR; r++) {
      let best: [number, number] | null = null, bd = 1e9;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = cx + dx, z = cz + dz;
        if (this.passableCell(x, z)) { const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = [x, z]; } }
      }
      if (best) return best;
    }
    return null;
  }

  /** Find a path in world units. Returns waypoints (excluding start), ending exactly at target if reachable. */
  findPath(sx: number, sz: number, tx: number, tz: number, maxIter = 20000): P[] | null {
    let scx = Math.floor(sx * RES), scz = Math.floor(sz * RES);
    let tcx = Math.floor(tx * RES), tcz = Math.floor(tz * RES);
    const s = this.nearestPassable(scx, scz, 6);
    const t = this.nearestPassable(tcx, tcz, 6);
    if (!s || !t) return null;
    const exactTarget = t[0] === tcx && t[1] === tcz;
    [scx, scz] = s; [tcx, tcz] = t;
    const start = this.idx(scx, scz), goal = this.idx(tcx, tcz);
    if (start === goal) return [exactTarget ? { x: tx, z: tz } : this.center(tcx, tcz)];
    const stamp = ++this.cur;
    if (this.cur > 4e9) { this.cur = 1; this.stamp.fill(0); this.closed.fill(0); }
    const heap = this.heap; heap.n = 0;
    this.g[start] = 0; this.stamp[start] = stamp; this.came[start] = -1;
    const H = (cx: number, cz: number) => {
      const dx = Math.abs(cx - tcx), dz = Math.abs(cz - tcz);
      return (dx + dz + (1.4142 - 2) * Math.min(dx, dz));
    };
    heap.push(start, H(scx, scz));
    let found = false, iter = 0;
    while (heap.n > 0 && iter++ < maxIter) {
      const cur = heap.pop();
      if (this.closed[cur] === stamp) continue;
      this.closed[cur] = stamp;
      if (cur === goal) { found = true; break; }
      const cx = cur % this.w, cz = (cur / this.w) | 0;
      const gc = this.g[cur];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz;
        if (!this.inside(nx, nz)) continue;
        const ni = this.idx(nx, nz);
        if (this.closed[ni] === stamp) continue;
        if (!this.canStep(cx, cz, nx, nz)) continue;
        const step = (dx && dz ? 1.4142 : 1) * (this.cost(ni) + this.cost(cur)) * 0.5;
        const ng = gc + step;
        if (this.stamp[ni] !== stamp || ng < this.g[ni]) {
          this.stamp[ni] = stamp; this.g[ni] = ng; this.came[ni] = cur;
          heap.push(ni, ng + H(nx, nz));
        }
      }
    }
    if (!found) return null;
    const cells: number[] = [];
    for (let c = goal; c !== -1; c = this.came[c]) cells.push(c);
    cells.reverse();
    // smoothing (string pulling)
    const pts: P[] = [];
    let anchor = 0;
    const ax0 = sx, az0 = sz;
    let ax = ax0, az = az0;
    let i = 1;
    while (i < cells.length) {
      // advance as far as LOS holds
      let j = i;
      let maxCost = 0;
      for (let k = anchor; k <= Math.min(cells.length - 1, i); k++) maxCost = Math.max(maxCost, this.cost(cells[k]));
      while (j + 1 < cells.length) {
        const c = cells[j + 1];
        const mc = Math.max(maxCost, this.cost(c));
        const p = this.center(c % this.w, (c / this.w) | 0);
        if (mc > maxCost + 0.01 && this.cost(c) > 1.6) break; // don't cut across costlier terrain
        if (!this.los(ax, az, p.x, p.z, mc + 0.01)) break;
        maxCost = mc;
        j++;
      }
      const c = cells[j];
      const p = this.center(c % this.w, (c / this.w) | 0);
      pts.push(p);
      ax = p.x; az = p.z; anchor = j; i = j + 1;
    }
    if (exactTarget) {
      if (pts.length) pts[pts.length - 1] = { x: tx, z: tz }; else pts.push({ x: tx, z: tz });
    }
    // jitter-free final smoothing: if last-but-one can see target directly, drop intermediate
    return pts;
  }
  center(cx: number, cz: number): P { return { x: (cx + 0.5) / RES, z: (cz + 0.5) / RES }; }

  /** Line of sight in world units between two points through passable cells with cost <= maxCost. */
  los(ax: number, az: number, bx: number, bz: number, maxCost = 99): boolean {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    const steps = Math.ceil(len * RES * 4) + 1;
    let pcx = Math.floor(ax * RES), pcz = Math.floor(az * RES);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      // sample with small lateral clearance (agent radius) to avoid shaving corners
      const x = ax + dx * t, z = az + dz * t;
      const cx = Math.floor(x * RES), cz = Math.floor(z * RES);
      if (cx !== pcx || cz !== pcz) {
        if (!this.canStep(pcx, pcz, cx, cz)) return false;
        if (this.cost(this.idx(cx, cz)) > maxCost) return false;
        pcx = cx; pcz = cz;
      }
    }
    // clearance check: offset lines
    if (len > 0.01) {
      const nx = -dz / len * 0.12, nz = dx / len * 0.12;
      for (const sgn of [1, -1]) {
        const ox = nx * sgn, oz = nz * sgn;
        for (let s = 0; s <= steps; s += 2) {
          const t = s / steps;
          const cx = Math.floor((ax + ox + dx * t) * RES), cz = Math.floor((az + oz + dz * t) * RES);
          if (!this.passableCell(cx, cz)) return false;
        }
      }
    }
    return true;
  }
}
