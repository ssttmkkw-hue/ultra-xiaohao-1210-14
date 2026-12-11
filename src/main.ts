import './ui/style.css';
import { Game } from './sim/game';
import { View } from './render/view';
import { AutoPlayer } from './sim/autoplay';
import { loadLocal } from './sim/save';
import { UI } from './ui/ui';

const params = new URLSearchParams(location.search);
const qParam = params.get('q');
const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 600;
const savedQ = localStorage.getItem('lantern-quality');
const quality = (qParam !== null ? Number(qParam) : savedQ !== null ? Number(savedQ) : isMobile ? 1 : 2) as 0 | 1 | 2;

let game: Game;
const loaded = params.has('new') ? null : loadLocal();
if (loaded) { game = loaded; game.prewarm(); }
else { game = new Game(Number(params.get('seed') ?? Date.now() % 100000)); game.newGame(); }

// test hooks: fast-forward with the scripted player (used for automated visual checks)
const ff = Number(params.get('ff') ?? 0);
if (ff > 0) {
  const ap = new AutoPlayer(game);
  game.speed = 4;
  const endT = game.time + ff * 1440;
  while (game.time < endT) {
    game.update(0.1);
    if (Math.random() < 0.05) ap.tick();
  }
  game.speed = 1;
}
if (params.has('hour')) {
  const h = Number(params.get('hour'));
  const ap = new AutoPlayer(game);
  game.speed = 4;
  let guard = 0;
  while (Math.abs(game.hour - h) > 0.1 && guard++ < 100000) { game.update(0.05); if (Math.random() < 0.05) ap.tick(); }
  game.speed = 1;
}
if (params.has('weather')) { game.weather = params.get('weather') as any; game.weatherPlan = [{ from: 0, to: 24.5, kind: game.weather }]; }

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const view = new View(game, canvas, quality);
const ui = new UI(game, view, quality);
(window as any).__game = game; (window as any).__view = view; (window as any).__ui = ui;

function resize() { view.engine.resize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let fpsAcc = 0, fpsN = 0, lowFor = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.update(dt);
  view.update(dt);
  ui.update(dt);
  // dynamic resolution: keep frame time reasonable on weaker devices
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 2) {
    const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    (window as any).__fps = fps;
    const target = isMobile ? 28 : 50;
    if (fps < target) lowFor++; else lowFor = Math.max(0, lowFor - 1);
    if (lowFor >= 2 && view.engine.dynScale > 0.6) { view.engine.dynScale -= 0.1; resize(); lowFor = 0; }
    else if (fps > target + 12 && view.engine.dynScale < 1) { view.engine.dynScale = Math.min(1, view.engine.dynScale + 0.05); resize(); }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
document.getElementById('boot')?.classList.add('gone');
