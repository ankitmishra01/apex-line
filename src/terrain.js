// Sculpted far terrain: mountain ranges, rolling hills, dunes and mesas around each circuit, plus single
// landforms (the Cape's flat-topped mountain, the hill under the Rajasthan fort). Heights come from seeded
// fractal noise; colour is baked per vertex from height and slope (scrub, rock, strata, snow), and a
// distance haze that takes the sky's fog colour keeps far ridges soft at any time of day.
import * as THREE from '../vendor/three.module.js';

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
  return { n2, fbm, ridged };
}

// Lambert material with vertex colours and a long-range haze in the sky's fog colour.
export function terrainMaterial(near = 900, far = 7500, max = 0.62) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, fog: true });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>',
      `#ifdef USE_FOG
         float hz = smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, vFogDepth) * ${max.toFixed(2)};
         gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, hz);
       #endif`);
  };
  m.customProgramCacheKey = () => `terrain-${near}-${far}-${max}`;
  return m;
}

// A displaced grid. height(x, z) in world metres; paint(x, y, z, slope, out) sets out (a THREE.Color).
export function terrainPatch({ x0, z0, x1, z1, nx, nz, height, paint, base = -3 }) {
  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz);
  geo.rotateX(-Math.PI / 2);
  geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, base + height(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const slope = 1 - nrm.getY(i);                 // 0 flat .. 1 vertical
    paint(pos.getX(i), pos.getY(i) - base, pos.getZ(i), slope, c);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mesh = new THREE.Mesh(geo, terrainMaterial());
  mesh.receiveShadow = false; mesh.castShadow = false;
  return mesh;
}

const C = (h) => new THREE.Color(h);
const mixC = (out, a, b, t) => out.copy(a).lerp(b, clamp(t, 0, 1));

// Ring of far terrain around a circuit. kind: mountains | hills | dunes | mesas.
// waterSide: the side kept open for sea or lake. colour: the theme's backdrop tint.
export function buildBackdrop(scene, { kind, color, snow, cx, cz, span, waterSide, seed = 7 }) {
  const N = makeNoise(seed);
  const R0 = span * 0.5 + 900, R1 = R0 + 3200;
  const tint = C(color);
  const pal = {
    mountains: { low: C(0x4f5f3a), mid: tint.clone(), rock: C(0x6e6a64), high: C(0x8d8a86), snow: C(0xf3f6fa) },
    hills: { low: tint.clone().offsetHSL(0, 0.02, -0.06), mid: tint.clone(), rock: tint.clone().lerp(C(0x7a7268), 0.6), high: tint.clone().offsetHSL(0, -0.05, 0.05), snow: null },
    dunes: { low: tint.clone().offsetHSL(0, 0, -0.08), mid: tint.clone(), rock: tint.clone().offsetHSL(0.01, 0.05, -0.12), high: tint.clone().offsetHSL(0, -0.05, 0.08), snow: null },
    mesas: { low: C(0xb07a4a), mid: tint.clone(), rock: tint.clone().offsetHSL(0, 0.05, -0.1), high: C(0xc9935c), snow: null },
  }[kind] || null;
  if (!pal) return null;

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
  const s = 1 / 900;   // feature scale
  let H;
  if (kind === 'mountains') H = (x, z) => { const m = mask(x, z); if (m <= 0) return 0; const r = N.ridged(x * s, z * s, 6); return m * (60 + 820 * Math.pow(r, 1.6) * (0.6 + 0.6 * smooth(R0, R1, Math.hypot(x - cx, z - cz)))); };
  else if (kind === 'hills') H = (x, z) => {
    const m = mask(x, z); if (m <= 0) return 0;
    const f = N.fbm(x * s * 0.9, z * s * 0.9, 6) * 0.5 + 0.5;
    const r = N.ridged(x * s * 2.2, z * s * 2.2, 5);                 // spurs and valleys
    return m * (25 + 430 * Math.pow(f, 1.3) * (0.7 + 0.5 * r) + 25 * N.fbm(x * s * 9, z * s * 9, 3));
  };
  else if (kind === 'dunes') H = (x, z) => {
    const m = mask(x, z); if (m <= 0) return 0;
    const w = N.fbm(x * s * 0.6, z * s * 0.6, 3) * 900;
    const ph = (x * 0.7 + z * 0.3 + w) / 260;
    const crest = Math.pow(Math.abs(Math.sin(ph * Math.PI)), 0.6) * (Math.sin(ph * Math.PI * 2 + 1) * 0.25 + 1);   // sharp crest, soft lee
    return m * (15 + 130 * crest * (0.6 + 0.6 * (N.fbm(x * s * 1.7, z * s * 1.7, 3) + 0.5)));
  };
  else H = (x, z) => {
    const m = mask(x, z); if (m <= 0) return 0;
    const f = N.fbm(x * s * 1.2, z * s * 1.2, 5) + 0.15;
    const plateau = smooth(0.02, 0.09, f) * 230 + smooth(0.22, 0.27, f) * 120;   // two cliff bands
    return m * (plateau + 10 * N.fbm(x * s * 8, z * s * 8, 3));
  };
  const snowLine = 560;
  const paint = (x, y, z, slope, out) => {
    const v = N.fbm(x * 0.004, z * 0.004, 3) * 0.5;               // patchy variation
    mixC(out, pal.low, pal.mid, smooth(10, 220, y) + v * 0.4);
    if (pal.high) out.lerp(pal.high, smooth(220, 600, y) * 0.6);
    out.lerp(pal.rock, smooth(0.18, 0.45, slope));                    // steep ground shows rock
    if (kind === 'mesas') {                                          // horizontal strata on cliffs
      const band = 0.5 + 0.5 * Math.sin(y * 0.22 + N.n2(x * 0.01, z * 0.01) * 2);
      out.multiplyScalar(lerp(1, 0.78 + band * 0.3, smooth(0.2, 0.5, slope)));
    }
    if (kind === 'hills') {                                          // woodland patches and lighter open fields
      const wood = smooth(-0.05, 0.12, N.fbm(x * 0.0022 + 9, z * 0.0022, 4));
      out.multiplyScalar(lerp(1.08, 0.72, wood * (1 - smooth(0.3, 0.55, slope))));
    }
    if (kind === 'dunes') out.multiplyScalar(0.9 + 0.12 * Math.sin((x * 0.7 + z * 0.3) * 0.35));  // wind ripples
    if (pal.snow && snow) out.lerp(pal.snow, smooth(snowLine + v * 160, snowLine + 120 + v * 160, y) * (1 - smooth(0.35, 0.6, slope)));
    out.multiplyScalar(0.93 + v * 0.18);
  };
  const seg = 300;
  const mesh = terrainPatch({ x0: cx - R1, z0: cz - R1, x1: cx + R1, z1: cz + R1, nx: seg, nz: seg, height: H, paint, base: -14 });
  mesh.name = 'backdrop';
  scene.add(mesh);
  return mesh;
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
  const mesh = terrainPatch({ x0: mx - 2300, z0: mz - HALF - 2000, x1: mx + 2300, z1: mz + HALF + 2200, nx: 230, nz: 330, height, paint, base: -2 });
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
