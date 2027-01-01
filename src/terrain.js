// Sculpted far terrain: mountain ranges, rolling hills, dunes and mesas around each circuit, plus single
// landforms (the Cape's flat-topped mountain, the hill under the Rajasthan fort).
//
// Heights come from seeded, domain-warped fractal noise (ridged multifractal for mountains), with valley
// networks carved in and a few passes of thermal erosion so steep faces shed talus aprons. Colour is baked per
// vertex from height, slope and curvature: valley meadows, dark conifer forest up to a ragged tree line, alpine
// grass, scree under the cliffs, banded rock, and snow by altitude and slope (blown off convex ridges, lying
// longer in gullies). Dunes have gentle windward slopes, sharp crests and steeper slip faces; mesas have
// coloured strata, a dark caprock and talus. The shader adds a triplanar detail texture with bump on rock (so
// cliffs aren't smooth), dune ripples, moving cloud shadows (Medium/High), and aerial perspective: exponential
// height fog whose air light is bluer with depth and brighter toward the sun, thickening in overcast and rain.
//
// Terrain kinds live in TERRAIN_TYPES; add one with registerTerrain(kind, def) (see the built-in ones below).
import * as THREE from '../vendor/three.module.js';
import { SKY_SHARED, skyNoiseTexture, CLOUD_SHADOW_GLSL } from './sky.js';
import { quality } from './quality.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---- seeded 2D value noise + fractal sums ----
export function makeNoise(seed = 1) {
  const P = new Uint8Array(512);
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  const V = new Float32Array(256).map(() => rnd() * 2 - 1);
  const n2 = (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    const a = V[P[(xi & 255) + P[zi & 255]]], b = V[P[((xi + 1) & 255) + P[zi & 255]]];
    const c = V[P[(xi & 255) + P[(zi + 1) & 255]]], d = V[P[((xi + 1) & 255) + P[(zi + 1) & 255]]];
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };
  const fbm = (x, z, oct = 5) => { let f = 0, amp = 0.5, fr = 1; for (let o = 0; o < oct; o++) { f += amp * n2(x * fr, z * fr); fr *= 2.03; amp *= 0.5; } return f; };
  // ridged: sharp crests, the look of eroded mountain ranges
  const ridged = (x, z, oct = 5) => {
    let f = 0, amp = 0.5, fr = 1, w = 1;
    for (let o = 0; o < oct; o++) { let r = 1 - Math.abs(n2(x * fr, z * fr)); r *= r * w; w = clamp(r * 2, 0, 1); f += amp * r; fr *= 2.1; amp *= 0.5; }
    return f;
  };
  // domain warp: bends features so ranges curve and branch instead of following a grid
  const W = [0, 0];
  const warp = (x, z, amt = 0.6, oct = 3) => { W[0] = x + amt * fbm(x * 0.5 + 5.2, z * 0.5 + 1.3, oct); W[1] = z + amt * fbm(x * 0.5 - 3.7, z * 0.5 + 8.1, oct); return W; };
  return { n2, fbm, ridged, warp };
}

// ---- terrain shader: aerial perspective, triplanar detail + bump, cloud shadows ----
// opts: detail (triplanar rock/grain texture with bump; Medium/High), ripple (dune ripples), strata (rock bands),
// shadows (cloud shadows; Medium/High), instanced (props on the terrain: no detail), bump (metres).
const TERRAIN_GLSL_FRAG_HEAD = `
  varying vec3 vTWP; varying vec3 vTWN;
  uniform sampler2D tSkyNoise; uniform vec2 uCloudOff; uniform float uCover, uOvercast, uNight, uRain, uFlash, uDusk;
  uniform vec3 uSunDir, uSunCol, uZenith; uniform float uDens, uHazeMax;
  ${CLOUD_SHADOW_GLSL}
  vec4 triTex(vec3 p, vec3 w, float s) {
    return texture2D(tSkyNoise, p.zy * s) * w.x + texture2D(tSkyNoise, p.xz * s) * w.y + texture2D(tSkyNoise, p.xy * s) * w.z;
  }
`;
export function terrainMaterial(near = 900, far = 7500, max = 0.62, opts = {}) {
  const L = quality().level, hi = L !== 'low';
  const o = { detail: hi && !opts.instanced, shadows: hi, ripple: false, strata: 0.6, bump: 7, ...opts };
  if (!hi) { o.detail = false; o.shadows = false; }
  const m = new THREE.MeshLambertMaterial({ vertexColors: opts.vertexColors ?? true, fog: true, flatShading: !!opts.flatShading, side: opts.side ?? THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      tSkyNoise: { value: skyNoiseTexture() }, uCloudOff: SKY_SHARED.uCloudOff, uCover: SKY_SHARED.uCover,
      uOvercast: SKY_SHARED.uOvercast, uNight: SKY_SHARED.uNight, uRain: SKY_SHARED.uRain, uFlash: SKY_SHARED.uFlash, uDusk: SKY_SHARED.uDusk,
      uSunDir: SKY_SHARED.uSunDir, uSunCol: SKY_SHARED.uSunCol, uZenith: SKY_SHARED.uZenithLin,
      uDens: { value: 1.15e-4 * (7500 / far) }, uHazeMax: { value: Math.max(max, 0.9) },
    });
    const defs = (o.detail ? '#define T_DETAIL\n' : '') + (o.shadows ? '#define T_SHADOW\n' : '') + (o.ripple ? '#define T_RIPPLE\n' : '');
    sh.vertexShader = 'varying vec3 vTWP; varying vec3 vTWN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 aw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        aw = instanceMatrix * aw;
      #endif
        vTWP = (modelMatrix * aw).xyz; vTWN = normalize(mat3(modelMatrix) * objectNormal); }`);
    sh.fragmentShader = defs + TERRAIN_GLSL_FRAG_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float apexH = 0.0;
        #ifdef T_DETAIL
        {
          vec3 tw = pow(abs(vTWN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
          float dist = length(vTWP - cameraPosition);
          vec4 t1 = triTex(vTWP, tw, 1.0 / 60.0), t2 = triTex(vTWP, tw, 1.0 / 380.0);
          float rock = smoothstep(0.8, 0.5, vTWN.y);
          float fineK = 1.0 - smoothstep(1800.0, 5200.0, dist);
          float grain = mix(0.5, t1.g, fineK);
          apexH = mix(t2.r, t2.g, rock) * 0.55 + grain * 0.45 * (0.4 + 0.6 * rock);
          // snow: the vertex colours blend rock to snow over a whole grid cell (tens of metres), which reads as
          // grey smudges. Estimate how much snow the blend holds, re-cut that edge per pixel against noise, so
          // caps get crisp-but-soft, wind-ragged margins, drifts in the gullies, and rock ribs showing through.
          float snowK = 0.0;
          {
            vec3 dc = diffuseColor.rgb;
            float mn = min(dc.r, min(dc.g, dc.b)), mx = max(dc.r, max(dc.g, dc.b));
            float neutral = smoothstep(0.26, 0.1, mx - mn) * step(dc.r - 0.04, dc.b);
            float k = clamp((mn - 0.32) / 0.52, 0.0, 1.0) * neutral;
            if (k > 0.02) {
              vec3 snowC = vec3(0.86, 0.89, 0.95);
              vec3 under = k < 0.97 ? clamp((dc - snowC * k) / (1.0 - k), 0.0, 1.0) : vec3(0.3, 0.29, 0.27);
              float edge = k + (t2.r - 0.5) * 0.55 + (grain - 0.5) * 0.3 * fineK;
              float nk = smoothstep(0.38, 0.62, edge);
              nk *= 1.0 - 0.6 * smoothstep(0.42, 0.18, vTWN.y) * smoothstep(0.55, 0.8, t1.g);   // rock ribs on steep faces
              snowK = nk;
              diffuseColor.rgb = mix(under, snowC * (0.93 + 0.07 * t1.b), nk);
              apexH = mix(apexH, 0.5 + (apexH - 0.5) * 0.25, nk);                             // snow lies smooth
            }
          }
          float strata = 0.5 + 0.5 * sin(vTWP.y * 0.12 + t2.r * 7.0);
          diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * apexH, (0.35 + 0.65 * rock) * (1.0 - 0.8 * snowK));
          diffuseColor.rgb *= mix(1.0, 0.86 + 0.24 * strata, rock * ${o.strata.toFixed(2)} * (1.0 - snowK));
          // forest canopy at a distance: dark, clumpy texture where the baked colour is dark and green
          float Lm = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          float canopy = smoothstep(0.11, 0.05, Lm) * (1.0 - rock);
          diffuseColor.rgb *= mix(1.0, 0.62 + 0.7 * t1.a * mix(0.5, t1.b, fineK), canopy);
          #ifdef T_RIPPLE
            float rp = sin(dot(vTWP.xz, vec2(0.15, 0.06)) + t2.r * 9.0) * (1.0 - rock);
            apexH += rp * 0.35 * (1.0 - smoothstep(1500.0, 4000.0, dist));
            diffuseColor.rgb *= 1.0 + rp * 0.03;
          #endif
        }
        #endif`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef T_DETAIL
        {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float hx = dFdx(apexH) * ${o.bump.toFixed(1)}, hy = dFdy(apexH) * ${o.bump.toFixed(1)};
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (hx * r1 + hy * r2);
          normal = normalize(abs(det) * normal - grad);
        }
        #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #ifdef T_SHADOW
          reflectedLight.directDiffuse *= 1.0 - 0.6 * apexCloudShadow(vTWP);
        #endif`)
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
        {
          // aerial perspective: optical depth through air whose density falls off with height
          // moonlit land reads desaturated and blue (night vision), and dimmer at a distance
          float lumN = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, lumN * vec3(0.62, 0.72, 1.0) * 0.8, uNight * 0.7);
          vec3 rv = vTWP - cameraPosition; float d = length(rv); vec3 rd = rv / max(d, 1e-3);
          float b = 1.0 / 750.0;
          float x = d * rd.y * b;
          float f = abs(x) > 1e-3 ? (1.0 - exp(-x)) / x : 1.0 - 0.5 * x;
          float dens = uDens * (1.0 + 1.5 * uOvercast + 4.0 * uRain);
          float od = dens * exp(-max(cameraPosition.y, 0.0) * b) * d * f * smoothstep(${(near * 0.3).toFixed(1)}, ${near.toFixed(1)}, d);
          vec3 ext = 1.0 - exp(-od * vec3(0.8, 1.0, 1.28));                 // blue is scattered in first
          float mu = dot(rd, normalize(uSunDir));
          vec3 air = mix(fogColor, uZenith, 0.16 * (1.0 - uOvercast) * (1.0 - uNight));
          // with a low sun, land toward it is backlit: the air in front of it is darker and less saturated than
          // the glowing sky behind, so hills stand out as layered silhouettes instead of melting into the glow
          float toward = clamp(dot(normalize(rd.xz + 1e-5), normalize(uSunDir.xz + 1e-5)) * 0.5 + 0.5, 0.0, 1.0);
          float lumA = dot(air, vec3(0.3, 0.59, 0.11));
          // away from the sun the dusk air is the cool lilac of the sky there (the Earth's shadow rising), not
          // the orange of the sunset side, so far hills opposite the sunset sit back instead of glowing salmon
          air = mix(air, vec3(lumA) * mix(vec3(0.76, 0.76, 0.9), vec3(0.86, 0.84, 0.86), toward), uDusk * (0.3 + 0.45 * (1.0 - toward))) * (1.0 - uDusk * (0.32 + 0.28 * toward));
          air += uSunCol * (pow(max(mu, 0.0), 6.0) * 0.3 + pow(max(mu, 0.0), 40.0) * 0.25) * (1.0 - uOvercast) * (1.0 - 0.8 * uNight) * (1.0 - 0.75 * uDusk);
          air += vec3(0.55, 0.6, 0.8) * uFlash * 0.35;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, air, clamp(ext, 0.0, uHazeMax + 0.07 * uRain));
        }
        #endif`);
  };
  m.customProgramCacheKey = () => `terrain2-${near}-${far}-${max}-${o.detail}-${o.shadows}-${o.ripple}-${o.strata}-${o.bump}-${!!opts.flatShading}-${opts.vertexColors ?? true}`;
  return m;
}

// A displaced grid. height(x, z) in world metres; paint(x, y, z, slope, out, curv) sets out (a THREE.Color).
// curv: how far the point sits below the mean of its neighbours (m): > 0 in hollows and gullies, < 0 on crests.
// erode: { iters, talus (max drop per cell, as a slope), rate } runs thermal erosion on the grid before painting.
// mat: options for terrainMaterial (ripple, strata, bump).
export function terrainPatch({ x0, z0, x1, z1, nx, nz, height, paint, base = -3, erode = null, mat = {} }) {
  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz);
  geo.rotateX(-Math.PI / 2);
  geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const pos = geo.attributes.position, W = nx + 1, n = pos.count;
  const hs = new Float32Array(n);
  for (let i = 0; i < n; i++) hs[i] = height(pos.getX(i), pos.getZ(i));
  if (erode && erode.iters > 0) thermalErode(hs, W, nz + 1, (x1 - x0) / nx, erode);
  for (let i = 0; i < n; i++) pos.setY(i, base + hs[i]);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, cols = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const slope = 1 - nrm.getY(i);                 // 0 flat .. 1 vertical
    const ix = i % W, iz = (i / W) | 0;
    const nb = (ix > 0 ? hs[i - 1] : hs[i]) + (ix < nx ? hs[i + 1] : hs[i]) + (iz > 0 ? hs[i - W] : hs[i]) + (iz < nz ? hs[i + W] : hs[i]);
    paint(pos.getX(i), hs[i], pos.getZ(i), slope, c, nb * 0.25 - hs[i]);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.deleteAttribute('uv');
  const mesh = new THREE.Mesh(geo, terrainMaterial(900, 7500, 0.62, mat));
  mesh.receiveShadow = false; mesh.castShadow = false;
  return mesh;
}

// Thermal erosion: material on slopes steeper than the talus angle slides to the lower neighbour, leaving
// scree aprons under cliffs and softening knife-edge noise spikes. In place on a W x H height grid.
function thermalErode(h, W, H, cell, { iters = 6, talus = 0.75, rate = 0.3 } = {}) {
  const T = talus * cell;
  for (let it = 0; it < iters; it++) {
    for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
      const i = z * W + x, hi = h[i];
      let best = 0, bj = -1;
      const a = hi - h[i - 1], b = hi - h[i + 1], c = hi - h[i - W], d = hi - h[i + W];
      if (a > best) { best = a; bj = i - 1; } if (b > best) { best = b; bj = i + 1; }
      if (c > best) { best = c; bj = i - W; } if (d > best) { best = d; bj = i + W; }
      if (bj >= 0 && best > T) { const mv = (best - T) * rate * 0.5; h[i] -= mv; h[bj] += mv; }
    }
  }
}

const C = (h) => new THREE.Color(h);
const mixC = (out, a, b, t) => out.copy(a).lerp(b, clamp(t, 0, 1));

// ---- terrain kinds ----
// def: {
//   palette(tint) -> object of THREE.Colors used by paint
//   height(ctx) -> (x, z) => metres above the base (ctx: N, mask, s, R0, R1, cx, cz, snow, pal, tint, trees)
//   paint(ctx) -> (x, y, z, slope, out, curv) => void
//   erode: thermal erosion options or null;  mat: terrainMaterial options;  far: FAR_RANGES style for the sky
//   trees: default forest set (a TREE_SETS key) or null; treeLine: metres (optional)
// }
export const TERRAIN_TYPES = {};
export function registerTerrain(kind, def) { TERRAIN_TYPES[kind] = def; return def; }

const TREE_SETS = {
  pine: [0x2c4f2a, 0x24452a, 0x355a30, 0x2f5530],
  broadleaf: [0x3f6b2a, 0x4d7a30, 0x35602a, 0x5b7f2f],
  autumn: [0xc8531e, 0xe0a020, 0xa8331e, 0xb9702a, 0x6b7f2f, 0x8a5a24, 0xd88a22],
  palm: [0x4f8a35, 0x3f7a2f, 0x5a9a3a],
  tropical: [0x2f6b2a, 0x3a7d2e, 0x286024, 0x4a8a34],
  scrub: [0x7a7f4a, 0x6b6a3e, 0x8a8050, 0x5f6a3a],
  dry: [0x6b7a3a, 0x7a7a42, 0x5d6b33, 0x8a8a4a],
  fynbos: [0x55663a, 0x4a5a36, 0x6d7552],
};
// Canopy colour of a forest seen from afar: the tree set's colours, darkened by the shade inside the wood.
const CANOPY = { autumn: [0x45522a, 0x8a6a26, 0xb8822a, 0xa8501c, 0xc49a3a, 0x6a6a2c, 0x3a4a26] };
const canopyColors = (set) => (CANOPY[set] || TREE_SETS[set] || TREE_SETS.broadleaf).map((h) => C(h).multiplyScalar(CANOPY[set] ? 0.7 : 0.55));

registerTerrain('mountains', {
  trees: 'pine', far: 'mountains', treeLine: 430,
  erode: { iters: 7, talus: 0.8, rate: 0.35 },
  mat: { strata: 0.7, bump: 9 },
  palette: () => ({
    meadow: C(0x4f6e2c), meadow2: C(0x627d34), forest: C(0x1f3320), forest2: C(0x2a3d24), alpine: C(0x7d7f4e), alpine2: C(0x8a7a50),
    scree: C(0x8e8a82), rock: C(0x6e6a64), rockDark: C(0x4c4945), rockWarm: C(0x7d6f62), snow: C(0xf1f4f9), snowShade: C(0xd6dfec),
  }),
  height: ({ N, mask, s, R0, R1, cx, cz }) => (x, z) => {
    const m = mask(x, z); if (m <= 0) return 0;
    const far = smooth(R0, R1, Math.hypot(x - cx, z - cz));
    const [wx, wz] = N.warp(x * s, z * s, 0.55, 3);
    const massif = clamp(0.8 + 0.8 * N.fbm(x * s * 0.3 + 11, z * s * 0.3 - 4, 3), 0.55, 1.15);
    const r = N.ridged(wx, wz, 7);
    const v = Math.abs(N.fbm(wx * 0.4 + 21, wz * 0.4 - 9, 3));          // drainage: wide valleys between massifs
    const valley = smooth(0.0, 0.17, v);
    let h = (120 + 1900 * Math.pow(r, 1.5) * (0.55 + 0.7 * far)) * (0.55 + 0.45 * valley) * massif;
    // gullies down the flanks: V-shaped channels between finer ridges
    const g = N.ridged(wx * 3.1 + 40, wz * 3.1, 3);
    h -= 55 * (1 - g) * smooth(150, 650, h);
    return m * Math.max(20, h);
  },
  paint: ({ N, snow, pal: p }) => (x, y, z, slope, out, curv) => {
    const v = N.fbm(x * 0.004, z * 0.004, 3);
    const tl = 420 + v * 160 + N.fbm(x * 0.0011, z * 0.0011, 2) * 120;       // ragged tree line
    mixC(out, p.meadow, p.meadow2, 0.5 + v);
    // dark conifer forest on the lower slopes, broken by clearings and avalanche tracks
    const wood = smooth(tl + 30, tl - 50, y) * smooth(-0.22, -0.02, N.fbm(x * 0.0026 + 7, z * 0.0026, 4)) * (1 - smooth(0.42, 0.6, slope)) * smooth(-20, 40, y);
    out.lerp(mixC(out.clone(), p.forest, p.forest2, 0.5 + N.n2(x * 0.01, z * 0.01)), wood * 0.95);
    // alpine grass above the trees, browner higher up
    out.lerp(mixC(p.alpine.clone(), p.alpine, p.alpine2, smooth(tl, tl + 300, y)), smooth(tl - 20, tl + 70, y) * (1 - wood));
    // scree and talus: moderately steep ground and hollows at the foot of cliffs
    const talus = smooth(0.16, 0.34, slope) * (1 - smooth(0.5, 0.65, slope)) * smooth(tl - 150, tl + 50, y);
    out.lerp(p.scree, talus * (0.55 + 0.45 * smooth(-4, 6, curv)));
    // bare rock on steep faces, banded like bedding planes, warmer where it has weathered
    const rockK = smooth(0.34, 0.55, slope) + smooth(tl + 420, tl + 700, y) * 0.35;
    const band = 0.5 + 0.5 * Math.sin(y * 0.085 + N.n2(x * 0.003, z * 0.003) * 4);
    const rc = mixC(out.clone(), p.rockDark, p.rock, 0.35 + 0.65 * band).lerp(p.rockWarm, smooth(0.1, 0.5, N.fbm(x * 0.002 + 3, z * 0.002, 2)) * 0.5);
    out.lerp(rc, clamp(rockK, 0, 1));
    if (snow) {
      // snow by altitude, thinning on steep ground; blown off convex ridges, deep in gullies and hollows
      const wind = N.fbm(x * 0.006 + 17, z * 0.006 - 5, 3) * 140;
      const line = 610 + N.fbm(x * 0.0012 + 4, z * 0.0012, 2) * 160;
      let sk = smooth(line - 40, line + 90, y + wind) * (1 - smooth(0.48, 0.72, slope));
      sk *= 1 - 0.55 * smooth(-2, -12, curv) * smooth(0.25, 0.45, slope);
      sk = Math.max(sk, smooth(line - 280, line - 80, y + wind) * smooth(2, 12, curv) * (1 - smooth(0.4, 0.65, slope)));
      sk = Math.max(sk, smooth(line + 120, line + 260, y) * (1 - smooth(0.62, 0.8, slope)) * 0.9);   // plastered high faces
      out.lerp(mixC(p.snow.clone(), p.snowShade, p.snow, 0.5 + 0.5 * (1 - slope)), clamp(sk, 0, 1));
    }
    out.multiplyScalar(0.94 + v * 0.14);
  },
});

registerTerrain('hills', {
  far: 'hills',
  erode: { iters: 3, talus: 0.9, rate: 0.3 },
  mat: { strata: 0.3, bump: 5 },
  palette: (tint) => ({ low: tint.clone().offsetHSL(0, 0.02, -0.05), mid: tint.clone(), field: tint.clone().offsetHSL(0.015, 0.05, 0.06),
    rock: tint.clone().lerp(C(0x7a7268), 0.6), high: tint.clone().offsetHSL(0, -0.05, 0.05) }),
  height: ({ N, mask, s }) => (x, z) => {
    const m = mask(x, z); if (m <= 0) return 0;
    const [wx, wz] = N.warp(x * s * 0.9, z * s * 0.9, 0.5, 3);
    const f = N.fbm(wx, wz, 6) * 0.5 + 0.5;
    const r = N.ridged(wx * 2.4, wz * 2.4, 5);                          // spurs and side valleys
    const valley = smooth(0.0, 0.14, Math.abs(N.fbm(wx * 0.6 + 13, wz * 0.6, 3)));
    return m * (25 + 450 * Math.pow(f, 1.3) * (0.65 + 0.55 * r) * (0.45 + 0.55 * valley) + 22 * N.fbm(x * s * 9, z * s * 9, 3));
  },
  paint: ({ N, pal: p, trees }) => {
    const canopy = canopyColors(trees);
    const forested = ['autumn', 'broadleaf', 'pine', 'palm', 'tropical'].includes(trees);   // hills under continuous woodland
    return (x, y, z, slope, out, curv) => {
      const v = N.fbm(x * 0.004, z * 0.004, 3) * 0.5;
      mixC(out, p.low, p.mid, smooth(10, 220, y) + v * 0.4);
      out.lerp(p.high, smooth(220, 600, y) * 0.5);
      // a patchwork of open fields on gentle ground
      const cell = N.n2(Math.floor(x / 140) * 1.7, Math.floor(z / 110) * 1.3);
      out.lerp(p.field, (0.5 + 0.5 * cell) * 0.45 * (1 - smooth(0.06, 0.18, slope)) * (1 - smooth(120, 300, y)));
      // woods: dense, dark, coloured by the trees that grow here; they follow the valleys and steeper sides
      const w = smooth(-0.32, -0.1, N.fbm(x * 0.0022 + 9, z * 0.0022, 4) + smooth(0.08, 0.3, slope) * 0.12 + clamp(curv, -6, 6) * 0.008);
      const ci = (N.fbm(x * 0.005 + 31, z * 0.005, 2) * 0.9 + 0.5) * (canopy.length - 1);
      const i0 = clamp(Math.floor(ci), 0, canopy.length - 1), i1 = Math.min(canopy.length - 1, i0 + 1);
      const cc = mixC(out.clone(), canopy[i0], canopy[i1], ci - i0);
      out.lerp(cc, (forested ? 0.55 + 0.45 * w : w) * 0.92 * (1 - smooth(0.42, 0.6, slope)));
      out.lerp(p.rock, smooth(0.32, 0.55, slope));
      out.multiplyScalar(0.94 + v * 0.18);
    };
  },
});

registerTerrain('dunes', {
  trees: null, far: 'dunes',
  erode: null,
  mat: { ripple: true, strata: 0, bump: 4 },
  palette: (tint) => ({ flat: tint.clone().offsetHSL(0, -0.08, -0.1), mid: tint.clone(), crest: tint.clone().offsetHSL(0, -0.04, 0.07),
    lee: tint.clone().offsetHSL(0.005, 0.06, -0.07), gravel: tint.clone().lerp(C(0x8a7a66), 0.5) }),
  height: ({ N, mask, s }) => (x, z) => {
    const m = mask(x, z); if (m <= 0) return 0;
    // transverse dunes: long gentle windward slope, a sharp crest, a short steep slip face; crests snake and fork
    const w = N.fbm(x * s * 0.45, z * s * 0.45, 3) * 1100;
    const ph = (x * 0.8 + z * 0.35 + w) / 620;
    const pf = ph - Math.floor(ph);
    const prof = pf < 0.78 ? Math.pow(pf / 0.78, 1.7) : Math.pow(1 - (pf - 0.78) / 0.22, 1.25);
    // a smaller set crossing at an angle (linked and star-like dunes)
    const ph2 = (x * -0.3 + z * 0.9 + w * 0.6) / 410, pf2 = ph2 - Math.floor(ph2);
    const prof2 = pf2 < 0.75 ? Math.pow(pf2 / 0.75, 1.6) : Math.pow(1 - (pf2 - 0.75) / 0.25, 1.2);
    const amp = 70 + 150 * clamp(N.fbm(x * s * 1.3 + 4, z * s * 1.3, 3) + 0.55, 0, 1.2);
    return m * (12 + amp * (prof * 0.8 + prof2 * 0.28) * (0.5 + 0.5 * smooth(-0.2, 0.3, N.fbm(x * s * 0.7 - 9, z * s * 0.7, 2))));
  },
  paint: ({ N, pal: p }) => (x, y, z, slope, out, curv) => {
    const v = N.fbm(x * 0.005, z * 0.005, 3) * 0.5;
    mixC(out, p.flat, p.mid, smooth(8, 70, y) + v * 0.4);
    out.lerp(p.gravel, (1 - smooth(10, 45, y)) * 0.45);                        // pebbly interdune flats
    out.lerp(p.crest, smooth(-1, -6, curv) * 0.7);                              // sunlit crests
    out.lerp(p.lee, smooth(0.25, 0.45, slope) * 0.6);                           // steep slip faces
    out.multiplyScalar(0.95 + v * 0.12);
  },
});

registerTerrain('mesas', {
  trees: 'scrub', far: 'mesas',
  erode: { iters: 2, talus: 1.3, rate: 0.25 },
  mat: { strata: 1, bump: 7 },
  palette: (tint) => ({ floor: C(0xb07a4a), mid: tint.clone(), cap: C(0x5e3a26), cream: C(0xd7b48a), red: tint.clone().offsetHSL(0, 0.05, -0.04),
    dark: tint.clone().offsetHSL(0, 0.04, -0.14), talus: C(0xa06a44), scrub: C(0x6f6e3e) }),
  height: ({ N, mask, s }) => (x, z) => {
    const m = mask(x, z); if (m <= 0) return 0;
    const [wx, wz] = N.warp(x * s * 1.2, z * s * 1.2, 0.35, 3);
    const f = N.fbm(wx, wz, 5) + 0.15;
    const plateau = smooth(0.02, 0.07, f) * 230 + smooth(0.22, 0.26, f) * 120;  // two cliff bands
    const apron = smooth(-0.1, 0.03, f) * 45;                                    // talus slopes at the foot
    const benches = Math.round((N.fbm(x * 0.004, z * 0.004, 2) + 0.5) * 3) * 6 * smooth(0.04, 0.08, f);
    return m * (Math.max(plateau, apron) + benches + 9 * N.fbm(x * s * 8, z * s * 8, 3));
  },
  paint: ({ N, pal: p }) => (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.004, z * 0.004, 3) * 0.5;
    mixC(out, p.floor, p.mid, smooth(5, 80, y) + v * 0.4);
    out.lerp(p.scrub, (1 - smooth(4, 30, y)) * smooth(-0.1, 0.25, N.fbm(x * 0.01, z * 0.01, 3)) * 0.45);   // scrubby flats
    out.lerp(p.talus, smooth(0.12, 0.3, slope) * (1 - smooth(0.42, 0.6, slope)) * 0.8);
    // cliffs: red, cream and dark strata in level beds, the top bed a dark resistant caprock
    const cliff = smooth(0.38, 0.6, slope);
    const yy = y + N.n2(x * 0.004, z * 0.004) * 6;
    const bed = (yy / 13) - Math.floor(yy / 13), idx = Math.floor(yy / 13) % 4;
    const sc = [p.red, p.cream, p.dark, p.red][idx < 0 ? idx + 4 : idx];
    const capK = smooth(0.5, 0.95, bed) * (smooth(215, 228, y) * (1 - smooth(236, 245, y)) + smooth(338, 345, y));
    out.lerp(sc, cliff * 0.85).lerp(p.cap, cliff * capK * 0.8);
    out.multiplyScalar(0.94 + v * 0.16);
  },
});

// Ring of far terrain around a circuit. kind: a TERRAIN_TYPES key (mountains | hills | dunes | mesas | ...).
// waterSide: the side kept open for sea or lake. colour: the theme's backdrop tint.
// Also scatters forests (by theme), rock outcrops and ledges, small villages whose windows light up at night and
// two communication masts with blinking beacons on the surface (pass decor: false to skip; trees: a TREE_SETS
// key or null to override the theme's choice). The mesh gets heightAt(x, z) (the drawn surface; -Infinity off
// the grid) and noiseHeight(x, z); mesh.userData.decor reports counts. Also sets the sky's distant ranges.
export function buildBackdrop(scene, { kind, color, snow, cx, cz, span, waterSide, seed = 7, seg = 300, trees, decor }) {
  const def = TERRAIN_TYPES[kind];
  if (!def) return null;
  const N = makeNoise(seed);
  const R0 = span * 0.5 + 900, R1 = R0 + 3200;
  const tint = C(color ?? 0x7a7a6a);
  const pal = def.palette(tint);
  const tk = trees === undefined ? inferTrees(kind, color, def) : trees;

  const openSide = (x, z) => {
    const a = Math.atan2(z - cz, x - cx), ca = Math.cos(a), sa = Math.sin(a);
    if (waterSide === 'east') return smooth(0.15, 0.45, ca);
    if (waterSide === 'west') return smooth(0.15, 0.45, -ca);
    if (waterSide === 'south') return smooth(0.15, 0.45, sa);
    if (waterSide === 'north') return smooth(0.15, 0.45, -sa);
    return 0;
  };
  const mask = (x, z) => {
    const r = Math.hypot(x - cx, z - cz);
    return smooth(R0, R0 + 700, r) * (1 - smooth(R1 - 500, R1, r)) * (1 - openSide(x, z));
  };
  const ctx = { N, mask, s: 1 / 900, R0, R1, cx, cz, snow, pal, tint, trees: tk, kind };
  const H = def.height(ctx);
  const paint = def.paint(ctx);
  const mesh = terrainPatch({ x0: cx - R1, z0: cz - R1, x1: cx + R1, z1: cz + R1, nx: seg, nz: seg, height: H, paint, base: -14,
    erode: def.erode ? { ...def.erode, iters: Math.round(def.erode.iters * (seg >= 200 ? 1 : 0.6)) } : null, mat: def.mat });
  mesh.name = 'backdrop';
  scene.add(mesh);
  // Height of the rendered surface (exact on the triangles), and the smooth noise height it came from.
  mesh.heightAt = gridSampler(mesh.geometry, cx - R1, cz - R1, (2 * R1) / seg, (2 * R1) / seg, seg);
  mesh.noiseHeight = (x, z) => -14 + H(x, z);
  mesh.userData.heightAt = mesh.heightAt;
  SKY_SHARED.sky?.setFarRange?.(def.far ?? kind, waterSide);
  if (decor !== false) mesh.userData.decor = decorateBackdrop(scene, mesh, { kind, color, snow, cx, cz, R0, R1, mask, N, trees: tk, seed, treeLine: def.treeLine });
  return mesh;
}

// Height sampler for a terrainPatch grid: matches PlaneGeometry's triangulation exactly, so props sit on the
// surface that is drawn. Outside the grid it returns -Infinity. Also gives the vertex normal's y (flatness).
function gridSampler(geo, x0, z0, dx, dz, nx) {
  const pos = geo.attributes.position.array, nrm = geo.attributes.normal.array, W = nx + 1;
  const f = (x, z) => {
    const gx = (x - x0) / dx, gz = (z - z0) / dz;
    const ix = Math.floor(gx), iz = Math.floor(gz);
    if (ix < 0 || iz < 0 || ix >= nx || iz >= nx) return -Infinity;
    const u = gx - ix, v = gz - iz;
    const ha = pos[(iz * W + ix) * 3 + 1], hb = pos[((iz + 1) * W + ix) * 3 + 1], hc = pos[((iz + 1) * W + ix + 1) * 3 + 1], hd = pos[(iz * W + ix + 1) * 3 + 1];
    return u + v <= 1 ? ha + u * (hd - ha) + v * (hb - ha) : hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
  };
  f.flat = (x, z) => {
    const ix = Math.round((x - x0) / dx), iz = Math.round((z - z0) / dz);
    if (ix < 0 || iz < 0 || ix > nx || iz > nx) return 0;
    return nrm[(iz * W + ix) * 3 + 1];
  };
  return f;
}

// ---- glow sprites: camera-facing soft dots for lit windows, beacons and phone screens (one draw per set) ----
// points: [{ x, y, z, color, size, phase, rate, mode }]
//   mode 0: lit after dark (fades in with the sky's night value)   mode 1: blinking beacon (always, brighter at night)
//   mode 2: phone screen at night, with the odd camera flash
// grow: how fast a sprite's size grows with distance (keeps far lights a few pixels wide).
export function buildGlows(scene, points, { grow = 0.002, fade = [900, 7500] } = {}) {
  const n = points.length;
  if (!n) return null;
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
  const P = new Float32Array(n * 3), Cc = new Float32Array(n * 3), Q = new Float32Array(n * 4), c = new THREE.Color();
  points.forEach((p, k) => {
    P.set([p.x, p.y, p.z], k * 3);
    c.set(p.color ?? 0xffd890); Cc.set([c.r, c.g, c.b], k * 3);
    Q.set([p.size ?? 1, p.phase ?? Math.random() * 6.283, p.rate ?? 1, p.mode ?? 0], k * 4);
  });
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 3));
  geo.setAttribute('iCol', new THREE.InstancedBufferAttribute(Cc, 3));
  geo.setAttribute('iP', new THREE.InstancedBufferAttribute(Q, 4));
  geo.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SKY_SHARED.uTime, uNight: SKY_SHARED.uNight, uGrow: { value: grow } },
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec3 iPos, iCol; attribute vec4 iP; uniform float uTime, uNight, uGrow;
      varying vec2 vUv; varying vec3 vCol;
      float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
      void main(){
        vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
        float dist = -mv.z;
        float sz = iP.x * max(1.0, dist * uGrow);
        float I = 0.0;
        if (iP.w < 0.5) I = smoothstep(0.15, 0.7, uNight) * 3.2;
        else if (iP.w < 1.5) I = (0.6 + 2.4 * uNight) * step(fract(uTime * iP.z + iP.y), 0.22);
        else {
          float f = step(0.985, h1(floor(uTime * 5.0) + iP.y * 13.7));
          I = smoothstep(0.3, 0.8, uNight) * (0.5 + 9.0 * f);
          sz *= 1.0 + 2.5 * f;
        }
        I *= 1.0 - 0.6 * smoothstep(${fade[0].toFixed(1)}, ${fade[1].toFixed(1)}, dist);
        mv.xy += position.xy * sz * step(0.001, I);
        gl_Position = projectionMatrix * mv;
        vUv = uv; vCol = iCol * I;
      }`,
    fragmentShader: `
      varying vec2 vUv; varying vec3 vCol;
      void main(){
        float r = length(vUv - 0.5) * 2.0;
        float a = 1.0 - smoothstep(0.0, 1.0, r); a *= a;
        a += 0.6 * (1.0 - smoothstep(0.0, 0.25, r));
        if (a < 0.003) discard;
        gl_FragColor = vec4(vCol * a, 0.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false; m.renderOrder = 2;
  scene.add(m);
  return m;
}

// Lambert with instance colours and the same aerial perspective as the far terrain (trees, rocks, houses on it).
function hazeLambert(o = {}) {
  return terrainMaterial(900, 7500, 0.62, { instanced: true, vertexColors: !!o.vertexColors, flatShading: !!o.flatShading, side: o.side, strata: 0 });
}

// Merge simple indexed geometries (position + normal), giving each piece a flat vertex colour.
function mergeColored(parts) {
  let nv = 0, ni = 0;
  for (const [g] of parts) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const [g, c] of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3);
    for (let k = 0; k < n; k++) col.set(c, (ov + k) * 3);
    if (g.index) for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + ov;
    else for (let k = 0; k < n; k++) idx[oi + k] = ov + k;
    oi += g.index ? g.index.count : n; ov += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function treeGeometry(kind, low = false) {
  const trunk = [0.32, 0.24, 0.17], leaf = [1, 1, 1];
  if (low) {
    // Low detail (<= 24 tris): an open 3-sided trunk and a single crown.
    const stem = (r, h) => new THREE.CylinderGeometry(r * 0.7, r, h, 3, 1, true).translate(0, h / 2, 0);
    if (kind === 'pine') return mergeColored([[stem(0.5, 4), trunk], [new THREE.ConeGeometry(4.2, 15, 6, 1, true).translate(0, 10.5, 0), leaf]]);
    if (kind === 'palm') return mergeColored([[stem(0.45, 13), trunk], [new THREE.ConeGeometry(4.4, 2.6, 6, 1, false).translate(0, 13, 0), leaf]]);
    if (kind === 'scrub' || kind === 'fynbos' || kind === 'dry') return mergeColored([[new THREE.OctahedronGeometry(2.4, 0).scale(1.4, 0.7, 1.4).translate(0, 1.2, 0), leaf]]);
    return mergeColored([[stem(0.6, 6), trunk], [new THREE.OctahedronGeometry(5.4, 0).scale(1, 0.9, 1).translate(0, 9, 0), leaf]]);
  }
  const cyl = (r0, r1, h, y) => new THREE.CylinderGeometry(r0, r1, h, 5).translate(0, y, 0);
  if (kind === 'pine') return mergeColored([[cyl(0.35, 0.5, 4, 2), trunk], [new THREE.ConeGeometry(4.2, 10, 6).translate(0, 8, 0), leaf], [new THREE.ConeGeometry(3, 8, 6).translate(0, 13, 0), leaf]]);
  if (kind === 'palm') return mergeColored([[cyl(0.3, 0.45, 13, 6.5), trunk], [new THREE.IcosahedronGeometry(4.6, 0).scale(1, 0.42, 1).translate(0, 13.4, 0), leaf], [new THREE.ConeGeometry(4.2, 2.2, 7).translate(0, 12.2, 0), leaf]]);
  if (kind === 'scrub' || kind === 'fynbos' || kind === 'dry') return mergeColored([[new THREE.IcosahedronGeometry(2.4, 0).scale(1.3, 0.75, 1.3).translate(0, 1.2, 0), leaf], [new THREE.IcosahedronGeometry(1.6, 0).scale(1.2, 0.8, 1.2).translate(1.6, 1.0, 0.6), leaf]]);
  return mergeColored([[cyl(0.4, 0.6, 6, 3), trunk], [new THREE.IcosahedronGeometry(5, 0).scale(1, 0.85, 1).translate(0, 9, 0), leaf], [new THREE.IcosahedronGeometry(3.4, 0).translate(2.4, 7.5, 1.2), leaf]]);
}
function inferTrees(kind, color, def) {
  if (kind !== 'hills') return def && 'trees' in def ? def.trees : null;
  return { 0x3c7a3a: 'palm', 0x7b6a3a: 'autumn', 0x9a7b4f: 'dry', 0x6b7058: 'fynbos' }[color] || 'broadleaf';
}

// Forests, rock outcrops, villages with lit windows and communication masts with beacons, scattered on the
// backdrop's surface. Scales with the graphics level. Returns counts and the meshes it added.
function decorateBackdrop(scene, mesh, { kind, color, cx, cz, R0, R1, mask, N, trees, seed, treeLine }) {
  const lvl = quality().level, L = lvl === 'low' ? 0 : lvl === 'medium' ? 1 : 2;
  const hAt = mesh.heightAt;
  let s0 = (seed * 2654435761) >>> 0 || 7;
  const rnd = () => ((s0 = (Math.imul(s0, 1664525) + 1013904223) >>> 0) / 4294967296);
  const R = (a, b) => a + rnd() * (b - a);
  const pickR = (a) => a[Math.floor(rnd() * a.length)];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const out = { meshes: [], trees: 0, rocks: 0, houses: 0, masts: 0 };
  const ring = (a, b, pow = 1) => { const ang = rnd() * 6.283, r = a + (b - a) * Math.pow(rnd(), pow); return [cx + Math.cos(ang) * r, cz + Math.sin(ang) * r]; };
  const ground = (x, z) => { const h = hAt(x, z); return h; };

  // --- forests: clustered by a low-frequency noise, thinning out up the slopes and above the tree line ---
  const tk = trees === undefined ? inferTrees(kind, color) : trees;
  if (tk) {
    const want = Math.round([1200, 6000, 12000][L] * (tk === 'scrub' || tk === 'fynbos' || tk === 'dry' ? 0.8 : 1));
    // a second kind mixed in: jungle round the palms, evergreens among the autumn maples, pines in the fynbos
    const mix = { palm: ['tropical', 0.55], autumn: ['pine', 0.15], fynbos: ['pine', 0.25], dry: ['broadleaf', 0.3] }[tk];
    const kinds = mix ? [tk, mix[0]] : [tk];
    const inst = kinds.map((k) => new THREE.InstancedMesh(treeGeometry(k === 'tropical' ? 'broadleaf' : k, L < 2), hazeLambert({ vertexColors: true, flatShading: true }), want));
    const cnt = kinds.map(() => 0);
    const tline = treeLine ?? 9999;
    let n = 0;
    // two thirds of the trees grow in dense woods around seed points, the rest are scattered singly
    let wood = null, woodLeft = 0;
    for (let tries = 0; tries < want * 25 && n < want; tries++) {
      let x, z;
      if (woodLeft > 0 && wood) {
        woodLeft--;
        const a = rnd() * 6.283, r = Math.sqrt(rnd()) * wood[2];
        x = wood[0] + Math.cos(a) * r * 1.3; z = wood[1] + Math.sin(a) * r;
      } else {
        [x, z] = ring(R0 + 120, R1 - 500, 1.7);
        if (n < want * 0.67 && rnd() < 0.5) { wood = [x, z, R(90, 260)]; woodLeft = Math.round(R(25, 90)); }
      }
      if (mask(x, z) < 0.2) continue;
      const h = ground(x, z); if (!(h > 4)) continue;
      const fl = hAt.flat(x, z); if (fl < 0.7) continue;                     // too steep
      const forest = N.fbm(x * 0.0017 + 3.1, z * 0.0017 - 1.7, 4) + (tk === 'palm' ? 0.05 : 0);
      if (forest < -0.1 + rnd() * 0.14) continue;                           // clearings between woods
      if (h > tline + N.fbm(x * 0.004, z * 0.004, 3) * 140) continue;
      if (rnd() > (fl - 0.7) * 5) continue;                                 // fewer on the steeper ground
      const far = Math.hypot(x - cx, z - cz) - R0;
      const ki = mix && rnd() < mix[1] ? 1 : 0, kk = kinds[ki];
      const s = R(0.8, 1.4) * (kk === 'palm' ? 1.1 : 1) * (1.1 + Math.min(1, far / 2500) * 0.8);   // a little larger further out so woods still read
      q.setFromAxisAngle(up, rnd() * 6.283);
      sc.set(s * R(0.9, 1.1), s * R(0.85, 1.2), s * R(0.9, 1.1));
      m4.compose(p.set(x, h - 0.8, z), q, sc); inst[ki].setMatrixAt(cnt[ki], m4);
      inst[ki].setColorAt(cnt[ki], col.setHex(pickR(TREE_SETS[kk] || TREE_SETS.broadleaf)).offsetHSL(R(-0.015, 0.015), R(-0.05, 0.05), R(-0.05, 0.04)));
      cnt[ki]++; n++;
    }
    out.trees = n;
    inst.forEach((m, k) => { m.count = cnt[k]; if (cnt[k]) { scene.add(m); out.meshes.push(m); } });
  }

  // --- rock outcrops and ledges on the steeper ground ---
  if (kind !== 'dunes') {
    const want = [40, 110, 180][L];
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), hazeLambert({ flatShading: true }), want);
    const rockCol = kind === 'mesas' ? [0x8a4528, 0x9a5634, 0x7a3c22] : kind === 'mountains' ? [0x8a8680, 0x96918a, 0x7a766f] : [0x8d867a, 0x9a9283, 0x7e796e];
    let n = 0;
    for (let tries = 0; tries < want * 40 && n < want; tries++) {
      const [x, z] = ring(R0 + 200, R1 - 600, 1.4);
      if (mask(x, z) < 0.6) continue;
      const h = ground(x, z); if (!(h > 10)) continue;
      const fl = hAt.flat(x, z); if (fl > 0.9 || fl < 0.45) continue;      // on slopes
      const ledge = rnd() < 0.35;                                           // a flatter slab: a ledge in the slope
      const s = R(8, 24) * (kind === 'mountains' ? 1.3 : 1);
      q.setFromEuler(new THREE.Euler(R(-0.25, 0.25), rnd() * 6.283, R(-0.25, 0.25)));
      sc.set(s * (ledge ? 1.7 : R(0.8, 1.3)), s * (ledge ? 0.55 : R(0.6, 1.0)), s * (ledge ? 1.2 : R(0.8, 1.3)));
      // sit on the lowest ground under the rock, sunk well in, so it never overhangs a slope
      const lo = Math.min(h, hAt(x + sc.x * 0.7, z), hAt(x - sc.x * 0.7, z), hAt(x, z + sc.z * 0.7), hAt(x, z - sc.z * 0.7));
      m4.compose(p.set(x, lo + sc.y * 0.15, z), q, sc); rocks.setMatrixAt(n, m4);
      rocks.setColorAt(n, col.setHex(pickR(rockCol)).offsetHSL(0, 0, R(-0.05, 0.05)));
      n++;
    }
    rocks.count = n; out.rocks = n;
    if (n) { scene.add(rocks); out.meshes.push(rocks); }
  }

  // --- villages: little houses on gentle low ground, windows lit after dark ---
  const glows = [];
  const nVill = [2, 4, 5][L];
  const villages = [];
  for (let tries = 0; tries < 600 && villages.length < nVill; tries++) {
    const [x, z] = ring(R0 + 250, R0 + 1900, 1.2);
    if (mask(x, z) < 0.85) continue;
    const h = ground(x, z); if (!(h > 6 && h < 170)) continue;
    if (Math.abs(hAt(x + 60, z) - hAt(x - 60, z)) > 14 || Math.abs(hAt(x, z + 60) - hAt(x, z - 60)) > 14) continue;
    if (villages.some((v) => Math.hypot(v[0] - x, v[1] - z) < 900)) continue;
    villages.push([x, z]);
  }
  if (villages.length) {
    const maxH = villages.length * 20;
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    // gable roof: unit footprint, ridge along z, base at y = 0, apex at y = 1
    const roofG = new THREE.BufferGeometry();
    roofG.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, -0.5, 0, 1, 0.5, -0.5, 0, 0.5,     // west slope
      0.5, 0, -0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,         // east slope
      -0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5, -0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, 0.5,     // gables
    ], 3));
    roofG.computeVertexNormals();
    const walls = new THREE.InstancedMesh(box, hazeLambert(), maxH);
    const roofs = new THREE.InstancedMesh(roofG, hazeLambert({ flatShading: true, side: THREE.DoubleSide }), maxH);
    const wallCols = kind === 'dunes' || color === 0x9a7b4f ? [0xe3cfa3, 0xd9b98a, 0xf0e2c4, 0xcf9d6a] : color === 0x3c7a3a ? [0xf3e9d2, 0x9fd3c7, 0xf6c38e, 0xe9a0a0, 0xffffff] : [0xf2efe8, 0xe8dcc4, 0xd9d2c5, 0xb33a2c, 0xf5f2ea];
    const roofCols = kind === 'mesas' ? [0x8a9096, 0x9aa0a6, 0x6f7479] : kind === 'mountains' ? [0x4a3a2c, 0x5a4636, 0x3e3e44] : [0xa0442c, 0x8a3a2a, 0x5a5c62, 0x7a4a30];
    let n = 0;
    for (const [vx, vz] of villages) {
      const axis = rnd() * Math.PI, count = Math.round(R(9, 19));
      const toC = Math.atan2(cz - vz, cx - vx);
      for (let k = 0; k < count && n < maxH; k++) {
        const r = Math.sqrt(rnd()) * 95, a = rnd() * 6.283;
        const x = vx + Math.cos(a) * r, z = vz + Math.sin(a) * r;
        const w = R(7, 10), d = R(8, 12), ht = k === 0 ? R(14, 18) : R(4.5, 7);
        const hs = [hAt(x - w / 2, z - d / 2), hAt(x + w / 2, z - d / 2), hAt(x - w / 2, z + d / 2), hAt(x + w / 2, z + d / 2)];
        if (hs.some((v) => !(v > 2))) continue;
        const y = Math.min(...hs) - 0.5, top = Math.max(...hs);
        const yaw = axis + (rnd() < 0.5 ? 0 : Math.PI / 2) + R(-0.12, 0.12);
        q.setFromAxisAngle(up, yaw);
        const H = ht + (top - y);
        m4.compose(p.set(x, y, z), q, sc.set(w, H, d)); walls.setMatrixAt(n, m4);
        walls.setColorAt(n, col.setHex(k === 0 ? 0xf2efe8 : pickR(wallCols)));
        const flat = kind === 'dunes' || color === 0x9a7b4f;
        m4.compose(p.set(x, y + H, z), q, sc.set(w * 1.12, flat ? 0.6 : (k === 0 ? 7 : R(2.6, 3.8)), d * 1.08)); roofs.setMatrixAt(n, m4);
        roofs.setColorAt(n, col.setHex(flat ? 0xcdb48a : pickR(roofCols)));
        n++;
        // windows on the two long faces, lit in the evening
        for (const side of [-1, 1]) {
          const lit = Math.floor(R(0, 3));
          for (let j = 0; j < lit; j++) {
            const along = R(-0.32, 0.32) * w, off = side * (d / 2 + 0.25);
            const lx = Math.cos(yaw) * along + Math.sin(yaw) * off, lz = -Math.sin(yaw) * along + Math.cos(yaw) * off;
            glows.push({ x: x + lx, y: y + (top - y) + R(1.6, 2.6) + (k === 0 ? R(0, 8) : 0), z: z + lz, color: pickR([0xffc870, 0xffd590, 0xffb860, 0xfff0c0]), size: 1.3, mode: 0 });
          }
        }
      }
      // a couple of street lamps
      for (let j = 0; j < 3; j++) { const a = rnd() * 6.283, r = R(20, 70); const x = vx + Math.cos(a) * r, z = vz + Math.sin(a) * r; const h = hAt(x, z); if (h > 2) glows.push({ x, y: h + 6, z, color: 0xffa64a, size: 1.8, mode: 0 }); }
      void toC;
    }
    walls.count = roofs.count = n; out.houses = n;
    if (n) { scene.add(walls, roofs); out.meshes.push(walls, roofs); }
  }

  // --- communication masts on two high points, red-and-white, with blinking red beacons ---
  {
    const cands = [];
    for (let k = 0; k < 500; k++) {
      const [x, z] = ring(R0 + 400, R0 + 2400, 1);
      if (mask(x, z) < 0.8) continue;
      const h = hAt(x, z); if (h > 20) cands.push([h, x, z]);
    }
    cands.sort((a, b) => b[0] - a[0]);
    const masts = [];
    for (const c of cands) { if (masts.length >= 2) break; if (masts.every((m) => Math.hypot(m[1] - c[1], m[2] - c[2]) > 1500)) masts.push(c); }
    if (masts.length) {
      const H = 90;
      const mg = new THREE.CylinderGeometry(0.35, 1.6, H, 3, 9).translate(0, H / 2, 0);
      const pc = mg.attributes.position, mc = new Float32Array(pc.count * 3);
      for (let i = 0; i < pc.count; i++) { const band = Math.floor(pc.getY(i) / (H / 9) - 0.001); const red = band % 2 === 0; mc.set(red ? [0.75, 0.12, 0.1] : [0.92, 0.92, 0.92], i * 3); }
      mg.setAttribute('color', new THREE.BufferAttribute(mc, 3));
      mg.deleteAttribute('uv');
      const dish = new THREE.BoxGeometry(3, 2.2, 0.6).translate(0, H * 0.7, 1.2);
      const dc = new Float32Array(dish.attributes.position.count * 3).fill(0.85);
      dish.setAttribute('color', new THREE.BufferAttribute(dc, 3)); dish.deleteAttribute('uv');
      const merged = mergeColored([[mg, [1, 1, 1]], [dish, [0.85, 0.85, 0.85]]]);
      // keep the band colours from the mast geometry
      merged.attributes.color.array.set(mc, 0);
      const mm = new THREE.InstancedMesh(merged, hazeLambert({ vertexColors: true, flatShading: true }), masts.length);
      masts.forEach(([h, x, z], k) => {
        const hh = Math.min(hAt(x - 2, z - 2), hAt(x + 2, z + 2), h) - 1;
        const s = R(0.85, 1.25);
        m4.compose(p.set(x, hh, z), q.setFromAxisAngle(up, rnd() * 6.283), sc.set(1, s, 1)); mm.setMatrixAt(k, m4);
        const ph = rnd() * 6.283;
        glows.push({ x, y: hh + H * s + 0.6, z, color: 0xff2a1a, size: 1.6, mode: 1, rate: 0.75, phase: ph });
        glows.push({ x, y: hh + H * s * 0.55, z, color: 0xff2a1a, size: 1.2, mode: 1, rate: 0.75, phase: ph + 0.5 });
      });
      scene.add(mm); out.meshes.push(mm); out.masts = masts.length;
    }
  }
  if (glows.length) { const g = buildGlows(scene, glows, { grow: 0.005 }); out.meshes.push(g); out.glows = glows.length; }
  return out;
}

// The Cape's flat-topped mountain, its front facing -x (toward the circuit): a level sandstone summit,
// a sheer cliff with buttresses and gullies, scree and fynbos below, a jagged peak to the north (-z) and
// a rounded granite-topped head to the south (+z).
export function buildTableMountain(scene, mx, mz, seed = 11) {
  const N = makeNoise(seed);
  const TOP = 640, HALF = 1450, DEPTH = 420;   // summit height, half-length (z), half-depth of summit (x)
  const height = (x, z) => {
    const lx = x - mx, lz = z - mz;
    // summit plateau: a long rounded rectangle whose edge wanders (gullies cut into the cliff)
    const edgeN = N.fbm(lz * 0.006, 3.3, 4) * 110 + N.fbm(lz * 0.03, 7.1, 3) * 35;
    const ex = Math.max(0, Math.abs(lx + 30) - DEPTH + edgeN), ez = Math.max(0, Math.abs(lz) - HALF);
    const d = Math.hypot(ex, ez);                  // distance outside the summit footprint
    const cliff = 1 - smooth(0, 95, d);            // near-vertical upper cliff
    const skirt = 1 - smooth(60, 1100, d);         // scree and lower slopes
    let h = TOP * (0.78 * cliff + 0.22 * 0) + TOP * 0.5 * Math.pow(skirt, 1.7) * (1 - cliff);
    h = Math.max(h, TOP * cliff);
    h += cliff * N.fbm(lx * 0.01, lz * 0.01, 3) * 8;          // nearly level top
    h += (1 - cliff) * skirt * N.ridged(lx * 0.004, lz * 0.004, 4) * 90; // ribs on the slopes
    // jagged peak at the north end
    const pd = Math.hypot(lx - 120, lz + HALF + 520);
    h = Math.max(h, 720 * Math.pow(1 - smooth(0, 820, pd), 1.5) * (0.85 + 0.3 * N.ridged(lx * 0.006, lz * 0.006, 4)));
    // rounded head to the south, and the ridge joining it
    const hd = Math.hypot((lx + 220) * 1.1, lz - HALF - 900);
    h = Math.max(h, 520 * Math.pow(1 - smooth(0, 560, hd), 1.2) + (hd < 160 ? 20 * (1 - hd / 160) : 0));
    const rd = Math.hypot(lx + 120, Math.max(0, Math.abs(lz - HALF - 420) - 380));
    h = Math.max(h, 300 * (1 - smooth(0, 380, rd)));
    return Math.max(0, h * (1 - smooth(2200, 2600, Math.abs(lx) + 0.0)));
  };
  const sand = C(0xb3a78f), grey = C(0x8a867c), top = C(0x6f7262), fyn = C(0x6d7552), fynDark = C(0x4a5638), granite = C(0xbdb4a6);
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.006, z * 0.006, 3);
    mixC(out, fynDark, fyn, smooth(0, 300, y) + v * 0.6);                    // fynbos on the slopes
    out.lerp(grey, smooth(0.25, 0.5, slope));                               // scree and rock outcrops
    const cliffy = smooth(0.45, 0.7, slope) * smooth(300, 420, y);
    const strata = 0.82 + 0.26 * (0.5 + 0.5 * Math.sin(y * 0.16 + N.n2(x * 0.02, z * 0.02) * 1.5));
    out.lerp(sand.clone().multiplyScalar(strata), cliffy);                  // banded sandstone cliff
    out.lerp(top, smooth(600, 625, y) * (1 - smooth(0.3, 0.5, slope)));    // dark, scrubby summit
    const lx = x - mx, lz = z - mz;
    if (Math.hypot(lx + 220, lz - HALF - 900) < 200 && y > 380) out.lerp(granite, 0.6);   // bare granite cap on the head
    out.multiplyScalar(0.92 + v * 0.16);
  };
  // PERF: 40% of the grid on Low (about 24k triangles instead of 152k). Backdrop only: nothing samples this mesh.
  const k = quality().level === 'low' ? 0.4 : 1;
  const mesh = terrainPatch({ x0: mx - 2300, z0: mz - HALF - 2000, x1: mx + 2300, z1: mz + HALF + 2200, nx: Math.round(230 * k), nz: Math.round(330 * k), height, paint, base: -2 });
  mesh.name = 'table-mountain';
  scene.add(mesh);
  return { mesh, top: TOP, half: HALF, depth: DEPTH };
}

// A rocky hill with a level top for a fort: radius r, height h, flat radius flatR.
export function buildRockyHill(scene, x0, z0, r, h, flatR, color = 0x9a7b4f, seed = 5) {
  const N = makeNoise(seed);
  const height = (x, z) => {
    const d = Math.hypot((x - x0), (z - z0) * 1.25);
    const k = 1 - smooth(flatR, r, d + N.fbm(x * 0.02, z * 0.02, 3) * 40);
    return h * Math.pow(k, 0.8) + (1 - k) * k * 4 * N.ridged(x * 0.03, z * 0.03, 4) * 14;
  };
  const base = C(color), rock = C(color).offsetHSL(0, -0.08, -0.12), scrub = C(0x6f7a3a);
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.03, z * 0.03, 3);
    mixC(out, base, scrub, (0.5 + v) * 0.35 * (1 - smooth(0.3, 0.6, slope)));
    out.lerp(rock, smooth(0.25, 0.55, slope));
    out.multiplyScalar(0.9 + 0.2 * (0.5 + v));
  };
  const mesh = terrainPatch({ x0: x0 - r - 20, z0: z0 - r - 20, x1: x0 + r + 20, z1: z0 + r + 20, nx: 90, nz: 90, height, paint, base: -2 });
  scene.add(mesh);
  return { mesh, top: h - 2 };
}

// =====================================================================================================
// Landforms for the fjord, Andes, savanna and Aegean circuits. Each is its own function, called from
// landmarks.js (the theme's backdrop kind is not one buildBackdrop knows, so the ring backdrop is skipped
// there). All take the circuit bounds { minX, maxX, minZ, maxZ, cx, cz, span, WALL } as b, and return the mesh
// with heightAt(x, z) (the drawn surface, -Infinity off the grid).
// =====================================================================================================

// A terrain patch over a rectangle, with a height sampler that matches its triangles exactly.
function sampledPatch(scene, x0, z0, x1, z1, nx, nz, height, paint, base, name) {
  const mesh = terrainPatch({ x0, z0, x1, z1, nx, nz, height, paint, base });
  mesh.name = name;
  scene.add(mesh);
  const dx = (x1 - x0) / nx, dz = (z1 - z0) / nz;
  const pos = mesh.geometry.attributes.position.array, W = nx + 1;
  mesh.heightAt = (x, z) => {
    const gx = (x - x0) / dx, gz = (z - z0) / dz;
    const ix = Math.floor(gx), iz = Math.floor(gz);
    if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return -Infinity;
    const u = gx - ix, v = gz - iz;
    const ha = pos[(iz * W + ix) * 3 + 1], hb = pos[((iz + 1) * W + ix) * 3 + 1], hc = pos[((iz + 1) * W + ix + 1) * 3 + 1], hd = pos[(iz * W + ix + 1) * 3 + 1];
    return u + v <= 1 ? ha + u * (hd - ha) + v * (hb - ha) : hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
  };
  mesh.noiseHeight = (x, z) => base + height(x, z);
  return mesh;
}
const segFor = (seg) => Math.max(120, Math.min(300, seg || 240));

// ---- Fjord: the circuit sits on a shelf of flat land between near-vertical dark cliffs (north, closing in to
// the water east and west of the shelf) and a fjord of still water to the south, with another wall of cliffs
// rising straight out of the water on the far side. Rounded, snowy plateaus with ridged summits on top.
// Returns { mesh, shoreZ, farZ, edgeZ(x) } (edgeZ: where the north cliffs start at a given x).
export function buildFjordWalls(scene, b, { seed = 31, seg } = {}) {
  const N = makeNoise(seed);
  const shoreZ = b.maxZ + b.WALL + 70;                 // world.js puts the water's edge here (waterSide south)
  const farZ = shoreZ + 980;                           // the far wall of the fjord
  const x0 = b.cx - 5200, x1 = b.cx + 5200, z0 = b.minZ - 3400, z1 = farZ + 3000;
  // the north cliffs' foot: behind the shelf, swinging down to the waterline beyond its east and west ends
  const edgeZ = (x) => {
    const out = smooth(b.maxX + 120, b.maxX + 760, x) + smooth(-(b.minX - 120), -(b.minX - 760), -x);
    return lerp(b.minZ - b.WALL - 150, shoreZ - 25, clamp(out, 0, 1)) + N.fbm(x * 0.004, 1.3, 3) * 60;
  };
  // a cliff profile: a sheer face of ~520 m over ~170 m, then a rounded shoulder up to the plateau
  const wallH = (d, x, z) => {
    if (d <= 0) return 0;
    const face = Math.pow(smooth(0, 170 + 60 * N.n2(x * 0.003, z * 0.003), d), 0.7) * 520;
    const shoulder = smooth(120, 900, d) * 330;
    const peaks = N.ridged(x * 0.0011, z * 0.0011, 5) * 520 * smooth(300, 1500, d);
    const gully = 1 - 0.18 * Math.pow(Math.abs(N.n2(x * 0.006, 4.2)), 0.5) * (1 - smooth(0, 400, d));   // vertical ribs
    return (face + shoulder + peaks) * gully;
  };
  const height = (x, z) => {
    const dEnd = Math.abs(x - b.cx) - 4300;            // far east and west the fjord bends out of sight
    if (z > shoreZ + 40) {                             // far wall, rising straight out of the water
      const dS = z - (farZ + N.fbm(x * 0.0016, 7.7, 4) * 160);
      return Math.max(dS > 0 ? wallH(dS, x, z) * 1.08 : -12, dEnd > 0 ? wallH(dEnd * 1.6, x, z) : -12);
    }
    const dN = edgeZ(x) - z;
    if (z > shoreZ - 25 && dN < 0) return dEnd > 0 ? wallH(dEnd * 1.6, x, z) : -12;
    return Math.max(wallH(dN, x, z), dEnd > 0 ? wallH(dEnd * 1.6, x, z) : 0);
  };
  const rock = C(0x666a6e), rockWarm = C(0x72675a), rockDark = C(0x45494e), moss = C(0x4a6638), spruce = C(0x2a4430),
    lichen = C(0x6f6b62), snow = C(0xeef3f8), wet = C(0x34383c), tmp = C(0);
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.005, z * 0.005, 3);
    mixC(out, spruce, moss, smooth(60, 260, y) + v * 0.5);                 // dark spruce low, moss on the lower ledges
    out.lerp(lichen, smooth(300, 480, y));                                  // grey lichen and bare rock on the high plateau
    // rock: warm and cool slabs side by side, darker water-stained streaks running down the faces
    mixC(tmp, rock, rockWarm, smooth(-0.25, 0.3, N.n2(x * 0.004 + 2, z * 0.004)));
    tmp.multiplyScalar(0.8 + 0.3 * smooth(-0.4, 0.5, N.n2(x * 0.045 + z * 0.01, y * 0.0035)));
    out.lerp(tmp, smooth(0.2, 0.42, slope));                                // steep: bare rock
    out.lerp(rockDark, smooth(0.55, 0.85, slope) * (0.3 + 0.4 * N.n2(x * 0.02, z * 0.01)));
    out.lerp(wet, smooth(0.35, 0.6, slope) * smooth(0.55, 0.85, N.n2(x * 0.05 + z * 0.002, 3.0)) * 0.6);   // wet streaks
    // striation: tilted sedimentary-looking bands across the steep faces
    const band = 0.5 + 0.5 * Math.sin(y * 0.11 + x * 0.004 + N.n2(x * 0.008, z * 0.008) * 2.5);
    out.multiplyScalar(lerp(1, 0.78 + 0.34 * band * band, smooth(0.35, 0.65, slope)));
    const sl = 900 + v * 220;                                               // snow on the summits, patches on the plateau
    out.lerp(snow, smooth(sl, sl + 80, y) * (1 - smooth(0.3, 0.5, slope)));
    out.lerp(snow, smooth(0.12, 0.3, N.fbm(x * 0.003 + 5, z * 0.003, 4)) * smooth(620, 760, y) * (1 - smooth(0.2, 0.4, slope)) * 0.85);
    if (y < 1) out.copy(rockDark);
    out.multiplyScalar(0.9 + v * 0.16);
  };
  const s = segFor(seg);
  const mesh = sampledPatch(scene, x0, z0, x1, z1, s, Math.round(s * (z1 - z0) / (x1 - x0)), height, paint, -3, 'fjord-walls');
  return { mesh, shoreZ, farZ, edgeZ };
}

// ---- Andes: a cluster of sheer granite spires above a glacier, standing across a lake. The needles rise from
// a broad massif; the glacier fills the basin in front of them and flows down toward the water.
// (gx, gz): centre of the massif; toward: unit [x, z] from the massif to the circuit.
// Returns { mesh, spires: [[x, z, h, r]], glacier: { x, z } }.
export function buildGraniteSpires(scene, gx, gz, { seed = 41, seg, toward = [0, 1] } = {}) {
  const N = makeNoise(seed);
  let s0 = (seed * 7919) >>> 0;
  const rnd = () => ((s0 = (Math.imul(s0, 1664525) + 1013904223) >>> 0) / 4294967296);
  const tx = toward[0], tz = toward[1], px = -tz, pz = tx;
  const spires = [];
  for (let k = 0; k < 9; k++) {                       // needles in a rough line across the view, tallest mid-way
    const along = (k - 4) * 330 + (rnd() - 0.5) * 140, back = (rnd() - 0.5) * 300 + Math.abs(k - 4) * 60;
    const h = 1500 - Math.abs(k - 4) * 150 + rnd() * 260;
    spires.push([gx + px * along - tx * back, gz + pz * along - tz * back, h, 120 + rnd() * 70]);
  }
  const height = (x, z) => {
    const dx = x - gx, dz = z - gz;
    const along = dx * px + dz * pz, out = dx * tx + dz * tz;          // out > 0: toward the circuit
    const r = Math.hypot(along / 2.4, out * (out > 0 ? 1.0 : 0.7));
    let h = 980 * Math.pow(1 - smooth(200, 2300, r), 1.3) + N.ridged(x * 0.0012, z * 0.0012, 5) * 260 * (1 - smooth(800, 2600, r));
    // the glacier basin: a smooth, gently tilted ice surface cut into the front of the massif
    const gb = 1 - smooth(300, 1300, Math.hypot((along - 80) / 1.5, out - 700));
    h = lerp(h, 150 + 760 * (1 - smooth(100, 1500, out)) + N.fbm(x * 0.004, z * 0.004, 3) * 25, gb * 0.9);
    for (const [sx, sz, sh, sr] of spires) {
      const d = Math.hypot(x - sx, z - sz);
      if (d > sr * 3.2) continue;
      const jag = 1 + 0.35 * N.n2(Math.atan2(z - sz, x - sx) * 2.5 + sx, sh * 0.01);
      const k = 1 - smooth(0, sr * 2.6 * jag, d);
      h = Math.max(h, 700 + (sh - 700) * Math.pow(k, 1.6) + N.ridged(x * 0.01, z * 0.01, 3) * 40 * k);
    }
    return Math.max(0, h) * (1 - smooth(3400, 4000, Math.hypot(dx, dz)));
  };
  const granite = C(0x8c8a86), graniteDark = C(0x5c5a58), ice = C(0xdce9f0), iceBlue = C(0x9fcfe0), snow = C(0xf4f7fa), scree = C(0x7d7466), steppe = C(0x8a7a58);
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.006, z * 0.006, 3);
    mixC(out, steppe, scree, smooth(40, 300, y) + v * 0.4);
    out.lerp(granite, smooth(0.25, 0.5, slope));
    out.lerp(graniteDark, smooth(0.55, 0.85, slope) * (0.4 + 0.6 * (0.5 + N.n2(x * 0.03, y * 0.02))));
    out.lerp(snow, smooth(650 + v * 120, 760 + v * 120, y) * (1 - smooth(0.35, 0.62, slope)));
    // glacier: white ice with blue crevasse bands across the flow, darker moraine along its edges
    const dx = x - gx, dz = z - gz, along = dx * px + dz * pz, outD = dx * tx + dz * tz;
    const gb = 1 - smooth(300, 1250, Math.hypot((along - 80) / 1.5, outD - 700));
    if (gb > 0.01 && slope < 0.55) {
      const crev = smooth(0.6, 0.95, Math.abs(Math.sin(outD * 0.045 + N.n2(along * 0.01, 2.0) * 3)));
      const c = ice.clone().lerp(iceBlue, crev * 0.55);
      out.lerp(c, smooth(0.15, 0.5, gb));
      out.lerp(scree, smooth(0.15, 0.3, gb) * (1 - smooth(0.3, 0.5, gb)) * 0.6);
    }
    out.multiplyScalar(0.92 + v * 0.14);
  };
  const S = Math.round(segFor(seg) * 0.9);
  const mesh = sampledPatch(scene, gx - 4000, gz - 4000, gx + 4000, gz + 4000, S, S, height, paint, -2, 'granite-spires');
  return { mesh, spires, glacier: { x: gx + tx * 700, z: gz + tz * 700 } };
}

// ---- Savanna: a wide, very gently rolling plain (a few metres of swell, the odd rocky kopje) running out to the
// horizon. The circuit area is left flat (below the ground plane). Returns { mesh, kopjes }.
export function buildSavannaPlain(scene, b, { seed = 53, seg } = {}) {
  const N = makeNoise(seed);
  const R0 = b.span * 0.5 + 260, R = 6400;
  const kopjes = [];
  let s0 = (seed * 104729) >>> 0;
  const rnd = () => ((s0 = (Math.imul(s0, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let k = 0; k < 7; k++) { const a = rnd() * 6.283, r = R0 + 500 + rnd() * 2600; kopjes.push([b.cx + Math.cos(a) * r, b.cz + Math.sin(a) * r, 25 + rnd() * 55, 60 + rnd() * 90]); }
  const height = (x, z) => {
    const r = Math.hypot(x - b.cx, z - b.cz), m = smooth(R0, R0 + 500, r);
    if (m <= 0) return 0;
    let h = m * (6 + 14 * (N.fbm(x * 0.0007, z * 0.0007, 4) + 0.5) + 30 * smooth(2500, 6000, r) * (N.fbm(x * 0.0003 + 4, z * 0.0003, 3) + 0.4));
    for (const [kx, kz, kh, kr] of kopjes) {
      const d = Math.hypot(x - kx, z - kz); if (d > kr * 1.6) continue;
      h += kh * Math.pow(1 - smooth(0, kr * 1.5, d + N.n2(x * 0.03, z * 0.03) * 25), 1.4) * (0.75 + 0.5 * N.ridged(x * 0.02, z * 0.02, 3));
    }
    return h;
  };
  const gold = C(0xc2a35a), straw = C(0xd8c084), dryGreen = C(0x8a8a48), earth = C(0xa0522d), stone = C(0x8a7e6e);
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.002, z * 0.002, 4);
    mixC(out, gold, straw, 0.5 + v * 0.9);
    out.lerp(dryGreen, smooth(0.05, 0.3, N.fbm(x * 0.0012 + 9, z * 0.0012, 3)) * 0.55);   // greener swales
    out.lerp(earth, smooth(0.2, 0.35, N.fbm(x * 0.004 - 3, z * 0.004 + 2, 3)) * 0.45);     // bare red earth
    out.lerp(stone, smooth(0.18, 0.4, slope));
    out.multiplyScalar(0.9 + v * 0.12);
  };
  const S = segFor(seg);
  const mesh = sampledPatch(scene, b.cx - R, b.cz - R, b.cx + R, b.cz + R, S, S, height, paint, -3, 'savanna-plain');
  return { mesh, kopjes };
}

// ---- A lone volcano: long gentle lower slopes, steeper upper slopes, a wide shallow crater and a glacier cap
// with a ragged edge. (vx, vz) the summit, H its height, r the base radius.
export function buildVolcano(scene, vx, vz, H = 1500, r = 2700, { seed = 59, seg } = {}) {
  const N = makeNoise(seed);
  const height = (x, z) => {
    const d = Math.hypot(x - vx, z - vz), a = Math.atan2(z - vz, x - vx);
    const k = 1 - smooth(0, r * (1 + 0.08 * N.n2(a * 3, 1.1)), d);
    let h = H * (0.62 * Math.pow(k, 2.4) + 0.38 * Math.pow(k, 0.9) * k);
    h += N.ridged(x * 0.002, z * 0.002, 4) * 90 * k * (1 - k);          // gullies on the flanks
    // radial ribs and ravines running down from the summit (seam-free: noise sampled on the unit circle)
    const rib = N.ridged(Math.cos(a) * 9 + 7, Math.sin(a) * 9 + d * 0.0004, 3);
    h += (rib - 0.45) * H * 0.2 * Math.sin(Math.PI * Math.min(1, k * 1.15));
    // a few deep erosion barrancos and a parasitic shoulder break the perfect cone
    const bar = N.ridged(Math.cos(a) * 2.2 - 3, Math.sin(a) * 2.2 + 5, 2);
    h -= smooth(0.55, 0.9, bar) * H * 0.07 * Math.sin(Math.PI * k);
    h += H * 0.12 * Math.pow(Math.max(0, 1 - Math.hypot(x - vx - r * 0.42, z - vz + r * 0.18) / (r * 0.3)), 2);
    h -= (1 - smooth(0, 340, d)) * 70;                                     // a shallow summit crater
    return Math.max(0, h);
  };
  const lavaBand = C(0x3a332e), lava = C(0x5a5048), scrub = C(0x6b6a3c), forest = C(0x3f5a2e), snow = C(0xf2f5f8), ash = C(0x76695c);
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.004, z * 0.004, 3);
    mixC(out, scrub, forest, smooth(150, 450, y) * (1 - smooth(700, 900, y)));   // a forest belt part-way up
    out.lerp(ash, smooth(800, 1050, y));
    out.lerp(lava, smooth(0.3, 0.6, slope) * 0.6);
    const rib = N.ridged(Math.cos(Math.atan2(z - vz, x - vx)) * 9 + 7, Math.sin(Math.atan2(z - vz, x - vx)) * 9 + Math.hypot(x - vx, z - vz) * 0.0004, 3);
    out.multiplyScalar(0.5 + 0.65 * smooth(0.2, 0.8, rib));                  // strong light/shade so the ribs read through the haze                   // ravines in shade, ribs catching the light
    const a = Math.atan2(z - vz, x - vx);
    const line = H * 0.8 + 70 * N.n2(a * 9, 3.3) + 40 * N.n2(a * 23, 5.1);           // ragged edge of the ice cap
    // dark lava-rock bands on the upper cone, just under the ice cap
    const lb = smooth(0.35, 0.8, 0.5 + 0.5 * Math.sin(y * 0.045 + N.n2(a * 4, y * 0.004) * 2.2));
    out.lerp(lavaBand, lb * smooth(H * 0.45, H * 0.58, y) * 0.9);
    out.lerp(snow, smooth(line, line + 25, y));
    out.multiplyScalar(0.92 + v * 0.14);
  };
  const S = Math.round(segFor(seg) * 0.6);
  const mesh = sampledPatch(scene, vx - r * 1.05, vz - r * 1.05, vx + r * 1.05, vz + r * 1.05, S, S, height, paint, -3, 'volcano');
  return { mesh, top: H };
}

// ---- Aegean hillside: the town's hill rising behind the circuit (north), with dry-stone terraces, two headlands
// running down into the sea to frame the bay, and islands far out. Returns { mesh, footZ, shoreZ }.
export function buildAegeanHill(scene, b, { seed = 67, seg } = {}) {
  const N = makeNoise(seed);
  const shoreZ = b.maxZ + b.WALL + 70;
  const footZ = b.minZ - b.WALL - 26;                   // the hill starts just behind the top street
  const height = (x, z) => {
    let h = 0;
    const d = footZ - z;
    if (d > 0) {                                        // the main hill, up to ~300 m, steepest behind the town
      const crest = 260 + 60 * N.fbm(x * 0.0015, 2.2, 3);
      h = crest * Math.pow(smooth(0, 640, d), 0.85) + N.ridged(x * 0.002, z * 0.002, 4) * 90 * smooth(300, 1200, d);
    }
    for (const [hx, w] of [[b.minX - 420, 340], [b.maxX + 520, 300]]) {   // headlands framing the bay
      const dx = Math.abs(x - hx) / w;
      if (dx < 1.5 && z > footZ - 200) {
        const along = smooth(shoreZ + 900, footZ, z);
        h = Math.max(h, (60 + 160 * along) * Math.pow(Math.max(0, 1 - dx * dx), 0.8) * (1 + 0.2 * N.n2(x * 0.01, z * 0.01)));
      }
    }
    for (const [ix, iz, ih, ir] of [[b.cx - 1400, shoreZ + 3200, 180, 700], [b.cx + 1900, shoreZ + 4200, 260, 900], [b.cx + 300, shoreZ + 5200, 120, 600]]) {
      const di = Math.hypot((x - ix) / 1.6, z - iz);
      if (di < ir) h = Math.max(h, ih * Math.pow(1 - di / ir, 1.3) * (0.8 + 0.4 * N.fbm(x * 0.003, z * 0.003, 3)));
    }
    if (z > shoreZ - 30 && h < 4) return -10;           // below sea level offshore
    return h;
  };
  const ochre = C(0xab9468), olive = C(0x5d6a3a), rock = C(0x9a8f80), pale = C(0xd8ccb0), dry = C(0x9c8a66);
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.006, z * 0.006, 3);
    mixC(out, dry, ochre, 0.5 + v * 0.8);
    out.lerp(olive, smooth(-0.2, 0.15, N.fbm(x * 0.004 + 3, z * 0.004, 3)) * 0.7 * (1 - smooth(0.35, 0.55, slope)));   // maquis, olive groves
    out.lerp(olive.clone().multiplyScalar(0.7), smooth(0.25, 0.45, N.fbm(x * 0.02 - 5, z * 0.02, 2)) * 0.5 * (1 - smooth(0.4, 0.6, slope)));   // scrub clumps
    const ter = smooth(0.86, 0.97, Math.abs(Math.sin(y * 0.33))) * smooth(10, 30, y) * (1 - smooth(140, 200, y)) * (1 - smooth(0.25, 0.45, slope));
    out.lerp(pale, ter * 0.55);                                             // dry-stone terraces along the contours
    out.lerp(rock, smooth(0.28, 0.55, slope));
    out.multiplyScalar(0.92 + v * 0.14);
  };
  const s = segFor(seg);
  const x0 = b.cx - 5000, x1 = b.cx + 5000, z0 = footZ - 3600, z1 = shoreZ + 6000;
  const mesh = sampledPatch(scene, x0, z0, x1, z1, s, Math.round(s * (z1 - z0) / (x1 - x0)), height, paint, -3, 'aegean-hill');
  return { mesh, footZ, shoreZ };
}
