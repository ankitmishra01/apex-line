// Procedural engine sound (Web Audio, no audio files). Silent by default: nothing is created or
// resumed until the player turns sound on (M or the Sound button).
//
// Model: the virtual Gearbox turns road speed into ratio-correct rpm and shift events; the Engine voice
// plays engine orders on the 4-stroke cycle frequency (rpm/120) through two PeriodicWaves (on/off load,
// with half orders for uneven-firing engines), firing-rate pulsed noise, a waveshaper, a load-driven
// lowpass, straight-cut gear whine, turbo whistle, limiter chop and overrun pops. Per-class numbers are
// in AUDIO_PROFILES (keyed by the physics `kind`; unknown kinds use `car`).

// ---- legacy gear models (effects.js and the HUD read them; the truck uses a 10-speed diesel display model) ----
export const GEARS = [0, 21, 32, 43, 54, 65, 76, 86, 95]; // top speed of each gear, m/s
export const TRUCK_GEARS = [0, 6, 10, 14, 18.5, 23, 27.5, 32, 36.5, 41, 45];
export const STOCK_GEARS = [0, 34, 50, 67, 86];   // STOCK: four-speed box, top of each gear (m/s) at 9,200 rpm

export function gearAndRpm(v, kind) {
  v = Math.abs(v);
  if (kind === 'truck') {   // TRUCK
    let g = 1;
    while (g < TRUCK_GEARS.length - 1 && v > TRUCK_GEARS[g]) g++;
    const lo = g === 1 ? 0 : TRUCK_GEARS[g - 1] * 0.85, hi = TRUCK_GEARS[g];
    return { gear: g, rpm: 1200 + 1400 * Math.max(0, Math.min(1, (v - lo) / (hi - lo))) };
  }
  if (kind === 'stock') {   // STOCK: long gears, a big V8 that pulls from low revs
    let g = 1;
    while (g < STOCK_GEARS.length - 1 && v > STOCK_GEARS[g]) g++;
    return { gear: g, rpm: Math.max(1800, 9200 * Math.min(1, v / STOCK_GEARS[g])) };
  }
  let g = 1;
  while (g < GEARS.length - 1 && v > GEARS[g]) g++;
  const lo = g === 1 ? 0 : GEARS[g - 1] * 0.8, hi = GEARS[g];
  const rpm = 4500 + 7500 * Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return { gear: g, rpm };
}

// ---- pure helpers (node-testable) ----
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const dbToGain = (db) => Math.pow(10, db / 20);
export const cycleHz = (rpm) => rpm / 120;                       // one 4-stroke cycle = 2 revs
export const firingHz = (rpm, cyl) => (rpm / 60) * (cyl / 2);    // dominant exhaust order, even firing
export const meshHz = (rpm, teeth) => (rpm / 60) * teeth;        // straight-cut gear whine
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const rand = (a, b) => a + Math.random() * (b - a);

// ---- per-class profiles ----
// gears: top speed (m/s) of each gear at `redline`; rpm = redline * v / gears[g].
export const AUDIO_PROFILES = {
  car: {
    kind: 'car', engine: '1.6 L 90° V6 turbo hybrid, even firing', cyl: 6, even: true,
    idle: 4500, band: [10500, 12500], redline: 12000, limiter: 12500, limiterSpeed: 0,
    gears: [0, 21, 32, 43, 54, 65, 76, 86, 95], upAt: 0.99, downAt: 0.92, upMin: 0.12, downMin: 0.09,
    shift: { upTau: 0.004, dipDb: -8, dipMs: 25, kick: 'crack', blipTau: 0.02, blipOver: 0.04, settleTau: 0.06, blipDb: 3, blipMs: 60 },
    overrun: { rate: [6, 12], dur: [0.4, 1.2], db: -16, hz: 1500 },
    jake: null, airBrakes: false,
    lp: { base: 700, load: 4000, rpm: 0.1 }, drive: [0.7, 1.5],
    whine: { teeth: 24, db: -34 }, turbo: { lo: 2000, hi: 4000, db: -40, hiss: -44 },
    noiseDb: -18, harmonics: 64, level: 0.3, limiterHz: 21,
  },
  bike: {
    kind: 'bike', engine: '1.0 L crossplane inline-4, uneven firing', cyl: 4, even: false,
    idle: 1300, band: [9000, 15500], redline: 15000, limiter: 15500, limiterSpeed: 0,
    gears: [0, 28, 40, 51, 62, 73, 86], upAt: 0.99, downAt: 0.92, upMin: 0.15, downMin: 0.12,
    shift: { upTau: 0.01, dipDb: -18, dipMs: 35, kick: 'pop', blipTau: 0.015, blipOver: 0.05, settleTau: 0.06, blipDb: 5, blipMs: 60 },
    overrun: { rate: [8, 15], dur: [0.5, 1.2], db: -13, hz: 2200 },
    jake: null, airBrakes: false,
    lp: { base: 900, load: 4500, rpm: 0.12 }, drive: [0.8, 1.8],
    whine: { teeth: 22, db: -38 }, turbo: null,
    noiseDb: -15, harmonics: 64, level: 0.28, limiterHz: 23,
  },
  truck: {
    kind: 'truck', engine: '13 L inline-6 turbodiesel, even firing', cyl: 6, even: true,
    idle: 700, band: [1100, 2600], redline: 2500, limiter: 2600, limiterSpeed: 160 / 3.6,
    gears: [0, 6.7, 8.1, 9.7, 11.6, 13.9, 16.7, 20.1, 24.1, 28.9, 34.7, 41.7, 50],
    upAt: 0.99, downAt: 0.92, upMin: 0.6, downMin: 0.45,
    shift: { upTau: 0.1, dipDb: -14, dipMs: 300, kick: 'air', blipTau: 0.12, blipOver: 0.01, settleTau: 0.15, blipDb: 1, blipMs: 150 },
    overrun: null, jake: { db: -6, drive: 3 }, airBrakes: true,
    lp: { base: 260, load: 1400, rpm: 0.4 }, drive: [0.8, 1.4],
    whine: { teeth: 30, db: -46 }, turbo: { lo: 1200, hi: 4500, db: -26, hiss: -30 },
    noiseDb: -12, harmonics: 160, level: 0.34, limiterHz: 3,
  },
  // STOCK: big naturally aspirated pushrod V8 with a cross-plane crank: uneven firing per bank, so the half
  // orders give the deep, lumpy burble; low idle, long four-speed gears with a slow manual shift, open side pipes
  stock: {
    kind: 'stock', engine: '5.9 L cross-plane V8, naturally aspirated', cyl: 8, even: false,
    idle: 1400, band: [6500, 9200], redline: 9200, limiter: 9400, limiterSpeed: 0,
    gears: [0, 34, 50, 67, 86], upAt: 0.99, downAt: 0.9, upMin: 0.35, downMin: 0.25,
    shift: { upTau: 0.03, dipDb: -16, dipMs: 110, kick: 'pop', blipTau: 0.03, blipOver: 0.06, settleTau: 0.08, blipDb: 5, blipMs: 90 },
    overrun: { rate: [4, 9], dur: [0.5, 1.4], db: -13, hz: 800 },
    jake: null, airBrakes: false,
    lp: { base: 420, load: 2600, rpm: 0.16 }, drive: [0.9, 1.9],
    whine: { teeth: 20, db: -44 }, turbo: null,
    noiseDb: -13, harmonics: 112, level: 0.32, limiterHz: 17,
  },
};
export const profileFor = (kind) => AUDIO_PROFILES[kind] || AUDIO_PROFILES.car;

// PeriodicWave coefficients on the cycle frequency: harmonic k = engine order k/2.
// Even firing: weight on k = N, 2N, 3N (f0 = N x cycle). Uneven: half orders k = N/2, 3N/2 add the growl.
// Off-load: weaker fundamental, brighter top.
export function engineWave(p, offLoad = false) {
  const n = p.harmonics, N = p.cyl;
  const real = new Float32Array(n + 1), imag = new Float32Array(n + 1);
  let seed = N * 7919 + (p.even ? 1 : 2) + (offLoad ? 101 : 0);
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 1; k <= n; k++) {
    let a = 0.035 / Math.sqrt(k);                         // combustion roughness at every cycle order
    if (k % N === 0) {
      const m = k / N;
      a = offLoad ? [0, 0.6, 0.5, 0.45, 0.4][m] ?? 0.4 / Math.sqrt(m) : [0, 1, 0.55, 0.35][m] ?? 0.3 / m;
    } else if (!p.even && (2 * k) % N === 0) {
      const m = (2 * k) / N;                              // odd half orders 1/2, 3/2, 5/2 of f0
      a = (offLoad ? 0.22 : 0.32) / Math.sqrt(m);
    }
    a *= k % N === 0 && k === N ? 1 : 0.85 + 0.3 * rnd();
    const ph = rnd() * 2 * Math.PI;
    real[k] = a * Math.cos(ph); imag[k] = a * Math.sin(ph);
  }
  return { real, imag };
}

export function shaperCurve(k = 2.5, n = 1024) {
  const c = new Float32Array(n), t = Math.tanh(k);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / t; }
  return c;
}

// ---- virtual gearbox: hysteresis, ratio-correct rpm, shift events ----
export class Gearbox {
  constructor(p = AUDIO_PROFILES.car) {
    this.p = p; this.gear = 1; this.rpm = p.idle; this.t = 0; this.lastShift = -1e9;
    this.events = []; this.limiter = false; this.governor = false;
  }
  get top() { return this.p.gears.length - 1; }
  upAt(g) { return this.p.gears[g] * this.p.upAt; }                          // up when v passes this in gear g
  downAt(g) { const G = this.p.gears; return Math.min(G[g - 1] * this.p.downAt, G[g - 1] * this.p.upAt - 1.2); } // down from g
  update(v, throttle = 1, dt = 1 / 60) {
    const p = this.p, G = p.gears;
    v = Math.abs(v || 0); this.t += dt;
    const since = this.t - this.lastShift;
    // one shift per threshold crossing, spaced by the class minimum (a braking chain is never batched)
    if (this.gear < this.top && v > this.upAt(this.gear) && since >= p.upMin) this._shift(this.gear + 1);
    else if (this.gear > 1 && v < this.downAt(this.gear) && since >= p.downMin) this._shift(this.gear - 1);
    const ratio = (p.redline * v) / G[this.gear];
    const launch = (p.idle + clamp(throttle) * 0.6 * (p.redline - p.idle)) * clamp(1 - v / (G[1] * 0.7));  // clutch slip off the line
    this.rpm = clamp(Math.max(ratio, launch), p.idle, p.redline);
    this.limiter = ratio >= p.redline * 0.995;
    this.governor = !!p.limiterSpeed && v >= p.limiterSpeed * 0.97;
    return this;
  }
  _shift(to) {
    this.events.push({ type: to > this.gear ? 'up' : 'down', from: this.gear, to, t: this.t });
    if (this.events.length > 32) this.events.shift();
    this.gear = to; this.lastShift = this.t;
  }
  drain() { const e = this.events; this.events = []; return e; }
}

// ---- one-shot budget (shared by the engine and SFX) ----
export class OneShots {
  constructor(maxPerSec = 40) { this.max = maxPerSec; this.times = []; this.total = 0; this.dropped = 0; }
  allow(t) {
    while (this.times.length && this.times[0] <= t - 1) this.times.shift();
    if (this.times.length >= this.max) { this.dropped++; return false; }
    this.times.push(t); this.total++; return true;
  }
}

const noiseCache = new WeakMap();
// One 2 s white and one 2 s pink buffer per context; every layer loops them from a random offset.
export function noiseBuffers(ctx) {
  let nb = noiseCache.get(ctx);
  if (nb) return nb;
  const n = Math.floor(ctx.sampleRate * 2);
  const white = ctx.createBuffer(1, n, ctx.sampleRate), pink = ctx.createBuffer(1, n, ctx.sampleRate);
  const w = white.getChannelData(0), pk = pink.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * 2 - 1; w[i] = x;
    b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852;
    b3 = 0.8665 * b3 + x * 0.3104856; b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
    pk[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11; b6 = x * 0.115926;
  }
  nb = { white, pink };
  noiseCache.set(ctx, nb);
  return nb;
}

// setTargetAtTime that tolerates mock params; never assigns .value per frame
const tgt = (param, v, t, tau) => { if (param && Number.isFinite(v)) param.setTargetAtTime(v, t, tau); };

// ---- the engine voice + master chain ----
export class Engine {
  // opts.ctx: inject an (Offline)AudioContext (tests); otherwise the context is created on the first unmute.
  constructor(opts = {}) {
    this.ctx = null; this.muted = true; this.duck = 1;    // silent unless the player presses M; duck < 1 while the commentary speaks
    this.active = true; this.hidden = false; this.running = false; this.view = 'chase';
    this.level = opts.level ?? 0.9;
    this.profile = AUDIO_PROFILES.car; this.gearbox = new Gearbox(this.profile);
    this.shots = new OneShots(40);
    this.events = []; this.onShift = null;
    this.rpm = this.profile.idle; this.load = 0; this.boost = 0; this.tc = false; this.tow = 0;
    this._fromAt = -1e9; this._clock = 0; this._lastDuck = 1; this._tau = 0.03; this._tauUntil = 0; this._ov = null;
    this._popUntil = 0; this._popRate = 0; this._prevThr = 0; this._prevBrake = 0; this._hissT = -9; this._dip = 1;
    this.nodes = 0;
    if (opts.ctx) { this.ctx = opts.ctx; this._offline = true; this._build(); }
  }
  get masterTarget() { return !this.muted && this.active && !this.hidden ? this.level : 0; }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  // Kept for the old call site: never creates or resumes audio (the game is silent until M).
  start() {}

  toggleMute() { this.setMuted(!this.muted); return this.muted; }
  setMuted(m) {
    this.muted = !!m;
    if (!this.muted) {
      this._ensure();                                      // created inside the M / Sound path only
      if (this.ctx && this.ctx.state === 'suspended' && !this._offline) this.ctx.resume();
      clearTimeout(this._susT);
    } else if (this.ctx && !this._offline) {
      clearTimeout(this._susT);
      this._susT = setTimeout(() => { if (this.muted && this.ctx.state === 'running') this.ctx.suspend(); }, 150);
    }
    this._gate();
  }
  // pause, menus, replay and hidden tabs: fade to silence (resume stays in the M path)
  setActive(a) { a = !!a; if (a === this.active) return; this.active = a; this._gate(); }
  _gate() { if (this.master) tgt(this.master.gain, this.masterTarget, this.now, 0.03); }

  _ensure() {
    if (this.ctx) return;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this._build();
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', () => { this.hidden = !!document.hidden; this._gate(); });
      this.hidden = !!document.hidden;
    }
  }

  _node(n) { this.nodes++; return n; }
  _build() {
    const ctx = this.ctx, N = (n) => this._node(n);
    const { white } = noiseBuffers(ctx);
    // master chain: [busses] -> mix -> compressor (safety limiter) -> master (the mute gate) -> destination
    this.master = N(ctx.createGain()); this.master.gain.value = 0; this.master.connect(ctx.destination);
    this.comp = N(ctx.createDynamicsCompressor());
    if (this.comp.threshold) { this.comp.threshold.value = -14; this.comp.ratio.value = 3; this.comp.attack.value = 0.005; this.comp.release.value = 0.15; }
    this.comp.connect(this.master);
    this.mix = N(ctx.createGain()); this.mix.connect(this.comp);
    this.engineBus = N(ctx.createGain()); this.engineBus.connect(this.mix);
    this.shotBus = N(ctx.createGain()); this.shotBus.connect(this.mix);
    // voice
    this.vol = N(ctx.createGain()); this.vol.gain.value = 0;          // level from load, view, running
    this.shiftG = N(ctx.createGain());                                // shift dips and blips only
    this.chop = N(ctx.createGain());                                  // limiter / TC / governor chop + misfires
    this.vol.connect(this.shiftG); this.shiftG.connect(this.chop); this.chop.connect(this.engineBus);
    this.lfo = N(ctx.createOscillator()); this.lfo.type = 'square'; this.lfo.frequency.value = 21;
    this.lfoAmt = N(ctx.createGain()); this.lfoAmt.gain.value = 0;
    this.lfo.connect(this.lfoAmt); this.lfoAmt.connect(this.chop.gain);
    this.oscOn = N(ctx.createOscillator()); this.oscOff = N(ctx.createOscillator());
    this.gOn = N(ctx.createGain()); this.gOff = N(ctx.createGain()); this.gOff.gain.value = 0;
    this.pre = N(ctx.createGain());
    this.shaper = N(ctx.createWaveShaper()); this.shaper.curve = shaperCurve(2.5); this.shaper.oversample = '2x';
    this.lp = N(ctx.createBiquadFilter()); this.lp.type = 'lowpass'; this.lp.frequency.value = 1500; this.lp.Q.value = 0.8;
    this.oscOn.connect(this.gOn); this.oscOff.connect(this.gOff);
    this.gOn.connect(this.pre); this.gOff.connect(this.pre); this.pre.connect(this.shaper); this.shaper.connect(this.lp); this.lp.connect(this.vol);
    // firing-rate pulsed noise: white -> bandpass(2 f0) -> gain AM'd by a sine at f0
    this.noise = N(ctx.createBufferSource()); this.noise.buffer = white; this.noise.loop = true;
    this.nBp = N(ctx.createBiquadFilter()); this.nBp.type = 'bandpass'; this.nBp.Q.value = 2;
    this.nG = N(ctx.createGain()); this.nG.gain.value = 0;
    this.am = N(ctx.createOscillator()); this.amAmt = N(ctx.createGain()); this.amAmt.gain.value = 0;
    this.noise.connect(this.nBp); this.nBp.connect(this.nG); this.nG.connect(this.lp);
    this.am.connect(this.amAmt); this.amAmt.connect(this.nG.gain);
    // gear whine and turbo whistle (after the shaper, so they stay clean)
    this.whine = N(ctx.createOscillator()); this.whineG = N(ctx.createGain()); this.whineG.gain.value = 0;
    this.whine.connect(this.whineG); this.whineG.connect(this.shiftG);
    this.turbo = N(ctx.createOscillator()); this.turboG = N(ctx.createGain()); this.turboG.gain.value = 0;
    this.turbo.connect(this.turboG); this.turboG.connect(this.shiftG);
    this.hissBp = N(ctx.createBiquadFilter()); this.hissBp.type = 'bandpass'; this.hissBp.frequency.value = 3000; this.hissBp.Q.value = 1.2;
    this.hissG = N(ctx.createGain()); this.hissG.gain.value = 0;
    this.noise.connect(this.hissBp); this.hissBp.connect(this.hissG); this.hissG.connect(this.shiftG);
    this._waves = new Map();
    this._setProfile(this.profile);
    const t = ctx.currentTime;
    for (const o of [this.oscOn, this.oscOff, this.am, this.whine, this.turbo, this.lfo]) o.start(t);
    this.noise.start(t, Math.random() * 1.9);
  }
  _setProfile(p) {
    if (!this.ctx) return;
    let w = this._waves.get(p);
    if (!w) {
      const mk = (off) => { const c = engineWave(p, off); return this.ctx.createPeriodicWave(c.real, c.imag); };
      w = { on: mk(false), off: mk(true) }; this._waves.set(p, w);
    }
    this.oscOn.setPeriodicWave(w.on); this.oscOff.setPeriodicWave(w.off);
  }

  // Legacy API: rpm/throttle from the caller. When updateFrom drives the voice, only `running` is used.
  update(rpm, throttle, running, kind) {
    this.running = !!running;
    if (!this.running) { if (this.ctx) tgt(this.vol.gain, 0, this.now, 0.05); return; }
    if (nowMs() - this._fromAt < 250) return;
    const p = profileFor(kind);
    if (kind && p !== this.profile) { this.profile = p; this.gearbox = new Gearbox(p); this.rpm = p.idle; this._setProfile(p); }
    this._drive({ rpm, load: clamp(throttle || 0), thr: clamp(throttle || 0), brake: 0, gear: 0, v: 0, dt: 1 / 60 });
  }

  // Drive the voice from a physics car: { kind, v, input:{throttle,brake}, damage, tow, wheelie, fallen }.
  updateFrom(car, dt) {
    if (!car) return;
    const t = nowMs();
    dt = clamp(dt ?? (t - this._fromAt) / 1000, 0, 0.1) || 1 / 60;
    this._fromAt = t;
    const p = profileFor(car.kind);
    if (p !== this.profile) { this.profile = p; this.gearbox = new Gearbox(p); this.rpm = p.idle; this._setProfile(p); }
    const inp = car.input || {};
    const down = car.fallen > 0;
    const thr = down ? 0 : clamp(inp.throttle || 0), brake = clamp(inp.brake || 0);
    const gb = this.gearbox.update(car.v, thr, dt);
    for (const e of gb.drain()) this._onShift(e);
    this.tow = car.tow || 0;
    this._drive({ rpm: gb.rpm * (1 + 0.08 * clamp(car.wheelie || 0)), load: thr, thr, brake, gear: gb.gear, v: Math.abs(car.v || 0), dt,
      limiter: gb.limiter, governor: gb.governor, damage: car.damage || 0 });
  }

  _onShift(e) {
    const p = this.profile, s = p.shift, ctx = this.ctx;
    this.events.push(e); if (this.events.length > 16) this.events.shift();
    this.onShift?.(e);
    const t0 = this._clock;
    if (e.type === 'up') {
      this._tau = s.upTau; this._tauUntil = t0 + 0.15; this._ov = null;
      if (p.turbo && p.kind === 'truck') this.boost *= 0.4;                // dump valve: whistle falls, re-spools
    } else {
      this._tau = s.blipTau; this._tauUntil = t0 + 3 * s.blipTau + 0.05; this._ov = { t0, amt: s.blipOver };
    }
    if (!ctx) return;
    const t = ctx.currentTime, g = this.shiftG.gain, soft = 0.5 + 0.5 * clamp(this.load);
    g.cancelScheduledValues(t);
    if (e.type === 'up') {
      g.setTargetAtTime(dbToGain(s.dipDb * soft), t, Math.min(0.006, s.dipMs / 4000));
      g.setTargetAtTime(1, t + s.dipMs / 1000, p.kind === 'truck' ? 0.08 : 0.008);
      if (this.masterTarget > 0) this._kick(s.kick, t, soft);
    } else {
      g.setTargetAtTime(dbToGain(s.blipDb), t, 0.01);
      g.setTargetAtTime(1, t + s.blipMs / 1000, 0.03);
    }
  }
  _kick(kind, t, soft) {
    const L = this.profile.level;
    if (kind === 'crack') this.burst({ t, dur: 0.01, type: 'bandpass', f: 2500, q: 1.5, gain: dbToGain(-10) * L * soft * 2 });
    else if (kind === 'pop') {
      this.burst({ t: t + 0.02, dur: 0.02, type: 'bandpass', f: 600, q: 1.2, gain: dbToGain(-8) * L * 2 });
      this.burst({ t: t + 0.02, dur: 0.008, type: 'highpass', f: 3000, q: 0.7, gain: dbToGain(-14) * L * 2 });
    } else if (kind === 'air') this.burst({ t, dur: 0.25, type: 'bandpass', f: 3000, q: 1, gain: dbToGain(-12) * L * 2, decay: 0.08 });
  }

  // One-shot noise burst (pops, cracks, stones, impacts). Counted against the 40/s budget.
  burst({ t, dur = 0.02, type = 'bandpass', f = 1000, f1, q = 1, gain = 0.1, decay, pink = false, dest, attack = 0.002 }) {
    const ctx = this.ctx;
    if (!ctx || this.masterTarget <= 0) return false;
    t = Math.max(t ?? ctx.currentTime, ctx.currentTime);
    if (!this.shots.allow(t)) return false;
    const nb = noiseBuffers(ctx);
    const src = ctx.createBufferSource(); src.buffer = pink ? nb.pink : nb.white;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f1) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay ?? dur / 3);
    src.connect(fl); fl.connect(g); g.connect(dest || this.shotBus);
    const len = dur + 5 * (decay ?? dur / 3);
    src.start(t, Math.random() * Math.max(0, 1.9 - len), len + 0.01);
    src.onended = () => { try { g.disconnect(); } catch {} };
    return g;
  }
  // One-shot tone (thumps, booms, rings): optional pitch glide f0 -> f1.
  tone({ t, dur = 0.05, f = 80, f1, type = 'sine', gain = 0.1, dest, decay }) {
    const ctx = this.ctx;
    if (!ctx || this.masterTarget <= 0) return false;
    t = Math.max(t ?? ctx.currentTime, ctx.currentTime);
    if (!this.shots.allow(t)) return false;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.003);
    g.gain.setTargetAtTime(0, t + 0.003, decay ?? dur / 3);
    o.connect(g); g.connect(dest || this.shotBus);
    o.start(t); o.stop(t + dur + 5 * (decay ?? dur / 3));
    o.onended = () => { try { g.disconnect(); } catch {} };
    return g;
  }
  // Duck the engine for a heavy impact (never silence it).
  dip(db = -6, secs = 0.3) {
    if (!this.ctx) return;
    const t = this.now, g = this.engineBus.gain;
    this._dip = dbToGain(db); this._dipUntil = this._clock + secs;
    tgt(g, this.duck * this._dip, t, 0.02);
  }

  _drive(s) {
    const p = this.profile, dt = s.dt, t0 = (this._clock += s.dt);
    const k = (tau) => 1 - Math.exp(-dt / Math.max(1e-4, tau));
    this.load += (s.load - this.load) * k(0.06);
    // audio rpm follows the gearbox rpm; glide speed comes from the last shift (sec. 3)
    let target = s.rpm;
    if (this._ov) {
      const a = t0 - this._ov.t0, rise = 2 * p.shift.blipTau;
      const env = a < rise ? a / rise : Math.exp(-(a - rise) / p.shift.settleTau);
      target *= 1 + this._ov.amt * env;
      if (a > rise + 5 * p.shift.settleTau) this._ov = null;
    }
    if (s.limiter && !p.limiterSpeed) target += (Math.random() - 0.5) * 300;   // ignition-cut wobble
    if (t0 > this._tauUntil) this._tau = 0.03;
    this.rpm += (target - this.rpm) * k(this._tau);
    this.rpm = clamp(this.rpm, p.idle * 0.8, p.limiter * 1.06);
    // turbo boost: spools with load and rpm (tau 0.4 up, 0.15 down)
    const bt = clamp(this.load) * clamp((this.rpm - p.idle) / (p.redline - p.idle));
    this.boost += (bt - this.boost) * k(bt > this.boost ? 0.4 : 0.15);
    const offLoad = s.thr < 0.15 && s.v > 5;
    // overrun pops after a lift above 60% redline
    if (p.overrun && this._prevThr > 0.6 && s.thr < 0.15 && this.rpm > 0.6 * p.redline) {
      this._popUntil = t0 + rand(...p.overrun.dur); this._popRate = rand(...p.overrun.rate);
    }
    if (s.thr > 0.3) this._popUntil = 0;
    const brakeRelease = p.airBrakes && this._prevBrake > 0.3 && s.brake < 0.05 && t0 - this._hissT > 1.5;
    this._prevThr = s.thr; this._prevBrake = s.brake;
    if (!this.ctx) return;

    const ctx = this.ctx, t = ctx.currentTime;
    const cock = this.view === 'cockpit';
    const fcy = cycleHz(this.rpm), f0 = fcy * p.cyl;
    const jake = !!p.jake && offLoad;
    tgt(this.oscOn.frequency, fcy, t, 0.012); tgt(this.oscOff.frequency, fcy, t, 0.012);
    tgt(this.am.frequency, f0, t, 0.012);
    tgt(this.nBp.frequency, Math.min(9000, f0 * (jake ? 1.5 : 2)), t, 0.02);
    const L = this.load;
    tgt(this.gOn.gain, Math.sqrt(L), t, 0.06); tgt(this.gOff.gain, Math.sqrt(1 - L) * 0.85, t, 0.06);
    tgt(this.pre.gain, jake ? p.jake.drive : p.drive[0] + (p.drive[1] - p.drive[0]) * L, t, 0.05);
    let fc = p.lp.base + p.lp.load * L + p.lp.rpm * this.rpm;
    if (cock) fc *= 0.8;
    if (this.tow > 0.2) fc *= 1.1;
    if (jake) fc = Math.min(fc, 1200);
    tgt(this.lp.frequency, clamp(fc, 120, 16000), t, 0.04);
    const nAmp = dbToGain(p.noiseDb + (jake ? 8 : 0)) * (0.4 + 0.6 * Math.max(L, jake ? 1 : 0));
    tgt(this.nG.gain, nAmp * 0.5, t, 0.04); tgt(this.amAmt.gain, nAmp * 0.5, t, 0.04);
    // gear whine: louder in low gears, on overrun (+6 dB) and onboard (+4 dB)
    const G = this.gearbox.top, g = s.gear || 1;
    const whineAmp = dbToGain(p.whine.db + (offLoad ? 6 : 0) + (cock ? 4 : 0)) * (1 + 0.6 * (G - g) / G) * clamp(this.rpm / p.redline);
    tgt(this.whine.frequency, Math.min(12000, meshHz(this.rpm, p.whine.teeth)), t, 0.012);
    tgt(this.whineG.gain, whineAmp, t, 0.03);
    if (p.turbo) {
      tgt(this.turbo.frequency, p.turbo.lo + (p.turbo.hi - p.turbo.lo) * this.boost, t, 0.05);
      tgt(this.turboG.gain, dbToGain(p.turbo.db) * this.boost * (s.governor ? 0.7 : 1), t, 0.05);
      tgt(this.hissG.gain, dbToGain(p.turbo.hiss) * this.boost, t, 0.05);
    } else { tgt(this.turboG.gain, 0, t, 0.05); tgt(this.hissG.gain, 0, t, 0.05); }
    // limiter chop (18-25 Hz), truck speed governor (load pulses 3 Hz), traction-control stutter (12.5 Hz)
    let lf = 0, amt = 0;
    if (s.governor) { lf = 3; amt = 0.25; }
    else if (s.limiter) { lf = p.limiterHz; amt = 0.5; }
    else if (this.tc) { lf = 12.5; amt = 0.33; }
    if (lf) tgt(this.lfo.frequency, lf, t, 0.01);
    tgt(this.lfoAmt.gain, amt, t, 0.02);
    // misfire when damaged: drop ~3% of firing pulses (one f0 period)
    if ((s.damage || 0) > 0.4 && s.v > 3 && this.masterTarget > 0) {
      const pulses = f0 * dt;
      if (Math.random() < 1 - Math.pow(0.97, pulses)) {
        const tm = t + Math.random() * dt;
        this.chop.gain.setValueAtTime(0.1, tm); this.chop.gain.setValueAtTime(1, tm + 1 / Math.max(20, f0));
      }
    }
    // level: breathes with load; onboard -2 dB; pulled back 2.5 dB at very high speed
    const speedPull = s.v > 75 ? dbToGain(-2.5) : 1;
    const vol = this.running ? p.level * (0.55 + 0.45 * L) * (cock ? dbToGain(-2) : 1) * speedPull : 0;
    tgt(this.vol.gain, vol, t, 0.05);
    // commentary duck (x0.3 while speaking) and impact dip
    if (this._dipUntil && t0 > this._dipUntil) { this._dip = 1; this._dipUntil = 0; }
    const d = (this.duck ?? 1) * this._dip;
    tgt(this.engineBus.gain, d, t, d < this._lastDuck ? 0.08 : 0.4);
    this._lastDuck = d;
    tgt(this.shotBus.gain, this.duck < 1 ? 0.6 : 1, t, this.duck < 1 ? 0.08 : 0.4);
    // overrun pops (Poisson) and truck air hiss on brake release
    if (t0 < this._popUntil && this.masterTarget > 0 && Math.random() < this._popRate * dt) {
      const o = p.overrun, gdb = o.db + (Math.random() * 8 - 4);
      this.burst({ t, dur: rand(0.006, 0.012), type: 'bandpass', f: o.hz * rand(0.7, 1.4), q: 0.9, gain: dbToGain(gdb) * p.level * 2 });
      this.tone({ t, dur: 0.03, f: 40, gain: dbToGain(gdb - 2) * p.level * 2 });
    }
    if (brakeRelease && this.masterTarget > 0) {
      this._hissT = t0;
      this.burst({ t, dur: 1.5, type: 'highpass', f: 2500, q: 0.7, gain: dbToGain(-16) * p.level * 2, decay: 0.5 });
    }
  }
  // Air-brake hiss on request (main.js calls it when a truck releases a long brake). Shares the
  // automatic brake-release hiss timer so the two never double up; silent while muted.
  hiss(strength = 1) {
    if (!this.ctx || this.masterTarget <= 0 || this._clock - this._hissT < 1.2) return;
    this._hissT = this._clock;
    this.burst({ dur: 0.45, type: 'highpass', f: 2500, q: 0.7, gain: dbToGain(-16) * 0.7 * clamp(strength, 0.2, 1), decay: 0.15 });
  }
}
