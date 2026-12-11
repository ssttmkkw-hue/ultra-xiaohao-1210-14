// Static game content definitions: ingredients, products, shops, furniture, roles, customers.

export type ShopType = 'stall' | 'cafe' | 'bakery' | 'restaurant' | 'grocery' | 'florist';
export type Role = 'owner' | 'cashier' | 'chef' | 'waiter' | 'stocker' | 'cleaner' | 'manager';
export type Need = 'food' | 'drink' | 'coffee' | 'bread' | 'grocery' | 'flower' | 'sweet';
export type SupplierId = 'market' | 'farm' | 'premium' | 'express';

export interface IngredientDef {
  id: string;
  name: string;
  cost: number; // base unit cost
  shelf: number; // days before spoiling
  icon: string;
}

export const INGREDIENTS: Record<string, IngredientDef> = {
  fruit: { id: 'fruit', name: '水果', cost: 1.6, shelf: 4, icon: '🍋' },
  rice: { id: 'rice', name: '大米', cost: 1.0, shelf: 20, icon: '🍚' },
  tea: { id: 'tea', name: '茶叶', cost: 0.8, shelf: 30, icon: '🍵' },
  flour: { id: 'flour', name: '面粉', cost: 0.9, shelf: 20, icon: '🌾' },
  egg: { id: 'egg', name: '鸡蛋', cost: 1.2, shelf: 7, icon: '🥚' },
  milk: { id: 'milk', name: '牛奶', cost: 1.4, shelf: 3, icon: '🥛' },
  beans: { id: 'beans', name: '咖啡豆', cost: 2.6, shelf: 25, icon: '☕' },
  veg: { id: 'veg', name: '蔬菜', cost: 1.5, shelf: 3, icon: '🥬' },
  meat: { id: 'meat', name: '牛肉', cost: 4.5, shelf: 2, icon: '🥩' },
  flower: { id: 'flower', name: '鲜花', cost: 3.0, shelf: 2, icon: '🌷' },
  plant: { id: 'plant', name: '盆栽苗', cost: 9.0, shelf: 30, icon: '🪴' },
  snack: { id: 'snack', name: '零食', cost: 2.2, shelf: 30, icon: '🍪' },
  goods: { id: 'goods', name: '日用品', cost: 4.0, shelf: 60, icon: '🧴' },
};

export type Station = 'grill' | 'espresso' | 'oven' | 'stove' | 'bench' | 'none';

export interface ProductDef {
  id: string;
  shop: ShopType;
  name: string;
  icon: string;
  recipe: Record<string, number>;
  ref: number; // market reference price
  prep: number; // game minutes of work at station
  station: Station;
  needs: Need[];
  temp?: 'hot' | 'cold';
  unlock?: string; // unlock id needed
  batch?: number; // production batch size (retail produced)
  consume: number; // minutes the customer spends eating/drinking when dine-in
  shelfDays?: number; // for produced display goods
}

export const PRODUCTS: Record<string, ProductDef> = {
  // Street stall
  lemonade: { id: 'lemonade', shop: 'stall', name: '手打柠檬水', icon: '🍋', recipe: { fruit: 1 }, ref: 7, prep: 4, station: 'grill', needs: ['drink'], temp: 'cold', consume: 14 },
  onigiri: { id: 'onigiri', shop: 'stall', name: '炭烤饭团', icon: '🍙', recipe: { rice: 1 }, ref: 8, prep: 6, station: 'grill', needs: ['food'], consume: 16 },
  gingertea: { id: 'gingertea', shop: 'stall', name: '暖姜红茶', icon: '🍵', recipe: { tea: 1 }, ref: 6, prep: 5, station: 'grill', needs: ['drink'], temp: 'hot', unlock: 'stallTea', consume: 14 },
  // Cafe
  americano: { id: 'americano', shop: 'cafe', name: '美式咖啡', icon: '☕', recipe: { beans: 1 }, ref: 16, prep: 7, station: 'espresso', needs: ['coffee', 'drink'], temp: 'hot', consume: 30 },
  latte: { id: 'latte', shop: 'cafe', name: '拿铁', icon: '🥛', recipe: { beans: 1, milk: 1 }, ref: 22, prep: 10, station: 'espresso', needs: ['coffee', 'drink'], temp: 'hot', consume: 34 },
  icedtea: { id: 'icedtea', shop: 'cafe', name: '冰柠红茶', icon: '🧊', recipe: { tea: 1, fruit: 1 }, ref: 15, prep: 6, station: 'espresso', needs: ['drink'], temp: 'cold', consume: 26 },
  cheesecake: { id: 'cheesecake', shop: 'cafe', name: '芝士蛋糕', icon: '🍰', recipe: { flour: 1, egg: 1, milk: 1 }, ref: 24, prep: 6, station: 'espresso', needs: ['sweet', 'food'], unlock: 'cafeCake', consume: 30 },
  // Bakery
  toast: { id: 'toast', shop: 'bakery', name: '山形吐司', icon: '🍞', recipe: { flour: 2 }, ref: 12, prep: 10, station: 'oven', needs: ['bread', 'food'], batch: 6, consume: 0, shelfDays: 1 },
  croissant: { id: 'croissant', shop: 'bakery', name: '黄油可颂', icon: '🥐', recipe: { flour: 1, milk: 1 }, ref: 11, prep: 12, station: 'oven', needs: ['bread', 'sweet'], batch: 6, consume: 0, shelfDays: 1 },
  creambun: { id: 'creambun', shop: 'bakery', name: '奶油餐包', icon: '🥯', recipe: { flour: 1, egg: 1 }, ref: 9, prep: 10, station: 'oven', needs: ['bread', 'food'], batch: 8, consume: 0, shelfDays: 1 },
  tart: { id: 'tart', shop: 'bakery', name: '鲜果挞', icon: '🥧', recipe: { flour: 1, fruit: 1, egg: 1 }, ref: 19, prep: 14, station: 'oven', needs: ['sweet'], batch: 6, consume: 0, shelfDays: 1, unlock: 'bakeryTart' },
  // Restaurant
  friedrice: { id: 'friedrice', shop: 'restaurant', name: '黄金蛋炒饭', icon: '🍳', recipe: { rice: 1, egg: 1, veg: 1 }, ref: 28, prep: 12, station: 'stove', needs: ['food'], consume: 40 },
  vegsoup: { id: 'vegsoup', shop: 'restaurant', name: '田园蔬菜汤', icon: '🥣', recipe: { veg: 2 }, ref: 22, prep: 10, station: 'stove', needs: ['food'], temp: 'hot', consume: 34 },
  beefstew: { id: 'beefstew', shop: 'restaurant', name: '番茄炖牛腩', icon: '🍲', recipe: { meat: 1, veg: 1 }, ref: 46, prep: 18, station: 'stove', needs: ['food'], temp: 'hot', consume: 46 },
  setmeal: { id: 'setmeal', shop: 'restaurant', name: '主厨套餐', icon: '🍱', recipe: { rice: 1, meat: 1, veg: 1, egg: 1 }, ref: 68, prep: 22, station: 'stove', needs: ['food'], consume: 55, unlock: 'restSet' },
  // Grocery (stocked from storage directly)
  g_snack: { id: 'g_snack', shop: 'grocery', name: '零食', icon: '🍪', recipe: { snack: 1 }, ref: 7, prep: 0, station: 'none', needs: ['grocery', 'sweet'], consume: 0 },
  g_goods: { id: 'g_goods', shop: 'grocery', name: '日用品', icon: '🧴', recipe: { goods: 1 }, ref: 12, prep: 0, station: 'none', needs: ['grocery'], consume: 0 },
  g_fruit: { id: 'g_fruit', shop: 'grocery', name: '时令水果', icon: '🍎', recipe: { fruit: 1 }, ref: 5, prep: 0, station: 'none', needs: ['grocery', 'food'], consume: 0 },
  g_milk: { id: 'g_milk', shop: 'grocery', name: '鲜牛奶', icon: '🥛', recipe: { milk: 1 }, ref: 4, prep: 0, station: 'none', needs: ['grocery', 'drink'], consume: 0 },
  // Florist (arranged at bench)
  posy: { id: 'posy', shop: 'florist', name: '小花束', icon: '💐', recipe: { flower: 2 }, ref: 26, prep: 8, station: 'bench', needs: ['flower'], batch: 3, consume: 0, shelfDays: 2 },
  bouquet: { id: 'bouquet', shop: 'florist', name: '主题花束', icon: '🌹', recipe: { flower: 5 }, ref: 72, prep: 16, station: 'bench', needs: ['flower'], batch: 2, consume: 0, shelfDays: 2 },
  potted: { id: 'potted', shop: 'florist', name: '绿植盆栽', icon: '🪴', recipe: { plant: 1 }, ref: 32, prep: 6, station: 'bench', needs: ['flower', 'grocery'], batch: 3, consume: 0, shelfDays: 20 },
};

export type ServiceMode = 'counter' | 'retail' | 'table';

export interface ShopDef {
  type: ShopType;
  name: string;
  desc: string;
  mode: ServiceMode;
  dineIn: boolean;
  cost: number;
  size: { w: number; d: number };
  minSize: { w: number; d: number };
  maxSize: { w: number; d: number };
  maintenance: number; // per day at level 1
  unlockStage: number;
  roles: Role[];
  palette: { wall: string; trim: string; awning: [string, string]; roof: string; accent: string; sign: string };
  style: 'plaster' | 'brick' | 'timber' | 'wood' | 'stone';
  ingredients: string[];
  produced: boolean; // retail goods made by staff vs stocked
  levelCost: [number, number];
  needs: Need[];
}

export const SHOPS: Record<ShopType, ShopDef> = {
  stall: {
    type: 'stall', name: '街角小摊', desc: '一张木桌、一口小炭炉。从这里开始你的商业故事。', mode: 'counter', dineIn: true, cost: 0,
    size: { w: 2, d: 2 }, minSize: { w: 2, d: 2 }, maxSize: { w: 2, d: 2 }, maintenance: 4, unlockStage: 1,
    roles: ['owner', 'cashier', 'chef'],
    palette: { wall: '#c9a27a', trim: '#7a5236', awning: ['#e8d6b0', '#c8553d'], roof: '#8a5a3c', accent: '#c8553d', sign: '#3d2b20' },
    style: 'wood', ingredients: ['fruit', 'rice', 'tea'], produced: false, levelCost: [260, 900], needs: ['food', 'drink'],
  },
  cafe: {
    type: 'cafe', name: '咖啡馆', desc: '点单—萃取—出杯。安静的座位能让客人久坐，也需要有人收拾杯子。', mode: 'counter', dineIn: true, cost: 820,
    size: { w: 5, d: 5 }, minSize: { w: 5, d: 5 }, maxSize: { w: 7, d: 7 }, maintenance: 22, unlockStage: 1,
    roles: ['cashier', 'chef', 'waiter', 'cleaner', 'manager'],
    palette: { wall: '#e9e1cf', trim: '#2f5d50', awning: ['#2f5d50', '#efe6d2'], roof: '#82948a', accent: '#2f5d50', sign: '#2f5d50' },
    style: 'plaster', ingredients: ['beans', 'milk', 'tea', 'fruit', 'flour', 'egg'], produced: false, levelCost: [1400, 3600], needs: ['coffee', 'drink', 'sweet'],
  },
  bakery: {
    type: 'bakery', name: '面包房', desc: '揉面—烘烤—上架—结账。面包当天不卖完就会变硬。', mode: 'retail', dineIn: false, cost: 1400,
    size: { w: 5, d: 5 }, minSize: { w: 5, d: 5 }, maxSize: { w: 7, d: 7 }, maintenance: 26, unlockStage: 2,
    roles: ['cashier', 'chef', 'stocker', 'cleaner', 'manager'],
    palette: { wall: '#f1dfc0', trim: '#6b3f26', awning: ['#b8442f', '#f6ead6'], roof: '#9a4b32', accent: '#b8442f', sign: '#6b3f26' },
    style: 'timber', ingredients: ['flour', 'milk', 'egg', 'fruit'], produced: true, levelCost: [1600, 4000], needs: ['bread', 'sweet', 'food'],
  },
  restaurant: {
    type: 'restaurant', name: '家常餐馆', desc: '入座—点餐—烹饪—上菜—用餐—结账—清桌。最完整也最考验调度的生意。', mode: 'table', dineIn: true, cost: 2600,
    size: { w: 6, d: 6 }, minSize: { w: 6, d: 6 }, maxSize: { w: 7, d: 7 }, maintenance: 40, unlockStage: 3,
    roles: ['waiter', 'chef', 'cashier', 'cleaner', 'manager'],
    palette: { wall: '#b5583e', trim: '#3a2a22', awning: ['#7a2430', '#e9d8bd'], roof: '#74574b', accent: '#d9a441', sign: '#7a2430' },
    style: 'brick', ingredients: ['rice', 'egg', 'veg', 'meat'], produced: false, levelCost: [2400, 5200], needs: ['food'],
  },
  grocery: {
    type: 'grocery', name: '街坊杂货铺', desc: '进货—补货—挑选—结账。薄利多销，靠的是周转和补货速度。', mode: 'retail', dineIn: false, cost: 1500,
    size: { w: 5, d: 5 }, minSize: { w: 5, d: 5 }, maxSize: { w: 7, d: 7 }, maintenance: 20, unlockStage: 3,
    roles: ['cashier', 'stocker', 'cleaner', 'manager'],
    palette: { wall: '#dfe7ec', trim: '#2c4f7c', awning: ['#2c4f7c', '#f3efe3'], roof: '#5f83a3', accent: '#e0a43a', sign: '#2c4f7c' },
    style: 'wood', ingredients: ['snack', 'goods', 'fruit', 'milk'], produced: false, levelCost: [1400, 3600], needs: ['grocery'],
  },
  florist: {
    type: 'florist', name: '花与绿', desc: '进花—扎束—陈列—包装。鲜花只能放两天，高端客人愿意为好花买单。', mode: 'retail', dineIn: false, cost: 1500,
    size: { w: 5, d: 5 }, minSize: { w: 5, d: 5 }, maxSize: { w: 7, d: 7 }, maintenance: 22, unlockStage: 4,
    roles: ['cashier', 'chef', 'stocker', 'cleaner', 'manager'],
    palette: { wall: '#e8d4dc', trim: '#5c6e4a', awning: ['#c77a95', '#f7ecef'], roof: '#94798b', accent: '#5c6e4a', sign: '#5c6e4a' },
    style: 'plaster', ingredients: ['flower', 'plant'], produced: true, levelCost: [1500, 3800], needs: ['flower'],
  },
};

export const ROLE_NAMES: Record<Role, string> = {
  owner: '店主', cashier: '收银员', chef: '制作员', waiter: '服务员', stocker: '补货员', cleaner: '清洁员', manager: '店长',
};
export const CHEF_TITLE: Record<ShopType, string> = {
  stall: '摊主', cafe: '咖啡师', bakery: '烘焙师', restaurant: '厨师', grocery: '理货员', florist: '花艺师',
};

// ---------- Furniture ----------
export type SpotKind = 'cust' | 'staff' | 'seat' | 'serve';
export interface SpotDef { kind: SpotKind; x: number; z: number; face: number } // face: 0=+z,1=+x,2=-z,3=-x (direction the agent looks)
export type FurnRole = 'counter' | 'station' | 'display' | 'storage' | 'table' | 'decor' | 'sink' | 'pass';

export interface FurnDef {
  id: string;
  name: string;
  cost: number;
  fw: number; fd: number; // footprint in nav cells
  blocked: [number, number][] | 'all';
  spots: SpotDef[];
  role: FurnRole;
  station?: Station;
  capacity?: number;
  appeal: number;
  shops: ShopType[] | 'all';
  tierCost?: number; // upgrade cost for station tier 2
  desc: string;
}

export const FURN: Record<string, FurnDef> = {
  cart: { id: 'cart', name: '木推车', cost: 0, fw: 4, fd: 2, blocked: 'all', role: 'counter', station: 'grill', appeal: 2, shops: ['stall'], tierCost: 380,
    spots: [{ kind: 'staff', x: 2, z: -0.5, face: 0 }, { kind: 'cust', x: 2, z: 2.6, face: 2 }, { kind: 'serve', x: 3.6, z: 2.6, face: 2 }],
    desc: '小摊的全部家当：炭炉、砧板和钱箱。升级炭炉可加快出餐。' },
  counter: { id: 'counter', name: '收银柜台', cost: 160, fw: 4, fd: 2, blocked: 'all', role: 'counter', appeal: 1, shops: 'all',
    spots: [{ kind: 'staff', x: 1.5, z: -0.5, face: 0 }, { kind: 'cust', x: 1.5, z: 2.5, face: 2 }, { kind: 'serve', x: 3.4, z: 2.5, face: 2 }],
    desc: '点单与结账。位置决定排队路线。' },
  espresso: { id: 'espresso', name: '咖啡机工作台', cost: 260, fw: 3, fd: 1, blocked: 'all', role: 'station', station: 'espresso', appeal: 2, shops: ['cafe'], tierCost: 520,
    spots: [{ kind: 'staff', x: 1.5, z: 1.5, face: 2 }], desc: '萃取咖啡、调制饮品。升级后出杯更快。' },
  oven: { id: 'oven', name: '石窑烤炉', cost: 320, fw: 2, fd: 2, blocked: 'all', role: 'station', station: 'oven', appeal: 2, shops: ['bakery'], tierCost: 640,
    spots: [{ kind: 'staff', x: 1, z: 2.5, face: 2 }], desc: '一炉一批。升级后单炉产量更高。' },
  kneader: { id: 'kneader', name: '揉面台', cost: 120, fw: 2, fd: 1, blocked: 'all', role: 'station', station: 'bench', appeal: 1, shops: ['bakery', 'florist'], tierCost: 300,
    spots: [{ kind: 'staff', x: 1, z: 1.5, face: 2 }], desc: '揉面、整形或扎花束的工作台。' },
  stove: { id: 'stove', name: '炉灶', cost: 300, fw: 3, fd: 1, blocked: 'all', role: 'station', station: 'stove', appeal: 1, shops: ['restaurant'], tierCost: 620,
    spots: [{ kind: 'staff', x: 1.5, z: 1.5, face: 2 }], desc: '一口锅一道菜。多一个炉灶可以多一位厨师同时开火。' },
  pass: { id: 'pass', name: '出餐台', cost: 120, fw: 3, fd: 1, blocked: 'all', role: 'pass', appeal: 0, shops: ['restaurant'],
    spots: [{ kind: 'staff', x: 1.5, z: -0.5, face: 0 }, { kind: 'serve', x: 1.5, z: 1.5, face: 2 }], desc: '厨师放菜、服务员取菜。离餐桌越近越好。' },
  display: { id: 'display', name: '玻璃展示柜', cost: 200, fw: 3, fd: 1, blocked: 'all', role: 'display', capacity: 14, appeal: 3, shops: ['bakery', 'cafe'],
    spots: [{ kind: 'cust', x: 1.5, z: 1.5, face: 2 }], desc: '陈列商品，客人自选。' },
  shelf: { id: 'shelf', name: '木质货架', cost: 140, fw: 3, fd: 1, blocked: 'all', role: 'display', capacity: 18, appeal: 1, shops: ['grocery'],
    spots: [{ kind: 'cust', x: 1.5, z: 1.5, face: 2 }], desc: '陈列货品，客人自选。' },
  fridge: { id: 'fridge', name: '冷藏柜', cost: 260, fw: 2, fd: 1, blocked: 'all', role: 'display', capacity: 14, appeal: 1, shops: ['grocery'],
    spots: [{ kind: 'cust', x: 1, z: 1.5, face: 2 }], desc: '冷藏饮品与鲜奶。' },
  flowerstand: { id: 'flowerstand', name: '阶梯花架', cost: 160, fw: 3, fd: 1, blocked: 'all', role: 'display', capacity: 10, appeal: 4, shops: ['florist'],
    spots: [{ kind: 'cust', x: 1.5, z: 1.5, face: 2 }], desc: '陈列花束与盆栽。' },
  storage: { id: 'storage', name: '储物架', cost: 120, fw: 2, fd: 2, blocked: 'all', role: 'storage', capacity: 60, appeal: 0, shops: 'all',
    spots: [{ kind: 'staff', x: 1, z: 2.5, face: 2 }], desc: '原料与货品存放处，决定库存上限。' },
  sink: { id: 'sink', name: '洗碗池', cost: 110, fw: 2, fd: 1, blocked: 'all', role: 'sink', appeal: 0, shops: ['cafe', 'restaurant'],
    spots: [{ kind: 'staff', x: 1, z: 1.5, face: 2 }], desc: '收回的餐具在这里清洗。' },
  table2: { id: 'table2', name: '双人桌', cost: 90, fw: 3, fd: 1, blocked: [[1, 0]], role: 'table', appeal: 1, shops: ['cafe', 'restaurant', 'bakery'],
    spots: [{ kind: 'seat', x: 0.5, z: 0.5, face: 1 }, { kind: 'seat', x: 2.5, z: 0.5, face: 3 }, { kind: 'serve', x: 1.5, z: 1.5, face: 2 }],
    desc: '两个座位。' },
  table4: { id: 'table4', name: '四人圆桌', cost: 170, fw: 3, fd: 3, blocked: [[1, 1]], role: 'table', appeal: 2, shops: ['cafe', 'restaurant'],
    spots: [{ kind: 'seat', x: 1.5, z: 0.5, face: 0 }, { kind: 'seat', x: 2.5, z: 1.5, face: 3 }, { kind: 'seat', x: 1.5, z: 2.5, face: 2 }, { kind: 'seat', x: 0.5, z: 1.5, face: 1 }, { kind: 'serve', x: 0.5, z: 2.5, face: 2 }],
    desc: '四个座位，适合结伴的客人。' },
  plant: { id: 'plant', name: '室内绿植', cost: 40, fw: 1, fd: 1, blocked: 'all', role: 'decor', appeal: 3, shops: 'all', spots: [], desc: '提升店内环境。' },
  lamp: { id: 'lamp', name: '落地灯', cost: 60, fw: 1, fd: 1, blocked: 'all', role: 'decor', appeal: 3, shops: 'all', spots: [], desc: '温暖的灯光，夜晚更吸引客人。' },
  rug: { id: 'rug', name: '编织地毯', cost: 50, fw: 2, fd: 2, blocked: [], role: 'decor', appeal: 2, shops: 'all', spots: [], desc: '柔软的地毯，提升店内环境。' },
};

// ---------- Outdoor props (public facilities & decoration) ----------
export interface PropDef {
  id: string;
  name: string;
  cost: number;
  fw: number; fd: number;
  blocked: [number, number][] | 'all';
  seats?: SpotDef[];
  appeal: number;
  comfort: number; // contributes to street comfort
  radius: number; // effect radius (units)
  desc: string;
  unlockStage: number;
  shelter?: boolean;
  bin?: boolean;
}

export const PROPS: Record<string, PropDef> = {
  bench: { id: 'bench', name: '木长椅', cost: 60, fw: 3, fd: 1, blocked: 'all', seats: [{ kind: 'seat', x: 0.8, z: 1.2, face: 0 }, { kind: 'seat', x: 2.2, z: 1.2, face: 0 }], appeal: 1, comfort: 4, radius: 5, desc: '行人可以歇脚、吃外带食物。', unlockStage: 1 },
  lamp: { id: 'lamp', name: '铸铁路灯', cost: 80, fw: 1, fd: 1, blocked: 'all', appeal: 2, comfort: 2, radius: 4, desc: '夜晚照亮街道，延长夜间客流。', unlockStage: 1 },
  planter: { id: 'planter', name: '花箱', cost: 40, fw: 2, fd: 1, blocked: 'all', appeal: 3, comfort: 1, radius: 4, desc: '小小花箱，让街道更好看。', unlockStage: 1 },
  bin: { id: 'bin', name: '垃圾桶', cost: 30, fw: 1, fd: 1, blocked: 'all', appeal: 0, comfort: 1, radius: 6, desc: '减少街道垃圾。', unlockStage: 1, bin: true },
  tree: { id: 'tree', name: '行道树', cost: 90, fw: 2, fd: 2, blocked: [[0, 0], [1, 1], [0, 1], [1, 0]], appeal: 4, comfort: 3, radius: 5, desc: '绿荫和鸟鸣。', unlockStage: 1 },
  parasol: { id: 'parasol', name: '遮阳伞桌', cost: 150, fw: 3, fd: 3, blocked: [[1, 1]], seats: [{ kind: 'seat', x: 1.5, z: 0.5, face: 0 }, { kind: 'seat', x: 1.5, z: 2.5, face: 2 }, { kind: 'seat', x: 0.5, z: 1.5, face: 1 }, { kind: 'seat', x: 2.5, z: 1.5, face: 3 }], appeal: 3, comfort: 6, radius: 5, shelter: true, desc: '户外座位，雨天还能避雨。', unlockStage: 2 },
  flowerbed: { id: 'flowerbed', name: '花坛', cost: 120, fw: 3, fd: 3, blocked: 'all', appeal: 7, comfort: 2, radius: 6, desc: '大片花坛，显著提升街区环境。', unlockStage: 3 },
  fountain: { id: 'fountain', name: '石砌喷泉', cost: 900, fw: 5, fd: 5, blocked: [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3], [2, 3], [3, 3]], seats: [{ kind: 'seat', x: 2.5, z: 0.6, face: 2 }, { kind: 'seat', x: 2.5, z: 4.4, face: 0 }, { kind: 'seat', x: 0.6, z: 2.5, face: 3 }, { kind: 'seat', x: 4.4, z: 2.5, face: 1 }], appeal: 18, comfort: 10, radius: 9, desc: '商业街的地标，吸引大量游客。', unlockStage: 5 },
  stringlights: { id: 'stringlights', name: '串灯杆', cost: 110, fw: 1, fd: 1, blocked: 'all', appeal: 4, comfort: 2, radius: 5, desc: '夜晚的灯串让人愿意多逛一会儿。', unlockStage: 3 },
  bikerack: { id: 'bikerack', name: '单车架', cost: 70, fw: 2, fd: 1, blocked: 'all', appeal: 1, comfort: 2, radius: 5, desc: '方便骑车来的客人。', unlockStage: 2 },
  musician: { id: 'musician', name: '街头艺人台', cost: 400, fw: 2, fd: 2, blocked: 'all', appeal: 8, comfort: 6, radius: 8, desc: '每天傍晚有人演奏，吸引行人驻足。', unlockStage: 4 },
};

// ---------- Customers ----------
export type Archetype = 'thrifty' | 'gourmet' | 'office' | 'leisure' | 'impulse' | 'trendy' | 'picky' | 'student';
export interface ArchetypeDef {
  id: Archetype;
  name: string;
  budget: [number, number];
  priceSens: number; // 0..1
  qualityDemand: number; // 0..1
  ambience: number; // how much they care about appeal/cleanliness
  patience: number; // minutes they are willing to wait in total
  impulse: number; // chance to buy one more
  novelty: number;
  dineIn: number; // probability to sit if possible
  icon: string;
}
export const ARCHETYPES: Record<Archetype, ArchetypeDef> = {
  thrifty: { id: 'thrifty', name: '精打细算', budget: [10, 30], priceSens: 0.95, qualityDemand: 0.2, ambience: 0.2, patience: 40, impulse: 0.05, novelty: 0.1, dineIn: 0.4, icon: '🪙' },
  gourmet: { id: 'gourmet', name: '品质控', budget: [50, 140], priceSens: 0.2, qualityDemand: 0.95, ambience: 0.6, patience: 34, impulse: 0.25, novelty: 0.4, dineIn: 0.7, icon: '🎩' },
  office: { id: 'office', name: '赶时间的上班族', budget: [25, 60], priceSens: 0.5, qualityDemand: 0.5, ambience: 0.3, patience: 16, impulse: 0.1, novelty: 0.2, dineIn: 0.2, icon: '💼' },
  leisure: { id: 'leisure', name: '悠闲散步客', budget: [25, 70], priceSens: 0.5, qualityDemand: 0.5, ambience: 0.7, patience: 48, impulse: 0.3, novelty: 0.3, dineIn: 0.9, icon: '🌿' },
  impulse: { id: 'impulse', name: '冲动消费者', budget: [30, 80], priceSens: 0.4, qualityDemand: 0.4, ambience: 0.4, patience: 28, impulse: 0.6, novelty: 0.5, dineIn: 0.5, icon: '🛍️' },
  trendy: { id: 'trendy', name: '尝鲜达人', budget: [30, 80], priceSens: 0.35, qualityDemand: 0.6, ambience: 0.6, patience: 30, impulse: 0.35, novelty: 0.95, dineIn: 0.6, icon: '📸' },
  picky: { id: 'picky', name: '环境挑剔者', budget: [35, 90], priceSens: 0.45, qualityDemand: 0.7, ambience: 0.95, patience: 26, impulse: 0.15, novelty: 0.3, dineIn: 0.8, icon: '🧐' },
  student: { id: 'student', name: '放学的学生', budget: [8, 26], priceSens: 0.8, qualityDemand: 0.3, ambience: 0.4, patience: 30, impulse: 0.4, novelty: 0.6, dineIn: 0.5, icon: '🎒' },
};

export interface SupplierDef { id: SupplierId; name: string; costMul: number; quality: number; reliability: number; desc: string; unlockStage: number }
export const SUPPLIERS: Record<SupplierId, SupplierDef> = {
  market: { id: 'market', name: '早市批发', costMul: 1.0, quality: 2, reliability: 0.85, desc: '便宜但品质一般，偶尔缺斤少两。次日清晨送达。', unlockStage: 1 },
  farm: { id: 'farm', name: '农场直供', costMul: 1.45, quality: 4, reliability: 0.96, desc: '新鲜可靠，品质更好。次日清晨送达。', unlockStage: 2 },
  premium: { id: 'premium', name: '精选供应商', costMul: 2.1, quality: 5, reliability: 1.0, desc: '顶级原料，适合高端路线。次日清晨送达。', unlockStage: 4 },
  express: { id: 'express', name: '加急跑腿', costMul: 1.7, quality: 2, reliability: 1.0, desc: '一小时内由跑腿送到，应急用。', unlockStage: 1 },
};

// ---------- Business strategy routes ----------
export type Strategy = 'none' | 'premium' | 'mass' | 'themed' | 'diverse';
export const STRATEGIES: Record<Strategy, { name: string; desc: string; pros: string; cons: string }> = {
  none: { name: '未定位', desc: '', pros: '', cons: '' },
  premium: { name: '精品路线', desc: '高品质、高价格、精致环境。', pros: '品质控与挑剔客人大幅增加，价格容忍度+30%', cons: '客流减少，满意度对声望的影响加倍' },
  mass: { name: '薄利多销', desc: '低价格、高客流、高周转。', pros: '客流+45%，精打细算与学生顾客增加', cons: '价格容忍度-20%，排队与补货压力大' },
  themed: { name: '特色主题', desc: '主题活动与网红商品吸引特定客群。', pros: '节日/网红事件频率翻倍，尝鲜达人增加', cons: '日常客流-10%，需要持续推出活动' },
  diverse: { name: '多元社区', desc: '餐饮、零售、服务相互带动。', pros: '每多一种店铺类型，客流+8%，顾客会连续光顾多家店', cons: '每家店维护费+15%' },
};

export const NAMES_FAMILY = ['林', '陈', '王', '张', '李', '周', '吴', '赵', '孙', '徐', '何', '高', '罗', '叶', '苏', '沈', '唐', '许', '程', '范', '温', '白', '安', '夏'];
export const NAMES_GIVEN = ['小雨', '阿杰', '晓梅', '一鸣', '安安', '子墨', '思远', '佳怡', '大壮', '可可', '乐乐', '明轩', '雨桐', '浩然', '欣怡', '若溪', '星河', '小满', '知秋', '青禾', '南风', '朵朵', '天朗', '暖暖', '书言', '木木'];

export type Trait = 'diligent' | 'chatty' | 'clumsy' | 'perfectionist' | 'cheerful' | 'hasty' | 'steady';
export const TRAITS: Record<Trait, { name: string; desc: string }> = {
  diligent: { name: '勤快', desc: '体力消耗-30%' },
  chatty: { name: '健谈', desc: '服务态度好，但点单略慢' },
  clumsy: { name: '冒失', desc: '偶尔打翻东西，但动作快' },
  perfectionist: { name: '完美主义', desc: '出品品质+1，但更慢' },
  cheerful: { name: '乐天派', desc: '顾客满意度+5' },
  hasty: { name: '急性子', desc: '动作快20%，态度一般' },
  steady: { name: '稳重', desc: '各方面均衡，不易出错' },
};

// ---------- Research / unlocks ----------
export interface UnlockDef { id: string; name: string; desc: string; cost: number; stage: number; shop?: ShopType; product?: string; icon: string }
export const UNLOCKS: UnlockDef[] = [
  { id: 'cafeCake', name: '芝士蛋糕配方', desc: '咖啡馆可以出售芝士蛋糕：客单价更高，但要备面粉、鸡蛋和牛奶，也更占制作时间。', cost: 520, stage: 2, shop: 'cafe', product: 'cheesecake', icon: '🍰' },
  { id: 'bakeryTart', name: '鲜果挞配方', desc: '面包房可以烤鲜果挞：利润高、吸引尝鲜客，但水果两天就坏。', cost: 760, stage: 3, shop: 'bakery', product: 'tart', icon: '🥧' },
  { id: 'restSet', name: '主厨套餐', desc: '餐馆推出高价套餐：吸引品质控，但一份要占炉灶很久，高峰期容易压单。', cost: 1100, stage: 4, shop: 'restaurant', product: 'setmeal', icon: '🍱' },
  { id: 'memberCard', name: '会员集点卡', desc: '满意的客人更容易成为回头客（回头客概率×1.6），但每单让利 3%。', cost: 600, stage: 3, icon: '🎫' },
  { id: 'nightMarket', name: '夜市许可', desc: '晚上 20 点后客流衰减更慢，适合有灯光与座位的街道；夜间维护费+20%。', cost: 900, stage: 4, icon: '🏮' },
];
export const PROMOS: Record<string, { name: string; desc: string; cost: number; hours: number; icon: string }> = {
  flyer: { name: '派发传单', desc: '一天内路人更愿意进店（吸引力×1.35）。', cost: 60, hours: 24, icon: '📜' },
  discount: { name: '限时八折', desc: '一天内全场八折：更多人买得起，但每单利润变薄。', cost: 0, hours: 24, icon: '🏷️' },
  tasting: { name: '免费试吃', desc: '花一点原料钱换口碑：一天内新客满意度+6，回头客概率提高。', cost: 45, hours: 24, icon: '🥄' },
};
