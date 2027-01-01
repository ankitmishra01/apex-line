// Racing SFX + listener (Web Audio, procedural, no files): tyres (squeal gated on slip angle vs the
// tyre's peak, scrub on lock-up), kerbs, grass/gravel, wind and road roar, impacts, the three nearest
// AI cars with JS-computed Doppler, distance falloff and air absorption, pass-by whooshes, tunnel and
// grandstand reverb (procedural IRs), crowd swells, camera-view mix and commentary ducking.
// Everything routes into the Engine's master gain (the mute gate), so it stays silent until M.
import { SPECS } from './physics.js';
import { profileFor, Gearbox, engineWave, noiseBuffers, dbToGain, clamp, cycleHz } from './audio.js';

// ---- pure helpers (node-testable) ----
export const C_SOUND = 343;
// Doppler for a source moving with radial speed vr toward the listener (vr > 0 = approaching), in cents.
export function dopplerCents(vr) {
  const v = clamp(vr || 0, -0.6 * C_SOUND, 0.6 * C_SOUND);
  return 1200 * Math.log2(C_SOUND / (C_SOUND - v));
}
// Air absorption as a lowpass cutoff (20 °C, 70% RH fit: 4 kHz loses 6 dB at ~95 m).
export const absorptionCutoff = (d) => clamp(4000 * Math.pow(95 / Math.max(1, d), 0.7), 700, 18000);
export const distanceGain = (d, ref = 8) => ref / Math.max(ref, d);      // inverse model, rolloff 1
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const squealGain = (x) => smoothstep(0.6, 1.0, x);                 // x = |slip angle| / ALPHA_PEAK
export const kerbHz = (v, len = 1.2) => Math.abs(v) / len;               // one bump per painted stripe
export const stoneRate = (v) => (Math.abs(v) * 40) / 30;                  // ~40 stones/s at 30 m/s

// Keep up to n nearest cars (within maxD) in stable slots: a new car takes a slot only from one that
// left range or is >= 20% farther (hysteresis), so voices are re-targeted, not churned.
export function rankVoices(lx, lz, cars, slots, n = 3, maxD = 120) {
  const d = (c) => Math.hypot(c.x - lx, c.z - lz);
  const out = slots.slice(0, n); while (out.length < n) out.push(null);
  for (let i = 0; i < n; i++) if (out[i] && (!cars.includes(out[i]) || d(out[i]) > maxD * 1.1)) out[i] = null;
  const want = cars.filter((c) => d(c) <= maxD).sort((a, b) => d(a) - d(b)).slice(0, n);
  for (const c of want) {
    if (out.includes(c)) continue;
    let k = out.indexOf(null);
    if (k < 0) {
      let worst = -1, wd = -1;
      for (let i = 0; i < n; i++) if (!want.includes(out[i]) && d(out[i]) > wd) { wd = d(out[i]); worst = i; }
      if (worst >= 0 && d(c) < 0.8 * wd) k = worst;
    }
    if (k >= 0) out[k] = c;
  }
  return out;
}

// Zones along the lap: {s0, s1} (wraps), arrays [s0, s1, type] or {start, end}
const zs = (z) => (Array.isArray(z) ? { s0: z[0], s1: z[1], type: z[2] } : { ...z, s0: z.s0 ?? z.start ?? z.sStart, s1: z.s1 ?? z.end ?? z.sEnd });
export function inZone(s, z, L) {
  if (!(L > 0)) return s >= z.s0 && s <= z.s1;
  const a = ((z.s0 % L) + L) % L, b = ((z.s1 % L) + L) % L, x = ((s % L) + L) % L;
  return a <= b ? x >= a && x <= b : x >= a || x <= b;
}

// Procedural impulse response: decorrelated stereo noise x exp(-6.9 t / RT60) + early reflections.
export function makeIR(ctx, rt60, er = [], secs = Math.min(2, rt60 * 1.1), lowBoost = 0) {
  const sr = ctx.sampleRate, n = Math.max(1, Math.floor(sr * secs)), buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 2 - 1;
      lp += (x - lp) * 0.08;                                  // a little low-mid body (tunnel 200-500 Hz)
      d[i] = (x + lowBoost * lp * 3) * Math.exp((-6.9 * i) / sr / rt60) * 0.25;
    }
    for (const [tms, g] of er) { const i = Math.floor((tms / 1000) * sr * (1 + ch * 0.03)); if (i < n) d[i] += g; }
  }
  return buf;
}

const VIEW = { cockpit: { tyre: 3, wind: 4, ai: 2500 }, chase: { tyre: 0, wind: 0, ai: 0 }, trackside: { tyre: -6, wind: -60, ai: 0 } };

export class Sfx {
  // env(): { state, paused, world, T } from the game loop (read each frame)
  constructor(engine, env) {
    this.engine = engine; this.env = env || (() => ({}));
    this.built = false; this.slots = [null, null, null]; this.rankT = 0; this.time = 0;
    this.gbs = new WeakMap(); this.whooshT = new WeakMap();
    this.swell = 0; this.swellTarget = 0; this.scrape = 0; this.scrapeT = 0;
    this.lastPos = -1; this.lastLeader = null; this.lastFinished = false;
    this.kerbAcc = 0; this.stoneAcc = 0; this.rattleAcc = 0;
    this.zone = 'open'; this.levels = {};
    this.nodes = 0;
  }
  _n(x) { this.nodes++; return x; }

  _build() {
    const e = this.engine, ctx = e.ctx, N = (x) => this._n(x);
    const { white, pink } = noiseBuffers(ctx);
    const loop = (buf) => { const s = N(ctx.createBufferSource()); s.buffer = buf; s.loop = true; return s; };
    const gain = (v = 0, to) => { const g = N(ctx.createGain()); g.gain.value = v; if (to) g.connect(to); return g; };
    const filt = (type, f, q = 0.7, to) => { const b = N(ctx.createBiquadFilter()); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; };
    const osc = (type, f, to) => { const o = N(ctx.createOscillator()); o.type = type; o.frequency.value = f; if (to) o.connect(to); return o; };
    // busses
    this.sfxBus = gain(1, e.mix); this.aiBus = gain(1); this.ambBus = gain(1, e.mix);
    this.aiHp = filt('highpass', 120, 0.7, e.mix); this.aiBus.connect(this.aiHp);     // keep the player's low end clear
    // shared sources (decorrelated by offset)
    this.white = loop(white); this.pink = loop(pink); this.pink2 = loop(pink);
    // tyre squeal: bandpass noise + two detuned sines at 900-1,200 Hz, + 2-3 kHz partial past the peak
    this.sqN = gain(0, this.sfxBus); this.white.connect(filt('bandpass', 1050, 6, this.sqN));
    this.sqT = gain(0, this.sfxBus); this.sq1 = osc('sine', 1000, this.sqT); this.sq2 = osc('sine', 1037, this.sqT);
    this.sqH = gain(0, this.sfxBus); this.sq3 = osc('triangle', 2500, this.sqH);
    // lock-up scrub "honk"
    this.scrubG = gain(0, this.sfxBus); this.white.connect(filt('bandpass', 600, 4, this.scrubG));
    // road roar and wind
    this.roadG = gain(0, this.sfxBus); this.pink.connect(filt('bandpass', 300, 0.8, this.roadG));
    this.windG = gain(0, this.sfxBus); this.windLp = filt('lowpass', 1500, 0.5, this.windG); this.white.connect(this.windLp);
    // kerb rumble: pulse at v / stripe length through lowpass 200 Hz
    this.kerbG = gain(0, this.sfxBus); this.kerbO = osc('square', 30, filt('lowpass', 200, 0.9, this.kerbG));
    // grass swish (lp 800) / gravel rumble (lp 120)
    this.surfG = gain(0, this.sfxBus); this.surfLp = filt('lowpass', 800, 0.7, this.surfG); this.pink.connect(this.surfLp);
    // scrape: bp 2 kHz noise with random-ish AM at 30-60 Hz
    this.scrG = gain(0, this.sfxBus); this.white.connect(filt('bandpass', 2000, 1.5, this.scrG));
    this.scrAm = osc('sawtooth', 43); this.scrAmt = gain(0); this.scrAm.connect(this.scrAmt); this.scrAmt.connect(this.scrG.gain);
    // AI voices: osc (class wave) -> lowpass (absorption) -> gain (distance) -> panner
    this.voices = [0, 1, 2].map(() => {
      const o = osc('sine', 60), lp = filt('lowpass', 4000, 0.7), g = gain(0);
      const pan = ctx.createStereoPanner ? N(ctx.createStereoPanner()) : null;
      o.connect(lp); lp.connect(g); if (pan) { g.connect(pan); pan.connect(this.aiBus); } else g.connect(this.aiBus);
      return { o, lp, g, pan, car: null, holdUntil: 0, kind: null, fade: 0 };
    });
    // reverb: one tunnel convolver + one grandstand slap echo on a shared send bus
    this.tunSend = gain(0); this.conv = N(ctx.createConvolver());
    this.conv.buffer = makeIR(ctx, 1.6, [[9, 0.5], [14, 0.35], [19, 0.25]], 1.8, 0.6);
    this.tunSend.connect(this.conv); this.conv.connect(this.ambBus);
    this.slapSend = gain(0); this.slap = N(ctx.createDelay(1)); this.slap.delayTime.value = 0.15;
    this.slapFb = gain(0.25); this.slapLp = filt('lowpass', 3000, 0.5);
    this.slapSend.connect(this.slap); this.slap.connect(this.slapLp); this.slapLp.connect(this.slapFb); this.slapFb.connect(this.slap);
    this.slapLp.connect(this.ambBus);
    for (const src of [e.engineBus, this.aiBus, e.shotBus]) { src.connect(this.tunSend); src.connect(this.slapSend); }
    // crowd: two pink beds, bp 400-2,500 Hz, slow random AM in JS
    this.crA = gain(0, this.ambBus); this.pink2.connect(filt('bandpass', 700, 0.8, this.crA));
    this.crB = gain(0, this.ambBus); this.pink2.connect(filt('bandpass', 1700, 0.9, this.crB));
    const t = ctx.currentTime;
    this.white.start(t, Math.random() * 1.9); this.pink.start(t, Math.random() * 1.9); this.pink2.start(t, Math.random() * 1.9);
    for (const o of [this.sq1, this.sq2, this.sq3, this.kerbO, this.scrAm, ...this.voices.map((v) => v.o)]) o.start(t);
    this.built = true;
  }

  // test hook: window.__apex.audioProbe() (no audio objects are created by defining it)
  _hook() {
    const A = typeof window !== 'undefined' && window.__apex;
    if (!A || A.audioProbe) return;
    A.audioProbe = (opts = {}) => this.probe(opts);
  }
  probe({ fft = 8192 } = {}) {
    const e = this.engine;
    const out = { ctx: e.ctx ? e.ctx.state : null, muted: e.muted, active: e.active, gear: e.gearbox.gear, gbRpm: e.gearbox.rpm,
      rpm: e.rpm, f0: (e.rpm / 60) * (e.profile.cyl / 2), kind: e.profile.kind, events: e.events.slice(-8), shots: e.shots.total,
      nodes: e.nodes + this.nodes, levels: { ...this.levels }, voices: this.voices?.map((v) => v.car?.name || null), zone: this.zone };
    if (!e.ctx || !this.built) return out;
    if (!this.an) {
      this.an = e.ctx.createAnalyser(); this.an.fftSize = fft; this.an.smoothingTimeConstant = 0;
      e.engineBus.connect(this.an);
      this.anS = e.ctx.createAnalyser(); this.anS.fftSize = 2048; this.anS.smoothingTimeConstant = 0;
      this.sqN.connect(this.anS); this.sqT.connect(this.anS);
    }
    const bins = new Float32Array(this.an.frequencyBinCount); this.an.getFloatFrequencyData(bins);
    const hz = e.ctx.sampleRate / this.an.fftSize;
    let best = -Infinity, bi = 0;                                     // spectral peak within ±35% of the expected f0
    for (let i = Math.floor((out.f0 * 0.65) / hz); i <= Math.ceil((out.f0 * 1.35) / hz) && i < bins.length; i++) if (bins[i] > best) { best = bins[i]; bi = i; }
    out.peakHz = bi * hz; out.peakDb = best;
    const td = new Float32Array(this.anS.fftSize); this.anS.getFloatTimeDomainData(td);
    out.squealRms = Math.sqrt(td.reduce((a, x) => a + x * x, 0) / td.length);
    return out;
  }

  _gb(c) {
    let g = this.gbs.get(c);
    const p = profileFor(c.kind);
    if (!g || g.p !== p) { g = new Gearbox(p); this.gbs.set(c, g); }
    return g;
  }

  update(cars, player, camMode, dt) {
    const e = this.engine, env = this.env() || {};
    dt = clamp(dt || 1 / 60, 0, 0.1);
    this.time += dt;
    const st = env.state;
    const live = st == null || ((st === 'race' || st === 'countdown' || st === 'done') && !env.paused);
    e.setActive(live);                                   // pause, menu, replay, podium-less menus: silent
    e.view = camMode;
    this._hook();
    if (!player || !cars) return;
    this._listener = player;
    // virtual gearboxes for everyone (cheap JS; AI voices use them for pitch and shift dips)
    for (const c of cars) if (c !== player) {
      const g = this._gb(c).update(c.v, c.input?.throttle ?? 1, dt);
      c._aiShift = g.events.length ? g.events[g.events.length - 1] : null; g.events.length = 0;
    }
    const S = SPECS[player.kind] || SPECS.car;
    const v = Math.abs(player.v || 0), vmax = S.VTOP || 92;
    const thr = clamp(player.input?.throttle || 0);
    const x = Math.abs(player.slipAngle || 0) / (S.ALPHA_PEAK_R || S.ALPHA_PEAK || 0.08);
    // traction-control stutter on a corner exit: rear past its peak under throttle
    e.tc = thr > 0.5 && x > 1.05 && v > 8 && v < 60 && !player.onGrass;
    if (!e.ctx) return;                                   // silent default: nothing exists before M
    if (!this.built) this._build();
    const ctx = e.ctx, t = ctx.currentTime, on = e.masterTarget > 0;
    const view = VIEW[camMode] || VIEW.chase, dbv = (db) => dbToGain(db);
    const set = (p, val, tau = 0.05) => p.setTargetAtTime(Number.isFinite(val) ? val : 0, t, tau);
    if (!live) return;

    // ---- commentary duck: engine/AI/ambience x0.3 (engine does its own), one-shots/sfx x0.6 ----
    const duck = e.duck ?? 1, up = duck >= (this._duck ?? 1);
    set(this.aiBus.gain, duck, up ? 0.4 : 0.08); set(this.ambBus.gain, duck, up ? 0.4 : 0.08);
    set(this.sfxBus.gain, duck < 1 ? 0.6 : 1, up ? 0.4 : 0.08);
    this._duck = duck;

    // ---- tyres ----
    const down = player.fallen > 0, kind = player.kind;
    const surf = this._surface(player, env);
    const grip = !player.onGrass && surf !== 'gravel' && !down ? 1 : 0;
    const lock = clamp(player.lockup || 0);
    const wet = env.wet || 0;
    // FEEL: the fronts talk too: pushing wide (understeer, player.frontSlip = front slip / its peak) gives a
    // lower, duller scrub than the rear's squeal, so you can hear which end is going
    const xF = player.frontSlip || 0, us = 0.75 * squealGain(xF), rs = squealGain(x);
    const sq = Math.max(rs, us) * smoothstep(4, 14, v) * grip * (1 - 0.6 * wet);
    const sqAmp = dbv(-16 + view.tyre) * sq;
    const pitch = (950 + 220 * thr) * (1 - 0.15 * lock) * (us > rs ? 0.68 : 1);
    set(this.sq1.frequency, pitch, 0.03); set(this.sq2.frequency, pitch * 1.037, 0.03); set(this.sq3.frequency, 2400 + 400 * clamp(x - 1.1), 0.05);
    set(this.sqN.gain, sqAmp * 0.9, 0.04); set(this.sqT.gain, sqAmp * 0.25, 0.04);
    set(this.sqH.gain, dbv(-26 + view.tyre) * smoothstep(1.1, 1.6, x) * grip * smoothstep(4, 14, v), 0.04);
    const scrub = lock > 0.2 ? lock * clamp(v / 60) * grip : 0;
    set(this.scrubG.gain, dbv(-14 + view.tyre) * scrub, 0.03);
    set(this.roadG.gain, dbv(-24 + view.tyre) * clamp(v / vmax) * (down ? 0 : 1), 0.1);
    // ---- wind: ~(v/vmax)^3, brighter with speed; -3 dB in a tow; bikes onboard: helmet +4, tuck -4 ----
    const tuck = kind === 'bike' && (player.tuck || 0) > 0.5 ? -4 : 0;
    set(this.windG.gain, dbv(-14 + view.wind + tuck + ((player.tow || 0) > 0.2 ? -3 : 0)) * Math.pow(clamp(v / vmax, 0, 1.2), 3), 0.1);
    set(this.windLp.frequency, 1500 + 2500 * clamp(v / vmax), 0.1);
    // ---- kerb rumble + chassis rattle per stripe ----
    const onKerb = player.kerb && v > 8 && !down;
    set(this.kerbO.frequency, clamp(kerbHz(v), 6, 90), 0.02);
    set(this.kerbG.gain, onKerb ? dbv(-12 + (camMode === 'cockpit' ? 3 : 0)) : 0, 0.02);
    if (onKerb && on) {
      this.kerbAcc += Math.min(8, kerbHz(v)) * dt;                 // rattle capped at 8/s
      if (this.kerbAcc >= 1) { this.kerbAcc -= 1; e.burst({ t, dur: 0.02, type: 'bandpass', f: 400, q: 1, gain: dbv(-22), dest: this.sfxBus }); }
    }
    // ---- grass / gravel (stones: Poisson ~ v, hp 2 kHz; rumble lp 120) ----
    const offRoad = (player.onGrass || surf === 'gravel') && v > 1.5;
    set(this.surfLp.frequency, surf === 'gravel' ? 120 : 800, 0.05);
    // FEEL: two wheels off (player.edge 0..1) rumbles at up to half the full grass level
    const edgeK = !offRoad && !down && v > 1.5 ? clamp(player.edge || 0) * 0.5 : 0;
    set(this.surfG.gain, offRoad ? dbv(surf === 'gravel' ? -10 : -16) * clamp(v / 40) : edgeK ? dbv(-16) * clamp(v / 40) * edgeK : 0, 0.06);
    if (offRoad && surf === 'gravel' && on) {
      this.stoneAcc += Math.min(30, stoneRate(v)) * dt;
      while (this.stoneAcc >= 1) {
        this.stoneAcc -= 1;
        e.burst({ t: t + Math.random() * dt, dur: 0.004, type: 'highpass', f: 2000 + Math.random() * 3000, q: 0.7, gain: dbv(-20 + Math.random() * 6), dest: this.sfxBus });
      }
    }
    // ---- scrape (barrier contact with sliding speed, or a fallen bike sliding) ----
    this.scrapeT -= dt;
    if (this.scrapeT <= 0) this.scrape *= Math.exp(-dt / 0.08);
    const slide = down && v > 3 ? clamp(v / 25) : 0;
    const scr = Math.max(this.scrape, slide);
    set(this.scrG.gain, dbv(-14) * scr * 0.6, 0.03); set(this.scrAmt.gain, dbv(-14) * scr * 0.4, 0.03);
    set(this.scrAm.frequency, 30 + Math.random() * 30, 0.05);
    // ---- damage rattle at wheel rotation rate ----
    if ((player.damage || 0) > 0.4 && v > 3 && on) {
      this.rattleAcc += Math.min(10, v / 2.1) * dt;
      if (this.rattleAcc >= 1) { this.rattleAcc -= 1; e.burst({ t, dur: 0.012, type: 'bandpass', f: 900 + Math.random() * 900, q: 2, gain: dbv(-26), dest: this.sfxBus }); }
    }

    // ---- AI voices: re-rank every 250 ms, Doppler/falloff/absorption every frame ----
    this.rankT -= dt;
    const others = cars.filter((c) => c !== player && !(c.hidden));
    if (this.rankT <= 0) { this.rankT = 0.25; this._assign(rankVoices(player.x, player.z, others, this.voices.map((vv) => vv.car)), t); }
    const ph = player.h || 0, pvx = Math.cos(ph) * (player.v || 0), pvz = Math.sin(ph) * (player.v || 0);
    const rx = -Math.sin(ph), rz = Math.cos(ph);                     // listener's right
    let nearest = null, nd = 1e9;
    for (const vo of this.voices) {
      const c = vo.car;
      if (!c) { set(vo.g.gain, 0, 0.05); continue; }
      if (t < vo.holdUntil) continue;
      if (vo.kind !== c.kind) { vo.kind = c.kind; const w = this._wave(c.kind); vo.o.setPeriodicWave(w); }
      const dx = c.x - player.x, dz = c.z - player.z, d = Math.max(0.5, Math.hypot(dx, dz));
      const cvx = Math.cos(c.h || 0) * (c.v || 0), cvz = Math.sin(c.h || 0) * (c.v || 0);
      const vr = -((cvx - pvx) * dx + (cvz - pvz) * dz) / d;        // > 0: closing
      const g = this._gb(c), p = profileFor(c.kind), aiThr = clamp(c.input?.throttle ?? 1);
      set(vo.o.frequency, cycleHz(g.rpm), 0.03);
      set(vo.o.detune, dopplerCents(vr), 0.03);
      let fc = absorptionCutoff(d) * (0.5 + 0.5 * aiThr);
      if (view.ai) fc = Math.min(fc, view.ai);
      set(vo.lp.frequency, clamp(fc, 300, 18000), 0.05);
      let amp = dbv(-8) * p.level * distanceGain(d, 8) * (0.55 + 0.45 * aiThr) * (camMode === 'cockpit' ? dbv(-2) : 1);
      const sh = c._aiShift;
      if (sh && sh.type === 'up') { vo.g.gain.cancelScheduledValues(t); vo.g.gain.setTargetAtTime(amp * dbv(p.shift.dipDb), t, 0.005); vo.dipUntil = t + p.shift.dipMs / 1000; }
      if (!(t < vo.dipUntil)) set(vo.g.gain, amp, 0.05);
      if (vo.pan) set(vo.pan.pan, clamp((dx * rx + dz * rz) / d, -1, 1) * 0.9, 0.05);
      if (d < nd) { nd = d; nearest = { c, d, vr, vo }; }
      // pass-by whoosh: within 6 m and closing > 10 m/s
      if (on && d < 6 && Math.abs(vr) > 10 && t - (this.whooshT.get(c) || -9) > 1.5) {
        this.whooshT.set(c, t);
        e.burst({ t, dur: 0.3, type: 'bandpass', f: 400, f1: 1500, q: 1.2, gain: dbv(-14) * clamp(Math.abs(vr) / 40, 0.3, 1), decay: 0.1, dest: this.sfxBus });
      }
    }
    // a shift crack/pop from the nearest AI car when close
    if (nearest && on && nearest.d < 40 && nearest.c._aiShift?.type === 'up') {
      e.burst({ t, dur: 0.012, type: 'bandpass', f: 2200, q: 1.2, gain: dbv(-18) * distanceGain(nearest.d, 8), dest: this.aiBus });
    }

    // ---- reverb zones: tunnel (convolver) and grandstands (slap echo), ramps over 0.3 s ----
    const zone = this._zone(player, env);
    this.zone = zone ? zone.type : 'open';
    set(this.tunSend.gain, zone?.type === 'tunnel' ? dbv(-8) : 0, 0.1);
    set(this.slapSend.gain, zone?.type === 'stand' ? dbv(-14) : 0, 0.1);
    if (zone?.type === 'stand') set(this.slap.delayTime, clamp((2 * (zone.d || 25)) / C_SOUND, 0.09, 0.23), 0.2);

    // ---- crowd: louder near stands; swells +6 dB over 0.5 s on overtakes, lead changes, nearby crashes, finish; decays 2 s ----
    this._crowdEvents(cars, player);
    this.swell += (this.swellTarget - this.swell) * (1 - Math.exp(-dt / 0.17));
    this.swellTarget *= Math.exp(-dt / 2);
    const nearStand = zone?.type === 'stand' ? 1 : 0;
    const crowdDb = -40 + 12 * nearStand + 6 * clamp(this.swell) + (camMode === 'trackside' ? 6 : 0);
    const am1 = 1 + 0.25 * Math.sin(this.time * 2 * Math.PI * 0.3), am2 = 1 + 0.25 * Math.sin(this.time * 2 * Math.PI * 0.43 + 1.7);
    set(this.crA.gain, dbv(crowdDb) * am1, 0.15); set(this.crB.gain, dbv(crowdDb - 3) * am2, 0.15);

    this.levels = { squeal: +sq.toFixed(3), x: +x.toFixed(3), scrub: +scrub.toFixed(3), wind: +Math.pow(clamp(v / vmax, 0, 1.2), 3).toFixed(3),
      kerb: onKerb ? +kerbHz(v).toFixed(1) : 0, surface: offRoad ? surf : 'tarmac', scrape: +scr.toFixed(3), tc: e.tc, crowd: +crowdDb.toFixed(1), nearest: nearest ? +nearest.d.toFixed(1) : null };
  }

  _wave(kind) {
    this._waves = this._waves || new Map();
    const p = profileFor(kind);
    if (!this._waves.has(p)) { const c = engineWave(p, false); this._waves.set(p, this.engine.ctx.createPeriodicWave(c.real, c.imag)); }
    return this._waves.get(p);
  }
  _assign(next, t) {
    this.voices.forEach((vo, i) => {
      const c = next[i] || null;
      if (c === vo.car) return;
      vo.g.gain.cancelScheduledValues(t); vo.g.gain.setTargetAtTime(0, t, 0.04);   // fade out ~150 ms, then re-target
      vo.car = c; vo.holdUntil = c ? t + 0.15 : 0;
    });
  }
  _surface(c, env) {
    if (c.surface) return c.surface;
    if (c.onGravel) return 'gravel';
    if (!c.onGrass) return 'tarmac';
    const f = env.world?.userData?.surfaceAt;
    return f && Number.isFinite(c.idx) ? f(c.idx, c.lat || 1) : 'grass';
  }
  _zone(c, env) {
    const L = env.T?.L, s = c.s;
    if (!Number.isFinite(s)) return null;
    const w = env.world || {}, ud = w.userData || {};
    // tunnels: any shape the world/track/circuit exposes ([s0, s1] arrays or {s0, s1} / {start, end})
    const tunnels = ud.tunnels || ud.tunnelZones || w.tunnels || env.T?.tunnels || env.circuit?.tunnels || [];
    for (const z0 of tunnels) { const z = zs(z0); if (inZone(s, z, L)) return { ...z, type: 'tunnel' }; }
    for (const z0 of ud.standZones || []) { const z = zs(z0); if (inZone(s, z, L)) return { ...z, type: 'stand' }; }
    return null;
  }
  _crowdEvents(cars, player) {
    const order = [...cars].sort((a, b) => (b.laps * 1e5 + (b.s || 0)) - (a.laps * 1e5 + (a.s || 0)));
    const pos = order.indexOf(player), leader = order[0];
    if (this.lastPos >= 0 && pos >= 0 && pos < this.lastPos) this.swellTarget = 1;          // player overtook
    if (this.lastLeader && leader !== this.lastLeader) this.swellTarget = 1;              // lead change
    if (player.finished && !this.lastFinished) this.swellTarget = 1.2;                    // finish
    this.lastPos = pos; this.lastLeader = leader; this.lastFinished = !!player.finished;
  }

  // TYRES: a tyre letting go (any car; distance-attenuated): a sharp pop and a low thump. Silent while muted;
  // the one-shots count against the shared budget like every other burst.
  puncture(c, listener) {
    const e = this.engine;
    if (!c || !e.ctx || !this.built || e.masterTarget <= 0) return;
    const lis = listener || this._listener || c;
    const d = c.player ? 1 : Math.hypot(c.x - (lis.x ?? c.x), c.z - (lis.z ?? c.z));
    const att = c.player ? 1 : distanceGain(d, 10);
    if (att < 0.05) return;
    const t = e.ctx.currentTime, base = dbToGain(-8) * att;
    e.burst({ t, dur: 0.05, type: 'bandpass', f: Math.min(1800, absorptionCutoff(d)), q: 0.8, gain: base });
    e.tone({ t, dur: 0.12, f: 70, f1: 45, gain: base * 0.9 });
  }
  // TYRES: the player's punctured tyre flapping round: a soft thump per wheel turn (capped at ~12 a second)
  tyreFlap(c, dt) {
    const e = this.engine, ty = c && c.tyres;
    if (!ty || !e.ctx || !this.built || e.masterTarget <= 0) return;
    let p = -1; for (let w = 0; w < ty.n; w++) if (ty.punct[w]) { p = w; break; }
    if (p < 0 || c.fallen > 0) return;
    const sp = Math.abs(c.v || 0); if (sp < 2) return;
    this._flapT = (this._flapT || 0) - dt;
    if (this._flapT > 0) return;
    const R = c.kind === 'truck' ? 0.52 : c.kind === 'bike' ? 0.31 : 0.36;
    this._flapT = Math.max(1 / 12, (2 * Math.PI * R) / sp);
    const shred = ty.puncT[p] > 2.5, t = e.ctx.currentTime, g = dbToGain(shred ? -22 : -18) * clamp(sp / 30, 0.3, 1);
    if (shred) e.burst({ t, dur: 0.02, type: 'highpass', f: 2500, q: 0.7, gain: g * 0.7 });   // rim on tarmac
    else e.tone({ t, dur: 0.04, f: 55, gain: g });
  }

  // PITS: pit-lane one-shots, only through the engine's master gate and the one-shot budget (silent until M).
  //   'limiter': two short beeps as your pit limiter engages; 'gun': a wheel gun rattling on a wheel nut.
  pit(type, c, listener) {
    const e = this.engine;
    if (!e.ctx || !this.built || e.masterTarget <= 0 || !c) return false;
    const lis = listener || this._listener || c;
    const d = c.player ? 2 : Math.hypot((c.x ?? 0) - (lis.x ?? 0), (c.z ?? 0) - (lis.z ?? 0));
    const att = distanceGain(d, 6);
    if (att < 0.05) return false;
    const t = e.ctx.currentTime;
    if (type === 'limiter') {
      e.tone({ t, dur: 0.07, f: 1568, type: 'square', gain: dbToGain(-30), decay: 0.02 });
      e.tone({ t: t + 0.11, dur: 0.07, f: 1568, type: 'square', gain: dbToGain(-30), decay: 0.02 });
      return true;
    }
    if (type === 'gun') {
      // an impact wrench: a bright noise rattle with a fast hammer AM, ~0.35 s (one node)
      const g = e.burst({ t, dur: 0.35, type: 'bandpass', f: Math.min(2400, absorptionCutoff(d)), q: 2.5, gain: dbToGain(-16) * att, decay: 0.12 });
      if (g) for (let k = 0; k < 14; k++) { const tk = t + 0.01 + k * 0.024; g.gain.setValueAtTime(dbToGain(-16) * att * (1 - k / 18), tk); g.gain.setValueAtTime(dbToGain(-16) * att * 0.25, tk + 0.012); }
      return !!g;
    }
    return false;
  }

  // ARCADE BOOST: your own Arcade moments, through the master gate and the one-shot budget (silent until M).
  //   'cell': a short bright blip as a Charge Cell is taken; 'boost': a rising air rush; 'bog': a low stumble.
  arcade(type, c, listener) {
    const e = this.engine;
    if (!e.ctx || !this.built || e.masterTarget <= 0 || !c || !c.player) return false;
    const t = e.ctx.currentTime;
    if (type === 'cell') { e.tone({ t, dur: 0.06, f: 1320, f1: 1760, type: 'triangle', gain: dbToGain(-28), decay: 0.03 }); return true; }
    if (type === 'boost') { return !!e.burst({ t, dur: 0.45, type: 'bandpass', f: 500, f1: 1600, q: 1.2, gain: dbToGain(-20), decay: 0.2 }); }
    if (type === 'bog') { e.tone({ t, dur: 0.25, f: 60, f1: 42, gain: dbToGain(-18) }); return true; }
    return false;
  }

  // Contact sound from c.impact. Tolerates {strength, x, z, kind} and {vn, vt, nx, nz, part, barrier, sev, band}.
  impact(c, im, listener) {
    const e = this.engine;
    if (!im || !c) return;
    const sev = clamp(im.sev ?? im.strength ?? (im.vn || 0) / 30);
    const vt = Math.abs(im.vt || 0);
    const lis = listener || this._listener || c;
    if (c.player && vt > 6) { this.scrape = Math.max(this.scrape, clamp(vt / 25)); this.scrapeT = 0.3; }
    if (!e.ctx || !this.built || e.masterTarget <= 0) return;
    const x = im.x ?? c.x, z = im.z ?? c.z;
    const d = c.player ? 1 : Math.hypot(x - (lis.x ?? x), z - (lis.z ?? z));
    if (!c.player && d < 60 && (sev >= 0.5 || im.band >= 3)) this.swellTarget = 1;
    const att = c.player ? 1 : distanceGain(d, 10);
    if (att < 0.04) return;
    const t = e.ctx.currentTime, absF = absorptionCutoff(d);
    const bar = String(im.barrier || im.kind || '');
    // crash contract: barrier concrete | armco | safer | tyres | blocks | null (car-to-car); band 0..4
    const dull = /tyre|tire|foam|soft/.test(bar), bright = !dull && /armco|concrete|blocks|wall|steel|metal|rail/.test(bar);
    const band = Number.isFinite(im.band) ? im.band : sev < 0.2 ? 0 : sev < 0.5 ? 1 : 3;
    const base = dbToGain(-6) * att;
    // thud: noise lp 300 + 80 Hz sine (light contact), always
    e.burst({ t, dur: 0.03 + 0.03 * sev, type: 'lowpass', f: Math.min(300, absF), q: 0.7, gain: base * (0.3 + 0.7 * sev) });
    e.tone({ t, dur: 0.05, f: 80, gain: base * (0.3 + 0.7 * sev) * 0.8 });
    if (band >= 1) e.burst({ t, dur: 0.06 + 0.09 * sev, type: dull ? 'lowpass' : 'bandpass', f: Math.min(dull ? 400 : 800, absF), q: 1, gain: base * sev });
    if (band >= 3 || sev >= 0.5) {
      e.tone({ t, dur: 0.25, f: 50, f1: 35, gain: base * 1.2 });                          // low boom
      if (!dull) {                                                                           // debris clicks ~60/s for 0.6 s (one node)
        const g = e.burst({ t, dur: 0.6, type: 'highpass', f: Math.min(3000, absF), q: 0.7, gain: base * 0.35, decay: 0.25 });
        if (g) for (let k = 0; k < 36; k++) { const tk = t + 0.01 + k / 60 + Math.random() * 0.01; g.gain.setValueAtTime(base * 0.4 * Math.random() * (1 - k / 40), tk); g.gain.setValueAtTime(0, tk + 0.004); }
      }
      if (c.player) e.dip(-6, 0.3);
    }
    if (bright && sev >= 0.15) e.tone({ t, dur: 0.12, f: 2000 + Math.random() * 2000, gain: base * 0.25 * sev, decay: 0.05 });
  }
}
