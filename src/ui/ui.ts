// DOM overlay: HUD, toolbar, panels, inspector, event cards, toasts, build tools.
import * as THREE from 'three';
import type { Game } from '../sim/game';
import { STAGE_NAMES, roleName, propCenter } from '../sim/game';
import type { View, Pick } from '../render/view';
import { SHOPS, PRODUCTS, INGREDIENTS, FURN, PROPS, SUPPLIERS, ARCHETYPES, TRAITS, STRATEGIES, UNLOCKS, PROMOS, ROLE_NAMES, type ShopType, type Role, type Strategy, type SupplierId } from '../sim/defs';
import { WEATHER_NAMES, WEATHER_ICONS, SEASON_NAMES, chooseEvent, respondOrder } from '../sim/events';
import type { Building, Furniture } from '../sim/building';
import { bFoot, worldToB, invCount, invTotal, storageCap, canMake, fdef, bToWorld } from '../sim/building';
import type { Customer, Staff, AgentBase } from '../sim/state';
import { RES } from '../sim/nav';
import { W, D } from '../sim/world';
import { parcelSpot } from '../sim/autoplay';
import { serialize, deserialize, saveLocal, clearLocal } from '../sim/save';
import { buildFurniture } from '../render/furniture';
import { buildProp } from '../render/props';
import { Audio } from '../audio/audio';
import { AIDirector } from '../ai/ai';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (n: number) => (n < 0 ? '-' : '') + '¥' + Math.abs(Math.round(n)).toLocaleString('zh-CN');
const pct = (n: number) => Math.round(n) + '';
const fmtTime = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const LOST_NAMES: Record<string, string> = { queue: '排队太长', soldout: '卖完了/缺原料', need: '没有想要的', price: '嫌贵', wait: '等太久', closed: '没开门' };
const STATE_NAMES: Record<string, string> = {
  stroll: '在街上闲逛', follow: '跟着同伴', toShop: '正走向店铺', queue: '在排队', atCounter: '在柜台点单', waitPickup: '等待取餐', collect: '取餐中',
  toSeat: '找位子坐下', consume: '享用中', toDisplay: '走向货架', browsing: '挑选商品', tableWait: '等待入座', toTable: '被领到座位', atTable: '入座了',
  menu: '看菜单', wantOrder: '招手要点菜', waitFood: '等上菜', eating: '用餐中', wantBill: '等着结账', rest: '坐着歇脚', toRest: '找地方歇脚',
  toShelter: '跑去避雨', shelter: '在避雨', served: '心满意足', leave: '准备离开',
};
const STAFF_STATE: Record<string, string> = { off: '下班', arriving: '正在上班路上', idle: '空闲待命', working: '工作中', break: '休息中', leaving: '下班回家' };
const TASK_NAMES: Record<string, string> = { counter: '收银点单', prep: '制作', produce: '生产上架', unload: '出炉', restock: '补货', takeOrder: '点菜', serve: '上菜', bill: '结账', clean: '收拾桌子', mop: '拖地', sweep: '扫街', repair: '维修' };
const SHOP_ICON: Record<ShopType, string> = { stall: '🍋', cafe: '☕', bakery: '🥐', restaurant: '🍲', grocery: '🧺', florist: '💐' };
const FURN_ICON: Record<string, string> = { counter: '🧾', espresso: '☕', oven: '🔥', kneader: '🥖', stove: '🍳', pass: '🛎️', display: '🧁', shelf: '🗄️', fridge: '🧊', flowerstand: '💐', storage: '📦', sink: '🚰', table2: '🪑', table4: '🍽️', plant: '🪴', lamp: '💡', rug: '🧶', cart: '🛒' };
const PROP_ICON: Record<string, string> = { bench: '🪑', lamp: '🏮', planter: '🌷', bin: '🗑️', tree: '🌳', parasol: '⛱️', flowerbed: '🌺', fountain: '⛲', stringlights: '✨', bikerack: '🚲', musician: '🎻' };

type Tool =
  | { k: 'shop'; type: ShopType; rot: number }
  | { k: 'moveShop'; id: number; rot: number }
  | { k: 'furn'; shop: number; def: string; rot: number }
  | { k: 'moveFurn'; shop: number; fid: number; rot: number }
  | { k: 'prop'; def: string; rot: number }
  | { k: 'moveProp'; id: number; rot: number }
  | { k: 'pave'; on: boolean };

export class UI {
  root = document.getElementById('ui')!;
  private el: Record<string, HTMLElement> = {};
  panel: string | null = null;
  tab: Record<string, string> = { shop: 'overview', build: 'shops', staff: 'team', dev: 'goals' };
  private lastToast = 0;
  private refreshAcc = 0;
  private holdPanel = false;
  tool: Tool | null = null;
  private ghost: THREE.Object3D | null = null;
  private ghostKey = '';
  private hoverPt: THREE.Vector3 | null = null;
  private lastCash = 0;
  private eventShown = 0;
  private autosaveAcc = 0;
  private labelEls = new Map<number, HTMLElement>();
  private reportShownDay = 0;
  private paintDrag = false;
  audio: Audio;
  ai: AIDirector;
  private introOpen = false;

  constructor(public game: Game, public view: View, public quality: number) {
    this.audio = new Audio();
    this.ai = new AIDirector(game);
    this.build();
    this.view.rig.onTap = (x, y, b) => this.onTap(x, y, b);
    this.view.rig.onHover = (x, y) => this.onHover(x, y);
    this.view.rig.consumeLeft = () => !!this.tool;
    this.view.onFx = (kind) => this.audio.fx(kind);
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.lastCash = game.cash;
    this.reportShownDay = game.reports.length ? game.reports[game.reports.length - 1].day : 0;
    this.lastToast = game.toasts.length ? game.toasts[game.toasts.length - 1].id : 0;
    if (!localStorage.getItem('lantern-intro-seen') || game.day === 1 && game.time < 7 * 60) this.showIntro();
    // unlock audio on first gesture
    const unlock = () => { this.audio.start(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    window.addEventListener('beforeunload', () => { try { saveLocal(this.game); } catch { /* */ } });
  }

  // ------------------------------------------------------------ skeleton
  private mk(cls: string, html = '', tag = 'div') { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; this.root.appendChild(e); return e; }
  private build() {
    this.el.labels = this.mk('labels');
    this.el.left = this.mk('card hud-left');
    this.el.top = this.mk('card hud-top');
    this.el.right = this.mk('card hud-right');
    this.el.goals = this.mk('card goals');
    if (window.innerWidth < 820) this.el.goals.classList.add('min');
    this.el.toolbar = this.mk('card toolbar');
    this.el.panel = this.mk('card panel'); this.el.panel.style.display = 'none';
    this.el.toasts = this.mk('toasts');
    this.el.event = this.mk('card eventcard'); this.el.event.style.display = 'none';
    this.el.buildbar = this.mk('card buildbar'); this.el.buildbar.style.display = 'none';
    this.el.tip = this.mk('card tooltip'); this.el.tip.style.display = 'none';
    this.el.modal = this.mk('modal-bg'); this.el.modal.style.display = 'none';
    const tools: [string, string, string][] = [['build', '🏗️', '建造'], ['shops', '🏪', '店铺'], ['staff', '👥', '员工'], ['dev', '📈', '发展'], ['events', '📰', '事件'], ['report', '📊', '报表'], ['camera', '🔍', '视角']];
    this.el.toolbar.innerHTML = tools.map(([k, ic, n]) => `<button class="tool" data-tool="${k}"><span class="ic">${ic}</span>${n}<span class="dot" style="display:none"></span></button>`).join('');
    this.el.toolbar.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-tool]') as HTMLElement | null;
      if (!b) return;
      this.audio.click();
      const k = b.dataset.tool!;
      if (k === 'report') { this.openReport(); return; }
      if (k === 'camera') { this.cycleCamera(); return; }
      this.togglePanel(k);
    });
    this.el.top.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-speed]') as HTMLElement | null;
      if (!b) return;
      this.audio.click();
      const s = Number(b.dataset.speed);
      this.setSpeed(s);
    });
    this.el.right.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!b) return;
      this.audio.click();
      if (b.dataset.act === 'settings') this.openSettings();
      if (b.dataset.act === 'reviews') this.openReport('reviews');
    });
    this.el.goals.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.head')) this.el.goals.classList.toggle('min'); const a = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null; if (a) this.act(a.dataset.act!, a.dataset.arg ?? '', a); });
    for (const k of ['panel', 'event', 'buildbar', 'modal']) {
      const el = this.el[k];
      el.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
        if (!a) { if (k === 'modal' && e.target === el && !this.introOpen) this.closeModal(); return; }
        this.audio.click();
        this.act(a.dataset.act!, a.dataset.arg ?? '', a);
      });
      el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.inp) this.input(t.dataset.inp, t.dataset.arg ?? '', t); });
      el.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.chg) this.input(t.dataset.chg, t.dataset.arg ?? '', t); });
      el.addEventListener('pointerdown', () => { this.holdPanel = true; });
      el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    }
    window.addEventListener('pointerup', () => { this.holdPanel = false; });
    this.el.toasts.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-fx]') as HTMLElement | null;
      if (t) { this.view.rig.flyTo(Number(t.dataset.fx), Number(t.dataset.fz), 12); this.audio.click(); }
    });
    this.el.labels.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-shop]') as HTMLElement | null;
      if (t) this.selectBuilding(Number(t.dataset.shop));
    });
  }

  // ------------------------------------------------------------ per frame
  update(dt: number) {
    const g = this.game;
    this.renderHud();
    this.renderToasts();
    this.renderEventCard();
    this.updateLabels();
    this.updateGhost();
    this.audio.update(g, this.view);
    this.ai.update(dt);
    if (this.followId) {
      const a = g.agents.get(this.followId);
      if (!a || this.view.rig.dragging) this.followId = 0;
      else { this.view.rig.target.x += (a.x - this.view.rig.target.x) * Math.min(1, dt * 4); this.view.rig.target.z += (a.z - this.view.rig.target.z) * Math.min(1, dt * 4); }
    }
    this.refreshAcc += dt;
    if (this.refreshAcc > 0.5) {
      this.refreshAcc = 0;
      if (this.panel && !this.holdPanel) this.renderPanel();
      this.renderGoals();
      this.renderBadges();
    }
    // the inspected agent may have despawned
    if (this.view.selected?.kind === 'agent' && !g.agents.has(this.view.selected.id)) { this.view.selected = null; if (this.panel === 'inspect') this.closePanel(); }
    // morning report
    const last = g.reports[g.reports.length - 1];
    if (last && last.day > this.reportShownDay && g.hour >= 7) {
      this.reportShownDay = last.day;
      if (last.day === 1 || last.day % 3 === 0) this.openReport(); else g.toast(`📊 第 ${last.day} 天日报：营业额 ${money(last.rev)}，净利 ${money(last.rev - last.cogs - last.wages - last.maint - last.waste)}。点击「报表」查看详情。`, 'info');
    }
    this.autosaveAcc += dt;
    if (this.autosaveAcc > 30) { this.autosaveAcc = 0; try { saveLocal(g); } catch { /* storage full */ } }
  }

  private setSpeed(s: number) {
    const g = this.game;
    if (s === 0) { g.paused = !g.paused; }
    else { g.paused = false; g.speed = s; }
  }

  private renderHud() {
    const g = this.game;
    const rev = g.buildings.reduce((a, b) => a + b.day.rev, 0);
    const spent = g.today.purchase + g.today.other + g.buildings.reduce((a, b) => a + b.day.wages + b.day.maint, 0);
    const flash = g.cash > this.lastCash + 0.5;
    this.lastCash = g.cash;
    const stageGoals = g.goals();
    const doneN = stageGoals.filter((x) => x.done).length;
    this.el.left.innerHTML = `<div class="cash ${flash ? 'flash' : ''}">💰 ${money(g.cash)}</div>
      <div class="pl"><span class="good">今日收入 +${money(rev)}</span><span class="bad">支出 -${money(spent)}</span></div>
      <div class="stage">阶段 ${g.stage}/6 · <b>${STAGE_NAMES[g.stage - 1]}</b></div>
      <div class="bar" style="margin-top:4px"><i style="width:${g.stage >= 6 ? 100 : (doneN / Math.max(1, stageGoals.length)) * 100}%"></i></div>`;
    const sp = g.paused ? 0 : g.speed;
    const wk = g.weather;
    const nightNow = g.hour < 5.5 || g.hour > 19.5;
    const wIcon = nightNow && (wk === 'sunny' || wk === 'festival') ? '🌙' : nightNow && wk === 'cloudy' ? '☁️' : WEATHER_ICONS[wk];
    this.el.top.innerHTML = `<div class="weather">${wIcon}<small>${Math.round(g.temp)}°C</small></div>
      <div><div class="clock">${fmtTime(g.hour)}</div><div class="date">第 ${g.day} 天 · ${SEASON_NAMES[g.season]} · ${WEATHER_NAMES[wk]}</div></div>
      <div class="speed">${[[0, g.paused ? '▶' : '⏸'], [1, '1×'], [2, '2×'], [4, '4×']].map(([s, l]) => `<button data-speed="${s}" class="${(s === 0 && g.paused) || (s !== 0 && s === sp) ? 'on' : ''}" title="${s === 0 ? '暂停 (空格)' : s + '倍速'}">${l}</button>`).join('')}</div>`;
    const sat = (() => { let s = 0, n = 0; for (const b of g.shops()) { s += b.day.satSum; n += b.day.satN; } return n ? s / n : 0; })();
    const unread = g.reviews.length ? '' : '';
    this.el.right.innerHTML = `<div class="stat" title="街区声望：影响客流"><b>⭐ ${pct(g.townRep)}</b><span>声望</span></div>
      <div class="stat" title="今日平均满意度"><b>${sat ? (sat >= 70 ? '😊' : sat >= 50 ? '😐' : '😕') + pct(sat) : '—'}</b><span>满意度</span></div>
      <div class="stat" title="今日到访客人"><b>👣 ${g.today.visitors}</b><span>客流</span></div>
      <div class="stat" title="街道环境分"><b>🌿 ${pct(g.streetAppeal)}</b><span>环境</span></div>
      <button class="iconbtn" data-act="reviews" title="顾客评价">💬${unread}</button>
      <button class="iconbtn" data-act="settings" title="设置与存档">⚙️</button>`;
  }

  private renderGoals() {
    const g = this.game;
    const goals = g.goals();
    const hint = this.hintText();
    this.el.goals.innerHTML = `<div class="head"><span class="h" style="font-size:14px">🎯 阶段目标</span><span class="grow"></span><span class="tiny muted">▾</span></div>
      <div class="body">${goals.map((x) => `<div class="g ${x.done ? 'done' : ''}"><i>${x.done ? '✅' : '◻️'}</i><span>${esc(x.text)}</span></div>`).join('')}
      ${hint ? `<div class="hint">💡 ${hint}</div>` : ''}</div>`;
  }
  private hintText(): string {
    const g = this.game;
    const stall = g.buildings.find((b) => b.type === 'stall');
    if (g.totalSales < 1) return '客人会在小摊前排队。点击小摊可以查看菜单、调整价格和进货量。';
    if (stall && stall.level < 2 && g.cash >= SHOPS.stall.levelCost[0] - 60) return '攒够钱后，点击小摊 →「升级」，加装遮阳棚：雨天不再赶客，还能解锁热饮。';
    if (g.stage === 1 && !g.parcels.find((p) => p.id === 'S2')!.owned) return '小摊左边的南侧2号地块很便宜。打开「建造」→「店铺」，选咖啡馆后点在地块上即可买地建店。';
    if (g.shops().some((b) => b.type !== 'stall' && b.staff.length === 0)) return '新店没有员工就无法营业！打开「员工」招聘，并把他们分配到新店。';
    const lowStock = g.shops().find((b) => Object.entries(b.menu).some(([pid, m]) => m.on && !canMake(b, pid)));
    if (lowStock) return `${lowStock.name} 有商品缺原料。打开店铺 →「库存」提高目标库存，或点「加急」立刻补货（更贵）。`;
    if (g.stage >= 3 && g.strategy === 'none') return '可以在「发展」→「定位」里选择商业街路线，每种路线会带来不同客群和取舍。';
    return '';
  }

  private renderBadges() {
    const g = this.game;
    const open = g.events.filter((e) => e.choices && e.chosen === undefined && e.until > g.time).length + g.specialOrders.filter((o) => o.state === 'offer').length;
    const dot = this.el.toolbar.querySelector('[data-tool="events"] .dot') as HTMLElement;
    dot.style.display = open ? '' : 'none'; dot.textContent = String(open);
    const noStaff = g.shops().filter((b) => b.type !== 'stall' && b.staff.length === 0).length;
    const sd = this.el.toolbar.querySelector('[data-tool="staff"] .dot') as HTMLElement;
    sd.style.display = noStaff ? '' : 'none'; sd.textContent = '!';
    for (const b of this.el.toolbar.querySelectorAll('.tool')) b.classList.toggle('on', (b as HTMLElement).dataset.tool === this.panel || ((b as HTMLElement).dataset.tool === 'shops' && this.panel === 'inspect' && this.view.selected?.kind === 'building'));
  }

  // ------------------------------------------------------------ toasts
  private renderToasts() {
    const g = this.game;
    for (const t of g.toasts) {
      if (t.id <= this.lastToast) continue;
      this.lastToast = t.id;
      const e = document.createElement('div');
      e.className = `card toast ${t.kind} ${t.focus ? 'click' : ''}`;
      if (t.focus) { e.dataset.fx = String(t.focus.x); e.dataset.fz = String(t.focus.z); e.title = '点击查看'; }
      e.innerHTML = esc(t.text) + (t.focus ? ' <span class="muted tiny">📍</span>' : '');
      this.el.toasts.prepend(e);
      if (t.kind === 'good') this.audio.chime(); else if (t.kind === 'event') this.audio.bell(); else if (t.kind === 'bad') this.audio.thud();
      setTimeout(() => { e.classList.add('out'); setTimeout(() => e.remove(), 600); }, t.kind === 'event' ? 9000 : 6000);
      while (this.el.toasts.children.length > 5) this.el.toasts.lastElementChild!.remove();
    }
  }

  // ------------------------------------------------------------ events
  private renderEventCard() {
    const g = this.game;
    const e = g.events.find((x) => x.choices && x.chosen === undefined && x.until > g.time);
    const so = !e ? g.specialOrders.find((o) => o.state === 'offer') : null;
    const key = e ? 'e' + e.id : so ? 'o' + so.id : '';
    if (!key) { this.el.event.style.display = 'none'; this.eventShown = 0; return; }
    if (this.el.event.dataset.key === key && this.el.event.style.display !== 'none') return;
    this.el.event.dataset.key = key;
    this.el.event.style.display = '';
    if (e) {
      this.el.event.innerHTML = `<div class="row"><span class="ic">${e.icon}</span><div class="grow"><div class="h">${esc(e.title)}</div><div class="small muted">${esc(e.desc)}</div></div></div>
        <div class="choices">${e.choices!.map((c, i) => `<button class="btn choice ${i === 0 ? 'primary' : ''}" data-act="event" data-arg="${e.id}:${i}" ${c.cost && g.cash < c.cost ? 'disabled' : ''}>${esc(c.label)}<small>${esc(c.desc)}</small></button>`).join('')}</div>
        ${e.focus ? `<div class="row" style="margin-top:6px"><button class="btn small" data-act="focus" data-arg="${e.focus.x},${e.focus.z}">📍 看看现场</button></div>` : ''}`;
    } else if (so) {
      const b = g.building(so.shop);
      const items = Object.entries(so.items).map(([p, n]) => `${PRODUCTS[p].icon}${PRODUCTS[p].name}${so.guests ? '' : '×' + n}`).join('、');
      this.el.event.innerHTML = `<div class="row"><span class="ic">📋</span><div class="grow"><div class="h">特别订单：${esc(so.title)}</div><div class="small muted">${esc(so.desc)}</div></div></div>
        <div class="small" style="margin-top:6px">店铺：<b>${esc(b?.name ?? '')}</b> · ${so.guests ? `${so.guests} 位客人 · 想点：` : '需要：'}${items}<br>时间：第 ${Math.floor(so.due / 1440) + 1} 天 ${fmtTime((so.due % 1440) / 60)} · 额外酬谢 <b class="good">${money(so.reward)}</b>${so.source === 'ai' ? ' · <span class="pill">AI 生成</span>' : ''}</div>
        <div class="choices"><button class="btn primary choice" data-act="order" data-arg="${so.id}:1">接单<small>${so.guests ? '到时留好座位、备足原料，让客人吃得满意' : '到时货架上需要有足够的货'}</small></button>
        <button class="btn choice" data-act="order" data-arg="${so.id}:0">婉拒<small>没有损失，但也没有额外收入</small></button></div>`;
    }
    this.audio.bell();
  }

  // ------------------------------------------------------------ labels over shops
  private updateLabels() {
    const g = this.game;
    const dist = this.view.rig.smoothedDist;
    const show = dist > 11 && !this.tool;
    const seen = new Set<number>();
    for (const b of g.buildings) {
      seen.add(b.id);
      let el = this.labelEls.get(b.id);
      if (!el) { el = document.createElement('div'); el.className = 'lbl'; el.dataset.shop = String(b.id); this.el.labels.appendChild(el); this.labelEls.set(b.id, el); }
      const [fw, fd] = bFoot(b);
      const cx = (b.ox + fw / 2) / RES, cz = (b.oz + fd / 2) / RES;
      const h = b.type === 'stall' ? 2.1 : b.level >= 3 ? 4.6 : 3.6;
      const s = this.view.toScreen(cx, h, cz);
      if (!show || !s.vis) { el.style.display = 'none'; continue; }
      el.style.display = '';
      el.style.left = s.x + 'px'; el.style.top = s.y + 'px';
      let html = `${SHOP_ICON[b.type]} ${esc(b.name)}`;
      if (b.construct > 0) html += ` <span class="muted">🔨 ${Math.round((1 - b.construct / 150) * 100)}%</span>`;
      else {
        const warn = this.shopWarnings(b);
        if (b.queue.length >= 3) html += ` <span>👥${b.queue.length}</span>`;
        if (warn.length) html += ` <span class="warn" title="${esc(warn.join('；'))}">⚠️</span>`;
        if (!b.open || !g.isShopHours(b)) html += ` <span class="muted">休息</span>`;
      }
      el.classList.toggle('closed', b.construct <= 0 && (!b.open || !g.isShopHours(b)));
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    }
    for (const [id, el] of this.labelEls) if (!seen.has(id)) { el.remove(); this.labelEls.delete(id); }
  }

  shopWarnings(b: Building): string[] {
    const g = this.game;
    const w: string[] = [];
    if (b.construct > 0) return w;
    if (b.type !== 'stall' && b.staff.length === 0) w.push('没有员工，无法营业');
    else if (g.isShopHours(b) && b.open && g.staffPresent(b) === 0 && g.hour > b.openH + 0.5) w.push('营业时间内没有员工在岗');
    const miss = Object.entries(b.menu).filter(([pid, m]) => m.on && !canMake(b, pid)).map(([pid]) => PRODUCTS[pid].name);
    if (miss.length) w.push('缺原料：' + miss.join('、'));
    if (b.clean < 45) w.push('店里太脏了');
    const tgt = Object.values(b.plan).reduce((a, p) => a + p.target, 0);
    if (tgt > storageCap(b) + 2) w.push(`目标库存 ${tgt} 超过仓储容量 ${storageCap(b)}，多余的货送不进来——加一个储物架`);
    const dirty = b.furniture.filter((f) => f.dishes.some((d) => d === 'dirty')).length;
    if (dirty >= 2) w.push(`${dirty} 张桌子待收拾`);
    const cooking = b.orders.filter((o) => o.state === 'queued').length;
    if (cooking >= 4) w.push(`后厨压单 ${cooking} 份`);
    return w;
  }

  // ------------------------------------------------------------ input on 3D world
  private onTap(x: number, y: number, button: number) {
    if (button === 2) { if (this.tool) { this.cancelTool(); return; } }
    if (this.tool) { this.applyTool(x, y); return; }
    const p = this.view.pick(x, y);
    this.audio.click();
    if (!p) { this.view.selected = null; if (this.panel === 'inspect') this.closePanel(); return; }
    if (p.kind === 'ground') {
      const parcel = this.game.parcelAt(Math.floor(p.x), Math.floor(p.z));
      if (parcel && !parcel.owned) { this.openParcel(parcel.id); return; }
      this.view.selected = null; if (this.panel === 'inspect') this.closePanel();
      return;
    }
    this.view.selected = p;
    this.panel = 'inspect';
    if (p.kind === 'building') this.tab.shop = this.tab.shop || 'overview';
    this.renderPanel();
  }
  private hoverScreen = { x: -1e9, y: -1e9 };
  private aisleCache = { key: '', blocks: false };
  private lastPl: ReturnType<UI['placement']> = null;
  private onHover(x: number, y: number) {
    this.hoverPt = this.view.groundPoint(x, y);
    this.hoverScreen = { x, y };
    if (this.tool && this.tool.k === 'pave' && this.paintDrag && this.hoverPt) this.game.pave(Math.floor(this.hoverPt.x), Math.floor(this.hoverPt.z), this.tool.on);
  }
  private onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.key === ' ') { e.preventDefault(); this.setSpeed(0); }
    if (e.key === '1') this.setSpeed(1);
    if (e.key === '2') this.setSpeed(2);
    if (e.key === '3' || e.key === '4') this.setSpeed(4);
    if (e.key === 'Escape') { if (this.tool) this.cancelTool(); else if (this.el.modal.style.display !== 'none' && !this.introOpen) this.closeModal(); else this.closePanel(); }
    if ((e.key === 'r' || e.key === 'R') && this.tool && 'rot' in this.tool) { this.tool.rot = (this.tool.rot + 1) & 3; this.ghostKey = ''; }
    if (e.key === 'c' || e.key === 'C') this.cycleCamera();
  }
  private cycleCamera() {
    const v = this.view;
    v.cutaway = v.cutaway === 'auto' ? 'on' : v.cutaway === 'on' ? 'off' : 'auto';
    this.game.toast(`视角模式：${v.cutaway === 'auto' ? '自动剖视（拉近时显示室内）' : v.cutaway === 'on' ? '始终剖视（看清店内运营）' : '完整外观'}`, 'info');
  }

  // ------------------------------------------------------------ panels
  togglePanel(k: string) {
    if (this.panel === k) { this.closePanel(); return; }
    this.panel = k;
    if (k === 'shops') {
      // pick the most relevant shop
      const b = this.game.shops().find((x) => this.shopWarnings(x).length) ?? this.game.buildings[this.game.buildings.length - 1];
      if (b) { this.selectBuilding(b.id); return; }
    }
    this.renderPanel();
  }
  closePanel() { this.panel = null; this.el.panel.style.display = 'none'; if (this.view.selected?.kind !== 'agent') this.view.selected = null; this.renderBadges(); }
  selectBuilding(id: number) {
    const b = this.game.building(id); if (!b) return;
    this.view.selected = { kind: 'building', id };
    this.panel = 'inspect';
    const [fw, fd] = bFoot(b);
    this.view.rig.flyTo((b.ox + fw / 2) / RES, (b.oz + fd / 2) / RES + 0.5, Math.min(this.view.rig.dist, 15));
    this.renderPanel();
  }
  private renderPanel() {
    const p = this.el.panel;
    if (!this.panel) { p.style.display = 'none'; return; }
    let head = '', tabs = '', body = '';
    const sel = this.view.selected;
    switch (this.panel) {
      case 'inspect':
        if (sel?.kind === 'building') { const b = this.game.building(sel.id); if (!b) { this.closePanel(); return; } [head, tabs, body] = this.shopPanel(b); }
        else if (sel?.kind === 'agent') { const a = this.game.agents.get(sel.id); if (!a) { this.closePanel(); return; } [head, body] = this.agentPanel(a); }
        else if (sel?.kind === 'prop') { const pr = this.game.props.find((x) => x.id === sel.id); if (!pr) { this.closePanel(); return; } [head, body] = this.propPanel(pr); }
        else { this.closePanel(); return; }
        break;
      case 'build': [head, tabs, body] = this.buildPanel(); break;
      case 'staff': [head, tabs, body] = this.staffPanel(); break;
      case 'dev': [head, tabs, body] = this.devPanel(); break;
      case 'events': [head, body] = this.eventsPanel(); break;
      case 'shops': [head, body] = this.shopsList(); break;
      default: return;
    }
    // patch only the parts that changed so buttons under the cursor stay put
    const key = this.panel + ':' + (sel ? sel.kind + (sel as any).id : '');
    if (p.dataset.key !== key || !p.querySelector('.pb')) {
      p.innerHTML = `<div class="ph"></div><div class="tabs"></div><div class="pb"></div>`;
      p.dataset.key = key;
    }
    const ph = p.querySelector('.ph') as HTMLElement, tb = p.querySelector('.tabs') as HTMLElement, pb = p.querySelector('.pb') as HTMLElement;
    const headH = `${head}<button class="x" data-act="close">✕</button>`;
    if (ph.dataset.h !== headH) { ph.innerHTML = headH; ph.dataset.h = headH; }
    if (tb.dataset.h !== tabs) { tb.innerHTML = tabs; tb.dataset.h = tabs; tb.style.display = tabs ? '' : 'none'; }
    if (pb.dataset.h !== body) {
      // keep focus / slider drags intact: skip while an input inside the body is focused
      const focused = document.activeElement && pb.contains(document.activeElement) && (document.activeElement as HTMLElement).tagName !== 'BUTTON';
      if (!focused) { const sc = pb.scrollTop; pb.innerHTML = body; pb.dataset.h = body; pb.scrollTop = sc; }
    }
    p.style.display = 'flex';
    this.renderBadges();
  }
  private tabsHtml(group: string, list: [string, string][]) {
    return list.map(([k, n]) => `<button class="${this.tab[group] === k ? 'on' : ''}" data-act="tab" data-arg="${group}:${k}">${n}</button>`).join('');
  }

  // ---- shop
  private shopPanel(b: Building): [string, string, string] {
    const g = this.game;
    const def = SHOPS[b.type];
    const head = `<span style="font-size:22px">${SHOP_ICON[b.type]}</span><div><div class="h">${esc(b.name)}</div><div class="tiny muted">${def.name} · ${b.level} 级 · ${b.w}×${b.d}</div></div>`;
    if (b.construct > 0) return [head, '', `<div class="diag warn">🔨 正在施工… 进度 ${Math.round((1 - b.construct / 150) * 100)}%</div><div class="small muted">${esc(def.desc)}</div><div class="sep"></div><div class="small">施工完成后记得：招聘员工并分配到这家店；检查菜单价格与进货计划。</div>`];
    const tabs = this.tabsHtml('shop', [['overview', '概况'], ['menu', '菜单'], ['stock', '库存'], ['team', '员工'], ['layout', '布置'], ['market', '营销']]);
    let body = '';
    switch (this.tab.shop) {
      case 'overview': {
        const h = b.day;
        const sat = h.satN ? h.satSum / h.satN : 0;
        const warn = this.shopWarnings(b);
        const lost = Object.entries(h.lostReasons).sort((a, c) => c[1] - a[1]);
        const staffOn = g.staffPresent(b);
        const busy = b.type === 'stall' ? '' : `<div class="small">在岗员工 ${staffOn}/${b.staff.length}</div>`;
        body += `<div class="row wrap" style="gap:6px">
          <button class="btn small ${b.open ? 'on' : ''}" data-act="toggleOpen" data-arg="${b.id}">${b.open ? '营业中' : '已停业'}</button>
          <span class="pill">🕐 ${b.openH}:00–${b.closeH}:00</span><span class="pill">👥 排队 ${b.queue.length}</span>${b.orders.length ? `<span class="pill">🍳 订单 ${b.orders.filter((o) => o.state !== 'served').length}</span>` : ''}</div>
          <div class="row" style="margin-top:6px"><span class="small">营业时间</span><input type="range" min="5" max="12" step="1" value="${b.openH}" data-chg="openH" data-arg="${b.id}" style="width:90px"><span class="small">到</span><input type="range" min="15" max="23" step="1" value="${b.closeH}" data-chg="closeH" data-arg="${b.id}" style="width:90px"></div>
          ${busy}
          <div class="sep"></div>
          ${warn.length ? warn.map((x) => `<div class="diag bad">⚠️ ${esc(x)}</div>`).join('') : '<div class="diag ok">✅ 运营顺畅</div>'}
          ${lost.length ? `<div class="diag warn">今天流失 ${h.lost} 位客人：${lost.map(([k, n]) => `${LOST_NAMES[k] ?? k} ${n}`).join('，')}</div>` : ''}
          <div class="sep"></div>
          <div class="kv"><span>今日营业额</span><b>${money(h.rev)}</b><span>原料成本</span><b>${money(h.cogs)}</b><span>服务客人</span><b>${h.served}</b><span>满意度</span><b>${sat ? pct(sat) : '—'}</b>
          <span>口碑</span><b>${pct(b.rep)} / 100</b><span>出品品质</span><b>${'★'.repeat(Math.round(b.qual))}${'☆'.repeat(Math.max(0, 5 - Math.round(b.qual)))}</b>
          <span>店面环境</span><b>${pct(b.appeal)}</b><span>清洁度</span><b>${pct(b.clean)}</b><span>库存</span><b>${Math.round(invTotal(b))} / ${storageCap(b)}</b></div>
          <div class="sep"></div>
          <div class="row wrap">${this.upgradeBtn(b)}
          ${b.type !== 'stall' ? `<button class="btn small" data-act="extend" data-arg="${b.id}:wide" title="加宽 2 格">↔ 扩建</button><button class="btn small" data-act="extend" data-arg="${b.id}:deep" title="加深 1 格">↕ 扩建</button>` : ''}
          <button class="btn small" data-act="moveShop" data-arg="${b.id}">🚚 搬迁</button>
          <button class="btn small danger" data-act="demolish" data-arg="${b.id}">拆除</button></div>
          <div class="tiny muted" style="margin-top:6px">${esc(def.desc)}</div>`;
        break;
      }
      case 'menu': {
        body += `<div class="small muted">价格高于市场参考价会吓跑精打细算的客人，也会拉低满意度；低于参考价能吸引客流，但利润变薄。</div><div class="sep"></div>`;
        for (const [pid, m] of Object.entries(b.menu)) {
          const pd = PRODUCTS[pid];
          if (pd.unlock && !g.unlocks[pd.unlock]) { body += `<div class="item locked"><div class="big">${pd.icon}</div><div class="grow"><div class="t">${pd.name}</div><div class="d">🔒 需要在「发展」中解锁</div></div></div>`; continue; }
          const cost = Object.entries(pd.recipe).reduce((a, [ing, n]) => a + INGREDIENTS[ing].cost * n * (b.plan[ing] ? SUPPLIERS[b.plan[ing].sup].costMul : 1), 0);
          const sold = b.day.items[pid] ?? 0;
          const ok = canMake(b, pid);
          const ratio = m.price / pd.ref;
          body += `<div class="item"><div class="big">${pd.icon}</div><div class="grow"><div class="row"><span class="t">${pd.name}</span><span class="grow"></span><button class="btn small ${m.on ? 'on' : ''}" data-act="menuOn" data-arg="${b.id}:${pid}">${m.on ? '在售' : '停售'}</button></div>
            <div class="row"><input type="range" min="${(pd.ref * 0.5).toFixed(1)}" max="${(pd.ref * 2).toFixed(1)}" step="0.5" value="${m.price}" data-inp="price" data-arg="${b.id}:${pid}"><b style="min-width:52px;text-align:right">${money(m.price)}</b></div>
            <div class="d">参考价 ${money(pd.ref)} · 成本约 ${money(cost)} · 毛利 ${Math.round((1 - cost / Math.max(0.1, m.price)) * 100)}% · 今日售出 ${sold}${!ok && m.on ? ' · <span class="bad">缺原料</span>' : ''}${ratio > 1.3 ? ' · <span class="bad">偏贵</span>' : ratio < 0.8 ? ' · <span class="good">实惠</span>' : ''}</div></div></div>`;
        }
        if (SHOPS[b.type].produced) body += `<div class="row" style="margin-top:4px"><button class="btn small ${b.discountEvening ? 'on' : ''}" data-act="evening" data-arg="${b.id}">傍晚六折清货</button><span class="tiny muted">18 点后当日面包打折，减少报废</span></div>`;
        break;
      }
      case 'stock': {
        const cap = storageCap(b), tot = invTotal(b);
        body += `<div class="row"><span class="small">仓储 ${Math.round(tot)} / ${cap}</span><div class="bar grow ${tot / cap > 0.9 ? 'warn' : ''}"><i style="width:${Math.min(100, (tot / cap) * 100)}%"></i></div></div>
          <div class="small muted" style="margin:6px 0">每晚 21:00 按目标库存自动向供应商下单，次日清晨送货车送到店里。原料会过期，囤太多就会浪费。</div>`;
        for (const ing of SHOPS[b.type].ingredients) {
          const I = INGREDIENTS[ing];
          const pl = b.plan[ing];
          if (!pl) continue;
          const have = invCount(b, ing);
          const exp = b.inv.filter((x) => x.ing === ing && x.qty > 0).reduce((a, x) => Math.min(a, x.exp), 9999);
          const sups = (Object.keys(SUPPLIERS) as SupplierId[]).filter((s) => s !== 'express' && SUPPLIERS[s].unlockStage <= g.stage);
          body += `<div class="item"><div class="big">${I.icon}</div><div class="grow"><div class="row"><span class="t">${I.name}</span><span class="small">现有 <b>${Math.round(have)}</b>${b.pending[ing] ? ` <span class="muted">(+${b.pending[ing]} 在途)</span>` : ''}</span><span class="grow"></span>
            <select data-chg="sup" data-arg="${b.id}:${ing}">${sups.map((s) => `<option value="${s}" ${pl.sup === s ? 'selected' : ''}>${SUPPLIERS[s].name} ×${SUPPLIERS[s].costMul}</option>`).join('')}</select></div>
            <div class="row"><span class="tiny">目标</span><input type="range" min="0" max="${Math.max(20, cap)}" step="2" value="${pl.target}" data-inp="target" data-arg="${b.id}:${ing}"><b style="min-width:28px;text-align:right">${pl.target}</b>
            <button class="btn small" data-act="express" data-arg="${b.id}:${ing}" title="一小时内跑腿送到，价格×${SUPPLIERS.express.costMul}">⚡加急10</button></div>
            <div class="d">单价 ${money(I.cost)} · 保质 ${I.shelf} 天${exp < 9999 ? ` · 最早一批第 ${exp} 天过期` : ''}${have < 3 ? ' · <span class="bad">快用完了</span>' : ''}</div></div></div>`;
        }
        break;
      }
      case 'team': {
        const mem = b.staff.map((id) => g.staff.get(id)).filter(Boolean) as Staff[];
        body += mem.length ? mem.map((s) => this.staffCard(s, true)).join('') : '<div class="diag bad">这家店还没有员工。</div>';
        body += `<div class="sep"></div><div class="small muted">推荐配置：${SHOPS[b.type].roles.slice(0, 3).map((r) => roleName(r, b.type)).join(' + ')}。员工只做自己岗位的事时最快；兼做其他岗位会慢一些。</div>
          <button class="btn primary" style="margin-top:8px" data-act="openStaff">去招聘 →</button>`;
        break;
      }
      case 'layout': {
        const cap = g.furnCap(b);
        const used = b.furniture.filter((f) => FURN[f.def].role !== 'decor').length;
        body += `<div class="small muted">家具的位置决定员工和客人的走动路线：收银台离门近、出餐台离餐桌近、储物架离工作台近，都能减少来回奔波。按 R 旋转，右键或 Esc 取消。</div>
          <div class="small" style="margin:6px 0">功能家具 ${used} / ${cap}（装饰不占名额）</div>`;
        const list = Object.values(FURN).filter((f) => f.cost > 0 && (f.shops === 'all' || f.shops.includes(b.type)));
        for (const f of list) body += `<div class="item"><div class="big">${FURN_ICON[f.id] ?? '🪑'}</div><div class="grow"><div class="t">${f.name} <span class="muted small">${money(f.cost)}</span></div><div class="d">${esc(f.desc)}</div></div><button class="btn small" data-act="placeFurn" data-arg="${b.id}:${f.id}" ${g.cash < f.cost || (f.role !== 'decor' && used >= cap) ? 'disabled' : ''}>摆放</button></div>`;
        body += `<div class="sep"></div><div class="h" style="font-size:14px">已有家具</div>`;
        for (const f of b.furniture) {
          const d = fdef(f);
          body += `<div class="item"><div class="big">${FURN_ICON[f.def] ?? '🪑'}</div><div class="grow"><div class="t">${d.name}${f.tier > 1 ? ' ⭐' : ''}${f.broken ? ' <span class="bad">故障</span>' : ''}</div>${f.products.length ? `<div class="d">陈列：${f.products.map((p) => PRODUCTS[p].icon + (f.stock[p] ?? 0)).join(' ')}</div>` : ''}</div>
            <div class="row" style="gap:4px">${d.tierCost && f.tier < 2 ? `<button class="btn small" data-act="upStation" data-arg="${b.id}:${f.id}" title="升级 ${money(d.tierCost)}">⬆</button>` : ''}${b.type !== 'stall' ? `<button class="btn small" data-act="moveFurn" data-arg="${b.id}:${f.id}">移动</button><button class="btn small" data-act="delFurn" data-arg="${b.id}:${f.id}">✕</button>` : ''}</div></div>`;
        }
        break;
      }
      case 'market': {
        const active = b.promo && b.promo.until > g.time ? b.promo : null;
        body += active ? `<div class="diag ok">${PROMOS[active.kind]?.icon ?? '🎈'} 正在进行：${PROMOS[active.kind]?.name ?? active.kind}（剩余 ${Math.ceil((active.until - g.time) / 60)} 小时）</div>` : '';
        for (const [k, p] of Object.entries(PROMOS)) body += `<div class="item"><div class="big">${p.icon}</div><div class="grow"><div class="t">${p.name} <span class="muted small">${p.cost ? money(p.cost) : '免费'}</span></div><div class="d">${esc(p.desc)}</div></div><button class="btn small" data-act="promo" data-arg="${b.id}:${k}" ${active || g.cash < p.cost ? 'disabled' : ''}>开展</button></div>`;
        const revs = g.reviews.filter((r) => r.shop === b.id).slice(0, 6);
        body += `<div class="sep"></div><div class="h" style="font-size:14px">最新评价</div>${revs.length ? revs.map((r) => `<div class="small" style="margin:5px 0">${'⭐'.repeat(r.stars)} <b>${esc(r.name)}</b>：${esc(r.text)}</div>`).join('') : '<div class="small muted">还没有评价</div>'}`;
        break;
      }
    }
    return [head, tabs, body];
  }
  private upgradeBtn(b: Building) {
    if (b.level >= 3) return '<span class="pill">已满级</span>';
    const cost = SHOPS[b.type].levelCost[b.level - 1];
    const what = b.type === 'stall' ? (b.level === 1 ? '加装推车与遮阳棚，解锁热饮，雨天不赶客' : '加装货架和灯串，更吸引人') : (b.level === 1 ? '雨棚、壁灯、更大的招牌：环境+18' : '加盖二楼与露台：环境大幅提升');
    return `<button class="btn small primary" data-act="upgrade" data-arg="${b.id}" ${this.game.cash < cost ? 'disabled' : ''} title="${what}">⬆ 升级 ${money(cost)}</button>`;
  }

  private staffCard(s: Staff, inShop = false) {
    const g = this.game;
    const b = g.building(s.shop);
    const task = g.tasks.find((t) => t.id === s.task);
    const roles: Role[] = ['cashier', 'chef', 'waiter', 'stocker', 'cleaner', 'manager'];
    return `<div class="item"><div class="big">${s.isOwner ? '🧑‍🍳' : s.role === 'chef' ? '👩‍🍳' : s.role === 'waiter' ? '🧑‍💼' : s.role === 'cleaner' ? '🧹' : s.role === 'manager' ? '👔' : s.role === 'stocker' ? '📦' : '🧾'}</div>
      <div class="grow"><div class="row"><span class="t">${esc(s.name)}</span><span class="pill">${roleName(s.role, b?.type)}</span>${s.isOwner ? '' : `<span class="tiny muted">日薪 ${money(s.wage)}</span>`}</div>
      <div class="d">技能 ${'★'.repeat(s.skill)} · 速度 ${s.speedS.toFixed(2)} · 态度 ${s.attitude}/5 · ${TRAITS[s.trait].name}（${TRAITS[s.trait].desc}）</div>
      <div class="d">${STAFF_STATE[s.state] ?? s.state}${task ? ' · ' + (TASK_NAMES[task.type] ?? task.type) : ''} · 体力 ${Math.round(s.stamina)} · 今日服务 ${s.served}${!inShop && b ? ' · ' + esc(b.name) : ''}</div>
      ${s.isOwner ? `<div class="row" style="margin-top:4px"><span class="tiny">驻店</span><select data-chg="assignShop" data-arg="${s.id}">${g.shops().map((x) => `<option value="${x.id}" ${x.id === s.shop ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` :
      `<div class="row" style="margin-top:4px;gap:4px"><select data-chg="assignShop" data-arg="${s.id}">${g.shops().map((x) => `<option value="${x.id}" ${x.id === s.shop ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <select data-chg="assignRole" data-arg="${s.id}">${roles.map((r) => `<option value="${r}" ${r === s.role ? 'selected' : ''}>${ROLE_NAMES[r]}</option>`).join('')}</select>
      <button class="btn small" data-act="focusAgent" data-arg="${s.id}">📍</button><button class="btn small danger" data-act="fire" data-arg="${s.id}">辞退</button></div>`}</div></div>`;
  }

  // ---- agent inspector
  private agentPanel(a: AgentBase): [string, string] {
    const g = this.game;
    if (a.kind === 'staff') {
      const s = a as Staff;
      return [`<span style="font-size:22px">${s.isOwner ? '🧑‍🍳' : '🙂'}</span><div><div class="h">${esc(s.name)}</div><div class="tiny muted">${roleName(s.role, g.building(s.shop)?.type)} · 入职第 ${s.hiredDay} 天</div></div>`,
        this.staffCard(s) + `<div class="small muted">员工会自己找活干：同时有多件事时，按岗位优先级和距离挑选。体力低时会去休息，下班后回家。</div>`];
    }
    if (a.kind === 'courier') return ['<span style="font-size:22px">📦</span><div class="h">' + esc(a.name) + '</div>', `<div class="small">${(a as any).repair ? '正在赶去修理设备。' : '正在把今天的原料搬进店里。供应商的货车会在路边临时停靠。'}</div>`];
    const c = a as Customer;
    const A = ARCHETYPES[c.arch];
    const b = g.building(c.shop);
    const needs = Object.entries(c.needs).filter(([, v]) => (v ?? 0) > 0.05).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0));
    const NEED_N: Record<string, string> = { food: '饿了', drink: '口渴', coffee: '想喝咖啡', bread: '买面包', grocery: '买日用品', flower: '想买花', sweet: '想吃甜的' };
    const reg = c.regular ? g.regulars.find((r) => r.id === c.regular) : null;
    const patience = Math.max(0, 1 - c.waited / Math.max(1, c.patience));
    return [`<span style="font-size:22px">${A.icon}</span><div><div class="h">${esc(c.name)}</div><div class="tiny muted">${A.name}${reg ? ` · 回头客（第 ${reg.visits + 1} 次来）` : ''}${c.special ? ' · ' + ({ critic: '美食评论家', tour: '旅行团', party: '订单客人' } as any)[c.special] : ''}</div></div>`,
      `<div class="diag ${c.mood >= 60 ? 'ok' : c.mood >= 40 ? 'warn' : 'bad'}">${STATE_NAMES[c.state] ?? c.state}${b ? ' · ' + esc(b.name) : ''}${c.bubble ? ' ' + c.bubble.icon : ''}</div>
      <div class="kv"><span>预算</span><b>${money(c.budget - c.spent)} / ${money(c.budget)}</b><span>心情</span><b>${pct(c.mood)}</b><span>价格敏感</span><b>${'●'.repeat(Math.round(A.priceSens * 5))}</b><span>品质要求</span><b>${'●'.repeat(Math.round(A.qualityDemand * 5))}</b><span>在意环境</span><b>${'●'.repeat(Math.round(A.ambience * 5))}</b></div>
      <div class="row" style="margin-top:6px"><span class="small">耐心</span><div class="bar grow ${patience < 0.3 ? 'badb' : patience < 0.6 ? 'warn' : ''}"><i style="width:${patience * 100}%"></i></div></div>
      <div class="small" style="margin-top:6px">想要：${needs.length ? needs.map(([k]) => NEED_N[k] ?? k).join('、') : '随便逛逛'}</div>
      ${c.basket.length ? `<div class="small">已买：${c.basket.map((x) => PRODUCTS[x.pid].icon + PRODUCTS[x.pid].name).join('、')}</div>` : ''}
      ${c.order ? `<div class="small">点了：${PRODUCTS[c.order.pid].icon}${PRODUCTS[c.order.pid].name}（${money(c.order.price)}）</div>` : ''}
      ${c.lostReason ? `<div class="small bad">不满：${LOST_NAMES[c.lostReason] ?? c.lostReason}</div>` : ''}
      ${reg ? `<div class="small muted">记得：最喜欢 ${esc(g.building(reg.fav)?.name ?? '?')}，好感 ${reg.loyalty.toFixed(1)}</div>` : ''}
      <div class="sep"></div><button class="btn small" data-act="follow" data-arg="${c.id}">🎥 镜头跟随</button>`];
  }
  private propPanel(p: { id: number; def: string }): [string, string] {
    const d = PROPS[p.def];
    return [`<span style="font-size:22px">${PROP_ICON[p.def] ?? '🪧'}</span><div class="h">${d.name}</div>`,
      `<div class="small">${esc(d.desc)}</div><div class="kv" style="margin-top:6px"><span>环境</span><b>+${d.appeal}</b><span>舒适</span><b>+${d.comfort}</b><span>影响范围</span><b>${d.radius} 格</b>${d.seats ? `<span>座位</span><b>${d.seats.length}</b>` : ''}</div>
      <div class="row" style="margin-top:8px"><button class="btn small" data-act="moveProp" data-arg="${p.id}">移动</button><button class="btn small danger" data-act="delProp" data-arg="${p.id}">移除（退一半）</button></div>`];
  }

  // ---- shop list
  private shopsList(): [string, string] {
    const g = this.game;
    return ['<div class="h">🏪 我的店铺</div>', g.buildings.map((b) => {
      const w = this.shopWarnings(b);
      return `<div class="item" style="cursor:pointer" data-act="selectShop" data-arg="${b.id}"><div class="big">${SHOP_ICON[b.type]}</div><div class="grow"><div class="t">${esc(b.name)} <span class="muted small">${b.level}级</span></div><div class="d">今日 ${money(b.day.rev)} · 服务 ${b.day.served} · 口碑 ${pct(b.rep)}${w.length ? ` · <span class="bad">⚠️ ${esc(w[0])}</span>` : ''}</div></div></div>`;
    }).join('')];
  }

  // ---- build
  private buildPanel(): [string, string, string] {
    const g = this.game;
    const tabs = this.tabsHtml('build', [['shops', '店铺'], ['land', '地块'], ['props', '街道设施'], ['pave', '铺路']]);
    let body = '';
    if (this.tab.build === 'shops') {
      body += `<div class="small muted">选择店铺后，点击你拥有的地块即可开工（地块会自动对齐朝向街道）。没有买的地块会提示购买。</div><div class="sep"></div>`;
      for (const t of Object.keys(SHOPS) as ShopType[]) {
        if (t === 'stall') continue;
        const d = SHOPS[t];
        const locked = d.unlockStage > g.stage;
        const n = g.buildings.filter((b) => b.type === t).length;
        body += `<div class="item ${locked ? 'locked' : ''}"><div class="big">${SHOP_ICON[t]}</div><div class="grow"><div class="t">${d.name} <span class="muted small">${money(d.cost)}</span>${n ? ` <span class="pill">已有 ${n}</span>` : ''}</div><div class="d">${esc(d.desc)}</div><div class="d">维护 ${money(d.maintenance)}/天 · 占地 ${d.size.w}×${d.size.d}${locked ? ` · 🔒 阶段 ${d.unlockStage} 解锁` : ''}</div></div>
          <button class="btn small primary" data-act="toolShop" data-arg="${t}" ${locked || g.cash < d.cost ? 'disabled' : ''}>建造</button></div>`;
      }
    } else if (this.tab.build === 'land') {
      for (const p of g.parcels) {
        if (p.id === 'PLAZA') continue;
        body += `<div class="item ${p.stage > g.stage && !p.owned ? 'locked' : ''}"><div class="big">${p.owned ? '🏡' : '🪧'}</div><div class="grow"><div class="t">${p.name}</div><div class="d">${p.owned ? '已拥有' : `${money(p.price)}${p.stage > g.stage ? ` · 🔒 阶段 ${p.stage}` : ''}`} · ${p.facing === 0 ? '北侧，门朝南' : '南侧，门朝北'}</div></div>
          <button class="btn small" data-act="focus" data-arg="${(p.x0 + p.x1) / 2},${(p.z0 + p.z1) / 2}">📍</button>${p.owned ? '' : `<button class="btn small primary" data-act="buyParcel" data-arg="${p.id}" ${p.stage > g.stage || g.cash < p.price ? 'disabled' : ''}>购买</button>`}</div>`;
      }
    } else if (this.tab.build === 'props') {
      body += `<div class="small muted">公共设施放在人行道、广场或自己的地块上。长椅让人歇脚、路灯延长夜间客流、垃圾桶减少乱扔、树和花提升环境。</div><div class="sep"></div>`;
      for (const d of Object.values(PROPS)) {
        const locked = d.unlockStage > g.stage;
        body += `<div class="item ${locked ? 'locked' : ''}"><div class="big">${PROP_ICON[d.id] ?? '🪧'}</div><div class="grow"><div class="t">${d.name} <span class="muted small">${money(d.cost)}</span></div><div class="d">${esc(d.desc)}${locked ? ` · 🔒 阶段 ${d.unlockStage}` : ''}</div></div><button class="btn small" data-act="toolProp" data-arg="${d.id}" ${locked || g.cash < d.cost ? 'disabled' : ''}>放置</button></div>`;
      }
    } else {
      body += `<div class="small">在自己的地块或广场上铺石板路（¥6/格）。按住拖动可以连续铺设。客人更愿意走铺装的路，雨天也更干净。</div>
        <div class="row" style="margin-top:8px"><button class="btn primary" data-act="toolPave" data-arg="1">🧱 铺路</button><button class="btn" data-act="toolPave" data-arg="0">⛏ 拆除路面</button></div>`;
    }
    return ['<div class="h">🏗️ 建造</div>', tabs, body];
  }

  // ---- staff
  private staffPanel(): [string, string, string] {
    const g = this.game;
    const tabs = this.tabsHtml('staff', [['team', '我的团队'], ['hire', '招聘']]);
    let body = '';
    if (this.tab.staff === 'hire') {
      const shops = g.shops();
      body += `<div class="small muted">招聘需付半天工资作为介绍费。每个人的技能、速度、态度和性格都不同——便宜的新手也许更适合简单岗位。</div><div class="sep"></div>`;
      for (const c of g.candidates) {
        body += `<div class="item"><div class="big">🙋</div><div class="grow"><div class="row"><span class="t">${esc(c.name)}</span><span class="pill">${ROLE_NAMES[c.role]}</span><span class="tiny muted">日薪 ${money(c.wage)}</span></div>
          <div class="d">技能 ${'★'.repeat(c.skill)} · 速度 ${c.speedS.toFixed(2)} · 态度 ${c.attitude}/5 · ${TRAITS[c.trait].name}：${TRAITS[c.trait].desc}</div>
          <div class="row" style="margin-top:4px;gap:4px"><select id="hire-${c.id}">${shops.map((b) => `<option value="${b.id}" ${b.type !== 'stall' && b.staff.length === 0 ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select><button class="btn small primary" data-act="hire" data-arg="${c.id}" ${g.cash < c.wage * 0.5 ? 'disabled' : ''}>雇佣（介绍费 ${money(c.wage * 0.5)}）</button></div></div></div>`;
      }
      body += `<button class="btn" data-act="refreshCand" ${g.cash < 20 ? 'disabled' : ''}>🔄 换一批人选（¥20）</button>`;
    } else {
      const all = [...g.staff.values()];
      body += `<div class="small muted">共 ${all.length} 人 · 每日工资约 ${money(all.filter((s) => !s.isOwner).reduce((a, s) => a + s.wage, 0))}</div><div class="sep"></div>` + all.map((s) => this.staffCard(s)).join('');
    }
    return ['<div class="h">👥 员工</div>', tabs, body];
  }

  // ---- development
  private devPanel(): [string, string, string] {
    const g = this.game;
    const tabs = this.tabsHtml('dev', [['goals', '目标'], ['strategy', '定位'], ['research', '研发']]);
    let body = '';
    if (this.tab.dev === 'goals') {
      body += STAGE_NAMES.map((n, i) => `<div class="item ${i + 1 > g.stage ? 'locked' : ''}"><div class="big">${i + 1 < g.stage ? '✅' : i + 1 === g.stage ? '🚩' : '🔒'}</div><div class="grow"><div class="t">阶段 ${i + 1}：${n}</div>${i + 1 === g.stage ? g.goals().map((x) => `<div class="d">${x.done ? '✅' : '◻️'} ${esc(x.text)}</div>`).join('') : ''}</div></div>`).join('');
    } else if (this.tab.dev === 'strategy') {
      body += `<div class="small muted">商业阶段 3 起可以确定整条街的经营定位。路线没有绝对的好坏：它改变来的是什么样的客人，以及你要承担的代价。之后转型要花 ¥800。</div><div class="sep"></div>`;
      for (const k of ['premium', 'mass', 'themed', 'diverse'] as Strategy[]) {
        const s = STRATEGIES[k];
        body += `<div class="item ${g.strategy === k ? 'sel' : ''}"><div class="grow"><div class="t">${s.name}${g.strategy === k ? ' · 当前' : ''}</div><div class="d">${esc(s.desc)}</div><div class="d good">＋ ${esc(s.pros)}</div><div class="d bad">－ ${esc(s.cons)}</div></div><button class="btn small" data-act="strategy" data-arg="${k}" ${g.strategy === k || g.stage < 3 ? 'disabled' : ''}>选择</button></div>`;
      }
    } else {
      for (const u of UNLOCKS) {
        const owned = !!g.unlocks[u.id];
        const locked = u.stage > g.stage;
        body += `<div class="item ${locked && !owned ? 'locked' : ''}"><div class="big">${u.icon}</div><div class="grow"><div class="t">${u.name} <span class="muted small">${owned ? '已解锁' : money(u.cost)}</span></div><div class="d">${esc(u.desc)}${locked ? ` · 🔒 阶段 ${u.stage}` : ''}</div></div>${owned ? '✅' : `<button class="btn small primary" data-act="unlock" data-arg="${u.id}" ${locked || g.cash < u.cost ? 'disabled' : ''}>研发</button>`}</div>`;
      }
    }
    return ['<div class="h">📈 发展</div>', tabs, body];
  }

  // ---- events list
  private eventsPanel(): [string, string] {
    const g = this.game;
    let body = '';
    const act = g.events.filter((e) => e.until > g.time);
    body += `<div class="h" style="font-size:14px">进行中的事件</div>`;
    body += act.length ? act.map((e) => `<div class="item"><div class="big">${e.icon}</div><div class="grow"><div class="t">${esc(e.title)}</div><div class="d">${esc(e.desc)}</div><div class="d">剩余约 ${Math.max(1, Math.round((e.until - g.time) / 60))} 小时${e.chosen !== undefined && e.choices ? ' · 已选择：' + esc(e.choices[e.chosen].label) : ''}</div></div>${e.focus ? `<button class="btn small" data-act="focus" data-arg="${e.focus.x},${e.focus.z}">📍</button>` : ''}</div>`).join('') : '<div class="small muted">风平浪静的一天。</div>';
    body += `<div class="sep"></div><div class="h" style="font-size:14px">特别订单</div>`;
    const os = g.specialOrders.filter((o) => o.state !== 'declined').slice(-8).reverse();
    const ST: Record<string, string> = { offer: '待答复', accepted: '已接单', arrived: '进行中', done: '已完成', failed: '失败' };
    body += os.length ? os.map((o) => `<div class="item"><div class="big">📋</div><div class="grow"><div class="t">${esc(o.title)} <span class="pill">${ST[o.state] ?? o.state}</span></div><div class="d">${esc(g.building(o.shop)?.name ?? '')} · ${Object.entries(o.items).map(([p, n]) => PRODUCTS[p].icon + (o.guests ? '' : '×' + n)).join(' ')} · 酬谢 ${money(o.reward)}</div></div>${o.state === 'offer' ? `<button class="btn small primary" data-act="order" data-arg="${o.id}:1">接</button><button class="btn small" data-act="order" data-arg="${o.id}:0">拒</button>` : ''}</div>`).join('') : '<div class="small muted">暂时没有订单。口碑越好，找上门的订单越多。</div>';
    return ['<div class="h">📰 事件与订单</div>', body];
  }

  // ------------------------------------------------------------ modal windows
  private openModal(html: string) { this.el.modal.innerHTML = `<div class="card modal">${html}</div>`; this.el.modal.style.display = 'flex'; }
  closeModal() { this.el.modal.style.display = 'none'; this.introOpen = false; }
  private showIntro() {
    this.introOpen = true;
    this.game.paused = true;
    this.openModal(`<div class="intro"><h2>🏮 微光街</h2><div class="muted">从一个小摊到繁华商业街</div>
      <p>你在微光街的街心广场支起了一张木桌：一筐柠檬、一袋米、一口小炭炉，口袋里只剩 ¥260。</p>
      <p>路过的每一位客人都有自己的预算、口味和耐心。把柠檬水卖好、攒下第一笔钱，然后——买地、开店、招人、布置店面、进货定价，把这条安静的街道经营成热闹的商业社区。</p>
      <div class="sep"></div>
      <div class="keys"><b>拖动 / WASD</b><span>移动镜头</span><b>滚轮 / 双指</b><span>缩放（拉近会自动剖开墙壁看店内）</span><b>右键拖动 / Q E</b><span>旋转视角</span><b>点击</b><span>查看店铺、客人、员工</span><b>空格 · 1 2 4</b><span>暂停 · 倍速</span><b>R · Esc</b><span>建造时旋转 · 取消</span></div>
      <div class="sep"></div>
      <div class="row"><span class="grow small muted">进度会自动保存在本机浏览器。</span><button class="btn primary" data-act="startGame">开始营业 →</button></div></div>`);
  }
  openSettings() {
    const v = this.view;
    const a = this.audio;
    this.openModal(`<h2>⚙️ 设置</h2>
      <div class="kv" style="grid-template-columns:110px 1fr;gap:10px;align-items:center">
        <span>画质</span><div class="row">${[[0, '流畅'], [1, '均衡'], [2, '精致']].map(([q, n]) => `<button class="btn small ${this.quality === q ? 'on' : ''}" data-act="quality" data-arg="${q}">${n}</button>`).join('')}<span class="tiny muted">切换后重新载入</span></div>
        <span>移轴景深</span><div><button class="btn small ${v.engine.tiltShift ? 'on' : ''}" data-act="tilt">${v.engine.tiltShift ? '开' : '关'}</button></div>
        <span>剖视模式</span><div><button class="btn small" data-act="cutaway">${v.cutaway === 'auto' ? '自动' : v.cutaway === 'on' ? '始终剖视' : '完整外观'}</button></div>
        <span>音乐</span><input type="range" min="0" max="1" step="0.05" value="${a.vol.music}" data-inp="vol" data-arg="music">
        <span>环境音</span><input type="range" min="0" max="1" step="0.05" value="${a.vol.amb}" data-inp="vol" data-arg="amb">
        <span>音效</span><input type="range" min="0" max="1" step="0.05" value="${a.vol.sfx}" data-inp="vol" data-arg="sfx">
      </div>
      <div class="sep"></div>
      <div class="h" style="font-size:14px">存档</div>
      <div class="row wrap" style="margin-top:6px"><button class="btn" data-act="save">💾 立即保存</button><button class="btn" data-act="export">⬇️ 导出存档</button><button class="btn" data-act="import">⬆️ 导入存档</button><button class="btn danger" data-act="newgame">🆕 重新开始</button></div>
      <div class="sep"></div>
      <div class="h" style="font-size:14px">AI 叙事（可选，默认关闭）</div>
      <div class="small muted" style="margin:4px 0">开启后，AI 只负责生成订单故事与评价文案；所有数值（奖励、数量、时间）都由游戏规则校验和裁定。需要你自己的 OpenAI 兼容接口地址与密钥，密钥只保存在本机。</div>
      <div class="kv" style="grid-template-columns:110px 1fr;gap:6px;align-items:center">
        <span>启用</span><div><button class="btn small ${this.ai.cfg.enabled ? 'on' : ''}" data-act="aiToggle">${this.ai.cfg.enabled ? '已开启' : '已关闭'}</button> <span class="tiny muted">${esc(this.ai.status)}</span></div>
        <span>接口地址</span><input data-chg="aiEndpoint" value="${esc(this.ai.cfg.endpoint)}" placeholder="https://.../v1/chat/completions" style="width:100%">
        <span>模型</span><input data-chg="aiModel" value="${esc(this.ai.cfg.model)}" style="width:100%">
        <span>密钥</span><input data-chg="aiKey" type="password" value="${this.ai.cfg.key ? '********' : ''}" style="width:100%">
      </div>
      <div class="sep"></div><div class="row"><span class="grow tiny muted">微光街 · 所有美术与音效均为程序化生成</span><button class="btn primary" data-act="closeModal">完成</button></div>`);
  }
  openReport(tab = 'days') {
    const g = this.game;
    const reps = g.reports.slice(-10);
    const last = reps[reps.length - 1];
    let html = `<h2>📊 经营报表</h2><div class="tabs" style="padding:0;margin-bottom:8px"><button class="${tab === 'days' ? 'on' : ''}" data-act="report" data-arg="days">每日收支</button><button class="${tab === 'shops' ? 'on' : ''}" data-act="report" data-arg="shops">分店</button><button class="${tab === 'reviews' ? 'on' : ''}" data-act="report" data-arg="reviews">顾客评价</button></div>`;
    if (tab === 'days') {
      if (!last) html += '<div class="muted">第一天结束后会生成日报。</div>';
      else {
        const profit = (r: typeof last) => r.rev - r.cogs - r.wages - r.maint - r.waste - r.purchase * 0;
        html += `<canvas class="chart" id="chart" width="600" height="150"></canvas>
          <div class="small muted">柱：营业额 · 线：当日净利（营业额 − 原料成本 − 工资 − 维护 − 报废）</div><div class="sep"></div>
          <table class="t"><tr><th>日</th><th>营业额</th><th>原料</th><th>工资</th><th>维护</th><th>报废</th><th>净利</th><th>客人</th><th>流失</th><th>满意</th></tr>
          ${reps.slice().reverse().map((r) => `<tr><td>第${r.day}天</td><td>${money(r.rev)}</td><td>${money(r.cogs)}</td><td>${money(r.wages)}</td><td>${money(r.maint)}</td><td>${money(r.waste)}</td><td class="${profit(r) >= 0 ? 'good' : 'bad'}">${money(profit(r))}</td><td>${r.served}</td><td>${r.lost}</td><td>${r.sat}</td></tr>`).join('')}</table>
          <div class="small" style="margin-top:8px">昨日进货支出 ${money(last.purchase)}，其他投资 ${money(last.other)}（建造、升级、招聘等）。</div>`;
      }
    } else if (tab === 'shops') {
      html += `<table class="t"><tr><th>店铺</th><th>昨日营业额</th><th>服务</th><th>流失</th><th>满意</th><th>口碑</th></tr>${g.buildings.map((b) => { const h = b.history[b.history.length - 1]; return `<tr><td>${SHOP_ICON[b.type]} ${esc(b.name)}</td><td>${h ? money(h.rev) : '—'}</td><td>${h?.served ?? '—'}</td><td>${h?.lost ?? '—'}</td><td>${h && h.satN ? Math.round(h.satSum / h.satN) : '—'}</td><td>${pct(b.rep)}</td></tr>`; }).join('')}</table>`;
      const lostAll: Record<string, number> = {};
      for (const b of g.buildings) { const h = b.history[b.history.length - 1]; if (h) for (const [k, n] of Object.entries(h.lostReasons)) lostAll[k] = (lostAll[k] ?? 0) + n; }
      const ls = Object.entries(lostAll).sort((a, c) => c[1] - a[1]);
      if (ls.length) html += `<div class="diag warn" style="margin-top:8px">昨日客人流失原因：${ls.map(([k, n]) => `${LOST_NAMES[k] ?? k} ${n}`).join('，')}</div>`;
    } else {
      html += g.reviews.slice(0, 30).map((r) => `<div class="small" style="margin:6px 0">${'⭐'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)} <b>${esc(r.name)}</b> <span class="muted">（${ARCHETYPES[r.arch].name} · ${esc(g.building(r.shop)?.name ?? '')} · 第${r.day}天）</span><br>${esc(r.text)}</div>`).join('') || '<div class="muted">还没有评价。</div>';
    }
    html += `<div class="sep"></div><div class="row"><span class="grow"></span><button class="btn primary" data-act="closeModal">关闭</button></div>`;
    this.openModal(html);
    if (tab === 'days' && last) this.drawChart(reps);
  }
  private drawChart(reps: typeof this.game.reports) {
    const c = document.getElementById('chart') as HTMLCanvasElement | null;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = c.clientWidth * dpr; c.height = 150 * dpr;
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const Wd = c.clientWidth, H = 150, pad = 26;
    const profit = reps.map((r) => r.rev - r.cogs - r.wages - r.maint - r.waste);
    const max = Math.max(50, ...reps.map((r) => r.rev), ...profit);
    const min = Math.min(0, ...profit);
    const y = (v: number) => H - pad - ((v - min) / (max - min)) * (H - pad - 10);
    const bw = (Wd - pad * 2) / reps.length;
    ctx.font = '11px sans-serif'; ctx.fillStyle = '#6b5643';
    ctx.strokeStyle = '#d8c6a4'; ctx.beginPath(); ctx.moveTo(pad, y(0)); ctx.lineTo(Wd - pad, y(0)); ctx.stroke();
    reps.forEach((r, i) => {
      const x = pad + i * bw;
      ctx.fillStyle = '#e9b95a'; ctx.fillRect(x + bw * 0.2, y(r.rev), bw * 0.6, y(0) - y(r.rev));
      ctx.fillStyle = '#6b5643'; ctx.fillText('D' + r.day, x + bw * 0.3, H - 8);
    });
    ctx.strokeStyle = '#4f8a4a'; ctx.lineWidth = 2; ctx.beginPath();
    profit.forEach((p, i) => { const x = pad + i * bw + bw / 2; if (i) ctx.lineTo(x, y(p)); else ctx.moveTo(x, y(p)); });
    ctx.stroke();
    profit.forEach((p, i) => { ctx.fillStyle = p >= 0 ? '#4f8a4a' : '#c4523f'; ctx.beginPath(); ctx.arc(pad + i * bw + bw / 2, y(p), 3, 0, 7); ctx.fill(); });
    ctx.fillStyle = '#6b5643'; ctx.fillText('¥' + Math.round(max), 2, 12);
  }
  private openParcel(id: string) {
    const g = this.game;
    const p = g.parcels.find((x) => x.id === id)!;
    if (!this.tool) this.view.rig.flyTo((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2 + 1, 16);
    this.openModal(`<h2>🪧 ${p.name}</h2><div class="small">面积 ${p.x1 - p.x0}×${p.z1 - p.z0} · ${p.facing === 0 ? '位于街道北侧，店门朝南' : '位于街道南侧，店门朝北'}</div>
      <div class="sep"></div><div class="row"><b style="font-size:20px">${money(p.price)}</b><span class="grow"></span>${p.stage > g.stage ? `<span class="bad small">🔒 需要商业阶段 ${p.stage}</span>` : ''}
      <button class="btn" data-act="closeModal">再想想</button><button class="btn primary" data-act="buyParcel" data-arg="${p.id}" ${p.stage > g.stage || g.cash < p.price ? 'disabled' : ''}>买下</button></div>`);
  }

  // ------------------------------------------------------------ actions
  private act(a: string, arg: string, el: HTMLElement) {
    const g = this.game;
    const [x, y] = arg.split(':');
    const b = () => g.building(Number(x))!;
    switch (a) {
      case 'close': this.closePanel(); return;
      case 'closeModal': this.closeModal(); return;
      case 'startGame': this.closeModal(); g.paused = false; localStorage.setItem('lantern-intro-seen', '1'); this.audio.start(); return;
      case 'tab': { const [grp, k] = arg.split(':'); this.tab[grp] = k; break; }
      case 'event': { const e = g.events.find((q) => q.id === Number(x)); if (e) chooseEvent(g, e, Number(y)); this.el.event.style.display = 'none'; this.el.event.dataset.key = ''; break; }
      case 'order': { const o = g.specialOrders.find((q) => q.id === Number(x)); if (o) respondOrder(g, o, y === '1'); this.el.event.dataset.key = ''; break; }
      case 'focus': { const [fx, fz] = arg.split(',').map(Number); this.view.rig.flyTo(fx, fz, 12); return; }
      case 'focusAgent': { const ag = g.agents.get(Number(x)); if (ag) { this.view.rig.flyTo(ag.x, ag.z, 9); this.view.selected = { kind: 'agent', id: ag.id }; this.panel = 'inspect'; } break; }
      case 'follow': { const ag = g.agents.get(Number(x)); if (ag) this.followId = ag.id; return; }
      case 'selectShop': this.selectBuilding(Number(x)); return;
      case 'toggleOpen': b().open = !b().open; break;
      case 'upgrade': g.upgradeBuilding(b()); break;
      case 'extend': g.extendBuilding(b(), y as any); break;
      case 'demolish': if (confirm(`确定拆除 ${b().name}？只能回收部分建造费。`)) { g.demolish(b()); this.closePanel(); return; } break;
      case 'moveShop': this.startTool({ k: 'moveShop', id: Number(x), rot: b().rot }); return;
      case 'menuOn': { const m = b().menu[y]; m.on = !m.on; break; }
      case 'evening': b().discountEvening = !b().discountEvening; break;
      case 'express': g.expressOrder(b(), y, 10); break;
      case 'placeFurn': this.startTool({ k: 'furn', shop: Number(x), def: y, rot: 0 }); return;
      case 'moveFurn': { const f = b().furniture.find((q) => q.id === Number(y)); if (f) this.startTool({ k: 'moveFurn', shop: Number(x), fid: f.id, rot: f.rot }); return; }
      case 'delFurn': { const f = b().furniture.find((q) => q.id === Number(y)); if (f) g.removeFurn(b(), f); break; }
      case 'upStation': { const f = b().furniture.find((q) => q.id === Number(y)); if (f) g.upgradeStation(b(), f); break; }
      case 'promo': g.launchPromo(b(), y); break;
      case 'openStaff': this.panel = 'staff'; this.tab.staff = 'hire'; break;
      case 'hire': { const c = g.candidates.find((q) => q.id === Number(x)); const sel = document.getElementById('hire-' + x) as HTMLSelectElement | null; if (c && sel) g.hire(c, Number(sel.value)); break; }
      case 'refreshCand': if (g.cash >= 20) { g.cash -= 20; g.today.other += 20; g.refreshCandidates(); } break;
      case 'fire': { const s = g.staff.get(Number(x)); if (s && confirm(`确定辞退 ${s.name}？`)) g.fire(s); break; }
      case 'toolShop': this.startTool({ k: 'shop', type: x as ShopType, rot: 0 }); return;
      case 'toolProp': this.startTool({ k: 'prop', def: x, rot: 0 }); return;
      case 'toolPave': this.startTool({ k: 'pave', on: x === '1' }); return;
      case 'moveProp': { const p = g.props.find((q) => q.id === Number(x)); if (p) this.startTool({ k: 'moveProp', id: p.id, rot: p.rot }); return; }
      case 'delProp': { const p = g.props.find((q) => q.id === Number(x)); if (p) { g.removeProp(p); this.view.selected = null; this.closePanel(); } return; }
      case 'buyParcel': { const p = g.parcels.find((q) => q.id === x); if (p && g.buyParcel(p)) { this.closeModal(); this.audio.coin(); } break; }
      case 'strategy': g.setStrategy(x as Strategy); break;
      case 'unlock': g.buyUnlock(x); break;
      case 'report': this.openReport(x); return;
      case 'quality': localStorage.setItem('lantern-quality', x); saveLocal(g); location.reload(); return;
      case 'tilt': this.view.engine.tiltShift = !this.view.engine.tiltShift; this.openSettings(); return;
      case 'cutaway': this.cycleCamera(); this.openSettings(); return;
      case 'save': saveLocal(g); g.toast('已保存到本机', 'good'); return;
      case 'export': {
        const blob = new Blob([serialize(g)], { type: 'application/json' });
        const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = `weiguangjie-day${g.day}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
        return;
      }
      case 'import': {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = async () => {
          const f = inp.files?.[0]; if (!f) return;
          try { const txt = await f.text(); deserialize(txt); localStorage.setItem('lantern-lane-save', txt); location.reload(); } catch (e) { alert('存档无法读取：' + (e as Error).message); }
        };
        inp.click(); return;
      }
      case 'newgame': if (confirm('确定重新开始？当前进度会被清除（可以先导出存档）。')) { clearLocal(); localStorage.removeItem('lantern-intro-seen'); location.href = location.pathname + '?new'; } return;
      case 'aiToggle': this.ai.setEnabled(!this.ai.cfg.enabled); this.openSettings(); return;
    }
    void el;
    this.renderPanel();
  }
  followId = 0;
  private input(k: string, arg: string, el: HTMLInputElement) {
    const g = this.game;
    const [x, y] = arg.split(':');
    const b = g.building(Number(x));
    switch (k) {
      case 'price': if (b) { b.menu[y].price = Number(el.value); const lab = el.parentElement?.querySelector('b'); if (lab) lab.textContent = money(Number(el.value)); } break;
      case 'target': if (b) { b.plan[y].target = Number(el.value); const lab = el.parentElement?.querySelector('b'); if (lab) lab.textContent = el.value; } break;
      case 'sup': if (b) b.plan[y].sup = el.value as SupplierId; break;
      case 'openH': if (b) b.openH = Math.min(Number(el.value), b.closeH - 4); this.renderPanel(); break;
      case 'closeH': if (b) b.closeH = Math.max(Number(el.value), b.openH + 4); this.renderPanel(); break;
      case 'assignShop': { const s = g.staff.get(Number(x)); if (s) g.assignStaff(s, Number(el.value), s.role); this.renderPanel(); break; }
      case 'assignRole': { const s = g.staff.get(Number(x)); if (s) g.assignStaff(s, s.shop, el.value as Role); this.renderPanel(); break; }
      case 'vol': this.audio.setVol(x as any, Number(el.value)); break;
      case 'aiEndpoint': this.ai.cfg.endpoint = el.value.trim(); this.ai.save(); break;
      case 'aiModel': this.ai.cfg.model = el.value.trim(); this.ai.save(); break;
      case 'aiKey': if (el.value && el.value !== '********') { this.ai.cfg.key = el.value.trim(); this.ai.save(); } break;
    }
  }

  // ------------------------------------------------------------ build tools
  private startTool(t: Tool) {
    this.tool = t;
    this.ghostKey = '';
    this.el.buildbar.style.display = 'flex';
    if (t.k === 'furn' || t.k === 'moveFurn') { this.view.cutaway = 'on'; const b = this.game.building(t.shop)!; const [fw, fd] = bFoot(b); this.view.rig.flyTo((b.ox + fw / 2) / RES, (b.oz + fd / 2) / RES + 0.5, 11); }
    if (t.k === 'shop') this.view.rig.flyTo(20, 15, 32);
    // keep the map clear while placing things on the street
    if (t.k === 'shop' || t.k === 'prop' || t.k === 'pave' || t.k === 'moveShop' || t.k === 'moveProp') { this.el.panel.style.display = 'none'; this.panel = null; }
  }
  cancelTool() {
    this.tool = null;
    this.lastPl = null;
    this.el.buildbar.style.display = 'none';
    if (this.ghost) { this.view.ghost.remove(this.ghost); this.ghost = null; }
    this.ghostKey = '';
    if (this.view.cutaway === 'on') this.view.cutaway = 'auto';
  }
  /** compute placement for the current tool at the hovered ground point */
  private placement(): { ok: string | null; ox: number; oz: number; rot: number; wx: number; wz: number; ry: number; extra?: any } | null {
    const g = this.game, t = this.tool, p = this.hoverPt;
    if (!t || !p) return null;
    if (t.k === 'shop' || t.k === 'moveShop') {
      const type = t.k === 'shop' ? t.type : g.building(t.id)!.type;
      const parcel = g.parcelAt(Math.floor(p.x), Math.floor(p.z));
      let ox: number, oz: number, rot = t.rot;
      if (parcel && parcel.id !== 'PLAZA' && t.k === 'shop') { const s = parcelSpot(g, type, parcel.id); ox = s.ox; oz = s.oz; rot = s.rot; }
      else {
        const bw = (t.k === 'moveShop' ? g.building(t.id)!.w : SHOPS[type].size.w) * RES, bd = (t.k === 'moveShop' ? g.building(t.id)!.d : SHOPS[type].size.d) * RES;
        const [fw, fd] = rot & 1 ? [bd, bw] : [bw, bd];
        ox = Math.round((p.x * RES - fw / 2) / RES) * RES; oz = Math.round((p.z * RES - fd / 2) / RES) * RES;
      }
      let ok: string | null;
      if (t.k === 'moveShop') { const b = g.building(t.id)!; ok = g.canPlaceBuilding(type, ox, oz, rot, b.id, b.w, b.d); }
      else { ok = g.canPlaceBuilding(type, ox, oz, rot); if (ok === '需要先购买这块地' && parcel && !parcel.owned) ok = `需要先购买 ${parcel.name}（${money(parcel.price)}）——点击即可购买`; }
      const w = t.k === 'moveShop' ? g.building(t.id)!.w : SHOPS[type].size.w, d = t.k === 'moveShop' ? g.building(t.id)!.d : SHOPS[type].size.d;
      const tmp = { ox, oz, w, d, rot } as Building;
      const o = bToWorld(tmp, 0, 0);
      return { ok, ox, oz, rot, wx: o.x, wz: o.z, ry: rot * Math.PI / 2, extra: { parcel } };
    }
    if (t.k === 'furn' || t.k === 'moveFurn') {
      const b = g.building(t.shop)!;
      const def = t.k === 'furn' ? t.def : b.furniture.find((f) => f.id === t.fid)!.def;
      const d = FURN[def];
      const [lx, lz] = worldToB(b, p.x, p.z);
      const [rw, rd] = t.rot & 1 ? [d.fd, d.fw] : [d.fw, d.fd];
      const x = Math.round(lx - rw / 2), z = Math.round(lz - rd / 2);
      let ok = t.k === 'furn' ? g.canPlaceFurn(b, def, x, z, t.rot) : g.canPlaceFurn(b, def, x, z, t.rot, t.fid);
      if (!ok) {
        const ck = `${b.id}:${def}:${x}:${z}:${t.rot}:${t.k === 'moveFurn' ? t.fid : 0}:${b.furniture.length}`;
        if (this.aisleCache.key !== ck) this.aisleCache = { key: ck, blocks: g.furnBlocksAisle(b, def, x, z, t.rot, t.k === 'moveFurn' ? t.fid : 0) };
        if (this.aisleCache.blocks) ok = '这样摆放会挡住通道或工作位';
      }
      // world centre
      const f = { def, x, z, rot: t.rot } as Furniture;
      const cx = x + rw / 2, cz = z + rd / 2;
      const wc = bToWorld(b, cx, cz);
      void f;
      return { ok, ox: x, oz: z, rot: t.rot, wx: wc.x, wz: wc.z, ry: ((t.rot + b.rot) & 3) * Math.PI / 2 };
    }
    if (t.k === 'prop' || t.k === 'moveProp') {
      const def = t.k === 'prop' ? t.def : g.props.find((q) => q.id === t.id)!.def;
      const d = PROPS[def];
      const [rw, rd] = t.rot & 1 ? [d.fd, d.fw] : [d.fw, d.fd];
      const x = Math.round(p.x * RES - rw / 2), z = Math.round(p.z * RES - rd / 2);
      const ok = t.k === 'prop' ? g.canPlaceProp(def, x, z, t.rot) : g.canPlaceProp(def, x, z, t.rot, t.id);
      return { ok, ox: x, oz: z, rot: t.rot, wx: (x + rw / 2) / RES, wz: (z + rd / 2) / RES, ry: t.rot * Math.PI / 2 };
    }
    if (t.k === 'pave') {
      const tx = Math.floor(p.x), tz = Math.floor(p.z);
      return { ok: g.ownedTile(tx, tz) ? null : '只能在自己的地块上铺路', ox: tx, oz: tz, rot: 0, wx: tx + 0.5, wz: tz + 0.5, ry: 0 };
    }
    return null;
  }
  private ghostMat = new THREE.MeshStandardMaterial({ color: 0x9fe09a, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0x2a6a2a, emissiveIntensity: 0.4 });
  private ghostBad = new THREE.MeshStandardMaterial({ color: 0xff8a7a, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0x6a1a1a, emissiveIntensity: 0.4 });
  private updateGhost() {
    const t = this.tool;
    if (!t) return;
    const g = this.game;
    const pl = this.placement();
    this.lastPl = pl;
    const key = JSON.stringify(t);
    if (key !== this.ghostKey) {
      if (this.ghost) this.view.ghost.remove(this.ghost);
      let obj: THREE.Object3D;
      if (t.k === 'shop' || t.k === 'moveShop') {
        const type = t.k === 'shop' ? t.type : g.building(t.id)!.type;
        const w = t.k === 'moveShop' ? g.building(t.id)!.w : SHOPS[type].size.w, d = t.k === 'moveShop' ? g.building(t.id)!.d : SHOPS[type].size.d;
        const grp = new THREE.Group();
        const box = new THREE.Mesh(new THREE.BoxGeometry(w, 1.8, d), this.ghostMat); box.position.set(w / 2, 0.9, d / 2); grp.add(box);
        const door = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.7, 4), this.ghostMat); door.rotation.x = Math.PI / 2; door.position.set(w / 2, 0.3, d + 0.6); grp.add(door);
        obj = grp;
      } else if (t.k === 'furn' || t.k === 'moveFurn') {
        const b = g.building(t.shop)!;
        const def = t.k === 'furn' ? t.def : b.furniture.find((f) => f.id === t.fid)!.def;
        const fake = { id: -1, def, x: 0, z: 0, rot: 0, tier: 1, broken: false, stock: {}, stockQ: {}, products: [], occ: [], dirty: false, dishes: [], bake: null } as Furniture;
        obj = buildFurniture(b, fake, b.type).group;
      } else if (t.k === 'prop' || t.k === 'moveProp') {
        obj = buildProp(t.k === 'prop' ? t.def : g.props.find((q) => q.id === t.id)!.def, 1).group;
      } else {
        obj = new THREE.Mesh(new THREE.BoxGeometry(1, 0.06, 1), this.ghostMat);
      }
      obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = this.ghostMat; m.castShadow = false; } });
      this.ghost = obj;
      this.view.ghost.add(obj);
      this.ghostKey = key;
    }
    if (!this.ghost) return;
    if (!pl) { this.ghost.visible = false; this.renderBuildbar(null); return; }
    this.ghost.visible = true;
    const y = t.k === 'furn' || t.k === 'moveFurn' ? 0.1 : this.view.heightAt(pl.wx, pl.wz) + 0.01;
    this.ghost.position.set(pl.wx, y, pl.wz);
    this.ghost.rotation.y = pl.ry;
    const mat = pl.ok ? this.ghostBad : this.ghostMat;
    this.ghost.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = mat; });
    this.renderBuildbar(pl);
  }
  private renderBuildbar(pl: { ok: string | null } | null) {
    const t = this.tool!;
    const g = this.game;
    let what = '', cost = 0;
    if (t.k === 'shop') { what = '建造 ' + SHOPS[t.type].name; cost = SHOPS[t.type].cost; }
    if (t.k === 'moveShop') { const b = g.building(t.id)!; what = '搬迁 ' + b.name; cost = b.type === 'stall' ? 20 : Math.round(SHOPS[b.type].cost * 0.12); }
    if (t.k === 'furn') { what = '摆放 ' + FURN[t.def].name; cost = FURN[t.def].cost; }
    if (t.k === 'moveFurn') what = '移动家具';
    if (t.k === 'prop') { what = '放置 ' + PROPS[t.def].name; cost = PROPS[t.def].cost; }
    if (t.k === 'moveProp') what = '移动设施';
    if (t.k === 'pave') { what = t.on ? '铺石板路（按住拖动）' : '拆除路面'; cost = t.on ? 6 : 0; }
    const msg = pl ? (pl.ok ? `<span class="bad">${esc(pl.ok)}</span>` : '<span class="good">可以放在这里</span>') : '<span class="muted">把鼠标移到地面上</span>';
    const html = `<b>${what}</b>${cost ? ` <span class="pill">${money(cost)}</span>` : ''} ${msg} <span class="tiny muted">R 旋转 · 右键/Esc 取消</span><button class="btn small" data-act="rotTool">↻</button><button class="btn small" data-act="cancelTool">取消</button>`;
    if (this.el.buildbar.dataset.html !== html) { this.el.buildbar.innerHTML = html; this.el.buildbar.dataset.html = html; }
    if (!this.el.buildbar.dataset.bound) {
      this.el.buildbar.dataset.bound = '1';
      this.el.buildbar.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
        if (!a) return;
        if (a.dataset.act === 'cancelTool') this.cancelTool();
        if (a.dataset.act === 'rotTool' && this.tool && 'rot' in this.tool) { this.tool.rot = (this.tool.rot + 1) & 3; this.ghostKey = ''; }
      });
    }
  }
  private applyTool(sx: number, sy: number) {
    const g = this.game, t = this.tool!;
    // commit exactly where the ghost was shown (the camera may still be gliding);
    // touch has no hover, so fall back to the tapped point
    const sameSpot = Math.hypot(sx - this.hoverScreen.x, sy - this.hoverScreen.y) <= 6 && !!this.lastPl;
    if (!sameSpot) this.hoverPt = this.view.groundPoint(sx, sy);
    const pl = sameSpot ? this.lastPl : this.placement();
    if (!pl) return;
    if (t.k === 'shop' && pl.ok && pl.extra?.parcel && !pl.extra.parcel.owned) { this.openParcel(pl.extra.parcel.id); return; }
    if (pl.ok) { g.toast(pl.ok, 'bad'); this.audio.thud(); return; }
    let done = false;
    switch (t.k) {
      case 'shop': done = !!g.buildShop(t.type, pl.ox, pl.oz, pl.rot); if (done) this.audio.build(); break;
      case 'moveShop': done = g.moveBuilding(g.building(t.id)!, pl.ox, pl.oz, pl.rot); break;
      case 'furn': done = g.placeFurn(g.building(t.shop)!, t.def, pl.ox, pl.oz, pl.rot); if (done) { this.audio.place(); if (g.cash >= FURN[t.def].cost) { this.renderPanel(); return; } } break;
      case 'moveFurn': { const b = g.building(t.shop)!; const f = b.furniture.find((q) => q.id === t.fid)!; done = g.moveFurn(b, f, pl.ox, pl.oz, pl.rot); if (done) this.audio.place(); break; }
      case 'prop': done = g.placeProp(t.def, pl.ox, pl.oz, pl.rot); if (done) { this.audio.place(); if (g.cash >= PROPS[t.def].cost) return; } break;
      case 'moveProp': { const p = g.props.find((q) => q.id === t.id)!; done = g.moveProp(p, pl.ox, pl.oz, pl.rot); if (done) this.audio.place(); break; }
      case 'pave': g.pave(pl.ox, pl.oz, t.on); this.paintDrag = true; setTimeout(() => (this.paintDrag = false), 50); return;
    }
    if (done) this.cancelTool();
    this.renderPanel();
  }
}

export { propCenter, W, D };
