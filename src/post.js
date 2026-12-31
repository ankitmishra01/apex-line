// Post-processing in core three.js only: the scene renders into a linear HDR target, then
//   bright pass -> blurred mip chain (bloom) -> composite (bloom, speed blur, colour grade, vignette,
//   ACES tone mapping, sRGB) -> FXAA to the screen.
// Levels: 'low' bypasses everything (plain renderer.render); 'medium' = bloom + grade + FXAA;
// 'high' adds MSAA on the scene target, a 5th bloom level and the speed blur.
import * as THREE from '../vendor/three.module.js';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = `
uniform sampler2D tSrc; uniform float uThreshold, uKnee; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(min(c * w, vec3(30.0)), 1.0);
}`;

// 9-tap separable gaussian (linear-sampled), direction in texels
const BLUR = `
uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
  c += texture2D(tSrc, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tSrc, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

const COMPOSITE = `
uniform sampler2D tScene, tB0, tB1, tB2, tB3, tB4;
uniform float uBloom, uExposure, uBlur, uVig, uSat, uTime, uRain;
uniform vec2 uAspect;
uniform vec3 uLift, uGamma, uGain;
uniform vec2 uCenter;
varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 color) {
  const mat3 IN = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 OUT = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color *= uExposure / 0.6;
  color = IN * color; color = RRTAndODTFit(color); color = OUT * color;
  return clamp(color, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// raindrops on the screen (cockpit view): a few layers of cells, each may hold a drop that lenses the view
vec2 drops(vec2 uv, out float shade) {
  vec2 off = vec2(0.0); shade = 0.0;
  for (int L = 0; L < 2; L++) {
    float sc = L == 0 ? 14.0 : 26.0;
    vec2 p = uv * uAspect * sc + vec2(0.0, uTime * (L == 0 ? 0.05 : 0.12));
    vec2 id = floor(p), f = fract(p) - 0.5;
    float h = hash(id + float(L) * 17.0);
    if (h > uRain * 0.55) continue;
    float life = fract(uTime * 0.15 + h * 7.0);            // drops appear, sit, then run off
    vec2 c = vec2(hash(id + 3.1) - 0.5, hash(id + 5.7) - 0.5) * 0.5 + vec2(0.0, -life * 0.3);
    float r = (L == 0 ? 0.22 : 0.15) * (0.6 + 0.4 * hash(id + 9.3));
    vec2 d = f - c;
    float m = 1.0 - smoothstep(r * 0.75, r, length(d));
    off += d * m * (L == 0 ? -0.025 : -0.015);
    shade += m * 0.12;
  }
  return off;
}
void main() {
  float dropShade = 0.0;
  vec2 uv = vUv;
  if (uRain > 0.01) uv += drops(vUv, dropShade);
  vec4 s0 = texture2D(tScene, uv);
  vec3 c = s0.rgb;
  float scenePx = s0.a;   // 0 on the sky dome (already display colours), 1 on everything lit
  // speed blur: streak toward the vanishing point, stronger at the edges of the screen
  if (uBlur > 0.001) {
    vec2 d = (vUv - uCenter);
    float edge = smoothstep(0.12, 0.7, length(d * vec2(1.6, 1.0)));
    vec2 st = d * uBlur * edge * 0.06;
    float j = hash(vUv * 731.0 + uTime) - 0.5;
    vec3 acc = c;
    for (int k = 1; k < 8; k++) acc += texture2D(tScene, vUv - st * (float(k) + j)).rgb;
    c = acc / 8.0;
  }
  vec3 b = texture2D(tB0, vUv).rgb * 0.30 + texture2D(tB1, vUv).rgb * 0.26 + texture2D(tB2, vUv).rgb * 0.20
         + texture2D(tB3, vUv).rgb * 0.14 + texture2D(tB4, vUv).rgb * 0.10;
  vec3 bl = b * uBloom;
  vec3 lit = toSRGB(aces(c + bl));
  vec3 sky = clamp(c, 0.0, 1.0) + toSRGB(aces(bl)) * 0.8;
  c = mix(sky, lit, scenePx);
  // colour grade (lift / gamma / gain, saturation) in display space
  c = uGain * (c + uLift * (1.0 - c));
  c = pow(max(c, vec3(0.0)), 1.0 / uGamma);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  // vignette
  vec2 v = vUv - 0.5;
  c *= 1.0 - uVig * smoothstep(0.35, 0.85, length(v * vec2(1.25, 1.0)));
  c *= 1.0 - dropShade;
  c = clamp(c, 0.0, 1.0);
  c += (hash(vUv * 1931.0 + uTime) - 0.5) / 255.0;   // dither against banding
  gl_FragColor = vec4(c, 1.0);
}`;

// FXAA 3.11 (console-quality variant), on display-space input
const FXAA = `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 rgbNW = texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 rgbNE = texture2D(tSrc, vUv + vec2(1.0, -1.0) * uTexel).rgb;
  vec3 rgbSW = texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uTexel).rgb;
  vec3 rgbSE = texture2D(tSrc, vUv + vec2(1.0, 1.0) * uTexel).rgb;
  vec3 rgbM = texture2D(tSrc, vUv).rgb;
  float lNW = lum(rgbNW), lNE = lum(rgbNE), lSW = lum(rgbSW), lSE = lum(rgbSE), lM = lum(rgbM);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float red = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * uTexel;
  vec3 a = 0.5 * (texture2D(tSrc, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tSrc, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tSrc, vUv + dir * -0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);
  float lB = lum(b);
  gl_FragColor = vec4((lB < lMin || lB > lMax) ? a : b, 1.0);
}`;

export const DEFAULT_GRADE = { lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], sat: 1.06, vig: 0.28, bloom: 0.55, threshold: 1.0 };

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.level = 'medium';
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.mBright = mk(BRIGHT, { tSrc: { value: null }, uThreshold: { value: 1 }, uKnee: { value: 0.2 } });
    this.mBlur = mk(BLUR, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.mComp = mk(COMPOSITE, {
      tScene: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tB4: { value: null },
      uBloom: { value: 0.55 }, uExposure: { value: 1 }, uBlur: { value: 0 }, uVig: { value: 0.28 }, uSat: { value: 1.06 }, uTime: { value: 0 }, uRain: { value: 0 }, uAspect: { value: new THREE.Vector2(1, 1) },
      uLift: { value: new THREE.Vector3() }, uGamma: { value: new THREE.Vector3(1, 1, 1) }, uGain: { value: new THREE.Vector3(1, 1, 1) },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    });
    this.mFxaa = mk(FXAA, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.grade = { ...DEFAULT_GRADE };
    this.night = 0;
    this.speedBlur = 0;
    this.targets = null;
    this.size = new THREE.Vector2();
  }

  setLevel(level) {
    if (level === this.level) return;
    this.level = level;
    this._free();
  }

  // grade: partial override of DEFAULT_GRADE (from the region theme)
  setGrade(g) {
    this.grade = { ...DEFAULT_GRADE, ...(g || {}) };
    const u = this.mComp.uniforms;
    u.uLift.value.fromArray(this.grade.lift); u.uGamma.value.fromArray(this.grade.gamma); u.uGain.value.fromArray(this.grade.gain);
    u.uSat.value = this.grade.sat; u.uVig.value = this.grade.vig;
  }

  _free() {
    if (!this.targets) return;
    this.targets.scene.dispose(); this.targets.ldr.dispose();
    for (const t of this.targets.bloom) { t.a.dispose(); t.b.dispose(); }
    this.targets = null;
  }

  _ensure() {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const w = Math.max(2, this.size.x), h = Math.max(2, this.size.y);
    if (this.targets && this.targets.w === w && this.targets.h === h) return;
    this._free();
    const opt = { type: THREE.HalfFloatType, depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const scene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.level === 'high' ? 4 : 0, colorSpace: THREE.LinearSRGBColorSpace });
    const ldr = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const n = this.level === 'high' ? 5 : 4;
    const bloom = [];
    for (let k = 0; k < n; k++) {
      const bw = Math.max(1, Math.round(w / 2 ** (k + 1))), bh = Math.max(1, Math.round(h / 2 ** (k + 1)));
      bloom.push({ a: new THREE.WebGLRenderTarget(bw, bh, opt), b: new THREE.WebGLRenderTarget(bw, bh, opt), w: bw, h: bh });
    }
    this.targets = { w, h, scene, ldr, bloom };
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.qScene, this.qCam);
  }

  // speed: 0..1 speed-blur amount (only used on 'high'); t: seconds for noise
  render(scene, camera, { speed = 0, t = 0 } = {}) {
    const r = this.renderer;
    if (this.level === 'low') { r.setRenderTarget(null); r.render(scene, camera); return; }
    this._ensure();
    const T = this.targets;
    r.setRenderTarget(T.scene);
    r.render(scene, camera);
    // bloom: bright pass into level 0, then blur; each next level blurs the previous one, downsampled
    const thr = this.grade.threshold * (1 - 0.2 * this.night);
    this.mBright.uniforms.uThreshold.value = thr;
    this.mBright.uniforms.tSrc.value = T.scene.texture;
    this._pass(this.mBright, T.bloom[0].a);
    let src = T.bloom[0].a;
    T.bloom.forEach((L, k) => {
      if (k > 0) { this.mBlur.uniforms.tSrc.value = src.texture; this.mBlur.uniforms.uDir.value.set(0, 0); this._pass(this.mBlur, L.a); }
      this.mBlur.uniforms.tSrc.value = L.a.texture; this.mBlur.uniforms.uDir.value.set(1 / L.w, 0); this._pass(this.mBlur, L.b);
      this.mBlur.uniforms.tSrc.value = L.b.texture; this.mBlur.uniforms.uDir.value.set(0, 1 / L.h); this._pass(this.mBlur, L.a);
      src = L.a;
    });
    const u = this.mComp.uniforms;
    u.tScene.value = T.scene.texture;
    ['tB0', 'tB1', 'tB2', 'tB3', 'tB4'].forEach((k, i) => (u[k].value = (T.bloom[i] || T.bloom[T.bloom.length - 1]).a.texture));
    u.uBloom.value = this.grade.bloom * (1 + 0.4 * this.night);
    u.uExposure.value = r.toneMappingExposure;
    this.speedBlur += ((this.level === 'high' ? speed : 0) - this.speedBlur) * 0.1;
    u.uBlur.value = this.speedBlur;
    u.uTime.value = t % 100;
    u.uRain.value = this.rain || 0;
    u.uAspect.value.set(T.w / T.h, 1);
    this._pass(this.mComp, T.ldr);
    this.mFxaa.uniforms.tSrc.value = T.ldr.texture;
    this.mFxaa.uniforms.uTexel.value.set(1 / T.w, 1 / T.h);
    this._pass(this.mFxaa, null);
  }

  dispose() { this._free(); }
}
