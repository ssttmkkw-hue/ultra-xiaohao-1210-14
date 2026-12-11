// Optional AI narrative layer. OFF by default; the game never depends on it.
// The model only writes flavour text (order titles / stories). Every number
// (items, quantities, reward, due time) is decided by the rule-based generator
// in sim/events.ts, and the model's output is schema-checked before use.
import type { Game } from '../sim/game';
import { makeSpecialOrder } from '../sim/events';
import { SHOPS } from '../sim/defs';

export interface AIConfig { enabled: boolean; endpoint: string; model: string; key: string }
const KEY = 'lantern-ai';

export class AIDirector {
  cfg: AIConfig = { enabled: false, endpoint: '', model: 'gpt-4o-mini', key: '' };
  status = '未启用';
  private lastDay = -1;
  private busy = false;
  private failures = 0;

  constructor(private game: Game) {
    try { const c = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (c) Object.assign(this.cfg, c); } catch { /* */ }
    if (this.cfg.enabled) this.status = '待命';
  }
  save() { localStorage.setItem(KEY, JSON.stringify(this.cfg)); }
  setEnabled(on: boolean) {
    this.cfg.enabled = on && !!this.cfg.endpoint && !!this.cfg.key;
    this.status = this.cfg.enabled ? '待命' : on ? '请先填写接口地址和密钥' : '未启用';
    this.save();
  }

  /** once per in-game day (around 10:00) ask for one narrative special order */
  update(_dt: number) {
    const g = this.game;
    if (!this.cfg.enabled || this.busy || this.failures >= 3) return;
    if (g.day === this.lastDay || g.hour < 10 || g.hour > 16) return;
    const shops = g.shops().filter((b) => b.type !== 'stall' && b.construct <= 0);
    if (!shops.length) return;
    this.lastDay = g.day;
    const b = shops[Math.floor(Math.random() * shops.length)];
    this.busy = true; this.status = '生成中…';
    this.ask(`你在为一个温馨的街区经营游戏写一条顾客的特别委托。店铺：「${b.name}」（${SHOPS[b.type].name}），季节：${['春', '夏', '秋', '冬'][g.season]}。
只输出 JSON：{"title":"不超过10个汉字的标题","desc":"不超过50个汉字的一句话，说明是谁、为什么需要"}。不要写价格、数量或时间。`)
      .then((txt) => {
        const o = parseStrict(txt);
        if (!o) throw new Error('输出不符合格式');
        makeSpecialOrder(g, 'ai', { shop: b.id, title: o.title, desc: o.desc });
        this.status = '最近一次生成成功'; this.failures = 0;
      })
      .catch((e) => { this.failures++; this.status = '失败：' + String(e.message ?? e).slice(0, 40) + (this.failures >= 3 ? '（已暂停）' : ''); })
      .finally(() => { this.busy = false; });
  }

  private async ask(prompt: string): Promise<string> {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(this.cfg.endpoint, {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.cfg.key },
        body: JSON.stringify({ model: this.cfg.model, messages: [{ role: 'user', content: prompt }], temperature: 0.9, max_tokens: 160 }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      return String(j?.choices?.[0]?.message?.content ?? '');
    } finally { clearTimeout(to); }
  }
}

/** accept only {title, desc} with short plain strings */
export function parseStrict(txt: string): { title: string; desc: string } | null {
  const m = txt.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const clean = (s: unknown, max: number) => typeof s === 'string' ? s.replace(/[<>{}\n\r]/g, '').trim().slice(0, max) : '';
    const title = clean(o.title, 14), desc = clean(o.desc, 70);
    if (title.length < 2 || desc.length < 6) return null;
    return { title, desc };
  } catch { return null; }
}
