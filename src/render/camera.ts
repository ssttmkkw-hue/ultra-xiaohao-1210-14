// Diorama camera: smooth pan / zoom / moderate orbit, mouse + touch + keyboard, fly-to.
import * as THREE from 'three';
import { W, D } from '../sim/world';

export class CameraRig {
  target = new THREE.Vector3(20, 0, 17);
  dist = 14; yaw = -0.35; pitch = 0.8;
  // smoothed
  private sT = new THREE.Vector3(20, 0, 17); private sDist = 14; private sYaw = -0.35; private sPitch = 0.8;
  private keys = new Set<string>();
  get dragging() { return !!this.drag && this.drag.moved > 4; }
  private drag: { mode: 'pan' | 'rot'; x: number; y: number; moved: number } | null = null;
  private touches = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; a: number; cx: number; cy: number } | null = null;
  private fly: { t: THREE.Vector3; dist: number; k: number } | null = null;
  minDist = 6; maxDist = 52;
  onTap: ((x: number, y: number, button: number) => void) | null = null;
  onHover: ((x: number, y: number) => void) | null = null;
  enabled = true;
  dragPanLeft = true; // left drag pans (when not consumed by build tool)
  consumeLeft: (() => boolean) | null = null;

  constructor(public cam: THREE.PerspectiveCamera, public el: HTMLElement) {
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e));
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomBy(Math.exp(e.deltaY * 0.0012), e.clientX, e.clientY); this.fly = null; }, { passive: false });
    window.addEventListener('keydown', (e) => { if ((e.target as HTMLElement)?.tagName === 'INPUT') return; this.keys.add(e.key.toLowerCase()); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private down(e: PointerEvent) {
    if (!this.enabled) return;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 1) this.drag = { mode: 'pan', x: e.clientX, y: e.clientY, moved: 0 };
      if (this.touches.size === 2) { this.drag = null; this.pinch = this.pinchState(); }
      return;
    }
    const mode = e.button === 2 || e.button === 1 ? 'rot' : 'pan';
    if (e.button === 0 && this.consumeLeft?.()) { this.drag = { mode: 'pan', x: e.clientX, y: e.clientY, moved: -1e9 }; return; }
    this.drag = { mode: e.shiftKey ? 'rot' : mode, x: e.clientX, y: e.clientY, moved: 0 };
  }
  private pinchState() {
    const [a, b] = [...this.touches.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }
  private move(e: PointerEvent) {
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2 && this.pinch) {
        const p = this.pinchState();
        this.zoomBy(this.pinch.d / Math.max(10, p.d), p.cx, p.cy);
        let da = p.a - this.pinch.a; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
        this.yaw -= da;
        this.panPixels(p.cx - this.pinch.cx, p.cy - this.pinch.cy);
        this.pinch = p;
        this.fly = null;
        return;
      }
    }
    if (!this.drag) { if (e.pointerType !== 'touch') this.onHover?.(e.clientX, e.clientY); return; }
    const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
    this.drag.moved += Math.abs(dx) + Math.abs(dy);
    this.drag.x = e.clientX; this.drag.y = e.clientY;
    if (this.drag.moved < 0) { this.onHover?.(e.clientX, e.clientY); return; }
    if (this.drag.moved < 6) return;
    this.fly = null;
    if (this.drag.mode === 'pan') this.panPixels(dx, dy);
    else { this.yaw -= dx * 0.006; this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.004, 0.42, 1.32); }
  }
  private up(e: PointerEvent) {
    if (e.pointerType === 'touch') {
      const wasPinch = this.touches.size >= 2;
      this.touches.delete(e.pointerId);
      if (this.touches.size < 2) this.pinch = null;
      if (this.drag && !wasPinch && this.drag.moved < 10 && this.touches.size === 0) this.onTap?.(e.clientX, e.clientY, 0);
      if (this.touches.size === 0) this.drag = null;
      return;
    }
    if (this.drag && this.drag.moved < 6) this.onTap?.(e.clientX, e.clientY, e.button);
    this.drag = null;
  }
  panPixels(dx: number, dy: number) {
    const k = this.sDist * 0.0016 * (900 / Math.max(500, this.el.clientHeight));
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.target.x -= (dx * c + dy * s / Math.max(0.5, Math.sin(this.pitch)) * 1) * k;
    this.target.z -= (-dx * s + dy * c / Math.max(0.5, Math.sin(this.pitch)) * 1) * k;
    this.clamp();
  }
  zoomBy(f: number, _sx?: number, _sy?: number) {
    this.dist = THREE.MathUtils.clamp(this.dist * f, this.minDist, this.maxDist);
  }
  clamp() {
    this.target.x = THREE.MathUtils.clamp(this.target.x, 2, W - 2);
    this.target.z = THREE.MathUtils.clamp(this.target.z, 3, D - 3);
  }
  flyTo(x: number, z: number, dist?: number) {
    this.fly = { t: new THREE.Vector3(x, 0, z), dist: dist ?? Math.min(this.dist, 14), k: 0 };
  }
  get smoothedTarget() { return this.sT; }
  get smoothedDist() { return this.sDist; }
  get smoothedYaw() { return this.sYaw; }

  update(dt: number) {
    // keyboard
    const sp = this.sDist * 0.9 * dt;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    let mx = 0, mz = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) mz -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) mz += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) mx -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) mx += 1;
    if (mx || mz) { this.target.x += (mx * c + mz * s) * sp; this.target.z += (-mx * s + mz * c) * sp; this.fly = null; this.clamp(); }
    if (this.keys.has('q')) this.yaw += dt * 1.2;
    if (this.keys.has('e')) this.yaw -= dt * 1.2;
    if (this.keys.has('=') || this.keys.has('+')) this.zoomBy(1 - dt);
    if (this.keys.has('-')) this.zoomBy(1 + dt);
    if (this.fly) {
      this.fly.k = Math.min(1, this.fly.k + dt * 1.6);
      this.target.lerp(this.fly.t, Math.min(1, dt * 4));
      this.dist += (this.fly.dist - this.dist) * Math.min(1, dt * 3);
      if (this.target.distanceTo(this.fly.t) < 0.05 && Math.abs(this.dist - this.fly.dist) < 0.1) this.fly = null;
    }
    const k = 1 - Math.exp(-dt * 9);
    this.sT.lerp(this.target, k);
    this.sDist += (this.dist - this.sDist) * k;
    this.sYaw += (this.yaw - this.sYaw) * k;
    this.sPitch += (this.pitch - this.sPitch) * k;
    // pitch flattens a little when zoomed in (more cinematic)
    const zoomT = THREE.MathUtils.clamp((this.sDist - this.minDist) / (30 - this.minDist), 0, 1);
    const pitch = this.sPitch - (1 - zoomT) * 0.18;
    const cp = Math.cos(pitch), sp2 = Math.sin(pitch);
    this.cam.position.set(this.sT.x + Math.sin(this.sYaw) * cp * this.sDist, this.sT.y + sp2 * this.sDist, this.sT.z + Math.cos(this.sYaw) * cp * this.sDist);
    this.cam.lookAt(this.sT.x, this.sT.y + 0.3, this.sT.z);
  }
}
