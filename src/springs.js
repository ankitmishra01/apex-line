// Damped springs for vehicle body motion (suspension pitch / roll / heave, driver and rider heads, truck cab).
// Pure math, no three.js, zero allocation per step: create the springs once per vehicle, then step them with
// the vehicle's own sim clock (c.t), so pause, hit-stop and replays all move them correctly.
//
//   const s = new Spring(4, 0.65);   // natural frequency 4 Hz, damping ratio 0.65 (one overshoot)
//   s.step(target, dt);              // semi-implicit Euler, sub-stepped to <= 1/240 s so stiff springs stay stable
//   s.kick(dv);                      // impact: add to the velocity, not the position, so the overshoot shows
//
// Nothing here feeds back into physics: the springs only read simulation state.

export const G = 9.81;
const TAU = Math.PI * 2;
const MAX_H = 1 / 480;

export class Spring {
  constructor(f = 2, z = 0.7, x = 0) {
    this.f = f; this.z = z;     // natural frequency (Hz), damping ratio (1 = critical)
    this.x = x; this.v = 0;     // position and velocity
  }
  // Move toward `target` by dt seconds. Returns the new position.
  step(target, dt) {
    if (!(dt > 0)) return this.x;
    const w = TAU * this.f, ww = w * w, c = 2 * this.z * w;
    const n = Math.min(128, Math.ceil(dt / MAX_H)), h = dt / n;
    let x = this.x, v = this.v;
    for (let i = 0; i < n; i++) { v += (ww * (target - x) - c * v) * h; x += v * h; }
    this.x = x; this.v = v;
    return x;
  }
  kick(dv) { this.v += dv; return this; }
  reset(x = 0) { this.x = x; this.v = 0; return this; }
  set(f, z) { this.f = f; this.z = z; return this; }
}

// Exact step of the same oscillator for a constant target (used by the tests as the reference).
export function analytic(x0, v0, target, f, z, t) {
  const w = TAU * f, y0 = x0 - target;
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t);
    return target + e * (y0 * Math.cos(wd * t) + ((v0 + z * w * y0) / wd) * Math.sin(wd * t));
  }
  const e = Math.exp(-w * t);                       // critical (and treat over-damped as critical)
  return target + e * (y0 + (v0 + w * y0) * t);
}

// Body-motion presets per vehicle class. Angles in radians, accelerations in m/s^2.
//  pitchF / pitchR: front and rear heave springs (Hz); the body pitch is their difference over the wheelbase,
//    so a stiffer rear (single-seater: rear 10-20 % stiffer) settles faster than the nose.
//  heave: metres of corner travel per m/s^2 of longitudinal accel (front drops under braking, rear squats)
//  rollHz / roll: roll spring and roll angle per m/s^2 of lateral accel (body leans to the outside)
//  z: damping ratio; head: driver / rider head spring (Hz, damping, metres per g, cap in metres)
//  kick: rad/s of pitch / roll velocity per unit impact severity
//  cab (truck): the cab sits on its own, softer springs on top of the chassis and lags it
const g = G;
export const BODY_MOTION = {
  // ~800 kg high-downforce single-seater: 3.5-5 Hz, pitch ~1.3 deg at 4.5 g, roll ~1 deg at 4 g
  car: { pitchF: 3.8, pitchR: 4.4, z: 0.65, heave: 0.040 / (4.5 * g), maxHeave: 0.05,
    rollHz: 4.2, roll: (1.0 * Math.PI / 180) / (4 * g), maxRoll: 0.026,
    head: { f: 4, z: 0.5, perG: 0.01, cap: 0.06 }, kick: 0.5, cab: null },
  // superbike: 1.5-2.5 Hz fork and shock; fork travel ~120 mm, shock ~60 mm at the wheel
  bike: { pitchF: 2.2, pitchR: 1.9, z: 0.55, heave: 0.07 / (1.2 * g), maxHeave: 0.1,
    rollHz: 0, roll: 0, maxRoll: 0,
    head: { f: 3, z: 0.5, perG: 0.03, cap: 0.08 }, kick: 0.3, cab: null },
  // heavy race truck (tractor unit, ~5.3 t): chassis ~1.8 Hz, roll 3-5 deg at ~1.1 g, pitch 1.5-3 deg under
  // braking, cab on its own ~1.2 Hz springs lagging the chassis by ~0.1-0.2 s
  truck: { pitchF: 1.7, pitchR: 1.9, z: 0.5, heave: 0.085 / (1.0 * g), maxHeave: 0.12,
    rollHz: 1.6, roll: (4.5 * Math.PI / 180) / (1.1 * g), maxRoll: 0.09,
    head: { f: 2.5, z: 0.5, perG: 0.04, cap: 0.08 }, kick: 0.25,
    cab: { f: 1.2, z: 0.45, pitch: (1.5 * Math.PI / 180) / (1.0 * g), roll: (2.5 * Math.PI / 180) / (1.1 * g), max: 0.06 } },
  // STOCK: ~1.55 t stock car on soft springs: ~2.3-2.6 Hz, roll ~2.5 deg at 1.4 g, pitch ~1.5 deg under 1.3 g braking
  stock: { pitchF: 2.3, pitchR: 2.6, z: 0.55, heave: 0.05 / (1.3 * g), maxHeave: 0.07,
    rollHz: 2.2, roll: (2.5 * Math.PI / 180) / (1.4 * g), maxRoll: 0.06,
    head: { f: 3, z: 0.5, perG: 0.025, cap: 0.07 }, kick: 0.4, cab: null },
};
export function bodyMotion(cls) { return BODY_MOTION[cls] || BODY_MOTION.car; }

// A vehicle's body-motion state: front/rear heave, roll, head (lon/lat) and, for trucks, the cab.
// step(ax, ay, dt) with longitudinal / lateral accel in the vehicle frame (ax > 0 accelerating, ay > 0 toward +Z).
// Read: pitch (rad, + nose up), roll (rad, + top toward +Z), heave (m, + up), headX / headZ (m), cabPitch / cabRoll.
export class BodyMotion {
  constructor(cls = 'car', wheelbase = 3.6) {
    const p = this.p = bodyMotion(cls);
    this.wb = wheelbase;
    this.front = new Spring(p.pitchF, p.z); this.rear = new Spring(p.pitchR, p.z);
    this.rollS = new Spring(p.rollHz || 1, p.z);
    this.hx = new Spring(p.head.f, p.head.z); this.hz = new Spring(p.head.f, p.head.z);
    this.cabP = new Spring(p.cab ? p.cab.f : 1, p.cab ? p.cab.z : 0.5);
    this.cabR = new Spring(p.cab ? p.cab.f : 1, p.cab ? p.cab.z : 0.5);
    this.pitch = 0; this.roll = 0; this.heave = 0; this.headX = 0; this.headZ = 0; this.cabPitch = 0; this.cabRoll = 0;
  }
  step(ax, ay, dt) {
    const p = this.p, m = p.maxHeave;
    // braking (ax < 0) compresses the front (it drops), the rear extends; throttle the other way
    const tf = clampN(ax * p.heave, -m, m), tr = clampN(-ax * p.heave, -m, m);
    const zf = this.front.step(tf, dt), zr = this.rear.step(tr, dt);
    this.pitch = (zf - zr) / this.wb;
    this.heave = (zf + zr) * 0.5;
    if (p.rollHz > 0) this.roll = this.rollS.step(clampN(-ay * p.roll, -p.maxRoll, p.maxRoll), dt);
    const h = p.head, k = h.perG / G;
    this.headX = this.hx.step(clampN(-ax * k, -h.cap, h.cap), dt);
    this.headZ = this.hz.step(clampN(-ay * k, -h.cap, h.cap), dt);
    if (p.cab) {
      // the cab follows the chassis with its own, softer spring (so it lags and overshoots)
      const c = p.cab;
      this.cabPitch = this.cabP.step(clampN(ax * c.pitch, -c.max, c.max), dt);
      this.cabRoll = this.cabR.step(clampN(-ay * c.roll, -c.max, c.max), dt);
    }
    return this;
  }
  // Impact kick: severity 0..1, (lx, lz) the push direction in the vehicle frame (unit, from the contact point
  // toward the vehicle's centre). head scales the head snap (it overshoots once on its spring).
  kick(sev, lx, lz, head = 1) {
    const k = this.p.kick * sev;
    // The body pitches / rolls toward the contact side (a nose hit, lx < 0, dives the nose like a stop; a hit on
    // the right, lz < 0, rolls the top to the right), and the head lags toward the impact.
    this.front.kick(lx * k * this.wb * 0.5); this.rear.kick(-lx * k * this.wb * 0.5);
    this.rollS.kick(-lz * k);
    this.hx.kick(-lx * 0.6 * sev * head); this.hz.kick(-lz * 0.6 * sev * head);
    this.cabP.kick(lx * k * 0.6); this.cabR.kick(-lz * k * 0.6);
    return this;
  }
  reset() {
    for (const s of [this.front, this.rear, this.rollS, this.hx, this.hz, this.cabP, this.cabR]) s.reset(0);
    this.pitch = this.roll = this.heave = this.headX = this.headZ = this.cabPitch = this.cabRoll = 0;
    return this;
  }
}

// Sliding to a stop on friction mu from speed v (m/s): distance and time. Rider on asphalt mu ~0.64.
export const RIDER_MU = 0.64;
export const slideDistance = (v, mu = RIDER_MU) => (v * v) / (2 * mu * G);
export const slideTime = (v, mu = RIDER_MU) => v / (mu * G);
// Distance slid after t seconds (constant decel, stops at slideDistance).
export function slideAlong(v, t, mu = RIDER_MU) {
  const ts = slideTime(v, mu);
  const u = Math.min(Math.max(t, 0), ts);
  return v * u - 0.5 * mu * G * u * u;
}

function clampN(x, a, b) { return x < a ? a : x > b ? b : x; }
export const clamp = clampN;
export const smooth01 = (x) => { const t = clampN(x, 0, 1); return t * t * (3 - 2 * t); };
