// Open-wheel car physics. Units: metres, seconds, radians, kilograms.
//
// Planar "bicycle" model: each car carries forward speed v, lateral speed vy (car frame, + = to the
// driver's right) and yaw rate. Front and rear tyres make lateral force from their slip angles up to a
// grip limit, so the car can understeer (front saturates), oversteer (rear saturates, e.g. full throttle
// on a slow exit) and slide, and it recovers by itself once the driver stops asking too much.
// Grip rises with speed (downforce). Weight moves forward under braking and back under power.
// Impacts with barriers and other cars are momentum impulses at the contact point, which can spin a car
// and damage it. Slipstream, dirty air, kerbs and cold tyres change drag and grip.
import { locate, wrapAngle } from './track.js';

export const P = {
  G: 9.81,
  MU: 1.55,          // tyre grip
  DF: 0.00125,       // downforce: extra grip per (m/s)^2
  VTOP: 92,          // ~331 km/h
  ENG0: 12.5,        // launch acceleration, m/s^2
  ENGK: 0.55,        // engine fall-off with speed
  DRAG: 0.00066,
  ROLL: 0.4,
  BRAKE0: 20, BRAKEDF: 0.0026,
  WB: 3.6,           // wheelbase
  // Off track: grass/sand rolls hard, the tyres spin up, brakes lock and the floor loses its seal.
  GRASS_MU: 0.45, GRASS_DRAG: 0.6, GRASS_DRAGV: 0.09, GRASS_DRIVE: 0.45, GRASS_BRAKE: 0.4, GRASS_DF: 0.35,
  // Street circuits have dirty tarmac run-off: a smaller penalty.
  RUNOFF_MU: 0.8, RUNOFF_DRAG: 0.6, RUNOFF_DRIVE: 0.85, RUNOFF_BRAKE: 0.8,

  // --- chassis / tyres (slide model) ---
  M: 800,            // kg, car + driver
  A: 1.98,           // CG to front axle (m); 55% of the weight on the rear
  B: 1.62,           // CG to rear axle (m)
  KZ2: 2.4,          // yaw radius of gyration squared (m^2): Iz = M * KZ2
  MU_F: 1.0,         // front grip relative to MU (a touch of understeer keeps it stable)
  MU_R: 1.2,         // rear grip relative to MU
  ALPHA_PEAK: 0.10,  // front slip angle (rad) where the tyre gives peak force
  ALPHA_PEAK_R: 0.07, // rear: stiffer, so the car tracks without big body slip
  FALL_F: 0.04,      // front force drop past the peak (0 = flat)
  FALL_R: 0.10,      // rear force drop past the peak: what makes slides feel like slides
  TRANSFER: 0.035,   // load moved front/rear per m/s^2 of acceleration (h/L), capped below
  BRAKE_LAT: 0.32,   // front lateral grip lost at full brake pedal (combined slip)
  TRACTION: 1.8,     // rear traction circle size relative to grip; smaller = more power oversteer
  TC: 0.7,           // how hard the drive is cut once the rear slides (0 = no traction control)
  SCRUB: 0.9,        // speed scrubbed by sliding tyres (fraction of the sliding force)
  U0: 5,             // slip-angle speed floor, keeps the low-speed tyre model stable
  ASSIST: 3,         // stability assist strength (1/s); 0 = off, a raw car that snaps on lift-off

  // --- racing ---
  TOW_RANGE: 45, TOW_WIDTH: 3, TOW_DRAG: 0.30,
  DIRTY_RANGE: 20, DIRTY_GRIP: 0.05,
  KERB_W: 1.3, KERB_CURV: 0.006, KERB_GRIP: 0.92,
  WARM_T: 10, WARM_GRIP: 0.04, // tyres reach full grip over the first ~10 s of running

  // --- impacts / damage ---
  E_CAR: 0.3, E_WALL: 0.2,     // restitution
  FR_CAR: 0.25, FR_WALL: 0.45, // contact friction
  DMG_V0: 4,                   // m/s normal speed before anything breaks
  DMG_V1: 56,                  // normal speed that wrecks the car outright
  WING_V1: 25,                 // normal speed that takes the front wing off
  WING_GRIP: 0.30,             // front grip lost with no front wing
  WING_PULL: 0.025,            // rad of steering pull with no front wing
  DMG_ENGINE: 0.21,            // engine loss at full damage (~8% top speed)
};

export const latLimit = (v, mu = P.MU) => mu * (P.G + P.DF * v * v);
export const brakeDecel = (v) => P.BRAKE0 + P.BRAKEDF * v * v;
export const engineAccel = (v) => P.ENG0 * Math.max(0, 1 - (P.ENGK * v) / P.VTOP);
export const maxSteerAt = (v) => 0.42 - 0.30 * Math.min(1, Math.abs(v) / 60);

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const IZ = () => P.M * P.KZ2;

// Lateral tyre force (per unit grip) for a normalised slip x = alpha / ALPHA_PEAK.
// Smooth rise to 1 at the peak, then a gentle drop toward 1 - fall when sliding.
function tyreCurve(x, fall) {
  const ax = Math.abs(x);
  if (ax <= 1) return x * (1.5 - 0.5 * ax * ax);
  return Math.sign(x) * (1 - fall * Math.min(1, (ax - 1) / 3));
}

export function makeCar(T, i, lat) {
  return {
    x: T.px[i] + T.nx[i] * lat, z: T.pz[i] + T.nz[i] * lat, h: T.ang[i],
    v: 0, vy: 0, yawRate: 0, steer: 0, idx: i, lat, s: T.s[i], onGrass: false, slip: 0,
    wheelRot: 0, hitCool: 0,
    damage: 0, wingDamage: 0, impact: null, slipAngle: 0, lockup: 0, tow: 0, dirty: 0, kerb: false,
    tyreT: 0, t: 0, pullDir: i % 2 ? 1 : -1,
    fx: {}, air: 0, airY: 0,
  };
}

export function repairCar(c) {
  c.damage = 0; c.wingDamage = 0; c.impact = null;
}

// Arcade: knock the car into a spin. strength 0..1.
export function spinOut(c, s = 1) {
  s = clamp(s, 0, 1);
  if (!c.fx) c.fx = {};
  c.fx.spin = Math.max(c.fx.spin || 0, 1.2);
  const dir = Math.sign(c.yawRate || 0) || (Math.sign(c.vy || 0) || (c.pullDir || 1));
  c.yawRate = (c.yawRate || 0) + dir * 6 * s;
  c.v *= 1 - 0.6 * s;
}

// Arcade: a hop over a hazard: s * 0.6 s of airtime with no grip or steering. main reads c.airY.
export function hop(c, s = 1) {
  s = clamp(s, 0, 1.5);
  c.airT = c.air = s * 0.6;
  c.airH = 0.35 + 0.9 * s;
}

// Speed along the car's direction of travel in the world frame.
const worldVel = (c) => {
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  return [ch * c.v - sh * c.vy, sh * c.v + ch * c.vy];
};
const setWorldVel = (c, vx, vz) => {
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  c.v = vx * ch + vz * sh;
  c.vy = -vx * sh + vz * ch;
};

// Apply impulse (jx, jz) [N s] at world offset (rx, rz) from the car's centre.
function applyImpulse(c, jx, jz, rx, rz) {
  const [vx, vz] = worldVel(c);
  setWorldVel(c, vx + jx / P.M, vz + jz / P.M);
  c.yawRate += (rx * jz - rz * jx) / IZ();
}

// Damage from a hit with normal closing speed vn (m/s). front: the hit landed on the nose.
function addDamage(c, vn, front) {
  if (vn <= P.DMG_V0) return;
  const k = (vn - P.DMG_V0) / (P.DMG_V1 - P.DMG_V0);
  c.damage = Math.min(1, c.damage + Math.pow(k, 1.5));
  if (front) {
    const w = (vn - P.DMG_V0) / (P.WING_V1 - P.DMG_V0);
    c.wingDamage = Math.min(1, c.wingDamage + Math.pow(Math.min(1, w), 1.3));
  }
}

function reportImpact(c, vn, x, z, kind) {
  const strength = clamp(vn / 30, 0, 1);
  if (vn < 1.5) return;
  if (c.hitCool > 0 && c.impact && strength <= c.impact.strength + 0.1) return;
  if (c.hitCool > 0 && !c.impact && vn < 6) return;
  c.impact = { strength, x, z, kind };
  c.hitCool = 0.25;
  c.lastHit = vn;
}

export function stepCar(c, inp, dt, T) {
  // Fixed internal step so the tyre model stays stable whatever the caller's dt.
  const n = Math.max(1, Math.ceil(dt / (1 / 119)));
  for (let k = 0; k < n; k++) step(c, inp, dt / n, T);
}

function step(c, inp, dt, T) {
  if (c.vy === undefined) { c.vy = 0; c.yawRate = 0; }
  // A teleport (reset onto the track) clears the slide state.
  if (c._lx !== undefined && Math.hypot(c.x - c._lx, c.z - c._lz) > 3 + Math.abs(c.v) * dt * 3) {
    c.vy = 0; c.yawRate = 0;
  }
  c.t = (c.t || 0) + dt;
  const tarmacRunoff = (T.runoff ?? 11) <= 4;          // street circuit: run-off is tarmac
  // Arcade effects (items): timers in seconds, counted down here. Missing keys mean off.
  const fx = c.fx;
  let spin = false, slick = false, nitro = false, emp = false, boost = false;
  if (fx) {
    for (const k in fx) if (typeof fx[k] === 'number' && fx[k] > 0) fx[k] = Math.max(0, fx[k] - dt);
    spin = fx.spin > 0; slick = fx.slick > 0; nitro = fx.nitro > 0; emp = fx.emp > 0; boost = fx.boost > 0;
    if (boost && !c._boosted) { c.v = c.v > 0 ? c.v * 1.15 : c.v + 6; c._boosted = true; }
    if (!boost) c._boosted = false;
  }
  const airborne = c.air > 0;
  if (airborne) {
    c.air = Math.max(0, c.air - dt);
    const k = 1 - c.air / (c.airT || 1);
    c.airY = c.air > 0 ? 4 * (c.airH || 1) * k * (1 - k) : 0;
  } else c.airY = 0;
  const v = c.v, sp = Math.abs(v);
  const throttle = spin ? 0 : clamp(inp.throttle || 0, 0, 1), brakeIn = clamp(inp.brake || 0, 0, 1);

  // Steering: the wheels follow the input at a finite rate; a broken wing pulls to one side.
  const pull = (c.wingDamage || 0) * P.WING_PULL * (c.pullDir || 1);
  const target = clamp(inp.steer, -1, 1) * maxSteerAt(v) + pull;
  if (!airborne) c.steer += clamp(target - c.steer, -dt * 2.4, dt * 2.4);
  const d = c.steer, cd = Math.cos(d), sd = Math.sin(d);

  // ---- longitudinal command ----
  const dmgEng = 1 - P.DMG_ENGINE * (c.damage || 0);
  let a = 0, reversing = false, drive = 0, braking = 0;
  if (throttle > 0 && v > -0.5 && !emp && !airborne) {
    drive = throttle * dmgEng * (nitro
      ? P.ENG0 * Math.max(0, 1 - (P.ENGK * sp) / (P.VTOP * 1.12)) * (1.6 - 0.36 * Math.min(1.1, sp / P.VTOP))
      : engineAccel(sp));
    // Traction control by feel: once the rear is sliding, part of the drive is cut so a keyboard
    // driver at full throttle gets a slide, not a doughnut. P.TC = 0 turns it off.
    const slideR = Math.abs(c.slipAngle || 0) / P.ALPHA_PEAK_R - 1;
    if (slideR > 0) drive *= Math.max(0.3, 1 - P.TC * slideR);
    if (c.onGrass) drive *= tarmacRunoff ? P.RUNOFF_DRIVE : P.GRASS_DRIVE + (1 - P.GRASS_DRIVE) * 0.6 * Math.max(0, 1 - sp / 20); // wheelspin off the track, less when crawling
    a += drive;
  }
  if (brakeIn > 0) {
    if (airborne) { /* no tyre contact */ }
    else if (v > 0.5) {
      braking = brakeIn * brakeDecel(v);
      if (c.onGrass) braking *= tarmacRunoff ? P.RUNOFF_BRAKE : P.GRASS_BRAKE;   // wheels lock on grass
      a -= braking;
    }
    else if (throttle <= 0) { reversing = true; if (v > -9) a -= (c.onGrass ? 7 : 5) * brakeIn; }
  }
  if (throttle > 0 && v < -0.5) a += brakeDecel(0);      // throttle stops a reversing car
  const drag = P.DRAG * (1 - P.TOW_DRAG * (c.tow || 0)) * (boost ? 0.5 : 1);
  a -= Math.sign(v) * (drag * v * v + P.ROLL);
  if (c.onGrass) a -= Math.sign(v) * (tarmacRunoff ? P.RUNOFF_DRAG : P.GRASS_DRAG + P.GRASS_DRAGV * sp);

  // ---- grip ----
  let mu = P.MU;
  if (spin) mu *= 0.3;
  if (slick) mu *= 0.35;
  if (c.onGrass) mu *= tarmacRunoff ? P.RUNOFF_MU : P.GRASS_MU;
  else if (c.kerb) mu *= P.KERB_GRIP;
  mu *= 1 - P.DIRTY_GRIP * (c.dirty || 0);
  if (sp > 3) c.tyreT = (c.tyreT || 0) + dt;
  mu *= 1 - P.WARM_GRIP * Math.max(0, 1 - (c.tyreT || 0) / P.WARM_T);
  const load = P.G + P.DF * v * v * (c.onGrass && !tarmacRunoff ? P.GRASS_DF : 1); // vertical load per unit mass
  const dF = clamp((a) * P.TRANSFER, -0.06 * load, 0.06 * load); // + under power: load moves back
  const fzF = load * (P.B / P.WB) - dF, fzR = load * (P.A / P.WB) + dF;
  // Lock-up: hard braking while the front tyres are also asked to turn.
  const lockDemand = brakeIn * (0.55 + Math.min(1.2, Math.abs(d) * 4)) * (braking > 0 ? 1 : 0);
  c.lockup = clamp((lockDemand - 0.85) * 2.5, 0, 1);
  const capF = mu * P.MU_F * fzF * (1 - P.BRAKE_LAT * brakeIn) * (1 - 0.3 * c.lockup)
    * (1 - P.WING_GRIP * (c.wingDamage || 0));
  const capR0 = mu * P.MU_R * fzR;
  const tr = drive / (capR0 * P.TRACTION);
  const capR = capR0 * Math.sqrt(Math.max(0.25, 1 - tr * tr));

  // ---- tyre forces (per unit mass) ----
  const r = c.yawRate;
  const vxf = v, vyf = c.vy + P.A * r;
  const vLongW = vxf * cd + vyf * sd, vLatW = -vxf * sd + vyf * cd;
  const aF = Math.atan2(vLatW, Math.max(Math.abs(vLongW), P.U0));
  const vLatR = c.vy - P.B * r;
  const aR = Math.atan2(vLatR, Math.max(Math.abs(v), P.U0));
  const Fw = airborne ? 0 : -capF * tyreCurve(aF / P.ALPHA_PEAK, P.FALL_F);
  const Fr = airborne ? 0 : -capR * tyreCurve(aR / P.ALPHA_PEAK_R, P.FALL_R);
  const exF = Math.max(0, Math.abs(aF) / P.ALPHA_PEAK - 1), exR = Math.max(0, Math.abs(aR) / P.ALPHA_PEAK_R - 1);
  // Sliding tyres scrub speed.
  const scrub = P.SCRUB * (Math.min(1, exF) * capF * 0.5 + Math.min(1, exR) * capR * 0.5);
  const Ffx = -Fw * sd, Ffy = Fw * cd;
  const ay = Ffy + Fr;
  const ax = a + Ffx - Math.sign(v) * scrub;

  // ---- integrate (car frame) ----
  // Brakes, drag and scrub stop the car but never drive it backwards; the r*vy term (sideways speed
  // turning into forward speed as the car rotates, e.g. in a spin) is kinematics and not clamped.
  let nv = v + ax * dt;
  if (!reversing && v >= 0 && nv < 0) nv = 0;
  if (v < 0 && nv > 0 && !(throttle > 0)) nv = 0;
  nv += r * c.vy * dt;
  if (Math.abs(nv) < 0.05 && !(throttle > 0) && !reversing && Math.abs(c.vy) < 0.5) nv = 0;
  c.vy += (ay - r * v) * dt;
  c.yawRate += ((P.A * Ffy - P.B * Fr) / P.KZ2) * dt;
  // Stability assist (keeps keyboard driving fun): when the car rotates faster than the steering asks
  // for (oversteer, snap on a direction change), gently pull the yaw rate back. Off during item spins
  // and in the air, and it never adds rotation.
  if (P.ASSIST > 0 && !spin && !airborne && sp > 8) {
    const rMax = (latLimit(sp, mu) / sp) * 1.05;
    const rRef = clamp((v * Math.tan(d)) / P.WB, -rMax, rMax);
    const over = Math.sign(c.yawRate) !== Math.sign(rRef) ? c.yawRate : c.yawRate - rRef;
    if (Math.abs(c.yawRate) > Math.abs(rRef) || Math.sign(c.yawRate) !== Math.sign(rRef)) {
      c.yawRate -= over * Math.min(1, P.ASSIST * dt);
    }
  }
  // Parked car: settle completely.
  if (nv === 0 && Math.abs(c.vy) < 0.05 && Math.abs(c.yawRate) < 0.02) { c.vy = 0; c.yawRate = 0; }
  c.v = nv;

  c.h = wrapAngle(c.h + c.yawRate * dt);
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  c.x += (ch * c.v - sh * c.vy) * dt;
  c.z += (sh * c.v + ch * c.vy) * dt;
  c.wheelRot += (c.v * dt) / 0.36;
  c.slipAngle = Math.abs(c.v) > 2 || Math.abs(c.vy) > 2 ? aR : 0;
  c.slip = clamp(Math.max(exF * 0.8, exR * 1.2, c.lockup), 0, 1);

  const loc = locate(T, c.x, c.z, c.idx);
  c.idx = loc.i; c.lat = loc.lat; c.s = loc.s;
  const alat = Math.abs(loc.lat);
  c.kerb = alat > T.hw && alat <= T.hw + P.KERB_W && Math.abs(T.curvS[loc.i]) > P.KERB_CURV;
  c.onGrass = !c.kerb && alat > T.hw + 0.7;

  c.hitCool = Math.max(0, c.hitCool - dt);
  wallContact(c, T, loc);
  c._lx = c.x; c._lz = c.z;
}

// Barrier: find the deepest body corner past the barrier face, push the car out and apply an impulse
// there (restitution + friction), which scrubs the normal speed and yaws the car.
const CORNERS = [[2.5, 0.95], [2.5, -0.95], [-2.2, 0.95], [-2.2, -0.95], [0, 1.0], [0, -1.0]];
function wallContact(c, T, loc) {
  const i = loc.i, nx = T.nx[i], nz = T.nz[i];
  const face = T.wall - 0.15;
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  let best = 0, brx = 0, brz = 0, side = 0, bf = 0;
  for (const [f, l] of CORNERS) {
    const rx = ch * f - sh * l, rz = sh * f + ch * l;
    const lat = loc.lat + rx * nx + rz * nz;
    const pen = Math.abs(lat) - face;
    if (pen > best) { best = pen; brx = rx; brz = rz; side = Math.sign(lat); bf = f; }
  }
  if (best <= 0) return;
  // Wall normal, pointing out of the track into the barrier.
  const Nx = nx * side, Nz = nz * side;
  c.x -= Nx * best; c.z -= Nz * best;
  c.lat -= side * best;
  const [vx, vz] = worldVel(c);
  const pvx = vx - c.yawRate * brz, pvz = vz + c.yawRate * brx;
  const vn = pvx * Nx + pvz * Nz;
  if (vn <= 0) return;
  const rn = brx * Nz - brz * Nx;
  const jn = ((1 + P.E_WALL) * vn) / (1 / P.M + (rn * rn) / IZ());
  applyImpulse(c, -Nx * jn, -Nz * jn, brx, brz);
  // Tangential friction along the barrier.
  const tx = -Nz, tz = Nx;
  const [vx2, vz2] = worldVel(c);
  const vt = (vx2 - c.yawRate * brz) * tx + (vz2 + c.yawRate * brx) * tz;
  const rt = brx * tz - brz * tx;
  let jt = -vt / (1 / P.M + (rt * rt) / IZ());
  jt = clamp(jt, -P.FR_WALL * jn, P.FR_WALL * jn);
  applyImpulse(c, tx * jt, tz * jt, brx, brz);
  addDamage(c, vn, bf > 1);
  reportImpact(c, vn, c.x + brx, c.z + brz, 'wall');
}

// Car-to-car: two circles per car. Overlaps are pushed apart and resolved with an impulse along the
// contact normal (restitution + friction) at the contact point, so off-centre hits yaw the cars.
// Also works out slipstream (c.tow) and dirty air (c.dirty) for the next physics step.
export function collideCars(cars, dt = 1 / 120) {
  const R = 1.15, OFF = 1.45;
  for (const c of cars) { c.tow = 0; c.dirty = 0; }
  for (let a = 0; a < cars.length; a++) {
    for (let b = a + 1; b < cars.length; b++) {
      const A = cars[a], B = cars[b];
      const ddx = B.x - A.x, ddz = B.z - A.z, d2 = ddx * ddx + ddz * ddz;
      if (d2 < P.TOW_RANGE * P.TOW_RANGE) { aero(A, B, ddx, ddz); aero(B, A, -ddx, -ddz); }
      if (d2 > 64) continue;
      for (const ka of [-OFF, OFF]) for (const kb of [-OFF, OFF]) {
        const cha = Math.cos(A.h), sha = Math.sin(A.h), chb = Math.cos(B.h), shb = Math.sin(B.h);
        const ax = A.x + cha * ka, az = A.z + sha * ka;
        const bx = B.x + chb * kb, bz = B.z + shb * kb;
        const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
        if (d < 0.001 || d >= 2 * R) continue;
        const ux = dx / d, uz = dz / d;
        const push = (2 * R - d) / 2;
        A.x -= ux * push; A.z -= uz * push; B.x += ux * push; B.z += uz * push;
        // Contact point and lever arms.
        const px = (ax + bx) / 2, pz = (az + bz) / 2;
        const rax = px - A.x, raz = pz - A.z, rbx = px - B.x, rbz = pz - B.z;
        const [avx, avz] = worldVel(A), [bvx, bvz] = worldVel(B);
        const vax = avx - A.yawRate * raz, vaz = avz + A.yawRate * rax;
        const vbx = bvx - B.yawRate * rbz, vbz = bvz + B.yawRate * rbx;
        const rvx = vbx - vax, rvz = vbz - vaz;
        const vn = rvx * ux + rvz * uz;          // < 0: closing
        A.bump = B.bump = 0.2;
        if (vn >= 0) continue;
        const ran = rax * uz - raz * ux, rbn = rbx * uz - rbz * ux;
        const K = 2 / P.M + (ran * ran + rbn * rbn) / IZ();
        const jn = (-(1 + P.E_CAR) * vn) / K;
        applyImpulse(A, -ux * jn, -uz * jn, rax, raz);
        applyImpulse(B, ux * jn, uz * jn, rbx, rbz);
        // friction
        const tx = -uz, tz = ux;
        const vt = rvx * tx + rvz * tz;
        const rat = rax * tz - raz * tx, rbt = rbx * tz - rbz * tx;
        let jt = -vt / (2 / P.M + (rat * rat + rbt * rbt) / IZ());
        jt = clamp(jt, -P.FR_CAR * jn, P.FR_CAR * jn);
        applyImpulse(A, -tx * jt, -tz * jt, rax, raz);
        applyImpulse(B, tx * jt, tz * jt, rbx, rbz);
        const closing = -vn;
        // The nose took the hit if the contact is on its front circle and ahead of it.
        const aFront = ka > 0 && ux * cha + uz * sha > 0.35;
        const bFront = kb > 0 && -(ux * chb + uz * shb) > 0.35;
        addDamage(A, closing, aFront); addDamage(B, closing, bFront);
        reportImpact(A, closing, px, pz, 'car'); reportImpact(B, closing, px, pz, 'car');
      }
    }
  }
}

// Slipstream and dirty air on `c` from a car `o` at offset (dx, dz).
function aero(c, o, dx, dz) {
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  const fwd = dx * ch + dz * sh, side = Math.abs(-dx * sh + dz * ch);
  if (fwd < 3 || side > P.TOW_WIDTH) return;
  const lat = 1 - 0.5 * (side / P.TOW_WIDTH);
  const tow = clamp(1 - (fwd - 3) / (P.TOW_RANGE - 3), 0, 1) * lat;
  if (tow > c.tow) c.tow = tow;
  if (fwd < P.DIRTY_RANGE) {
    const dirty = (1 - fwd / P.DIRTY_RANGE) * lat;
    if (dirty > c.dirty) c.dirty = dirty;
  }
}
