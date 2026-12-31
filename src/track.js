// Track geometry: the circuit centreline, its frame (tangent / normal), curvature,
// a racing line and a speed profile. Pure math, no DOM, so it also runs in Node tests.
import * as THREE from '../vendor/three.module.js';
import { P, latLimit, brakeDecel } from './physics.js';

// Defaults; each circuit can override width and runoff (see circuits.js).
export const TRACK_WIDTH = 14;            // metres of asphalt
export const RUNOFF = 11;                 // grass between track edge and barrier
export const WALL = TRACK_WIDTH / 2 + RUNOFF;

// The original circuit (metres, x/z plane). Start/finish is on the long bottom straight.
export const DEFAULT_LAYOUT = [
  [-250, 0], [100, 0], [420, 0], [520, 40], [550, 140], [500, 230],
  [400, 250], [320, 300], [330, 380], [420, 420], [520, 470], [540, 560],
  [480, 620], [400, 590], [250, 520], [100, 560], [-50, 620], [-200, 600],
  [-300, 520], [-320, 400], [-250, 320], [-150, 280], [-130, 200], [-220, 150],
  [-350, 120], [-400, 50], [-360, 5],
];

function layoutLength(layout) {
  let L = 0;
  for (let i = 0; i < layout.length; i++) {
    const [ax, az] = layout[i], [bx, bz] = layout[(i + 1) % layout.length];
    L += Math.hypot(bx - ax, bz - az);
  }
  return L * 1.05;
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// layout: closed list of [x, z] points. opts.start: [x, z] near the start/finish line.
export function buildTrack(layout = DEFAULT_LAYOUT, opts = {}) {
  const width = opts.width ?? TRACK_WIDTH, runoff = opts.runoff ?? RUNOFF;
  const start0 = opts.start ?? [100, 0];
  const samples = opts.samples ?? Math.round(layoutLength(layout) / 2.05);
  const curve = new THREE.CatmullRomCurve3(
    layout.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const pts = curve.getSpacedPoints(samples);
  pts.pop(); // closed curve repeats the first point
  const n = pts.length;
  const T = {
    n, hw: width / 2, width, runoff, wall: width / 2 + runoff, px: new Float64Array(n), pz: new Float64Array(n),
    tx: new Float64Array(n), tz: new Float64Array(n),
    nx: new Float64Array(n), nz: new Float64Array(n),
    s: new Float64Array(n), ang: new Float64Array(n),
    curv: new Float64Array(n), curvS: new Float64Array(n),
    line: new Float64Array(n), vmax: new Float64Array(n),
  };
  // Start the lap index on the straight, just after x = 100 (start/finish line).
  let start = 0, bd = Infinity;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(pts[i].x - start0[0], pts[i].z - start0[1]);
    if (d < bd) { bd = d; start = i; }
  }
  for (let i = 0; i < n; i++) {
    const p = pts[(i + start) % n];
    T.px[i] = p.x; T.pz[i] = p.z;
  }
  let L = 0;
  for (let i = 0; i < n; i++) {
    T.s[i] = L;
    const j = (i + 1) % n;
    L += Math.hypot(T.px[j] - T.px[i], T.pz[j] - T.pz[i]);
  }
  T.L = L; T.ds = L / n;
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    let tx = T.px[b] - T.px[a], tz = T.pz[b] - T.pz[a];
    const m = Math.hypot(tx, tz); tx /= m; tz /= m;
    T.tx[i] = tx; T.tz[i] = tz;
    T.nx[i] = -tz; T.nz[i] = tx;          // +n is to the driver's right
    T.ang[i] = Math.atan2(tz, tx);
  }
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    T.curv[i] = wrapAngle(T.ang[b] - T.ang[a]) / (2 * T.ds); // + = turning right
  }
  const smooth = (src, w) => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -w; k <= w; k++) sum += src[(i + k + n) % n];
      out[i] = sum / (2 * w + 1);
    }
    return out;
  };
  T.curvS = smooth(T.curv, 6);
  spaceSurface(T, opts);
  // Racing line: drift toward the inside of corners, widely smoothed.
  const wide = smooth(T.curv, 22);
  const lim = width / 2 - 2.2;
  for (let i = 0; i < n; i++) T.line[i] = Math.max(-lim, Math.min(lim, wide[i] * 650));
  T.line = smooth(T.line, 10);
  // Speed profile: corner limit from grip, then a backward pass for braking zones.
  const mu0 = P.MU * 0.96, gF = T.gravity, sm = T.mu;
  for (let i = 0; i < n; i++) {
    const c = Math.abs(T.curvS[i]) * (gF < 1 ? 0.97 : 0.9); // racing line opens the corner a little (less margin needed on Earth)
    const mu = sm ? mu0 * sm[i] : mu0;
    const den = c - mu * P.DF;
    T.vmax[i] = den <= 0 ? P.VTOP : Math.min(P.VTOP, Math.sqrt(mu * P.G * gF / den));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = (i + 1) % n;
      const v2 = T.vmax[j] ** 2 + 2 * brakeDecel(T.vmax[j], P, gF) * (sm ? sm[j] : 1) * 0.8 * T.ds;
      if (T.vmax[i] ** 2 > v2) T.vmax[i] = Math.sqrt(v2);
    }
  }
  T.latLimit = latLimit;
  T.theme = opts.theme ?? null;   // region theme id (impact.js picks barrier types from it)
  return T;
}

// Space circuits (circuits.js): gravity as a fraction of Earth's (T.gravity, default 1), polished-ice sectors
// as a per-sample grip factor (T.mu, only built when a circuit has them; edges eased over 25 m) and crests
// (T.crests) where fast cars take off. opts.surface: [[s0, s1, grip]], opts.crests: [{ at, angle, radius }],
// both in metres along the lap from the start line.
function spaceSurface(T, opts) {
  T.gravity = opts.gravity ?? 1;
  if (opts.surface && opts.surface.length) {
    const n = T.n, mu = new Float64Array(n).fill(1), ease = 25;
    for (const [a, b, g] of opts.surface) {
      for (let i = 0; i < n; i++) {
        let s = T.s[i];
        if (b > T.L && s < a) s += T.L;
        const inside = Math.min(s - a, b - s);
        if (inside <= -ease) continue;
        const k = Math.max(0, Math.min(1, (inside + ease) / (2 * ease)));
        mu[i] = Math.min(mu[i], 1 - (1 - g) * k * k * (3 - 2 * k));
      }
    }
    T.mu = mu;
  }
  if (opts.crests && opts.crests.length) {
    T.crests = opts.crests.map((c) => ({ s: ((c.at % T.L) + T.L) % T.L, angle: c.angle ?? 0.06, radius: c.radius ?? 60, maxAir: c.maxAir }));
  }
}

// Nearest centreline sample to (x, z). With a hint, searches a local window.
export function locate(T, x, z, hint = -1) {
  const n = T.n;
  let best = 0, bd = Infinity;
  if (hint < 0) {
    for (let i = 0; i < n; i++) {
      const d = (x - T.px[i]) ** 2 + (z - T.pz[i]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
  } else {
    for (let k = -40; k <= 40; k++) {
      const i = (hint + k + n) % n;
      const d = (x - T.px[i]) ** 2 + (z - T.pz[i]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
  }
  const dx = x - T.px[best], dz = z - T.pz[best];
  const along = dx * T.tx[best] + dz * T.tz[best];
  const lat = dx * T.nx[best] + dz * T.nz[best];
  const s = (((T.s[best] + along) % T.L) + T.L) % T.L;
  return { i: best, lat, s };
}

export const pointAt = (T, i, lat = 0) => {
  i = ((i % T.n) + T.n) % T.n;
  return { x: T.px[i] + T.nx[i] * lat, z: T.pz[i] + T.nz[i] * lat, ang: T.ang[i] };
};

export const indexAtS = (T, s) => Math.floor((((s % T.L) + T.L) % T.L) / T.ds) % T.n;

export { wrapAngle };
