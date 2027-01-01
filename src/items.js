// Arcade mode: supply drones that hand out weapons and gadgets, projectiles, dropped hazards and
// track hazards (cone / tyre-stack chicanes, oil patches, boost pads). Pure game logic plus three.js
// meshes; no DOM, so it runs in Node tests too.
//
// Physics hooks are injected (opts.spinOut, opts.hop) so this module never imports physics.js.
// Timers live on c.fx (seconds; physics counts them down): spin, slick, nitro, boost, emp, shield,
// and (ARCADE BOOST) surge, bog, overdrive. Arcade also sets c.vK (top-speed multiplier), c.vCap (the
// ceiling every boost together may reach) and c.surgeA (surge push, m/s^2); physics reads them.
//
// ARCADE BOOST: Charge Cells (small amber cells in lines and arcs along the track: ammo + a little top
// speed each, partly lost when hit), the Slide Charge (hold a slide through a corner, two tiers shown by
// the spark colour at the rear wheels, a surge on release), the Launch Boost (throttle after the fifth
// light, not before), and three more item outcomes: Nitro Pack (three nitro charges), Overdrive (a few
// seconds untouchable, faster, barging rivals aside) and Ammo Crate. Item odds follow race position.
import * as THREE from '../vendor/three.module.js';
import { locate } from './track.js';
import { detail } from './quality.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrapS = (T, s) => ((s % T.L) + T.L) % T.L;
// Signed distance along the lap from a to b, in (-L/2, L/2].
const dS = (T, a, b) => { let d = wrapS(T, b - a); if (d > T.L / 2) d -= T.L; return d; };
const fxOf = (c) => c.fx || (c.fx = {});

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Point on the track at arc length s and lateral offset lat (+ = driver's right), interpolated.
function posAtS(T, s, lat) {
  const f = wrapS(T, s) / T.ds;
  const i = Math.floor(f) % T.n, j = (i + 1) % T.n, t = f - Math.floor(f);
  const nx = T.nx[i] + (T.nx[j] - T.nx[i]) * t, nz = T.nz[i] + (T.nz[j] - T.nz[i]) * t;
  return {
    x: T.px[i] + (T.px[j] - T.px[i]) * t + nx * lat,
    z: T.pz[i] + (T.pz[j] - T.pz[i]) * t + nz * lat,
    ang: Math.atan2(T.tz[i] + (T.tz[j] - T.tz[i]) * t, T.tx[i] + (T.tx[j] - T.tx[i]) * t),
    i,
  };
}
const idxAtS = (T, s) => Math.floor(wrapS(T, s) / T.ds) % T.n;

// Distance from point (px, pz) to segment (ax, az)-(bx, bz).
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
// Closest distance from a car body (two circles on its axis, like collideCars) to a segment.
function carSegDist(c, ax, az, bx, bz) {
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  return Math.min(segDist(c.x + ch * 1.45, c.z + sh * 1.45, ax, az, bx, bz),
    segDist(c.x - ch * 1.45, c.z - sh * 1.45, ax, az, bx, bz));
}
const carPointDist = (c, x, z) => carSegDist(c, x, z, x, z);

export const HIT_R = 1.6;
const PICKUP_R = 2.0;
const START_CLEAR = 80;

const ITEMS = {
  cannon: { name: 'Pulse Cannon', icon: '⚡', color: '#ffd23f', shots: 3 },
  seeker: { name: 'Seeker', icon: '➹', color: '#ff5a36', shots: 1 },
  oil: { name: 'Oil Slick', icon: '◉', color: '#7a5cff', shots: 1 },
  mine: { name: 'Spike Mine', icon: '✸', color: '#ff2e4d', shots: 1 },
  nitro: { name: 'Nitro', icon: '»', color: '#33e1ff', shots: 1 },
  shield: { name: 'Shield', icon: '⬡', color: '#4dffb8', shots: 1 },
  emp: { name: 'EMP', icon: 'ϟ', color: '#5b8cff', shots: 1 },
  // ARCADE BOOST
  nitro3: { name: 'Nitro Pack', icon: '⋙', color: '#33e1ff', shots: 3 },
  overdrive: { name: 'Overdrive', icon: '⇮', color: '#ffb21f', shots: 1 },
  ammo: { name: 'Ammo Crate', icon: '▦', color: '#ffe9a8', shots: 1 },
};
// Built-in twin guns: every car carries them, with a magazine that refills each time it starts a lap.
export const GUN = { name: 'Twin Guns', icon: '⁞', color: '#ffe9a8', ammo: 20, rof: 0.09, speed: 260, life: 0.55,
  max: 30,        // ARCADE BOOST: Charge Cells and the Ammo Crate top the magazine up past 20, to this
  safe: 4,        // seconds after the start before anyone may fire (no grid massacre)
  knock: 6,       // hits in quick succession (each fades in ~0.5 s) that spin a car
  spread: 0.014 }; // aim wobble, radians
// Pick weights [leader, middle, back of the pack]; interpolated by race position (0 = leader, 1 = last).
// The leader draws defensive items (Shield, Oil, Mine); the back of the field draws the catch-up ones
// (Seeker, EMP, Nitro Pack, Overdrive).
export const WEIGHTS = {
  cannon: [3, 2.3, 1.6], seeker: [0.3, 1.65, 3], oil: [3, 1.85, 0.7], mine: [3, 1.85, 0.7],
  nitro: [0.5, 1.75, 2], shield: [3, 1.9, 0.8], emp: [0.2, 1.3, 2.4],
  nitro3: [0, 0.5, 2], overdrive: [0, 0.15, 1.6], ammo: [1.2, 1.2, 0.6],
};
export function itemWeights(f) {
  const w = {};
  const u = clamp(f, 0, 1) * 2, k = Math.min(1, Math.floor(u)), t = u - k;
  for (const id in WEIGHTS) { const a = WEIGHTS[id]; w[id] = a[k] + (a[k + 1] - a[k]) * t; }
  return w;
}

// ARCADE BOOST: Charge Cells. Each cell: +ammo (up to GUN.max) and +vPer top speed, up to max cells;
// an item hit costs `lose` cells. They come back `respawn` s after someone takes them.
export const CELL = { name: 'Charge Cells', icon: '◆', color: '#ffb21f', max: 10, ammo: 1, vPer: 0.0035, lose: 3, respawn: 10, r: 1.5 };
// ARCADE BOOST: how boosts stack. vCap: most the top-speed multiplier may add (cells + surge + Overdrive);
// cap: the speed ceiling over the vehicle's own flat-out speed that nitro, pads and surges together may reach.
export const BOOST = {
  vCap: 0.14, cap: 0.2,
  // slide charge: x = rear slip / peak slip; charge rate 0 at x = on, 1/s at x = full (up to 1.6/s)
  slide: { on: 0.5, full: 0.9, tiers: [0.7, 1.6], dur: [0.55, 1.05], accel: [4.5, 6.5], vk: [0.03, 0.05], minV: 14, release: 0.18,
    ai: 0.85, aiOn: 0.68, aiRest: 7 },   // rivals: a later start (they corner near the limit all the time), 0.85 x skill, 7 s between boosts
  launch: { dur: 1.0, accel: 4.5, vk: 0.04, bog: 0.8 },
  overdrive: { t: 6, vk: 0.07, surge: 1.2, accel: 5, knock: 3.6 },
  nitro3: 1.6,   // seconds of nitro per charge
};
// Flat-out speed of a vehicle spec (engine = drag + rolling), capped by a limiter. Cached per spec.
const _tops = new WeakMap();
export function naturalTop(S) {
  if (!S || !S.ENG0) return 90;
  let v = _tops.get(S);
  if (v) return v;
  v = 0;
  while (v < 200 && S.ENG0 * Math.max(0, 1 - (S.ENGK * v) / S.VTOP) > S.DRAG * v * v + (S.ROLL || 0)) v += 0.05;
  if (S.LIMIT) v = Math.min(v, S.LIMIT);
  _tops.set(S, v);
  return v;
}
// Launch Boost grade for a start. pressT: when the throttle went down and stayed down (NaN if not held at
// the green light); litT: when the last red light came on. 'boost' = pressed after the fifth light,
// 'bog' = held since before it, null = not on the throttle at the green.
export function launchGrade(pressT, litT) {
  if (!Number.isFinite(pressT)) return null;
  return pressT >= litT ? 'boost' : 'bog';
}

const col = (h) => new THREE.Color(h);
const newStats = () => ({ pickups: 0, uses: {}, hits: {}, blocked: 0, hazardHits: 0, boosts: 0, shots: 0, gunHits: 0, reloads: 0,
  cells: 0, cellsLost: 0, slide: [0, 0, 0], launch: { boost: 0, bog: 0 }, knocks: 0, capped: 0 });
const C_SLIDE1 = col(0x2affd5), C_SLIDE2 = col(0xff3fd2), C_CELL = col(0xffc23a), C_OD = col(0xffb21f);
const C_BOLT = col(0xffe066), C_BOLT2 = col(0xfff6c8), C_SEEK = col(0xff7a3c), C_SMOKE = col(0x9a9ea4),
  C_DARK = col(0x1a1420), C_EMP = col(0x6fa0ff), C_SHIELD = col(0x6dffc8), C_FIRE = col(0xff9a2e);

// ---- default physics stand-ins, used only if no spinOut / hop is injected ----
function fallbackSpinOut(c, k) {
  k = clamp(k, 0, 1);
  c.yawRate = (c.yawRate || 0) + (c.pullDir || 1) * (2 + 4 * k);
  c.v *= 1 - 0.35 * k;
  fxOf(c).spin = Math.max(fxOf(c).spin || 0, 0.6 + k);
}
function fallbackHop(c, k) {
  c.air = Math.max(c.air || 0, 0.5 * k + 0.2);
  c.airY = Math.max(c.airY || 0, 0.8 * k);
  c.v *= 1 - 0.15 * k;
}

export class Arcade {
  static ITEMS = ITEMS;
  static GUN = GUN;

  constructor(scene, T, opts = {}) {
    this.scene = scene; this.T = T;
    this.spinOut = typeof opts.spinOut === 'function' ? opts.spinOut : fallbackSpinOut;
    this.hop = typeof opts.hop === 'function' ? opts.hop : fallbackHop;
    this.fx = opts.effects || null;
    this.onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : () => {};
    this.tickFx = !!opts.tickFx;            // count c.fx timers down here (only if physics doesn't)
    if (typeof opts.vrng === 'function') this.vrng = opts.vrng;   // injectable for deterministic tests; live play uses Math.random
    this.seed = (opts.seed ?? Math.round(T.L * 7.31 + T.n)) >>> 0;
    this.group = new THREE.Group();
    this.group.name = 'arcade';
    scene.add(this.group);
    this.t = 0; this.raceT = 0;
    this.stats = newStats();
    this._geos = []; this._mats = [];
    this._place();
    this._buildMeshes();
    this.projectiles = [];
    this.dropped = [];
    this.rings = [];
  }

  // =====================================================================================
  // placement (deterministic per circuit)
  // =====================================================================================
  _place() {
    const T = this.T, rng = mulberry32(this.seed);
    const claimed = [];                       // [sLo, sHi] intervals already used
    const startOk = (s) => s >= START_CLEAR && s <= T.L - START_CLEAR;
    const free = (lo, hi, gap) => startOk(lo) && startOk(hi) && lo < hi &&
      claimed.every(([a, b]) => hi + gap < a || lo - gap > b);
    const maxCurv = (i, back, ahead) => {
      let m = 0;
      for (let k = -Math.round(back / T.ds); k <= Math.round(ahead / T.ds); k++) m = Math.max(m, Math.abs(T.curvS[(i + k + T.n) % T.n]));
      return m;
    };
    // Find a straight spot near s0 (searching outwards) with room [s - back, s + ahead].
    const findStraight = (s0, back, ahead, gap) => {
      for (const thr of [0.0012, 0.002, 0.003, 0.0045]) {
        for (let d = 0; d < T.L / 2; d += T.ds * 2) {
          for (const sg of [1, -1]) {
            const s = wrapS(T, s0 + sg * d);
            if (!free(s - back, s + ahead, gap)) continue;
            if (maxCurv(idxAtS(T, s), back, ahead) < thr) return s;
          }
        }
      }
      return -1;
    };
    const claim = (lo, hi) => claimed.push([lo, hi]);
    // space circuits: nothing on a crest (take-off to landing) or on polished ice
    for (const c of T.crests || []) claim(c.s - 40, c.s + 160);
    if (T.mu) {
      let i0 = -1;
      for (let i = 0; i <= T.n; i++) {
        const ice = i < T.n && T.mu[i] < 0.9;
        if (ice && i0 < 0) i0 = i;
        if (!ice && i0 >= 0) { claim(T.s[i0] - 20, T.s[i - 1] + 20); i0 = -1; }
      }
    }
    const latOk = (i, lat, r = 0) => Math.abs(lat) + r < T.hw - 1 &&
      (Math.abs(T.curvS[i]) < 0.003 || Math.abs(lat - T.line[i]) > 3 + r);

    // --- supply drones: rows of 4, 3-4 rows per lap, irregular spacing ---
    this.pickups = [];
    const rows = T.L > 3600 ? 4 : 3;
    const phase = rng();
    for (let r = 0; r < rows; r++) {
      const s0 = T.L * ((r + 0.15 + phase * 0.5 + (rng() - 0.5) * 0.35) / rows);
      const s = findStraight(s0, 25, 35, 30);
      if (s < 0) continue;
      claim(s - 6, s + 6);
      const span = T.hw - 1.6;
      for (let k = 0; k < 4; k++) {
        const lat = (k - 1.5) / 1.5 * span * 0.8;
        const sk = s + (k % 2 ? 1.6 : -1.6);        // staggered across the row
        const p = posAtS(T, sk, lat);
        this.pickups.push({ x: p.x, z: p.z, s: wrapS(T, sk), lat, active: true, respawn: 0, phase: rng() * 6.28 });
      }
    }

    // --- cone / tyre-stack chicanes on straights, partly blocking one side ---
    this.props = [];                            // individual knockable objects
    this.clusters = [];
    const nClusters = 2 + (rng() < 0.5 ? 1 : 0);
    for (let k = 0; k < nClusters; k++) {
      const s0 = T.L * ((k + 0.55 + (rng() - 0.5) * 0.4) / nClusters);
      const s = findStraight(s0, 50, 30, 40);
      if (s < 0) continue;
      const side = rng() < 0.5 ? -1 : 1;
      const tyres = rng() < 0.45;
      const r = tyres ? 0.55 : 0.32;
      const block = Math.min(T.hw * 0.75, 3.4 + rng() * 1.6);   // metres of width closed off
      const outer = side * (T.hw - 1.0 - r - 0.05);
      const objs = [];
      const count = tyres ? 4 : 6;
      for (let q = 0; q < count; q++) {
        const u = q / (count - 1);
        // taper: from the edge inward across ~10 m of track
        const lat = outer - side * block * u;
        const sk = s - 5 + u * 10;
        const i = idxAtS(T, sk);
        if (!latOk(i, lat)) continue;
        const p = posAtS(T, sk, lat);
        const o = { kind: tyres ? 'tyres' : 'cone', r, hx: p.x, hz: p.z, s: wrapS(T, sk), lat, ang: p.ang,
          state: 'up', x: p.x, y: 0, z: p.z, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, wx: 0, wz: 0, knockT: 0, knockLap: 0, inst: -1 };
        objs.push(o); this.props.push(o);
      }
      claim(s - 8, s + 8);
      this.clusters.push({ s, side, objs });
    }

    // --- oil patches just before corners ---
    this.oils = [];
    const apexes = [];
    for (let i = 0; i < T.n; i++) {
      const a = Math.abs(T.curvS[i]);
      if (a < 0.003) continue;
      if (a >= Math.abs(T.curvS[(i + 1) % T.n]) && a >= Math.abs(T.curvS[(i - 1 + T.n) % T.n])) {
        if (!apexes.length || T.s[i] - T.s[apexes[apexes.length - 1]] > 80) apexes.push(i);
      }
    }
    for (let k = apexes.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [apexes[k], apexes[j]] = [apexes[j], apexes[k]]; }
    for (const ap of apexes) {
      if (this.oils.length >= 2) break;
      let e = ap, guard = 0;
      const entry = Math.min(0.0025, Math.abs(T.curvS[ap]) * 0.4);
      while (Math.abs(T.curvS[e]) > entry && guard++ < 200) e = (e - 1 + T.n) % T.n;
      const s = wrapS(T, T.s[e] - 6 - rng() * 18);
      if (!free(s - 4, s + 4, 25)) continue;
      const i = idxAtS(T, s);
      const lat = clamp(T.line[i] + (rng() - 0.5) * 4, -(T.hw - 3.4), T.hw - 3.4);
      if (!latOk(i, lat)) continue;
      const p = posAtS(T, s, lat);
      claim(s - 4, s + 4);
      this.oils.push({ kind: 'oil', x: p.x, z: p.z, s, lat, r: 2.3, ang: p.ang, track: true });
    }

    // --- boost pads: chevron strips on straights ---
    this.pads = [];
    const nPads = 4 + Math.floor(rng() * 3);
    for (let k = 0; k < nPads * 4 && this.pads.length < nPads; k++) {
      const s0 = T.L * ((k + 0.3 + (rng() - 0.5) * 0.5) / nPads);
      const s = findStraight(s0, 20, k < nPads ? 60 : 30, k < nPads ? 25 : 15);
      if (s < 0) continue;
      const i = idxAtS(T, s);
      const lat = clamp(T.line[i] + (rng() - 0.5) * 2 * (T.hw - 3), -(T.hw - 2.6), T.hw - 2.6);
      if (!latOk(i, lat)) continue;
      const p = posAtS(T, s, lat);
      claim(s - 4, s + 4);
      this.pads.push({ x: p.x, z: p.z, s, lat, ang: p.ang, len: 6, halfW: 1.6 });
    }

    this._placeCells(rng, apexes, free, latOk);
  }

  // ARCADE BOOST: Charge Cells. Lines of five on the racing line down the straights, arcs over the inside
  // kerb through corners (the greedy line), and short runs brushing past the oil and the cone chicanes.
  _placeCells(rng, apexes, free, latOk) {
    const T = this.T, cells = (this.cells = []);
    const lim = T.hw - 1.2;
    const near = (x, z, r) => this.pickups.some((p) => Math.hypot(p.x - x, p.z - z) < r) ||
      this.pads.some((p) => Math.hypot(p.x - x, p.z - z) < r + 3) ||
      this.oils.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.9) ||
      this.props.some((o) => Math.hypot(o.hx - x, o.hz - z) < o.r + 1.4);
    const add = (s, lat, kind) => {
      s = wrapS(T, s);
      if (s < 60 || s > T.L - 30) return false;
      lat = clamp(lat, -lim, lim);
      const p = posAtS(T, s, lat);
      if (near(p.x, p.z, 3) || cells.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 2.2)) return false;
      cells.push({ x: p.x, z: p.z, s, lat, kind, active: true, respawn: 0, phase: rng() * 6.28 });
      return true;
    };
    // lines on the racing line (the drivers' own lanes wander ~1 m either side of it)
    const nLines = T.L > 3600 ? 6 : 5;
    for (let k = 0; k < nLines; k++) {
      const s0 = T.L * ((k + 0.35 + (rng() - 0.5) * 0.4) / nLines);
      const lane = (rng() - 0.5) * 1.6;
      for (let q = 0; q < 5; q++) { const sq = s0 + q * 5; add(sq, T.line[idxAtS(T, sq)] + lane, 'line'); }
    }
    // arcs over the inside of corners, tighter than the racing line: quicker if you dare
    const tight = apexes.filter((i) => Math.abs(T.curvS[i]) > 0.006).slice(0, T.L > 3600 ? 4 : 3);
    for (const ap of tight) {
      const inSide = Math.sign(T.line[ap]) || (rng() < 0.5 ? -1 : 1);
      for (let q = -2; q <= 2; q++) {
        const sq = T.s[ap] + q * 6, i = idxAtS(T, sq);
        add(sq, inSide * (T.hw - 1.4) * (1 - 0.15 * Math.abs(q)) + T.line[i] * 0.15 * Math.abs(q), 'arc');
      }
    }
    // brushing past hazards: beside each oil patch, and through the gap at the tip of each chicane
    for (const o of this.oils) {
      const side = o.lat > 0 ? -1 : 1;
      for (let q = -1; q <= 1; q++) add(o.s + q * 4, o.lat + side * (o.r + 1.3), 'risk');
    }
    for (const cl of this.clusters) {
      if (!cl.objs.length) continue;
      const tip = cl.objs.reduce((m, o) => (Math.abs(o.lat) < Math.abs(m.lat) ? o : m), cl.objs[0]);
      for (let q = 0; q < 3; q++) add(tip.s + 8 + q * 4, tip.lat - cl.side * 1.6, 'risk');
    }
  }

  // =====================================================================================
  // meshes
  // =====================================================================================
  _g(g) { this._geos.push(g); return g; }
  _m(m) { this._mats.push(m); return m; }

  _buildMeshes() {
    const G = this.group;
    this._dummy = new THREE.Object3D();
    // supply drones: teal octahedron core + magenta ring (instanced)
    const n = Math.max(1, this.pickups.length);
    const coreMat = this._m(new THREE.MeshStandardMaterial({ color: 0x16e0c8, emissive: 0x0fd6b8, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.3 }));
    const ringMat = this._m(new THREE.MeshStandardMaterial({ color: 0xff3fd2, emissive: 0xff2ec8, emissiveIntensity: 1.8, roughness: 0.3 }));
    this.coreMesh = new THREE.InstancedMesh(this._g(new THREE.OctahedronGeometry(0.55, 0)), coreMat, n);
    // PERF: Low: a 4-sided, 16-step ring (128 triangles, not 288)
    const lowRing = ((detail() || {}).sparkle ?? 1) < 0.5;
    this.ringMesh = new THREE.InstancedMesh(this._g(new THREE.TorusGeometry(0.95, 0.08, lowRing ? 4 : 6, lowRing ? 16 : 24)), ringMat, n);
    for (const m of [this.coreMesh, this.ringMesh]) { m.frustumCulled = false; G.add(m); }

    // cones and tyre stacks (instanced)
    const cones = this.props.filter((o) => o.kind === 'cone'), tyres = this.props.filter((o) => o.kind === 'tyres');
    const coneGeo = this._g(new THREE.ConeGeometry(0.3, 0.75, 10)); coneGeo.translate(0, 0.375, 0);
    const coneMat = this._m(new THREE.MeshStandardMaterial({ color: 0xff6a1a, emissive: 0xff4a00, emissiveIntensity: 0.45, roughness: 0.6 }));
    this.coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, Math.max(1, cones.length));
    cones.forEach((o, k) => (o.inst = k));
    const tyreGeo = this._g(new THREE.CylinderGeometry(0.55, 0.55, 0.95, 14)); tyreGeo.translate(0, 0.475, 0);
    const tyreMat = this._m(new THREE.MeshStandardMaterial({ color: 0x18191c, emissive: 0xffffff, emissiveIntensity: 0.04, roughness: 0.9 }));
    this.tyreMesh = new THREE.InstancedMesh(tyreGeo, tyreMat, Math.max(1, tyres.length));
    tyres.forEach((o, k) => (o.inst = k));
    for (const m of [this.coneMesh, this.tyreMesh]) { m.castShadow = true; m.frustumCulled = false; G.add(m); }
    if (!cones.length) this.coneMesh.count = 0;
    if (!tyres.length) this.tyreMesh.count = 0;
    for (const o of this.props) this._propMatrix(o);

    // oil patches (track + dropped share a pool)
    this.oilGeo = this._g(new THREE.CircleGeometry(1, 20)); this.oilGeo.rotateX(-Math.PI / 2);
    this.oilMat = this._m(new THREE.MeshStandardMaterial({ color: 0x07060a, emissive: 0x2a1450, emissiveIntensity: 0.5,
      roughness: 0.08, metalness: 0.7, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -2 }));
    for (const o of this.oils) {
      const m = new THREE.Mesh(this.oilGeo, this.oilMat);
      m.position.set(o.x, 0.055, o.z); m.scale.set(o.r * 1.3, 1, o.r); m.rotation.y = -o.ang;
      G.add(m); o.mesh = m;
    }

    // boost pads: three glowing chevrons on a dark plate
    const chev = new THREE.Shape([[-0.5, -1.3], [0.3, 0], [-0.5, 1.3], [-1.1, 1.3], [-0.3, 0], [-1.1, -1.3]].map(([x, y]) => new THREE.Vector2(x, y)));
    const chevGeos = [-2, 0, 2].map((u) => { const g = new THREE.ShapeGeometry(chev); g.translate(u + 0.4, 0, 0); return g; });
    const merged = mergeFlat(chevGeos); chevGeos.forEach((g) => g.dispose());
    merged.rotateX(-Math.PI / 2);
    this._g(merged);
    const plateGeo = this._g(new THREE.PlaneGeometry(6.4, 3.2)); plateGeo.rotateX(-Math.PI / 2);
    this.padMat = this._m(new THREE.MeshStandardMaterial({ color: 0x2affd5, emissive: 0x19ffd0, emissiveIntensity: 2.2,
      polygonOffset: true, polygonOffsetFactor: -3 }));
    const plateMat = this._m(new THREE.MeshStandardMaterial({ color: 0x101820, emissive: 0x0a3a40, emissiveIntensity: 0.6,
      roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }));
    for (const p of this.pads) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(plateGeo, plateMat));
      const c = new THREE.Mesh(merged, this.padMat); c.position.y = 0.01; g.add(c);
      g.position.set(p.x, 0.05, p.z); g.rotation.y = -p.ang;
      G.add(g); p.mesh = g;
    }

    // mines
    this.mineGeo = this._g(new THREE.CylinderGeometry(0.55, 0.65, 0.22, 12));
    this.spikeGeo = this._g(new THREE.ConeGeometry(0.09, 0.35, 5));
    this.lightGeo = this._g(new THREE.SphereGeometry(0.12, 8, 6));
    this.mineMat = this._m(new THREE.MeshStandardMaterial({ color: 0x2b2d33, metalness: 0.7, roughness: 0.35 }));
    this.redOn = this._m(new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 3 }));
    this.redOff = this._m(new THREE.MeshStandardMaterial({ color: 0x400808, emissive: 0x200000, emissiveIntensity: 0.5 }));

    // projectiles
    this.boltGeo = this._g(new THREE.CapsuleGeometry(0.16, 1.6, 3, 8)); this.boltGeo.rotateZ(Math.PI / 2);
    this.boltMat = this._m(new THREE.MeshBasicMaterial({ color: 0xfff09a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.boltGlowGeo = this._g(new THREE.SphereGeometry(0.45, 10, 8));
    this.boltGlowMat = this._m(new THREE.MeshBasicMaterial({ color: 0xffb21f, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.seekGeo = this._g(new THREE.ConeGeometry(0.22, 1.1, 8)); this.seekGeo.rotateZ(-Math.PI / 2);
    this.seekMat = this._m(new THREE.MeshStandardMaterial({ color: 0xe8e8ec, emissive: 0xff5a1f, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 }));
    this.seekGlowMat = this._m(new THREE.MeshBasicMaterial({ color: 0xff6a1f, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.roundGeo = this._g(new THREE.BoxGeometry(2.2, 0.07, 0.07));
    this.roundMat = this._m(new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.roundGlowGeo = this._g(new THREE.BoxGeometry(1.2, 0.22, 0.22));
    this.projPool = [];

    // shield bubbles (one per car, made on demand) and expanding rings
    this.bubbleGeo = this._g(new THREE.SphereGeometry(1, 20, 14));
    this.bubbles = new Map();
    this.ringGeo = this._g(new THREE.RingGeometry(0.9, 1, 48)); this.ringGeo.rotateX(-Math.PI / 2);
    this.ringPool = [];

    this._buildCellMeshes();
  }

  // ARCADE BOOST: Charge Cells, one instanced mesh (unlit, no shadows). Low: an 8-triangle crystal that does
  // not animate (matrices written only when a cell is taken or comes back). Medium: a small capsule that
  // bobs and turns. High: plus an additive halo (a second instanced draw).
  _buildCellMeshes() {
    const d = detail() || {};
    this.sparkle = d.sparkle ?? 1;
    const n = Math.max(1, this.cells.length);
    const low = this.sparkle < 0.5;
    const geo = low ? new THREE.OctahedronGeometry(0.36, 0) : new THREE.CapsuleGeometry(0.17, 0.42, 2, 8);
    if (low) geo.scale(0.75, 1.35, 0.75);
    const mat = this._m(new THREE.MeshBasicMaterial({ color: 0xffc23a }));
    this.cellMesh = new THREE.InstancedMesh(this._g(geo), mat, n);
    this.cellMesh.frustumCulled = false; this.cellMesh.name = 'charge-cells';
    this.group.add(this.cellMesh);
    this.cellHalo = null;
    if (this.sparkle >= 1) {
      const hm = this._m(new THREE.MeshBasicMaterial({ color: 0xff9a1f, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.cellHalo = new THREE.InstancedMesh(this._g(new THREE.SphereGeometry(0.55, 8, 6)), hm, n);
      this.cellHalo.frustumCulled = false;
      this.group.add(this.cellHalo);
    }
    if (!this.cells.length) { this.cellMesh.count = 0; if (this.cellHalo) this.cellHalo.count = 0; }
    this._cellsDirty = true;
    this._syncCells();
  }

  _syncCells() {
    const low = this.sparkle < 0.5;
    if (low && !this._cellsDirty) return;
    this._cellsDirty = false;
    const d = this._dummy, t = this.t;
    this.cells.forEach((q, k) => {
      const sc = q.active ? 1 : 0.0001;
      if (low) { d.position.set(q.x, 0.9, q.z); d.rotation.set(0, q.phase, 0); }
      else { d.position.set(q.x, 0.9 + Math.sin(t * 3 + q.phase) * 0.12, q.z); d.rotation.set(0.5, t * 2.4 + q.phase, 0.3); }
      d.scale.setScalar(sc); d.updateMatrix();
      this.cellMesh.setMatrixAt(k, d.matrix);
      if (this.cellHalo) { d.rotation.set(0, 0, 0); d.scale.setScalar(sc * (1 + 0.12 * Math.sin(t * 6 + q.phase))); d.updateMatrix(); this.cellHalo.setMatrixAt(k, d.matrix); }
    });
    this.cellMesh.instanceMatrix.needsUpdate = true;
    if (this.cellHalo) this.cellHalo.instanceMatrix.needsUpdate = true;
  }

  _propMatrix(o) {
    const d = this._dummy;
    d.position.set(o.x, o.y, o.z);
    d.rotation.set(o.rx, -o.ang, o.rz);
    d.scale.set(1, 1, 1);
    d.updateMatrix();
    const mesh = o.kind === 'cone' ? this.coneMesh : this.tyreMesh;
    mesh.setMatrixAt(o.inst, d.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  _projMesh(kind) {
    let p = this.projPool.find((m) => !m.visible && m.userData.kind === kind);
    if (!p) {
      p = new THREE.Group(); p.userData.kind = kind;
      if (kind === 'bolt') { p.add(new THREE.Mesh(this.boltGeo, this.boltMat)); p.add(new THREE.Mesh(this.boltGlowGeo, this.boltGlowMat)); }
      else if (kind === 'round') { p.add(new THREE.Mesh(this.roundGeo, this.roundMat)); const g = new THREE.Mesh(this.roundGlowGeo, this.boltGlowMat); g.position.x = 0.4; p.add(g); }
      else { p.add(new THREE.Mesh(this.seekGeo, this.seekMat)); const gl = new THREE.Mesh(this.boltGlowGeo, this.seekGlowMat); gl.position.x = -0.6; gl.scale.setScalar(0.7); p.add(gl); }
      this.group.add(p); this.projPool.push(p);
    }
    p.visible = true;
    return p;
  }

  _ring(x, z, color, r1, life) {
    let r = this.ringPool.find((q) => !q.mesh.visible);
    if (!r) {
      const mat = this._m(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false }));
      r = { mesh: new THREE.Mesh(this.ringGeo, mat) };
      this.group.add(r.mesh); this.ringPool.push(r);
    }
    r.mesh.material.color.set(color);
    r.mesh.visible = true; r.mesh.position.set(x, 0.4, z); r.mesh.scale.setScalar(0.5);
    Object.assign(r, { t: 0, life, r1 });
    this.rings.push(r);
  }

  _bubble(c) {
    let b = this.bubbles.get(c);
    if (!b) {
      const mat = this._m(new THREE.MeshStandardMaterial({ color: 0x5dffc6, emissive: 0x2affb0, emissiveIntensity: 0.9,
        transparent: true, opacity: 0.22, depthWrite: false, roughness: 0.1, side: THREE.DoubleSide }));
      b = new THREE.Mesh(this.bubbleGeo, mat);
      b.scale.set(3.4, 1.5, 1.6);
      this.group.add(b); this.bubbles.set(c, b);
    }
    return b;
  }

  // =====================================================================================
  // race lifecycle
  // =====================================================================================
  reset(cars = []) {
    for (const p of this.projectiles) p.mesh.visible = false;
    for (const h of this.dropped) this._killDropped(h);
    for (const r of this.rings) r.mesh.visible = false;
    this.projectiles = []; this.dropped = []; this.rings = [];
    for (const p of this.pickups) { p.active = true; p.respawn = 0; }
    for (const o of this.props) this._standUp(o);
    for (const b of this.bubbles.values()) b.visible = false;
    this.leaderLap = -Infinity;
    this.t = 0;
    this.rng = mulberry32((this.seed ^ 0x9e3779b9 ^ (this.raceSeed || 0)) >>> 0);   // raceSeed: set per race by main.js
    this.state = new Map();
    for (const c of cars) {
      c.item = null; c.itemCount = 0; c.ammo = GUN.ammo;
      const f = fxOf(c); f.shield = 0; f.surge = 0; f.bog = 0; f.overdrive = 0;
      c.cells = 0; c.vK = 1; c.vCap = naturalTop(c.spec) * (1 + BOOST.cap); c.surgeA = 0; c.slideTier = 0;
      const st = this._st(c); st.ammoLap = c.laps ?? 0;
    }
    this.raceT = 0;
    this.stats = newStats();
    this._syncPickups(0);
    for (const q of this.cells) { q.active = true; q.respawn = 0; }
    this._cellsDirty = true;
    this._syncCells();
  }

  _st(c) {
    if (!this.state) this.state = new Map();
    let s = this.state.get(c);
    if (!s) {
      s = { cool: 0, held: 0, inOil: new Set(), onPad: false, gunCool: 0, pepper: 0, barrel: 1, ammoLap: c.laps ?? 0,
        slideC: 0, slideOff: 0, surgeVk: 0, launched: false, odRing: 0, knockCool: new Map() };   // ARCADE BOOST
      this.state.set(c, s);
    }
    return s;
  }

  _standUp(o) {
    Object.assign(o, { state: 'up', x: o.hx, y: 0, z: o.hz, vx: 0, vy: 0, vz: 0, rx: 0, rz: 0, wx: 0, wz: 0 });
    this._propMatrix(o);
  }

  _emit(type, by, target, item) {
    try { this.onEvent({ type, by, target, item }); } catch (e) { /* the HUD must never break the race */ }
  }

  // Race order, by progress (laps * L + s). Finished cars first, in finishing order if given.
  order(cars) {
    const T = this.T;
    const prog = (c) => (c.finished ? 1e9 - (c.finishTime || 0) : ((c.laps ?? 0) * T.L + (c.s || 0)));
    return [...cars].sort((a, b) => prog(b) - prog(a));
  }

  // =====================================================================================
  // items
  // =====================================================================================
  _roll(c, cars) {
    const ord = this._order || this.order(cars);
    const rank = Math.max(0, ord.indexOf(c));
    const f = ord.length > 1 ? rank / (ord.length - 1) : 0;
    const w = itemWeights(f);
    let sum = 0;
    for (const id in w) sum += w[id];
    let r = this.rng() * sum;
    for (const id in w) { r -= w[id]; if (r <= 0) return id; }
    return 'cannon';
  }

  // Fire / drop / trigger the held item. Returns true if something was used.
  use(car) {
    if (!car || !car.item) return false;
    const st = this._st(car);
    if (st.cool > 0) return false;
    const id = car.item, f = fxOf(car);
    const ch = Math.cos(car.h), sh = Math.sin(car.h);
    switch (id) {
      case 'cannon': {
        const sp = 140 + Math.max(0, car.v);
        const x = car.x + ch * 3.2, z = car.z + sh * 3.2;
        this.projectiles.push({ kind: 'bolt', item: id, owner: car, x, z, y: 0.55, vx: ch * sp, vz: sh * sp, life: 1.2, age: 0,
          mesh: this._projMesh('bolt') });
        st.cool = 0.22;
        break;
      }
      case 'seeker': {
        const ord = this._order || [car];
        const k = ord.indexOf(car);
        let target = null;
        for (let q = k - 1; q >= 0; q--) if (!ord[q].finished) { target = ord[q]; break; }
        const s = wrapS(this.T, (car.s || 0) + 3.5);
        const p = posAtS(this.T, s, car.lat || 0);
        this.projectiles.push({ kind: 'seeker', item: id, owner: car, target, s, lat: car.lat || 0, x: p.x, z: p.z, y: 0.7,
          vx: 0, vz: 0, h: p.ang, speed: Math.max(112, car.v + 32), direct: false, life: 8, age: 0, mesh: this._projMesh('seeker') });
        st.cool = 0.4;
        break;
      }
      case 'oil': case 'mine': {
        let x = car.x - ch * 4, z = car.z - sh * 4;
        const loc = locate(this.T, x, z, car.idx ?? -1);
        const lim = this.T.wall - 1.5;
        if (Math.abs(loc.lat) > lim) {
          const i = loc.i, d = Math.sign(loc.lat) * (Math.abs(loc.lat) - lim);
          x -= this.T.nx[i] * d; z -= this.T.nz[i] * d;
        }
        const l2 = locate(this.T, x, z, loc.i);
        const h = id === 'oil'
          ? { kind: 'oil', item: id, owner: car, x, z, s: l2.s, lat: l2.lat, r: 2.4, life: 25, age: 0, ang: car.h }
          : { kind: 'mine', item: id, owner: car, x, z, s: l2.s, lat: l2.lat, r: 0.9, life: 25, age: 0, ang: car.h };
        h.mesh = this._droppedMesh(h);
        this.dropped.push(h);
        st.cool = 0.4;
        break;
      }
      case 'nitro': f.nitro = Math.max(f.nitro || 0, 3); this._burst(car, C_EMP, 10); break;
      case 'nitro3': f.nitro = Math.max(f.nitro || 0, BOOST.nitro3); this._burst(car, C_EMP, 8); st.cool = 0.5; break;
      case 'overdrive': {
        const O = BOOST.overdrive;
        f.overdrive = Math.max(f.overdrive || 0, O.t);
        this.surge(car, O.surge, O.accel, 0);
        this._ring(car.x, car.z, 0xffb21f, 7, 0.5);
        this._burst(car, C_OD, 16);
        break;
      }
      case 'ammo': car.ammo = GUN.max; this._spray(car, C_CELL, 10, 4); this._emit('reload', car, null, 'gun'); break;
      case 'shield': f.shield = Math.max(f.shield || 0, 8); break;
      case 'emp': {
        this._ring(car.x, car.z, 0x6fa0ff, 40, 0.6);
        for (const o of this._cars || []) {
          if (o === car) continue;
          if (Math.hypot(o.x - car.x, o.z - car.z) > 40) continue;
          if (this._absorb(o, car, id)) continue;
          fxOf(o).emp = Math.max(fxOf(o).emp || 0, 2);
          this._spray(o, C_EMP, 14, 4);
          this._hit(o, car, id);
        }
        st.cool = 0.4;
        break;
      }
      default: car.item = null; return false;
    }
    car.itemCount = Math.max(0, (car.itemCount || 1) - 1);
    if (car.itemCount <= 0) { car.item = null; car.itemCount = 0; }
    st.held = 0;
    this.stats.uses[id] = (this.stats.uses[id] || 0) + 1;
    this._emit('use', car, null, id);
    return true;
  }

  // Fire one round from the twin guns (alternating barrels). Hold the trigger: the fire rate is capped here.
  // Returns true if a round left the barrel.
  shoot(car) {
    if (!car || car.finished || this.raceT < GUN.safe) return false;
    if ((car.fallen || 0) > 0) return false;
    const st = this._st(car);
    if (st.gunCool > 0) return false;
    if (car.ammo === undefined) car.ammo = GUN.ammo;
    if (car.ammo <= 0) { if (!st.dry) { st.dry = true; this._emit('dry', car, null, 'gun'); } return false; }
    st.dry = false;
    car.ammo--; st.gunCool = GUN.rof;
    st.barrel = -st.barrel;
    const aim = car.h + (this.vrng() - 0.5) * 2 * GUN.spread + (car.yawRate || 0) * 0.02;
    const truck = car.kind === 'truck';   // TRUCK: guns on the bumper corners, muzzle ahead of the splitter
    const ch = Math.cos(aim), sh = Math.sin(aim), off = st.barrel * (car.kind === 'bike' ? 0.25 : truck ? 0.95 : 0.55);
    const sp = GUN.speed + Math.max(0, car.v);
    const fwd = truck ? 3.3 : 2.6;
    const x = car.x + ch * fwd - sh * off, z = car.z + sh * fwd + ch * off;
    this.projectiles.push({ kind: 'round', item: 'gun', owner: car, x, z, y: 0.62, vx: ch * sp, vz: sh * sp, h: car.h,
      life: GUN.life, age: 0, mesh: this._projMesh('round') });
    const pool = this.fx && this.fx.sparks;
    if (pool && typeof pool.emit === 'function') {
      for (let k = 0; k < 3; k++) {
        pool.emit(x, 0.62, z, ch * (car.v + 20) + (this.vrng() - 0.5) * 4, (this.vrng() - 0.3) * 2, sh * (car.v + 20) + (this.vrng() - 0.5) * 4,
          0.06 + this.vrng() * 0.05, 0.35, -0.4, 0, C_BOLT2, 1);
      }
    }
    this.stats.shots++;
    return true;
  }

  // A round lands: a small knock each time; several in quick succession spin the car.
  _bullet(c, p) {
    const st = this._st(c);
    c.v *= 0.98;
    if (typeof c.damage === 'number') c.damage = Math.min(1, c.damage + 0.004);
    c.yawRate = (c.yawRate || 0) + (this.vrng() - 0.5) * 0.5;
    this._impact(c, 0.1, p.x, p.z, 'round');
    this._spray({ x: p.x, z: p.z }, C_BOLT2, 6, 6);
    st.pepper += 1;
    this.stats.gunHits++;
    this._emit('shot', p.owner, c, 'gun');
    if (st.pepper >= GUN.knock) {
      st.pepper = 0;
      this.spinOut(c, 0.6);
      this._impact(c, 0.35, p.x, p.z, 'round');
      this._hit(c, p.owner, 'gun');
    }
  }

  _droppedMesh(h) {
    if (h.kind === 'oil') {
      const m = new THREE.Mesh(this.oilGeo, this.oilMat);
      m.position.set(h.x, 0.06, h.z); m.scale.set(0.3, 1, 0.3); m.rotation.y = -h.ang;
      this.group.add(m); return m;
    }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.mineGeo, this.mineMat));
    for (let k = 0; k < 6; k++) {
      const s = new THREE.Mesh(this.spikeGeo, this.mineMat);
      const a = (k / 6) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.55, 0.12, Math.sin(a) * 0.55);
      s.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
      g.add(s);
    }
    const light = new THREE.Mesh(this.lightGeo, this.redOn); light.position.y = 0.17; g.add(light);
    g.userData.light = light;
    g.position.set(h.x, 0.12, h.z);
    this.group.add(g);
    return g;
  }

  _killDropped(h) { if (h.mesh) { this.group.remove(h.mesh); h.mesh = null; } }

  // Shield: absorbs one hit of anything, then pops. Returns true if the hit was blocked.
  _absorb(target, by, item) {
    const f = fxOf(target);
    if (f.overdrive > 0) {   // ARCADE BOOST: Overdrive shrugs off everything and keeps going
      this._spray(target, C_OD, 10, 5);
      this._emit('shrug', by, target, item);
      return true;
    }
    if (!(f.shield > 0)) return false;
    f.shield = 0;
    this._ring(target.x, target.z, 0x6dffc8, 6, 0.45);
    this._spray(target, C_SHIELD, 24, 6);
    this.stats.blocked++;
    this._emit('blocked', by, target, item);
    return true;
  }

  _hit(target, by, item) {
    this.stats.hits[item] = (this.stats.hits[item] || 0) + 1;
    // ARCADE BOOST: a hit shakes some Charge Cells loose (and the Slide Charge with them)
    const lose = Math.min(target.cells || 0, CELL.lose);
    if (lose > 0) { target.cells -= lose; this.stats.cellsLost += lose; this._spray(target, C_CELL, 4 * lose, 6); }
    const st = this._st(target); st.slideC = 0; target.slideTier = 0;
    this._emit('hit', by, target, item);
  }

  _impact(c, strength, x, z, kind) {
    const prev = c.impact;
    if (!prev || (prev.strength || 0) < strength) c.impact = { strength, x, z, kind };
  }

  _spray(c, color, n, sp) {
    const pool = this.fx && this.fx.sparks;
    if (!pool || typeof pool.emit !== 'function') return;
    for (let k = 0; k < n; k++) {
      const a = this.vrng() * Math.PI * 2, v = sp * (0.4 + this.vrng());
      pool.emit(c.x, 0.6, c.z, Math.cos(a) * v, 1 + this.vrng() * 3, Math.sin(a) * v, 0.3 + this.vrng() * 0.4, 0.22, -0.1, 4, color, 1);
    }
  }
  _burst(c, color, n) {
    const pool = this.fx && this.fx.sparks;
    if (!pool || typeof pool.emit !== 'function') return;
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    for (let k = 0; k < n; k++) {
      pool.emit(c.x - ch * 2.6, 0.5, c.z - sh * 2.6, -ch * 8 + (this.vrng() - 0.5) * 3, this.vrng() * 2, -sh * 8 + (this.vrng() - 0.5) * 3,
        0.25 + this.vrng() * 0.2, 0.3, -0.2, 0, color, 1);
    }
  }
  _explode(x, z, big) {
    if (!this.fx) return;
    if (typeof this.fx.impact === 'function') this.fx.impact(x, z, big ? 1 : 0.5, 0xff7a2e);
    const sp = this.fx.sparks, sm = this.fx.smoke;
    if (sp && typeof sp.emit === 'function') {
      for (let k = 0; k < (big ? 60 : 20); k++) {
        const a = this.vrng() * Math.PI * 2, v = 6 + this.vrng() * 18;
        sp.emit(x, 0.8, z, Math.cos(a) * v, 3 + this.vrng() * 9, Math.sin(a) * v, 0.4 + this.vrng() * 0.5, 0.35, -0.1, 14,
          this.vrng() < 0.5 ? C_FIRE : C_BOLT, 1);
      }
    }
    if (sm && typeof sm.emit === 'function') {
      for (let k = 0; k < (big ? 22 : 8); k++) {
        sm.emit(x + (this.vrng() - 0.5) * 2, 0.8, z + (this.vrng() - 0.5) * 2, (this.vrng() - 0.5) * 5, 2 + this.vrng() * 2,
          (this.vrng() - 0.5) * 5, 1.8 + this.vrng() * 1.4, 2, 6, 0, k % 3 ? C_SMOKE : C_DARK, 0.5);
      }
    }
  }

  // Visual-only randomness (does not touch the deterministic game RNG).
  vrng() { return Math.random(); }

  // =====================================================================================
  // per-frame update
  // =====================================================================================
  update(dt, cars, raceT = 0) {
    if (!this.state) this.reset(cars);
    this.t += dt;
    this.raceT = raceT;
    this._cars = cars;
    this._order = this.order(cars);
    const T = this.T;

    for (const c of cars) {
      const st = this._st(c), f = fxOf(c);
      st.cool = Math.max(0, st.cool - dt);
      st.gunCool = Math.max(0, st.gunCool - dt);
      st.pepper = Math.max(0, st.pepper - dt * 2);
      const lp = c.laps ?? 0;
      if (lp > st.ammoLap) {                       // new lap: magazine refilled
        st.ammoLap = lp;
        if ((c.ammo ?? GUN.ammo) < GUN.ammo) { c.ammo = GUN.ammo; this.stats.reloads++; this._emit('reload', c, null, 'gun'); }
      }
      if (c.item) st.held += dt;
      if (this.tickFx) for (const k in f) if (typeof f[k] === 'number' && f[k] > 0) f[k] = Math.max(0, f[k] - dt);
    }

    // leader lap: knocked props come back each lap
    let lead = -Infinity;
    for (const c of cars) lead = Math.max(lead, c.laps ?? 0);
    const newLap = lead > this.leaderLap;
    this.leaderLap = lead;

    this._updatePickups(dt, cars);
    this._updateCells(dt, cars);
    this._updateBoosts(dt, cars);
    this._updateProjectiles(dt, cars);
    this._updateDropped(dt, cars);
    this._updateProps(dt, cars, newLap);
    this._updateTrackOil(dt, cars);
    this._updatePads(cars);
    this._updateVisuals(dt, cars);
  }

  _updatePickups(dt, cars) {
    for (const p of this.pickups) {
      if (!p.active) { p.respawn -= dt; if (p.respawn <= 0) p.active = true; continue; }
      for (const c of cars) {
        if (c.item || c.finished) continue;
        if (Math.abs(c.x - p.x) > 6 || Math.abs(c.z - p.z) > 6) continue;
        if (carPointDist(c, p.x, p.z) > PICKUP_R) continue;
        p.active = false; p.respawn = 4;
        const id = this._roll(c, cars);
        c.item = id; c.itemCount = ITEMS[id].shots;
        this._st(c).held = 0;
        this.stats.pickups++;
        this._spray({ x: p.x, z: p.z }, col(0x18f0d0), 12, 5);
        this._emit('pickup', c, null, id);
        break;
      }
    }
    this._syncPickups(dt);
  }

  // =====================================================================================
  // ARCADE BOOST
  // =====================================================================================
  // A surge: extra push for dur seconds (accel m/s^2, up to the speed ceiling) and vk more top speed.
  // Surges do not add up: a new one extends the timer and takes the stronger push.
  surge(car, dur, accel, vk = 0) {
    const f = fxOf(car), st = this._st(car);
    const on = f.surge > 0;
    car.surgeA = on ? Math.max(car.surgeA || 0, accel) : accel;
    st.surgeVk = on ? Math.max(st.surgeVk || 0, vk) : vk;
    f.surge = Math.max(f.surge || 0, dur);
    f.bog = 0;
  }

  // Launch Boost at the green light: grade 'boost' (a surge) or 'bog' (the drive cut for a moment).
  launch(car, grade) {
    if (!car || !grade) return false;
    const st = this._st(car);
    if (st.launched) return false;
    st.launched = true;
    const L = BOOST.launch;
    if (grade === 'boost') { this.surge(car, L.dur, L.accel, L.vk); this._burst(car, C_SLIDE1, 12); this.stats.launch.boost++; }
    else if (grade === 'bog') { fxOf(car).bog = L.bog; this.stats.launch.bog++; }
    else return false;
    this._emit(grade === 'boost' ? 'boost' : 'bog', car, null, 'launch');
    return true;
  }

  _updateCells(dt, cars) {
    for (const q of this.cells) {
      if (!q.active) { q.respawn -= dt; if (q.respawn <= 0) { q.active = true; this._cellsDirty = true; } continue; }
      for (const c of cars) {
        if (c.finished || (c.airY || 0) > 1.4 || (c.fallen || 0) > 0) continue;
        if (Math.abs(c.x - q.x) > 4 || Math.abs(c.z - q.z) > 4) continue;
        if (carPointDist(c, q.x, q.z) > CELL.r) continue;
        q.active = false; q.respawn = CELL.respawn; this._cellsDirty = true;
        const had = c.cells || 0;
        c.cells = Math.min(CELL.max, had + 1);
        c.ammo = Math.min(GUN.max, (c.ammo ?? GUN.ammo) + CELL.ammo);
        this.stats.cells++;
        if (this.sparkle >= 0.5 || c.player) this._spray({ x: q.x, z: q.z }, C_CELL, c.player ? 6 : 3, 3);
        this._emit('cell', c, null, 'cell');
        if (had < CELL.max && c.cells === CELL.max) this._emit('haul', c, null, 'cell');
        break;
      }
    }
    this._syncCells();
  }

  _updateBoosts(dt, cars) {
    const O = BOOST.overdrive;
    for (const c of cars) {
      const f = fxOf(c), st = this._st(c);
      // rivals' launches: the sharpest starters nail it, the ones who spin up bog down (main.js sets c.launch)
      if (!c.player && c.launch && !st.launched && this.raceT >= c.launch.react && this.raceT < c.launch.react + 1) {
        const g = c.launch.grip;
        this.launch(c, g >= 0.88 ? 'boost' : g < 0.76 ? 'bog' : null);
        st.launched = true;
      }
      this._slide(c, st, f, dt);
      // top speed: cells + surge + Overdrive, capped; the absolute ceiling for every boost together
      let k = 1 + Math.min(CELL.max, c.cells || 0) * CELL.vPer;
      if (f.surge > 0) k += st.surgeVk || 0; else c.surgeA = 0;
      if (f.overdrive > 0) k += O.vk;
      c.vK = Math.min(1 + BOOST.vCap, k);
      c.vCap = naturalTop(c.spec) * (1 + BOOST.cap);
      if (Math.abs(c.v) > c.vCap + 0.5) this.stats.capped += dt;
      if (f.overdrive > 0) this._overdrive(c, st, cars, dt);
      for (const [o, t] of st.knockCool) { if (t - dt <= 0) st.knockCool.delete(o); else st.knockCool.set(o, t - dt); }
    }
  }

  // Slide Charge: hold the rear past ~half its peak slip at speed and the charge builds (two tiers). When the
  // slide ends the charge fires as a surge. A spin, the grass, a crash or a hit lose it.
  _slide(c, st, f, dt) {
    const B = BOOST.slide;
    if (f.spin > 0 || c.onGrass || (c.fallen || 0) > 0 || c.finished || f.emp > 0) { st.slideC = 0; st.slideOff = 0; c.slideTier = 0; return; }
    if ((c.air || 0) > 0) return;
    const S = c.spec || {};
    const x = Math.abs(c.slipAngle || 0) / (S.ALPHA_PEAK_R || 0.08);
    let rate = 0;
    if (c.player) rate = c.v > B.minV ? clamp((x - B.on) / (B.full - B.on), 0, 1.6) : 0;
    else if (c.v > B.minV && this.raceT - (st.slideT ?? -99) > B.aiRest) rate = clamp((x - B.aiOn) / (B.full - B.on), 0, 1.6) * B.ai * (c.drv?.skill ?? 0.9);   // rivals: moderate
    if (rate > 0.05) { st.slideC += rate * dt; st.slideOff = 0; }
    else if (st.slideC > 0) {
      st.slideOff += dt;
      if (st.slideOff > B.release) {
        const tier = st.slideC >= B.tiers[1] ? 2 : st.slideC >= B.tiers[0] ? 1 : 0;
        st.slideC = 0; st.slideOff = 0;
        if (tier && c.v > B.minV * 0.7) {
          this.surge(c, B.dur[tier - 1], B.accel[tier - 1], B.vk[tier - 1]);
          this.stats.slide[tier]++; st.slideT = this.raceT;
          this._burst(c, tier === 2 ? C_SLIDE2 : C_SLIDE1, c.player ? 12 : Math.round(8 * this.sparkle));
          this._emit('boost', c, null, tier === 2 ? 'slide2' : 'slide1');
        }
      }
    }
    c.slideTier = st.slideC >= B.tiers[1] ? 2 : st.slideC >= B.tiers[0] ? 1 : 0;
    // sparks at the rear wheels show the tier: teal, then magenta (fewer on Low, fewer for distant rivals)
    const pool = this.fx && this.fx.sparks;
    if (c.slideTier && pool && typeof pool.emit === 'function' && this.vrng() < (c.player ? 1 : 0.5) * this.sparkle) {
      const ch = Math.cos(c.h), sh = Math.sin(c.h), colr = c.slideTier === 2 ? C_SLIDE2 : C_SLIDE1;
      for (const side of [-1, 1]) {
        pool.emit(c.x - ch * 1.6 - sh * side * 0.8, 0.2, c.z - sh * 1.6 + ch * side * 0.8,
          -ch * 4 + (this.vrng() - 0.5) * 3, 1 + this.vrng() * 2, -sh * 4 + (this.vrng() - 0.5) * 3, 0.18 + this.vrng() * 0.12, 0.16, -0.3, 6, colr, 1);
      }
    }
  }

  // Overdrive: rivals it touches are barged aside (a shove, a wobble, some speed gone). Shields still work.
  _overdrive(c, st, cars, dt) {
    const O = BOOST.overdrive;
    st.odRing -= dt;
    if (st.odRing <= 0) { st.odRing = this.sparkle >= 0.5 ? 0.45 : 0.9; this._ring(c.x, c.z, 0xffb21f, 4, 0.35); }
    if (this.sparkle >= 0.5 && this.vrng() < this.sparkle) this._burst(c, C_OD, 1);
    for (const o of cars) {
      if (o === c || o.finished || st.knockCool.has(o)) continue;
      if (Math.abs(o.x - c.x) > 6 || Math.abs(o.z - c.z) > 6) continue;
      if (Math.hypot(o.x - c.x, o.z - c.z) > O.knock) continue;
      if (fxOf(o).overdrive > 0) continue;
      st.knockCool.set(o, 1.2);
      if (this._absorb(o, c, 'overdrive')) continue;
      const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz) || 1;
      const ch = Math.cos(o.h), sh = Math.sin(o.h);
      let wx = ch * o.v - sh * (o.vy || 0), wz = sh * o.v + ch * (o.vy || 0);
      wx += (dx / d) * 5; wz += (dz / d) * 5;
      o.v = wx * ch + wz * sh; o.vy = -wx * sh + wz * ch;
      o.v *= 0.9;
      this.spinOut(o, 0.35);
      this._impact(o, 0.3, (o.x + c.x) / 2, (o.z + c.z) / 2, 'overdrive');
      this.stats.knocks++;
      this._hit(o, c, 'overdrive');
    }
  }

  _syncPickups() {
    const d = this._dummy, t = this.t;
    this.pickups.forEach((p, k) => {
      const sc = p.active ? 1 : 0.0001;
      d.position.set(p.x, 1.25 + Math.sin(t * 2.2 + p.phase) * 0.22, p.z);
      d.rotation.set(0, t * 2 + p.phase, 0); d.scale.setScalar(sc); d.updateMatrix();
      this.coreMesh.setMatrixAt(k, d.matrix);
      d.rotation.set(Math.PI / 2 + Math.sin(t * 1.3 + p.phase) * 0.4, 0, t * 1.5); d.updateMatrix();
      this.ringMesh.setMatrixAt(k, d.matrix);
    });
    this.coreMesh.instanceMatrix.needsUpdate = true;
    this.ringMesh.instanceMatrix.needsUpdate = true;
  }

  _updateProjectiles(dt, cars) {
    const T = this.T;
    for (let k = this.projectiles.length - 1; k >= 0; k--) {
      const p = this.projectiles[k];
      p.age += dt; p.life -= dt;
      const x0 = p.x, z0 = p.z;
      let dead = p.life <= 0;
      if (p.kind === 'bolt' || p.kind === 'round') {
        p.x += p.vx * dt; p.z += p.vz * dt;
        p.h = Math.atan2(p.vz, p.vx);
      } else {
        const tg = p.target && !p.target.finished ? p.target : null;
        if (tg && !p.direct) {
          const dist = Math.hypot(tg.x - p.x, tg.z - p.z);
          if (dist < 25 || dS(T, p.s, tg.s) < -2) p.direct = true;
        }
        if (p.direct && tg) {
          const dx = tg.x - p.x, dz = tg.z - p.z, d = Math.hypot(dx, dz) || 1;
          // close in a little faster than the target can run
          const sp = Math.max(p.speed, Math.abs(tg.v || 0) + 25);
          p.vx = (dx / d) * sp; p.vz = (dz / d) * sp;
          const step = Math.min(d, sp * dt);
          p.x += (dx / d) * step; p.z += (dz / d) * step;
          p.h = Math.atan2(dz, dx);
        } else {
          // follow the track, easing the lateral offset toward the target (or the racing line)
          p.s = wrapS(T, p.s + p.speed * dt);
          const i = idxAtS(T, p.s);
          const want = tg ? clamp(tg.lat || 0, -(T.hw - 1), T.hw - 1) : T.line[i];
          p.lat += (want - p.lat) * Math.min(1, dt * 2.5);
          const q = posAtS(T, p.s, p.lat);
          p.vx = (q.x - p.x) / dt; p.vz = (q.z - p.z) / dt;
          p.x = q.x; p.z = q.z; p.h = q.ang;
        }
      }
      // walls stop bolts
      if (!dead && (p.kind === 'bolt' || p.kind === 'round')) {
        p.idx = locate(T, p.x, p.z, p.idx ?? -1).i;
        const lat = (p.x - T.px[p.idx]) * T.nx[p.idx] + (p.z - T.pz[p.idx]) * T.nz[p.idx];
        if (Math.abs(lat) > T.wall - 0.3) {
          dead = true;
          if (p.kind === 'bolt') this._explode(p.x, p.z, false); else this._spray({ x: p.x, z: p.z }, C_BOLT, 4, 4);
        }
      }
      // hit test: swept circle vs each car body
      if (!dead) {
        for (const c of cars) {
          if (c === p.owner && (p.age < 0.6 || p.kind === 'round')) continue;
          if (Math.abs(c.x - p.x) > 30 || Math.abs(c.z - p.z) > 30) continue;
          if ((c.airY || 0) > 1.2) continue;
          if (carSegDist(c, x0, z0, p.x, p.z) > HIT_R) continue;
          dead = true;
          if (p.kind === 'round') {
            if (fxOf(c).shield > 0 || fxOf(c).overdrive > 0) this._spray({ x: p.x, z: p.z }, C_SHIELD, 4, 4);   // shields (and Overdrive) shrug off bullets
            else this._bullet(c, p);
            break;
          }
          if (this._absorb(c, p.owner, p.item)) { this._explode(p.x, p.z, false); break; }
          if (p.kind === 'bolt') {
            this.spinOut(c, 0.7);
            if (typeof c.damage === 'number') c.damage = Math.min(1, c.damage + 0.05);
            this._impact(c, 0.32, p.x, p.z, 'bolt');
            this._spray(c, C_BOLT2, 20, 8);
          } else {
            this.spinOut(c, 0.9);
            this._impact(c, 0.8, p.x, p.z, 'seeker');
            this._explode(p.x, p.z, true);
          }
          this._hit(c, p.owner, p.item);
          break;
        }
      }
      if (dead) {
        if (p.life <= 0 && p.kind === 'seeker') this._explode(p.x, p.z, false);
        p.mesh.visible = false;
        this.projectiles.splice(k, 1);
        continue;
      }
      // trail
      const sp = this.fx && this.fx.sparks;
      if (p.kind !== 'round' && sp && typeof sp.emit === 'function') {
        const n = p.kind === 'bolt' ? 2 : 1;
        for (let q = 0; q < n; q++) {
          const u = q / n;
          sp.emit(x0 + (p.x - x0) * u, p.y, z0 + (p.z - z0) * u, (this.vrng() - 0.5), (this.vrng() - 0.5), (this.vrng() - 0.5),
            p.kind === 'bolt' ? 0.12 : 0.35, p.kind === 'bolt' ? 0.5 : 0.6, -0.3, 0, p.kind === 'bolt' ? C_BOLT : C_SEEK, 0.9);
        }
        if (p.kind === 'seeker' && this.fx.smoke && typeof this.fx.smoke.emit === 'function' && this.vrng() < 0.5) {
          this.fx.smoke.emit(p.x, p.y, p.z, 0, 0.5, 0, 0.8, 0.4, 1.8, 0, C_SMOKE, 0.3);
        }
      }
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.set(0, -p.h, 0);
    }
  }

  _updateDropped(dt, cars) {
    for (let k = this.dropped.length - 1; k >= 0; k--) {
      const h = this.dropped[k];
      h.age += dt; h.life -= dt;
      if (h.life <= 0) { this._killDropped(h); this.dropped.splice(k, 1); continue; }
      if (h.kind === 'oil') {
        const grow = Math.min(1, h.age / 0.5);
        if (h.mesh) { h.mesh.scale.set(h.r * 1.25 * grow, 1, h.r * grow); h.mesh.material = this.oilMat; }
        if (h.life < 1 && h.mesh) h.mesh.scale.multiplyScalar(Math.max(0.01, h.life));
        h.inside = h.inside || new Set();
        for (const c of cars) {
          const on = (c.airY || 0) < 0.4 && carPointDist(c, h.x, h.z) < h.r;
          if (!on) { h.inside.delete(c); continue; }
          if (c === h.owner && h.age < 1.5) continue;
          if (h.inside.has(c)) { fxOf(c).slick = Math.max(fxOf(c).slick || 0, 1.5); continue; }
          h.inside.add(c);
          if (this._absorb(c, h.owner, h.item)) continue;
          fxOf(c).slick = Math.max(fxOf(c).slick || 0, 1.5);
          this._oilSpray(c);
          this._hit(c, h.owner, h.item);
        }
      } else {
        if (h.mesh) h.mesh.userData.light.material = (Math.floor(h.age * 3) % 2) ? this.redOff : this.redOn;
        if (h.age < 0.35) continue;                       // arming
        for (const c of cars) {
          if (c === h.owner && h.age < 1.5) continue;
          if ((c.airY || 0) > 0.4) continue;
          if (Math.abs(c.x - h.x) > 6 || Math.abs(c.z - h.z) > 6) continue;
          if (carPointDist(c, h.x, h.z) > h.r + 0.9) continue;
          h.life = 0;
          if (!this._absorb(c, h.owner, h.item)) {
            this.hop(c, 1);
            this.spinOut(c, 0.6);
            this._impact(c, 0.55, h.x, h.z, 'mine');
            this._explode(h.x, h.z, false);
            this._hit(c, h.owner, h.item);
          }
          this._killDropped(h); this.dropped.splice(k, 1);
          break;
        }
      }
    }
  }

  _oilSpray(c) {
    const sm = this.fx && this.fx.smoke;
    if (!sm || typeof sm.emit !== 'function') return;
    for (let k = 0; k < 10; k++) {
      const ch = Math.cos(c.h), sh = Math.sin(c.h), side = k % 2 ? 1 : -1;
      sm.emit(c.x - ch * 1.8 - sh * side, 0.25, c.z - sh * 1.8 + ch * side, -ch * 3 + (this.vrng() - 0.5) * 2, 0.8 + this.vrng() * 1.2,
        -sh * 3 + (this.vrng() - 0.5) * 2, 0.9 + this.vrng() * 0.6, 0.5, 1.2, 3, C_DARK, 0.7);
    }
  }

  _updateTrackOil(dt, cars) {
    for (const o of this.oils) {
      o.inside = o.inside || new Set();
      for (const c of cars) {
        if (Math.abs(c.x - o.x) > 8 || Math.abs(c.z - o.z) > 8) { o.inside.delete(c); continue; }
        const on = (c.airY || 0) < 0.4 && carPointDist(c, o.x, o.z) < o.r;
        if (!on) { o.inside.delete(c); continue; }
        const f = fxOf(c);
        if (f.shield > 0 || f.overdrive > 0) continue;    // shielded (or Overdrive) cars ride over track oil
        f.slick = Math.max(f.slick || 0, 1.5);
        if (!o.inside.has(c)) { o.inside.add(c); this._oilSpray(c); this.stats.hazardHits++; }
      }
    }
  }

  _updatePads(cars) {
    for (const c of cars) {
      const st = this._st(c);
      let on = false;
      for (const p of this.pads) {
        const dx = c.x - p.x, dz = c.z - p.z;
        if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
        const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
        const u = dx * ca + dz * sa, w = -dx * sa + dz * ca;
        if (Math.abs(u) < p.len / 2 + 1 && Math.abs(w) < p.halfW + 0.6) { on = true; break; }
      }
      if (on && (c.airY || 0) < 0.6) {
        const f = fxOf(c);
        if (!st.onPad) { this.stats.boosts++; this._burst(c, col(0x2affd5), 12); }
        f.boost = Math.max(f.boost || 0, 1.5);
      }
      st.onPad = on;
    }
  }

  _updateProps(dt, cars, newLap) {
    for (const o of this.props) {
      if (o.state === 'up') {
        for (const c of cars) {
          if ((c.airY || 0) > 0.8) continue;
          if (Math.abs(c.x - o.x) > 5 || Math.abs(c.z - o.z) > 5) continue;
          if (carPointDist(c, o.x, o.z) > 1.15 + o.r) continue;
          // knocked flying along the car's path
          const ch = Math.cos(c.h), sh = Math.sin(c.h);
          const sp = Math.abs(c.v || 0), m = o.kind === 'cone' ? 0.75 : 0.45;
          const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz) || 1;
          o.vx = ch * sp * m + (dx / d) * 3 + (this.vrng() - 0.5) * 3;
          o.vz = sh * sp * m + (dz / d) * 3 + (this.vrng() - 0.5) * 3;
          o.vy = 3 + sp * (o.kind === 'cone' ? 0.09 : 0.05) + this.vrng() * 2;
          o.wx = (this.vrng() - 0.5) * 18; o.wz = (this.vrng() - 0.5) * 18;
          o.state = 'fly'; o.knockT = this.t; o.knockLap = this.leaderLap;
          if (!(fxOf(c).overdrive > 0)) c.v *= o.kind === 'cone' ? 0.975 : 0.93;   // Overdrive ploughs through
          if (o.kind === 'tyres') this._impact(c, 0.22, o.x, o.z, 'tyres');
          this.stats.hazardHits++;
          break;
        }
        continue;
      }
      if (o.state === 'fly') {
        o.vy -= 9.8 * dt;
        o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
        o.rx += o.wx * dt; o.rz += o.wz * dt;
        if (o.y < 0) {
          o.y = 0; o.vy *= -0.3; o.vx *= 0.55; o.vz *= 0.55; o.wx *= 0.5; o.wz *= 0.5;
          if (Math.abs(o.vy) < 0.6 && Math.hypot(o.vx, o.vz) < 0.6) {
            o.state = 'down'; o.vy = 0;
            // lie on its side
            o.rx = Math.PI / 2 * Math.sign(o.rx || 1); o.rz = 0; o.y = o.r * 0.9;
          }
        }
        this._propMatrix(o);
      }
      // respawn: after 20 s, or when the leader starts a new lap, if the spot is clear
      if (this.t - o.knockT > 20 || (newLap && this.leaderLap > o.knockLap)) {
        if (cars.every((c) => Math.hypot(c.x - o.hx, c.z - o.hz) > 7)) this._standUp(o);
      }
    }
  }

  _updateVisuals(dt, cars) {
    // shields
    for (const c of cars) {
      const f = c.fx;
      const on = f && f.shield > 0;
      if (!on) { const b = this.bubbles.get(c); if (b) b.visible = false; continue; }
      const b = this._bubble(c);
      b.visible = true;
      b.position.set(c.x, 0.7 + (c.airY || 0), c.z);
      b.rotation.y = -c.h;
      b.material.opacity = 0.16 + 0.08 * Math.sin(this.t * 9) + (f.shield < 1.5 ? 0.1 * Math.sin(this.t * 30) : 0);
    }
    // rings
    for (let k = this.rings.length - 1; k >= 0; k--) {
      const r = this.rings[k];
      r.t += dt;
      const u = r.t / r.life;
      if (u >= 1) { r.mesh.visible = false; this.rings.splice(k, 1); continue; }
      r.mesh.scale.setScalar(0.5 + (r.r1 - 0.5) * (1 - (1 - u) * (1 - u)));
      r.mesh.material.opacity = 0.85 * (1 - u);
    }
    // pads pulse
    this.padMat.emissiveIntensity = 1.8 + 0.8 * Math.sin(this.t * 6);
  }

  // Everything an AI driver should steer around: {s, lat, r}.
  obstacles() {
    const out = [];
    for (const o of this.props) if (o.state === 'up') out.push({ s: o.s, lat: o.lat, r: o.r });
    for (const o of this.oils) out.push({ s: o.s, lat: o.lat, r: o.r });
    for (const h of this.dropped) if (h.age > 0.3) out.push({ s: h.s, lat: h.lat, r: h.r });
    return out;
  }

  // Seekers currently chasing car c.
  seekersOn(c) { return this.projectiles.some((p) => p.kind === 'seeker' && p.target === c); }

  dispose() {
    for (const p of this.projectiles) p.mesh.visible = false;
    for (const h of this.dropped) this._killDropped(h);
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.isInstancedMesh) o.dispose?.(); });
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this.projectiles = []; this.dropped = []; this.rings = [];
    this.bubbles.clear();
  }
}

// Merge non-indexed copies of simple flat geometries into one BufferGeometry (no addons needed).
function mergeFlat(geos) {
  const pos = [], nor = [];
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    if (g !== g0) g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

// =====================================================================================
// AI helpers
// =====================================================================================
const relTo = (c, o) => {
  const ch = Math.cos(c.h), sh = Math.sin(c.h), dx = o.x - c.x, dz = o.z - c.z;
  return { fwd: dx * ch + dz * sh, side: -dx * sh + dz * ch };
};

// Should this AI car use its item now?
export function aiItemDecision(car, cars, T, arcade) {
  const id = car && car.item;
  if (!id || car.finished) return false;
  const others = cars.filter((o) => o !== car && !o.finished);
  const held = arcade?.state?.get(car)?.held ?? 0;
  switch (id) {
    case 'cannon': case 'seeker': {
      const tol = id === 'seeker' ? 6 : 1.6;
      for (const o of others) {
        const r = relTo(car, o);
        if (r.fwd > 4 && r.fwd < 60 && Math.abs(r.side) < tol + r.fwd * 0.025) return true;
      }
      // a seeker finds its own way: fire it if anyone is ahead in the race and it has been held a while
      if (id === 'seeker' && held > 6 && arcade) { const ord = arcade.order(cars); return ord.indexOf(car) > 0; }
      return held > 15;
    }
    case 'oil': case 'mine': {
      for (const o of others) {
        const r = relTo(car, o);
        if (r.fwd < -3 && r.fwd > -25 && Math.abs(r.side) < 4.5) return true;
      }
      return held > 15;
    }
    case 'ammo': return (car.ammo ?? GUN.ammo) <= 8 || held > 10;
    case 'overdrive': {
      // barge through: a rival close ahead, something incoming, or a straight to use it on
      if (arcade && arcade.seekersOn(car)) return true;
      for (const o of others) { const r = relTo(car, o); if (r.fwd > 2 && r.fwd < 30 && Math.abs(r.side) < 4) return true; }
      if (held > 4 && !car.onGrass && (car.v || 0) > 20) return true;
      return false;
    }
    case 'nitro': case 'nitro3': {
      if (car.onGrass || (car.v || 0) < 15) return false;
      const steps = Math.round(150 / T.ds);
      for (let k = 0; k <= steps; k += 2) if (Math.abs(T.curvS[((car.idx || 0) + k) % T.n]) >= 0.002) return held > 12 && k * T.ds > 90;
      return true;
    }
    case 'shield': {
      if (arcade && arcade.seekersOn(car)) return true;
      for (const o of others) {
        const r = relTo(car, o);
        if (r.fwd < 0 && r.fwd > -30 && Math.abs(r.side) < 6 && o.item) return true;
      }
      // incoming bolt
      if (arcade) for (const p of arcade.projectiles) {
        if (p.owner === car || p.kind !== 'bolt') continue;
        const r = relTo(car, p);
        if (r.fwd < 0 && r.fwd > -45 && Math.abs(r.side) < 3) return true;
      }
      return false;
    }
    case 'emp': {
      let n = 0;
      for (const o of others) if (Math.hypot(o.x - car.x, o.z - car.z) < 35) n++;
      return n >= 2 || (held > 15 && n >= 1);
    }
  }
  return false;
}

// AI trigger: fire the guns when a rival sits in the line of fire ahead.
export function aiShootDecision(car, cars, arcade) {
  if (!arcade || !car || car.finished || !(car.ammo > 0) || arcade.raceT < GUN.safe) return false;
  const st = arcade.state?.get(car);
  if (st && st.gunCool > 0) return false;
  for (const o of cars) {
    if (o === car || o.finished) continue;
    const r = relTo(car, o);
    if (r.fwd > 6 && r.fwd < 80 && Math.abs(r.side) < 1.0 + r.fwd * 0.008) return true;
  }
  return false;
}

// ARCADE BOOST: a small lateral nudge (m) toward a Charge Cell 10-45 m ahead that sits close to the car's own
// lane (within ~2 m for the best drivers), so rivals collect the cells on their line; 0 if none or already full.
export function aiCellOffset(car, T, arcade, lane = 0) {
  if (!arcade || !arcade.cells || (car.cells || 0) >= CELL.max || car.finished) return 0;
  const reach = 1.2 + 1.0 * (car.drv?.skill ?? 0.9);
  let best = null, bestA = Infinity;
  for (const q of arcade.cells) {
    if (!q.active) continue;
    const ahead = dS(T, car.s || 0, q.s);
    if (ahead < 10 || ahead > 45 || ahead > bestA) continue;
    const want = T.line[idxAtS(T, q.s)] + lane;
    const dl = q.lat - want;
    if (Math.abs(dl) > reach) continue;
    best = dl; bestA = ahead;
  }
  return best === null ? 0 : clamp(best, -reach, reach);
}

// Lateral offset (m) to add to an AI car's lane to steer around a hazard within 50 m ahead, or 0.
export function aiHazardOffset(car, T, arcade, lane = 0) {
  if (!arcade) return 0;
  const obs = arcade.obstacles();
  const ivs = [];
  let refLat = null;
  for (const o of obs) {
    const ahead = dS(T, car.s || 0, o.s);
    if (ahead < 2 || ahead > 50) continue;
    ivs.push([o.lat - o.r - 1.7, o.lat + o.r + 1.7]);
    if (refLat === null) refLat = T.line[idxAtS(T, o.s)] + lane;
  }
  if (!ivs.length) return aiCellOffset(car, T, arcade, lane);
  const lim = T.hw - 1.6;
  const base = clamp(refLat, -lim, lim);
  const blocked = (x) => ivs.some(([a, b]) => x > a && x < b);
  if (!blocked(base)) return 0;
  let best = null;
  for (const [a, b] of ivs) {
    for (const x of [a - 0.1, b + 0.1]) {
      if (x < -lim || x > lim || blocked(x)) continue;
      if (best === null || Math.abs(x - base) < Math.abs(best - base)) best = x;
    }
  }
  return best === null ? 0 : best - base;
}
