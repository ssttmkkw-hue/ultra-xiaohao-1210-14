declare const process: { argv: string[] };
// Headless simulation: plays the game with a simple scripted "player" to test the economy and
// find stuck agents / negative stock / duplicate tasks. Run: npm run simulate -- [days] [strategy]
import { Game } from '../src/sim/game';
import { serialize, deserialize } from '../src/sim/save';
import { invCount } from '../src/sim/building';
import { AutoPlayer } from '../src/sim/autoplay';

const days = Number(process.argv[2] ?? 6);
const policy = process.argv[3] ?? 'normal';
const g = new Game(Number(process.argv[4] ?? 7));
g.newGame();

const log = (...a: unknown[]) => console.log(`[D${g.day} ${String(Math.floor(g.hour)).padStart(2, '0')}:${String(Math.floor((g.hour % 1) * 60)).padStart(2, '0')}]`, ...a);
let realSec = 0;
const milestones: Record<string, number> = {};
const mark = (k: string) => { if (!(k in milestones)) { milestones[k] = realSec; log('MILESTONE', k, `@${(realSec / 60).toFixed(1)}min real`); } };

const ap = new AutoPlayer(g, policy);
ap.log = log;
ap.onMark = mark;

const dt = 1 / 30;
let lastDay = g.day;
const issues: string[] = [];
while (g.day <= days) {
  g.speed = 4;
  const night = g.hour >= 0.5 && g.hour < 5.5 && g.customers.size === 0 ? 8 : 1;
  const t0 = g.time;
  g.update(dt);
  realSec += (g.time - t0) / 4 / night;
  if (g.totalSales >= 1) mark('first sale');
  // player policy every game hour-ish
  if (Math.random() < 0.02) ap.tick();
  // invariants
  for (const b of g.buildings) {
    for (const bt of b.inv) if (bt.qty < 0) issues.push(`neg inv ${b.name} ${bt.ing}`);
    for (const f of b.furniture) for (const [k, v] of Object.entries(f.stock)) if (v < 0) issues.push(`neg stock ${b.name} ${k}`);
  }
  const claimed = new Map<number, number>();
  for (const t of g.tasks) if (t.claimed) { claimed.set(t.claimed, (claimed.get(t.claimed) ?? 0) + 1); }
  for (const [sid, n] of claimed) if (n > 1) issues.push(`staff ${sid} claimed ${n} tasks`);
  if (g.day !== lastDay) {
    lastDay = g.day;
    const r = g.reports[g.reports.length - 1];
    log(`REPORT day ${r.day}: rev ¥${r.rev} cogs ${r.cogs} buy ${r.purchase} wages ${r.wages} maint ${r.maint} waste ${r.waste} other ${r.other} | served ${r.served} lost ${r.lost} sat ${r.sat} rep ${r.rep} visitors ${r.visitors} | cash ¥${r.cash} stage ${g.stage}`);
    for (const b of g.buildings) {
      const h = b.history[b.history.length - 1];
      if (h) log(`   ${b.name} L${b.level}: rev ${Math.round(h.rev)} served ${h.served} lost ${h.lost} ${JSON.stringify(h.lostReasons)} sat ${h.satN ? Math.round(h.satSum / h.satN) : '-'} rep ${b.rep.toFixed(0)} staff ${b.staff.length} inv ${b.inv.reduce((a, x) => a + x.qty, 0)}`);
    }
    // stuck agents check
    let stuck = 0;
    for (const c of g.customers.values()) if (g.time - c.stateT > 300) stuck++;
    if (stuck) log('long-state customers', stuck, [...g.customers.values()].filter((c) => g.time - c.stateT > 300).map((c) => c.state).join(','));
    // save/load roundtrip
    const s = serialize(g);
    const g2 = deserialize(s);
    if (Math.abs(g2.cash - g.cash) > 0.01) issues.push('save cash mismatch');
  }
}
log('milestones (real minutes @1x):', Object.fromEntries(Object.entries(milestones).map(([k, v]) => [k, +(v / 60).toFixed(1)])));
log('issues:', issues.length ? [...new Set(issues)].slice(0, 20) : 'none');
log('final cash', Math.round(g.cash), 'stage', g.stage, 'regulars', g.regulars.length, 'reviews', g.reviews.length, 'events', g.events.map((e) => e.kind));
void invCount;
