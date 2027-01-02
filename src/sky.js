// Sky dome, clouds, weather in the sky and a time-of-day blend.
// t = 0 day, 0.5 sunset, 1 night. "Live" mode moves t forward during the race.
//
// The dome is an analytic sky in display colours: the region's zenith/horizon tint, a bright band at the horizon,
// the sun's disc with limb darkening and a Mie glow, sunset colour concentrated on the sun's side with the pink
// Belt of Venus and the blue Earth shadow opposite, stars of varied brightness and colour, a Milky Way band, a
// moon with a phase, high cirrus streaks (Medium/High), a stratus deck that thickens with overcast, low scud
// and distant rain curtains/virga in bad weather, lightning, an occasional rainbow, and distant mountain or hill
// silhouettes in two hazy bands behind the sculpted terrain (see setFarRange; styles in FAR_RANGES).
// Cumulus clouds are instanced soft billboards lit per pixel from a baked normal map (sunlit tops, flat grey
// bases, silver linings against the sun).
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';
import { SunLight } from '../vendor/addons/SunLight.js';   // three.js r188 addon (MIT): sun with two shadow cascades
export const SUN_CASCADE = 2048, SUN_FAR = 160;            // High: texels per cascade, shadow distance (m); 280 m only added far-cascade draw calls

const C = (h) => new THREE.Color(h);

// Uniform objects shared with other scenery shaders (crowd phones, village windows, mast beacons, birds, the far
// terrain): the live sky writes them every frame, so those materials animate, light up at night, haze over in
// rain and take moving cloud shadows with no per-frame JavaScript of their own. theme is the theme of the sky
// built last (read by the crowd for its clothing mix). uRain and uFlash are written by rain.js (rain amount
// 0..1, lightning flash 0..1).
export const SKY_SHARED = {
  uTime: { value: 0 }, uNight: { value: 0 }, uOvercast: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() },   // direction to the sun (moon at night)
  uSunCol: { value: new THREE.Color(1, 1, 1) },                       // direct light colour x strength (display)
  uHorizon: { value: new THREE.Color(0.7, 0.8, 0.9) }, uZenith: { value: new THREE.Color(0.2, 0.5, 0.9) },   // display colours
  uZenithLin: { value: new THREE.Color(0.05, 0.2, 0.7) },                       // zenith as a lit (linear) colour
  uCloudOff: { value: new THREE.Vector2() },                          // cloud drift in metres (shadows follow it)
  uCover: { value: 0.5 },                                             // cumulus cover 0..1
  uRain: { value: 0 }, uFlash: { value: 0 }, uDusk: { value: 0 },
  theme: null, sky: null,
};
const lum = (c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
// The dome writes its colours straight to the screen, while lit surfaces (and three's fog on them) go through
// ACES tone mapping and sRGB encoding. To make fogged and hazed land fade to exactly the sky's horizon, the fog
// colour is the linear value that tone-maps back to the dome's colour: decode sRGB, then invert the ACES fit.
function displayToLinear(v) {
  const a = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const A = 1 - 0.983729 * a, B = 0.0245786 - 0.432951 * a, Cc = -(0.000090537 + 0.238081 * a);
  const y = Math.abs(A) < 1e-6 ? -Cc / B : (-B + Math.sqrt(Math.max(0, B * B - 4 * A * Cc))) / (2 * A);
  return Math.max(0, y * 0.6);
}
export function displayToLinearColor(out, c) { return out.setRGB(displayToLinear(c.r), displayToLinear(c.g), displayToLinear(c.b)); }
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = THREE.MathUtils.lerp;

// Distant ranges drawn into the dome (far beyond the sculpted terrain), per backdrop kind.
//   base, amp: elevation of the ridge line (dir.y) for the nearer band; far: multiplier for the further band
//   freq: features around the horizon; style: 0 jagged (ridged), 1 rolling, 2 flat-topped mesas; snow: caps
//   col: the range's own colour before haze. New kinds can be added with registerFarRange(kind, style).
export const FAR_RANGES = {
  mountains: { base: 0.01, amp: 0.085, far: 0.75, freq: 5.5, style: 0, snow: 0.8, col: 0x5c6470, sea: false },
  hills: { base: 0.005, amp: 0.035, far: 0.75, freq: 3.5, style: 1, snow: 0, col: 0x4f5a4a, sea: true },
  dunes: { base: 0.002, amp: 0.014, far: 0.7, freq: 6.0, style: 1, snow: 0, col: 0xb88f5e, sea: true, forest: 0, towns: 0 },
  mesas: { base: 0.003, amp: 0.035, far: 0.7, freq: 4.0, style: 2, snow: 0, col: 0x8a4a2e, sea: true, forest: 0, towns: 0 },
};
export function registerFarRange(kind, style) { FAR_RANGES[kind] = { ...FAR_RANGES.hills, ...style }; }

// One PMREM generator per renderer (created lazily, kept for the page's lifetime).
const PMREMS = new WeakMap();
function pmremFor(renderer) {
  let p = PMREMS.get(renderer);
  if (!p) { p = new THREE.PMREMGenerator(renderer); PMREMS.set(renderer, p); }
  return p;
}
// Vehicle reflections. The sky's PMREM is NOT put on scene.environment (that adds a pale ambient to every
// Standard/Lambert surface in the world); it goes only on materials registered with useSkyEnv(): car and bike
// paint, carbon, rims, visors and screens. Registered materials are held weakly, so meshes from old races can go.
const ENV = { tex: null, intensity: 1, mats: new Set(), owner: null };
export function useSkyEnv(material, scale = 1) {
  if (!material) return material;
  material.userData.skyEnvScale = scale;
  ENV.mats.add(new WeakRef(material));
  applyEnv(material);
  return material;
}
function applyEnv(m) {
  const tex = ENV.tex, k = ENV.intensity * (m.userData.skyEnvScale ?? 1);
  if (m.envMap !== tex) { m.envMap = tex; m.needsUpdate = true; }
  m.envMapIntensity = k;
}
function applyEnvAll() {
  for (const ref of ENV.mats) { const m = ref.deref(); if (m) applyEnv(m); else ENV.mats.delete(ref); }
}

// ---- cloud shadows for lit materials (Medium/High) ----
// A large-scale noise drifting with the clouds darkens the direct (sun) light only, so shade stays coloured by
// the sky. Works on Lambert, Phong and Standard materials; chains any existing onBeforeCompile.
// Returns the material. Low quality leaves the material untouched.
let NOISE_TEX = null;
export function skyNoiseTexture() {
  if (NOISE_TEX) return NOISE_TEX;
  // 128x128 tileable value-noise fbm in R, ridged in G, fine grain in B, cell noise in A
  const S = 128, data = new Uint8Array(S * S * 4);
  const lat = (f, seed) => { const a = new Float32Array(f * f); let s = seed; for (let i = 0; i < a.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; a[i] = s / 4294967296; } return a; };
  const octs = [4, 8, 16, 32, 64].map((f, k) => ({ f, g: lat(f, 91 + k * 7) }));
  const sample = (o, x, y) => {
    const fx = x * o.f, fy = y * o.f, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy;
    const g = o.g, F = o.f, at = (i, j) => g[((j % F + F) % F) * F + ((i % F + F) % F)];
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    return (at(ix, iy) * (1 - su) + at(ix + 1, iy) * su) * (1 - sv) + (at(ix, iy + 1) * (1 - su) + at(ix + 1, iy + 1) * su) * sv;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    let f = 0, amp = 0.5, r = 0;
    for (let k = 0; k < 5; k++) { const n = sample(octs[k], u, v); f += amp * n; r += amp * (1 - Math.abs(n * 2 - 1)) ** 2; amp *= 0.5; }
    const i = (y * S + x) * 4;
    data[i] = Math.min(255, f / 0.97 * 255); data[i + 1] = Math.min(255, r / 0.97 * 255);
    data[i + 2] = sample(octs[4], u * 2 % 1, v * 2 % 1) * 255; data[i + 3] = sample(octs[2], u, v) * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  NOISE_TEX = t;
  return t;
}
export const CLOUD_SHADOW_GLSL = `
  float apexCloudShadow(vec3 wp) {
    vec2 p = (wp.xz + uCloudOff) / 3400.0;
    float n = texture2D(tSkyNoise, p).r * 0.7 + texture2D(tSkyNoise, p * 2.7 + 0.31).r * 0.3;
    float cov = clamp(uCover, 0.0, 1.0);
    float sh = smoothstep(0.66 - cov * 0.32, 0.74 - cov * 0.32, n);
    return sh * (1.0 - uOvercast) * (1.0 - uNight);
  }`;
export function addCloudShadows(material, strength = 0.6) {
  if (!material || quality().level === 'low') return material;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    Object.assign(sh.uniforms, { tSkyNoise: { value: skyNoiseTexture() }, uCloudOff: SKY_SHARED.uCloudOff, uCover: SKY_SHARED.uCover, uOvercast: SKY_SHARED.uOvercast, uNight: SKY_SHARED.uNight });
    if (!/varying vec3 vApexWP;/.test(sh.vertexShader)) {
      sh.vertexShader = 'varying vec3 vApexWP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 apw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          apw = instanceMatrix * apw;
        #endif
          vApexWP = (modelMatrix * apw).xyz; }`);
    }
    const head = (/varying vec3 vApexWP;/.test(sh.fragmentShader) ? '' : 'varying vec3 vApexWP;\n') +
      'uniform sampler2D tSkyNoise; uniform vec2 uCloudOff; uniform float uCover, uOvercast, uNight;\n' + CLOUD_SHADOW_GLSL + '\n';
    sh.fragmentShader = head + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse *= 1.0 - ${strength.toFixed(2)} * apexCloudShadow(vApexWP);
      reflectedLight.directSpecular *= 1.0 - ${strength.toFixed(2)} * apexCloudShadow(vApexWP);`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|cshadow';
  material.needsUpdate = true;
  return material;
}

export function createSky(scene, theme) {
  const day = theme.tint.day.map(C), sunset = theme.tint.sunset.map(C);
  const night = [C(0x03060f), C(0x111a33)];
  const lvl = quality().level, QL = lvl === 'low' ? 0 : lvl === 'medium' ? 1 : 2;
  const seed = [...(theme.backdrop?.kind || 'x') + (theme.tint.day[0])].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const sr = (k) => ((Math.imul(seed + k * 7919, 2654435761) >>> 0) / 4294967296);

  const uniforms = {
    top: { value: day[0].clone() }, horizon: { value: day[1].clone() },
    sunDir: SKY_SHARED.uSunDir,
    sunColor: { value: C(0xfff2d0) }, sunSize: { value: 0.99993 },
    stars: { value: 0 }, time: { value: 0 },
    overcast: { value: 0 }, halo: { value: 0 },
    moonDir: { value: new THREE.Vector3(-0.42, 0.55, 0.5).normalize() }, moon: { value: 0 }, moonPhase: { value: 0.35 + sr(1) * 1.4 },
    trailA: { value: new THREE.Vector3(1, 0, 0) }, trailB: { value: new THREE.Vector3(0, 0, 1) }, trailN: { value: new THREE.Vector3(0, 1, 0) },
    trailHead: { value: 0 }, trailAlpha: { value: 0 },
    dusk: { value: 0 }, duskCol: { value: C(0xff7a3a) }, antiCol: { value: C(0xd98fa0) }, shadowCol: { value: C(0x46507a) },
    cirrus: { value: 0.15 + sr(2) * 0.55 }, cirrusCol: { value: C(0xffffff) },
    deckLit: { value: C(0xb8bcc2) }, deckDark: { value: C(0x6a7078) },
    rain: SKY_SHARED.uRain, flash: SKY_SHARED.uFlash, flashAz: { value: 0 }, bolt: { value: 0 }, boltSeed: { value: 0 },
    rainbow: { value: 0 },
    rangeA: { value: new THREE.Vector4(0, 0, 2, 1) }, rangeOn: { value: 0 }, rangeCol: { value: C(0x56606e) }, rangeLit: { value: C(0xffffff) },
    rangeOpen: { value: new THREE.Vector3(0, 0, 0) },       // x, z: direction of the open (sea) side; y: 1 if any
    rangeSnow: { value: 0 }, rangeFar: { value: 0.8 }, rangeSeed: { value: sr(3) * 50 },
    // far cumulus field (beyond the instanced clouds): shares the clouds' lit and shade colours (set in apply)
    cover: SKY_SHARED.uCover, cuLit: { value: C(0xffffff) }, cuShade: { value: C(0xa9b3c4) }, cuAmt: { value: 0.45 + sr(4) * 0.45 },
    cuOff: SKY_SHARED.uCloudOff,
    afterglow: { value: 0 }, setSun: { value: new THREE.Vector3(0.5, 0.1, 0.3) },
    skyGlow: { value: theme.floodlights ? C(0xffb070).multiplyScalar(theme.backdrop?.kind === 'skyline' ? 0.2 : 0.13) : C(0xffc890).multiplyScalar(0.03) },
    rangeForest: { value: 0 }, rangeForestCol: { value: C(0x2c3a28) }, rangeTowns: { value: 0 }, nightK: SKY_SHARED.uNight,
  };
  if (theme.trees?.colors?.length) {       // far woods in the region's own tree colours, in shade
    const avg = new THREE.Color(0, 0, 0);
    for (const h of theme.trees.colors) avg.add(C(h));
    uniforms.rangeForestCol.value.copy(avg.multiplyScalar(0.62 / theme.trees.colors.length));
  }
  SKY_SHARED.skyU = uniforms;   // live dome uniforms: water reflections and the sun glare (post.js) read these
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      #define QL ${QL}
      #define PI 3.14159265
      uniform vec3 top, horizon, sunColor, sunDir, moonDir, trailA, trailB, trailN, duskCol, antiCol, shadowCol, cirrusCol, deckLit, deckDark;
      uniform vec3 rangeCol, rangeLit, rangeOpen;
      uniform vec4 rangeA;
      uniform float sunSize, stars, time, overcast, halo, moon, moonPhase, trailHead, trailAlpha, dusk, cirrus;
      uniform float rain, flash, flashAz, bolt, boltSeed, rainbow, rangeOn, rangeSnow, rangeFar, rangeSeed;
      uniform vec3 cuLit, cuShade; uniform float cover, cuAmt; uniform vec2 cuOff;
      uniform vec3 rangeForestCol, skyGlow, setSun; uniform float afterglow; uniform float rangeForest, rangeTowns, nightK;
      varying vec3 vDir;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float hash2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float lum3(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
      float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash2(i), hash2(i+vec2(1,0)), f.x), mix(hash2(i+vec2(0,1)), hash2(i+vec2(1,1)), f.x), f.y); }
      float fbm2(vec2 p, int oct){ float f = 0.0, a = 0.5; for (int k = 0; k < 6; k++) { if (k >= oct) break; f += a * vn2(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return f; }
      // ridge line of a distant range at azimuth vector c (on a circle, so there is no seam)
      float rangeH(vec2 c, float s, float style){
        vec2 p = c * rangeA.z + s;
        float n;
        if (style < 0.5) {             // jagged: ridged multifractal
          n = 0.0; float a = 0.5, w = 1.0;
          for (int k = 0; k < ${QL ? 6 : 4}; k++) { float r = 1.0 - abs(vn2(p) * 2.0 - 1.0); r = r * r * w; w = clamp(r * 1.8, 0.0, 1.0); n += a * r; p = p * 2.1 + 3.1; a *= 0.5; }
          n = n * 1.35;
        } else if (style < 1.5) {      // rolling
          n = fbm2(p, ${QL ? 5 : 3});
          n = n * n * 1.7;
        } else {                       // mesas and buttes: flat tops, steep sides, a little talus
          float f = fbm2(p * 0.8, ${QL ? 4 : 3});
          n = smoothstep(0.46, 0.5, f) * 0.75 + smoothstep(0.56, 0.6, f) * 0.35 + 0.08 * f;
        }
        return rangeA.x + rangeA.y * n;
      }
      void main(){
        vec3 dir = normalize(vDir);
        float h = dir.y, hp = max(h, 0.0);
        vec3 sd = normalize(sunDir);
        // ---- clear-sky gradient with a bright, whitish band at the horizon ----
        vec3 col = mix(horizon, top, pow(hp, 0.5));
        col = mix(col, horizon * 1.05 + vec3(0.02), exp(-hp * 24.0) * 0.4 * (1.0 - overcast));
        col = mix(col, horizon * 0.85, smoothstep(0.0, -0.15, h));
        // ---- sunset: warm glow on the sun's side, Belt of Venus and Earth shadow opposite ----
        vec2 hd = normalize(dir.xz + vec2(1e-5)), sh2 = normalize(sd.xz + vec2(1e-5));
        // clamped: straight above (or below) the sun's bearing the dot rounds to just past 1, and pow() of the
        // then-negative 0.5 - 0.5 * az is undefined (NaN on Metal): a dotted column of black and blown-out specks
        // above the sun that bloom smeared into blobs (QA #29)
        float az = clamp(dot(hd, sh2), -1.0, 1.0);
        if (dusk > 0.001) {
          float towards = pow(0.5 + 0.5 * az, 2.5), away = pow(0.5 - 0.5 * az, 1.5);
          float k = dusk * (1.0 - 0.85 * overcast);
          // twilight gradient: the warm horizon belongs to the sun's side; away from it the horizon is a cooler,
          // paler lilac. Upward the colour passes through a pale, desaturated band (not a muddy mix of orange
          // and violet) to the deepening blue overhead, so the glow hugs the horizon.
          vec3 hAway = mix(vec3(lum3(horizon)) * vec3(0.86, 0.84, 0.98), antiCol, 0.35);
          vec3 hz2 = mix(hAway, horizon, smoothstep(-0.55, 0.85, az));
          float t = pow(hp, 0.42);
          vec3 mid = mix(vec3(lum3(hz2) * 0.95) * vec3(0.9, 0.9, 1.06), top, 0.3);
          vec3 tw = (1.0 - t) * (1.0 - t) * hz2 + 2.0 * t * (1.0 - t) * mid + t * t * top;
          tw = mix(tw, hz2 * 1.05 + vec3(0.02), exp(-hp * 24.0) * 0.4);
          col = mix(col, tw, k * smoothstep(-0.02, 0.0, h));
          col = mix(col, duskCol, k * towards * exp(-hp * 7.0) * 0.5);
          col = mix(col, antiCol, k * away * smoothstep(0.015, 0.07, h) * exp(-hp * 7.0) * 0.55);
          col = mix(col, shadowCol, k * away * smoothstep(0.05, 0.0, h) * 0.55);
        }
        // afterglow: once the sun is down, a last band of orange and rose low over where it set
        if (afterglow > 0.0) {
          float ta = clamp(dot(hd, normalize(setSun.xz + vec2(1e-5))), -1.0, 1.0);
          float ag = pow(0.5 + 0.5 * ta, 4.0) * exp(-hp * 11.0) * smoothstep(-0.03, 0.01, h);
          col += (duskCol * 0.55 + vec3(0.12, 0.03, 0.05)) * ag * afterglow * 0.8;
        }
        float d = dot(dir, sd);
        float vis = (1.0 - moon) * (1.0 - 0.94 * overcast);             // the sun's disc and glow go at night and behind cloud
        // disc with limb darkening, then a Mie forward-scattering glow (Henyey-Greenstein-like)
        float disc = smoothstep(sunSize, sunSize + (1.0 - sunSize) * 0.35, d);
        float limb = sqrt(clamp((d - sunSize) / (1.0 - sunSize), 0.0, 1.0));
        col += sunColor * disc * (1.3 + 0.9 * limb) * vis;
        float g = 0.8, mie = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * d, 1.5);
        col += sunColor * mie * 0.012 * vis * (1.0 + 2.0 * dusk * exp(-hp * 5.0));
        col += sunColor * pow(max(d, 0.0), 8.0) * 0.12 * halo * vis;     // wide soft halo through thin cloud
        float ang = acos(clamp(d, -1.0, 1.0));
        col += sunColor * exp(-pow((ang - 0.384) / 0.014, 2.0)) * 0.035 * halo * vis * smoothstep(0.0, 0.1, h);  // faint 22-degree ring
        // ---- light dome: after dark the venue's floodlights (and any town) light the haze over the horizon in a
        // low warm glow, so distant ridges stand as silhouettes against it rather than against black ----
        if (nightK > 0.0) {
          float gl = exp(-max(h, 0.0) * 9.0) * (0.75 + 0.25 * vn2(vec2(atan(dir.z, dir.x) * 3.0, 1.0)));
          col += skyGlow * gl * nightK * (1.0 + 1.5 * overcast) * smoothstep(-0.05, 0.0, h);
        }
        // ---- night: stars (varied brightness and colour, dimmed near the horizon) and the Milky Way ----
        if (stars > 0.0 && h > 0.0) {
          float ext = smoothstep(0.0, 0.3, h);
          vec3 N = normalize(vec3(0.35, 0.55, -0.76));
          float bd = dot(dir, N);
          float band = exp(-bd * bd / 0.02);
          ${QL ? `
          float mw = band * (0.45 + 0.9 * vn(dir * 7.0 + 3.0) * vn(dir * 19.0));
          float lanes = smoothstep(0.45, 0.75, vn(dir * 11.0 + 1.3)) * exp(-bd * bd / 0.004);
          col += vec3(0.5, 0.56, 0.72) * mw * (1.0 - 0.75 * lanes) * 0.13 * stars * ext;` : ''}
          vec3 sp = dir * 520.0;
          vec3 cell = floor(sp);
          float s = hash(cell);
          float thr = 0.991 - 0.007 * band;
          if (s > thr) {
            vec3 jit = vec3(hash(cell + 1.7), hash(cell + 4.1), hash(cell + 8.3)) * 0.6 + 0.2;
            float dd = length(fract(sp) - jit);
            float mag = pow(hash(cell + 2.9), 5.0) * 2.2 + 0.25;
            float tw = 0.75 + 0.25 * sin(time * (2.0 + 4.0 * s) + s * 60.0);
            vec3 tint = mix(vec3(1.0, 0.82, 0.66), vec3(0.72, 0.82, 1.0), hash(cell + 5.5));
            col += tint * smoothstep(0.42, 0.0, dd) * mag * tw * stars * ext;
          }
        }
        // ---- moon with its phase, earthshine on the dark part, and a glow ----
        if (moon > 0.0) {
          vec3 md = normalize(moonDir);
          float dm = dot(dir, md);
          vec3 mu = normalize(cross(md, vec3(0.0, 1.0, 0.0))), mv = cross(mu, md);
          vec2 q = vec2(dot(dir, mu), dot(dir, mv)) / 0.022;
          float r2 = dot(q, q);
          if (dm > 0.0 && r2 < 1.0) {
            vec3 nrm = vec3(q, sqrt(1.0 - r2));
            float lit = smoothstep(-0.04, 0.08, dot(nrm, normalize(vec3(sin(moonPhase), 0.15, cos(moonPhase)))));
            float maria = vn(vec3(q * 3.2, 1.7)) * 0.6 + vn(vec3(q * 7.0, 4.1)) * 0.4;
            vec3 mc = vec3(0.95, 0.94, 0.9) * (0.74 + 0.26 * smoothstep(0.45, 0.7, maria)) * (0.035 + 0.965 * lit) * (0.85 + 0.15 * nrm.z);
            col = mix(col, mc * 1.15, moon * smoothstep(1.0, 0.88, r2) * (1.0 - 0.85 * overcast));
          }
          col += vec3(0.55, 0.62, 0.8) * (pow(max(dm, 0.0), 900.0) * 0.3 + pow(max(dm, 0.0), 60.0) * 0.05 * (0.4 + overcast)) * moon;
        }
        // contrail: a thin bright line along a great circle behind a moving aircraft, widening and fading with age
        if (trailAlpha > 0.0 && h > 0.02) {
          float th = atan(dot(dir, trailB), dot(dir, trailA));
          float age = trailHead - th;
          float w = 0.0007 + age * 0.012;
          float tb = smoothstep(w, w * 0.25, abs(dot(dir, trailN)));
          // soft, not a ruled line (QA #32): the head grows in over a short stretch, the older trail breaks into
          // uneven lengths, and it thins out toward the horizon instead of stopping at a hard cut
          float head = smoothstep(0.0, 0.012, age);
          float breakup = mix(1.0, smoothstep(0.25, 0.7, vn2(vec2(th * 60.0, 3.7))), smoothstep(0.08, 0.5, age));
          float low = smoothstep(0.02, 0.14, h);
          col = mix(col, vec3(1.0) * mix(lum3(horizon) * 0.95, 1.0, 0.5), tb * head * breakup * low * smoothstep(0.9, 0.0, age) * trailAlpha);
        }
        // ---- cirrus: fine streaks very high up, lit by the low sun at dusk ----
        ${QL ? `
        if (cirrus > 0.0 && h > 0.02) {
          vec2 p = dir.xz / (h + 0.18) * 1.3;
          p = mat2(0.8, -0.6, 0.6, 0.8) * p;
          float n = fbm2(p * vec2(1.0, 7.0) + vec2(time * 0.003, 0.0), 5);
          float patchy = smoothstep(0.45, 0.7, fbm2(p * 0.35 + 5.0, 3));
          float m = smoothstep(0.55, 0.85, n) * patchy;
          col = mix(col, cirrusCol, clamp(m, 0.0, 1.0) * cirrus * 0.35 * smoothstep(0.04, 0.3, h) * (1.0 - overcast));
        }` : ''}
        // ---- far cumulus: a field of fair-weather clouds on a plane ~1.6 km up, seen far off, so it crowds
        // toward the horizon in rows (perspective), beyond the instanced clouds overhead. Tops lit from the
        // sun's side, flat grey bases, a bright rim against a low sun, melting into the horizon haze. ----
        if (h > 0.004 && h < 0.3) {
          float dist = 1.0 / (h + 0.03);                                    // ~ distance over the cloud height
          vec2 p = dir.xz * dist * vec2(1.3, 1.3) + cuOff / 900.0 + vec2(rangeSeed, 0.0);
          // clumps: big heaped clouds with gaps of clear sky between them, not an even sheet of flecks
          float d = fbm2(p, ${QL ? 5 : 3}) * 0.75 + vn2(p * 0.35 + 7.0) * 0.35 - 0.05;
          float thr = mix(0.66, 0.46, clamp(cuAmt * (cover - 0.2), 0.0, 1.0));
          float c = smoothstep(thr, thr + 0.12, d);
          if (c > 0.002) {
            vec2 toS = normalize(sh2) * 0.35;
            float dS = fbm2(p + toS, ${QL ? 4 : 2}) * 0.75 + vn2((p + toS) * 0.35 + 7.0) * 0.35 - 0.05;   // density toward the sun
            float lit = clamp(0.55 + (d - dS) * 5.0, 0.0, 1.0);
            float base = smoothstep(thr + 0.02, thr + 0.3, d);                  // thick middles: the grey undersides
            vec3 cc = mix(cuShade, cuLit, lit * (1.0 - 0.45 * base));
            cc += sunColor * pow(max(az, 0.0), 6.0) * (1.0 - c) * 0.6 * (1.0 - moon);   // silver edges toward the sun
            float far = exp(-h * 16.0);
            cc = mix(cc, horizon, far * 0.75 + 0.1);
            float fade = smoothstep(0.004, 0.03, h) * smoothstep(0.3, 0.14, h) * (1.0 - overcast);
            col = mix(col, cc, c * fade * 0.92);
          }
        }
        // ---- stratus deck: covers the sky as overcast rises, darker where it is thick; low scud in the rain ----
        if (overcast > 0.01 && h > -0.05) {
          float pr = 1.0 / (hp + 0.07);
          vec2 p = dir.xz * pr * 0.8 + vec2(time * 0.004, time * 0.0013);
          float n = fbm2(p, ${QL ? 5 : 3});
          float cov = smoothstep(1.02 - overcast * 0.95, 1.26 - overcast * 0.95, n + 0.25 * overcast);
          vec3 dc = mix(deckLit, deckDark, smoothstep(0.4, 0.75, n) * (0.4 + 0.6 * overcast));
          dc = mix(dc, horizon, exp(-hp * (9.0 - 4.0 * rain)) * (0.55 + 0.4 * rain));   // far deck fades into the haze
          col = mix(col, dc, cov);
          if (rain > 0.2) {
            vec2 q = dir.xz * pr * 1.6 + vec2(time * 0.03, time * 0.012);
            float sn = fbm2(q, ${QL ? 4 : 2});
            float m = smoothstep(0.55, 0.72, sn) * smoothstep(0.2, 0.6, rain) * smoothstep(-0.02, 0.06, h);
            col = mix(col, deckDark * 0.78, m * 0.75);
          }
        }
        // ---- distant ranges: two hazy bands, the further one paler ----
        if (rangeOn > 0.5 && h < 0.2 && h > -0.03) {
          vec2 c = hd;
          float open = rangeOpen.y * smoothstep(0.1, 0.5, dot(c, rangeOpen.xz));
          float haze0 = 0.56 + 0.2 * overcast + 0.4 * rain;
          for (int b = 0; b < 2; b++) {
            float fb = float(b);
            float s = rangeSeed + fb * 17.3;
            float rh = rangeH(c * (1.0 - 0.25 * fb), s, rangeA.w) * mix(1.0, rangeFar, 1.0 - fb);
            rh *= 1.0 - open * (0.75 + 0.25 * fb);
            if (h < rh) {
              // aerial perspective: the further band and the foot of each range sit deeper in the haze
              float hz = clamp(haze0 + (1.0 - fb) * 0.2 + 0.25 * smoothstep(rh, 0.0, h), 0.0, 0.97);
              vec3 rc = rangeCol * rangeLit;
              ${QL ? `
              // rock texture: gullies and ribs running down the faces, lit a little more on the sun's side
              float az2 = atan(c.y, c.x);
              float rib = fbm2(vec2(az2 * 90.0 + h * 140.0 * sign(sin(az2 * 37.0)), h * 60.0), 4);
              float e = 0.02;
              vec2 c2 = vec2(c.x * cos(e) - c.y * sin(e), c.x * sin(e) + c.y * cos(e));
              float slope = (rangeH(c2 * (1.0 - 0.25 * fb), s, rangeA.w) * mix(1.0, rangeFar, 1.0 - fb) - rh) / e;
              float face = clamp(-slope * dot(vec2(-c.y, c.x), sh2) * 3.0, -1.0, 1.0);
              rc *= (0.8 + 0.4 * rib) * (0.92 + 0.16 * face * (1.0 - overcast));` : ''}
              // snow above a snow line, patchy, thinning on the lower edge
              float sl = rangeA.x + rangeA.y * mix(1.0, rangeFar, 1.0 - fb) * 0.42;
              float sn = smoothstep(sl, sl + 0.006, h + (vn2(vec2(atan(c.y, c.x) * 160.0, h * 400.0)) - 0.5) * 0.008);
              rc = mix(rc, vec3(0.93, 0.95, 1.0) * rangeLit, rangeSnow * sn);
              float azR = atan(c.y, c.x);
              vec3 glow = vec3(0.0);
              // forest on the lower slopes: dark, clumpy woods up to a ragged tree line, meadows in the gaps
              if (rangeForest > 0.0) {
                float tl = mix(0.0, rh, 0.32 + 0.2 * vn2(vec2(azR * 12.0, s)));
                float wood = smoothstep(tl, tl - 0.004, h) * smoothstep(0.3, 0.55, vn2(vec2(azR * 55.0, s + 3.0)) + 0.25);
                float clumps = 0.75 + 0.35 * vn2(vec2(azR * 900.0, h * 900.0));
                rc = mix(rc, rangeForestCol * rangeLit * clumps, wood * rangeForest * (1.0 - sn * rangeSnow));
              }
              // villages strung along the foot of the nearer range: pale walls by day, warm windows after dark
              if (rangeTowns > 0.0 && b == 1) {
                float town = smoothstep(0.62, 0.78, vn2(vec2(azR * 30.0, s + 9.0)));
                float foot = smoothstep(0.0065, 0.0015, h) * step(0.0, h);
                vec2 wc = vec2(azR * 900.0, h * 900.0);
                float win = step(0.7, hash2(floor(wc))) * smoothstep(0.5, 0.15, length(fract(wc) - 0.5));
                float houses = town * foot * smoothstep(0.35, 0.6, vn2(wc * 0.2));
                rc = mix(rc, vec3(0.82, 0.8, 0.74) * rangeLit, houses * 0.5 * (1.0 - nightK) * rangeTowns);
                glow = vec3(1.0, 0.7, 0.36) * win * town * foot * nightK * rangeTowns * (0.8 + 0.2 * sin(time * 0.7 + hash2(floor(wc)) * 40.0));
              }
              col = mix(rc, mix(horizon, top, 0.12), hz * (1.0 - 0.35 * fb * (1.0 - rain)));
              col += glow * 2.2 * (1.0 - 0.5 * hz);
            }
          }
        }
        // ---- rain curtains in the distance (virga that does not reach the ground in light rain) ----
        if (rain > 0.02 && h < 0.24 && h > -0.03) {
          float a2 = atan(dir.z, dir.x);
          float patchy = smoothstep(0.35, 0.7, vn2(vec2(a2 * 2.6 + time * 0.006, 4.0 + boltSeed * 0.0)));
          float streak = 0.55 + 0.45 * vn2(vec2(a2 * 140.0 + h * 25.0, h * 6.0 - time * 0.35));
          float reach = mix(0.07, -0.01, smoothstep(0.1, 0.45, rain));
          float vert = smoothstep(0.24, 0.1, h) * smoothstep(reach, reach + 0.04, h);
          float a = (patchy * streak * 0.7 + 0.3) * vert * smoothstep(0.02, 0.5, rain) * 0.75;
          col = mix(col, mix(horizon, deckDark, 0.45), a * smoothstep(-0.02, 0.05, h));
        }
        // ---- lightning: the cloud lights up around the strike; a jagged bolt on some strikes ----
        if (flash > 0.0) {
          float a2 = atan(dir.z, dir.x);
          float da = abs(mod(a2 - flashAz + PI, 2.0 * PI) - PI);
          col += vec3(0.78, 0.82, 1.0) * flash * (0.18 + 0.9 * exp(-da * da * 6.0)) * smoothstep(-0.02, 0.3, h);
          if (bolt > 0.5 && h > -0.01 && h < 0.21) {
            float x = flashAz + (vn2(vec2(h * 28.0, boltSeed)) - 0.5) * 0.06 + (vn2(vec2(h * 120.0, boltSeed + 3.0)) - 0.5) * 0.014;
            float w = abs(mod(a2 - x + PI, 2.0 * PI) - PI);
            col += vec3(0.92, 0.94, 1.0) * flash * (smoothstep(0.0028, 0.0, w) * 2.0 + exp(-w * 90.0) * 0.35);
          }
        }
        // ---- rainbow: 42 degrees round the antisolar point, red outside, with a faint secondary bow ----
        if (rainbow > 0.0 && h > 0.0) {
          float a = acos(clamp(dot(dir, -sd), -1.0, 1.0));
          float x = (a - 0.733) / 0.03;
          vec3 rb = clamp(vec3(1.0 - abs(x - 0.7) * 1.4, 1.0 - abs(x) * 1.4, 1.0 - abs(x + 0.7) * 1.4), 0.0, 1.0);
          float x2 = (a - 0.895) / 0.045;
          vec3 rb2 = clamp(vec3(1.0 - abs(x2 + 0.7) * 1.4, 1.0 - abs(x2) * 1.4, 1.0 - abs(x2 - 0.7) * 1.4), 0.0, 1.0);
          float m = smoothstep(0.0, 0.05, h) * (0.55 + 0.45 * vn2(vec2(atan(dir.z, dir.x) * 3.0, 2.0)));
          col += (rb * 0.22 + rb2 * 0.07 + vec3(0.03) * smoothstep(0.73, 0.6, a)) * rainbow * m;
        }
        gl_FragColor = vec4(col, 0.0);
      }`,
  }));
  dome.renderOrder = -1;
  scene.add(dome);
  // Aurora (themes with aurora: true): green curtains that show as the sky darkens. See buildAurora below.
  const aurora = theme.aurora ? buildAurora(scene, theme.aurora) : null;

  // Clouds: cumulus built from stacked soft billboards (one instanced draw). The puff texture carries a baked
  // normal (RGB) and density (A); the shader lights each puff per pixel against the sun, darkens and flattens the
  // bases, and adds a silver lining round the edges when the sun is behind. Clusters drift, slowly swell and
  // wrap around the camera. More clusters appear, puffs swell and darken as the sky turns overcast.
  const CL = lvl === 'low' ? { n: 12, p: 9 } : lvl === 'medium' ? { n: 26, p: 15 } : { n: 34, p: 19 };
  const puffTex = (() => {
    const S = 128;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d');
    const blob = (x, y, r, a) => { const e = g.createRadialGradient(x, y, 0, x, y, r); e.addColorStop(0, `rgba(255,255,255,${a})`); e.addColorStop(0.5, `rgba(255,255,255,${a * 0.8})`); e.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = e; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    // a cauliflower: a broad core, big bulges on the upper rim, smaller bulges on those
    blob(64, 72, 44, 1);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (1.02 + i / 8 * 0.96) + (Math.random() - 0.5) * 0.25, r = 22 + Math.random() * 10;
      const bx = 64 + Math.cos(a) * 31, by = 72 + Math.sin(a) * 25;
      blob(bx, by, r * 0.8, 0.95);
      for (let j = 0; j < 2; j++) { const b = a + (Math.random() - 0.5) * 0.9; blob(bx + Math.cos(b) * r * 0.55, by + Math.sin(b) * r * 0.5, r * 0.42, 0.9); }
    }
    const img = g.getImageData(0, 0, S, S), d = img.data;
    const A = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) {
      const y = Math.floor(i / S);
      let a = d[i * 4 + 3] / 255;
      a *= 1 - smooth(0.78, 0.9, y / S);                  // flat base
      A[i] = a;
    }
    // ragged edges: erode the thin outer parts with noise
    for (let i = 0; i < S * S; i++) { const x = i % S, y = Math.floor(i / S); const n = (Math.sin(x * 0.9 + Math.sin(y * 0.7) * 2) * Math.sin(y * 1.1 + Math.cos(x * 0.5) * 2) + 1) * 0.5; A[i] = Math.max(0, A[i] - (1 - A[i]) * n * 0.35 * (A[i] < 0.6 ? 1 : 0)); }
    const H = (x, y) => Math.sqrt(A[Math.min(S - 1, Math.max(0, y)) * S + Math.min(S - 1, Math.max(0, x))]);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const nx = (H(x - 2, y) - H(x + 2, y)) * 2.2, ny = (H(x, y + 2) - H(x, y - 2)) * 2.2;   // canvas y runs down
      const l = Math.hypot(nx, ny, 1);
      d[i * 4] = (nx / l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; d[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255;
      d[i * 4 + 3] = Math.min(255, A[i] * 255);
    }
    // a DataTexture (not the canvas) so the normals survive at low alpha; rows flipped so v = 1 is the top
    const out = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) out.set(d.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
    const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  })();
  const WRAP = 3000;
  const drift = new THREE.Vector2();
  const cloudU = {
    tex: { value: puffTex }, uDrift: { value: drift }, uFocus: { value: new THREE.Vector2() },
    uLit: { value: C(0xffffff) }, uShade: { value: C(0xa9b3c4) }, uSunCol: { value: C(0xfff2d0) }, uSunDir: uniforms.sunDir,
    uHorizon: uniforms.horizon, uAlpha: { value: 0.95 }, uThick: { value: 0 }, uCover: SKY_SHARED.uCover, uTime: SKY_SHARED.uTime,
    uFlash: SKY_SHARED.uFlash,
  };
  const cloudGeo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  cloudGeo.index = quad.index; cloudGeo.setAttribute('position', quad.attributes.position); cloudGeo.setAttribute('uv', quad.attributes.uv);
  const NP = CL.n * CL.p;
  const iCenter = new Float32Array(NP * 3), iOff = new Float32Array(NP * 3), iP = new Float32Array(NP * 4);
  let pk = 0;
  for (let c = 0; c < CL.n; c++) {
    const cx = (Math.random() * 2 - 1) * WRAP, cz = (Math.random() * 2 - 1) * WRAP, cy = 520 + Math.random() * 300;
    const w = 380 + Math.random() * 460, ht = w * (0.32 + Math.random() * 0.3);
    const cover = c / CL.n;                              // the order clusters appear in as cover rises
    const puffs = [];
    for (let k = 0; k < CL.p; k++) {
      const r = Math.sqrt(Math.random()), a = Math.random() * 6.283;
      const ox = Math.cos(a) * r * w * 0.42, oz = Math.sin(a) * r * w * 0.28;
      const top = (1 - r * r) * (0.45 + Math.random() * 0.55);
      puffs.push([ox, top * ht, oz, (0.3 + 0.28 * (1 - r)) * w * (0.75 + Math.random() * 0.4), top]);
    }
    puffs.sort((u, v) => u[1] - v[1]);                  // the base layer first, so lit tops draw over shaded bases
    for (const [ox, oy, oz, size, top] of puffs) {
      iCenter.set([cx, cy, cz], pk * 3); iOff.set([ox, oy, oz], pk * 3); iP.set([size, top, cover, Math.random() * 6.283], pk * 4); pk++;
    }
  }
  cloudGeo.setAttribute('iCenter', new THREE.InstancedBufferAttribute(iCenter, 3));
  cloudGeo.setAttribute('iOff', new THREE.InstancedBufferAttribute(iOff, 3));
  cloudGeo.setAttribute('iP', new THREE.InstancedBufferAttribute(iP, 4));
  cloudGeo.instanceCount = NP;
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudU, transparent: true, depthWrite: false, fog: false,
    // keep the destination alpha, so over the sky the pixel stays a display-colour sky pixel for post.js
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec3 iCenter, iOff; attribute vec4 iP; uniform vec2 uDrift, uFocus; uniform vec3 uSunDir; uniform float uThick, uCover, uTime;
      varying vec2 vUv; varying float vTop, vFar, vVis; varying vec3 vSunV;
      void main(){
        vec3 c = iCenter;
        c.x = uFocus.x + mod(c.x + uDrift.x - uFocus.x + ${WRAP.toFixed(1)}, ${(2 * WRAP).toFixed(1)}) - ${WRAP.toFixed(1)};
        c.z = uFocus.y + mod(c.z + uDrift.y - uFocus.y + ${WRAP.toFixed(1)}, ${(2 * WRAP).toFixed(1)}) - ${WRAP.toFixed(1)};
        vVis = smoothstep(iP.z - 0.06, iP.z, uCover);
        float breathe = 1.0 + 0.07 * sin(uTime * 0.04 + iP.w) * (0.5 + iP.y);     // slow growth and decay
        vec3 off = iOff * vec3(1.0 + uThick * 0.35, (1.0 + uThick * 0.6) * breathe, 1.0 + uThick * 0.35);
        vec3 wp = c + off;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        float sz = iP.x * (1.0 + uThick * 0.45) * vVis * breathe;
        mv.xy += position.xy * sz * vec2(1.0, mix(0.6, 1.0, smoothstep(0.0, 0.35, iP.y)));   // flat-bottomed base puffs
        gl_Position = projectionMatrix * mv;
        vUv = uv; vTop = iP.y;
        vSunV = normalize(mat3(viewMatrix) * uSunDir);
        float dist = length(wp.xz - uFocus);
        vFar = smoothstep(900.0, ${(WRAP * 0.98).toFixed(1)}, dist);
      }`,
    fragmentShader: `
      uniform sampler2D tex; uniform vec3 uLit, uShade, uSunCol, uHorizon; uniform float uAlpha, uThick, uFlash;
      varying vec2 vUv; varying float vTop, vFar, vVis; varying vec3 vSunV;
      void main(){
        vec4 t = texture2D(tex, vUv);
        float a = t.a;
        if (a < 0.01 || vVis < 0.01) discard;
        vec3 n = normalize(t.rgb * 2.0 - 1.0);
        float ndl = dot(n, vSunV);
        float y = clamp(vTop * 0.55 + vUv.y * 0.75 - 0.12, 0.0, 1.0);             // brighter up the puff and up the cloud
        float lit = smoothstep(0.0, 0.85, y) * 0.55 + clamp(ndl * 0.55 + 0.45, 0.0, 1.0) * 0.45;
        lit *= 1.0 - 0.25 * smoothstep(0.75, 1.0, a) * (1.0 - y);                 // dense cores are darker below
        vec3 col = mix(uShade, uLit, lit);
        col += uSunCol * max(ndl, 0.0) * 0.16 * (1.0 - uThick) * y;               // sun side catches more light
        float back = max(-vSunV.z, 0.0);                                         // sun behind the cloud: bright rims
        col += uSunCol * back * back * pow(1.0 - a, 1.5) * 0.9 * (1.0 - uThick);
        col += vec3(0.7, 0.75, 0.95) * uFlash * 0.6;
        col = mix(col, uHorizon, vFar * 0.7);                                      // distant clouds fade into the haze
        gl_FragColor = vec4(col, a * uAlpha * (1.0 - vFar * vFar) * vVis);
      }`,
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.frustumCulled = false; cloudMesh.renderOrder = 1;
  scene.add(cloudMesh);
  const clouds = [];        // (kept for compatibility: the old flat cloud planes are now the instanced cluster above)

  // Birds: a few small flocks circling over the circuit, wings flapping in the vertex shader. Not on Low.
  let birds = null;
  if (lvl !== 'low') {
    const NB = lvl === 'high' ? 34 : 20;
    const bg = new THREE.BufferGeometry();
    // a V: two swept wings and a small body, wings along x, flying toward +z
    bg.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.35, -1.0, 0.0, -0.25, 0, 0, -0.1,
      0, 0, 0.35, 0, 0, -0.1, 1.0, 0.0, -0.25,
      0, 0.02, 0.45, -0.08, 0, -0.5, 0.08, 0, -0.5,
    ], 3));
    bg.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(27).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const bird = new THREE.InstancedMesh(bg, new THREE.MeshLambertMaterial({ color: theme.water ? 0xe8ebee : 0x2a2b30, side: THREE.DoubleSide }), NB);
    const orb = new Float32Array(NB * 4), ctr = new Float32Array(NB * 3);
    const flocks = Math.max(2, Math.round(NB / 7));
    for (let k = 0; k < NB; k++) {
      const f = k % flocks;
      orb.set([40 + ((f * 53) % 90) + Math.random() * 14, (0.18 + ((f * 7) % 5) * 0.03) * (f % 2 ? 1 : -1), Math.random() * 0.5 + f * 1.7, Math.random() * 6.283], k * 4);
      ctr.set([f, 0, Math.random() * 8 - 4], k * 3);        // flock id, -, height offset (placed on the first update)
    }
    bg.setAttribute('aOrb', new THREE.InstancedBufferAttribute(orb, 4));
    bg.setAttribute('aCtr', new THREE.InstancedBufferAttribute(ctr, 3));
    const flockPos = Array.from({ length: flocks }, () => new THREE.Vector3());
    const bu = { uFlock: { value: flockPos } };
    bird.material.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = SKY_SHARED.uTime; sh.uniforms.uNight = SKY_SHARED.uNight; sh.uniforms.uFlock = bu.uFlock;
      sh.vertexShader = `uniform float uTime, uNight; uniform vec3 uFlock[${flocks}]; attribute vec4 aOrb; attribute vec3 aCtr;\n` + sh.vertexShader.replace('#include <begin_vertex>', `
        float an = uTime * aOrb.y + aOrb.z;
        vec3 cen = uFlock[int(aCtr.x + 0.5)];
        vec3 pos = cen + vec3(cos(an) * aOrb.x, aCtr.z + sin(uTime * 0.3 + aOrb.w) * 3.0, sin(an) * aOrb.x);
        vec3 fw = normalize(vec3(-sin(an), 0.0, cos(an)) * sign(aOrb.y));
        vec3 rt = vec3(fw.z, 0.0, -fw.x);
        vec3 p = position * 1.6;
        float glide = smoothstep(0.2, 0.6, sin(uTime * 0.35 + aOrb.w));
        p.y += abs(p.x) * sin(uTime * 9.0 + aOrb.w * 5.0) * 0.55 * (1.0 - glide) + abs(p.x) * 0.12 * glide;
        p.y -= p.x * 0.18 * sign(aOrb.y);                                            // bank into the turn
        vec3 transformed = pos + rt * p.x + vec3(0.0, p.y, 0.0) + fw * p.z;
        transformed *= step(uNight, 0.6);`);
    };
    bird.material.customProgramCacheKey = () => 'apex-birds-' + flocks;
    bird.frustumCulled = false;
    scene.add(bird);
    birds = { flockPos, placed: false };
  }

  const hemi = new THREE.HemisphereLight(0xdaeeff, 0x4a6b2f, 1.1);
  // High: SunLight (three.js r188) with two cascaded shadow maps fitted to the view each frame, so the car gets
  // a sharp shadow in the near cascade and grandstands, gantries and trees still cast out to SUN_FAR metres in the
  // far one. Medium and Low keep one DirectionalLight whose box follows the car (cheaper, one shadow pass).
  const cascades = lvl === 'high' && !/[?&]sun=single\b/.test(globalThis.location?.search || '');   // ?sun=single: High with one shadow box (A/B)
  const sun = cascades ? new SunLight(0xfff1d6, 2.4) : new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  // shadow box: tighter on High (sharper near the car), and pushed ahead of the car in update() so the
  // texels go where the camera looks instead of half of them landing behind it
  const half = lvl === 'high' ? 55 : lvl === 'low' ? 70 : 62;
  sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
  // penumbra: the PCF kernel's radius in shadow-map texels. High's 4096 map over a ~110 m box is ~2.7 cm a
  // texel, so radius 1 gives razor edges; a wider disc reads like the sun's real half-degree penumbra.
  sun.shadow.radius = lvl === 'high' ? 3.2 : lvl === 'medium' ? 1.8 : 1;
  if (cascades) {
    // per cascade: 2048 texels. The near cascade covers the first ~40 m of view (about 2-3 cm a texel), the far one
    // the rest out to SUN_FAR. camera.near is the room above the highest caster; camera.far the shadow distance.
    sun.shadow.mapSize.set(SUN_CASCADE, SUN_CASCADE);
    sun.shadow.camera.near = 2; sun.shadow.camera.far = SUN_FAR;
    sun.shadow.radius = 1.6;
  }
  scene.add(hemi, sun);
  if (sun.target) scene.add(sun.target);
  scene.fog = new THREE.Fog(day[1].getHex(), 500, 2600);
  scene.background = new THREE.Color();
  scene.userData.sky = null;      // set below (debug access to the live sky)

  const state = { t: -1, night: 0, overcast: 0, rain: 0, rainbow: 0, sunOffset: new THREE.Vector3(), applied: false };
  SKY_SHARED.theme = theme;

  // ---- image-based lighting: a small sky-only scene rendered into a PMREM for the vehicles (see useSkyEnv) ----
  // Same gradient as the dome (shares its uniforms), a big bright sun blob for clear-coat highlights, and a
  // ground hemisphere in the theme's ground colour, lit to match the time of day. No stars or clouds.
  const groundBase = new THREE.Color(theme.ground || '#5a6b45').lerp(new THREE.Color(0x55585c), 0.6);   // mostly asphalt grey
  const envUniforms = {
    top: uniforms.top, horizon: uniforms.horizon, sunDir: uniforms.sunDir, sunColor: uniforms.sunColor,
    ground: { value: groundBase.clone() }, sunBoost: { value: 12 },
  };
  let envScene = null, envRT = null, envKey = null, envRenderer = null, envIntensity = 1;
  function makeEnvScene() {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: envUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top, horizon, sunColor, sunDir, ground; uniform float sunBoost; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 col = mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55));
          col = mix(col, ground, smoothstep(0.0, -0.08, h));                   // ground below the horizon
          float s = dot(d, normalize(sunDir));
          col += sunColor * smoothstep(0.985, 0.998, s) * sunBoost;           // sun blob (bigger than the disc)
          col += sunColor * pow(max(s,0.0), 24.0) * 0.6;                      // glow
          gl_FragColor = vec4(col, 1.0);
        }`,
    })));
    return s;
  }

  // scratch colours (no allocation per call)
  const K = { top: new THREE.Color(), hor: new THREE.Color(), a: new THREE.Color(), b: new THREE.Color(), sunCol: new THREE.Color(), dir: new THREE.Vector3() };
  const COL = {
    sunDay: C(0xfff2d6), sunSet: C(0xff9a55), sunNight: C(0xbcd0ff), white: C(0xffffff), grey: C(0xdde3ea), moon: C(0xc4d2f2),
    hemiDay: C(0xdaeeff), hemiSet: C(0xc9c4d4),   // sunset fill comes from the darkening sky overhead (cool), warmth from the sun itself
    hemiNight: C(0x6f7fb0), hemiOver: C(0xb9c0c8),
    gDay: C(0x4a5a3a), gNight: C(0x101018), gOver: C(0x3a3f3a),
    litDay: C(0xffffff), litSet: C(0xffc49a), litNight: C(0x2c3349),
    shDay: C(0x9ba7ba), shSet: C(0x7a5a72), shNight: C(0x121827),
    duskA: C(0xff6a2a), duskB: C(0xff9a50), anti: C(0xd8909e), eshadow: C(0x4a5078),
    cirDay: C(0xfbfdff), cirSet: C(0xffb080), cirNight: C(0x1b2235),
    rain: C(0x7c8794), twiH: C(0x3a4a7e),
  };
  const mixTo = (out, a, b, k) => out.copy(a).lerp(b, k);
  // light bounced up from the land takes the region's ground colour (warm off sand and red earth, green off
  // lawns), at about the old green bounce's brightness
  if (theme.ground) {
    const gc = C(theme.ground).lerp(COL.gDay, 0.3);
    COL.gDay.copy(gc.multiplyScalar(lum(COL.gDay) * 1.05 / Math.max(0.02, lum(gc))));
  }

  // Time of day, then overcast and rain on top of it (see setOvercast), so they compose in any order.
  function apply() {
    const t = state.t, k = state.overcast, rn = state.rain;
    const kSun = smooth(0, 0.5, t), kNight = smooth(0.5, 1, t);
    state.night = smooth(0.55, 0.9, t);
    SKY_SHARED.uNight.value = state.night; SKY_SHARED.uOvercast.value = k;
    const topC = mixTo(K.top, day[0], sunset[0], kSun).lerp(night[0], kNight);
    // after sunset the horizon passes through a deep twilight blue on its way to night (a straight blend of
    // orange to navy goes through a muddy mauve-brown); the last warmth stays low on the sun's side (afterglow)
    const horC = mixTo(K.hor, day[1], sunset[1], kSun).lerp(COL.twiH, smooth(0.05, 0.55, kNight) * (1 - smooth(0.75, 1, kNight)) * 0.75).lerp(night[1], kNight);
    if (k > 0) {
      // grey the dome: a flat grey a bit darker than the clear horizon, the zenith darker still; rain darkens
      // it further and turns it a little blue
      const lh = lum(horC) * (1 - 0.22 * rn);
      topC.lerp(K.a.setRGB(lh * 0.6, lh * 0.63, lh * 0.68), k * 0.9);
      horC.lerp(K.a.setRGB(lh * 0.8, lh * 0.83, lh * 0.87), k * 0.85);
    }
    // in rain the horizon becomes a flat grey-blue murk; the dome, the fog and the far terrain all fade to it
    const g = lum(horC);
    if (rn > 0) horC.lerp(K.a.copy(COL.rain).multiplyScalar(Math.max(0.12, g * 1.02) / lum(COL.rain)), rn * 0.45);
    uniforms.top.value.copy(topC); uniforms.horizon.value.copy(horC);
    SKY_SHARED.uZenith.value.copy(topC); SKY_SHARED.uHorizon.value.copy(horC); displayToLinearColor(SKY_SHARED.uZenithLin.value, topC);
    uniforms.overcast.value = k;
    // sun goes from high to the horizon; at night the light comes from the moon
    const elev = t < 0.75 ? lerp(0.95, 0.06, smooth(0, 0.6, t)) : lerp(0.06, 0.7, smooth(0.75, 1, t));
    const dir = K.dir.set(0.55, elev, 0.35).normalize();
    const sunCol = mixTo(K.sunCol, COL.sunDay, COL.sunSet, kSun).lerp(COL.sunNight, kNight);
    uniforms.sunDir.value.copy(kNight > 0.5 ? uniforms.moonDir.value : dir);
    uniforms.sunColor.value.copy(sunCol).multiplyScalar((1 - 0.6 * kNight) * (1 - 0.9 * k));
    uniforms.sunSize.value = lerp(0.99993, 0.99995, kNight);
    uniforms.stars.value = state.night * (1 - k);
    uniforms.moon.value = smooth(0.6, 0.9, t);
    uniforms.halo.value = (1 - kNight) * (0.5 + 1.6 * Math.max(0, 1 - Math.abs(k - 0.35) / 0.35)) * (1 - smooth(0.6, 1, k));
    // dusk colours peak at sunset and linger into twilight
    const dusk = smooth(0.25, 0.5, t) * (1 - smooth(0.62, 0.85, t));
    uniforms.dusk.value = dusk; SKY_SHARED.uDusk.value = dusk;
    uniforms.afterglow.value = smooth(0.5, 0.66, t) * (1 - smooth(0.82, 0.97, t)) * (1 - k);
    uniforms.setSun.value.copy(dir);
    uniforms.duskCol.value.copy(COL.duskA).lerp(COL.duskB, 1 - smooth(0.5, 0.6, t)).lerp(horC, 0.25);
    uniforms.antiCol.value.copy(COL.anti).lerp(horC, 0.4);
    uniforms.shadowCol.value.copy(COL.eshadow).lerp(topC, 0.35);
    uniforms.cirrusCol.value.copy(COL.cirDay).lerp(COL.cirSet, smooth(0.3, 0.5, t)).lerp(COL.cirNight, kNight);
    // stratus deck: lit grey on top of a darker, thicker underside; rain makes it darker and bluer
    uniforms.deckLit.value.setRGB(g * 0.92, g * 0.94, g * 0.98).multiplyScalar(1 - 0.18 * rn);
    uniforms.deckDark.value.setRGB(g * 0.5, g * 0.54, g * 0.6).multiplyScalar(1 - 0.25 * rn);
    // distant ranges take the light of the sky
    const L = lerp(lerp(1, 0.75, kSun), 0.12, kNight) * (1 - 0.35 * k);
    uniforms.rangeLit.value.copy(COL.white).lerp(sunCol, 0.35 * (1 - kNight)).multiplyScalar(L);
    const day1 = 1 - kNight;                                       // overcast dims the sun, not the floodlights
    // after dark the key light stands in for the floodlights (white) or, where there are none, for the moon:
    // cooler and dimmer, so a moonlit night reads as night
    sun.color.copy(K.a.copy(sunCol).lerp(theme.floodlights ? COL.white : COL.moon, kNight)).lerp(COL.grey, k * 0.6 * day1);
    sun.intensity = lerp(lerp(2.5, 1.5, kSun), theme.floodlights ? 1.25 : 1.0, kNight) * (1 - 0.62 * k * day1);
    state.sunOffset.copy(uniforms.sunDir.value).multiplyScalar(180);
    SKY_SHARED.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity / 2.5);
    hemi.color.copy(mixTo(K.a, COL.hemiDay, COL.hemiSet, kSun).lerp(COL.hemiNight, kNight)).lerp(COL.hemiOver, k * 0.7);
    hemi.groundColor.copy(mixTo(K.a, COL.gDay, COL.gNight, kNight)).lerp(COL.gOver, k * 0.4 * day1);
    hemi.intensity = lerp(lerp(1.1, 0.75, kSun), 0.55, kNight) * (1 - 0.22 * k * day1) * (1 - 0.12 * rn * day1);
    state.hemiBase = hemi.intensity;
    // environment: ground lit like the scene; dimmer reflections at sunset and much dimmer at night
    envUniforms.ground.value.copy(groundBase).multiplyScalar(lerp(lerp(0.45, 0.3, kSun), 0.08, kNight) * (1 - 0.35 * k));
    envUniforms.sunBoost.value = lerp(lerp(12, 7, kSun), 1.5, kNight) * (1 - 0.88 * k);
    envIntensity = lerp(lerp(0.9, 0.75, kSun), 0.3, kNight) * (1 - 0.3 * k);
    if (envRT && ENV.tex === envRT.texture && Math.abs(ENV.intensity - envIntensity) > 0.004) { ENV.intensity = envIntensity; applyEnvAll(); }
    // fog: closer in overcast and much closer in heavy rain, toward a grey-blue
    displayToLinearColor(scene.fog.color, horC);
    scene.background.copy(horC);
    scene.fog.near = lerp(500, 220, kNight) * (1 - 0.45 * k) * (1 - 0.55 * rn);
    scene.fog.far = lerp(2600, 1300, kNight) * (1 - 0.42 * k) * (1 - 0.5 * rn);
    // clouds: lit tops and shaded bases by time of day; overcast thickens, spreads and darkens them
    const lit = mixTo(K.a, COL.litDay, COL.litSet, kSun).lerp(COL.litNight, kNight);
    cloudU.uLit.value.copy(lit).lerp(K.b.setRGB(g * 0.92, g * 0.94, g * 0.98), k * 0.9);
    const shade = mixTo(K.a, COL.shDay, COL.shSet, kSun).lerp(COL.shNight, kNight);
    cloudU.uShade.value.copy(shade).lerp(K.b.setRGB(g * 0.4, g * 0.43, g * 0.48), k * 0.92);
    cloudU.uSunCol.value.copy(sunCol).multiplyScalar(1 - kNight);
    uniforms.cuLit.value.copy(cloudU.uLit.value); uniforms.cuShade.value.copy(cloudU.uShade.value);
    cloudU.uAlpha.value = lerp(lerp(0.95, 0.55, kNight), 1, k);
    cloudU.uThick.value = k;
    SKY_SHARED.uCover.value = lerp(0.55, 1.02, smooth(0, 0.7, k));
    state.applied = true;
  }
  function setTime(t) {
    if (t === state.t && state.applied) return;     // called every frame: only recompute when it moved
    state.t = t;
    apply();
  }

  // Overcast for rain (0 clear .. 1 heavy): greys and darkens the dome and horizon, thickens and darkens the
  // clouds, dims the sun, its disc and the hemisphere light, and pulls the fog in toward grey. Applied on top of
  // the time-of-day colours, so it can be called every frame alongside setTime in any order; does nothing
  // unless k moved by more than 0.005.
  function setOvercast(k) {
    k = Math.max(0, Math.min(1, +k || 0));
    if (Math.abs(k - state.overcast) < 0.005) return;
    state.overcast = k;
    if (state.t >= 0) apply();
  }

  // Distant ranges for this circuit's backdrop (called by terrain.js buildBackdrop). style: a FAR_RANGES entry or
  // kind name; waterSide: the open side ('north' | 'south' | 'east' | 'west' | null); null style turns them off.
  function setFarRange(style, waterSide = null) {
    const s = typeof style === 'string' ? FAR_RANGES[style] : style;
    if (!s) { uniforms.rangeOn.value = 0; return; }
    uniforms.rangeOn.value = 1;
    uniforms.rangeA.value.set(s.base, s.amp, s.freq, s.style);
    uniforms.rangeCol.value.set(s.col);
    uniforms.rangeSnow.value = s.snow || 0;
    uniforms.rangeForest.value = s.forest ?? (s.style === 2 || s.kind === 'dunes' ? 0 : 0.8);
    if (s.forestCol) uniforms.rangeForestCol.value.set(s.forestCol);
    uniforms.rangeTowns.value = s.towns ?? (s.forest === 0 ? 0 : 1);
    uniforms.rangeFar.value = s.far ?? 0.8;
    const o = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[waterSide];
    // a lake among mountains still has ranges across it; the open sea does not
    uniforms.rangeOpen.value.set(o ? o[0] : 0, o && s.sea !== false ? 1 : 0, o ? o[1] : 0);
  }

  // Contrail: an airliner crossing high up every minute or two in clear weather (Medium/High).
  const trail = { on: false, wait: 5 + Math.random() * 15, head: 0 };
  const TA = new THREE.Vector3(), TB = new THREE.Vector3();
  function updateTrail(dt) {
    if (lvl === 'low') return;
    if (!trail.on) {
      trail.wait -= dt;
      if (trail.wait > 0 || state.overcast > 0.3 || state.night > 0.5) { uniforms.trailAlpha.value = 0; return; }
      const az = Math.random() * 6.283, el = 0.3 + Math.random() * 0.5;
      TA.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      TB.set(-Math.sin(az), 0, Math.cos(az)).applyAxisAngle(TA, (Math.random() - 0.5) * 1.2);
      TB.sub(K.dir.copy(TA).multiplyScalar(TB.dot(TA))).normalize();
      uniforms.trailA.value.copy(TA); uniforms.trailB.value.copy(TB); uniforms.trailN.value.copy(TA).cross(TB).normalize();
      trail.on = true; trail.head = -0.9; trail.life = 0;
    }
    trail.head += dt * 0.012; trail.life += dt;
    uniforms.trailHead.value = trail.head;
    uniforms.trailAlpha.value = smooth(0, 3, trail.life) * (1 - smooth(1.0, 1.6, trail.head)) * (1 - state.overcast) * 0.85;
    if (trail.head > 1.6) { trail.on = false; trail.wait = 60 + Math.random() * 90; uniforms.trailAlpha.value = 0; }
  }

  // Rainbow: after a real shower, when the rain has stopped, the sun is back out and low enough (under ~45
  // degrees) for the bow to stand above the horizon. Fades in, holds for a while, fades out.
  const bow = { armed: false, t: 0 };
  function updateRainbow(dt) {
    const rn = state.rain;
    if (rn > 0.25) { bow.armed = true; bow.t = 0; }
    let target = 0;
    if (bow.armed && rn < 0.04) {
      bow.t += dt;
      const sunUp = uniforms.sunDir.value.y;
      const ok = state.night < 0.3 && state.overcast < 0.8 && sunUp > 0.03 && sunUp < 0.72;
      target = ok ? smooth(3, 12, bow.t) * (1 - smooth(50, 70, bow.t)) : 0;
      if (bow.t > 70) bow.armed = false;
    }
    state.rainbow += (target - state.rainbow) * Math.min(1, dt / 2);
    if (SKY_SHARED.rainbowNow) state.rainbow = +SKY_SHARED.rainbowNow;   // debug/screenshot hook
    uniforms.rainbow.value = state.rainbow * (1 - state.overcast * 0.6);
  }

  let clock = 0, lastFlash = 0;
  function update(dt, focus) {
    clock += dt;
    uniforms.time.value = clock;
    SKY_SHARED.uTime.value = clock;
    SKY_SHARED.uNight.value = state.night; SKY_SHARED.uOvercast.value = state.overcast;
    // rain (from rain.js): re-colour the sky and fog when it moves
    const rn = SKY_SHARED.uRain.value;
    if (Math.abs(rn - state.rain) > 0.01 || (rn === 0 && state.rain !== 0)) { state.rain = rn; if (state.t >= 0) apply(); }
    dome.position.set(focus.x, 0, focus.z);
    if (aurora) aurora.position.set(focus.x, 0, focus.z);
    drift.x += dt * (6 + 10 * state.overcast); drift.y += dt * (1.5 + 3 * state.overcast);
    SKY_SHARED.uCloudOff.value.set(-drift.x, -drift.y);
    cloudU.uFocus.value.set(focus.x, focus.z);
    if (birds && !birds.placed) {
      birds.placed = true;
      birds.flockPos.forEach((p, k) => { const a = k * 2.4 + Math.random(), r = 120 + Math.random() * 380; p.set(focus.x + Math.cos(a) * r, 55 + Math.random() * 70, focus.z + Math.sin(a) * r); });
    }
    updateTrail(dt);
    updateRainbow(dt);
    // lightning: the whole scene lifts for an instant (hemisphere light), the strike's azimuth comes from rain.js
    const fl = SKY_SHARED.uFlash.value;
    if (fl > 0 && lastFlash === 0) { uniforms.flashAz.value = SKY_SHARED.flashAz ?? Math.random() * 6.283; uniforms.bolt.value = SKY_SHARED.bolt ? 1 : 0; uniforms.boltSeed.value = Math.random() * 100; }
    if (fl !== lastFlash) hemi.intensity = (state.hemiBase ?? hemi.intensity) * (1 + 2.2 * fl);
    lastFlash = fl;
    const ah = lvl === 'low' || !Number.isFinite(focus.h) ? 0 : half * 0.55;
    const fx = focus.x + Math.cos(focus.h || 0) * ah, fz = focus.z + Math.sin(focus.h || 0) * ah;
    if (sun.isSunLight) sun.position.copy(state.sunOffset).normalize();   // SunLight: direction only, cascades follow the camera
    else {
      sun.position.set(fx + state.sunOffset.x, state.sunOffset.y, fz + state.sunOffset.z);
      sun.target.position.set(fx, 0, fz);
    }
  }

  // Build (or refresh) the vehicle environment map from this sky. Cheap to call every frame: it only re-renders
  // when the time of day moved a step (1/40 of the day-to-night range), the renderer changed, or another sky
  // took over. Returns true if it rebuilt. Never touches scene.environment.
  function buildEnv(renderer, force = false) {
    if (!renderer) return false;
    const key = Math.round(state.t * 40) + 1000 * Math.round(state.overcast * 12);
    if (!force && key === envKey && renderer === envRenderer && envRT && ENV.tex === envRT.texture) return false;
    if (ENV.owner && ENV.owner !== dispose) ENV.owner();     // a new world's sky: free the previous sky's map
    ENV.owner = dispose;
    envScene ||= makeEnvScene();
    const rt = pmremFor(renderer).fromScene(envScene, 0.04, 0.1, 100);
    const old = envRT;
    envRT = rt; envKey = key; envRenderer = renderer;
    ENV.tex = rt.texture; ENV.intensity = envIntensity;
    applyEnvAll();
    if (old) old.dispose();
    return true;
  }
  function dispose() {
    // the scene the environment map is rendered from: free its meshes and shaders too
    if (envScene) { envScene.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => m.dispose()); }); envScene = null; }
    if (!envRT) return;
    if (ENV.tex === envRT.texture) { ENV.tex = null; applyEnvAll(); }
    if (ENV.owner === dispose) ENV.owner = null;
    envRT.dispose(); envRT = null; envKey = null;
  }

  SKY_SHARED.uRain.value = 0; SKY_SHARED.uFlash.value = 0;
  const api = { setTime, setOvercast, setFarRange, update, state, sun, hemi, clouds, buildEnv, disposeEnv: dispose,
    get envMap() { return envRT ? envRT.texture : null; }, get envIntensity() { return envIntensity; } };
  SKY_SHARED.sky = api;          // the sky built last (handy for debugging and for weather code)
  scene.userData.sky = api;
  setTime(0.1);
  return api;
}

export const TIME_PRESET = { day: 0.1, sunset: 0.52, night: 1 };

// Space circuits (spacesky.js) share the vehicle reflection map plumbing with this sky.
export const SKY_ENV = { ENV, pmremFor, applyEnvAll };
TIME_PRESET.dusk = 0.8;     // late dusk: the last blue in the sky, stars and the aurora coming out

// ---- Aurora: a few folded curtains of light low in the sky (opts.dir: azimuth in radians the curtains centre
// on, measured like atan2(z, x); default north). Additive, unlit, no fog, keeps the destination alpha so the
// pixels still count as sky for post.js. Brightness follows SKY_SHARED.uNight, dims under overcast, and the
// rays shimmer and drift in the vertex/fragment shaders: no per-frame JavaScript. One draw call.
export function buildAurora(scene, opts = {}) {
  const o = typeof opts === 'object' ? opts : {};
  // high in the sky (about 35-70 degrees up), so it clears mountains and fjord walls around the circuit
  const dir = o.dir ?? -Math.PI / 2, R = o.radius ?? 2300;
  const curtains = o.curtains ?? [
    { a0: -1.05, a1: 0.65, y0: 1700, y1: 3900, r: 1.0, ph: 0.0 },
    { a0: -0.4, a1: 1.2, y0: 2100, y1: 4100, r: 0.8, ph: 2.1 },
    { a0: -1.5, a1: -0.25, y0: 1500, y1: 3400, r: 1.25, ph: 4.3 },
  ];
  const pos = [], uvw = [], idx = [];
  const SEG = 90;
  curtains.forEach((c, ci) => {
    const base = pos.length / 3;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG, a = dir + c.a0 + (c.a1 - c.a0) * t;
      // the curtain folds back and forth as it runs across the sky
      const rr = R * c.r * (1 + 0.07 * Math.sin(t * 9.0 + c.ph) + 0.04 * Math.sin(t * 23.0 + c.ph * 2));
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      pos.push(x, c.y0, z, x, c.y1, z);
      uvw.push(t, 0, ci, t, 1, ci);
      if (k > 0) { const b = base + k * 2; idx.push(b - 2, b, b - 1, b - 1, b, b + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(uvw, 3));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SKY_SHARED.uTime, uNight: SKY_SHARED.uNight, uOvercast: SKY_SHARED.uOvercast, uGain: { value: o.gain ?? 1 } },
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec3 aUV; uniform float uTime; varying vec3 vUV;
      void main(){
        vec3 p = position;
        float sw = sin(aUV.x * 14.0 + uTime * 0.11 + aUV.z * 2.0) * 70.0 + sin(aUV.x * 31.0 - uTime * 0.07) * 25.0;
        p.xz += normalize(p.xz) * sw * (0.4 + aUV.y);
        vUV = aUV;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime, uNight, uOvercast, uGain; varying vec3 vUV;
      float h1(float x){ return fract(sin(x * 91.7) * 43758.5453); }
      float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
      void main(){
        float u = vUV.x, v = vUV.y, c = vUV.z;
        // vertical rays: fine streaks drifting sideways, grouped into brighter bundles
        float rays = n1(u * 260.0 + uTime * 0.35 + c * 17.0) * 0.55 + n1(u * 90.0 - uTime * 0.12 + c * 5.0) * 0.45;
        float bundles = smoothstep(0.25, 0.85, n1(u * 11.0 + uTime * 0.03 + c * 3.0));
        float lower = smoothstep(0.0, 0.07, v) * pow(1.0 - v, 1.35);            // sharp lower hem, fading upward
        float ends = smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.88, u);
        float I = lower * ends * (0.35 + 0.65 * rays) * (0.35 + 0.65 * bundles);
        vec3 green = vec3(0.16, 1.0, 0.48), teal = vec3(0.1, 0.75, 0.6), violet = vec3(0.55, 0.2, 0.75);
        vec3 col = mix(green, teal, smoothstep(0.1, 0.4, v) * 0.5);
        col = mix(col, violet, smoothstep(0.55, 0.95, v) * 0.7);
        col += vec3(0.5, 0.2, 0.6) * smoothstep(0.08, 0.0, v) * 0.4;             // a pinkish fringe on the hem
        float vis = smoothstep(0.25, 0.75, uNight) * (1.0 - 0.95 * uOvercast) * uGain;
        gl_FragColor = vec4(col * I * vis * 0.9, 0.0);
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.renderOrder = 0;
  m.name = 'aurora';
  scene.add(m);
  return m;
}
