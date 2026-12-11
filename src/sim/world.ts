// Map layout, tiles, land parcels.
import { RES } from './nav';

export const W = 40; // world width in units
export const D = 30; // world depth in units

export const T = {
  Grass: 0, Sidewalk: 1, Road: 2, Plaza: 3, Water: 4, Bridge: 5, Crosswalk: 6, Garden: 7, Path: 8, Dirt: 9,
} as const;
export type Tile = (typeof T)[keyof typeof T];

// Base nav cost per tile (0 = impassable)
export const TILE_COST: Record<number, number> = {
  0: 2.6, 1: 1, 2: 7, 3: 1, 4: 0, 5: 1, 6: 1.15, 7: 0, 8: 1, 9: 1.3,
};

export const ROW = {
  backEnd: 3, northLotStart: 3, northLotEnd: 10, swN0: 10, swN1: 12, road0: 12, road1: 15, swS0: 15, swS1: 17,
  southLotStart: 17, southLotEnd: 24, prom0: 24, prom1: 25, water0: 25, water1: 27, farPath: 28,
};
export const CROSS_X0 = 19, CROSS_X1 = 21;
export const BRIDGE_X0 = 19, BRIDGE_X1 = 21;

export interface Parcel {
  id: string; name: string;
  x0: number; z0: number; x1: number; z1: number; // units, [x0,x1) x [z0,z1)
  price: number; stage: number; owned: boolean; facing: number; // door face toward street
}

export function makeParcels(): Parcel[] {
  const ps: Parcel[] = [];
  const nx = [2, 9, 16, 23, 30];
  const nPrice = [1100, 800, 700, 800, 1200];
  const nStage = [4, 3, 2, 3, 5];
  nx.forEach((x, i) => ps.push({ id: 'N' + (i + 1), name: '北侧' + (i + 1) + '号地块', x0: x, z0: ROW.northLotStart, x1: x + 7, z1: ROW.northLotEnd, price: nPrice[i], stage: nStage[i], owned: false, facing: 0 }));
  const sDefs: [string, number, number, number][] = [['S1', 2, 1000, 4], ['S2', 9, 240, 1], ['S3', 24, 550, 2], ['S4', 31, 1100, 4]];
  for (const [id, x, price, stage] of sDefs) ps.push({ id, name: '南侧' + id.slice(1) + '号地块', x0: x, z0: ROW.southLotStart, x1: x + 7, z1: ROW.southLotEnd, price, stage, owned: false, facing: 2 });
  ps.push({ id: 'PLAZA', name: '街心广场', x0: 16, z0: ROW.southLotStart, x1: 24, z1: ROW.southLotEnd, price: 0, stage: 1, owned: true, facing: 2 });
  return ps;
}

export function makeTiles(): Uint8Array {
  const t = new Uint8Array(W * D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    let v: number = T.Grass;
    if (z < ROW.backEnd) v = T.Garden;
    else if (z >= ROW.swN0 && z < ROW.swN1) v = T.Sidewalk;
    else if (z >= ROW.road0 && z < ROW.road1) v = (x >= CROSS_X0 && x < CROSS_X1) ? T.Crosswalk : T.Road;
    else if (z >= ROW.swS0 && z < ROW.swS1) v = T.Sidewalk;
    else if (z >= ROW.prom0 && z < ROW.prom1) v = T.Sidewalk;
    else if (z >= ROW.water0 && z < ROW.water1) v = (x >= BRIDGE_X0 && x < BRIDGE_X1) ? T.Bridge : T.Water;
    else if (z === ROW.farPath) v = T.Sidewalk;
    else if (z === ROW.water1 && x >= BRIDGE_X0 && x < BRIDGE_X1) v = T.Sidewalk;
    else if (z >= ROW.southLotStart && z < ROW.southLotEnd && x >= 16 && x < 24) v = T.Dirt;
    t[z * W + x] = v;
  }
  return t;
}

/** Exits/entrances for pedestrians (world units). */
export const GATES = [
  { x: 0.3, z: 11, w: 1.6 },
  { x: W - 0.3, z: 11, w: 1.6 },
  { x: 0.3, z: 16, w: 1.6 },
  { x: W - 0.3, z: 16, w: 1.6 },
  { x: 0.3, z: 24.5, w: 0.8 },
  { x: W - 0.3, z: 24.5, w: 0.8 },
  { x: 0.3, z: 28.5, w: 0.8 },
  { x: W - 0.3, z: 28.5, w: 0.8 },
];

export const NAV_W = W * RES;
export const NAV_H = D * RES;
