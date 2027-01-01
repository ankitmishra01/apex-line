// Skies for the space circuits (theme.space): no Earth sky or clouds. One dome shader draws the atmosphere
// gradient (thin or none), a starfield, a nebula, up to two suns and up to four bodies (moons, a banded gas
// giant with rings, an ocean planet below an orbital station) that are lit by the sun with a proper
// terminator, ring shadows and atmosphere rims, plus the arc of a ring habitat. Same API as sky.js createSky
// (setTime, setOvercast, update, state, sun, hemi, buildEnv), so world.js and main.js treat it like any sky.
import * as THREE from '../vendor/three.module.js';
import { SKY_SHARED, SKY_ENV, displayToLinearColor } from './sky.js';
import { quality } from './quality.js';

const C = (h) => new THREE.Color(h);
const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = THREE.MathUtils.lerp;
const dirAt = (azDeg, elDeg) => { const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180; return V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)); };

// Per-world sky. Colours are display colours (the dome is not tone mapped, see post.js).
//   day/sunset/night: [zenith, horizon]; stars: starfield strength by day (airless worlds: 1)
//   sun: [azimuth, elevation by day] in degrees; bodies: { at: [az, el], r: angular radius (rad), type, c1, c2,
//   atmo: rim colour, ring: [inner, outer, opacity], ringTilt: [x, y, z] ring-plane normal, pole }
export const SPACE_SKY = {
  red: {
    day: [0xb98a64, 0xe2b48a], sunset: [0x2f3550, 0x8fa2bd], night: [0x040305, 0x150c0c], below: 0x7a3e22,
    stars: 0.0, nebula: null, sun: [70, 40], sunCol: 0xfff3e6, sunSize: 0.99993, halo: 0x9fb8dc,
    light: [0xffe4c8, 2.15], hemi: [0xe0aa80, 0x6e3820, 1.0], fog: [380, 4200],
    bodies: [
      { at: [-18, 26], r: 0.011, type: 'rock', c1: 0x8a7a6a, c2: 0x5a4a3e },
      { at: [24, 15], r: 0.007, type: 'rock', c1: 0x9a8f84, c2: 0x6a5e54 },
    ],
    storm: { fog: 0xc98a58, far: 260, dim: 0.55 },
    clouds: { top: 0xf0d2b4, under: 0xb07a58, k: 0.4, scale: 1.2, thr: 0.56 },      // thin dust wisps, high up
  },
  ice: {
    day: [0x000000, 0x06080e], sunset: [0x000000, 0x0a0a14], night: [0x000000, 0x020305], below: 0x0c1220,
    stars: 1.0, nebula: { c1: 0x2a3a7a, c2: 0x5a2a6a, k: 0.35 }, sun: [150, 22], sunCol: 0xf6f8ff, sunSize: 0.99996, halo: 0x6070a0,
    light: [0xeef3ff, 2.5], hemi: [0x40506e, 0x9ab8d8, 0.75], fog: [2600, 9000], fill: [0xd8b888, 0.5, [-22, 28]],
    bodies: [
      { at: [-22, 28], r: 0.44, type: 'gas', c1: 0xe0cfa8, c2: 0x9a6e4c, c3: 0x5f8f9a, atmo: 0xc0d8ff, ring: [1.35, 2.35, 0.85], ringTilt: [0.15, 1, -0.35], pole: [0.15, 1, -0.35] },
      { at: [40, 20], r: 0.025, type: 'rock', c1: 0xb8b0a4, c2: 0x6a645c },
    ],
  },
  lava: {
    day: [0x1a0604, 0x6e1e08], sunset: [0x14040a, 0x7a2208], night: [0x070103, 0x4a1004], below: 0x200604,
    stars: 0.35, nebula: null, sun: [150, 8], sunCol: 0xff8a50, sunSize: 0.9997, halo: 0xff5020,
    light: [0xff8050, 1.2], hemi: [0x7a2a14, 0xff6a28, 1.5], fog: [180, 2600], glowNight: true,   // lit from below by lava, day or night
    bodies: [{ at: [-25, 24], r: 0.05, type: 'rock', c1: 0x6a4a40, c2: 0x2a1a16, atmo: 0x000000 }],
    storm: { fog: 0x2a1a16, far: 240, dim: 0.5 },
    clouds: { top: 0x140a08, under: 0x2a120c, glow: 0xff4a12, k: 0.92, scale: 1.6, thr: 0.44 },   // ash lit red from below
  },
  crystal: {
    day: [0x2c1660, 0x5fc4bc], sunset: [0x1c0e44, 0xd0709a], night: [0x05030e, 0x18142c], below: 0x1c3038,
    stars: 0.06, nebula: { c1: 0x6a3aa8, c2: 0x2ab0b0, k: 0.12 }, sun: [35, 30], sunCol: 0xffe2a8, sunSize: 0.99985, halo: 0xffc0e0,
    sun2: [-30, 13], sun2Col: 0x6fd8ff, light: [0xffe0b4, 1.85], light2: [0x60d4ff, 0.95], hemi: [0xa888e0, 0x284a52, 0.95], fog: [300, 3200],
    bodies: [{ at: [8, 40], r: 0.07, type: 'gas', c1: 0xd8c0f0, c2: 0x9a78c8, c3: 0xb8a0e0, atmo: 0xe0c8ff }],
    storm: { fog: 0x4a6a78, far: 700, dim: 0.75 },
    clouds: { top: 0xf2e4ff, under: 0x9a86c8, k: 0.5, scale: 1.0, thr: 0.58 },
  },
  station: {
    day: [0x000000, 0x020308], sunset: [0x000000, 0x050510], night: [0x000000, 0x010204], below: 0x000000,
    stars: 1.0, nebula: { c1: 0x1a2a6a, c2: 0x4a1a4a, k: 0.25 }, sun: [62, 16], sunCol: 0xffffff, sunSize: 0.99995, halo: 0xbfd8ff,
    light: [0xfff8ee, 2.8], hemi: [0x5a6a8a, 0x3a6a9a, 1.3], fog: [3000, 9000],
    bodies: [{ at: [0, -61], r: 1.18, type: 'ocean', c1: 0x1a4a8a, c2: 0x6a7a4a, c3: 0xffffff, atmo: 0x6ab0ff, pole: [0.3, 0.2, 1] }],
    arc: { n: [0.2, 0.08, 0.97], w: 0.035 },
  },
  asteroid: {
    day: [0x000000, 0x020204], sunset: [0x000000, 0x040306], night: [0x000000, 0x010102], below: 0x000000,
    stars: 1.0, nebula: { c1: 0xc0307a, c2: 0x20a0b8, k: 1.3, n: [0.25, 0.45, -0.86] }, sun: [130, 30], sunCol: 0xf2f6ff, sunSize: 0.999985, halo: 0xa8c8ff,
    light: [0xf4f6ff, 2.8], hemi: [0x3a4050, 0x4a4440, 0.85], fog: [2600, 9000],
    bodies: [{ at: [25, 16], r: 0.03, type: 'gas', c1: 0xb8d0e0, c2: 0x6a90b0, c3: 0x8ab0c8, atmo: 0x90c0ff }],
  },
};

// opts.heading: the start straight's direction (degrees, atan2(tz, tx)); azimuths in SPACE_SKY are measured from
// it, so 0 is straight ahead from the grid and the big sky features can be placed in view.
export function createSpaceSky(scene, theme, opts = {}) {
  const cfg = SPACE_SKY[theme.space] || SPACE_SKY.asteroid;
  const HD = opts.heading || 0, ha = HD * Math.PI / 180;
  const at = (az, el) => dirAt(az + HD, el);
  const rv = (x, y, z) => V(x * Math.cos(ha) - z * Math.sin(ha), y, x * Math.sin(ha) + z * Math.cos(ha));
  const day = cfg.day.map(C), sunset = cfg.sunset.map(C), night = cfg.night.map(C);
  const B = cfg.bodies.slice(0, 4);
  const NB = 4;
  const lvl = quality().level, QL = lvl === 'low' ? 0 : lvl === 'medium' ? 1 : 2;
  const arr = (f, d) => Array.from({ length: NB }, (_, i) => (B[i] ? f(B[i]) : d()));
  const uniforms = {
    top: { value: day[0].clone() }, horizon: { value: day[1].clone() }, below: { value: C(cfg.below) },
    sunDir: { value: at(...cfg.sun) }, sunColor: { value: C(cfg.sunCol) }, sunSize: { value: cfg.sunSize }, halo: { value: C(cfg.halo) },
    sun2Dir: { value: cfg.sun2 ? at(...cfg.sun2) : V(0, -1, 0) }, sun2Color: { value: C(cfg.sun2Col || 0) }, sun2On: { value: cfg.sun2 ? 1 : 0 },
    stars: { value: cfg.stars }, time: { value: 0 }, overcast: { value: 0 }, starVis: { value: 1 },
    neb1: { value: C(cfg.nebula?.c1 ?? 0) }, nebN: { value: rv(...(cfg.nebula?.n || [0.35, 0.55, -0.76])) }, neb2: { value: C(cfg.nebula?.c2 ?? 0) }, nebK: { value: cfg.nebula?.k ?? 0 },
    nB: { value: B.length },
    bDir: { value: arr((b) => at(...b.at), () => V(0, 1, 0)) },
    bR: { value: arr((b) => b.r, () => 0.01) },
    bC1: { value: arr((b) => C(b.c1), () => C(0)) }, bC2: { value: arr((b) => C(b.c2), () => C(0)) }, bC3: { value: arr((b) => C(b.c3 ?? b.c1), () => C(0)) },
    bType: { value: arr((b) => ({ rock: 0, gas: 1, ocean: 2 })[b.type] ?? 0, () => 0) },
    bAtmo: { value: arr((b) => C(b.atmo ?? 0), () => C(0)) },
    bRing: { value: arr((b) => (b.ring ? new THREE.Vector4(b.ring[0], b.ring[1], b.ring[2], 1) : new THREE.Vector4()), () => new THREE.Vector4()) },
    bRingN: { value: arr((b) => rv(...(b.ringTilt || [0, 1, 0])), () => V(0, 1, 0)) },
    bPole: { value: arr((b) => rv(...(b.pole || [0.1, 1, 0.2])), () => V(0, 1, 0)) },
    arcN: { value: cfg.arc ? rv(...cfg.arc.n) : V(0, 1, 0) }, arcW: { value: cfg.arc ? cfg.arc.w : 0 },
    clTop: { value: C(cfg.clouds?.top ?? 0) }, clUnder: { value: C(cfg.clouds?.under ?? 0) }, clGlow: { value: C(cfg.clouds?.glow ?? 0).multiplyScalar(0.4) },
    clK: { value: cfg.clouds?.k ?? 0 }, clScale: { value: cfg.clouds?.scale ?? 1 }, clThr: { value: cfg.clouds?.thr ?? 0.5 },
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      #define NB ${NB}
      uniform vec3 top, horizon, below, sunDir, sunColor, halo, sun2Dir, sun2Color, neb1, neb2, arcN, nebN;
      uniform float sunSize, sun2On, stars, time, overcast, starVis, nebK, arcW;
      uniform vec3 clTop, clUnder, clGlow; uniform float clK, clScale, clThr;
      uniform int nB;
      uniform vec3 bDir[NB], bC1[NB], bC2[NB], bC3[NB], bAtmo[NB], bRingN[NB], bPole[NB];
      uniform float bR[NB], bType[NB];
      uniform vec4 bRing[NB];
      varying vec3 vDir;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p){ float f = 0.0, a = 0.5; for (int k = 0; k < 5; k++) { f += a * vn(p); p = p * 2.03 + 1.7; a *= 0.5; } return f; }
      void main(){
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col = mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.55));
        col = mix(col, below, (1.0 - smoothstep(-0.12, 0.0, h)));
        // nebula and stars: faint behind a lit atmosphere (starVis), hidden by the storm
        float sv = starVis * (1.0 - overcast);
        if (nebK > 0.0) {
          float n = fbm(dir * 2.2 + vec3(3.1, 0.0, 1.7));
          float m = fbm(dir * 5.0 + vec3(9.0, 2.0, 0.0));
          float band = exp(-pow(dot(dir, normalize(nebN)) / 0.42, 2.0));
          vec3 neb = neb1 * smoothstep(0.42, 0.8, n) * (0.6 + 0.8 * m) + neb2 * smoothstep(0.5, 0.85, m) * smoothstep(0.35, 0.7, n);
          ${QL ? `
          // domain-warped detail: bright, twisting filaments along the gas edges, a hot pale core where it is
          // densest, and dark dust lanes that cut across it (absorbing, not just less bright)
          vec3 wq = dir * 7.0 + vec3(n, m, n * m) * 2.4;
          float rid = 1.0 - abs(vn(wq) * 2.0 - 1.0);
          float fil = pow(rid, 6.0) * smoothstep(0.38, 0.62, n);
          neb += mix(neb1, neb2, smoothstep(0.35, 0.75, vn(wq * 0.5 + 4.0))) * fil * 1.3;
          neb += mix(neb1, vec3(1.0, 0.92, 0.85), 0.55) * smoothstep(0.66, 0.86, n) * smoothstep(0.5, 0.8, m) * 0.6;
          float dust = smoothstep(0.52, 0.7, fbm(dir * 9.0 + vec3(n * 3.0, 0.0, 1.0))) * smoothstep(0.4, 0.6, n);
          neb *= 1.0 - 0.75 * dust;` : ''}
          col += neb * nebK * band * 0.55 * sv;
          col -= vec3(0.03) * smoothstep(0.55, 0.75, m) * band * nebK * sv;   // dark dust lanes
        }
        if (stars > 0.0) {
          float hz = stars * sv * smoothstep(-0.02, 0.06, h);
          // the galaxy's plane: a broad band where faint stars crowd together, with a glow of unresolved ones
          vec3 G = normalize(vec3(-0.42, 0.62, 0.66));
          float gd = dot(dir, G), gal = exp(-gd * gd / 0.03);
          float clump = vn(dir * 9.0 + 2.0) * 0.6 + vn(dir * 23.0) * 0.4;
          col += vec3(0.42, 0.45, 0.58) * gal * (0.25 + 0.75 * clump) * 0.075 * hz * (1.0 - 0.6 * smoothstep(0.5, 0.7, vn(dir * 14.0 + 7.0)));
          // stars as round points jittered in their cells (not whole cells), a power law of brightness and a
          // spread of colours from red dwarfs to blue giants; the brightest get a small cross-shaped glint
          for (int L = 0; L < ${QL ? 3 : 2}; L++) {
            // L 0: dense faint stars; 1: the common ones; 2 (Medium/High): a few bright ones with a glow and glint
            float sc = L == 0 ? 900.0 : L == 1 ? 340.0 : 110.0;
            vec3 sp = dir * sc, cell = floor(sp);
            float s = hash(cell + float(L) * 31.0);
            float thr = L == 0 ? 0.988 - 0.04 * gal : L == 1 ? 0.986 : 0.9965;
            if (s > thr) {
              // bright stars sit near their cell's middle so the glow and glint never reach the cell's edge
              vec3 jit = vec3(hash(cell + 1.7), hash(cell + 4.1), hash(cell + 8.3)) * (L == 2 ? 0.16 : 0.5) + (L == 2 ? 0.42 : 0.25);
              vec3 dv = fract(sp) - jit;
              dv -= dir * dot(dv, dir);
              float dd = length(dv) * sc / 340.0;                              // in units of a common star's cell
              float mag = L == 0 ? 0.22 + 0.2 * hash(cell + 2.9) : L == 1 ? pow(hash(cell + 2.9), 5.0) * 2.0 + 0.35 : 1.6 + 2.2 * hash(cell + 2.9);
              float tw = 0.8 + 0.2 * sin(time * (1.5 + 3.0 * s) + s * 60.0);
              float tc = hash(cell + 5.5);
              vec3 tint = tc < 0.2 ? vec3(1.0, 0.72, 0.55) : tc < 0.55 ? vec3(1.0, 0.93, 0.82) : tc < 0.85 ? vec3(0.9, 0.95, 1.0) : vec3(0.7, 0.8, 1.0);
              // at least about a pixel across (a star smaller than a pixel would fall between pixel centres and
              // vanish), dimmed as it is widened so its total light stays the same
              float pix = length(fwidth(sp));
              float rad0 = min(0.34 * 340.0 / sc, 0.2), rad = max(rad0, 0.8 * pix);
              col += tint * smoothstep(rad, 0.0, length(dv)) * min(1.0, pow(rad0 / rad, 1.5)) * mag * tw * hz;
              if (L == 2) {
                vec3 ux = normalize(cross(dir, vec3(0.0, 1.0, 0.0))), uy = cross(ux, dir);
                vec2 q2 = vec2(dot(dv, ux), dot(dv, uy)) * sc / 340.0;
                float glint = exp(-abs(q2.x) * 14.0) * exp(-abs(q2.y) * 2.6) + exp(-abs(q2.y) * 14.0) * exp(-abs(q2.x) * 2.6);
                float win = smoothstep(0.4, 0.2, length(dv));                  // fades out well inside the cell
                col += tint * (glint * 0.16 + exp(-dd * 4.0) * 0.1) * mag * tw * hz * win;
              }
            }
          }
        }
        // suns: small hot discs, a glow, and a wide halo in the halo colour (blue on the red planet)
        float d = dot(dir, normalize(sunDir));
        float vis = 1.0 - 0.9 * overcast;
        col += sunColor * smoothstep(sunSize, sunSize + (1.0 - sunSize) * 0.35, d) * 3.0 * vis;
        col += sunColor * pow(max(d, 0.0), 260.0) * 0.6 * vis;
        col += halo * pow(max(d, 0.0), 14.0) * 0.22 * vis;
        if (sun2On > 0.5) {
          float d2 = dot(dir, normalize(sun2Dir));
          col += sun2Color * smoothstep(0.99975, 0.9999, d2) * 2.6 * vis;
          col += sun2Color * pow(max(d2, 0.0), 120.0) * 0.5 * vis + sun2Color * pow(max(d2, 0.0), 10.0) * 0.12 * vis;
        }
        // ring habitat: the rest of the ring arching across the sky
        if (arcW > 0.0) {
          float a = dot(dir, normalize(arcN));
          float band = (1.0 - smoothstep(arcW * 0.6, arcW, abs(a))) * smoothstep(-0.03, 0.02, h);
          vec3 u = normalize(cross(arcN, vec3(0.0, 1.0, 0.0))), w = cross(arcN, u);
          float ang = atan(dot(dir, w), dot(dir, u));
          float seg = smoothstep(0.0, 0.004, abs(fract(ang * 18.0) - 0.5) - 0.47);
          float side = smoothstep(0.0, arcW * 0.25, arcW - abs(a));
          vec3 hull = mix(vec3(0.16, 0.17, 0.2), vec3(0.55, 0.57, 0.62), max(dot(normalize(sunDir), vec3(0.0, 1.0, 0.0)), 0.0) * 0.6 + 0.3);
          hull *= 0.6 + 0.4 * seg;
          hull += vec3(0.4, 0.75, 1.0) * step(0.985, hash(floor(vec3(ang * 300.0, a * 900.0, 1.0)))) * side * 0.8;   // windows
          col = mix(col, hull, band);
        }
        // bodies: ray-sphere against each, lit by the sun
        for (int i = 0; i < NB; i++) {
          if (i >= nB) break;
          vec3 Cb = normalize(bDir[i]);
          float Rb = sin(bR[i]);
          float b = dot(dir, Cb);
          float disc = b * b - (1.0 - Rb * Rb);
          bool hit = disc > 0.0 && b > 0.0;
          float tS = hit ? b - sqrt(disc) : 1e9;
          vec3 L = normalize(sunDir);
          if (hit) {
            vec3 N = (dir * tS - Cb) / Rb;
            float lit = dot(N, L);
            vec3 pole = normalize(bPole[i]);
            vec3 sc;
            if (bType[i] < 0.5) {                      // rock: mottled with craters
              float n = vn(N * 6.0) * 0.6 + vn(N * 17.0) * 0.4;
              sc = mix(bC2[i], bC1[i], n);
              float cr = vn(N * 26.0);
              sc *= 0.8 + 0.35 * smoothstep(0.62, 0.7, cr) - 0.25 * smoothstep(0.7, 0.8, cr);
            } else if (bType[i] < 1.5) {               // gas giant: bands with turbulence and a storm
              float lat = dot(N, pole);
              float tq = fbm(N * 4.0 + vec3(time * 0.002, 0.0, 0.0));
              float bands = sin(lat * 22.0 + tq * 3.5) * 0.5 + 0.5;
              float fine = sin(lat * 61.0 + tq * 6.0) * 0.5 + 0.5;
              sc = mix(bC1[i], bC2[i], bands);
              sc = mix(sc, bC3[i], smoothstep(0.6, 0.95, fine) * 0.35);
              vec3 sd = normalize(pole * -0.3 + normalize(cross(pole, Cb)) * 0.95);
              sc = mix(sc, bC2[i] * 1.2 + vec3(0.15, 0.05, 0.0), smoothstep(0.985, 0.995, dot(N, sd)) * 0.8);
            } else {                                   // ocean planet: seas, land, cloud bands
              float land = smoothstep(0.52, 0.56, fbm(N * 2.6));
              sc = mix(bC1[i], bC2[i], land);
              float cl = fbm(N * 5.0 + vec3(time * 0.004, 0.0, 0.0));
              sc = mix(sc, bC3[i], smoothstep(0.5, 0.72, cl) * 0.85);
            }
            float shade = smoothstep(-0.06, 0.28, lit) * (0.35 + 0.65 * max(lit, 0.0)) + 0.025;
            vec3 pc = sc * shade;
            float rim = pow(1.0 - max(dot(N, -dir), 0.0), 3.0);
            pc += bAtmo[i] * rim * smoothstep(-0.25, 0.3, lit) * 0.9;
            col = mix(col, pc, smoothstep(0.0, 0.004, disc));
          } else if (dot(bAtmo[i], vec3(1.0)) > 0.0 && b > 0.0) {
            // atmosphere glow just outside the limb, on the sunward side
            float sa = sqrt(max(0.0, 1.0 - b * b));
            float e = (sa - Rb) / Rb;
            vec3 toward = normalize(dir - Cb * b);
            float sunward = smoothstep(-0.4, 0.6, dot(toward, L));
            col += bAtmo[i] * exp(-max(e, 0.0) * 28.0) * 0.6 * sunward;
          }
          if (bRing[i].w > 0.5) {
            vec3 Pn = normalize(bRingN[i]);
            float dn = dot(dir, Pn);
            if (abs(dn) > 1e-4) {
              float tR = dot(Cb, Pn) / dn;
              if (tR > 0.0 && tR < tS) {
                vec3 rp = dir * tR - Cb;
                float rho = length(rp) / Rb;
                if (rho > bRing[i].x && rho < bRing[i].y) {
                  float u = (rho - bRing[i].x) / (bRing[i].y - bRing[i].x);
                  float rb = 0.55 + 0.45 * sin(u * 70.0) * sin(u * 23.0 + 1.0);
                  float gap = (1.0 - smoothstep(0.0, 0.02, abs(u - 0.62))) ;
                  float a = bRing[i].z * rb * (1.0 - gap) * smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.9, 1.0, u));
                  float along = dot(rp, L);
                  float shadow = along < 0.0 && length(rp - L * along) < Rb ? 0.12 : 1.0;
                  vec3 rc = mix(bC1[i], vec3(0.9, 0.88, 0.82), 0.4) * (0.45 + 0.55 * abs(dot(Pn, L))) * shadow;
                  col = mix(col, rc, clamp(a, 0.0, 1.0));
                }
              }
            }
          }
        }
        // cloud deck (worlds with air): a layer of dust wisps, crystal haze or volcanic ash on a plane above the
        // circuit, crowding toward the horizon; sunlit on top, and on the lava world lit red from underneath
        if (clK > 0.0 && h > 0.0) {
          vec2 p = dir.xz / (h + 0.06) * clScale + vec2(time * 0.004, time * 0.0015);
          float d = fbm(vec3(p, 1.3));
          float c = smoothstep(clThr, clThr + 0.2, d);
          if (c > 0.002) {
            float dS = fbm(vec3(p + normalize(sunDir.xz + 1e-5) * 0.25, 1.3));
            float lit = clamp(0.5 + (d - dS) * 4.0, 0.0, 1.0);
            vec3 cc = mix(clUnder, clTop, lit * (1.0 - 0.5 * smoothstep(clThr + 0.1, clThr + 0.35, d)));
            cc += clGlow * (0.35 + 0.65 * exp(-h * 5.0)) * (0.6 + 0.4 * smoothstep(clThr + 0.25, clThr, d)) * (0.85 + 0.15 * sin(time * 0.5 + d * 20.0));
            cc = mix(cc, horizon, exp(-h * 10.0) * 0.6);
            col = mix(col, cc, c * clK * smoothstep(0.0, 0.05, h) * (1.0 - 0.5 * overcast));
          }
        }
        gl_FragColor = vec4(col, 0.0);
      }`,
  }));
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  scene.add(dome);

  const hemi = new THREE.HemisphereLight(cfg.hemi[0], cfg.hemi[1], cfg.hemi[2]);
  const sun = new THREE.DirectionalLight(cfg.light[0], cfg.light[1]);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun, sun.target);
  // a second sun (crystal world) or the glow of a giant planet (ice moon): a fill light, no shadows
  let fill = null;
  if (cfg.light2 || cfg.fill) {
    const [col, k] = cfg.light2 || cfg.fill;
    fill = new THREE.DirectionalLight(col, k);
    fill.userData.dir = cfg.light2 ? at(...cfg.sun2) : at(...cfg.fill[2]);
    scene.add(fill, fill.target);
  }
  scene.fog = new THREE.Fog(day[1].getHex(), cfg.fog[0], cfg.fog[1]);

  const state = { t: 0, night: 0, overcast: 0, sunOffset: new THREE.Vector3() };
  SKY_SHARED.theme = theme;

  const envUniforms = { top: uniforms.top, horizon: uniforms.horizon, sunDir: uniforms.sunDir, sunColor: uniforms.sunColor,
    ground: { value: C(theme.ground || '#555555').lerp(C(0x55585c), 0.5) }, sunBoost: { value: 10 } };
  let envScene = null, envRT = null, envKey = null, envRenderer = null, envIntensity = 0.8;
  const { ENV, pmremFor, applyEnvAll } = SKY_ENV;

  const sunBase = at(...cfg.sun);
  function setTime(t) {
    state.t = t;
    const k = state.overcast;
    const kSun = smooth(0, 0.5, t), kNight = smooth(0.5, 1, t);
    state.night = smooth(0.55, 0.9, t);
    SKY_SHARED.uNight.value = state.night; SKY_SHARED.uOvercast.value = k;
    const topC = day[0].clone().lerp(sunset[0], kSun).lerp(night[0], kNight);
    const horC = day[1].clone().lerp(sunset[1], kSun).lerp(night[1], kNight);
    if (k > 0 && cfg.storm) {
      const sf = C(cfg.storm.fog);
      topC.lerp(sf.clone().multiplyScalar(0.7), k * 0.85); horC.lerp(sf, k * 0.9);
    }
    uniforms.top.value.copy(topC); uniforms.horizon.value.copy(horC);
    uniforms.overcast.value = cfg.storm ? k : 0;
    // the sun sinks toward the horizon through the day and sets at night
    const el = cfg.glowNight ? Math.max(6, cfg.sun[1] - 4 * kNight) : cfg.sun[1] * (1 - 0.85 * kSun) - 14 * kNight;
    const dir = at(cfg.sun[0], el);
    uniforms.sunDir.value.copy(dir);
    const lum = topC.r * 0.2 + horC.r * 0.3 + horC.g * 0.4 + horC.b * 0.1;
    uniforms.starVis.value = Math.max(0.05, 1 - lum * 2.2);
    const dimS = cfg.storm ? 1 - (1 - cfg.storm.dim) * k : 1;
    const up = smooth(-0.05, 0.12, dir.y);
    sun.color.set(cfg.light[0]).lerp(C(0xffa070), kSun * 0.35 * (cfg.stars < 0.5 ? 1 : 0.3));
    sun.intensity = cfg.light[1] * lerp(1, 0.6, kSun) * up * dimS;
    hemi.intensity = cfg.hemi[2] * lerp(1, cfg.glowNight ? 0.85 : 0.55, kNight) * (0.75 + 0.25 * dimS);
    if (fill) fill.intensity = (cfg.light2 || cfg.fill)[1] * (1 - 0.5 * kNight) * dimS;
    state.sunOffset.copy(dir.y > 0.02 ? dir.clone().multiplyScalar(180) : new THREE.Vector3(10, 120, 6));
    if (dir.y <= 0.02) { sun.intensity = cfg.light[1] * 0.12; sun.color.set(0xb8c8ff); }
    envUniforms.sunBoost.value = 10 * up * dimS;
    envIntensity = lerp(0.85, 0.45, kNight) * (0.6 + 0.4 * dimS);
    if (envRT && ENV.tex === envRT.texture && Math.abs(ENV.intensity - envIntensity) > 0.004) { ENV.intensity = envIntensity; applyEnvAll(); }
    displayToLinearColor(scene.fog.color, horC);        // fog is a lit (linear) colour, as in sky.js
    // shared values the far terrain, rain and landmarks read (sky.js SKY_SHARED): no clouds, no cloud shadows
    SKY_SHARED.uSunDir.value.copy(dir); SKY_SHARED.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity / 2.5);
    SKY_SHARED.uZenith.value.copy(topC); SKY_SHARED.uHorizon.value.copy(horC); displayToLinearColor(SKY_SHARED.uZenithLin.value, topC);
    SKY_SHARED.uCover.value = 0; SKY_SHARED.uDusk.value = 0;
    state.hemiBase = hemi.intensity;
    scene.background = horC.clone();
    const storm = cfg.storm ? k : 0;
    scene.fog.near = lerp(cfg.fog[0], 20, storm);
    scene.fog.far = lerp(cfg.fog[1], cfg.storm ? cfg.storm.far : cfg.fog[1], storm);
    void sunBase;
  }
  function setOvercast(k) {
    k = Math.max(0, Math.min(1, +k || 0));
    if (Math.abs(k - state.overcast) < 0.005) return;
    state.overcast = k;
    setTime(state.t);
  }
  let clock = 0;
  function update(dt, focus) {
    clock += dt;
    uniforms.time.value = clock;
    SKY_SHARED.uTime.value = clock;
    SKY_SHARED.uNight.value = state.night; SKY_SHARED.uOvercast.value = state.overcast;
    dome.position.set(focus.x, 0, focus.z);
    sun.position.set(focus.x + state.sunOffset.x, state.sunOffset.y, focus.z + state.sunOffset.z);
    sun.target.position.set(focus.x, 0, focus.z);
    if (fill) { const d = fill.userData.dir; fill.position.set(focus.x + d.x * 100, d.y * 100, focus.z + d.z * 100); fill.target.position.set(focus.x, 0, focus.z); }
  }
  function makeEnvScene() {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: envUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top, horizon, sunColor, sunDir, ground; uniform float sunBoost; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 col = mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55)) + vec3(0.03, 0.035, 0.045);
          col = mix(col, ground * 0.5, (1.0 - smoothstep(-0.08, 0.0, h)));
          float s = dot(d, normalize(sunDir));
          col += sunColor * smoothstep(0.985, 0.998, s) * sunBoost + sunColor * pow(max(s,0.0), 24.0) * 0.6;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })));
    return s;
  }
  function buildEnv(renderer, force = false) {
    if (!renderer) return false;
    const key = Math.round(state.t * 40) + 1000 * Math.round(state.overcast * 12);
    if (!force && key === envKey && renderer === envRenderer && envRT && ENV.tex === envRT.texture) return false;
    if (ENV.owner && ENV.owner !== dispose) ENV.owner();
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
  const api = { setTime, setOvercast, update, state, sun, hemi, fill, clouds: [], buildEnv, disposeEnv: dispose, uniforms, config: cfg,
    get envMap() { return envRT ? envRT.texture : null; }, get envIntensity() { return envIntensity; } };
  SKY_SHARED.sky = api;
  setTime(0.1);
  return api;
}
