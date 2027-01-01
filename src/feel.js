// Impact feedback ("feel"): camera trauma shake, hit-stop, FOV punch, a slow-motion crash camera and gamepad
// rumble. Pure logic, no DOM needed (node tests import it); the browser bits (matchMedia, Gamepad API) are guarded.
//
// Every effect keys off one severity band per contact (same bands for camera, hit-stop, rumble, debris, commentary):
//   0 none (< 1.5 m/s) · 1 Touch 1.5-4 · 2 Hit 4-12 · 3 Heavy 12-25 · 4 Big 25+   (normal closing speed vn, m/s)
//
// Time: hit-stop and the crash cam only change how much *sim* time runs per real frame (main.js multiplies its
// fixed-step accumulator by simScale). The sim still steps at its fixed 120 Hz, so physics, lap timing (sim time),
// replay and ghost recording stay deterministic; with feel off simScale is always 1.
//
//   const feel = new Feel({ mode: 'full' | 'calm' | 'off' });   calm = reduced motion
//   feel.onImpact(info, ctx) per consumed impact; feel.update(realDt) per frame; feel.simScale, feel.fxScale;
//   feel.applyCamera(camera, view, kind) after the gameplay camera is placed; feel.fov(baseFov).

export const BAND_NAMES = ['none', 'touch', 'hit', 'heavy', 'big'];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const sevOf = (vn) => clamp((vn - 1.5) / 28.5, 0, 1);
export function bandOf(vn) {
  if (!(vn >= 1.5)) return 0;
  return vn < 4 ? 1 : vn < 12 ? 2 : vn < 25 ? 3 : 4;
}
// Severity inside a band, 0..1 (Big saturates at 40 m/s).
const BAND_V = [[0, 1.5], [1.5, 4], [4, 12], [12, 25], [25, 40]];
export const inBand = (vn, band) => clamp((vn - BAND_V[band][0]) / (BAND_V[band][1] - BAND_V[band][0]), 0, 1);

// Normalise an impact from physics into `out` (no allocation). Accepts the WP-A contract
// {vn, vt, nx, nz, part, barrier, sev, band} and the older {strength, x, z, kind} (strength = vn / 30).
export function readImpact(im, out = {}) {
  const vn = im.vn ?? (im.strength ?? 0) * 30;
  out.vn = vn;
  out.vt = im.vt ?? 0;
  out.nx = im.nx ?? 0; out.nz = im.nz ?? 0;
  out.x = im.x; out.z = im.z; out.y = im.y ?? 0.4;
  out.kind = im.kind || (im.barrier ? 'wall' : 'car');
  out.part = im.part ?? null;
  out.barrier = im.barrier ?? (out.kind === 'car' ? 'car' : null);
  out.band = im.band ?? bandOf(vn);
  out.sev = im.sev ?? sevOf(vn);
  return out;
}

// ---------- smooth seeded noise (value noise, smoothstep-interpolated, two octaves) ----------
function hash(seed, i) {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(seed | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h & 0xffff) / 32767.5 - 1;
}
function vnoise(seed, t) {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  const a = hash(seed, i), b = hash(seed, i + 1);
  return a + (b - a) * u;
}
// -1..1, smooth in t, identical for the same (seed, t)
export const noise1 = (seed, t) => 0.72 * vnoise(seed, t) + 0.28 * vnoise(seed + 101, t * 2.13 + 17.3);

// Shake limits per view (degrees, metres). Chase cam 3 deg / 0.25 m; cockpit 1.5 deg / 0.03 m; bike onboard half that.
export const CAM_LIMITS = {
  chase: { ang: 3, roll: 4, off: 0.25 },
  cockpit: { ang: 1.5, roll: 2, off: 0.03 },
  bikeCockpit: { ang: 0.75, roll: 1, off: 0.015 },
};
export const SHAKE_FREQ = 18;            // Hz, inside the 15-25 band
export const TRAUMA_DECAY = 1.25;        // per second: a Big hit (trauma 1) fades in 0.8 s
export const TRAUMA_ADD = { 2: [0.15, 0.3], 3: [0.4, 0.6], 4: [1, 1] };
const DEG = Math.PI / 180;

export class Trauma {
  constructor({ decay = TRAUMA_DECAY, seed = 7 } = {}) { this.decay = decay; this.seed = seed; this.t = 0; this.floor = 0; this.clock = 0; }
  add(a) { this.t = clamp(this.t + a, 0, 1); }
  // dt: shake-clock time (slows in slow motion)
  update(dt) { this.t = Math.max(0, this.t - this.decay * dt); this.clock += dt; }
  get shake() { const t = Math.max(this.t, clamp(this.floor, 0, 1)); return t * t; }
  // Offsets for one view; `scale` multiplies the result (reduced motion 0.25, off 0). Writes into `out`.
  sample(lim, scale, out, time = this.clock) {
    const s = this.shake * scale, q = time * SHAKE_FREQ, k = this.seed * 16;
    out.yaw = lim.ang * DEG * s * noise1(k, q);
    out.pitch = lim.ang * DEG * s * noise1(k + 1, q);
    out.roll = lim.roll * DEG * s * noise1(k + 2, q);
    out.x = lim.off * s * noise1(k + 3, q);
    out.y = lim.off * s * noise1(k + 4, q);
    out.z = lim.off * s * noise1(k + 5, q);
    return out;
  }
}

// ---------- hit-stop ----------
export const HITSTOP_MS = { 3: [40, 70], 4: [80, 120] };
export const HITSTOP_CAP_MS = 150, HITSTOP_COOLDOWN = 0.5, HITSTOP_SCALE = 0.05, HITSTOP_EASE = 0.06;

export class HitStop {
  constructor() { this.reset(); }
  reset() { this.left = 0; this.ease = 0; this.used = 0; this.cool = 0; this.count = 0; this.totalMs = 0; }
  // Returns the milliseconds added (0 if skipped). ctx: { allowed, close, replay }
  trigger(band, vn, ctx = {}) {
    if (band < 3 || ctx.allowed === false || ctx.close || ctx.replay) return 0;
    const r = HITSTOP_MS[band], ms = r[0] + (r[1] - r[0]) * inBand(vn, band);
    let add;
    if (this.left > 0) add = Math.min(ms - this.used * 1000, HITSTOP_CAP_MS - this.used * 1000);   // extend the current one, capped
    else if (this.cool > 0) return 0;
    else { this.used = 0; add = Math.min(ms, HITSTOP_CAP_MS); this.count++; }
    add = Math.max(0, add);
    if (!add) return 0;
    this.left += add / 1000; this.used += add / 1000; this.totalMs += add;
    this.ease = HITSTOP_EASE;
    this.cool = HITSTOP_COOLDOWN + this.left;
    return add;
  }
  update(realDt) {
    this.cool = Math.max(0, this.cool - realDt);
    if (this.left > 0) { this.left = Math.max(0, this.left - realDt); return; }
    this.ease = Math.max(0, this.ease - realDt);
  }
  get active() { return this.left > 0; }
  // sim time-scale: 0.05 while held, eased back to 1 over 60 ms
  get scale() {
    if (this.left > 0) return HITSTOP_SCALE;
    if (this.ease > 0) return HITSTOP_SCALE + (1 - HITSTOP_SCALE) * (1 - this.ease / HITSTOP_EASE);
    return 1;
  }
}

// ---------- FOV punch ----------
export const FOV_PUNCH = { 3: [3, 5], 4: [6, 8] }, FOV_EASE = 0.32;
const easeOut = (p) => 1 - (1 - p) * (1 - p) * (1 - p);
export class FovPunch {
  constructor() { this.amp = 0; this.t = 1; }
  kick(band, vn) {
    const r = FOV_PUNCH[band]; if (!r) return 0;
    const a = r[0] + (r[1] - r[0]) * inBand(vn, band);
    if (a >= this.value) { this.amp = a; this.t = 0; }
    return a;
  }
  update(dt) { this.t = Math.min(FOV_EASE, this.t + dt); }
  get value() { return this.t >= FOV_EASE ? 0 : this.amp * (1 - easeOut(this.t / FOV_EASE)); }
}

// ---------- slow-motion crash cam ----------
export const SLOWMO = { scale: 0.3, min: 0.6, max: 1.2, hold: 0.35, easeIn: 0.05, easeOut: 0.15 };
export class CrashCam {
  constructor() { this.reset(); }
  reset() { this.t = 0; this.dur = 0; this.active = false; this.pos = { x: 0, y: 0, z: 0 }; this.look = { x: 0, y: 0, z: 0 }; this.target = null; this.count = 0; this.slow = true; }
  // pos: camera spot; target: the vehicle to watch (anything with x, z). slow: false = cut only (no time change)
  start(pos, target, vn, slow = true) {
    this.dur = SLOWMO.min + (SLOWMO.max - SLOWMO.min) * inBand(vn, 4);
    this.t = 0; this.active = true; this.slow = slow; this.target = target; this.count++;
    this.pos.x = pos.x; this.pos.y = pos.y; this.pos.z = pos.z;
    if (target) { this.look.x = target.x; this.look.y = 0.8; this.look.z = target.z; }
  }
  skip() { if (this.active) this.t = this.dur + SLOWMO.hold; }
  update(realDt) {
    if (!this.active) return;
    this.t += realDt;
    if (this.t >= this.dur + SLOWMO.hold) { this.active = false; this.target = null; }
  }
  get scale() {
    if (!this.active || !this.slow) return 1;
    const t = this.t, S = SLOWMO.scale;
    if (t < SLOWMO.easeIn) return 1 + (S - 1) * (t / SLOWMO.easeIn);
    if (t < this.dur) return S;
    return Math.min(1, S + (1 - S) * ((t - this.dur) / SLOWMO.easeOut));
  }
}
// A fixed trackside-style spot 15-25 m from the impact, facing it: back (or ahead) along the track and in
// from the barrier. T: track (px, pz, tx, tz, nx, nz, n); k: sample index; side: +-1 side of the hit.
export function crashCamSpot(T, k, side, alt, out) {
  const n = T.n, j = ((k + Math.round((alt ? 12 : -14) / (T.ds || 2))) % n + n) % n;
  const lat = (T.wall ?? 18) * side - side * 12;       // 12 m in from the barrier line
  out.x = T.px[j] + T.nx[j] * lat; out.z = T.pz[j] + T.nz[j] * lat; out.y = 3.2;
  return out;
}

// ---------- gamepad rumble ----------
// [ms, strong, weak]
export const RUMBLE = { 2: [80, 0.2, 0.4], 3: [150, 0.6, 0.8], 4: [300, 1, 1], kerb: [40, 0, 0.25], gravel: [120, 0.15, 0.3] };
export function rumble(preset, pads) {
  let n = 0;
  for (const p of pads || []) {
    const a = p?.vibrationActuator;
    if (!a || typeof a.playEffect !== 'function') continue;
    try { a.playEffect('dual-rumble', { startDelay: 0, duration: preset[0], strongMagnitude: preset[1], weakMagnitude: preset[2] })?.catch?.(() => {}); n++; } catch {}
  }
  return n;
}

// ---------- settings ----------
export const prefersReducedMotion = () => {
  try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};
// 'full' | 'calm' (reduced motion: shake x0.25, no FOV punch, no hit-stop, no slow-mo) | 'off' (no camera effects)
export function feelMode(params, stored) {
  const s = params?.get?.('shake');
  if (s === '0' || s === 'off') return 'off';
  if (s === 'calm' || s === 'reduced') return 'calm';
  if (s === '1' || s === 'full') return 'full';
  if (stored === 'full' || stored === 'calm' || stored === 'off') return stored;
  return prefersReducedMotion() ? 'calm' : 'full';
}

// ---------- the director ----------
export class Feel {
  constructor({ mode = 'full', seed = 7, slowmo = true, rumble: rumbleOn = true, getPads = null, padActive = null } = {}) {
    this.trauma = new Trauma({ seed });
    this.hitStop = new HitStop();
    this.fovPunch = new FovPunch();
    this.crashCam = new CrashCam();
    this.slowmoOn = slowmo;              // tests / ?slowmo=0 can turn time changes off entirely
    this.rumbleOn = rumbleOn;
    this.getPads = getPads || (() => { try { return globalThis.navigator?.getGamepads?.() || []; } catch { return []; } });
    this.padActive = padActive || (() => false);
    this._cam = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0 };
    this._surfT = 0;
    this.setMode(mode);
    this.stats = { impacts: 0, hitStops: 0, slowmos: 0, rumbles: 0 };
  }
  setMode(m) { this.mode = m === 'off' || m === 'calm' ? m : 'full'; }
  get shakeScale() { return this.mode === 'off' ? 0 : this.mode === 'calm' ? 0.25 : 1; }
  get bigMotion() { return this.mode === 'full'; }      // FOV punch, hit-stop, slow-mo
  reset() { this.trauma.t = 0; this.trauma.floor = 0; this.hitStop.reset(); this.fovPunch.amp = 0; this.fovPunch.t = FOV_EASE; this.crashCam.reset(); }

  // info: readImpact() output. ctx: { player, dist (m from the camera), close, inControl, replay, camSpot, target }
  // Returns the band. Only the player's contacts (or hits within 10 m of the camera) move the camera.
  onImpact(info, ctx = {}) {
    const band = info.band, vn = info.vn;
    this.stats.impacts++;
    if (band < 1) return band;
    const near = !ctx.player && (ctx.dist ?? Infinity) < 10;
    if (ctx.player || near) {
      const r = TRAUMA_ADD[band];
      if (r) this.trauma.add((r[0] + (r[1] - r[0]) * inBand(vn, band)) * (near ? 0.5 * (1 - ctx.dist / 10) : 1));
    }
    if (ctx.player) {
      if (this.bigMotion) {
        this.fovPunch.kick(band, vn);
        if (this.slowmoOn && this.hitStop.trigger(band, vn, { close: ctx.close && ctx.inControl, replay: ctx.replay })) this.stats.hitStops++;
      }
      if (this.rumbleOn && RUMBLE[band] && this.padActive()) this.stats.rumbles += rumble(RUMBLE[band], this.getPads());
    }
    // slow-mo crash cam: the player's Big crashes; others' Big crashes nearby only while the player isn't driving
    if (band >= 4 && this.bigMotion && ctx.camSpot && !this.crashCam.active && !ctx.replay) {
      const mine = ctx.player && !(ctx.close && ctx.inControl);
      const watch = !ctx.player && ctx.spectating && (ctx.dist ?? Infinity) < 60;
      if (mine || watch) { this.crashCam.start(ctx.camSpot, ctx.target, vn, this.slowmoOn); this.stats.slowmos++; }
    }
    return band;
  }
  // continuous floors: kerb 0.05-0.1 (harder the faster you hit it), gravel 0.15-0.25 (and their rumble);
  // rough 0..1: grass or two wheels off the road (physics c.edge), a lighter bumpy floor up to 0.12
  surface(kerb, gravel, speed, dt, rough = 0) {
    const kf = 0.05 + 0.05 * clamp((speed - 8) / 50, 0, 1);
    this.trauma.floor = speed > 8 ? (gravel ? 0.2 : kerb ? kf : 0.12 * clamp(rough, 0, 1)) : 0;
    if (!this.rumbleOn || !(kerb || gravel) || speed < 8) return;
    this._surfT -= dt;
    if (this._surfT > 0 || !this.padActive()) return;
    this._surfT = gravel ? 0.1 : 0.12;
    this.stats.rumbles += rumble(gravel ? RUMBLE.gravel : RUMBLE.kerb, this.getPads());
  }
  update(realDt) {
    this.hitStop.update(realDt);
    this.crashCam.update(realDt);
    this.fovPunch.update(realDt);
    this.trauma.update(realDt * this.fxScale);    // shake slows down in slow motion
  }
  get simScale() { return this.slowmoOn ? this.hitStop.scale * this.crashCam.scale : 1; }
  get fxScale() { return this.slowmoOn ? this.crashCam.scale : 1; }
  fov(base) { return base + (this.bigMotion ? this.fovPunch.value : 0); }
  // view: 'chase' | 'cockpit' | 'bikeCockpit'. Rotates/offsets the render camera only (nothing in gameplay reads it).
  applyCamera(camera, view = 'chase') {
    const s = this.shakeScale;
    if (!s || this.trauma.shake <= 0) return false;
    const o = this.trauma.sample(CAM_LIMITS[view] || CAM_LIMITS.chase, s, this._cam);
    camera.rotateY(o.yaw); camera.rotateX(o.pitch); camera.rotateZ(o.roll);
    camera.translateX(o.x); camera.translateY(o.y); camera.translateZ(o.z);
    return true;
  }
}

// ---------- HUD damage diagram (top view, nose up) ----------
// Part keys per vehicle kind; each is a <path>/<rect> with data-p="key" in the SVG.
export const DIAGRAM_PARTS = {
  car: ['nose', 'fl', 'fr', 'left', 'right', 'floor', 'rl', 'rr', 'rear'],
  bike: ['front', 'fairing', 'body', 'rear'],
  truck: ['cab', 'fl', 'fr', 'left', 'right', 'rl', 'rr', 'rear'],
  stock: ['nose', 'fl', 'fr', 'left', 'right', 'floor', 'rl', 'rr', 'rear'],   // STOCK: a closed sedan, same keys as the car
};
export function diagramSvg(kind) {
  const k = DIAGRAM_PARTS[kind] ? kind : 'car';
  const P = (p, d) => `<path data-p="${p}" d="${d}"/>`;
  let body;
  if (k === 'bike') {
    body = P('front', 'M17 3h6v15h-6z') + P('fairing', 'M14 19h12l-2 14h-8z') + P('body', 'M15 34h10l-1 16h-8z') + P('rear', 'M17 52h6v16h-6z');
  } else if (k === 'truck') {
    body = P('cab', 'M9 4h22v15H9z') + P('fl', 'M3 8h5v9H3z') + P('fr', 'M32 8h5v9h-5z') +
      P('left', 'M9 21h10v35H9z') + P('right', 'M21 21h10v35H21z') + P('rl', 'M3 44h5v14H3z') + P('rr', 'M32 44h5v14h-5z') + P('rear', 'M9 58h22v6H9z');
  } else if (k === 'stock') {   // STOCK: full-width body, wheels under the fenders (tyre marks sit where the car's do)
    body = P('nose', 'M10 3h20l2 7H8z') + P('fl', 'M5 11h7v10H5z') + P('fr', 'M28 11h7v10h-7z') +
      P('left', 'M8 23h7v22H8z') + P('right', 'M25 23h7v22h-7z') + P('floor', 'M16 21h8v30h-8z') +
      P('rl', 'M4 47h8v12H4z') + P('rr', 'M28 47h8v12h-8z') + P('rear', 'M8 61h24l-2 7H10z');
  } else {
    body = P('nose', 'M6 3h28v5H6z M17 8h6v10h-6z') + P('fl', 'M5 11h7v10H5z') + P('fr', 'M28 11h7v10h-7z') +
      P('left', 'M10 27h7v20h-7z') + P('right', 'M23 27h7v20h-7z') + P('floor', 'M17 19h6v34h-6z') +
      P('rl', 'M4 47h8v12H4z') + P('rr', 'M28 47h8v12h-8z') + P('rear', 'M8 62h24v6H8z');
  }
  return `<svg viewBox="0 0 40 72" aria-hidden="true">${body}</svg>`;
}
// Which diagram part a contact hit. part: physics part name if any; else from the contact point in car space.
export function partKey(kind, part, fwd, lat) {
  const raw = String(part || '').replace(/[\s_-]/g, '');
  // trailing capital L / R (sidepodL, panelR, sideL) -> left / right
  const s = (/[a-z][LR]$/.test(raw) && !/(FL|FR|RL|RR)$/.test(raw) ? raw.slice(0, -1) + (raw.endsWith('L') ? 'left' : 'right') : raw).toLowerCase();
  if (kind === 'bike') {
    if (s) { if (/front|fork/.test(s)) return 'front'; if (/fair|nose|screen/.test(s)) return 'fairing'; if (/rear|swing|tail|exhaust/.test(s)) return 'rear'; return 'body'; }   // 'side' -> body
    return fwd > 0.5 ? 'front' : fwd > 0 ? 'fairing' : fwd > -0.5 ? 'body' : 'rear';
  }
  if (s) {
    const L = /left|fl$|rl$/.test(s), R = /right|fr$|rr$/.test(s);
    if (/wheel|tyre|tire|corner|susp|^fl$|^fr$|^rl$|^rr$/.test(s)) {
      const front = /front|fl$|fr$|^f[lr]/.test(s);
      if (L || R) return (front ? 'f' : 'r') + (R ? 'r' : 'l');
    }
    if (kind === 'truck' && /cab|front|nose|bumper/.test(s)) return 'cab';
    if (/wing|nose|endplate|front/.test(s) && !/rear/.test(s)) return kind === 'truck' ? 'cab' : 'nose';
    if (/rear|gearbox|diffuser/.test(s)) return 'rear';
    if (/floor|under|plank/.test(s)) return kind === 'truck' ? 'left' : 'floor';
    if (L) return 'left'; if (R) return 'right';
  }
  const len = kind === 'truck' ? 2.6 : 1.6;
  if (fwd > len) return kind === 'truck' ? 'cab' : 'nose';
  if (fwd < -len) return 'rear';
  return lat >= 0 ? 'right' : 'left';
}
// Diagram colours in the HUD palette: fine (chalk, dim) -> amber -> red -> lost (outline only)
export function partStyle(level, lost) {
  if (lost) return 'lost';
  return level < 0.12 ? 'ok' : level < 0.5 ? 'hurt' : 'bad';
}
