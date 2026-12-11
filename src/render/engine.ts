// Renderer, post-processing chain, lighting rig and quality presets.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLOBAL } from './kit';
import { setAniso } from './textures';

export type Quality = 0 | 1 | 2; // low, medium, high

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: 0.55 }, // screen y of focus band centre
    uBand: { value: 0.18 },
    uBlur: { value: 1.0 },
    uWarm: { value: 0.0 },
    uNight: { value: 0.0 },
    uSat: { value: 1.08 },
    uVig: { value: 0.32 },
    uTilt: { value: 1.0 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uFocus, uBand, uBlur, uWarm, uNight, uSat, uVig, uTilt, uTime;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      float d = max(0.0, abs(vUv.y - uFocus) - uBand);
      float r = clamp(d * 3.2, 0.0, 1.0) * uBlur * uTilt;
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (r > 0.01) {
        vec3 acc = col; float wsum = 1.0;
        float rad = r * 5.0;
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.39996 + hash(vUv * uRes) * 0.6;
          float rr = sqrt((float(i) + 0.5) / 12.0) * rad;
          vec2 o = vec2(cos(a), sin(a)) * rr / uRes;
          acc += texture2D(tDiffuse, vUv + o).rgb; wsum += 1.0;
        }
        col = acc / wsum;
      }
      // grade: gentle s-curve, warmth, saturation
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = mix(col, col * vec3(1.06, 1.0, 0.9), uWarm);
      col = mix(col, col * vec3(0.86, 0.94, 1.14), uNight * 0.6);
      col = col * col * (3.0 - 2.0 * col) * 0.35 + col * 0.65;
      // lift shadows slightly toward warm brown
      col += vec3(0.018, 0.012, 0.004) * (1.0 - l);
      // vignette
      vec2 q = vUv - 0.5; float v = 1.0 - dot(q, q) * uVig * 2.2;
      col *= v;
      col += (hash(vUv * uRes + uTime) - 0.5) / 255.0 * 1.5;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer | null = null;
  bloom: UnrealBloomPass | null = null;
  final: ShaderPass | null = null;
  quality: Quality;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  fill: THREE.DirectionalLight;
  envTex: THREE.Texture;
  width = 1; height = 1;
  pixelRatio = 1;
  dynScale = 1;
  tiltShift = true;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 0, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    setAniso(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 260);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.45;
    this.scene.background = new THREE.Color(0xd9cbb4);
    this.scene.fog = new THREE.Fog(0xd9cbb4, 60, 160);
    // lights
    this.sun = new THREE.DirectionalLight(0xfff1d8, 2.6);
    this.sun.castShadow = true;
    const ss = quality >= 2 ? 4096 : quality === 1 ? 2048 : 1024;
    this.sun.shadow.mapSize.set(ss, ss);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 120;
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xcfe2ff, 0x6a5a40, 0.9);
    this.scene.add(this.hemi);
    this.fill = new THREE.DirectionalLight(0xbcd0ff, 0.35);
    this.fill.position.set(30, 20, -30);
    this.scene.add(this.fill);
    this.setupPost();
  }

  setupPost() {
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    if (this.quality === 0) return;
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.quality >= 2 ? 4 : 4 });
    const comp = new EffectComposer(this.renderer, rt);
    comp.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.5, 1.05);
    comp.addPass(this.bloom);
    comp.addPass(new OutputPass());
    this.final = new ShaderPass(FinalShader);
    comp.addPass(this.final);
    this.composer = comp;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const ss = q >= 2 ? 4096 : q === 1 ? 2048 : 1024;
    this.sun.shadow.mapSize.set(ss, ss);
    this.sun.shadow.map?.dispose();
    (this.sun.shadow as any).map = null;
    this.setupPost();
    this.resize(this.width, this.height);
  }

  resize(w: number, h: number) {
    this.width = w; this.height = h;
    const dpr = window.devicePixelRatio || 1;
    const cap = this.quality >= 2 ? 2 : this.quality === 1 ? 1.5 : 1;
    this.pixelRatio = Math.min(dpr, cap) * this.dynScale;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.pixelRatio);
      this.composer.setSize(w, h);
      if (this.final) this.final.uniforms.uRes.value.set(w * this.pixelRatio, h * this.pixelRatio);
      if (this.bloom) this.bloom.resolution.set(w * this.pixelRatio * 0.5, h * this.pixelRatio * 0.5);
    }
  }

  /** fit sun shadow frustum around the area the camera is looking at */
  fitShadow(cx: number, cz: number, radius: number, dir: THREE.Vector3) {
    const s = this.sun;
    s.target.position.set(cx, 0, cz);
    s.position.set(cx + dir.x * 50, dir.y * 50, cz + dir.z * 50);
    const cam = s.shadow.camera;
    const r = Math.max(8, radius);
    if (cam.right !== r) {
      cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
      cam.updateProjectionMatrix();
    }
    s.shadow.radius = this.quality >= 2 ? 3 : 2;
  }

  render(time: number, grade: { warm: number; night: number; focusY: number; band: number; blur: number }) {
    GLOBAL.uTime.value = time;
    if (this.composer && this.final) {
      const u = this.final.uniforms;
      u.uWarm.value = grade.warm; u.uNight.value = grade.night; u.uTime.value = time % 100;
      u.uFocus.value = grade.focusY; u.uBand.value = grade.band; u.uBlur.value = grade.blur; u.uTilt.value = this.tiltShift ? 1 : 0;
      if (this.bloom) { this.bloom.strength = 0.14 + grade.night * 0.5; this.bloom.threshold = 1.05 - grade.night * 0.35; }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
