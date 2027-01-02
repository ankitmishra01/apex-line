// Instant replay: a ring buffer of every car's pose at ~30 Hz, and a TV-style director that plays it back.
//   const rec = new ReplayRecorder(cars.length);  rec.sample(raceT, cars)  (call every physics step; it decimates)
//   const pb = new ReplayPlayer(rec, T, cars);    pb.step(realDt); pb.apply(proxies); pb.camera(camera, meshes)
// Works for any grid size. Memory: frames x (1 + cars x FIELDS) floats; 12 cars x 5 min at 30 Hz is ~15.7 MB (38 fields).
import * as THREE from '../vendor/three.module.js';
import { partsMask, partsFromMask, CRASH_TYPES } from './impact.js';   // IMPACT
import { makeTyres, packTyres, unpackTyres } from './tyres.js';      // TYRES
import { pitCode } from './pits.js';   // PITS

const HZ = 30;
const MAX_SECONDS = 300;                       // keep the last 5 minutes
const BUDGET_FLOATS = 4.5e6;                   // ~18 MB ceiling whatever the grid size
// per-car fields
const F = {
  x: 0, z: 1, h: 2, airY: 3, steer: 4, wheelRot: 5, v: 6, brake: 7, throttle: 8, yawRate: 9,
  damage: 10, wingDamage: 11, laps: 12, lean: 13, wheelie: 14, stoppie: 15, tuck: 16, fallen: 17,
  fallSide: 18, rx: 19, ry: 20, rz: 21, rrot: 22, rvx: 23, rvz: 24, prog: 25, ammo: 26, s: 27,
  crash: 28, parts: 29,   // IMPACT: crash type (0 none, 1 lowside, 2 highside), broken-parts bitmask;
                          // PITS: the pit state rides in the parts field too (mask + 16384 x pitCode in 1/64 steps; 14 part bits, max ~5.2M stays exact in float32), so 12 cars fit 5 min
  fallenT: 30,            // bike crash animation clock (s since the crash)
  bendFR: 31, bendFL: 32, bendRR: 33, bendRL: 34,   // car wheel bend 0..1 per corner (camber / wobble)
  roll: 35, pitch: 36,   // race trucks: body roll / pitch (the truck mesh's userData.pose)
  tyres: 37,   // TYRES: wear / flat spot / puncture of every wheel in one exact integer (tyres.js packTyres);
               // the locked wheel rides in the brake field (brake + 2 x (wheel + 1)), so 12 cars still fit 5 min
};
export const NF = Math.max(...Object.values(F)) + 1;
export { F as REPLAY_FIELDS };
const TAU = Math.PI * 2;

export class ReplayRecorder {
  constructor(nCars) {
    this.n = nCars;
    this.stride = 1 + nCars * NF;
    this.cap = Math.max(HZ * 20, Math.min(HZ * MAX_SECONDS, Math.floor(BUDGET_FLOATS / this.stride)));
    this.buf = new Float32Array(this.cap * this.stride);
    this.clear();
  }
  clear() { this.head = 0; this.count = 0; this.nextT = -Infinity; }
  get bytes() { return this.buf.byteLength; }
  // trackLen: lap length, to give each frame a running-order value (laps x L + s)
  sample(t, cars, trackLen) {
    if (t < this.nextT) return;
    // finishers rank above everyone still racing, in finishing order; small integers stay exact in a Float32
    const fin = cars.filter((c) => c?.finished).sort((a, b) => (a.finishTime || 0) - (b.finishTime || 0));
    this.nextT = t + 1 / HZ - 1e-6;
    const o = this.head * this.stride, b = this.buf;
    b[o] = t;
    for (let k = 0; k < this.n; k++) {
      const c = cars[k], p = o + 1 + k * NF;
      if (!c) continue;
      b[p + F.x] = c.x; b[p + F.z] = c.z; b[p + F.h] = c.h; b[p + F.airY] = c.airY || 0;
      b[p + F.steer] = c.steer || 0; b[p + F.wheelRot] = (c.wheelRot || 0) % TAU; b[p + F.v] = c.v || 0;
      b[p + F.brake] = (c.input?.brake || 0) + (c.tyres && c.tyres.flatOn >= 0 ? 2 * (c.tyres.flatOn + 1) : 0); b[p + F.throttle] = c.input?.throttle || 0; b[p + F.yawRate] = c.yawRate || 0;
      b[p + F.damage] = c.damage || 0; b[p + F.wingDamage] = c.wingDamage || 0; b[p + F.laps] = c.laps || 0;
      b[p + F.lean] = c.lean || 0; b[p + F.wheelie] = c.wheelie || 0; b[p + F.stoppie] = c.stoppie || 0;
      b[p + F.tuck] = c.tuck || 0; b[p + F.fallen] = c.fallen || 0; b[p + F.fallSide] = c.fallSide || 1;
      const r = c.fallen > 0 && c.rider;
      b[p + F.rx] = r ? r.x : 0; b[p + F.ry] = r ? r.y : -99; b[p + F.rz] = r ? r.z : 0;
      b[p + F.rrot] = r ? r.rot : 0; b[p + F.rvx] = r ? r.vx : 0; b[p + F.rvz] = r ? r.vz : 0;
      b[p + F.prog] = c.finished ? 4e6 - fin.indexOf(c) : (c.laps || 0) * (trackLen || 1) + (c.s || 0);
      b[p + F.ammo] = c.ammo ?? -1; b[p + F.s] = c.s || 0;
      b[p + F.roll] = c.roll || 0; b[p + F.pitch] = c.pitch || 0;
      b[p + F.crash] = Math.max(0, CRASH_TYPES.indexOf(c.crashType ?? null)); b[p + F.parts] = partsMask(c.partsLost) + 16384 * Math.round(pitCode(c) * 64);   // PITS: packed with the parts mask
      b[p + F.fallenT] = c.fallen > 0 ? c.fallenT || 0 : 0;
      const wb = c.wheelBend;
      b[p + F.bendFR] = wb ? wb[0] : 0; b[p + F.bendFL] = wb ? wb[1] : 0; b[p + F.bendRR] = wb ? wb[2] : 0; b[p + F.bendRL] = wb ? wb[3] : 0;
      b[p + F.tyres] = packTyres(c.tyres);   // TYRES
    }
    this.head = (this.head + 1) % this.cap;
    this.count = Math.min(this.cap, this.count + 1);
  }
  // frame i in time order (0 = oldest)
  off(i) { return (((this.head - this.count + i) % this.cap + this.cap) % this.cap) * this.stride; }
  timeAt(i) { return this.buf[this.off(i)]; }
  get t0() { return this.count ? this.timeAt(0) : 0; }
  get t1() { return this.count ? this.timeAt(this.count - 1) : 0; }
  // index of the last frame with time <= t
  find(t) {
    let lo = 0, hi = this.count - 1;
    if (hi < 0) return -1;
    if (t <= this.timeAt(0)) return 0;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.timeAt(mid) <= t) lo = mid; else hi = mid - 1; }
    return lo;
  }
}

const lerpAng = (a, b, f) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * f; };

// Pose objects that look enough like a physics car for updateCarMesh / updateBikeMesh.
export function makeProxies(cars) {
  return cars.map((c) => ({
    kind: c.kind, livery: c.livery, name: c.name, player: c.player, t: 0,
    x: c.x, z: c.z, h: c.h, airY: 0, steer: 0, wheelRot: 0, v: 0, yawRate: 0, input: { brake: 0, throttle: 0 },
    damage: 0, wingDamage: 0, laps: 0, lean: 0, wheelie: 0, stoppie: 0, tuck: 0, fallen: 0, fallSide: 1, roll: 0, pitch: 0,
    rider: null, onGrass: false, vy: 0, prog: 0, ammo: -1, s: 0,
    crashType: null, partsLost: {}, kick: { pitch: 0, roll: 0, head: 0 }, kickSeq: 0,
    replay: true, fallenT: 0, wheelBend: [0, 0, 0, 0], pitCode: 0, box: c.box ?? 0,   // PITS: pit state + team box; replay: meshes skip one-shot hooks (part-lost debris)
    tyres: makeTyres(c.kind || 'car'),   // TYRES: filled from the recording each frame
  }));
}

// Trackside camera spots: corner apexes first (outside of the bend), then fill the long gaps.
export function tracksideCameras(T, count = 10) {
  const n = T.n, minGap = T.L / (count + 3);
  const cand = [];
  for (let i = 0; i < n; i++) {
    const c = Math.abs(T.curvS[i]);
    if (c > 0.004 && c >= Math.abs(T.curvS[(i + n - 1) % n]) && c >= Math.abs(T.curvS[(i + 1) % n])) cand.push(i);
  }
  cand.sort((a, b) => Math.abs(T.curvS[b]) - Math.abs(T.curvS[a]));
  const picked = [];
  const sd = (a, b) => { const d = Math.abs(T.s[a] - T.s[b]); return Math.min(d, T.L - d); };
  for (const i of cand) { if (picked.length >= count - 2) break; if (picked.every((j) => sd(i, j) > minGap)) picked.push(i); }
  // fill: the middle of the biggest gaps (long straights)
  while (picked.length < count) {
    const sorted = [...picked].sort((a, b) => T.s[a] - T.s[b]);
    if (!sorted.length) { picked.push(0); continue; }
    let best = -1, bg = 0;
    for (let k = 0; k < sorted.length; k++) {
      const a = sorted[k], b = sorted[(k + 1) % sorted.length];
      const g = ((T.s[b] - T.s[a]) + T.L) % T.L || T.L;
      if (g > bg) { bg = g; best = a; }
    }
    picked.push(Math.floor((best + (bg / 2) / T.ds)) % n);
  }
  picked.sort((a, b) => T.s[a] - T.s[b]);
  return picked.map((i, k) => {
    const curv = T.curvS[i];
    const side = Math.abs(curv) > 0.002 ? -Math.sign(curv) : (k % 2 ? 1 : -1);   // outside of the bend
    const lat = side * (T.wall + 4 + (k % 3) * 2);
    // look-at aim point a little before the camera, so it sees cars arriving
    return { i, s: T.s[i], x: T.px[i] + T.nx[i] * lat, z: T.pz[i] + T.nz[i] * lat, y: 5 + (k % 3) * 1.6, name: `Cam ${k + 1}` };
  });
}

const SHOT_NAMES = { trackside: 'Trackside', heli: 'Helicopter', onboard: 'Onboard', chase: 'Chase' };

export class ReplayPlayer {
  constructor(rec, T, cars) {
    this.rec = rec; this.T = T; this.cars = cars;
    this.t = rec.t0; this.speed = 1; this.playing = true;
    this.follow = 'leader';              // 'leader' | 'player'
    this.cams = tracksideCameras(T, Math.max(8, Math.min(12, Math.round(T.L / 450))));
    this.shot = null; this.shotT = 0; this.cut = 0; this.target = 0;
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.camInit = false;
    this.fov = 50;
  }
  get t0() { return this.rec.t0; }
  get t1() { return this.rec.t1; }
  get done() { return this.t >= this.rec.t1 - 1e-3; }
  seek(t) { this.t = Math.max(this.rec.t0, Math.min(this.rec.t1, t)); this.shot = null; }
  step(dt) {
    if (!this.playing) return;
    this.t = Math.min(this.rec.t1, this.t + dt * this.speed);
    if (this.done) this.playing = false;
  }
  // write the interpolated poses into proxies (from makeProxies)
  apply(px) {
    const R = this.rec, b = R.buf;
    const i = R.find(this.t); if (i < 0) return;
    const j = Math.min(R.count - 1, i + 1);
    const oa = R.off(i), ob = R.off(j);
    const ta = b[oa], tb = b[ob];
    const f = tb > ta ? Math.max(0, Math.min(1, (this.t - ta) / (tb - ta))) : 0;
    for (let k = 0; k < px.length && k < R.n; k++) {
      const pa = oa + 1 + k * NF, pb = ob + 1 + k * NF, c = px[k];
      const L = (q) => b[pa + q] + (b[pb + q] - b[pa + q]) * f;
      // a reset/teleport (or a wrap of the ring) shows up as a big jump: snap instead of sliding
      const jump = Math.hypot(b[pb + F.x] - b[pa + F.x], b[pb + F.z] - b[pa + F.z]) > 12;
      const g = jump ? 0 : f;
      c.x = b[pa + F.x] + (b[pb + F.x] - b[pa + F.x]) * g; c.z = b[pa + F.z] + (b[pb + F.z] - b[pa + F.z]) * g;
      c.h = lerpAng(b[pa + F.h], b[pb + F.h], g);
      c.airY = L(F.airY); c.steer = L(F.steer); c.v = L(F.v); c.yawRate = L(F.yawRate);
      const bk = b[pa + F.brake];   // TYRES: brake pedal + 2 x (locked wheel + 1)
      c.input.brake = bk % 2; c.input.throttle = b[pa + F.throttle];
      c.damage = b[pa + F.damage]; c.wingDamage = b[pa + F.wingDamage]; c.laps = b[pa + F.laps];
      c.lean = L(F.lean); c.wheelie = L(F.wheelie); c.stoppie = L(F.stoppie); c.tuck = L(F.tuck);
      c.roll = L(F.roll); c.pitch = L(F.pitch);
      c.fallen = b[pa + F.fallen]; c.fallSide = b[pa + F.fallSide];
      // wheels: integrate distance so the spin looks right at any playback speed
      c.wheelRot = ((c._wr ?? b[pa + F.wheelRot]) + (this.playing ? (c.v * (this._dt || 0) * this.speed) / 0.33 : 0)) % TAU;
      c._wr = c.wheelRot;
      if (c.fallen > 0 && b[pa + F.ry] > -50 && b[pb + F.ry] > -50) {
        c.rider = c.rider || {};
        Object.assign(c.rider, { x: L(F.rx), y: L(F.ry), z: L(F.rz), rot: L(F.rrot), vx: b[pa + F.rvx], vz: b[pa + F.rvz] });
      } else c.rider = null;
      c.prog = b[pa + F.prog]; c.ammo = b[pa + F.ammo]; c.s = b[pa + F.s];
      c.crashType = CRASH_TYPES[b[pa + F.crash]] ?? null; const pq = Math.floor(b[pa + F.parts] / 16384); c.partsLost = partsFromMask(b[pa + F.parts] - 16384 * pq, c.partsLost || {});
      c.fallenT = c.fallen > 0 ? L(F.fallenT) : 0;
      c.pitCode = pq / 64;   // PITS: the crew works on the car in its box; a bike stands on its rear stand
      if (c.pitCode >= 3 && c.pitCode < 4 && c.kind === 'bike') { c.stoppie = 0.12; c.lean = 0; }
      c.wheelBend = c.wheelBend || [0, 0, 0, 0];
      if (c.tyres) {   // TYRES: tyre state for the meshes (deflated / shredded) and the replay particles
        unpackTyres(c.tyres, b[pa + F.tyres], this.t);
        c.tyres.flatOn = Math.floor(bk / 2) - 1;
      }
      c.wheelBend[0] = b[pa + F.bendFR]; c.wheelBend[1] = b[pa + F.bendFL]; c.wheelBend[2] = b[pa + F.bendRR]; c.wheelBend[3] = b[pa + F.bendRL];
      c.t = this.t;
    }
  }
  targetIndex(px) {
    if (this.follow === 'player') { const k = px.findIndex((c) => c.player); if (k >= 0) return k; }
    let best = 0;
    for (let k = 1; k < px.length; k++) if (px[k].prog > px[best].prog) best = k;
    return best;
  }
  // the TV director: picks shots and cuts; returns { name, label } for the HUD
  camera(camera, px, meshes, dt) {
    this._dt = dt;
    const T = this.T;
    const tk = this.targetIndex(px);
    const c = px[tk];
    if (tk !== this.target) { this.target = tk; this.shot = null; }
    this.shotT += dt * this.speed;
    const hx = Math.cos(c.h), hz = Math.sin(c.h);
    // distance along the track from the car to each camera (positive = camera ahead)
    const sCar = c.s || 0;
    const ahead = (cam) => ((cam.s - sCar) % T.L + T.L * 1.5) % T.L - T.L * 0.5;
    const newShot = () => {
      this.cut++;
      this.shotT = 0; this.camInit = false;
      const roll = (this.cut * 0.618 + 0.13) % 1;                       // deterministic but varied sequence
      const next = this.cams.filter((cam) => ahead(cam) > 25 && ahead(cam) < 260).sort((a, b) => ahead(a) - ahead(b))[0];
      const forced = this.forceShot;                                        // debug / screenshots: hold one shot type
      if (forced === 'trackside' && next) return { type: 'trackside', cam: next, len: 9 };
      if (forced && forced !== 'trackside') return { type: forced, len: 6, side: 1 };
      if (this.calm) return next ? { type: 'trackside', cam: next, len: 14 } : { type: 'heli', len: 14, side: 1 };   // reduced motion
      if (roll < 0.55 && next) return { type: 'trackside', cam: next, len: 9 };
      if (roll < 0.75) return { type: 'heli', len: 6, side: this.cut % 2 ? 1 : -1 };
      if (roll < 0.9) return { type: 'onboard', len: 5 };
      return next ? { type: 'trackside', cam: next, len: 9 } : { type: 'chase', len: 5 };
    };
    if (!this.shot) this.shot = newShot();
    else if (this.shot.type === 'trackside') {
      const a = ahead(this.shot.cam);
      const d = Math.hypot(this.shot.cam.x - c.x, this.shot.cam.z - c.z);
      if (a < -45 || d > 300 || this.shotT > 14) this.shot = newShot();
    } else if (this.shotT > this.shot.len) this.shot = newShot();
    const sh = this.shot;
    const want = new THREE.Vector3(), look = new THREE.Vector3(c.x + hx * 2, 0.8 + (c.airY || 0), c.z + hz * 2);
    let fov = 50, smooth = 6;
    if (sh.type === 'trackside') {
      want.set(sh.cam.x, sh.cam.y, sh.cam.z);
      const d = Math.hypot(sh.cam.x - c.x, sh.cam.z - c.z);
      // keep the car about the same size in frame: zoom in as it is far away, wider as it passes
      fov = THREE.MathUtils.clamp(2 * Math.atan(9 / Math.max(1, d)) * 180 / Math.PI, 7, 55);
      look.set(c.x + hx * Math.min(6, c.v * 0.12), 0.9, c.z + hz * Math.min(6, c.v * 0.12));
      smooth = 100;                                                    // fixed camera: no position lag
    } else if (sh.type === 'heli') {
      // a long lens from ~37 m, so the car fills a sixth of the frame height (it was ~2% from 48 m at 40 deg, and the
      // slow follow left it trailing 30+ m behind the frame centre). The lead term cancels the follow's steady lag
      // (v / rate), so the camera glides without losing the car.
      const rx = -hz * sh.side, rz = hx * sh.side;
      smooth = 2.2;
      const lead = Math.max(0, c.v) / smooth;
      want.set(c.x - hx * 20 + rx * 16 + hx * lead, 26, c.z - hz * 20 + rz * 16 + hz * lead);
      const leadL = Math.max(0, c.v) / (smooth * 1.5);   // same for the aim point, which follows at 1.5x the rate
      look.set(c.x + hx * (5 + leadL), 0.5, c.z + hz * (5 + leadL));
      fov = 28;
    } else if (sh.type === 'onboard') {
      const ud = meshes[this.target]?.userData;
      if (c.kind === 'bike' && ud?.eyeValid) { want.copy(ud.eye); want.y += 0.25; want.x -= hx * 0.6; want.z -= hz * 0.6; }
      else want.set(c.x - hx * 0.55, 1.22 + (c.airY || 0), c.z - hz * 0.55);
      look.set(c.x + hx * 30, 0.7, c.z + hz * 30);
      fov = 64; smooth = 100;
    } else {
      want.set(c.x - hx * 6.5, 1.5, c.z - hz * 6.5);
      look.set(c.x + hx * 8, 0.9, c.z + hz * 8);
      fov = 58; smooth = 8;
    }
    const k = this.camInit ? 1 - Math.exp(-dt * smooth) : 1;
    this.camPos.lerp(want, k);
    this.camLook.lerp(look, this.camInit ? 1 - Math.exp(-dt * (sh.type === 'trackside' ? 10 : smooth * 1.5)) : 1);
    this.fov += (fov - this.fov) * (this.camInit ? 1 - Math.exp(-dt * 6) : 1);
    this.camInit = true;
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    if (sh.type === 'onboard' && c.kind === 'bike') camera.rotateZ(-(c.lean || 0) * 0.6);
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
    return { type: sh.type, name: sh.type === 'trackside' ? `${SHOT_NAMES.trackside} ${sh.cam.name.replace('Cam ', '')}` : SHOT_NAMES[sh.type], target: c };
  }
}
