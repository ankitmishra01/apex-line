// SFX + listener checks (src/sfx.js), node only: Doppler, air absorption, squeal gate, kerb and
// stone rates, voice ranking stability, zones, node budget, one-shot budget, impact shapes (old and
// new c.impact), commentary ducking, camera mix and the silent default (nothing exists before M).
// Run: node tests/sfx.mjs
import { dopplerCents, absorptionCutoff, distanceGain, squealGain, kerbHz, stoneRate, rankVoices, inZone, Sfx, C_SOUND } from '../src/sfx.js';
import { Engine } from '../src/audio.js';
import { MockAudioContext } from './webaudio-mock.mjs';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- Doppler ----
check(dopplerCents(0) === 0, 'dopplerCents(0) = 0');
check(near(dopplerCents(80), 460, 5), `dopplerCents(+80 m/s) = ${dopplerCents(80).toFixed(0)} (≈ +460)`);
check(near(dopplerCents(-80), -363, 5), `dopplerCents(-80 m/s) = ${dopplerCents(-80).toFixed(0)} (≈ -363)`);
const drop = (dopplerCents(80) - dopplerCents(-80)) / 100;
check(drop >= 7 && drop <= 9, `80 m/s pass-by: ${drop.toFixed(2)} semitone drop (7-9)`);
check(dopplerCents(1e4) === dopplerCents(0.6 * C_SOUND) && dopplerCents(-1e4) === dopplerCents(-0.6 * C_SOUND) && Number.isFinite(dopplerCents(343)), 'Doppler clamped to ±0.6 c');
// ---- air absorption + distance ----
let mono = true, prev = Infinity;
for (let d = 1; d <= 2000; d *= 1.1) { const f = absorptionCutoff(d); if (f > prev + 1e-9 || f < 700) mono = false; prev = f; }
check(mono, 'absorptionCutoff monotone decreasing, never below 700 Hz');
check(near(absorptionCutoff(95), 4000, 1), `absorptionCutoff(95 m) = ${absorptionCutoff(95).toFixed(0)} Hz (~4 kHz)`);
check(absorptionCutoff(5) >= 16000 && absorptionCutoff(1000) < 800 && absorptionCutoff(5000) === 700, 'close = bright (>= 16 kHz at 5 m), far = dull drone (< 800 Hz at 1 km, floor 700 Hz)');
check(distanceGain(8) === 1 && near(distanceGain(16), 0.5, 1e-9) && near(distanceGain(32), 0.25, 1e-9), 'distance: inverse model, -6 dB per doubling past 8 m');
// ---- squeal gate ----
let sqMono = true; for (let x = 0, p = -1; x <= 2; x += 0.01) { const g = squealGain(x); if (g < p) sqMono = false; p = g; }
check(squealGain(0.59) === 0 && squealGain(0.3) === 0 && squealGain(1) === 1 && squealGain(1.5) === 1 && sqMono, 'squealGain: 0 below x = 0.6, 1 at x >= 1, monotone');
// ---- kerbs and stones ----
check(kerbHz(60, 1.2) === 50 && kerbHz(36, 1.2) === 30 && kerbHz(-12, 1.5) === 8, 'kerbHz = v / stripe length (30-80 Hz at racing speed)');
check(stoneRate(0) === 0 && near(stoneRate(30), 40, 1e-9) && near(stoneRate(15), 20, 1e-9), 'stoneRate ∝ v, 40/s at 30 m/s, 0 at rest');
// ---- zones ----
check(inZone(5, { s0: 3990, s1: 20 }, 4000) && !inZone(100, { s0: 3990, s1: 20 }, 4000) && inZone(50, { s0: 40, s1: 60 }, 4000), 'zones wrap across the start line');

// ---- voice ranking ----
{
  const cars = [...Array(11)].map((_, k) => ({ name: `c${k}`, x: 10 + k * 9, z: 0 }));
  let slots = rankVoices(0, 0, cars, [null, null, null]);
  check(['c0', 'c1', 'c2'].every((n) => slots.some((c) => c?.name === n)), 'ranking picks the 3 nearest');
  let swaps = 0;
  for (let i = 0; i < 400; i++) {
    const noisy = cars.map((c) => ({ ...c }));
    const jit = (c) => { c.x *= 1 + (Math.random() * 2 - 1) * 0.05; return c; };
    noisy.forEach(jit);
    const map = new Map(noisy.map((c, k) => [c, cars[k]]));
    const next = rankVoices(0, 0, noisy, slots.map((c) => noisy[cars.indexOf(c)] ?? null)).map((c) => map.get(c) ?? null);
    swaps += next.filter((c, k) => c !== slots[k]).length;
    slots = next;
  }
  check(swaps === 0, `±5% distance noise for 400 re-ranks: ${swaps} voice swaps (hysteresis)`);
  const far = cars.map((c) => ({ ...c, x: c.x + 500 }));
  check(rankVoices(0, 0, far, [null, null, null]).every((c) => c === null), 'no voices beyond 120 m');
  const moved = cars.map((c) => ({ ...c })); moved[10].x = 2;   // a car arrives right next to the listener
  const s2 = rankVoices(0, 0, moved, [moved[0], moved[1], moved[2]]);
  check(s2.includes(moved[10]) && s2.includes(moved[0]) && s2.includes(moved[1]), 'a much closer car replaces the farthest voice; slots of kept cars do not move');
}

// ---- Sfx: silent default, gating, budgets, mix ----
globalThis.AudioContext = MockAudioContext;
const mkCar = (o = {}) => ({ kind: 'car', name: 'p', x: 0, z: 0, h: 0, v: 50, s: 100, laps: 0, idx: 20, lat: 0, input: { throttle: 1, brake: 0 }, slipAngle: 0, lockup: 0, ...o });
const T = { L: 4000, n: 1000 };
const world = { userData: { standZones: [{ type: 'stand', s0: 80, s1: 200, d: 25 }], surfaceAt: () => 'gravel', tunnels: [[1000, 1150]] } };
{
  const eng = new Engine();
  let env = { state: 'race', paused: false, world, T };
  const sfx = new Sfx(eng, () => env);
  const player = mkCar({ player: true });
  const cars = [player, mkCar({ name: 'a', x: 20 }), mkCar({ name: 'b', x: -30, z: 5 }), mkCar({ name: 'c', x: 60 }), mkCar({ name: 'd', x: 90 })];
  for (let i = 0; i < 200; i++) sfx.update(cars, player, 'chase', 1 / 60);
  sfx.impact(player, { strength: 0.8, x: 0, z: 0, kind: 'wall' }, player);
  check(MockAudioContext.instances === 0 && !sfx.built, 'muted: sfx.update x200 and impact create no AudioContext and no nodes');
  eng.toggleMute();
  sfx.update(cars, player, 'chase', 1 / 60);
  const ctx = eng.ctx;
  const persistent = ctx.created.length;
  check(sfx.built && persistent <= 80, `after M: ${persistent} persistent nodes (engine ${eng.nodes} + sfx ${sfx.nodes}) <= 80`);
  check(ctx.byType.convolver <= 2, `${ctx.byType.convolver} ConvolverNode(s) <= 2`);
  check(ctx.created.filter((n) => n.outs.includes(ctx.destination)).length === 1, 'every SFX path routes through the one master gain');
  // gating
  env = { ...env, paused: true }; sfx.update(cars, player, 'chase', 1 / 60);
  check(eng.master.gain.value === 0, 'paused: master target 0');
  for (const st of ['menu', 'replay']) { env = { ...env, paused: false, state: st }; sfx.update(cars, player, 'chase', 1 / 60); check(eng.master.gain.value === 0, `${st}: silent`); }
  env = { ...env, state: 'race' }; sfx.update(cars, player, 'chase', 1 / 60);
  check(eng.master.gain.value > 0 && ctx.resumes === 1, 'back to racing: audible again without another resume()');
  // squeal follows slip angle vs ALPHA_PEAK, not steering
  player.slipAngle = 0.02; sfx.update(cars, player, 'chase', 1 / 60);
  const quiet = sfx.sqN.gain.value;
  player.slipAngle = 0.08; sfx.update(cars, player, 'chase', 1 / 60);
  const slide = sfx.sqN.gain.value;
  check(quiet === 0 && slide > 0, `squeal: 0 at low slip, ${slide.toFixed(4)} past the tyre peak`);
  player.slipAngle = 0.13; sfx.update(cars, player, 'chase', 1 / 60);
  check(sfx.sqH.gain.value > 0, 'squeal: 2-3 kHz partial above x ≈ 1.1');
  check(eng.tc === true, 'throttle + rear past its peak at exit speed: traction-control stutter flag');
  player.slipAngle = 0;
  // understeer: the fronts past their peak scrub at a lower pitch than the rear's squeal
  const rearPitch = sfx.sq1.frequency.value;
  player.frontSlip = 1.3; sfx.update(cars, player, 'chase', 1 / 60);
  check(sfx.sqN.gain.value > 0 && sfx.sq1.frequency.value < rearPitch * 0.8, `understeer scrub: audible, lower pitch (${sfx.sq1.frequency.value.toFixed(0)} Hz vs ${rearPitch.toFixed(0)} Hz)`);
  player.frontSlip = 0;
  // kerb
  player.kerb = true; sfx.update(cars, player, 'chase', 1 / 60);
  check(sfx.kerbG.gain.value > 0 && near(sfx.kerbO.frequency.value, kerbHz(50), 1e-6), `kerb: rumble at ${sfx.kerbO.frequency.value.toFixed(1)} Hz`);
  player.kerb = false;
  // gravel: stones (one-shots) and the low rumble
  player.onGrass = true; player.v = 30;
  const s0 = eng.shots.total;
  for (let i = 0; i < 60; i++) { sfx.update(cars, player, 'chase', 1 / 60); ctx.currentTime += 1 / 60; }
  const stones = eng.shots.total - s0;
  check(stones >= 25 && stones <= 45 && near(sfx.surfLp.frequency.value, 120, 1e-9), `gravel at 30 m/s: ${stones} stones in 1 s (rate 40/s, capped at 30/s to share the one-shot budget) + rumble lp 120 Hz`);
  player.onGrass = false; player.v = 50;
  // one-shot cap: a burst storm stays <= 40/s
  const t0 = eng.shots.times.length;
  let made = 0; for (let i = 0; i < 200; i++) if (eng.burst({ dur: 0.01 })) made++;
  check(eng.shots.times.length <= 40 && made <= 40 - t0 + 40, `one-shots capped at 40/s (window ${eng.shots.times.length})`);
  ctx.currentTime += 2;
  // impacts: old and new shapes, no throw, heavy hit dips the engine (duck, not mute)
  let ok = true;
  try {
    sfx.impact(player, { strength: 0.1, x: 0, z: 0, kind: 'car' }, player);
    ctx.currentTime += 1;
    sfx.impact(player, { vn: 25, vt: 14, nx: 1, nz: 0, part: 'front', barrier: 'concrete', sev: 0.9, band: 'heavy' }, player);
    ctx.currentTime += 1;
    sfx.impact(cars[1], { sev: 0.6, barrier: 'tyres' }, player);
    sfx.impact(cars[1], null, player);
  } catch (e) { ok = false; console.log(e); }
  check(ok, 'impact: tolerates old {strength,kind} and new {vn,vt,nx,nz,part,barrier,sev,band} shapes');
  check(eng._dip < 1 && eng._dip > 0.4, 'heavy impact: engine dips ~6 dB (never silenced)');
  check(sfx.scrape > 0.4, 'sliding contact (vt high): scrape layer held');
  check(sfx.swellTarget >= 1, 'heavy crash nearby: crowd swell');
  // AI voices: Doppler set from radial speed, absorption by distance
  cars[1].x = 30; cars[1].z = 0; cars[1].v = 80; cars[1].h = Math.PI; player.v = 0;   // closing head-on at 80 m/s
  sfx.rankT = 0; sfx.update(cars, player, 'chase', 1 / 60); ctx.currentTime += 0.3; sfx.update(cars, player, 'chase', 1 / 60);
  const vo = sfx.voices.find((v) => v.car === cars[1]);
  check(!!vo && near(vo.o.detune.value, dopplerCents(80), 1), `AI voice approaching at 80 m/s: detune ${vo?.o.detune.value.toFixed(0)} cents`);
  check(!!vo && near(vo.lp.frequency.value, Math.min(18000, absorptionCutoff(30)), 1), 'AI voice lowpass = absorption cutoff at its distance');
  check(sfx.voices.filter((v) => v.car).length === 3, '3 nearest AI cars voiced');
  // camera mix: onboard AI muffled at 2.5 kHz, wind +4 dB
  player.v = 70; sfx.update(cars, player, 'chase', 1 / 60); const windChase = sfx.windG.gain.value;
  sfx.update(cars, player, 'cockpit', 1 / 60); const windCock = sfx.windG.gain.value;
  check(near(windCock / windChase, Math.pow(10, 4 / 20), 0.01) && sfx.voices.every((v) => !v.car || v.lp.frequency.value <= 2500), 'cockpit: wind +4 dB, AI muffled lp 2.5 kHz');
  // reverb zones
  player.s = 120; sfx.update(cars, player, 'chase', 1 / 60);
  check(sfx.zone === 'stand' && sfx.slapSend.gain.value > 0 && sfx.tunSend.gain.value === 0, 'grandstand zone: slap echo send on');
  player.s = 1100; sfx.update(cars, player, 'chase', 1 / 60);
  check(sfx.zone === 'tunnel' && sfx.tunSend.gain.value > 0 && sfx.slapSend.gain.value === 0, 'tunnel (generic [s0, s1] zones): convolver send on');
  player.s = 2000; sfx.update(cars, player, 'chase', 1 / 60);
  check(sfx.zone === 'open' && sfx.tunSend.gain.value === 0, 'open track: dry');
  // commentary ducking
  eng.duck = 0.3; sfx.update(cars, player, 'chase', 1 / 60); eng.updateFrom(player, 1 / 60);
  check(sfx.aiBus.gain.value === 0.3 && sfx.ambBus.gain.value === 0.3 && sfx.sfxBus.gain.value === 0.6 && eng.engineBus.gain.value <= 0.3 + 1e-9,
    'commentary: engine/AI/ambience x0.3, sfx/one-shots x0.6');
  eng.duck = 1;
  // mute -> master 0
  eng.toggleMute(); sfx.update(cars, player, 'chase', 1 / 60);
  check(eng.master.gain.value === 0, 'muted again: master target exactly 0');
}

console.log(fails ? `\n${fails} check(s) failed` : '\nAll sfx checks passed');
process.exit(fails ? 1 : 0);
