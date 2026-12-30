// Computer drivers: follow the racing line with pure-pursuit steering and
// brake to the circuit's speed profile, scaled by each driver's skill.
import { P, maxSteerAt } from './physics.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function aiInput(c, T, drv, cars) {
  const v = Math.max(0, c.v);
  const look = 9 + v * 0.42;
  const j = (c.idx + Math.round(look / T.ds)) % T.n;
  let off = T.line[j] + drv.lane;

  // Ease off the racing line to pass a slower car just ahead.
  if (cars) {
    for (const o of cars) {
      if (o === c) continue;
      let ds = o.s - c.s;
      if (ds < -T.L / 2) ds += T.L;
      if (ds > 0 && ds < 22 && Math.abs(o.lat - off) < 3.2 && o.v < c.v + 1) {
        off = o.lat > 0 ? o.lat - 4.2 : o.lat + 4.2;
      }
    }
  }
  const lim = 14 / 2 - 1.6;
  off = clamp(off, -lim, lim);
  const tx = T.px[j] + T.nx[j] * off, tz = T.pz[j] + T.nz[j] * off;
  const dx = tx - c.x, dz = tz - c.z;
  const fwd = dx * Math.cos(c.h) + dz * Math.sin(c.h);
  const side = -dx * Math.sin(c.h) + dz * Math.cos(c.h);
  const alpha = Math.atan2(side, Math.max(0.1, fwd));
  const ang = Math.atan((2 * P.WB * Math.sin(alpha)) / look);
  const steer = clamp(ang / maxSteerAt(v), -1, 1);

  const k = (c.idx + Math.round((v * 0.35 + 4) / T.ds)) % T.n;
  const target = T.vmax[k] * drv.skill;
  let throttle = 0, brake = 0;
  if (v < target - 0.6) throttle = 1;
  else if (v > target + 1.2) brake = clamp((v - target) / 7, 0.2, 1);
  else throttle = 0.45;
  if (c.onGrass) throttle = Math.min(throttle, 0.6);
  return { throttle, brake, steer };
}
