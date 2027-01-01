// Tyre condition for every vehicle: tread wear, flat spots from lock-ups, a little heat, and punctures.
// physics.js calls in from its `// TYRES` hooks: tyreGrip() before the forces (grip, braking, pull, the
// puncture speed cap) and tyreStep() after them (wear, flat spots, puncture odds); tyreHit() on contacts.
// The same physics runs for the player and for every computer driver, on cars, bikes and trucks.
//
// State (c.tyres, fixed size, made once in makeCar): wheels 0 FL, 1 FR, 2 RL, 3 RR (bikes: 0 front, 1 rear)
//   wear 0..1 tread used · flat 0..1 flat-spot severity · temp 0..1 (0.35 working, > 0.75 overheating)
//   punct 0/1 · puncT s since the puncture. Nothing here renews tyres: repairs (fixParts), the R reset
//   and the Arcade lap fix leave them alone; only a pit stop (freshTyres) does. A punctured car that stays out limps home.
//
// Causes
//   wear   slip energy: sliding past the tyre's peak slip angle (exF / exR), wheelspin, lock-ups, distance,
//          kerbs; scaled by load (gravity T.gF) and surface grip (T.mu) when a circuit sets them.
//   flat   a lock-up (c.lockup) held past LOCK_T grows a flat spot on the locked wheel (the inside front for
//          a car or truck, the front for a bike), faster when locked harder and at speed; trucks x1.8.
//   punct  a hazard rate from deep flat spots under more hard braking, big lock-ups over kerbs, very worn
//          tread, plus a chance on heavy impacts on that corner (impact band and contact point). Rolled
//          on a per-car seeded generator (seedTyres per race), so a race replays the same way.
// Effects
//   wear costs up to WEAR_GRIP (12%) of that wheel's grip; a flat spot shakes (a small grip and steering
//   wobble at wheel-rotation rate, growing with speed) and costs some braking; a puncture drops that
//   wheel's grip, pulls the car to that side and caps the speed (car ~135 km/h). Bikes: a front puncture
//   makes the steering weave, a rear one lets the rear slide; abuse on a punctured bike lowsides it.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---- tuning (per vehicle kind) -----------------------------------------------------------------------
export const TYRE = {
  WEAR_GRIP: 0.12,      // grip lost at wear 1
  KD: 1.3e-6,           // wear per metre (a gentle lap of ~4 km: ~0.005)
  KS: 0.0008,           // wear /s from working slip near the limit, per (slip - 0.75)^2 at 40 m/s
  KX: 0.0015,           // wear /s per unit of slip past the peak (a slide), at 40 m/s
  KL: 0.030,            // wear /s at full lock-up, at 40 m/s
  KW: 0.022,            // wear /s from wheelspin (drive past the traction circle)
  KK: 0.0016,           // wear /s riding a kerb at 40 m/s
  LOCK_ON: 0.3,         // c.lockup above this counts as locked
  LOCK_T: 0.12,         // seconds locked before the flat spot starts
  KF: 0.55,             // flat spot growth /s at full lock-up and 40 m/s
  FLAT_BRAKE: 0.1,      // braking lost with a full flat spot on the axle
  FLAT_SHAKE: 0.05,     // grip wobble amplitude at a full flat spot (fraction), and steering below
  FLAT_STEER: 0.006,
  HF: 0.45,             // puncture hazard /s from a flat spot past FLAT_P, under hard braking
  FLAT_P: 0.3,
  HW: 0.6,              // hazard /s from tread past WEAR_P
  WEAR_P: 0.72,
  HK: 0.05,             // hazard /s locking up over a kerb, at full lock and 40 m/s
  PUNCT_GRIP: 0.5,      // grip left on a punctured wheel
  PUNCT_PULL: 0.028,    // rad of steering pull toward the punctured side
  PUNCT_DRAG: 0.5,      // m/s^2 of extra rolling drag per punctured wheel
  SHRED_T: 2.5,         // s after the puncture: the rubber is gone, the rim sparks
};
const KIND = {
  car:   { n: 4, cap: 37.5, flatK: 1.0, wearK: 1.0 },    // cap 135 km/h on a punctured tyre
  truck: { n: 4, cap: 25,   flatK: 1.8, wearK: 1.15 },   // 90 km/h; 5.3 t flat-spots fast
  bike:  { n: 2, cap: 31,   flatK: 1.2, wearK: 0.9, capR: 33, pg: 0.75 },   // ~112 km/h front, ~119 rear
  stock: { n: 4, cap: 36,   flatK: 1.25, wearK: 1.1 },  // STOCK: 130 km/h; 1.55 t on hard tyres
};
export const tyreKind = (kind) => KIND[kind] || KIND.car;

// ---- state -------------------------------------------------------------------------------------------
export function makeTyres(kind = 'car', seed = 1) {
  const K = tyreKind(kind);
  const ty = {
    kind: KIND[kind] ? kind : 'car', n: K.n,
    wear: new Float64Array(K.n), flat: new Float64Array(K.n), temp: new Float64Array(K.n).fill(0.25),
    punct: new Uint8Array(K.n), puncT: new Float64Array(K.n), lockT: new Float64Array(K.n),
    rs: 1, hitCool: 0, lastVn: 0,
    // read by physics this step (tyreGrip): axle grip factors, braking factor, steering pull, drive cut, drag
    gF: 1, gR: 1, brk: 1, pull: 0, driveK: 1, drag: 0, cap: Infinity,
    // events for the game (main consumes and clears): wheel index or -1
    evFlat: -1, evPunct: -1, flatOn: -1, lock: 0,
    // totals for tests and the HUD
    lockSecs: 0, punctures: 0,
  };
  seedTyres(ty, seed);
  return ty;
}
// Seed the puncture generator (main: once per race from the race seed; tests: a fixed number).
export function seedTyres(cOrTy, seed) {
  const ty = cOrTy && cOrTy.tyres ? cOrTy.tyres : cOrTy;
  if (!ty) return;
  ty.rs = ((seed >>> 0) ^ 0x6d2b79f5) >>> 0 || 1;
}
// mulberry32 on the car's own state: deterministic, no allocation
function rnd(ty) {
  let a = (ty.rs = (ty.rs + 0x6d2b79f5) >>> 0);
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}
const isFront = (ty, w) => (ty.n === 2 ? w === 0 : w < 2);
const sideOf = (ty, w) => (ty.n === 2 ? 0 : w % 2 ? 1 : -1);   // + = right
export const WHEEL_NAMES = { car: ['front-left', 'front-right', 'rear-left', 'rear-right'], bike: ['front', 'rear'] };
export const wheelName = (kind, w) => (kind === 'bike' ? WHEEL_NAMES.bike : WHEEL_NAMES.car)[w] || 'tyre';
export const wheelLabel = (kind, w) => { const s = wheelName(kind, w); return s.charAt(0).toUpperCase() + s.slice(1); };

// ---- before the forces: what the tyres can give this step ---------------------------------------------
// Fills ty.gF / ty.gR (axle grip factors), ty.brk (braking), ty.pull (rad), ty.driveK (puncture speed cap),
// ty.drag (m/s^2). Uses the wear / flat / puncture state from the previous step.
export function tyreGrip(c, S, sp) {
  const ty = c.tyres;
  if (!ty) return null;
  const n = ty.n, K = tyreKind(ty.kind), Y = TYRE;
  const spk = clamp(sp / 40, 0, 1.6);
  let gF = 0, gR = 0, fF = 0, fR = 0, pull = 0, nP = 0, cap = Infinity;
  for (let w = 0; w < n; w++) {
    let g = 1 - Y.WEAR_GRIP * ty.wear[w];
    if (ty.temp[w] > 0.75) g *= 1 - 0.12 * (ty.temp[w] - 0.75);         // overheated rubber
    const fl = ty.flat[w];
    if (fl > 0.02) {
      // the flat spot hits the road once a wheel turn: a short grip dip and a kick in the steering
      const ph = Math.sin((c.wheelRot || 0) + w * 1.7);
      g *= 1 - Y.FLAT_SHAKE * fl * spk * (0.5 + 0.5 * ph);
      if (isFront(ty, w)) pull += Y.FLAT_STEER * fl * spk * ph;
    }
    if (ty.punct[w]) {
      // on the rim once the rubber is gone; a bike's one tyre is the whole axle, so it keeps more (K.pg)
      g *= (K.pg || Y.PUNCT_GRIP) * (ty.puncT[w] > Y.SHRED_T ? 0.85 : 1);
      nP++;
      const cw = ty.n === 2 && w === 1 ? K.capR || K.cap : K.cap;
      if (cw < cap) cap = cw;
      if (ty.n === 4) pull += sideOf(ty, w) * Y.PUNCT_PULL * (isFront(ty, w) ? 1 : 0.7) * clamp(sp / 15, 0, 1);
      else if (w === 0) pull += 0.035 * clamp(sp / 20, 0, 1.5) * Math.sin((c.t || 0) * 7.3) * (0.6 + 0.4 * Math.sin((c.t || 0) * 2.1));   // bike: the front weaves
    }
    if (isFront(ty, w)) { gF += g; fF = Math.max(fF, fl); } else { gR += g; fR = Math.max(fR, fl); }
  }
  const half = n === 2 ? 1 : 2;
  ty.gF = gF / half; ty.gR = gR / half;
  ty.brk = 1 - Y.FLAT_BRAKE * 0.5 * (fF + fR) - 0.08 * nP;
  ty.pull = pull;
  ty.cap = cap;
  ty.driveK = cap < Infinity ? clamp((cap - sp) / 1.5, 0, 1) : 1;
  ty.drag = nP ? Y.PUNCT_DRAG * nP + (sp > cap + 1 ? 2.5 : 0) : 0;
  return ty;
}

// ---- after the forces: wear, flat spots, heat, puncture odds ------------------------------------------
// io: { sp, brakeIn, lock (c.lockup or the bike's front lock), exF, exR, xF, xR (|slip| / peak), spin
//       (traction use, 1 = at the limit), ay (lateral accel, + = right), kerb, steer } — one reused object.
// Returns true when a bike should go down (abused on a punctured tyre).
export function tyreStep(c, T, dt, io) {
  const ty = c.tyres;
  if (!ty) return false;
  const Y = TYRE, K = tyreKind(ty.kind), n = ty.n;
  const sp = io.sp, spk = sp / 40;
  // load: lower gravity (space circuits) and slicker surfaces put less energy into the rubber
  // T.gravity (space circuits) is a number; T.mu is a per-sample array (polished ice), read at the car's sample
  const g = T ? (T.gravity ?? T.gF ?? 1) : 1, m = T && T.mu ? (typeof T.mu === 'number' ? T.mu : T.mu[c.idx] ?? 1) : 1;
  const load = clamp(g, 0.1, 2) * clamp(m, 0.1, 1.5);
  const lock = io.lock > Y.LOCK_ON ? io.lock : 0;
  ty.lock = lock;
  if (lock) ty.lockSecs += dt;
  if (ty.hitCool > 0) ty.hitCool = Math.max(0, ty.hitCool - dt);
  // which front wheel locks: the inside one in a turn (less load), else both
  const inside = n === 4 ? (io.steer > 0.02 ? 1 : io.steer < -0.02 ? 0 : -1) : 0;
  const outsideR = io.ay > 0 ? -1 : 1;   // lateral accel to the right: the left tyres carry the load
  let h = 0, crash = false;
  for (let w = 0; w < n; w++) {
    const front = isFront(ty, w);
    const x = front ? io.xF : io.xR, ex = front ? io.exF : io.exR;
    const side = sideOf(ty, w);
    const share = n === 4 ? (side === outsideR ? 1.3 : 0.7) * clamp(Math.abs(io.ay) / 8, 0, 1) + (1 - clamp(Math.abs(io.ay) / 8, 0, 1)) : 1;
    const wl = front && lock ? (inside < 0 || n === 2 || w === inside ? 1 : 0.35) : 0;
    const e = Math.max(0, x - 0.75);
    let dw = Y.KD * sp
      + load * spk * (Y.KS * e * e * share + Y.KX * Math.min(1.5, ex) * share + Y.KL * lock * wl)
      + (!front || n === 2 && w === 1 ? Y.KW * Math.max(0, io.spin - 0.85) * clamp(sp / 10, 0.3, 1) : 0)
      + (io.kerb ? Y.KK * spk : 0);
    // heat: slip energy in, cooling toward the working temperature
    const heat = load * spk * (0.015 * e + 0.04 * Math.min(1.5, ex) + 0.2 * lock * wl);
    ty.temp[w] = clamp(ty.temp[w] + (heat - 0.12 * (ty.temp[w] - 0.3)) * dt, 0, 1);
    if (ty.temp[w] > 0.7) dw *= 1 + (ty.temp[w] - 0.7);
    if (ty.punct[w]) { ty.puncT[w] += dt; dw = 0; }
    ty.wear[w] = Math.min(1, ty.wear[w] + dw * K.wearK * dt);
    // flat spots
    if (wl > 0 && sp > 4) {
      ty.lockT[w] += dt;
      if (ty.lockT[w] > Y.LOCK_T) {
        if (ty.flatOn !== w && ty.lockT[w] - dt <= Y.LOCK_T && !ty.punct[w]) ty.evFlat = w;   // a new flat-spotting lock-up
        ty.flatOn = w;
        ty.flat[w] = Math.min(1, ty.flat[w] + Y.KF * K.flatK * lock * wl * clamp(spk, 0.15, 1.8) * clamp(load, 0.3, 1.5) * dt);
      }
    } else {
      ty.lockT[w] = 0;
      if (ty.flatOn === w) ty.flatOn = -1;
    }
    if (ty.punct[w]) continue;
    // puncture hazard (per second) for this wheel
    const fp = ty.flat[w] - Y.FLAT_P;
    let hw = 0;
    if (fp > 0) hw += Y.HF * fp * fp * (io.brakeIn > 0.4 ? io.brakeIn * (1 + 3 * lock * wl) : 0.1) * clamp(spk, 0, 1.5);
    const wp = ty.wear[w] - Y.WEAR_P;
    if (wp > 0) hw += Y.HW * wp * wp * clamp(spk, 0, 1.5) / ((1 - Y.WEAR_P) * (1 - Y.WEAR_P));
    if (io.kerb && wl > 0) hw += Y.HK * lock * clamp(spk, 0, 1.5);
    if (hw > 0) { h += hw; if (rnd(ty) < hw * dt) puncture(ty, w); }
  }
  // a bike abused on a punctured tyre goes down (the crash classifier makes it a lowside)
  if (n === 2 && (ty.punct[0] || ty.punct[1]) && sp > 24) {
    // front: a big handful of brake at a big lean angle, or the front washing out; rear: a big slide
    const abuse = ty.punct[0] ? (io.brakeIn > 0.8 ? clamp((Math.abs(io.lean || 0) - 0.6) / 0.3, 0, 1) : 0) + Math.max(0, io.exF - 0.6) * 1.5
      : Math.max(0, io.exR - 1.0) * 1.5;
    if (abuse > 0.3 && rnd(ty) < (abuse - 0.3) * 2 * dt) crash = true;
  }
  ty.h = h;
  return crash;
}
function puncture(ty, w) {
  if (ty.punct[w]) return;
  ty.punct[w] = 1; ty.puncT[w] = 0; ty.punctures++;
  ty.evPunct = w;
}
// A new set of tyres (a pit stop: src/pits.js calls this). Resets every wheel's wear, flat spot, heat and
// puncture; the mesh un-deflates and the shred flaps and rim sparks stop on the next frame (they read this state).
// Nothing else calls it: repairs, the R reset and the Arcade lap fix never renew tyres.
export function freshTyres(c) {
  const ty = c && c.tyres;
  if (!ty) return;
  ty.wear.fill(0); ty.flat.fill(0); ty.temp.fill(0.25); ty.punct.fill(0); ty.puncT.fill(0); ty.lockT.fill(0);
  ty.flatOn = -1; ty.lock = 0; ty.evFlat = -1; ty.evPunct = -1; ty.hitCool = 0; ty.lastVn = 0;
  ty.gF = 1; ty.gR = 1; ty.brk = 1; ty.pull = 0; ty.driveK = 1; ty.drag = 0; ty.cap = Infinity;
}
// Worth a pit stop: any puncture, or a tyre worn to 80% or more.
export function tyreNeedsPit(c) {
  const ty = c && c.tyres;
  if (!ty) return false;
  for (let w = 0; w < ty.n; w++) if (ty.punct[w] || ty.wear[w] >= 0.8) return true;
  return false;
}
// Force a puncture (tests, debug).
export function forcePuncture(c, w = 0) { if (c.tyres) puncture(c.tyres, clamp(w | 0, 0, c.tyres.n - 1)); }

// A contact on this vehicle: vn normal speed (m/s), (f, l) contact point in the car frame (+ forward / + right).
// A heavy hit on a corner can cut that tyre; any hit scuffs a little tread.
export function tyreHit(c, vn, f, l) {
  const ty = c.tyres;
  if (!ty || !(vn > 4)) return;
  if (ty.hitCool > 0 && vn < ty.lastVn + 3) return;
  ty.hitCool = 0.3; ty.lastVn = vn;
  let w = -1;
  if (ty.n === 2) w = f > 0.35 ? 0 : f < -0.35 ? 1 : -1;
  else {
    const fx = ty.kind === 'truck' ? 1.85 : ty.kind === 'stock' ? 1.4 : 1.8, lx = ty.kind === 'truck' ? 1.1 : 0.85, reach = ty.kind === 'truck' ? 1.3 : 1.0;   // STOCK: 2.8 m wheelbase
    let best = reach;
    for (let k = 0; k < 4; k++) {
      const d = Math.hypot(f - (k < 2 ? fx : -fx), l - (k % 2 ? lx : -lx));
      if (d < best) { best = d; w = k; }
    }
  }
  if (w < 0) return;
  ty.wear[w] = Math.min(1, ty.wear[w] + 0.004 * (vn - 4));
  if (ty.punct[w]) return;
  // Hit 4-12 m/s: up to 1%; Heavy 12-25: 8-30%; Big 25+: 35-70%. A car already on a puncture is less likely
  // to lose a second tyre (it is already slow, and two flat tyres would leave it undriveable).
  let p = vn < 12 ? 0.01 * (vn - 4) / 8 : vn < 25 ? 0.08 + 0.22 * (vn - 12) / 13 : Math.min(0.7, 0.35 + 0.02 * (vn - 25));
  for (let k = 0; k < ty.n; k++) if (ty.punct[k]) p *= 0.3;
  if (rnd(ty) < p) puncture(ty, w);
}

// ---- reading it (HUD, AI, assist) ---------------------------------------------------------------------
// Summary of a vehicle's tyres, written into one object per car (no allocation after the first call):
//   { wear (worst), wearAvg, flat (worst), flatWheel, punct (count), punctWheel, temp (hottest), lock, n, kind }
export function tyreState(c) {
  const ty = c && c.tyres;
  if (!ty) return null;
  const s = ty.sum || (ty.sum = { wear: 0, wearAvg: 0, flat: 0, flatWheel: -1, punct: 0, punctWheel: -1, temp: 0, lock: 0, n: ty.n, kind: ty.kind, wheels: ty });
  let wm = 0, wa = 0, fm = 0, fw = -1, pc = 0, pw = -1, tm = 0;
  for (let w = 0; w < ty.n; w++) {
    wa += ty.wear[w]; if (ty.wear[w] > wm) wm = ty.wear[w];
    if (ty.flat[w] > fm) { fm = ty.flat[w]; fw = w; }
    if (ty.punct[w]) { pc++; if (pw < 0) pw = w; }
    if (ty.temp[w] > tm) tm = ty.temp[w];
  }
  s.wear = wm; s.wearAvg = wa / ty.n; s.flat = fm; s.flatWheel = fw; s.punct = pc; s.punctWheel = pw; s.temp = tm; s.lock = ty.lock;
  return s;
}
// Lock-up risk 0..1 for a driver aid ("Easy on the brakes: flat spot risk"): how close this braking is to
// building (or deepening) a flat spot. inp: the input about to be used (brake, steer), optional.
export function lockupRisk(c, inp) {
  const ty = c && c.tyres;
  if (!ty) return 0;
  const brake = inp ? clamp(inp.brake || 0, 0, 1) : clamp(c.input?.brake || 0, 0, 1);
  const sp = Math.abs(c.v || 0);
  if (brake <= 0 || sp < 8) return 0;
  // physics lock-up demand: brake x (0.55 + 4 |steer|) past 0.85 locks (physics.js)
  const steer = Math.abs(c.steer || 0);
  const demand = brake * (0.55 + Math.min(1.2, steer * 4));
  let r = clamp((demand - 0.7) / 0.4, 0, 1);
  if (ty.n === 2) r = Math.max(r, clamp((brake - 0.85) / 0.15, 0, 1) * clamp((Math.abs(c.lean || 0) - 0.15) / 0.3, 0, 1));
  r = Math.max(r, clamp(c.lockup || 0, 0, 1));
  const s = tyreState(c);
  return clamp(r * clamp(sp / 30, 0.3, 1) * (1 + s.flat), 0, 1);
}

// ---- replay storage: one float per car (an exact integer < 2^24 in a Float32) ----------------------------
// Per wheel 6 bits: wear 0..7 (3 bits) | flat spot 0..3 (2 bits) | punctured (1 bit). The time since a puncture
// is rebuilt on playback from when the bit first shows (a seek onto an old puncture shows it shredded).
export function packTyres(ty) {
  if (!ty) return 0;
  let v = 0;
  for (let w = 0; w < ty.n; w++) {
    const x = Math.round(ty.wear[w] * 7) | (Math.round(ty.flat[w] * 3) << 3) | (ty.punct[w] ? 32 : 0);
    v += x * (1 << (6 * w));
  }
  return v;
}
// t: replay time (s), for the time since each puncture
export function unpackTyres(ty, v, t = 0) {
  const seek = !(ty._lastT !== undefined && t >= ty._lastT - 1e-6 && t - ty._lastT < 0.5);
  if (!ty._pAt) ty._pAt = new Float64Array(ty.n);
  for (let w = 0; w < ty.n; w++) {
    const x = Math.floor(v / (1 << (6 * w))) & 63;
    ty.wear[w] = (x & 7) / 7; ty.flat[w] = ((x >> 3) & 3) / 3;
    const p = x & 32 ? 1 : 0;
    if (p && !ty.punct[w]) ty._pAt[w] = seek ? t - 10 : t;   // new on screen: fresh while playing, old after a seek
    else if (p && seek && t < ty._pAt[w]) ty._pAt[w] = t - 10;
    ty.punct[w] = p; ty.puncT[w] = p ? Math.max(0, t - ty._pAt[w]) : 0;
  }
  ty._lastT = t;
  return ty;
}

// ---- HUD: tyre marks layered on the damage diagram (feel.js diagramSvg, viewBox 0 0 40 72) ---------------
// data-t="w": the tyre outline (class: tw0 fresh, tw1 worn, tw2 badly worn, punct); data-f="w": flat-spot bar.
const HUD_WHEELS = {
  car: [[5, 11, 7, 10], [28, 11, 7, 10], [4, 47, 8, 12], [28, 47, 8, 12]],
  truck: [[3, 8, 5, 9], [32, 8, 5, 9], [3, 44, 5, 14], [32, 44, 5, 14]],
  bike: [[17, 3, 6, 15], [17, 52, 6, 16]],
};
export function tyreSvg(kind) {
  const W = HUD_WHEELS[kind] || HUD_WHEELS.car;
  let s = '';
  W.forEach(([x, y, w, h], k) => {
    s += `<rect data-t="${k}" x="${x - 0.9}" y="${y - 0.9}" width="${w + 1.8}" height="${h + 1.8}" rx="1.2"/>`;
    s += `<path data-f="${k}" d="M${x - 1.6} ${y + h / 2}h${w + 3.2}"/>`;
  });
  return s;
}
export const withTyres = (svg, kind) => svg.replace('</svg>', `${tyreSvg(kind)}</svg>`);
// Class for a wheel's outline: green -> amber -> red by wear, flashing red when punctured.
export function tyreClass(ty, w) {
  if (ty.punct[w]) return 'punct';
  const x = ty.wear[w];
  return x < 0.3 ? 'tw0' : x < 0.6 ? 'tw1' : 'tw2';
}

// ---- particles: lock-up puffs, shredded rubber, rim sparks (any vehicle, live or replay) ----------------
const SMOKE = { r: 0.85, g: 0.86, b: 0.87 }, RUBBER = { r: 0.09, g: 0.085, b: 0.08 };
const SPARK = { r: 1, g: 0.7, b: 0.28 }, SPARK2 = { r: 1, g: 0.95, b: 0.69 };
// wheel positions in the vehicle frame (forward, right)
const WPOS = { car: [[1.8, -0.85], [1.8, 0.85], [-1.8, -0.8], [-1.8, 0.8]], truck: [[1.85, -1.1], [1.85, 1.1], [-1.85, -1.08], [-1.85, 1.08]],
  stock: [[1.4, -0.82], [1.4, 0.82], [-1.4, -0.82], [-1.4, 0.82]],   // STOCK
  bike: [[0.7, 0], [-0.7, 0]] };
export function emitTyreFx(fx, c, low = false) {
  const ty = c.tyres;
  if (!fx || !fx.smoke || !ty || c.fallen > 0) return;
  const P = WPOS[ty.kind] || WPOS.car;
  const ch = Math.cos(c.h), sh = Math.sin(c.h), v = c.v || 0, sp = Math.abs(v);
  // lock-up: a puff off the locked wheel (on top of the general slide smoke)
  if (ty.flatOn >= 0 && sp > 6 && Math.random() < (low ? 0.35 : 0.8)) {
    const [f, l] = P[ty.flatOn];
    const x = c.x + ch * f - sh * l, z = c.z + sh * f + ch * l;
    fx.smoke.emit(x, 0.25, z, ch * v * 0.15 + (Math.random() - 0.5), 0.5 + Math.random() * 0.6, sh * v * 0.15 + (Math.random() - 0.5),
      1.1 + Math.random() * 0.8, 0.7, 3.8, 0, SMOKE, 0.38);
  }
  for (let w = 0; w < ty.n; w++) {
    if (!ty.punct[w] || sp < 3) continue;
    const [f, l] = P[w];
    const x = c.x + ch * f - sh * l, z = c.z + sh * f + ch * l, t = ty.puncT[w];
    if (t < Y_SHRED) {
      // the tyre coming apart: black rubber bits thrown off the tread
      if (Math.random() < (low ? 0.25 : 0.6)) {
        fx.smoke.emit(x, 0.3, z, ch * v * 0.5 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2.5, sh * v * 0.5 + (Math.random() - 0.5) * 3,
          0.6 + Math.random() * 0.4, 0.13, 0.02, 9.8, RUBBER, 0.95);
      }
      if (Math.random() < 0.3) fx.smoke.emit(x, 0.25, z, 0, 0.4, 0, 0.9, 0.5, 2.2, 0, SMOKE, 0.2);
    } else if (fx.sparks && Math.random() < (low ? 0.35 : 0.75) * Math.min(1, sp / 15)) {
      // running on the rim: a shower of sparks off the road behind the wheel
      const n = low ? 1 : 2;
      for (let k = 0; k < n; k++) {
        fx.sparks.emit(x - ch * 0.3, 0.06, z - sh * 0.3, ch * v * 0.55 + (Math.random() - 0.5) * 4, 0.6 + Math.random() * 2.2,
          sh * v * 0.55 + (Math.random() - 0.5) * 4, 0.18 + Math.random() * 0.3, 0.14, -0.06, 12, Math.random() < 0.6 ? SPARK : SPARK2, 1);
      }
    }
  }
}
const Y_SHRED = TYRE.SHRED_T;

// ---- meshes: a punctured tyre squashes flat, then the rubber shreds off and the wheel runs on its rim ----
// Called from the car / truck / bike mesh updates (live cars and replay proxies). THREE is passed in so this
// module stays free of three.js for the node tests. The shred flaps are made only for a punctured wheel.
let SHRED = null;
function shredGroup(THREE, host, r, n = 3) {
  if (!SHRED) {
    const geo = new THREE.BoxGeometry(0.22, 0.016, 0.08);
    geo.translate(-0.11, 0, 0);   // hinged at one end
    SHRED = { geo, mat: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9, metalness: 0 }) };
  }
  const g = new THREE.Group();
  for (let k = 0; k < n; k++) {
    const arm = new THREE.Group(); arm.rotation.z = (k * Math.PI * 2) / n + 0.4; g.add(arm);
    const m = new THREE.Mesh(SHRED.geo, SHRED.mat); m.position.set(0, r, (k - 1) * 0.06); arm.add(m);
  }
  host.add(g);
  return g;
}
// One wheel. holder: scaled and lowered so the tyre still meets the road; spinner: the flaps ride on it.
// squash: the tyre sits on a non-spinning holder (car, truck) and can go oval; bikes scale uniformly.
function poseWheel(THREE, holder, spinner, r, ty, w, t, squash) {
  if (!holder) return;
  const u = holder.userData;
  if (u.ty0 === undefined) u.ty0 = holder.position.y;
  const p = !!(ty && w < ty.n && ty.punct[w]), pt = p ? ty.puncT[w] : 0;
  let sx = 1, sy = 1;
  if (p) {
    if (pt < TYRE.SHRED_T) { const k = Math.min(1, pt / 0.8); sy = 1 - (squash ? 0.26 : 0.12) * k; sx = squash ? 1 : sy; }
    else sx = sy = 0.74;     // the rubber is gone: rim only
  }
  if (holder.scale.x !== sx || holder.scale.y !== sy) {
    holder.scale.set(sx, sy, squash ? 1 : sy);
    holder.position.y = u.ty0 - r * (1 - sy);
  }
  // shredded rubber flapping off the rim for a few seconds
  const want = p && pt > 0.4 && pt < 9;
  if (want && !u.shred) u.shred = shredGroup(THREE, spinner, r * 0.8);
  if (u.shred) {
    u.shred.visible = want;
    if (want) {
      const f = pt < TYRE.SHRED_T ? 0.7 : Math.max(0.05, 1 - (pt - TYRE.SHRED_T) / 6.5);
      const ch = u.shred.children;
      for (let k = 0; k < ch.length; k++) {
        const m = ch[k].children[0];
        m.rotation.y = (0.4 + 0.6 * Math.abs(Math.sin(t * 29 + k * 2.1))) * 1.2 * f;   // flung outward, flapping
        m.scale.x = 0.5 + f;
      }
    }
  }
}
// car + truck: userData.wheels [FR, FL, RR, RL] {pivot, spin}; bike: userData.frontSpin / rearSpin
export function poseTyres(mesh, c, THREE) {
  const d = mesh.userData, ty = c.tyres || null, t = (c.t || 0) + (c.wheelRot || 0) * 0.25;   // replay proxies have no clock: the wheel turning drives the flaps
  if (!ty && !d._tyPosed) return;
  d._tyPosed = true;
  if (d.frontSpin && d.rearSpin) {
    poseWheel(THREE, d.frontSpin, d.frontSpin, 0.31, ty, 0, t, false);
    poseWheel(THREE, d.rearSpin, d.rearSpin, 0.31, ty, 1, t, false);
    return;
  }
  if (!d.wheels) return;
  const r = d.kind === 'truck' ? 0.52 : 0.36;
  for (let k = 0; k < d.wheels.length && k < 4; k++) poseWheel(THREE, d.wheels[k].pivot, d.wheels[k].spin, r, ty, k ^ 1, t, true);
}
