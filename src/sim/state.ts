import type { Archetype, Need, Role, Trait, Strategy, ShopType } from './defs';
import type { P } from './nav';

export type Anim = 'idle' | 'walk' | 'sit' | 'eat' | 'browse' | 'work' | 'cook' | 'pay' | 'happy' | 'angry' | 'wait' | 'talk' | 'sweep' | 'rest' | 'wave';

export interface Look {
  skin: number; top: number; bottom: number; hair: number; accent: number; // colors (hex ints)
  hairStyle: number; // 0..4
  dress: boolean;
  hat: number; // 0 none, 1 cap, 2 beret, 3 chef, 4 bun-bandana
  height: number; // scale
  bag: boolean;
}

export interface AgentBase {
  id: number;
  kind: 'customer' | 'staff' | 'courier';
  name: string;
  x: number; z: number; heading: number;
  path: P[]; pathI: number; dest: P | null; destFace: number | null;
  speed: number;
  anim: Anim; animT: number; // animT = time since anim start (game minutes)
  carry: string | null;
  umbrella: boolean;
  look: Look;
  bubble: { icon: string; until: number } | null;
  stuck: number; lastProgress: number;
  visible: boolean;
  seatKey: string | null; // reservation key for seats
  phase: number; // random animation phase
}

export interface BasketItem { pid: string; price: number; q: number }

export interface Customer extends AgentBase {
  kind: 'customer';
  arch: Archetype;
  budget: number; spent: number;
  needs: Partial<Record<Need, number>>;
  patience: number; // minutes total willingness to wait
  waited: number;
  mood: number; // 0..100 live mood
  state: string; stateT: number;
  shop: number; // current shop id (0 none)
  considered: number[];
  visitedShops: number;
  exitGate: number;
  leader: number; members: number[];
  basket: BasketItem[];
  order: BasketItem | null;
  seat: { kind: 'f' | 'p'; b: number; f: number; s: number } | null; // furniture seat or prop seat
  consumeUntil: number;
  regular: number; // regular id or 0
  special: '' | 'critic' | 'tour' | 'party';
  partyId: number;
  satAdj: number; // accumulated satisfaction adjustments
  lostReason: string;
  dineIn: boolean;
  nextThink: number;
  litter: boolean;
  sheltering: boolean;
  wantsRest: boolean;
}

export interface Staff extends AgentBase {
  kind: 'staff';
  role: Role;
  shop: number;
  speedS: number; // 0.8..1.3
  skill: number; // 1..5
  attitude: number; // 1..5
  stamina: number; // 0..100
  exp: number;
  wage: number; // per 10h day
  trait: Trait;
  hiredDay: number;
  absentDay: number;
  onDuty: boolean;
  state: 'off' | 'arriving' | 'idle' | 'working' | 'break' | 'leaving';
  task: number; // task id
  steps: Step[];
  stepT: number;
  served: number;
  isOwner: boolean;
}

export type Step =
  | { k: 'go'; p: P; face?: number }
  | { k: 'work'; t: number; anim: Anim; fx?: string; furn?: number }
  | { k: 'do'; fn: () => boolean };

export type TaskType = 'counter' | 'prep' | 'produce' | 'unload' | 'restock' | 'takeOrder' | 'serve' | 'bill' | 'clean' | 'mop' | 'sweep' | 'repair';

export interface Task {
  id: number; shop: number; type: TaskType; roles: Role[]; prio: number; claimed: number; created: number;
  cust?: number; order?: number; f?: number; pid?: string; qty?: number; table?: number; x?: number; z?: number;
}

export interface Litter { id: number; x: number; z: number; t: number }

export interface Regular { id: number; name: string; arch: Archetype; look: Look; fav: number; loyalty: number; visits: number; lastDay: number }

export interface Review { day: number; time: number; shop: number; name: string; stars: number; text: string; arch: Archetype }

export interface GameEvent {
  id: number; kind: string; title: string; desc: string; icon: string;
  start: number; until: number;
  choices?: { label: string; desc: string; cost?: number }[];
  chosen?: number;
  data: Record<string, any>;
  focus?: P;
  resolved?: boolean;
}

export interface Truck { id: number; x: number; z: number; stops: { shop: number; items: Record<string, number>; q: Record<string, number> }[]; stopI: number; state: 'drive' | 'unload' | 'leave'; courier: number; speed: number; dir: number; color: number; kind: 'truck' | 'car' | 'bike' }

export interface Hint { id: string; text: string; done: boolean }

export interface FxEvent { kind: string; x: number; z: number; text?: string; value?: number; shop?: number }

export interface DayReport {
  day: number; rev: number; cogs: number; purchase: number; wages: number; maint: number; waste: number; other: number;
  served: number; lost: number; sat: number; rep: number; visitors: number; cash: number;
}

export interface SpecialOrder {
  id: number; shop: number; title: string; desc: string; guests: number; items: Record<string, number>;
  due: number; reward: number; state: 'offer' | 'accepted' | 'arrived' | 'done' | 'failed' | 'declined'; source: 'local' | 'ai';
  customer?: string;
}

export interface Unlocks { [id: string]: boolean }

export interface WorldMods { demand: Record<string, number>; spawnMul: number; costMul: Record<string, number>; blockedRoad: { x0: number; x1: number } | null }

export type { Strategy, ShopType };
