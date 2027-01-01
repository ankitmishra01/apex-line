// Input shaping: how keys, pad sticks and triggers become steering, throttle and brake. Pure (no DOM), so the node
// tests can drive laps with exactly what a player's keyboard or pad would send. input.js reads the devices and
// passes the raw values through here.
//
// Keyboard (keys are only on or off, so this plays the part of the driver's hands and feet)
//   steering  ramps toward full lock, slower at speed (a tap at 300 km/h is a small correction, at a hairpin the
//             wheel still goes to lock quickly); recentres fast; counter-steer (the other way from where the wheel
//             is) is fastest, so a slide can be caught
//   throttle  squeezed on over ~0.18 s, off in ~0.07 s: a slow-corner exit on a held key feeds the power in instead
//             of snapping the rear
//   brake     ~0.09 s to full pedal; while the wheel is turned it eases off a little (a keyboard trail brake:
//             a real driver bleeds off the pedal as the steering goes in, which keeps the rear in line)
// Pad: a radial dead zone that rescales (no jump at its edge), a gentle centre (more precision for small
//   corrections) that is still linear enough to catch a slide, and trigger dead zones.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const KEYS = {
  STEER_LO: 3.6,     // steering rate (full lock per second) at rest
  STEER_HI: 2.3,     // ...at STEER_V and above
  STEER_V: 70,       // m/s
  STEER_BACK: 6,     // recentring rate
  STEER_COUNTER: 8,  // rate when steering against the current wheel angle
  THR_ON: 1 / 0.18, THR_OFF: 1 / 0.07,
  BRK_ON: 1 / 0.09, BRK_OFF: 1 / 0.05,
  TRAIL: 0.22,       // brake given back at full steering lock
};
export const PAD = { DEAD: 0.08, CURVE: 0.35, TRIG_DEAD: 0.04 };

export class KeyShaper {
  constructor() { this.reset(); }
  reset() { this.steer = 0; this.thr = 0; this.brk = 0; this.out = { throttle: 0, brake: 0, steer: 0 }; }
  // keys: { throttle: 0|1, brake: 0|1, steer: -1|0|1 }; sp: vehicle speed (m/s). Returns one reused object.
  step(keys, dt, sp = 0) {
    const K = KEYS, target = clamp(keys.steer || 0, -1, 1);
    let rate;
    if (target === 0) rate = K.STEER_BACK;
    else if (this.steer * target < 0 && Math.abs(this.steer) > 0.05) rate = K.STEER_COUNTER;
    else rate = K.STEER_LO + (K.STEER_HI - K.STEER_LO) * clamp(Math.abs(sp) / K.STEER_V, 0, 1);
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);
    const tt = keys.throttle ? 1 : 0, bt = keys.brake ? 1 - K.TRAIL * Math.abs(this.steer) : 0;
    this.thr += clamp(tt - this.thr, -K.THR_OFF * dt, K.THR_ON * dt);
    this.brk += clamp(bt - this.brk, -K.BRK_OFF * dt, K.BRK_ON * dt);
    const o = this.out;
    o.steer = this.steer; o.throttle = this.thr < 0.002 ? 0 : this.thr; o.brake = this.brk < 0.002 ? 0 : this.brk;
    return o;
  }
}

// Pad stick x (-1..1) -> steering. Dead zone rescaled, then a blend of linear and cubic.
export function padSteer(ax, P = PAD) {
  const a = Math.abs(ax);
  if (!(a > P.DEAD)) return 0;
  const x = Math.min(1, (a - P.DEAD) / (1 - P.DEAD));
  return Math.sign(ax) * ((1 - P.CURVE) * x + P.CURVE * x * x * x);
}
// Trigger value (0..1) -> pedal, with a small dead zone (worn triggers rest above zero).
export function padPedal(v, P = PAD) {
  if (!(v > P.TRIG_DEAD)) return 0;
  return Math.min(1, (v - P.TRIG_DEAD) / (1 - P.TRIG_DEAD));
}
