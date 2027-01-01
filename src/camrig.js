// Driving cameras: where the chase and cockpit cameras sit and look, frame by frame. Pure math (no three.js), so
// the node tests can drive it; main.js copies pos / look / fov / roll onto the render camera (updateCamera).
//
// Chase cam: hung off the car on springs, not bolted to it.
//   yaw     follows the car's heading on an angular spring, pulled part way toward the direction of travel, so a
//           slide shows the car's flank and a quick direction change swings the view a beat late
//   range   the car pulls away under power and the camera closes in under braking (from the smoothed
//           longitudinal g), and it sits a little lower and closer at speed
//   look    ahead along the travel direction and into the corner (from the yaw rate), further at speed
// Cockpit (single-seater): the driver's head on a spring: thrown forward under braking, back under power, to the
//   outside in a corner; the view pitches a touch with the nose, rolls a touch with the body, and the eyes look
//   into the corner. Bike and truck onboard keep their mesh eye points and get the look-in and FOV only.
// Speed: FOV opens with speed on a curve (quick at first, then flattening), smoothed so braking visibly pulls it
//   back, plus a fine road buzz that grows with speed. No shake from this file beyond that buzz (impacts, kerbs and
//   gravel shake through feel.js).
// Reduced motion (o.calm 0..1, 1 = full): the buzz goes, head motion, look-in and FOV change shrink.
//
//   const rig = new CamRig();  rig.update(c, o)  ->  rig.pos, rig.look ({x,y,z}), rig.fov (deg), rig.roll (rad)
//   o: { mode: 'chase' | 'cockpit', kind, calm, eye: {x,y,z} | null (mesh eye point for bike / truck onboard) }
// Time comes from the car's own sim clock (c.t), so pause, hit-stop, slow motion and ?ts= all move it correctly.

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const TAU = Math.PI * 2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// second-order spring toward a target (sub-stepped so a long frame stays stable)
function spring(s, target, f, z, dt) {
  const w = TAU * f, n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; }
  return s.x;
}
const S0 = () => ({ x: 0, v: 0 });

// Per-kind tuning. back/up: chase distance and height (m); lead: look-ahead (m) at rest and per m/s;
// fov0/fovSpan/fovV: FOV at rest, extra at speed, speed scale; yawHz/yawZ: chase-yaw spring; beta: share of the
// body slip the chase view follows; lonK: metres of range per m/s^2 (car pulls away / closes in).
export const CAM = {
  car: { back: 7, up: 2.2, lookUp: 1.0, lead: 6, leadV: 0.05, fov0: 60, fovSpan: 19, fovV: 48, yawHz: 2.2, yawZ: 0.8, beta: 0.55, lonK: 0.035, lonCap: 1.2, into: 0.22,
    cockpit: { eye: [-0.15, 0.92], fov0: 57, fovSpan: 12, fovV: 50, headHz: 3.2, headZ: 0.55, headLon: 0.0022, headLat: 0.0020, headCap: 0.06, pitchK: 0.0016, rollK: 0.0006, into: 0.16 } },
  bike: { back: 5.5, up: 2.0, lookUp: 1.0, lead: 6, leadV: 0.05, fov0: 60, fovSpan: 15, fovV: 50, yawHz: 2.6, yawZ: 0.85, beta: 0.4, lonK: 0.04, lonCap: 1.0, into: 0.2,
    cockpit: { fov0: 61, fovSpan: 10, fovV: 50, into: 0.12 } },
  truck: { back: 11.5, up: 4.6, lookUp: 2.0, lead: 9, leadV: 0.05, fov0: 60, fovSpan: 11, fovV: 30, yawHz: 1.6, yawZ: 0.8, beta: 0.5, lonK: 0.06, lonCap: 1.0, into: 0.18,
    cockpit: { fov0: 65, fovSpan: 5, fovV: 30, into: 0.12 } },
  // STOCK: a longer, taller car than the single-seater: a little further back and higher; onboard from the mesh eye
  stock: { back: 7.8, up: 2.55, lookUp: 1.1, lead: 6.5, leadV: 0.05, fov0: 60, fovSpan: 17, fovV: 48, yawHz: 2.0, yawZ: 0.8, beta: 0.55, lonK: 0.04, lonCap: 1.2, into: 0.22,
    cockpit: { fov0: 62, fovSpan: 9, fovV: 45, into: 0.14 } },
};

export class CamRig {
  constructor() { this.pos = { x: 0, y: 0, z: 0 }; this.look = { x: 0, y: 0, z: 0 }; this.fov = 60; this.roll = 0; this.reset(); }
  reset() {
    this.init = false; this.lastT = -1; this.yaw = S0(); this.lon = S0(); this.hx = S0(); this.hz = S0(); this.into = S0();
    this.ax = 0; this.ay = 0; this.lastV = 0; this.lx = 0; this.lz = 0; this.fovS = -1; this.buzzT = 0; this.mode = '';
  }
  update(c, o = {}) {
    const kind = CAM[c.kind] ? c.kind : 'car', K = CAM[kind], mode = o.mode === 'cockpit' ? 'cockpit' : 'chase';
    const calm = clamp(o.calm ?? 1, 0, 1);
    const t = c.t || 0;
    // clock went back (new race) or the car jumped (reset onto the track): snap instead of swinging across
    if (t < this.lastT - 1e-6 || Math.hypot((c.x || 0) - this.lx, (c.z || 0) - this.lz) > 25) this.init = false;
    const dt = this.lastT < 0 || !this.init ? 0 : clamp(t - this.lastT, 0, 0.1);
    this.lastT = t; this.lx = c.x || 0; this.lz = c.z || 0;
    const v = c.v || 0, vy = c.vy || 0, sp = Math.hypot(v, vy), r = c.yawRate || 0;
    const h = c.h || 0;
    // smoothed accelerations in the car frame (m/s^2): longitudinal from the speed change, lateral from v * yaw rate
    if (dt > 0) {
      const axRaw = clamp((v - this.lastV) / dt, -60, 40), ayRaw = clamp(v * r, -60, 60);
      const k = 1 - Math.exp(-dt / 0.09);
      this.ax += (axRaw - this.ax) * k; this.ay += (ayRaw - this.ay) * k;
    }
    this.lastV = v;
    if (!this.init || mode !== this.mode) {
      // snap on the first frame and on a view change
      this.yaw.x = h; this.yaw.v = 0; this.lon.x = 0; this.lon.v = 0; this.hx.x = this.hz.x = this.hx.v = this.hz.v = 0;
      this.into.x = this.into.v = 0; this.fovS = -1; this.mode = mode;
    }
    this.init = true;
    const beta = sp > 4 ? wrap(Math.atan2(vy, Math.max(0.1, Math.abs(v)))) * (v < 0 ? -1 : 1) : 0;   // body slip
    const travel = h + beta;
    // look into the corner: where the car will be pointing in a fraction of a second
    const intoT = clamp(r * (mode === 'cockpit' ? K.cockpit.into : K.into), -0.2, 0.2) * (0.5 + 0.5 * calm);
    spring(this.into, intoT, 1.4, 0.9, dt);
    if (dt === 0) this.into.x = intoT;
    const spk = 1 - Math.exp(-Math.max(0, v) / (mode === 'cockpit' ? K.cockpit.fovV : K.fovV));
    const C = mode === 'cockpit' ? K.cockpit : K;
    const fovT = C.fov0 + C.fovSpan * spk * (0.4 + 0.6 * calm);
    // FOV: opens quickly, comes back a little slower (so a big stop reads as the world rushing back in)
    if (this.fovS < 0) this.fovS = fovT;
    else this.fovS += (fovT - this.fovS) * (1 - Math.exp(-dt / (fovT > this.fovS ? 0.35 : 0.5)));
    // and a breath with the longitudinal g: narrows a touch under heavy braking, widens a touch under power
    this.fov = this.fovS + clamp(this.ax * 0.04, -1.6, 0.6) * calm;
    // fine road buzz: grows with speed, doubles on kerbs and off the track (feel.js adds the big kerb / gravel shake)
    this.buzzT += dt;
    const bz = calm >= 1 && o.buzz !== false ? clamp(sp / 90, 0, 1) ** 2 * (c.kerb ? 2 : c.onGrass ? 2.5 : 1) : 0;
    const buzzY = bz * 0.006 * (Math.sin(this.buzzT * 71) * 0.6 + Math.sin(this.buzzT * 113 + 1.3) * 0.4);
    const buzzP = bz * 0.0012 * (Math.sin(this.buzzT * 53 + 0.7) * 0.5 + Math.sin(this.buzzT * 97) * 0.5);

    if (mode === 'chase') {
      const yawT = h + K.beta * beta;
      // unwrap the target next to the current yaw, then spring to it
      const tgt = this.yaw.x + wrap(yawT - this.yaw.x);
      spring(this.yaw, tgt, K.yawHz, K.yawZ, dt);
      if (Math.abs(wrap(this.yaw.x - yawT)) > 1.2) { this.yaw.x = this.yaw.x + wrap(yawT - this.yaw.x) - Math.sign(wrap(yawT - this.yaw.x)) * 1.2; this.yaw.v = 0; }   // never lose the car
      const lonT = clamp(this.ax * K.lonK, -K.lonCap, K.lonCap) * calm;
      spring(this.lon, lonT, 1.6, 0.9, dt);
      const fast = clamp(sp / 80, 0, 1);
      const back = K.back * (1 - 0.07 * fast) + this.lon.x, up = K.up * (1 - 0.06 * fast);
      const cy = Math.cos(this.yaw.x), sy = Math.sin(this.yaw.x);
      this.pos.x = c.x - cy * back; this.pos.z = c.z - sy * back; this.pos.y = up + (c.airY || 0) * 0.6 + buzzY;
      const la = travel + this.into.x, lead = K.lead + K.leadV * sp;
      this.look.x = c.x + Math.cos(la) * lead; this.look.z = c.z + Math.sin(la) * lead;
      this.look.y = K.lookUp + (c.airY || 0) * 0.8 + buzzP * lead;
      this.roll = 0;
      return this;
    }
    // ---- cockpit ----
    const hx = Math.cos(h), hz = Math.sin(h), rx = -hz, rz = hx;   // forward, right
    const la = h + this.into.x;
    if (o.eye) {
      // bike / truck onboard: the mesh's eye point; look-in, FOV and buzz from here
      this.pos.x = o.eye.x; this.pos.y = o.eye.y + buzzY * 0.5; this.pos.z = o.eye.z;
      const d = kind === 'truck' ? 40 : 30;
      this.look.x = c.x + Math.cos(la) * d; this.look.z = c.z + Math.sin(la) * d;
      this.look.y = (kind === 'truck' ? this.pos.y - 1.2 : 0.8) + buzzP * d;
      this.roll = 0;
      return this;
    }
    // single-seater: the head on its neck. Braking throws it forward, power back, a corner to the outside.
    const m = 0.35 + 0.65 * calm;
    const lonH = clamp(-this.ax * C.headLon, -C.headCap, C.headCap) * m;   // + = forward
    const latH = clamp(-this.ay * C.headLat, -C.headCap, C.headCap) * m;   // + = to the right (ay > 0: turning right, head goes left)
    spring(this.hx, lonH, C.headHz, C.headZ, dt); spring(this.hz, latH, C.headHz, C.headZ, dt);
    if (dt === 0) { this.hx.x = lonH; this.hz.x = latH; }
    const [ef, ey] = C.eye;
    const f = ef + this.hx.x, l = this.hz.x;
    this.pos.x = c.x + hx * f + rx * l; this.pos.z = c.z + hz * f + rz * l; this.pos.y = ey + (c.airY || 0) + buzzY * 0.5;
    const d = 30;
    // nose dives under braking (look drops a touch), squats under power
    const pitch = clamp(this.ax * C.pitchK, -0.03, 0.03) * m;
    this.look.x = c.x + Math.cos(la) * d; this.look.z = c.z + Math.sin(la) * d;
    this.look.y = 0.75 + (c.airY || 0) + (pitch + buzzP) * d;
    // the body rolls out of the corner, the driver holds the horizon: a small net roll
    this.roll = clamp(this.ay * C.rollK, -0.04, 0.04) * m;
    return this;
  }
}
