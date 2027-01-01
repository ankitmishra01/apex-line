// Engine voice checks (src/audio.js), node only, no real audio: engine-order maths, per-class profiles,
// the virtual gearbox (sweep, ratio-correct rpm drop, hysteresis, downshift chains), the PeriodicWave
// orders, and the silent-by-default rule (no AudioContext is created or resumed before the player
// unmutes; muted master target is exactly 0). Uses a recording Web Audio mock (tests/webaudio-mock.mjs).
// Real rendering checks (f0 peak per class, upshift dip, muted RMS = 0) run in tests/audio-browser.mjs.
// Run: node tests/audio.mjs
import { AUDIO_PROFILES, profileFor, Gearbox, Engine, engineWave, firingHz, cycleHz, gearAndRpm, GEARS, dbToGain, OneShots } from '../src/audio.js';
import { SPECS } from '../src/physics.js';
import { MockAudioContext } from './webaudio-mock.mjs';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- firing frequency ----
check(firingHz(12000, 6) === 600, 'firingHz: 12,000 rpm V6 = 600 Hz');
check(firingHz(15000, 4) === 500, 'firingHz: 15,000 rpm I4 = 500 Hz');
check(firingHz(2500, 6) === 125, 'firingHz: 2,500 rpm I6 = 125 Hz');
check(cycleHz(12000) * 6 === firingHz(12000, 6), 'cycle frequency x N = firing frequency (orders on rpm/120)');

// ---- profiles ----
for (const k of ['car', 'bike', 'truck']) {
  const p = AUDIO_PROFILES[k];
  check(!!p && p.idle < p.band[0] && p.band[0] < p.band[1] && p.band[1] <= p.limiter && p.redline <= p.limiter,
    `${k}: idle ${p.idle} < band ${p.band.join('-')} <= limiter ${p.limiter}`);
  check(p.gears.every((g, i) => i === 0 || g > p.gears[i - 1]), `${k}: gear tops increase (${p.gears.length - 1} gears)`);
}
for (const kind of Object.keys(SPECS)) check(profileFor(kind) === AUDIO_PROFILES[kind], `physics kind '${kind}' has an audio profile`);
check(profileFor('hovercraft') === AUDIO_PROFILES.car && profileFor(undefined) === AUDIO_PROFILES.car, 'unknown kind falls back to car');
const tr = AUDIO_PROFILES.truck;
check(tr.cyl === 6 && tr.even && near(tr.limiterSpeed * 3.6, 160, 0.01) && tr.turbo.lo === 1200 && tr.turbo.hi === 4500 && tr.airBrakes && !!tr.jake,
  'truck row: I6 even, 160 km/h governor, turbo whistle 1.2-4.5 kHz, air brakes, exhaust brake');
check(near(firingHz(tr.redline, tr.cyl), 125, 0.5) && firingHz(AUDIO_PROFILES.car.redline, 6) === 600 && firingHz(AUDIO_PROFILES.bike.redline, 4) === 500,
  'f0 at top of band: car 600 Hz, bike 500 Hz, truck 125 Hz');
const sh = (k) => AUDIO_PROFILES[k].shift;
check(sh('car').dipMs < sh('bike').dipMs && sh('bike').dipMs < sh('truck').dipMs && sh('car').upTau < sh('bike').upTau && sh('bike').upTau < sh('truck').upTau,
  'upshift cut and glide get longer car < bike < truck');
check(AUDIO_PROFILES.car.downMin >= 0.09 && AUDIO_PROFILES.bike.downMin >= 0.12 && AUDIO_PROFILES.truck.downMin >= 0.4, 'downshift spacing minimums per class');

// ---- engine orders in the PeriodicWave ----
const mag = (w, k) => Math.hypot(w.real[k], w.imag[k]);
for (const k of ['car', 'bike', 'truck']) {
  const p = AUDIO_PROFILES[k], w = engineWave(p);
  let maxK = 1; for (let i = 1; i <= p.harmonics; i++) if (mag(w, i) > mag(w, maxK)) maxK = i;
  check(maxK === p.cyl, `${k}: strongest partial is the firing order (k = ${p.cyl} on the cycle frequency)`);
  const off = engineWave(p, true);
  check(mag(off, p.cyl) < mag(w, p.cyl) && mag(off, 3 * p.cyl) > mag(w, 3 * p.cyl), `${k}: off-load wave has a weaker fundamental and a brighter top`);
}
{
  const b = engineWave(AUDIO_PROFILES.bike), c = engineWave(AUDIO_PROFILES.car);
  check(mag(b, 2) > 0.2 && mag(b, 6) > 0.12, 'crossplane bike: half orders (k = N/2, 3N/2) present');
  check(mag(c, 3) < 0.08 && mag(c, 9) < 0.08, 'even V6: half orders stay small');
}

// ---- gearbox: full-throttle sweep ----
function sweep(kind, accel, vEnd) {
  const p = AUDIO_PROFILES[kind], gb = new Gearbox(p), dt = 1 / 240;
  let v = 0, prevG = 1, prevRpm = gb.update(0, 1, dt).rpm, mono = true, bounds = true, ratios = [], ups = 0, limiter = false;
  while (v < vEnd) {
    v = Math.min(vEnd, v + accel * dt);
    gb.update(v, 1, dt);
    if (gb.gear < prevG) mono = false;
    if (gb.rpm > p.redline + 1e-6 || gb.rpm < p.idle - 1e-6) bounds = false;
    for (const e of gb.drain()) {
      if (e.type === 'up' && e.to === e.from + 1) { ups++; ratios.push({ g: e.from, got: gb.rpm / prevRpm, want: p.gears[e.from] / p.gears[e.to] }); }
    }
    if (gb.limiter) limiter = true;
    prevG = gb.gear; prevRpm = gb.rpm;
  }
  return { gb, mono, bounds, ratios, ups, limiter, p };
}
for (const [kind, accel, vEnd] of [['car', 10, 92], ['bike', 9, 84], ['truck', 1.5, 160 / 3.6]]) {
  const r = sweep(kind, accel, vEnd);
  check(r.mono && r.ups === r.gb.gear - 1, `${kind}: sweep 0-${vEnd.toFixed(0)} m/s: gears monotone, one 'up' per gear (${r.ups} ups, ends in ${r.gb.gear})`);
  check(r.bounds, `${kind}: rpm stays within idle..redline`);
  const bad = r.ratios.filter((x) => Math.abs(x.got / x.want - 1) > 0.02);
  check(r.ratios.length > 0 && !bad.length, `${kind}: rpm drop after each upshift = Vtop[g]/Vtop[g+1] ±2% (${r.ratios.map((x) => x.got.toFixed(2)).join(' ')})`);
  if (kind !== 'truck') check(!r.limiter, `${kind}: auto shifting never touches the limiter`);
  else check(r.gb.governor && !r.limiter, 'truck: speed governor engages at 160 km/h (rpm limiter not touched)');
}
{
  const r = sweep('car', 10, 92);
  const first = r.ratios[0].got, last = r.ratios[r.ratios.length - 1].got;
  check(first < 0.7 && last > 0.88, `car: short low gears drop far (1-2 x${first.toFixed(2)}), tall top gears barely (7-8 x${last.toFixed(2)})`);
}

// ---- hysteresis: v jittering ±0.5 m/s around each shift point gives <= 1 event per second ----
for (const kind of ['car', 'bike', 'truck']) {
  const p = AUDIO_PROFILES[kind];
  let worst = 0;
  for (let g = 1; g < p.gears.length - 1; g++) {
    const gb = new Gearbox(p), dt = 1 / 120;
    for (let v = 0; v < p.gears[g] * 0.97; v += 0.05) gb.update(v, 1, dt);   // arrive in gear g
    gb.drain();
    let n = 0;
    for (let i = 0; i < 10 * 120; i++) { gb.update(p.gears[g] * p.upAt + (Math.random() * 2 - 1) * 0.5, 1, dt); n += gb.drain().length; }
    worst = Math.max(worst, n / 10);
  }
  check(worst <= 1, `${kind}: ±0.5 m/s jitter at every shift point: worst ${worst.toFixed(1)} events/s`);
}

// ---- braking chains: one 'down' per gear crossed, spaced >= class minimum ----
for (const [kind, v0, v1, decel] of [['car', 90, 15, 45], ['bike', 82, 15, 12], ['truck', 44, 5, 6]]) {
  const p = AUDIO_PROFILES[kind], gb = new Gearbox(p), dt = 1 / 240;
  for (let v = 0; v <= v0; v += 0.02) gb.update(v, 1, dt);
  for (let i = 0; i < 240; i++) gb.update(v0, 1, dt);
  gb.drain();
  const g0 = gb.gear, evs = [];
  for (let v = v0; v > v1; v -= decel * dt) { gb.update(v, 0, dt); evs.push(...gb.drain()); }
  for (let i = 0; i < 480; i++) { gb.update(v1, 0, dt); evs.push(...gb.drain()); }
  const ok1 = evs.every((e) => e.type === 'down' && e.to === e.from - 1) && evs.length === g0 - gb.gear;
  const gaps = evs.slice(1).map((e, i) => e.t - evs[i].t);
  const ok2 = gaps.every((g) => g >= p.downMin - 1e-9);
  const ref = new Gearbox(p); for (let v = 0; v <= v1; v += 0.01) ref.update(v, 1, dt);
  check(ok1 && ok2 && gb.gear === ref.gear, `${kind}: braking ${v0}->${v1} m/s: ${evs.length} single downshifts ${g0}->${gb.gear}, min gap ${(Math.min(...gaps) * 1000).toFixed(0)} ms >= ${p.downMin * 1000} ms`);
}

// ---- silent by default: no context before the opt-in, muted target exactly 0 ----
globalThis.AudioContext = MockAudioContext;
{
  const eng = new Engine();
  check(eng.muted === true && eng.ctx === null && eng.masterTarget === 0, 'new Engine: muted, no context, master target 0');
  eng.start();
  const car = { kind: 'car', v: 0, input: { throttle: 1 } };
  for (let i = 0; i < 600; i++) { car.v = i * 0.15; eng.update(10000, 1, true); eng.updateFrom(car, 1 / 60); }
  check(MockAudioContext.instances === 0 && eng.ctx === null, 'start(), update() and updateFrom() x600 while muted create no AudioContext');
  check(eng.gearbox.gear > 3 && eng.rpm > 4000, `virtual gearbox still runs muted (gear ${eng.gearbox.gear}, ${eng.rpm.toFixed(0)} rpm)`);
  eng.setActive(false); eng.setActive(true);
  check(MockAudioContext.instances === 0, 'pause/unpause gating creates nothing');
  const m = eng.toggleMute();
  check(m === false && MockAudioContext.instances === 1 && eng.ctx.resumes === 1 && eng.ctx.state === 'running', 'M: creates the context once and resumes it (the only resume path)');
  check(near(eng.master.gain.value, eng.level, 1e-9), 'unmuted: master target = level');
  eng.setActive(false);
  check(eng.master.gain.value === 0 && eng.ctx.resumes === 1, 'inactive (pause/menu/replay): master target 0, no extra resume');
  eng.setActive(true);
  check(eng.toggleMute() === true && eng.master.gain.value === 0, 'M again: master target exactly 0');
  await new Promise((r) => setTimeout(r, 250));
  check(eng.ctx.suspends === 1 && eng.ctx.state === 'suspended', 'muted: context suspended after the fade');
  const shots0 = eng.shots.total;
  for (let i = 0; i < 300; i++) { car.v = 60 + (i % 60); car.input.throttle = i % 40 < 20 ? 1 : 0; eng.updateFrom(car, 1 / 60); }
  check(eng.shots.total === shots0, 'muted: no one-shots are scheduled (pops, cracks)');
  const masterOuts = eng.ctx.created.filter((n) => n.outs.includes(eng.ctx.destination));
  check(masterOuts.length === 1 && masterOuts[0] === eng.master, 'only the master gain connects to the destination');
}

// ---- engine reacts to shifts (mock context, unmuted) ----
{
  const ctx = new MockAudioContext();
  const eng = new Engine({ ctx });
  check(eng.master.gain.value === 0 && eng.muted, 'injected context: built muted, master 0');
  eng.muted = false; eng._gate();
  eng.update(0, 0, true);
  const car = { kind: 'car', v: 0, input: { throttle: 1 } };
  let dips = 0, rpms = [];
  const g = eng.shiftG.gain;
  for (let i = 0; i < 60 * 12; i++) {
    car.v = Math.min(92, i * (10 / 60));
    const n0 = g.events.length;
    eng.update(0, 1, true); eng.updateFrom(car, 1 / 60);
    if (g.events.length > n0 && g.events.slice(n0).some((e) => e.v < 0.5)) dips++;
    rpms.push(eng.rpm);
  }
  const ups = eng.events.filter((e) => e.type === 'up').length;
  check(ups >= 7 && dips === ups, `car upshifts: ${ups} 'up' events, each with a gain dip (-8 dB) on the shift gain`);
  check(near(firingHz(eng.rpm, 6), eng.oscOn.frequency.value * 6, 30), 'oscillator runs on the cycle frequency (rpm/120)');
  check(Math.max(...rpms) <= AUDIO_PROFILES.car.limiter * 1.06, 'audio rpm stays under the limiter');
  // lift at high rpm -> overrun pops (one-shots) for a while
  const before = eng.shots.total;
  car.input.throttle = 0;
  for (let i = 0; i < 90; i++) { eng.updateFrom(car, 1 / 60); ctx.currentTime += 1 / 60; }
  check(eng.shots.total - before >= 2, `lift above 60% redline: overrun pops (${eng.shots.total - before} one-shots)`);
  check(eng.gOff.gain.value > eng.gOn.gain.value, 'off throttle: crossfade to the off-load wave');
  eng.duck = 0.3; eng.updateFrom(car, 1 / 60);
  check(near(eng.engineBus.gain.value, 0.3, 1e-9) && near(eng.shotBus.gain.value, 0.6, 1e-9), 'commentary duck: engine x0.3, one-shots x0.6 (not muted)');
  eng.update(0, 0, false);
  check(eng.vol.gain.value === 0, 'running=false (menu/quit): engine voice target 0');
}
{
  // truck: downshift blips are slow, governor chops load at 2-4 Hz, brake release hisses
  const ctx = new MockAudioContext();
  const eng = new Engine({ ctx }); eng.muted = false; eng._gate(); eng.update(0, 0, true);
  const car = { kind: 'truck', v: 44.4, input: { throttle: 1 } };
  for (let i = 0; i < 400; i++) { eng.updateFrom(car, 1 / 60); ctx.currentTime += 1 / 60; }
  check(eng.gearbox.governor && eng.lfo.frequency.value >= 2 && eng.lfo.frequency.value <= 4 && eng.lfoAmt.gain.value > 0, 'truck at 160 km/h: governor pulses load at 2-4 Hz');
  car.input = { throttle: 0, brake: 1 };
  for (let i = 0; i < 30; i++) { eng.updateFrom(car, 1 / 60); ctx.currentTime += 1 / 60; }
  check(eng.pre.gain.value >= 2.9, 'truck off throttle: exhaust-brake bark (waveshaper drive 3)');
  const s0 = eng.shots.total; car.input = { throttle: 0, brake: 0 };
  eng.updateFrom(car, 1 / 60);
  check(eng.shots.total > s0, 'truck brake release: air hiss');
}
{
  const os = new OneShots(40); let ok = 0;
  for (let i = 0; i < 100; i++) if (os.allow(i / 200)) ok++;
  check(ok === 40, 'one-shot budget: at most 40 per second');
}
// legacy helper untouched (effects.js and the HUD use it)
check(GEARS.length === 9 && gearAndRpm(50).gear === 4 && near(gearAndRpm(50).rpm, 4500 + 7500 * ((50 - 43 * 0.8) / (54 - 43 * 0.8)), 1e-9), 'gearAndRpm unchanged');
check(near(dbToGain(-6), 0.501, 0.001), 'dbToGain(-6) = 0.501');

console.log(fails ? `\n${fails} check(s) failed` : '\nAll audio checks passed');
process.exit(fails ? 1 : 0);
