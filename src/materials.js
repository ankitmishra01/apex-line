// Shared surface materials and procedural textures for the scenery, scaled by the Graphics setting:
//   water: animated, normal-mapped ripples with a Fresnel reflection of the live sky and a sun glint (all tiers);
//   anti-tiling ground: a second, rotated sample of the ground map plus slow macro variation (Medium/High);
//   wind sway for tree canopies, palm fronds and verge tufts (Medium/High).
// Everything is generated at runtime (canvas or shader); there are no image assets.
import * as THREE from '../vendor/three.module.js';
import { SKY_SHARED } from './sky.js';
import { quality } from './quality.js';

const lvl = () => quality().level;

// ---------- tiling value noise (wraps at the edges), used for water ripples and ground macro variation ----------
function tileNoise(size, cells, seed) {
  const g = new Float32Array(cells * cells);
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * cells, fy = (y / size) * cells;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const G = (i, j) => g[((j % cells) * cells) + (i % cells)];
    const a = G(x0, y0), b = G(x0 + 1, y0), c = G(x0, y0 + 1), d = G(x0 + 1, y0 + 1);
    out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  return out;
}
function fbm(size, octaves, seed) {
  const h = new Float32Array(size * size);
  let amp = 1, tot = 0;
  for (let o = 0; o < octaves; o++) {
    const n = tileNoise(size, 4 << o, seed + o * 977);
    for (let i = 0; i < h.length; i++) h[i] += n[i] * amp;
    tot += amp; amp *= 0.55;
  }
  for (let i = 0; i < h.length; i++) h[i] /= tot;
  return h;
}
function dataTex(data, size, linear = true) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  if (!linear) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const CACHE = new Map();
const once = (k, f) => { if (!CACHE.has(k)) CACHE.set(k, f()); return CACHE.get(k); };

// Ripple normal map: wind-ridged fbm (|noise| folded) so crests are sharp and troughs broad, like chop.
function rippleNormals() {
  return once('ripple', () => {
    const S = 256, h = fbm(S, 5, 4242);
    for (let i = 0; i < h.length; i++) h[i] = 1 - Math.abs(h[i] * 2 - 1);
    const d = new Uint8Array(S * S * 4);
    const H = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const nx = (H(x - 1, y) - H(x + 1, y)) * 6, nz = (H(x, y - 1) - H(x, y + 1)) * 6, l = Math.hypot(nx, nz, 1), o = (y * S + x) * 4;
      d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (nz / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
    const t = dataTex(d, S); t.anisotropy = 4;
    t.userData.shared = true;
    return t;
  });
}
// Greyscale macro noise in R (broad) and G (medium) channels for ground variation.
function macroNoise() {
  return once('macro', () => {
    const S = 128, a = fbm(S, 4, 99), b = fbm(S, 3, 5150);
    const d = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = 128; d[i * 4 + 3] = 255; }
    const t = dataTex(d, S);
    t.userData.shared = true;
    return t;
  });
}

// ---------- water ----------
// Lit by the sky itself: the reflection is the live sky gradient (same uniforms as the dome) seen along the
// reflected ray, mixed in by Fresnel, plus a tight sun glint and a broader sheen. Two ripple layers scroll in
// different directions; a third, fine layer near the camera on Medium/High. Fog applies as usual.
export function waterMaterial(color, { calm = false } = {}) {
  const skyU = SKY_SHARED.skyU;
  const fine = lvl() !== 'low';
  const m = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      tN: { value: null }, uDeep: { value: new THREE.Color(color) }, uChop: { value: calm ? 0.55 : 1 },
    }]),
    vertexShader: `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D tN; uniform vec3 uDeep; uniform float uChop;
      uniform vec3 top, horizon, sunDir, sunColor; uniform float overcast;
      uniform float uTime, uNight, uOvercast;
      varying vec3 vW;
      #include <fog_pars_fragment>
      vec3 rip(vec2 uv) { return texture2D(tN, uv).xyz * 2.0 - 1.0; }
      void main() {
        vec2 p = vW.xz; float t = uTime;
        float dist = length(cameraPosition - vW);
        vec3 n = rip(p * 0.021 + vec2(t * 0.010, t * 0.006));
        n += rip(mat2(0.8, -0.6, 0.6, 0.8) * p * 0.057 - vec2(t * 0.017, -t * 0.011)) * 0.8;
        ${fine ? 'n += rip(p * 0.21 + vec2(-t * 0.05, t * 0.035)) * 0.5 * (1.0 - smoothstep(30.0, 140.0, dist));' : ''}
        // chop: more in wind and rain, flatter far away (mip-mapping would otherwise read as glitter)
        float k = uChop * (0.16 + 0.12 * uOvercast) * mix(1.0, 0.35, smoothstep(150.0, 1400.0, dist));
        vec3 N = normalize(vec3(n.x * k, 1.0, n.y * k));
        vec3 V = normalize(cameraPosition - vW);
        vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.02;
        float h = clamp(R.y, 0.0, 1.0);
        vec3 sky = mix(horizon, top, pow(h, 0.55));
        float f = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        // body colour: the water's own colour lit by the sky (dark at night), a little lighter in the troughs
        float amb = dot(horizon * 0.6 + top * 0.4, vec3(0.2126, 0.7152, 0.0722));
        vec3 body = uDeep * (0.25 + 1.4 * amb) * (0.9 + 0.25 * n.z);
        vec3 col = mix(body, sky * 1.15, f);
        float s = max(dot(R, normalize(sunDir)), 0.0);
        float clear = (1.0 - uOvercast) * (1.0 - 0.7 * uNight);
        col += sunColor * (pow(s, 900.0) * 30.0 + pow(s, 60.0) * 0.35) * clear;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.uniforms.tN.value = rippleNormals();
  // live sky uniforms (shared objects, so the water follows time of day and rain with no per-frame code)
  if (skyU) Object.assign(m.uniforms, { top: skyU.top, horizon: skyU.horizon, sunDir: skyU.sunDir, sunColor: skyU.sunColor, overcast: skyU.overcast });
  else Object.assign(m.uniforms, { top: { value: new THREE.Color(0x4a90d9) }, horizon: { value: new THREE.Color(0xcfe4f2) }, sunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3) }, sunColor: { value: new THREE.Color(1, 1, 1) }, overcast: { value: 0 } });
  m.uniforms.uTime = SKY_SHARED.uTime; m.uniforms.uNight = SKY_SHARED.uNight; m.uniforms.uOvercast = SKY_SHARED.uOvercast;
  m.customProgramCacheKey = () => 'apex-water-' + fine;
  return m;
}

// ---------- ground ----------
// Breaks the 20 m repeat of a ground texture: blends in a second sample of the same map at a different scale
// and rotation, then varies brightness and hue with two octaves of world-scale noise (patches tens of metres
// across), so the grass reads as a field rather than wallpaper. Medium/High only; Low keeps the plain map.
export function antiTile(material, { macro = 0.3, hue = 0.08, sat = 0.85 } = {}) {
  if (lvl() === 'low' || !material.map) return material;
  const tex = macroNoise();
  material.onBeforeCompile = (sh) => {
    sh.uniforms.tMacro = { value: tex };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D tMacro;')
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec4 tA = texture2D(map, vMapUv);
          vec2 uvB = mat2(0.73, -0.68, 0.68, 0.73) * vMapUv * 0.37 + vec2(0.37, 0.11);
          vec4 tB = texture2D(map, uvB);
          // fbm sits near 0.5, so stretch it: tiles of ~25 m (mc), ~130 m (mc3) and ~600 m (mc2)
          vec4 mc = texture2D(tMacro, vMapUv * 0.81);
          vec4 mc3 = texture2D(tMacro, vMapUv * 0.15 + 0.3);
          vec4 mc2 = texture2D(tMacro, vMapUv * 0.033 + 0.5);
          float n1 = clamp((mc.r - 0.5) * 3.0, -1.0, 1.0), n3 = clamp((mc3.r - 0.5) * 3.0, -1.0, 1.0), n2 = clamp((mc2.r - 0.5) * 3.0, -1.0, 1.0);
          float w = smoothstep(0.4, 0.6, mc3.g);
          vec4 sampledDiffuseColor = mix(tA, tB, w * 0.6);
          sampledDiffuseColor.rgb *= 1.0 + n1 * ${(macro * 0.35).toFixed(3)} + n3 * ${(macro * 0.6).toFixed(3)} + n2 * ${(macro * 0.5).toFixed(3)};
          // drier, yellower patches and a touch less saturation overall (lawns are not paint-green)
          float dry = smoothstep(0.1, 0.9, clamp((mc2.g - 0.5) * 3.0 + n3 * 0.5, 0.0, 1.0)) * ${(hue * 6).toFixed(2)};
          vec3 g = sampledDiffuseColor.rgb;
          float gl = dot(g, vec3(0.2126, 0.7152, 0.0722));
          g = mix(vec3(gl), g, ${sat.toFixed(2)});
          g = mix(g, vec3(gl * 1.25, gl * 1.1, gl * 0.62), dry);
          sampledDiffuseColor.rgb = g;
          diffuseColor *= sampledDiffuseColor;
        #endif`);
  };
  material.customProgramCacheKey = () => `apex-antitile-${macro}-${hue}-${sat}`;
  return material;
}

// ---------- wind ----------
// Sways instanced foliage: displacement grows with height above the mesh origin (base), phase from the
// instance position so neighbours don't move in step. amp in metres at 'ref' metres above the base.
export function windSway(material, { amp = 0.25, ref = 4, base = 0, freq = 1.1, flutter = 0 } = {}) {
  if (lvl() === 'low') return material;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    sh.uniforms.uTime = SKY_SHARED.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec2 ip = instanceMatrix[3].xz;
          #else
            vec2 ip = vec2(0.0);
          #endif
          float ph = dot(ip, vec2(0.071, 0.053));
          float hgt = max(0.0, position.y - (${base.toFixed(2)})) / ${ref.toFixed(2)};
          float bend = hgt * hgt;
          float g = sin(uTime * ${freq.toFixed(2)} + ph) * 0.65 + sin(uTime * ${(freq * 2.3).toFixed(2)} + ph * 1.7) * 0.35;
          float gust = 0.6 + 0.4 * sin(uTime * 0.23 + ip.x * 0.004);
          transformed.x += g * ${amp.toFixed(3)} * bend * gust;
          transformed.z += sin(uTime * ${(freq * 0.8).toFixed(2)} + ph * 1.3) * ${(amp * 0.5).toFixed(3)} * bend * gust;
          ${flutter ? `transformed.y += sin(uTime * 7.0 + position.x * 3.0 + position.z * 2.0 + ph) * ${flutter.toFixed(3)} * hgt;` : ''}
        }`);
  };
  const key = material.customProgramCacheKey?.() || '';
  material.customProgramCacheKey = () => key + `wind${amp}-${ref}-${base}-${freq}-${flutter}`;
  return material;
}

// ---------- shadows ----------
// The sun sits 180 m from its target; a 600 m depth range and a constant bias of -0.0005 pushed shadows about
// 0.3 m away from their casters, so cars looked as if they hovered. A tight depth range, a small constant
// bias and a normal-offset bias keep contact shadows attached without acne.
export function tuneShadows(sun) {
  if (!sun?.shadow) return;
  const sh = sun.shadow, cam = sh.camera;
  if (sun.isSunLight) {
    // cascades: each one's depth range runs from the caster ceiling to the far corner (a few hundred metres),
    // so the same depth bias would push shadows further off their casters; the normal offset does most of it.
    sh.bias = -0.00004; sh.normalBias = 0.03;
    return;
  }
  cam.near = 60; cam.far = 340; cam.updateProjectionMatrix();
  sh.bias = -0.00015;
  sh.normalBias = lvl() === 'high' ? 0.025 : 0.035;
}

// ---------- mown stripes ----------
// Circuit lawns are cut in straight alternating passes: light and dark bands ~7 m wide, strongest near the track
// and fading out over ~150 m into the rough. mask: a canvas over the ground plane's uv (0..1) whose red channel is
// 1 near the track; tile: metres per map repeat (so world metres = vMapUv * tile). Medium/High.
export function mowStripes(material, mask, { tile = 20, width = 7, amount = 0.07 } = {}) {
  if (lvl() === 'low' || !material.map || !mask) return material;
  const tex = new THREE.CanvasTexture(mask);
  tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  const rep = material.map.repeat.clone();
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    sh.uniforms.tMow = { value: tex }; sh.uniforms.uMowRep = { value: rep };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D tMow; uniform vec2 uMowRep;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        #ifdef USE_MAP
        {
          float mw = texture2D(tMow, vMapUv / uMowRep).r;
          vec2 wm = vMapUv * ${tile.toFixed(1)};
          float ph = wm.x / ${(2 * width).toFixed(1)};
          float band = smoothstep(0.42, 0.5, fract(ph)) - smoothstep(0.92, 1.0, fract(ph));   // soft edges
          diffuseColor.rgb *= 1.0 + (band - 0.5) * ${(2 * amount).toFixed(3)} * mw;
        }
        #endif`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + `|mow${width}-${amount}`;
  material.needsUpdate = true;
  return material;
}

// ---------- grass detail ----------
// Fine normal detail (blade streaks + clumps) that tiles every ~1.6 m, so lawn near the camera catches the
// light unevenly instead of reading as a flat painted plane. Medium/High.
function grassNormals() {
  return once('grassN', () => {
    const S = 256, a = fbm(S, 4, 777), d = new Uint8Array(S * S * 4);
    let s = 12345; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const h = new Float32Array(S * S);
    for (let i = 0; i < h.length; i++) h[i] = a[i] * 0.6;
    for (let k = 0; k < 2600; k++) {                     // blades: short streaks, wrapped
      const x = (rnd() * S) | 0, y = (rnd() * S) | 0, L = 3 + ((rnd() * 7) | 0), v = 0.25 + rnd() * 0.5;
      for (let j = 0; j < L; j++) h[((y + j) % S) * S + x] += v * (1 - j / L);
    }
    const H = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const nx = (H(x - 1, y) - H(x + 1, y)) * 2.2, ny = (H(x, y - 1) - H(x, y + 1)) * 2.2, l = Math.hypot(nx, ny, 1), o = (y * S + x) * 4;
      d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
    const t = dataTex(d, S); t.anisotropy = 8;
    return t;
  });
}
// Adds the grass normal detail to a ground material whose map repeats every 'tile' metres.
export function grassDetail(material, tile = 20, strength = 0.55) {
  if (lvl() === 'low' || !material.map) return material;
  const t = grassNormals().clone();                     // own repeat per circuit; shares the image
  t.repeat.copy(material.map.repeat).multiplyScalar(tile / 1.6);
  t.needsUpdate = true;
  material.normalMap = t; material.normalScale = new THREE.Vector2(strength, strength);
  return material;
}

// ---------- asphalt close-up detail ----------
// The road's colour map spans the full width and 14 m, about 2.5 cm a texel: from a chase or cockpit camera the
// surface right in front of the car smears. A second, fine aggregate layer in world space (one tile every
// ~1.1 m, ~4 mm a texel, sampled twice at different scales so it never reads as a repeat) modulates albedo and
// roughness and bumps the normal, fading out with distance where the mips would only add shimmer. In the wet,
// damp patches (low spots in a broad noise) go darker and glossier first, so a drying track is blotchy, not even.
// Medium/High; Low keeps the plain maps. uniforms: material.userData.uWet ({ value: 0..1 }) is driven by setWet.
function aggregateTex() {
  return once('aggregate', () => {
    const S = 256, alb = new Float32Array(S * S), hgt = new Float32Array(S * S);
    let s = 90210; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const base = fbm(S, 3, 31337);
    for (let i = 0; i < alb.length; i++) { alb[i] = 0.46 + (base[i] - 0.5) * 0.25 + (rnd() - 0.5) * 0.12; hgt[i] = 0.35 + rnd() * 0.06; }
    // stones: 1.5-3.5 px (6-14 mm) rounded chips, some pale quartzite, most dark basalt; binder fills between
    for (let k = 0; k < 5200; k++) {
      const cx = rnd() * S, cy = rnd() * S, r = 0.8 + rnd() * rnd() * 3.2, pale = rnd() < 0.2;
      const v = pale ? 0.66 + rnd() * 0.24 : 0.3 + rnd() * 0.28, e = 0.6 + rnd() * 0.4, rot = rnd() * 3.14;
      const cr = Math.cos(rot), sr = Math.sin(rot), R = Math.ceil(r + 1);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const lx = (dx * cr + dy * sr) / r, ly = (-dx * sr + dy * cr) / (r * e), d2 = lx * lx + ly * ly;
        if (d2 > 1) continue;
        const x = ((Math.floor(cx) + dx) % S + S) % S, y = ((Math.floor(cy) + dy) % S + S) % S, o = y * S + x;
        const h = 0.55 + 0.45 * Math.sqrt(1 - d2);
        if (h > hgt[o]) { hgt[o] = h; alb[o] = v * (0.85 + 0.15 * Math.sqrt(1 - d2)); }
      }
    }
    // voids: small dark pores in the binder
    for (let k = 0; k < 1800; k++) { const o = ((rnd() * S) | 0) * S + ((rnd() * S) | 0); if (hgt[o] < 0.5) { hgt[o] = 0.1; alb[o] *= 0.45; } }
    const d = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) { d[i * 4] = Math.min(255, alb[i] * 255); d[i * 4 + 1] = Math.min(255, hgt[i] * 255); d[i * 4 + 2] = 128; d[i * 4 + 3] = 255; }
    const t = dataTex(d, S); t.anisotropy = 8;
    t.userData.shared = true;
    return t;
  });
}
export function asphaltDetail(material, { scale = 1.1, amount = 1, bump = 1 } = {}) {
  material.userData.uWet = material.userData.uWet || { value: 0 };
  if (lvl() === 'low') return material;
  const tex = aggregateTex(), macro = macroNoise(), uWet = material.userData.uWet;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    Object.assign(sh.uniforms, { tAgg: { value: tex }, tAggMacro: { value: macro }, uAggWet: uWet });
    sh.vertexShader = 'varying vec3 vAggW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vAggW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = 'varying vec3 vAggW;\nuniform sampler2D tAgg, tAggMacro; uniform float uAggWet;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float aggDist = length(cameraPosition - vAggW);
        float aggFade = 1.0 - smoothstep(12.0, 55.0, aggDist);
        vec2 aggUV = vAggW.xz / ${scale.toFixed(2)};
        vec4 aggA = texture2D(tAgg, aggUV), aggB = texture2D(tAgg, mat2(0.8, 0.6, -0.6, 0.8) * aggUV * 0.43 + 0.31);
        float aggAlb = mix(aggA.r, aggB.r, 0.35), aggH = mix(aggA.g, aggB.g, 0.3);
        diffuseColor.rgb *= 1.0 + (aggAlb - 0.46) * ${(0.9 * amount).toFixed(2)} * (0.2 + 0.8 * aggFade);   // CALM: was 1.5, 35% floor
        vec4 aggM = texture2D(tAggMacro, vAggW.xz / 46.0);
        float aggDamp = smoothstep(0.42, 0.62, aggM.r + (aggM.g - 0.5) * 0.5) * uAggWet;
        diffuseColor.rgb *= 1.0 - 0.28 * aggDamp;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor *= mix(1.0, 0.78 + 0.35 * (1.0 - aggH), aggFade);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.35, aggDamp);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          float hh = aggH * ${(0.012 * bump).toFixed(4)} * aggFade;
          vec2 dh = vec2(dFdx(hh), dFdy(hh));
          vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
          normal = normalize(abs(det) * normal - grad * 1.0);
        }`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + `|agg${scale}-${amount}-${bump}`;
  material.needsUpdate = true;
  return material;
}

// ---------- concrete and sheet metal for built structures (grandstands, pit buildings) ----------
// The geometry's uvs must be in metres (see metricBoxUV in world.js): u along the face, v up it (or across a
// top face). In the shader: broad stains and a cooler/warmer tone at two scales, formwork seams (horizontal
// every `lift` m, vertical joints every `panel` m, drawn with fwidth so they never alias and fade out far away),
// rain streaks running down vertical faces, dark undersides, contact darkening at the ground (groundY) and
// under a roof (roofY). sheet: corrugated roof sheets instead (ribs every 0.9 m along u, dark underside).
// Medium/High; Low keeps the flat colour plus the dark undersides and ground contact (vertex-free, same shader
// cost as a plain Standard material).
export function structureDetail(material, { sheet = false, lift = 1.2, panel = 4, groundY = 0, roofY = null, stains = 1 } = {}) {
  const hi = lvl() !== 'low', macro = macroNoise();
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    sh.uniforms.tStMacro = { value: macro };
    sh.vertexShader = 'varying vec3 vStW, vStN; varying vec2 vStU;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vStW = (modelMatrix * vec4(transformed, 1.0)).xyz; vStN = normalize(mat3(modelMatrix) * objectNormal); vStU = uv;`);
    const detail = !hi ? '' : sheet ? `
        { float rib = abs(fract(vStU.x / 0.9) - 0.5) * 2.0;                    // 0 at a rib crest, 1 in the valley
          float fw = fwidth(vStU.x / 0.9) * 2.0, ribK = 1.0 - smoothstep(0.0, 0.9, fw);
          stTone *= 1.0 - 0.10 * smoothstep(0.55, 0.95, rib) * ribK * step(0.5, abs(n.y));
          stTone *= 1.0 + (texture2D(tStMacro, vStW.xz / 7.0).g - 0.5) * 0.18; }` : `
        { float fw = max(fwidth(vStU.x), fwidth(vStU.y));
          float fade = 1.0 - smoothstep(0.03, 0.12, fw);                      // seams go before they can shimmer
          float vert = 1.0 - step(0.5, abs(n.y));
          float dh = abs(fract(vStU.y / ${lift.toFixed(2)} + 0.5) - 0.5) * ${lift.toFixed(2)};
          float dv = abs(fract(vStU.x / ${panel.toFixed(2)} + 0.5) - 0.5) * ${panel.toFixed(2)};
          float seam = max(1.0 - smoothstep(0.0, 0.025 + fw, dh), 1.0 - smoothstep(0.0, 0.03 + fw, dv));
          stTone *= 1.0 - 0.22 * seam * fade * vert;
          // rain streaks: thin dark runs down the vertical faces, stronger under the top of each lift
          float st = texture2D(tStMacro, vec2(vStU.x / 2.2, vStW.y / 40.0) + 0.17).g;
          float under = smoothstep(0.4, 1.0, fract(vStU.y / ${lift.toFixed(2)}));   // just below each lift's top edge
          stTone *= 1.0 - ${(0.16 * stains).toFixed(3)} * vert * smoothstep(0.52, 0.72, st) * (0.6 + 0.4 * under);
          // top faces: foot-worn and a shade lighter where the sun bleaches them
          stTone *= 1.0 + 0.06 * step(0.5, n.y);
        }`;
    sh.fragmentShader = 'varying vec3 vStW, vStN; varying vec2 vStU;\nuniform sampler2D tStMacro;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 n = normalize(vStN);
          float stTone = 1.0;
          ${hi ? `vec2 mp = abs(n.y) > 0.5 ? vStW.xz : vec2(vStW.x + vStW.z, vStW.y);
          stTone *= 1.0 + (texture2D(tStMacro, mp / 23.0).r - 0.5) * ${(0.34 * stains).toFixed(3)} + (texture2D(tStMacro, mp / 5.0 + 0.41).g - 0.5) * 0.14;` : ''}
          ${detail}
          stTone *= mix(1.0, ${sheet ? '0.32' : '0.5'}, smoothstep(-0.4, -0.8, n.y));                // undersides: out of the sky light
          stTone *= mix(mix(0.62, 1.0, smoothstep(0.0, 1.4, vStW.y - (${groundY.toFixed(2)}))), 1.0, step(0.5, abs(n.y)));   // walls meeting the ground
          ${roofY != null ? `stTone *= mix(1.0, 0.72, smoothstep(${(roofY - 2.2).toFixed(2)}, ${roofY.toFixed(2)}, vStW.y) * (1.0 - step(0.5, abs(n.y))));` : ''}
          diffuseColor.rgb *= stTone;
        }`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + `|struct${hi}${sheet}${lift}${panel}${groundY}${roofY}${stains}`;
  material.needsUpdate = true;
  return material;
}
