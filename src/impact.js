// Impact model: severity bands, barrier types, per-class contact numbers, part breakage, bike crash
// types and the rider's ragdoll-lite slide. Pure functions on plain objects (no DOM, no three.js), so
// node tests can check every invariant. physics.js calls into this from its `// IMPACT` blocks.
//
// Contract read by the rest of the game (main, effects, commentary, replay, meshes):
//   c.impact    = { strength, x, z, kind, vn, vt, nx, nz, part, barrier, sev, band }
//                 strength = vn / 30 (as before); sev = (vn - 1.5) / 28.5 clamped; band 0..4 =
//                 none / Touch / Hit / Heavy / Big; (nx, nz) = world unit normal pointing from the car
//                 into what it hit; barrier = BARRIERS key or null for vehicle contacts.
//   c.crashType = 'lowside' | 'highside' | null (bikes; set when the rider comes off, null on remount)
//   c.kick      = { pitch, roll, head } impulse for the animation springs: pitch + = nose down,
//                 roll + = right side down (rad/s), head + = to the driver's right (m/s). It decays
//                 exponentially (KICK_TAU) in the physics step; c.kickSeq counts kicks, so a spring
//                 can take each kick once (add to its velocity when kickSeq changes).
//   c.partsLost = { frontEndplate, frontWing, rearWing, wheelFL, wheelFR, wheelRL, wheelRR, sidepodL,
//                   sidepodR, fairing, bumper, panelL, panelR }: true once broken (each breaks once).
//   c.rollover  = { dir, t } (trucks, only when tripped) for the animation; physics does not roll.
//
// Numbers and their sources: agent-skills racing-impact-realism (SKILL.md + references/sources.md).

import { THEMES } from './themes.js';

const G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---- severity ---------------------------------------------------------------------------------
export const BANDS = ['none', 'touch', 'hit', 'heavy', 'big'];
export const BAND_V = [1.5, 4, 12, 25];             // band edges on vn (m/s)
export const sevOf = (vn) => clamp((vn - 1.5) / 28.5, 0, 1);
export function bandOf(vn) {
  if (!(vn >= BAND_V[0])) return 0;
  if (vn < BAND_V[1]) return 1;
  if (vn < BAND_V[2]) return 2;
  if (vn < BAND_V[3]) return 3;
  return 4;
}

// ---- barriers ---------------------------------------------------------------------------------
// e restitution, mu contact friction, crush presented stopping distance (m) with its band, g50 the
// presented mean decel band at 50 m/s (from the table in the skill).
export const BARRIERS = {
  concrete: { e: 0.30, mu: 0.40, crush: 0.45, crushBand: [0.3, 0.6], g50: [200, 400] },
  armco:    { e: 0.25, mu: 0.50, crush: 0.90, crushBand: [0.6, 1.2], g50: [100, 200] },
  safer:    { e: 0.18, mu: 0.35, crush: 0.80, crushBand: [0.6, 1.0], g50: [130, 210] },  // steel + foam wall
  tyres:    { e: 0.12, mu: 0.70, crush: 1.40, crushBand: [1.0, 1.8], g50: [70, 130] },
  blocks:   { e: 0.08, mu: 0.50, crush: 2.20, crushBand: [1.5, 3.0], g50: [40, 85] },     // plastic energy blocks
};
export const BARRIER_IDS = Object.keys(BARRIERS);
// mean presented decel in g for a hit at vn into barrier type b
export const meanG = (vn, b) => (vn * vn) / (2 * (BARRIERS[b] || BARRIERS.concrete).crush * G);

// Legacy contact numbers (what every contact used before): kept for Touch-band contacts so light
// rubbing and kerb-kisses behave exactly as they always did, then blended to the table by the Hit band.
const LEGACY = { eWall: 0.2, muWall: 0.45, eCar: 0.3, muCar: 0.25 };
const blendK = (vn) => { const x = clamp((vn - BAND_V[1]) / (BAND_V[2] - BAND_V[1]), 0, 1); return x * x * (3 - 2 * x); };

// Per vehicle class: contact numbers, single-impact yaw cap (rad/s), part break speeds (m/s at the part).
export const IMPACT_CLASS = {
  car: {
    kind: 'car', e: 0.25, mu: 0.25, yawCap: 7,
    parts: { frontEndplate: 10, frontWing: 20, wheel: 24, rearWing: 20, sidepod: 15 },
    bend: 12,                  // DAMAGE: a corner hit from this speed bends the wheel (c.wheelDamage), below the break speed
    kick: 0.5, head: 0.6,
    // rear-quarter tap: from v0 m/s with a sideways share >= lat, the rear lets go for t0 + tk * vn s
    tapSpin: { v0: 3, lat: 0.25, t0: 0.3, tk: 0.08 },
  },
  bike: {
    kind: 'bike', e: 0.25, mu: 0.3, yawCap: 3,
    parts: { fairing: 14, fork: 13 },   // DAMAGE: a front hit bends the fork
    kick: 0.7, head: 0.8,
    highsideImpactV: 22,       // a vehicle hit this hard launches the rider (thrown, highside-like)
    pHighside: 0.19,           // ambiguous cause: ~75 / 18 / 7 lowside / highside / other, other -> lowside
  },
  truck: {
    kind: 'truck', e: 0.10, mu: 0.6, yawCap: 1.5,   // pushes and leans rather than bounces
    parts: { bumper: 18, panel: 12 },
    kick: 0.25, head: 0.4,
    tripV: 7,                  // lateral speed into a trip (kerb, barrier foot, another truck's wheel) that rolls it
    ssf: 1.0,                  // static stability factor t / 2h: rolls only when tripped, never in steady cornering
  },
  // STOCK: a fendered stock car is built to rub. Nose hits crumple the front bumper cover, a rear hit can take the
  // spoiler off (partsLost.rearWing), side hits fold a door panel (panelL / panelR); corner hits bend a wheel.
  stock: {
    kind: 'stock', e: 0.2, mu: 0.35, yawCap: 5,
    parts: { bumper: 16, spoiler: 18, panel: 13 },
    bend: 14,
    kick: 0.4, head: 0.5,
    tapSpin: { v0: 4, lat: 0.3, t0: 0.25, tk: 0.06 },   // the bump on the rear quarter: still turns it round
  },
};
export const classOf = (c) => IMPACT_CLASS[c && c.kind] || IMPACT_CLASS.car;

// Wall coefficients for a contact at normal speed vn (Touch band keeps the legacy numbers).
// Both return a shared scratch object (no allocation per contact): read it before the next call.
const WC = { e: 0, mu: 0 }, PCo = { e: 0, mu: 0 };
export function wallCoeffs(vn, barrier, cls = IMPACT_CLASS.car) {
  const B = BARRIERS[barrier] || BARRIERS.concrete, k = blendK(vn);
  let e = B.e, mu = B.mu;
  if (cls.kind === 'truck') { e = Math.min(e, cls.e); mu = Math.max(mu, cls.mu * 0.8); }
  WC.e = LEGACY.eWall + (e - LEGACY.eWall) * k; WC.mu = LEGACY.muWall + (mu - LEGACY.muWall) * k;
  return WC;
}
// Vehicle-vehicle coefficients: any truck in the pair makes it a push (low e, high mu).
export function pairCoeffs(vn, clsA, clsB) {
  const truck = clsA.kind === 'truck' || clsB.kind === 'truck';
  const e = truck ? IMPACT_CLASS.truck.e : Math.min(clsA.e, clsB.e);
  const mu = truck ? IMPACT_CLASS.truck.mu : LEGACY.muCar;
  const k = truck ? 1 : blendK(vn);
  PCo.e = LEGACY.eCar + (e - LEGACY.eCar) * k; PCo.mu = LEGACY.muCar + (mu - LEGACY.muCar) * k;
  return PCo;
}

// ---- barrier map ------------------------------------------------------------------------------
// Barrier type per track sample and side (0: left, lat < 0; 1: right), from the same rules world.js
// uses to place barriers: concrete on street and floodlit circuits and along the start straight,
// armco on countryside circuits, tyre walls outside the slowest corners. Plastic energy blocks stand
// at street-circuit corners at the end of a fast straight; floodlit circuits get the steel + foam wall
// on the outside of fast corners. Gravel traps are ground, never walls. Built once per track.
export function barrierMap(T) {
  if (T._barrier) return T._barrier;
  const n = T.n, theme = (T.theme && THEMES[T.theme]) || {};
  const street = theme.street ?? (T.runoff ?? 11) <= 4, flood = !!theme.floodlights;
  const armcoTheme = !street && !flood;
  const L = T.L || T.s[n - 1] + T.ds, ds = T.ds || L / n, m1 = 1 / ds;
  const nearStart = (k, d) => Math.min(T.s[k], L - T.s[k]) < d;
  const wrapK = (k) => ((k % n) + n) % n;
  const ids = BARRIER_IDS, code = (b) => ids.indexOf(b);
  const map = [new Uint8Array(n), new Uint8Array(n)];
  for (let k = 0; k < n; k++) {
    const b = armcoTheme && !nearStart(k, 260) ? 'armco' : 'concrete';
    map[0][k] = map[1][k] = code(b);
  }
  // corner runs (same rule as world.js)
  const runs = [];
  let first = 0; while (first < n && Math.abs(T.curvS[first]) > 0.0045) first++;
  let cur = null;
  for (let j = 0; j < n && first < n; j++) {
    const k = (first + j) % n, a = Math.abs(T.curvS[k]), sg = Math.sign(T.curvS[k]);
    if (a <= 0.0045) { cur = null; continue; }
    if (!cur || cur.sg !== sg) { cur = { k0: k, len: 0, sg, minV: Infinity }; runs.push(cur); }
    cur.len++;
    if (T.vmax[k] < cur.minV) cur.minV = T.vmax[k];
  }
  const paint = (r, type, before, after) => {
    const si = -r.sg > 0 ? 1 : 0;
    for (let j = -Math.round(before * m1); j < r.len + Math.round(after * m1); j++) map[si][wrapK(r.k0 + j)] = code(type);
  };
  if (flood && !street) for (const r of runs) if (r.minV >= 36 && r.len * ds > 8) paint(r, 'safer', 10, 40);
  const slow = runs.filter((r) => r.minV < (street ? 30 : 36) && r.len * ds > 6).sort((a, b) => a.minV - b.minV).slice(0, 12);
  for (const r of slow) {
    let approach = 0;
    for (let j = 1; j < 150 * m1; j++) approach = Math.max(approach, T.vmax[wrapK(r.k0 - j)]);
    if (nearStart(r.k0, 120)) continue;
    paint(r, street && approach > 55 ? 'blocks' : 'tyres', 4, street ? 22 : 34);
  }
  T._barrier = { map, ids };
  return T._barrier;
}
// barrier type at sample i on side sgn (sign of lat)
export function barrierAt(T, i, sgn) {
  const B = barrierMap(T);
  return B.ids[B.map[sgn > 0 ? 1 : 0][i]];
}

// ---- parts ------------------------------------------------------------------------------------
export const PART_KEYS = ['frontEndplate', 'frontWing', 'rearWing', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR',
  'sidepodL', 'sidepodR', 'fairing', 'bumper', 'panelL', 'panelR', 'fork'];   // DAMAGE: 'fork' appended
export const CRASH_TYPES = [null, 'lowside', 'highside'];
// partsLost <-> bitmask (replay storage)
export function partsMask(lost) {
  let m = 0; if (lost) for (let k = 0; k < PART_KEYS.length; k++) if (lost[PART_KEYS[k]]) m |= 1 << k;
  return m;
}
export function partsFromMask(m, into = {}) {
  for (let k = 0; k < PART_KEYS.length; k++) { if (m & (1 << k)) into[PART_KEYS[k]] = true; else delete into[PART_KEYS[k]]; }
  return into;
}
// Which part took a hit. (f, l): contact point in the car frame (m, + forward / + right);
// (nf, nl): the impulse direction on this car in the car frame (unit).
export function partOf(kind, f, l, nf, nl) {
  if (kind === 'bike') return f > 0.4 ? 'front' : f < -0.4 ? 'rear' : 'side';
  if (kind === 'truck') return Math.abs(nf) > 0.7 ? (nf < 0 ? 'nose' : 'rear') : (l > 0 ? 'sideR' : 'sideL');
  const right = l > 0;
  if (kind === 'stock' && f >= -1.2 && f <= 1.2) return right ? 'sideR' : 'sideL';   // STOCK: door panels
  if (f > 1.2) return Math.abs(nf) >= 0.7 || Math.abs(l) < 0.5 ? 'nose' : right ? 'wheelFR' : 'wheelFL';
  if (f < -1.2) return Math.abs(nf) >= 0.7 || Math.abs(l) < 0.5 ? 'rear' : right ? 'wheelRR' : 'wheelRL';
  return right ? 'sidepodR' : 'sidepodL';
}

// Break parts for a hit of normal speed vn landing on `part`. Returns how many broke.
export function breakParts(c, cls, part, vn, crash = false) {
  const lost = c.partsLost || (c.partsLost = {});
  const P = cls.parts;
  let n = 0;
  const brk = (key, v) => { if (!lost[key] && vn >= v) { lost[key] = true; n++; } };
  if (cls.kind === 'car') {
    if (part === 'nose') { brk('frontEndplate', P.frontEndplate); brk('frontWing', P.frontWing); }
    else if (part === 'wheelFL' || part === 'wheelFR') { brk('frontEndplate', P.frontEndplate + 2); brk(part, P.wheel); }
    else if (part === 'wheelRL' || part === 'wheelRR') brk(part, P.wheel);
    else if (part === 'rear') brk('rearWing', P.rearWing);
    else if (part === 'sidepodL' || part === 'sidepodR') brk(part, P.sidepod);
  } else if (cls.kind === 'bike') {
    if (crash || vn >= P.fairing) brk('fairing', crash ? 0 : P.fairing);
    if (part === 'front') brk('fork', P.fork);   // DAMAGE
  } else if (cls.kind === 'stock') {   // STOCK
    if (part === 'nose') brk('bumper', P.bumper);
    else if (part === 'wheelFL' || part === 'wheelFR') brk('bumper', P.bumper + 4);
    else if (part === 'rear' || part === 'wheelRL' || part === 'wheelRR') brk('rearWing', part === 'rear' ? P.spoiler : P.spoiler + 6);
    else if (part === 'sideL') brk('panelL', P.panel);
    else if (part === 'sideR') brk('panelR', P.panel);
  } else if (cls.kind === 'truck') {
    if (part === 'nose') brk('bumper', P.bumper);
    else if (part === 'sideL') brk('panelL', P.panel);
    else if (part === 'sideR') brk('panelR', P.panel);
  }
  if (n) c.partsFx = partEffects(c);
  return n;
}
// DAMAGE: a heavy hit on a car's wheel bends that corner (below the break speed the wheel stays on, bent).
const CORNER = { wheelFR: 0, wheelFL: 1, wheelRR: 2, wheelRL: 3 };
export function bendWheel(c, cls, part, vn) {
  const k = CORNER[part];
  if (!cls.bend || k === undefined || !(vn >= cls.bend)) return false;   // car and STOCK
  const wd = Array.isArray(c.wheelDamage) ? c.wheelDamage : (c.wheelDamage = [0, 0, 0, 0]);
  const b = clamp(((vn - cls.bend) / 12) * 0.65 + 0.35, 0, 1);
  if (b <= wd[k]) return false;
  wd[k] = b;
  c.partsFx = partEffects(c);
  return true;
}

// Handling effects of the parts lost so far (physics reads c.partsFx).
//   front: extra front grip lost, rear: rear grip lost, df: downforce lost, pull: steering pull (rad,
//   + = to the right), eng: top-speed / power lost, drag: drag change (fraction), wobble: rad of steering
//   shimmy (bent wheel / fork).
// DAMAGE: c.wheelDamage [FR, FL, RR, RL] 0..1 is a bent (not lost) wheel: a pull to its side, scrub drag and
// a wobble; carMesh cambers the same corner. Bikes: a bent fork pulls and wobbles, a lost fairing adds drag.
const BEND = [['FR', 1], ['FL', -1], ['RR', 1], ['RL', -1]];
export function partEffects(c) {
  const L = c.partsLost || {};
  const fx = { front: 0, rear: 0, df: 0, pull: 0, eng: 0, drag: 0, wobble: 0 };
  const wd = Array.isArray(c.wheelDamage) ? c.wheelDamage : null;
  if (wd) for (let k = 0; k < 4; k++) {
    const b = clamp(wd[k] || 0, 0, 1);
    if (!b || L['wheel' + BEND[k][0]]) continue;
    fx.pull += BEND[k][1] * 0.012 * b; fx.eng += 0.06 * b; fx.drag += 0.2 * b; fx.wobble += 0.004 * b;
    if (k < 2) fx.front += 0.06 * b; else fx.rear += 0.06 * b;
  }
  if (L.fork) { fx.pull += 0.006 * (c.pullDir || 1); fx.front += 0.08; fx.drag += 0.08; fx.wobble += 0.003; }
  if (L.rearWing) { const st = c.kind === 'stock'; fx.rear += st ? 0.05 : 0.12; fx.drag -= st ? 0.04 : 0.08; }   // STOCK: a spoiler, not a wing
  if (L.sidepodL || L.sidepodR) fx.df += 0.06 * ((L.sidepodL ? 1 : 0) + (L.sidepodR ? 1 : 0));
  for (const [k, s] of [['wheelFL', -1], ['wheelFR', 1], ['wheelRL', -1], ['wheelRR', 1]]) {
    if (!L[k]) continue;
    fx.pull += s * 0.03; fx.eng += 0.06;
    if (k[5] === 'F') fx.front += 0.08; else fx.rear += 0.08;
  }
  if (L.fairing) { fx.drag += 0.4; fx.front += 0.05; }   // DAMAGE: no screen to tuck behind
  if (L.bumper) fx.drag += 0.04;
  if (L.panelL || L.panelR) fx.drag += 0.03 * ((L.panelL ? 1 : 0) + (L.panelR ? 1 : 0));   // DAMAGE
  return fx;
}

// Front wing state (HUD, commentary and AI read c.wingDamage; >= 0.9 means "no front wing").
// Below the break speed the wing only chips (capped at 0.6); a broken endplate is worth ~5% front grip.
export function wingFromParts(c, partial) {
  if (c.partsLost && c.partsLost.frontWing) return 1;
  let w = Math.min(0.6, partial);
  if (c.partsLost && c.partsLost.frontEndplate) w = Math.max(w, 0.17);
  return w;
}

// Clear damage state (repair / reset / Arcade lap fix).
export function fixParts(c) {
  if (c.partsLost) for (const k in c.partsLost) delete c.partsLost[k];
  c.partsFx = null;
  if (c.rollover) c.rollover = null;
  if (c.wheelBend) c.wheelBend.fill(0);       // bent corners (carMesh camber / wobble) are straightened
  if (c.wheelDamage) c.wheelDamage = null;
}

// ---- bikes ------------------------------------------------------------------------------------
// Deterministic 0..1 from a few numbers (seeded sampling for ambiguous crashes).
export function hashRand(a, b = 0, c = 0) {
  let h = (Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297a2d39) >>> 0; h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// Classify a bike crash from the state when the rider came off.
//   s: { brake 0..1, lean rad, leanMax rad, frontSlide 0..1+, rearSlideT s since the rear was sliding,
//        rearGrip (rear back below its peak slip), impactVn m/s (other-vehicle hit), wet 0..1 }
//   rand: 0..1 for ambiguous causes.
// front overload (braking + lean, wet, front past the limit) -> lowside; rear slide that suddenly grips
// -> highside; a big hit from another vehicle -> highside (the rider is launched); else 81 / 19.
export function classifyBikeCrash(s, rand = 0.5, cls = IMPACT_CLASS.bike) {
  const leanK = Math.abs(s.lean || 0) / (s.leanMax || 1.05);
  if ((s.impactVn || 0) >= cls.highsideImpactV) return 'highside';
  if ((s.rearSlideT || 0) > 0 && s.rearGrip && (s.brake || 0) < 0.3) return 'highside';
  if ((s.brake || 0) > 0.3 && leanK > 0.45) return 'lowside';
  if ((s.frontSlide || 0) > 0.5 || ((s.wet || 0) > 0.3 && leanK > 0.45)) return 'lowside';
  return rand < cls.pHighside ? 'highside' : 'lowside';
}

// Rider ragdoll-lite. The rider's centre (pelvis) flies and slides on its own friction (mu), separate
// from the bike; five points (pelvis, chest, head, hands, feet) follow it with Verlet + distance
// constraints for the flailing pose. Buffers are reused between crashes (no allocation per crash
// after the first). Fields kept from before: x, y, z, vx, vy, vz, rot, spin (replay and meshes).
export const RIDER = { MU: 0.64, MU_GRASS: 1.0, GROUND_Y: 0.25, BOUNCE: 0.3, REST_V: 1.0 };
const SEG = [[0, 1, 0.5], [1, 2, 0.3], [1, 3, 0.6], [0, 4, 0.9]];   // pelvis-chest, chest-head, chest-hands, pelvis-feet
export function launchRider(r, type, x, z, vx, vz, outX, outZ, sp) {
  r.type = type; r.x = x; r.z = z;
  if (type === 'highside') {
    // snapped upright then launched up and toward the outside: 1-2.5 m high, 1-2 turns
    r.y = 1.0; r.vy = 2.4 + Math.min(0.6, sp * 0.015);
    r.vx = vx * 0.85 + outX * 2.5; r.vz = vz * 0.85 + outZ * 2.5;
    r.spin = 9 + Math.min(4, sp * 0.1);
  } else {
    // front tucks: rider and bike go down together, rider slides feet first beside the bike
    r.y = 0.35; r.vy = 0;
    r.vx = vx * 0.97 + outX * 0.4; r.vz = vz * 0.97 + outZ * 0.4;
    r.spin = 2 + Math.min(3, sp * 0.06);
  }
  r.rot = 0; r.mu = RIDER.MU; r.t = 0;
  if (!r.pts) { r.pts = new Float32Array(15); r.prev = new Float32Array(15); }
  const off = [[0, 0, 0], [0, 0.5, 0], [0, 0.8, 0], [0.4, 0.4, 0], [0, -0.6, 0]];
  for (let p = 0; p < 5; p++) {
    r.pts[p * 3] = x + off[p][0]; r.pts[p * 3 + 1] = r.y + off[p][1]; r.pts[p * 3 + 2] = z + off[p][2];
    r.prev[p * 3] = r.pts[p * 3] - r.vx / 120; r.prev[p * 3 + 1] = r.pts[p * 3 + 1] - r.vy / 120; r.prev[p * 3 + 2] = r.pts[p * 3 + 2] - r.vz / 120;
  }
  return r;
}
// One step of the rider's centre and limbs. mu: ground friction here (tarmac / grass).
// gF: the world's gravity as a fraction of Earth's (space circuits)
export function riderStep(r, dt, mu = RIDER.MU, gF = 1) {
  r.t = (r.t || 0) + dt;
  r.vy -= G * gF * dt; r.y += r.vy * dt;
  const gy = RIDER.GROUND_Y;
  const onGround = r.y <= gy;
  if (onGround) { r.y = gy; if (r.vy < 0) r.vy = -r.vy * RIDER.BOUNCE; if (r.vy < 0.8) r.vy = 0; }
  const rs = Math.hypot(r.vx, r.vz);
  if (onGround && rs > 0) { const k = Math.max(0, rs - mu * G * gF * dt) / rs; r.vx *= k; r.vz *= k; }
  r.x += r.vx * dt; r.z += r.vz * dt;
  // tumbling: free in the air, rolls die on the ground (2-3 rolls on a lowside, more on a highside)
  r.spin *= onGround ? Math.exp(-(r.type === 'highside' ? 1.2 : 2.2) * dt) : 1;
  r.rot += r.spin * dt;
  if (r.pts) limbs(r, dt, onGround ? Math.hypot(r.vx, r.vz) : 99);
  return onGround;
}
function limbs(r, dt, sp) {
  const p = r.pts, q = r.prev;
  // pelvis pinned to the centre
  p[0] = r.x; p[1] = r.y; p[2] = r.z; q[0] = r.x - r.vx * dt; q[1] = r.y - r.vy * dt; q[2] = r.z - r.vz * dt;
  const damp = 0.985, fr = 1 - Math.min(1, RIDER.MU * G * dt * dt * 4);
  // pose: starfish slide below 8 m/s, sitting up at rest
  const pose = sp < 8 ? (sp < RIDER.REST_V ? 2 : 1) : 0;
  for (let k = 1; k < 5; k++) {
    const i = k * 3;
    let x = p[i], y = p[i + 1], z = p[i + 2];
    const vx = (x - q[i]) * damp, vy = (y - q[i + 1]) * damp - G * dt * dt, vz = (z - q[i + 2]) * damp;
    q[i] = x; q[i + 1] = y; q[i + 2] = z;
    x += vx; y += vy; z += vz;
    if (y < 0.08) { y = 0.08; q[i] = x - vx * fr; q[i + 2] = z - vz * fr; q[i + 1] = y; }
    if (pose) {   // gentle pull toward the pose around the pelvis
      const ty = pose === 2 && k <= 2 ? r.y + (k === 1 ? 0.45 : 0.75) : 0.1;
      y += (ty - y) * Math.min(1, dt * 3);
    }
    p[i] = x; p[i + 1] = y; p[i + 2] = z;
  }
  for (let it = 0; it < 3; it++) for (const [a, b, len] of SEG) {
    const ia = a * 3, ib = b * 3;
    const dx = p[ib] - p[ia], dy = p[ib + 1] - p[ia + 1], dz = p[ib + 2] - p[ia + 2];
    const d = Math.hypot(dx, dy, dz) || 1e-6, k = (d - len) / d;
    const wa = a === 0 ? 0 : 0.5, wb = a === 0 ? 1 : 0.5;     // the pelvis is pinned
    p[ia] += dx * k * wa; p[ia + 1] += dy * k * wa; p[ia + 2] += dz * k * wa;
    p[ib] -= dx * k * wb; p[ib + 1] -= dy * k * wb; p[ib + 2] -= dz * k * wb;
  }
}

// ---- trucks -----------------------------------------------------------------------------------
// Rollover only when tripped: steady cornering (any ay up to the tyre limit) never rolls the truck.
export function truckRollover(cls, { ay = 0, tripVn = 0, tripped = false } = {}) {
  void ay;
  return !!tripped && tripVn >= cls.tripV;
}

// ---- yaw cap and energy guard -----------------------------------------------------------------
// Cap the yaw rate one impact can add, then make sure the contact did not add kinetic energy.
// r0: yaw rate before the contact. ke0: kinetic energy of the body (or pair) before. keNow(): after.
export function capYaw(c, r0, cls) {
  const d = c.yawRate - r0;
  if (Math.abs(d) > cls.yawCap) c.yawRate = r0 + Math.sign(d) * cls.yawCap;
}
export const kinetic = (M, Iz, vx, vz, r) => 0.5 * M * (vx * vx + vz * vz) + 0.5 * Iz * r * r;

// ---- the impact record ------------------------------------------------------------------------
const KICK_TAU = 0.12;
export function decayKick(c, dt) {
  const k = c.kick; if (!k) return;
  const f = Math.exp(-dt / KICK_TAU);
  k.pitch *= f; k.roll *= f; k.head *= f;
  if (Math.abs(k.pitch) + Math.abs(k.roll) + Math.abs(k.head) < 1e-4) k.pitch = k.roll = k.head = 0;
}

// Apply the consequences of one contact to `car`:
//   hit = { vn, vt, nx, nz, x, z, f, l, kind: 'wall' | 'car', barrier, other }
//         (nx, nz) world unit normal pointing from the car into what it hit; (f, l) contact point in
//         the car frame; other: the other vehicle (car contacts).
// Sets the part breakage, wing state, kick, bike crash type (via onCrash) and c.impact. Returns the
// impact record or null below the reporting threshold. Damage accumulation (c.damage) stays in physics.
export function applyImpact(car, hit, cls = classOf(car)) {
  const vn = hit.vn;
  if (!(vn > 0)) return null;
  const ch = Math.cos(car.h), sh = Math.sin(car.h);
  // impulse on this car points against the normal
  const nf = -(hit.nx * ch + hit.nz * sh), nl = -(-hit.nx * sh + hit.nz * ch);
  const part = partOf(cls.kind, hit.f ?? 0, hit.l ?? 0, nf, nl);
  const sev = sevOf(vn), band = bandOf(vn);
  // One hit = one set of consequences: the following steps of the same contact (inside the 0.25 s
  // hitCool window) only count if they are clearly harder than the hit that started it.
  const fresh = !(car.hitCool > 0) || vn > (car.lastHit || 0) + 3;
  if (!fresh) return report(car, vn, hit, part, sev, band);
  breakParts(car, cls, part, vn);
  bendWheel(car, cls, part, vn);   // DAMAGE
  // A rear-quarter tap from another car with a sideways push knocks the rear tyres past their peak:
  // a classic spin. Not from walls, not from side-by-side wheel contact, not while already spinning.
  const T = cls.tapSpin;
  const rearHit = part === 'rear' || ((part === 'wheelRL' || part === 'wheelRR') && Math.abs(nf) >= 0.5);
  if (T && hit.kind === 'car' && !(car.tapSpin > 0) && vn >= T.v0 && Math.abs(nl) >= T.lat && rearHit) {
    car.tapSpin = T.t0 + T.tk * Math.min(vn, 10);
    car.tapSpins = (car.tapSpins || 0) + 1;
  }
  if (cls.kind === 'truck' && !car.rollover && (part === 'sideL' || part === 'sideR')
      && truckRollover(cls, { tripped: Math.abs(car.vy || 0) > 4, tripVn: vn })) {
    car.rollover = { dir: part === 'sideR' ? -1 : 1, t: 0 };
  }
  if (band >= 1) {
    const k = car.kick || (car.kick = { pitch: 0, roll: 0, head: 0 });
    k.pitch += sev * cls.kick * -nf;
    k.roll += sev * cls.kick * -nl;
    k.head += sev * cls.head * -nl;
    car.kickSeq = (car.kickSeq || 0) + 1;
  }
  return report(car, vn, hit, part, sev, band);
}

// c.impact: the strongest contact of the moment, with a short cooldown so scrapes do not spam.
function report(c, vn, hit, part, sev, band) {
  const strength = clamp(vn / 30, 0, 1);
  if (vn < 1.5) return null;
  if (c.hitCool > 0 && c.impact && strength <= c.impact.strength + 0.1) return null;
  if (c.hitCool > 0 && !c.impact && vn < 6) return null;
  c.impact = { strength, x: hit.x, z: hit.z, kind: hit.kind, vn, vt: hit.vt || 0, nx: hit.nx, nz: hit.nz,
    part, barrier: hit.barrier || null, sev, band };
  c.hitCool = 0.25;
  c.lastHit = vn;
  return c.impact;
}
