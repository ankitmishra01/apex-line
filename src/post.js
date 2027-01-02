// Post-processing in core three.js only: the scene renders into a linear HDR target, then
//   bright pass -> blurred mip chain (bloom) -> composite (bloom, speed blur, colour grade, vignette,
//   ACES tone mapping, sRGB) -> FXAA to the screen (SMAA with ?aa=smaa).
// Levels: 'low' bypasses everything (plain renderer.render); 'medium' = depth-only ambient occlusion (6 tap
// pairs, half size) + bloom + grade + FXAA; 'high' adds MSAA on the scene target, 10 AO pairs, a 5th bloom
// level and the speed blur.
import * as THREE from '../vendor/three.module.js';
import { SKY_SHARED } from './sky.js';
import { SMAAPass } from '../vendor/addons/SMAAPass.js';   // three.js r188 addon (MIT), ?aa=smaa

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
uniform sampler2D tScene, tB0, tB1, tB2, tB3, tB4, tAO;
uniform float uAO, uSunVis;
uniform vec2 uSunUv;
uniform vec3 uSunCol;
uniform float uBloom, uExposure, uBlur, uVig, uSat, uTime, uRain;
uniform vec2 uAspect;
uniform vec3 uLift, uGamma, uGain;
uniform vec3 uShTint, uHiTint;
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
// AgX (Troy Sobotka's filmic view transform), as in three.js's tonemapping_pars_fragment (MIT), plus a
// gentle "punchy" saturation so it keeps colour: highlights roll off to white instead of ACES's hue skews
// (orange paint going salmon, skies going cyan), and shadows keep detail.
#ifdef TONE_AGX
const mat3 REC2020_TO_SRGB = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
const mat3 SRGB_TO_REC2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
vec3 agxContrast(vec3 x) { vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
vec3 agx(vec3 color) {
  const mat3 INSET = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
  const mat3 OUTSET = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
  color *= uExposure * AGX_GAIN;
  color = INSET * (SRGB_TO_REC2020 * color);
  color = clamp((log2(max(color, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  color = OUTSET * agxContrast(color);
  color = REC2020_TO_SRGB * pow(max(vec3(0.0), color), vec3(2.2));
  // contrast (a power curve, like Blender's "Punchy" look) and a little saturation back
  color = pow(clamp(color, 0.0, 1.0), vec3(1.4));
  color = max(color - 0.008, 0.0) / 0.992;           // set the black point: AgX's toe alone leaves shadows milky
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(l), color, 1.15), 0.0, 1.0);
}
#endif
vec3 tonemap(vec3 c) {
#ifdef TONE_AGX
  return agx(c);
#else
  return aces(c);
#endif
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
  if (uAO > 0.0) c *= mix(1.0, texture2D(tAO, vUv).r, scenePx);
#ifdef AO_DEBUG
  gl_FragColor = vec4(vec3(texture2D(tAO, vUv).r), 1.0); return;
#endif
  // sun glare when the sun is on screen and not hidden: a soft veil around it, a faint horizontal streak and
  // three small ghosts on the line through the centre. Visibility from the scene's alpha (0 = sky) at the sun.
  if (uSunVis > 0.0) {
    float vis = 0.0;
    for (int k = 0; k < 5; k++) {
      vec2 o = k == 0 ? vec2(0.0) : vec2(k == 1 ? 1.0 : k == 2 ? -1.0 : 0.0, k == 3 ? 1.0 : k == 4 ? -1.0 : 0.0) * 0.012;
      vec2 q = uSunUv + o;
      vis += (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) ? 1.0 - texture2D(tScene, q).a : 0.0;
    }
    vis *= 0.2 * uSunVis;
    vec2 d = (vUv - uSunUv) * uAspect;
    float r = length(d);
    vec3 g = uSunCol * (exp(-r * 9.0) * 0.55 + exp(-r * 2.6) * 0.12 + exp(-abs(d.y) * 160.0 - abs(d.x) * 3.0) * 0.25);
    vec2 axis = vec2(0.5) - uSunUv;
    for (int k = 0; k < 3; k++) {
      float f = k == 0 ? 0.55 : k == 1 ? 1.2 : 1.7, rad = k == 0 ? 0.035 : k == 1 ? 0.06 : 0.022;
      vec2 gp = uSunUv + axis * f;
      float m = 1.0 - smoothstep(rad * 0.7, rad, length((vUv - gp) * uAspect));
      g += uSunCol * m * (k == 1 ? vec3(0.25, 0.4, 0.55) : vec3(0.5, 0.42, 0.3)) * 0.12;
    }
    c += g * vis;
  }
  vec3 b = texture2D(tB0, vUv).rgb * 0.30 + texture2D(tB1, vUv).rgb * 0.26 + texture2D(tB2, vUv).rgb * 0.20
         + texture2D(tB3, vUv).rgb * 0.14 + texture2D(tB4, vUv).rgb * 0.10;
  vec3 bl = b * uBloom;
  vec3 lit = toSRGB(tonemap(c + bl));
  vec3 sky = clamp(c, 0.0, 1.0) + toSRGB(tonemap(bl)) * 0.8;
  c = mix(sky, lit, scenePx);
  // colour grade (lift / gamma / gain, saturation) in display space
  c = uGain * (c + uLift * (1.0 - c));
  c = pow(max(c, vec3(0.0)), 1.0 / uGamma);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  // split toning by time of day, on lit surfaces only (the sky keeps its own colours): shade takes the sky's
  // cool fill and lit faces the sun's warmth; stronger at dusk, moonlit blue in the shadows at night
  c += (uShTint * (1.0 - smoothstep(0.0, 0.45, l)) + uHiTint * smoothstep(0.35, 0.95, l)) * scenePx;
  // vignette
  vec2 v = vUv - 0.5;
  c *= 1.0 - uVig * smoothstep(0.35, 0.85, length(v * vec2(1.25, 1.0)));
  c *= 1.0 - dropShade;
  c = clamp(c, 0.0, 1.0);
  c += (hash(vUv * 1931.0 + uTime) - 0.5) / 255.0;   // dither against banding
  gl_FragColor = vec4(c, 1.0);
}`;

// Ambient occlusion from depth alone, at half resolution (Medium/High). For each pair of opposite taps the
// inverse view depths of a plane are linear in screen space, so (1/z1 + 1/z2)/2 - 1/z0 is zero on any flat
// surface (no grey ground at grazing angles) and positive in creases: under and around cars, at the foot of
// walls, kerbs, barriers, tyre stacks and people. Pairs with a big depth jump (a silhouette against something
// far behind) are faded out so nothing gets a dark halo. Fades away by ~120 m.
const AO = `
#include <packing>
uniform sampler2D tDepth; uniform float uNear, uFar, uProjY, uAspect, uRadius, uStrength; uniform vec2 uRes;
varying vec2 vUv;
float vz(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float z0 = vz(vUv);
  if (z0 > 160.0) { gl_FragColor = vec4(1.0); return; }
  float rPx = clamp(uRadius * uProjY / z0 * 0.5 * uRes.y, 2.0, 0.09 * uRes.y);
  float a0 = hash(floor(vUv * uRes)) * 6.2832;
  float occ = 0.0, wsum = 0.0;
  for (int i = 0; i < AO_PAIRS; i++) {
    float fi = (float(i) + 0.5) / float(AO_PAIRS);
    float a = a0 + float(i) * 2.39996;
    vec2 d = vec2(cos(a), sin(a)) * rPx * sqrt(fi) / uRes;
    float z1 = vz(vUv + d), z2 = vz(vUv - d);
    float zp = 2.0 / (1.0 / z1 + 1.0 / z2);        // depth of the chord's midpoint along this ray
    float dz = z0 - zp;                              // > 0: the neighbours stand in front: a crease
    float range = uRadius * 1.2;                     // occluders further in front than this (a figure before a wall) cast no halo
    float w = (1.0 - smoothstep(range, range * 2.0, abs(z1 - z0))) * (1.0 - smoothstep(range, range * 2.0, abs(z2 - z0)));
    occ += w * smoothstep(0.01 + 0.0004 * z0, uRadius * 0.6, dz);
    wsum += 1.0;
  }
  float ao = 1.0 - uStrength * occ / wsum * (1.0 - smoothstep(60.0, 150.0, z0));
  gl_FragColor = vec4(vec3(ao), 1.0);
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
      uCenter: { value: new THREE.Vector2(0.5, 0.5) }, tAO: { value: null }, uAO: { value: 0 },
      uSunVis: { value: 0 }, uSunUv: { value: new THREE.Vector2() }, uSunCol: { value: new THREE.Color() },
      uShTint: { value: new THREE.Vector3() }, uHiTint: { value: new THREE.Vector3() },
    });
    this.aoPairs = 0;
    // tone curve: AgX by default; ?tone=aces keeps the old curve (for comparisons)
    const tone = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('tone')) || 'agx';
    this.mComp.defines = tone === 'aces' ? {} : { TONE_AGX: '', AGX_GAIN: '1.85' };
    if (typeof location !== 'undefined' && /[?&]aodebug/.test(location.search)) this.mComp.defines.AO_DEBUG = '';   // debug: show the AO buffer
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
    this.targets.scene.depthTexture?.dispose();
    this.targets.scene.dispose(); this.targets.ldr.dispose();
    if (this.targets.ao) { this.targets.ao.a.dispose(); this.targets.ao.b.dispose(); }
    this.targets.smaa?.dispose();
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
    // depth for the ambient occlusion pass, and two half-size targets for AO + its blur
    let ao = null;
    if (this.level === 'medium' || this.level === 'high') {
      scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      const aw = Math.max(1, w >> 1), ah = Math.max(1, h >> 1);
      const o8 = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      ao = { a: new THREE.WebGLRenderTarget(aw, ah, o8), b: new THREE.WebGLRenderTarget(aw, ah, o8), w: aw, h: ah };
      const pairs = this.level === 'high' ? 10 : 6;
      if (pairs !== this.aoPairs) {
        this.aoPairs = pairs;
        this.mAO?.dispose();
        this.mAO = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: AO.replace(/AO_PAIRS/g, String(pairs)), depthTest: false, depthWrite: false, toneMapped: false,
          uniforms: { tDepth: { value: null }, uNear: { value: 0.2 }, uFar: { value: 7000 }, uProjY: { value: 1 }, uAspect: { value: 1 }, uRadius: { value: 0.45 }, uStrength: { value: 0.7 }, uRes: { value: new THREE.Vector2() } } });
      }
    }
    const ldr = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const n = this.level === 'high' ? 5 : 4;
    const bloom = [];
    for (let k = 0; k < n; k++) {
      const bw = Math.max(1, Math.round(w / 2 ** (k + 1))), bh = Math.max(1, Math.round(h / 2 ** (k + 1)));
      bloom.push({ a: new THREE.WebGLRenderTarget(bw, bh, opt), b: new THREE.WebGLRenderTarget(bw, bh, opt), w: bw, h: bh });
    }
    // ?aa=smaa: SMAA instead of FXAA for the last pass. It finds real edges (fence wires, catch-fence mesh, thin
    // wings, kerb stripes) and keeps texture detail sharp where FXAA smears it, but its three full-screen passes cost
    // ~5 fps at 1280x720 on an M2; with High's cascaded sun shadows that took a race under 60 fps, so it is opt-in.
    let smaa = null;
    if (typeof location !== 'undefined' && /[?&]aa=smaa\b/.test(location.search)) {
      smaa = new SMAAPass(); smaa.setSize(w, h); smaa.renderToScreen = true;
    }
    this.targets = { w, h, scene, ldr, bloom, ao, smaa };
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
    const u = this.mComp.uniforms;
    if (T.ao) {
      const A = this.mAO.uniforms;
      A.tDepth.value = T.scene.depthTexture;
      A.uNear.value = camera.near; A.uFar.value = camera.far; A.uProjY.value = camera.projectionMatrix.elements[5];
      A.uRes.value.set(T.ao.w, T.ao.h);
      this._pass(this.mAO, T.ao.a);
      this.mBlur.uniforms.tSrc.value = T.ao.a.texture; this.mBlur.uniforms.uDir.value.set(1 / T.ao.w, 0); this._pass(this.mBlur, T.ao.b);
      this.mBlur.uniforms.tSrc.value = T.ao.b.texture; this.mBlur.uniforms.uDir.value.set(0, 1 / T.ao.h); this._pass(this.mBlur, T.ao.a);
      u.tAO.value = T.ao.a.texture; u.uAO.value = 1;
    } else u.uAO.value = 0;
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
    u.tScene.value = T.scene.texture;
    ['tB0', 'tB1', 'tB2', 'tB3', 'tB4'].forEach((k, i) => (u[k].value = (T.bloom[i] || T.bloom[T.bloom.length - 1]).a.texture));
    u.uBloom.value = this.grade.bloom * (1 + 0.4 * this.night);
    // exposure: the eye opens up a little after dark (floodlit scenes keep their contrast)
    this._sun(camera, u);
    this._tone(u);
    u.uExposure.value = r.toneMappingExposure * (1 + 0.08 * this.night);
    this.speedBlur += ((this.level === 'high' && !this.noBlur ? speed : 0) - this.speedBlur) * 0.1;   // noBlur: tools/capture.mjs stills
    u.uBlur.value = this.speedBlur;
    u.uTime.value = t % 100;
    u.uRain.value = this.rain || 0;
    u.uAspect.value.set(T.w / T.h, 1);
    this._pass(this.mComp, T.ldr);
    if (T.smaa) { T.smaa.render(r, null, T.ldr); return; }
    this.mFxaa.uniforms.tSrc.value = T.ldr.texture;
    this.mFxaa.uniforms.uTexel.value.set(1 / T.w, 1 / T.h);
    this._pass(this.mFxaa, null);
  }

  // split-tone offsets (display space, a few levels) from the live sky: day, dusk, night, and flat in overcast
  _tone(u) {
    const night = SKY_SHARED.uNight.value, dusk = SKY_SHARED.uDusk.value, oc = SKY_SHARED.uOvercast.value;
    const day = (1 - night) * (1 - dusk), k = (1 - 0.7 * oc) * (this.grade.tone ?? 1);
    u.uShTint.value.set(-0.006 * day - 0.004 * dusk - 0.01 * night, 0.001 * day - 0.006 * dusk - 0.002 * night, 0.012 * day + 0.014 * dusk + 0.013 * night).multiplyScalar(k);
    u.uHiTint.value.set(0.008 * day + 0.022 * dusk, 0.004 * day + 0.006 * dusk - 0.002 * night, -0.006 * day - 0.016 * dusk + 0.004 * night).multiplyScalar(k);
  }

  // where the sun is on screen (for the glare), and how strong: none at night, in cloud, or behind the camera
  _sun(camera, u) {
    const sk = SKY_SHARED.skyU;
    u.uSunVis.value = 0;
    if (!sk) return;
    const dir = sk.sunDir.value, night = SKY_SHARED.uNight.value, oc = SKY_SHARED.uOvercast.value;
    const k = (1 - night) * (1 - oc) * Math.max(0, Math.min(1, dir.y * 8));
    if (k < 0.01) return;
    const v = this._v || (this._v = new THREE.Vector3()), f = this._f || (this._f = new THREE.Vector3());
    camera.getWorldDirection(f);
    if (f.dot(dir) < 0.2) return;
    v.copy(dir).multiplyScalar(1000).add(camera.position).project(camera);
    if (Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3) return;
    u.uSunUv.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    u.uSunCol.value.copy(sk.sunColor.value).multiplyScalar(1.4);
    u.uSunVis.value = k;
  }

  dispose() { this._free(); }
}
