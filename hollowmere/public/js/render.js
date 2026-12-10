// Renderer, post-processing chain and quality presets.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

export const QUALITY = {
  low: { label: 'Low', pixelRatio: 0.75, textures: 512, moonShadow: 1024, torchShadow: 512, pointShadows: 0, pointShadowSize: 256, bloom: true, ao: false, aa: 'fxaa', rain: 2500, grass: 2.5 },
  medium: { label: 'Medium', pixelRatio: 1, textures: 1024, moonShadow: 2048, torchShadow: 1024, pointShadows: 1, pointShadowSize: 512, bloom: true, ao: false, aa: 'fxaa', rain: 5000, grass: 5 },
  high: { label: 'High', pixelRatio: 1.25, textures: 1024, moonShadow: 2048, torchShadow: 1024, pointShadows: 2, pointShadowSize: 512, bloom: true, ao: false, aa: 'smaa', rain: 8000, grass: 8 },
  ultra: { label: 'Ultra', pixelRatio: 1.5, textures: 1024, moonShadow: 4096, torchShadow: 2048, pointShadows: 2, pointShadowSize: 1024, bloom: true, ao: true, aa: 'smaa', rain: 12000, grass: 12 },
};

export function guessQuality() {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  if (mobile) return 'low';
  // Go by the graphics chip, not the CPU: integrated graphics get Medium, dedicated cards High.
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    gpu = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER)) || '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* no WebGL2: the game will say so */
  }
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(gpu)) return 'low';
  if (/NVIDIA|GeForce|RTX|GTX|Quadro|Radeon (RX|Pro)|AMD Radeon\(TM\) RX|Arc\b/i.test(gpu)) return 'high';
  if (/Apple M[2-9]|Apple M\d (Pro|Max|Ultra)/i.test(gpu)) return 'high';
  return 'medium';
}

/** Render targets cost memory per pixel; past this many (about 2560 x 1440), drop the pixel ratio. */
const MAX_PIXELS = 3.7e6;

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 1.05 },
    uGrain: { value: 0.018 },
    uFade: { value: 0 },
    uAberration: { value: 0.0016 },
    uFlash: { value: 0 },
    uWarmth: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain;
    uniform float uFade; uniform float uAberration; uniform float uFlash; uniform float uWarmth;
    varying vec2 vUv;
    float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * r2 * uAberration * 6.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // Split-tone: cool shadows, warm highlights.
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.92, 0.98, 1.1);
      vec3 highTint = vec3(1.06, 1.0, 0.9);
      col *= mix(shadowTint, highTint, smoothstep(0.0, 0.8, l) * uWarmth);
      col += uFlash * vec3(0.05, 0.06, 0.08);
      float vig = smoothstep(0.85, 0.2, r2 * uVignette * 2.2);
      col *= mix(0.35, 1.0, vig);
      float g = rand(vUv * vec2(1920.0, 1080.0) + fract(uTime * 7.3) * 100.0) - 0.5;
      col += g * uGrain * (0.12 + 0.88 * smoothstep(0.0, 0.45, l));
      col *= 1.0 - uFade;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export class Renderer {
  constructor(canvas, qualityKey) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.3;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    // When the graphics driver resets (out of memory, a sleeping laptop), say so instead of freezing.
    this.onContextLost = null;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onContextLost?.();
    });
    this.setQuality(qualityKey, false);
  }

  setQuality(key, rebuild = true) {
    this.key = QUALITY[key] ? key : 'medium';
    this.q = QUALITY[this.key];
    if (rebuild && this.scene) this.buildComposer(this.scene, this.camera);
  }

  buildComposer(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    const r = this.renderer;
    const q = this.q;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cap = Math.sqrt(MAX_PIXELS / Math.max(1, window.innerWidth * window.innerHeight));
    this.basePR = Math.min(q.pixelRatio < 1 ? q.pixelRatio : Math.min(dpr, q.pixelRatio), cap);
    this.scale = this.scale || 1;
    r.setPixelRatio(this.basePR * this.scale);
    const w = window.innerWidth;
    const h = window.innerHeight;
    r.setSize(w, h, false);
    if (this.composer) this.composer.dispose();
    const rt = new THREE.WebGLRenderTarget(w * r.getPixelRatio(), h * r.getPixelRatio(), { type: THREE.HalfFloatType });
    const composer = new EffectComposer(r, rt);
    composer.addPass(new RenderPass(scene, camera));
    this.ao = null;
    if (q.ao) {
      const ao = new GTAOPass(scene, camera, w, h);
      ao.blendIntensity = 0.85;
      ao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.4, thickness: 1, scale: 1.1, samples: 12 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      composer.addPass(ao);
      this.ao = ao;
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.32, 0.45, 0.92);
    if (q.bloom) composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    composer.addPass(this.grade);
    composer.addPass(new OutputPass());
    if (q.aa === 'smaa') composer.addPass(new SMAAPass());
    else if (q.aa === 'fxaa') composer.addPass(new FXAAPass());
    this.composer = composer;
    this.resize();
  }

  /**
   * Keep the frame rate up: if frames run long for a couple of seconds, render at a lower
   * resolution (and drop ambient occlusion last); if there is headroom for a while, climb back.
   */
  govern(dt, on = true) {
    if (!this.composer) return;
    // Only sustained slowness counts: a hitch (loading, a shader compile) is ignored. Steps only go
    // down, a few seconds apart, and never back up on their own: flipping resolution or ambient
    // occlusion back and forth made the picture pump and every change itself caused a stall.
    const G = (this.gov ||= { avg: 1 / 60, slow: 0, cool: 3 });
    if (dt > 0.25) return;
    G.avg += (dt - G.avg) * 0.04;
    G.cool -= dt;
    if (!on || G.cool > 0) return;
    G.slow = G.avg > 1 / 45 ? G.slow + dt : 0;
    if (G.slow < 2.5) return;
    G.slow = 0;
    G.cool = 5;
    if (this.ao && this.ao.enabled) this.ao.enabled = false;
    else if (this.scale > 0.65) this.setScale(Math.max(0.6, this.scale - 0.15));
  }

  setScale(s) {
    this.scale = s;
    this.renderer.setPixelRatio(this.basePR * s);
    this.composer.setPixelRatio?.(this.basePR * s);
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    if (this.composer) this.composer.setSize(w, h);
  }

  /**
   * Build the scene's shaders ahead of time. They must be built for the buffer the scene is
   * really drawn into (linear, not tone-mapped), or the work is wasted and play stalls later.
   */
  compile(scene, camera) {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.composer ? this.composer.readBuffer : null);
    try {
      return r.compileAsync ? r.compileAsync(scene, camera) : (r.compile(scene, camera), Promise.resolve());
    } finally {
      r.setRenderTarget(prev);
    }
  }

  /** Build one object's shaders now, for the composer's buffer, with `scene`'s lights. */
  compileObject(object, camera, scene) {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.composer ? this.composer.readBuffer : null);
    try {
      r.compile(object, camera, scene);
    } finally {
      r.setRenderTarget(prev);
    }
  }

  render(t, { fade = 0, flash = 0 } = {}) {
    const g = this.grade.uniforms;
    g.uTime.value = t;
    g.uFade.value = fade;
    g.uFlash.value = flash;
    this.composer.render();
  }
}
