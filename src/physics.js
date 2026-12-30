// Arcade open-wheel car physics. Units: metres, seconds, radians.
// Grip rises with speed (downforce), so fast corners can be taken flat and slow ones need braking.
import { locate, WALL, TRACK_WIDTH, wrapAngle } from './track.js';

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
  GRASS_MU: 0.55, GRASS_DRAG: 1.2,
};

export const latLimit = (v, mu = P.MU) => mu * (P.G + P.DF * v * v);
export const brakeDecel = (v) => P.BRAKE0 + P.BRAKEDF * v * v;
export const engineAccel = (v) => P.ENG0 * Math.max(0, 1 - (P.ENGK * v) / P.VTOP);
export const maxSteerAt = (v) => 0.42 - 0.35 * Math.min(1, Math.abs(v) / 70);

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function makeCar(T, i, lat) {
  return {
    x: T.px[i] + T.nx[i] * lat, z: T.pz[i] + T.nz[i] * lat, h: T.ang[i],
    v: 0, steer: 0, idx: i, lat, s: T.s[i], onGrass: false, slip: 0,
    wheelRot: 0, hitCool: 0,
  };
}

export function stepCar(c, inp, dt, T) {
  const v = c.v, sp = Math.abs(v);
  const target = clamp(inp.steer, -1, 1) * maxSteerAt(v);
  c.steer += clamp(target - c.steer, -dt * 2.4, dt * 2.4);

  let a = 0, reversing = false;
  if (inp.throttle > 0 && v > -0.5) a += inp.throttle * engineAccel(sp);
  if (inp.brake > 0) {
    if (v > 0.5) a -= inp.brake * brakeDecel(v);
    else if (inp.throttle <= 0) { reversing = true; if (v > -9) a -= 4 * inp.brake; }
  }
  if (inp.throttle > 0 && v < -0.5) a += brakeDecel(0);      // throttle stops a reversing car
  a -= Math.sign(v) * (P.DRAG * v * v + P.ROLL);
  if (c.onGrass) a -= Math.sign(v) * (P.GRASS_DRAG + 0.03 * sp);
  let nv = v + a * dt;
  if (!reversing && v >= 0 && nv < 0) nv = 0;
  if (v < 0 && nv > 0 && !(inp.throttle > 0)) nv = 0;
  if (Math.abs(nv) < 0.05 && !(inp.throttle > 0) && !reversing) nv = 0;

  let yaw = (nv * Math.tan(c.steer)) / P.WB;
  const lim = latLimit(sp, c.onGrass ? P.MU * P.GRASS_MU : P.MU);
  const latA = sp * Math.abs(yaw);
  c.slip = 0;
  if (latA > lim && sp > 1) {
    const k = lim / latA;
    yaw *= k;
    c.slip = 1 - k;
    nv -= Math.sign(nv) * (1 - k) * 9 * dt;  // scrubbing speed when over the limit
  }
  c.v = nv;
  c.h = wrapAngle(c.h + yaw * dt);
  c.x += Math.cos(c.h) * nv * dt;
  c.z += Math.sin(c.h) * nv * dt;
  c.wheelRot += (nv * dt) / 0.36;

  const loc = locate(T, c.x, c.z, c.idx);
  c.idx = loc.i; c.lat = loc.lat; c.s = loc.s;
  c.onGrass = Math.abs(loc.lat) > TRACK_WIDTH / 2 + 0.7;

  // Barrier: keep the car inside, scrub speed by impact angle, turn it along the wall.
  const limit = WALL - 1.1;
  c.hitCool = Math.max(0, c.hitCool - dt);
  if (Math.abs(loc.lat) > limit) {
    const over = loc.lat - Math.sign(loc.lat) * limit;
    c.x -= T.nx[loc.i] * over; c.z -= T.nz[loc.i] * over;
    let ta = T.ang[loc.i];
    if (Math.abs(wrapAngle(c.h - ta)) > Math.PI / 2) ta = wrapAngle(ta + Math.PI);
    const d = wrapAngle(c.h - ta);
    if (c.hitCool <= 0) { c.v *= 0.92 - 0.55 * Math.min(1, Math.abs(Math.sin(d)) * 1.5); c.hitCool = 0.25; c.lastHit = sp; }
    c.h = wrapAngle(c.h - d * 0.6);
    c.lat = Math.sign(loc.lat) * limit;
  }
}

// Two-circle bodies per car; push overlapping cars apart and trade a little speed.
export function collideCars(cars) {
  const R = 1.15, OFF = 1.45;
  for (let a = 0; a < cars.length; a++) {
    for (let b = a + 1; b < cars.length; b++) {
      const A = cars[a], B = cars[b];
      if ((A.x - B.x) ** 2 + (A.z - B.z) ** 2 > 64) continue;
      for (const ka of [-OFF, OFF]) for (const kb of [-OFF, OFF]) {
        const ax = A.x + Math.cos(A.h) * ka, az = A.z + Math.sin(A.h) * ka;
        const bx = B.x + Math.cos(B.h) * kb, bz = B.z + Math.sin(B.h) * kb;
        const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
        if (d > 0.001 && d < 2 * R) {
          const push = (2 * R - d) / 2, ux = dx / d, uz = dz / d;
          A.x -= ux * push; A.z -= uz * push; B.x += ux * push; B.z += uz * push;
          const diff = A.v - B.v;
          // the car behind (moving into the other) loses speed
          const aBehind = ux * Math.cos(A.h) + uz * Math.sin(A.h) > 0;
          if (aBehind && diff > 0) { A.v -= diff * 0.35; B.v += diff * 0.15; }
          else if (!aBehind && diff < 0) { B.v += diff * 0.35; A.v -= diff * 0.15; }
          A.bump = B.bump = 0.2;
        }
      }
    }
  }
}
