// Fully procedural WebAudio: ambience beds, generative music, positional-ish SFX.
// Nothing is downloaded; every sound is synthesised at runtime.
import type { Game } from '../sim/game';
import type { View } from '../render/view';

type VolKey = 'music' | 'amb' | 'sfx';
// pentatonic (gong mode) degrees in semitones
const PENTA = [0, 2, 4, 7, 9];
const CHORDS_DAY = [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]]; // I vi IV V (as semitones from tonic)
const CHORDS_NIGHT = [[-3, 0, 4], [5, 9, 12], [0, 4, 7], [2, 5, 9]];

export class Audio {
  ctx: AudioContext | null = null;
  vol: Record<VolKey, number> = { music: 0.45, amb: 0.6, sfx: 0.7 };
  private bus: Record<VolKey, GainNode> = {} as any;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private beds: Record<string, { g: GainNode; f?: BiquadFilterNode }> = {};
  private nextBeat = 0;
  private beat = 0;
  private lastFx: Record<string, number> = {};
  private birdT = 0;
  private cricketT = 0;
  private reverb!: ConvolverNode;
  private listen = { x: 20, z: 17, d: 14 };

  constructor() {
    try {
      const v = JSON.parse(localStorage.getItem('lantern-audio') ?? 'null');
      if (v) Object.assign(this.vol, v);
    } catch { /* ignore */ }
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    for (const k of ['music', 'amb', 'sfx'] as VolKey[]) { const g = ctx.createGain(); g.gain.value = this.vol[k]; g.connect(this.master); this.bus[k] = g; }
    // noise buffer (pink-ish)
    const len = ctx.sampleRate * 3;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.029591; b1 = 0.985 * b1 + w * 0.032534; b2 = 0.95 * b2 + w * 0.048056; d[i] = (b0 + b1 + b2 + w * 0.05) * 0.9; }
    // small room reverb from decaying noise
    const rl = ctx.sampleRate * 2.2;
    const ir = ctx.createBuffer(2, rl, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); for (let i = 0; i < rl; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 3.2); }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    const rg = ctx.createGain(); rg.gain.value = 0.32;
    this.reverb.connect(rg).connect(this.bus.music);
    // ambience beds
    this.bed('wind', 'lowpass', 380, 0.0);
    this.bed('street', 'bandpass', 700, 0.0, 0.6);
    this.bed('crowd', 'bandpass', 420, 0.0, 1.4);
    this.bed('rain', 'highpass', 2200, 0.0);
    this.bed('water', 'lowpass', 600, 0.0);
    this.nextBeat = ctx.currentTime + 0.5;
  }

  private bed(name: string, type: BiquadFilterType, freq: number, gain: number, q = 0.7) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(this.bus.amb);
    src.start(ctx.currentTime + Math.random());
    this.beds[name] = { g, f };
  }
  private setBed(name: string, v: number, freq?: number) {
    const b = this.beds[name]; if (!b || !this.ctx) return;
    b.g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.8);
    if (freq && b.f) b.f.frequency.setTargetAtTime(freq, this.ctx.currentTime, 1.5);
  }

  setVol(k: VolKey, v: number) {
    this.vol[k] = v;
    if (this.ctx) this.bus[k].gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
    localStorage.setItem('lantern-audio', JSON.stringify(this.vol));
  }

  // ------------------------------------------------------------- per frame
  update(g: Game, view: View) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const rig = view.rig;
    this.listen = { x: rig.target.x, z: rig.target.z, d: rig.smoothedDist };
    const near = Math.max(0.25, Math.min(1, 18 / this.listen.d));
    const h = g.hour;
    const day = h > 6 && h < 20;
    // customers near the camera target -> crowd murmur
    let crowd = 0;
    for (const a of g.agents.values()) { if (a.kind !== 'customer') continue; const dx = a.x - this.listen.x, dz = a.z - this.listen.z; if (dx * dx + dz * dz < 120) crowd++; }
    const paused = g.paused ? 0.35 : 1;
    this.setBed('crowd', Math.min(0.22, crowd * 0.012) * near * paused, 380 + Math.min(crowd, 25) * 6);
    this.setBed('street', (day ? 0.05 : 0.02) * paused);
    this.setBed('wind', (0.03 + g.cloud * 0.05 + (g.weather === 'storm' ? 0.1 : 0)) * paused, 300 + g.cloud * 300);
    this.setBed('rain', g.rain * 0.22 * paused, 1800 + g.rain * 1500);
    const canal = Math.max(0, 1 - Math.abs(this.listen.z - 26) / 10);
    this.setBed('water', 0.06 * canal * near * paused);
    // birds by day, crickets at night
    if (!g.paused && g.rain < 0.3 && g.season !== 3) {
      if (h > 5.5 && h < 18.5 && t > this.birdT) { this.birdT = t + 1.5 + Math.random() * 5; this.bird(); }
      if ((h > 20 || h < 4.5) && t > this.cricketT) { this.cricketT = t + 0.6 + Math.random() * 1.6; this.cricket(); }
    }
    // generative music scheduler (look-ahead)
    const tempo = day ? 76 : 60;
    const spb = 60 / tempo / 2; // eighth notes
    while (this.nextBeat < t + 0.25) {
      this.music(this.nextBeat, this.beat, g, spb);
      this.nextBeat += spb * (this.beat % 2 ? 0.92 : 1.08); // gentle swing
      this.beat++;
    }
  }

  private tone(when: number, freq: number, dur: number, vol: number, type: OscillatorType, bus: GainNode, attack = 0.01, verb = 0) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(bus);
    if (verb) { const s = ctx.createGain(); s.gain.value = verb; g.connect(s).connect(this.reverb); }
    o.start(when); o.stop(when + dur + 0.05);
    return o;
  }
  /** plucked string: bright attack, a bit of detuned partials */
  private pluck(when: number, freq: number, vol: number, dur = 1.4) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq * 8, when); f.frequency.exponentialRampToValueAtTime(freq * 1.5, when + dur * 0.6);
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(vol, when + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    f.connect(g).connect(this.bus.music);
    const s = ctx.createGain(); s.gain.value = 0.5; g.connect(s).connect(this.reverb);
    for (const [m, a, ty] of [[1, 1, 'triangle'], [2.003, 0.35, 'sine'], [3.01, 0.12, 'sine']] as [number, number, OscillatorType][]) {
      const o = ctx.createOscillator(); o.type = ty; o.frequency.value = freq * m;
      const og = ctx.createGain(); og.gain.value = a;
      o.connect(og).connect(f); o.start(when); o.stop(when + dur + 0.05);
    }
  }
  private music(when: number, beat: number, g: Game, spb: number) {
    const h = g.hour;
    const night = h < 6 || h > 20;
    if (g.paused && beat % 2) return;
    const bar = Math.floor(beat / 8);
    const chords = night ? CHORDS_NIGHT : CHORDS_DAY;
    const ch = chords[bar % 4];
    const root = night ? 220 * Math.pow(2, -2 / 12) : 261.63 * Math.pow(2, (g.season === 1 ? 2 : g.season === 3 ? -3 : 0) / 12);
    const st = (s: number) => root * Math.pow(2, s / 12);
    const pos = beat % 8;
    // soft pad / bass on downbeat
    if (pos === 0) {
      this.tone(when, st(ch[0] - 12), spb * 7.5, 0.05, 'sine', this.bus.music, 0.3, 0.2);
      for (const n of ch) this.tone(when, st(n), spb * 7, 0.012, 'triangle', this.bus.music, 0.8, 0.6);
    }
    if (pos === 4 && !night) this.tone(when, st(ch[0] - 12 + 7), spb * 3.5, 0.035, 'sine', this.bus.music, 0.05, 0.2);
    // melody: pentatonic random walk, sparse; denser on busy days
    const busy = Math.min(1, g.today.visitors / 120);
    const pPlay = night ? 0.28 : 0.38 + busy * 0.2;
    // deterministic-ish random so phrases repeat a little
    const rnd = fract(Math.sin((bar % 8) * 12.9898 + pos * 78.233) * 43758.5453);
    if (rnd < pPlay || pos === 0) {
      const deg = Math.floor(fract(rnd * 7.31 + bar * 0.37) * 8);
      const oct = Math.floor(deg / 5);
      const semi = PENTA[deg % 5] + oct * 12 + (night ? 0 : 12);
      this.pluck(when, st(semi), night ? 0.05 : 0.065, night ? 2.2 : 1.4);
    }
    // gentle wood-block tick on the street in the evening market
    if (!night && h > 17 && pos % 4 === 2) this.tick(when, 0.02);
  }
  private tick(when: number, vol: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 8;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.08);
    src.connect(f).connect(g).connect(this.bus.music); src.start(when, Math.random()); src.stop(when + 0.1);
  }
  private bird() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const n = 2 + Math.floor(Math.random() * 4);
    const base = 2600 + Math.random() * 1600;
    const pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.bus.amb);
    for (let i = 0; i < n; i++) {
      const w = t + i * (0.09 + Math.random() * 0.05);
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(base, w); o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), w + 0.05); o.frequency.exponentialRampToValueAtTime(base * 0.8, w + 0.08);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, w); g.gain.exponentialRampToValueAtTime(0.025, w + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, w + 0.085);
      o.connect(g).connect(pan); o.start(w); o.stop(w + 0.1);
    }
  }
  private cricket() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.bus.amb);
    for (let i = 0; i < 3; i++) {
      const w = t + i * 0.07;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 4400 + Math.random() * 200;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, w); g.gain.exponentialRampToValueAtTime(0.006, w + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, w + 0.04);
      o.connect(g).connect(pan); o.start(w); o.stop(w + 0.05);
    }
  }
  private burst(when: number, dur: number, vol: number, type: BiquadFilterType, freq: number, q = 1, bus = this.bus.sfx) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(vol, when + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(f).connect(g).connect(bus); src.start(when, Math.random() * 2); src.stop(when + dur + 0.05);
  }

  // ------------------------------------------------------------- SFX
  private ok(kind: string, gap: number) {
    if (!this.ctx || this.ctx.state !== 'running') return false;
    const t = this.ctx.currentTime;
    if ((this.lastFx[kind] ?? -9) > t - gap) return false;
    this.lastFx[kind] = t; return true;
  }
  /** distance attenuation relative to what the camera looks at */
  private att(e?: { x: number; z: number }) {
    if (!e) return 1;
    const d = Math.hypot(e.x - this.listen.x, e.z - this.listen.z);
    return Math.max(0, 1 - d / (8 + this.listen.d * 0.6)) * Math.min(1, 20 / this.listen.d);
  }
  fx(kind: string, e?: { x: number; z: number }) {
    if (!this.ctx) return;
    const a = this.att(e);
    if (a < 0.05) return;
    const t = this.ctx.currentTime;
    switch (kind) {
      case 'coin': if (this.ok('coin', 0.12)) { this.tone(t, 1568, 0.18, 0.06 * a, 'sine', this.bus.sfx); this.tone(t + 0.06, 2093, 0.3, 0.05 * a, 'sine', this.bus.sfx); } break;
      case 'refund': case 'crash': if (this.ok(kind, 0.3)) { this.burst(t, 0.25, 0.12 * a, 'bandpass', 3000, 2); this.tone(t, 180, 0.2, 0.06 * a, 'triangle', this.bus.sfx); } break;
      case 'regular': if (this.ok(kind, 0.5)) { this.tone(t, 1318, 0.4, 0.04 * a, 'sine', this.bus.sfx); this.tone(t + 0.1, 1760, 0.5, 0.04 * a, 'sine', this.bus.sfx); } break;
      case 'hammer': case 'build': if (this.ok('hammer', 0.25)) { this.burst(t, 0.06, 0.18 * a, 'bandpass', 900, 3); this.tone(t, 220, 0.08, 0.06 * a, 'square', this.bus.sfx); } break;
      case 'built': case 'upgrade': case 'stage': this.fanfare(kind === 'stage'); break;
      case 'place': this.place(); break;
      case 'ding': case 'ready': if (this.ok('ding', 0.3)) this.tone(t, 2637, 0.6, 0.035 * a, 'sine', this.bus.sfx); break;
      case 'delivery': if (this.ok(kind, 1)) { this.tone(t, 523, 0.15, 0.05 * a, 'square', this.bus.sfx); this.tone(t + 0.18, 523, 0.15, 0.05 * a, 'square', this.bus.sfx); } break;
      case 'sizzle': if (this.ok(kind, 0.8)) this.burst(t, 0.9, 0.05 * a, 'highpass', 4000, 0.5); break;
      case 'steam': if (this.ok(kind, 1)) this.burst(t, 0.7, 0.04 * a, 'bandpass', 2500, 0.6); break;
      case 'wash': if (this.ok(kind, 1)) this.burst(t, 0.5, 0.04 * a, 'lowpass', 900, 1); break;
      case 'buyland': this.coin(); break;
      case 'event': this.bell(); break;
    }
  }
  click() { if (this.ok('click', 0.04)) this.tick(this.ctx!.currentTime, 0.05); }
  coin() { if (!this.ctx) return; const t = this.ctx.currentTime; [1318, 1568, 2093].forEach((f, i) => this.tone(t + i * 0.07, f, 0.35, 0.05, 'sine', this.bus.sfx)); }
  chime() { if (!this.ok('chime', 0.4)) return; const t = this.ctx!.currentTime; this.tone(t, 1046, 0.6, 0.035, 'sine', this.bus.sfx, 0.01, 0.3); this.tone(t + 0.08, 1568, 0.8, 0.03, 'sine', this.bus.sfx, 0.01, 0.3); }
  bell() { if (!this.ok('bell', 1)) return; const t = this.ctx!.currentTime; this.tone(t, 880, 1.4, 0.05, 'sine', this.bus.sfx, 0.005, 0.4); this.tone(t, 880 * 2.76, 0.8, 0.015, 'sine', this.bus.sfx, 0.005, 0.4); }
  thud() { if (!this.ok('thud', 0.3)) return; const t = this.ctx!.currentTime; this.tone(t, 140, 0.25, 0.08, 'sine', this.bus.sfx); this.tone(t + 0.1, 110, 0.3, 0.06, 'sine', this.bus.sfx); }
  build() { if (!this.ctx) return; const t = this.ctx.currentTime; for (let i = 0; i < 3; i++) { this.burst(t + i * 0.16, 0.06, 0.16, 'bandpass', 800, 3); } }
  place() { if (!this.ok('place', 0.1)) return; const t = this.ctx!.currentTime; this.burst(t, 0.12, 0.14, 'lowpass', 500, 1); this.tone(t, 160, 0.12, 0.05, 'sine', this.bus.sfx); }
  private fanfare(big: boolean) {
    if (!this.ok('fanfare', 1.5)) return;
    const t = this.ctx!.currentTime;
    const notes = big ? [523, 659, 784, 1046, 1318] : [659, 784, 1046];
    notes.forEach((f, i) => this.pluck(t + i * 0.11, f, 0.08, 1.6));
    if (big) this.tone(t + 0.55, 261, 2, 0.05, 'triangle', this.bus.sfx, 0.05, 0.5);
  }
}

function fract(x: number) { return x - Math.floor(x); }
