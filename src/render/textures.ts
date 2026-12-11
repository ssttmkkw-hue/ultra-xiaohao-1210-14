// Procedural canvas textures: hand-painted feel, neutral tones so vertex colours can tint them.
import * as THREE from 'three';
import { RNG } from '../sim/rng';

const cache = new Map<string, THREE.Texture>();
export let maxAniso = 4;
export function setAniso(n: number) { maxAniso = n; }

function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = maxAniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
function memo(key: string, f: () => THREE.Texture) {
  let t = cache.get(key);
  if (!t) { t = f(); cache.set(key, t); }
  return t;
}
function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amt: number, rng: RNG, size = 1) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
    const n = (rng.next() - 0.5) * amt;
    for (let yy = 0; yy < size && y + yy < h; yy++) for (let xx = 0; xx < size && x + xx < w; xx++) {
      const i = ((y + yy) * w + x + xx) * 4;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
  }
  ctx.putImageData(img, 0, 0);
}
function blotches(ctx: CanvasRenderingContext2D, w: number, h: number, n: number, rng: RNG, color: string, rmin: number, rmax: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    const x = rng.range(0, w), y = rng.range(0, h), r = rng.range(rmin, rmax);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color.replace('A', String(alpha)));
    g.addColorStop(1, color.replace('A', '0'));
    ctx.fillStyle = g;
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { ctx.save(); ctx.translate(ox, oy); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
  }
}

export function woodTex(): THREE.Texture {
  return memo('wood', () => {
    const S = 512, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(11);
    ctx.fillStyle = '#e9d6bd'; ctx.fillRect(0, 0, S, S);
    // grain lines along X
    for (let i = 0; i < 140; i++) {
      const y = rng.range(0, S);
      ctx.strokeStyle = `rgba(120,80,45,${rng.range(0.05, 0.22)})`;
      ctx.lineWidth = rng.range(0.6, 2.4);
      ctx.beginPath();
      const amp = rng.range(1, 5), f = rng.range(0.005, 0.02), ph = rng.range(0, 6);
      for (let x = -4; x <= S + 4; x += 8) ctx.lineTo(x, y + Math.sin(x * f + ph) * amp);
      ctx.stroke();
    }
    // knots
    for (let i = 0; i < 4; i++) {
      const x = rng.range(0, S), y = rng.range(0, S);
      for (let r = 10; r > 1; r -= 2) { ctx.strokeStyle = `rgba(110,70,40,${0.12})`; ctx.beginPath(); ctx.ellipse(x, y, r * 2.4, r, 0, 0, Math.PI * 2); ctx.stroke(); }
    }
    noise(ctx, S, S, 14, rng, 2);
    return tex(c);
  });
}

export function plankTex(): THREE.Texture {
  return memo('plank', () => {
    const S = 512, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(5);
    const rows = 8, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rng.range(0, 200);
      while (x < S) {
        const len = rng.range(140, 300);
        const v = rng.range(-18, 18);
        ctx.fillStyle = `rgb(${226 + v},${200 + v},${168 + v})`;
        ctx.fillRect(x, r * rh, len, rh);
        for (let i = 0; i < 8; i++) {
          ctx.strokeStyle = `rgba(120,80,45,${rng.range(0.05, 0.16)})`; ctx.lineWidth = rng.range(0.5, 1.5);
          const yy = r * rh + rng.range(3, rh - 3);
          ctx.beginPath(); ctx.moveTo(x, yy); ctx.bezierCurveTo(x + len * 0.3, yy + rng.range(-3, 3), x + len * 0.6, yy + rng.range(-3, 3), x + len, yy); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(70,45,25,0.55)'; ctx.fillRect(x, r * rh, 2, rh);
        x += len;
      }
      ctx.fillStyle = 'rgba(60,40,20,0.5)'; ctx.fillRect(0, r * rh, S, 2);
    }
    noise(ctx, S, S, 10, rng, 2);
    return tex(c);
  });
}

export function plasterTex(): THREE.Texture {
  return memo('plaster', () => {
    const S = 512, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(3);
    ctx.fillStyle = '#f2eee6'; ctx.fillRect(0, 0, S, S);
    blotches(ctx, S, S, 60, rng, 'rgba(160,140,120,A)', 20, 90, 0.07);
    blotches(ctx, S, S, 40, rng, 'rgba(255,255,255,A)', 10, 60, 0.12);
    noise(ctx, S, S, 16, rng, 1);
    // fine cracks
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = 'rgba(120,100,90,0.15)'; ctx.lineWidth = 0.8;
      let x = rng.range(0, S), y = rng.range(0, S);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += rng.range(-14, 14); y += rng.range(2, 12); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    return tex(c);
  });
}

export function brickTex(): THREE.Texture {
  return memo('brick', () => {
    const S = 512, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(9);
    ctx.fillStyle = '#d9d0c4'; ctx.fillRect(0, 0, S, S);
    const rows = 16, bh = S / rows, bw = S / 4;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let i = -1; i < 5; i++) {
        const v = rng.range(-26, 18);
        const x = i * bw + off;
        ctx.fillStyle = `rgb(${236 + v},${226 + v * 0.8},${214 + v * 0.7})`;
        ctx.beginPath();
        (ctx as any).roundRect ? (ctx as any).roundRect(x + 3, r * bh + 3, bw - 6, bh - 6, 3) : ctx.rect(x + 3, r * bh + 3, bw - 6, bh - 6);
        ctx.fill();
        if (rng.chance(0.3)) { ctx.fillStyle = 'rgba(90,60,50,0.12)'; ctx.fillRect(x + 3, r * bh + 3, bw - 6, (bh - 6) * rng.range(0.3, 1)); }
      }
    }
    noise(ctx, S, S, 18, rng, 2);
    return tex(c);
  });
}

export function stoneTex(): THREE.Texture {
  return memo('stone', () => {
    const S = 512, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(21);
    ctx.fillStyle = '#9c968c'; ctx.fillRect(0, 0, S, S);
    const rows = 6, h = S / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rng.range(0, 60);
      while (x < S) {
        const w = rng.range(60, 140);
        const v = rng.range(-20, 20);
        ctx.fillStyle = `rgb(${205 + v},${200 + v},${190 + v})`;
        ctx.beginPath();
        const y0 = r * h + 4, y1 = (r + 1) * h - 4;
        ctx.moveTo(x + 6, y0 + rng.range(0, 4)); ctx.lineTo(x + w - 6, y0 + rng.range(0, 4)); ctx.lineTo(x + w - 3, (y0 + y1) / 2); ctx.lineTo(x + w - 6, y1 - rng.range(0, 4)); ctx.lineTo(x + 6, y1 - rng.range(0, 4)); ctx.lineTo(x + 3, (y0 + y1) / 2);
        ctx.closePath(); ctx.fill();
        x += w;
      }
    }
    noise(ctx, S, S, 22, rng, 2);
    return tex(c);
  });
}

export function roofTex(): THREE.Texture {
  return memo('roof', () => {
    const S = 512, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(31);
    ctx.fillStyle = '#6a625c'; ctx.fillRect(0, 0, S, S);
    const rows = 10, rh = S / rows, cols = 8, cw = S / cols;
    for (let r = rows; r >= -1; r--) {
      const off = r % 2 ? cw / 2 : 0;
      for (let i = -1; i <= cols; i++) {
        const x = i * cw + off, y = r * rh;
        const v = rng.range(-22, 22);
        const g = ctx.createLinearGradient(0, y, 0, y + rh * 1.2);
        g.addColorStop(0, `rgb(${235 + v},${228 + v},${220 + v})`);
        g.addColorStop(1, `rgb(${185 + v},${176 + v},${168 + v})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x + 2, y);
        ctx.lineTo(x + cw - 2, y);
        ctx.lineTo(x + cw - 2, y + rh * 0.9);
        ctx.quadraticCurveTo(x + cw / 2, y + rh * 1.35, x + 2, y + rh * 0.9);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(40,30,25,0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
    noise(ctx, S, S, 12, rng, 2);
    blotches(ctx, S, S, 16, rng, 'rgba(90,110,70,A)', 10, 40, 0.12);
    return tex(c);
  });
}

export function tileFloorTex(kind: 'checker' | 'terracotta' | 'hex'): THREE.Texture {
  return memo('floor_' + kind, () => {
    const S = 512, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(41);
    const n = 8, s = S / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = rng.range(-8, 8);
      if (kind === 'checker') ctx.fillStyle = (i + j) % 2 ? `rgb(${70 + v},${78 + v},${80 + v})` : `rgb(${236 + v},${232 + v},${222 + v})`;
      else ctx.fillStyle = `rgb(${206 + v},${150 + v * 0.8},${118 + v * 0.6})`;
      ctx.fillRect(i * s, j * s, s, s);
      ctx.strokeStyle = 'rgba(60,50,40,0.35)'; ctx.lineWidth = 2; ctx.strokeRect(i * s, j * s, s, s);
    }
    noise(ctx, S, S, 10, rng, 2);
    return tex(c);
  });
}

/** Two-colour awning stripes with a little fabric weave. */
export function stripeTex(a: string, b: string, n = 8): THREE.Texture {
  return memo('stripe_' + a + b + n, () => {
    const S = 256, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(7);
    const w = S / n;
    for (let i = 0; i < n; i++) { ctx.fillStyle = i % 2 ? b : a; ctx.fillRect(i * w, 0, w, S); }
    for (let y = 0; y < S; y += 2) { ctx.fillStyle = `rgba(0,0,0,${0.03 + (y % 4 ? 0.02 : 0)})`; ctx.fillRect(0, y, S, 1); }
    for (let x = 0; x < S; x += 3) { ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fillRect(x, 0, 1, S); }
    noise(ctx, S, S, 8, rng, 1);
    return tex(c);
  });
}

export function softShadowTex(): THREE.Texture {
  return memo('shadow', () => {
    const S = 128, c = canvas(S), ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.5, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    return tex(c, false, false);
  });
}
export function glowTex(): THREE.Texture {
  return memo('glow', () => {
    const S = 128, c = canvas(S), ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    return tex(c, false, false);
  });
}
export function smokeTex(): THREE.Texture {
  return memo('smoke', () => {
    const S = 128, c = canvas(S), ctx = c.getContext('2d')!;
    const rng = new RNG(2);
    for (let i = 0; i < 9; i++) {
      const x = S / 2 + rng.range(-20, 20), y = S / 2 + rng.range(-20, 20), r = rng.range(20, 40);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    }
    return tex(c, false, false);
  });
}

/** Painted shop sign: name + small ornament. */
export function signTex(text: string, bg: string, fg: string, style: 'board' | 'round' = 'board', icon = ''): THREE.Texture {
  return memo('sign_' + text + bg + fg + style + icon, () => {
    const W = style === 'round' ? 256 : 512, H = style === 'round' ? 256 : 128;
    const c = canvas(W, H), ctx = c.getContext('2d')!;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const rng = new RNG(text.length * 13);
    noise(ctx, W, H, 14, rng, 2);
    ctx.strokeStyle = fg; ctx.globalAlpha = 0.85; ctx.lineWidth = 5;
    if (style === 'board') { ctx.strokeRect(10, 10, W - 20, H - 20); ctx.lineWidth = 1.5; ctx.strokeRect(18, 18, W - 36, H - 36); }
    else { ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 14, 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = fg;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (style === 'board') {
      const fs = Math.min(70, (W - 80) / Math.max(1, text.length) * 1.05);
      ctx.font = `bold ${fs}px "Noto Serif SC","Songti SC","STSong","SimSun","WenQuanYi Zen Hei",serif`;
      ctx.fillText(text, W / 2 + (icon ? 22 : 0), H / 2 + 3);
      if (icon) { ctx.font = `${fs * 0.9}px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif`; ctx.fillText(icon, W / 2 - ctx.measureText(text).width / 2 - fs * 0.2 - 18, H / 2 + 3); }
    } else {
      ctx.font = `110px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif`;
      ctx.fillText(icon || text.slice(0, 1), W / 2, H / 2 + 8);
    }
    const t = tex(c, true, false);
    return t;
  });
}

const iconCache = new Map<string, THREE.Texture>();
/** Speech-bubble icon (emoji on a soft cream bubble). */
export function bubbleTex(icon: string): THREE.Texture {
  let t = iconCache.get(icon);
  if (t) return t;
  const S = 128, c = canvas(S), ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(255,251,240,0.96)';
  ctx.strokeStyle = 'rgba(80,60,40,0.35)'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2 - 8, 46, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(S / 2 - 12, S / 2 + 32); ctx.lineTo(S / 2, S / 2 + 56); ctx.lineTo(S / 2 + 10, S / 2 + 34); ctx.closePath(); ctx.fill();
  ctx.font = '58px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(icon, S / 2, S / 2 - 4);
  t = tex(c, true, false);
  iconCache.set(icon, t);
  return t;
}

/** Floating text label texture (used for coin pop-ups etc.) */
export function textTex(text: string, color = '#ffd35a', stroke = '#5a3a12', size = 64): THREE.Texture {
  const key = text + color + size;
  let t = iconCache.get(key);
  if (t) return t;
  const c = canvas(256, 96), ctx = c.getContext('2d')!;
  ctx.font = `bold ${size}px "Baloo 2","Nunito","WenQuanYi Zen Hei",sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 10; ctx.strokeStyle = stroke; ctx.lineJoin = 'round';
  ctx.strokeText(text, 128, 50);
  ctx.fillStyle = color; ctx.fillText(text, 128, 50);
  t = tex(c, true, false);
  if (iconCache.size > 400) iconCache.clear();
  iconCache.set(key, t);
  return t;
}

/** Soil-layer texture for the diorama base sides. */
export function soilTex(): THREE.Texture {
  return memo('soil', () => {
    const W = 512, H = 256, c = canvas(W, H), ctx = c.getContext('2d')!;
    const rng = new RNG(17);
    const layers = [['#6f8f4e', 0.0, 0.1], ['#7a5a3c', 0.1, 0.42], ['#5e4430', 0.42, 0.7], ['#8b7b68', 0.7, 0.86], ['#4b3c30', 0.86, 1]] as const;
    for (const [col, a, b] of layers) {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(0, a * H);
      for (let x = 0; x <= W; x += 16) ctx.lineTo(x, a * H + Math.sin(x * 0.05 + a * 10) * 3 + rng.range(-2, 2));
      ctx.lineTo(W, b * H + 4); ctx.lineTo(0, b * H + 4); ctx.closePath(); ctx.fill();
    }
    for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(${rng.int(150, 210)},${rng.int(140, 190)},${rng.int(120, 170)},${rng.range(0.2, 0.6)})`; const r = rng.range(1, 5); ctx.beginPath(); ctx.ellipse(rng.range(0, W), rng.range(0.15, 1) * H, r * 1.4, r, rng.range(0, 3), 0, Math.PI * 2); ctx.fill(); }
    noise(ctx, W, H, 18, rng, 2);
    const t = tex(c);
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}
