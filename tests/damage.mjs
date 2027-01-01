// Headless checks for damage consequences, the same for every driver: lap-time bands per damage state for
// car, bike and truck (one AI car alone, tests/damage-measure.mjs), the same physics for a player-driven and
// an AI-driven car, a bent wheel from a corner hit, a badly damaged AI car letting a faster one through,
// smoke from AI cars at 60%+ damage inside the per-frame budget, the booth calling damage for any driver,
// and determinism. Run: node tests/damage.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars, SPECS } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { applyImpact, classOf } from '../src/impact.js';
import { Effects } from '../src/effects.js';
import { setQuality } from '../src/quality.js';
import { Commentary } from '../src/commentary.js';
import { measure, applyState } from './damage-measure.mjs';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;
const T = buildTrack();
const kmh = (v) => (v * 3.6).toFixed(0);

// ---------------------------------------------------------------------------------------------
console.log('== Lap-time bands (default circuit, one AI car, skill 0.95, laps 2-3)');
const BANDS = {
  car: [['dmg 0.3', { damage: 0.3 }, 2, 3.5], ['dmg 0.6', { damage: 0.6 }, 5, 7], ['dmg 0.85', { damage: 0.85 }, 12, 20],
    ['dmg 0.9', { damage: 0.9 }, 12, 20], ['front wing gone', { wing: true }, 3, 5], ['bent wheel', { bend: [0, 0.8, 0, 0] }, 3, 6]],
  bike: [['dmg 0.3', { damage: 0.3 }, 2, 3.5], ['dmg 0.6', { damage: 0.6 }, 5, 7], ['dmg 0.85', { damage: 0.85 }, 12, 20],
    ['dmg 0.9', { damage: 0.9 }, 12, 20], ['fairing lost', { parts: ['fairing'] }, 3, 5], ['bent fork', { parts: ['fork'] }, 3, 6]],
  // trucks are built tougher: the same states cost roughly half
  truck: [['dmg 0.3', { damage: 0.3 }, 0.5, 2], ['dmg 0.6', { damage: 0.6 }, 1.5, 4.5], ['dmg 0.9', { damage: 0.9 }, 5, 14]],
};
const pct = {};
for (const kind of ['car', 'bike', 'truck']) {
  const base = measure(T, kind, {});
  check(base.laps === 2 && base.grass < 0.5, `${kind}: clean ${base.lap.toFixed(2)} s, top ${kmh(base.top)} km/h`);
  pct[kind] = {};
  for (const [name, st, lo, hi] of BANDS[kind]) {
    const r = measure(T, kind, st);
    const p = (r.lap / base.lap - 1) * 100;
    pct[kind][name] = p;
    check(r.laps === 2 && p >= lo && p <= hi && r.grass < 1.5,
      `${kind} ${name}: ${r.lap.toFixed(2)} s (+${p.toFixed(1)}%, band ${lo}-${hi}), top ${kmh(r.top)} km/h, line dev ${r.dev.toFixed(2)} m, grass ${r.grass.toFixed(1)} s`);
    if (name === 'dmg 0.6') check(r.top < base.top * 0.96 || kind === 'truck', `${kind} at 60%: visible top-speed drop (${kmh(base.top)} -> ${kmh(r.top)} km/h)`);
  }
}
for (const k of ['dmg 0.3', 'dmg 0.6', 'dmg 0.9']) check(pct.truck[k] < pct.car[k], `trucks are tougher: ${k} truck +${pct.truck[k].toFixed(1)}% < car +${pct.car[k].toFixed(1)}%`);

// ---------------------------------------------------------------------------------------------
console.log('\n== Same physics for the player and the AI');
const S = buildTrack([[-1000, 0], [0, 0], [2000, 0], [4000, 0], [6000, 0], [8000, 0], [8500, 500], [8000, 1000],
  [-1000, 1000], [-1500, 500]], { start: [0, 0], runoff: 200 });
for (const kind of ['car', 'bike', 'truck']) {
  for (const d of [0, 0.6, 0.9]) {
    const tops = [];
    for (const who of ['player', 'ai']) {
      const c = makeCar(S, 0, 0, kind); c.tyreT = 20; c.damage = d;
      if (who === 'player') c.player = true;
      let top = 0;
      for (let t = 0; t < 90 && c.s < 7000; t += dt) {
        // the player: full throttle, a keyboard-ish steer back to the centre line; the AI: its own inputs
        const inp = who === 'player' ? { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -c.lat * 0.08 - (c.h - S.ang[c.idx]) * 2)) }
          : aiInput(c, S, { skill: 1, lane: 0 }, [c]);
        stepCar(c, inp, dt, S);
        top = Math.max(top, c.v);
      }
      tops.push(top);
    }
    // the AI keeps spec.AI_MARGIN in hand (skill 1): it may only be slower where that cap is below the car's top
    const K = SPECS[kind], cap = Math.min(tops[0], K.VTOP * K.AI_MARGIN);
    check(tops[1] >= cap * 0.988 && tops[1] <= tops[0] * 1.002, `${kind} at ${d * 100}% damage: top speed player ${kmh(tops[0])} km/h, AI ${kmh(tops[1])} km/h (AI cap ${kmh(K.VTOP * K.AI_MARGIN)})`);
  }
}
{
  // the physics never asks who is driving: the same inputs give the same car, player flag or not
  const run = (player) => {
    const c = makeCar(T, 0, 0); c.tyreT = 20; applyState(c, { damage: 0.7, bend: [0, 0.6, 0, 0] }); if (player) c.player = true;
    for (let t = 0; t < 30; t += dt) stepCar(c, { throttle: 1, brake: t % 7 > 5 ? 1 : 0, steer: Math.sin(t * 0.7) * 0.3 }, dt, T);
    return [c.x, c.z, c.v, c.h].map((x) => x.toFixed(9)).join(',');
  };
  check(run(true) === run(false), 'same inputs, same damaged car: the physics is identical for the player and the AI');
}
{
  // instability: at 60% the car shimmies (the steering wanders on its own), clean it does not
  const wander = (d) => {
    const c = makeCar(S, 0, 0); c.tyreT = 20; c.damage = d; c.v = 60;
    let lo = Infinity, hi = -Infinity;
    for (let t = 0; t < 4; t += dt) { stepCar(c, { throttle: 0.6, brake: 0, steer: 0 }, dt, S); if (t > 1) { lo = Math.min(lo, c.steer); hi = Math.max(hi, c.steer); } }
    return hi - lo;
  };
  const w0 = wander(0), w6 = wander(0.6);
  check(w0 < 1e-6 && w6 > 0.002, `a 60% damaged car shimmies (steering wander ${w6.toFixed(4)} rad vs clean ${w0.toFixed(4)})`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Bent wheel and bent fork from hits');
{
  const c = makeCar(T, 300, 0);
  const cls = classOf(c), side = { nx: -Math.sin(c.h), nz: Math.cos(c.h) };
  applyImpact(c, { vn: 10, vt: 0, ...side, x: 0, z: 0, f: 2.0, l: 0.95, kind: 'wall', barrier: 'armco' }, cls);
  check(!c.wheelDamage, 'a 10 m/s front-right hit does not bend the wheel');
  c.hitCool = 0;
  applyImpact(c, { vn: 16, vt: 0, ...side, x: 0, z: 0, f: 2.0, l: 0.95, kind: 'wall', barrier: 'armco' }, cls);
  check(c.wheelDamage && c.wheelDamage[0] > 0.4 && !c.partsLost.wheelFR && c.partsFx.pull > 0 && c.partsFx.wobble > 0,
    `a 16 m/s hit bends the front-right wheel (bend ${c.wheelDamage?.[0].toFixed(2)}, pull ${c.partsFx?.pull.toFixed(3)} rad right, wobble ${c.partsFx?.wobble.toFixed(4)})`);
  // the bent wheel pulls: hands off on a straight, the car drifts to the bent side
  const k = makeCar(S, 0, 0); k.tyreT = 20; k.v = 50; k.wheelDamage = [0.8, 0, 0, 0]; applyState(k, { bend: [0.8, 0, 0, 0] });
  for (let t = 0; t < 3; t += dt) stepCar(k, { throttle: 0.5, brake: 0, steer: 0 }, dt, S);
  check(k.lat > 1, `hands off, a bent front-right wheel pulls the car right (${k.lat.toFixed(1)} m in 3 s)`);
  const b = makeCar(T, 300, 0, 'bike');
  applyImpact(b, { vn: 15, vt: 0, nx: Math.cos(b.h), nz: Math.sin(b.h), x: 0, z: 0, f: 0.9, l: 0, kind: 'car' }, classOf(b));
  check(b.partsLost.fork && b.partsFx.pull !== 0 && b.partsFx.wobble > 0, `a 15 m/s front hit bends a bike's fork (pull ${b.partsFx?.pull.toFixed(3)}, wobble ${b.partsFx?.wobble})`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== A damaged AI car is overtaken by an undamaged one of equal skill');
function duel(dmgState, laps = 3) {
  const lead = makeCar(T, (T.n - Math.round(10 / T.ds)) % T.n, 0), chase = makeCar(T, (T.n - Math.round(60 / T.ds)) % T.n, 0);
  const cars = [lead, chase];
  for (const c of cars) Object.assign(c, { tyreT: 20, laps: -1, prevS: c.s, chk: true });
  applyState(lead, dmgState);
  const drv = { skill: 0.93, lane: 0 };
  const prog = (c) => c.laps * T.L + c.s;
  let passedAt = -1, yielded = false, t = 0;
  while (t < 90 * laps && chase.laps < laps) {
    for (const c of cars) {
      stepCar(c, aiInput(c, T, drv, cars), dt, T);
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.chk = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.chk) { c.laps++; c.chk = false; }
      c.prevS = c.s;
    }
    collideCars(cars, dt);
    for (const c of cars) c.impact = null;
    if (lead.ai?.yieldT > 0) yielded = true;
    if (passedAt < 0 && prog(chase) > prog(lead) + 10) passedAt = t;
    t += dt;
  }
  return { passedAt, ahead: prog(chase) > prog(lead), yielded, dmgChase: chase.damage, laps: chase.laps };
}
for (const [name, st] of [['60% damage', { damage: 0.6 }], ['no front wing', { wing: true }], ['90% damage (limping)', { damage: 0.9 }]]) {
  const r = duel(st);
  check(r.passedAt > 0 && r.ahead && r.dmgChase < 0.3,
    `${name}: passed at ${r.passedAt.toFixed(1)} s (within 3 laps), still ahead at the end: ${r.ahead}, chaser damage ${r.dmgChase.toFixed(2)}, the damaged car moved over: ${r.yielded}`);
}
{
  const r = duel({ damage: 0.6 });
  check(r.yielded, 'a badly damaged AI car moves off the line on a straight for a faster car');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Smoke and sparks from damaged AI cars (every vehicle, budget per quality level)');
for (const level of ['low', 'medium', 'high']) {
  setQuality(level);
  const fx = new Effects(new THREE.Scene(), { ground: '#c0a080' });
  const emitted = (c, frames = 120) => { const e0 = fx.dmgEmitted; for (let f = 0; f < frames; f++) { fx.damage(c); fx.damage(c); fx.update(1 / 60); } return fx.dmgEmitted - e0; };
  const mk = (kind, d) => { const c = makeCar(T, 100, 0, kind); c.v = 50; c.damage = d; return c; };
  const clean = emitted(mk('car', 0.5)), mid = emitted(mk('car', 0.7)), heavy = emitted(mk('car', 0.9));
  const bike = emitted(mk('bike', 0.7)), truck = emitted(mk('truck', 0.7));
  check(clean === 0 && mid > 5 && heavy > mid && bike > 0 && truck > 0,
    `${level}: AI car smoke over 2 s: 50% ${clean}, 70% ${mid}, 90% ${heavy}; bike 70% ${bike}, truck 70% ${truck}`);
  const drag = mk('car', 0.2); drag.partsLost.wheelRL = true;
  check(emitted(drag) > 0, `${level}: sparks from a car dragging a lost wheel at 20% damage`);
  // budget: a whole wrecked field never emits more than the level's per-frame budget
  const field = Array.from({ length: 12 }, () => mk('car', 0.95));
  let worst = 0;
  for (let f = 0; f < 60; f++) { const e0 = fx.dmgEmitted; for (let s = 0; s < 2; s++) for (const c of field) fx.damage(c); worst = Math.max(worst, fx.dmgEmitted - e0); fx.update(1 / 60); }
  check(worst <= fx.level.dmg, `${level}: 12 wrecked cars stay inside the budget (${worst} per frame, budget ${fx.level.dmg})`);
}
setQuality('medium');

// ---------------------------------------------------------------------------------------------
console.log('\n== The booth calls damage for any driver (debounced)');
{
  const cars = ['A. Alpha', 'B. Bravo', 'C. Charlie', 'You'].map((name, k) => {
    const c = makeCar(T, (T.n - Math.round((10 + k * 8) / T.ds)) % T.n, k % 2 ? 3.5 : -3.5);
    return Object.assign(c, { name, player: name === 'You', livery: { main: 0x3366cc }, drv: { skill: 0.93, lane: 0 }, laps: 0, finished: false });
  });
  const com = new Commentary({ seed: 3 });
  com.reset({ cars, T, circuit: { name: 'Test' }, totalLaps: 5 });
  const progress = (c) => c.laps * T.L + c.s;
  let raceT = 0;
  const run = (secs) => { for (let t = 0; t < secs; t += dt) { raceT += dt; for (const c of cars) stepCar(c, aiInput(c, T, c.drv, cars), dt, T); com.update(dt, { state: 'race', raceT, progress }); } };
  run(16);
  cars[1].damage = 0.9;
  run(12);
  cars[2].damage = 0.55;
  run(12);
  cars[0].wheelDamage = [0, 0.8, 0, 0];
  run(12);
  const banks = com.log.map((l) => l.bank);
  const smoke = com.log.filter((l) => /^dmg_smoke/.test(l.bank)), slow = com.log.filter((l) => /^dmg_slow/.test(l.bank)), wheel = com.log.filter((l) => /^dmg_wheel/.test(l.bank));
  for (const l of com.log.filter((l) => /^dmg_/.test(l.bank))) console.log(`  ${l.t.toFixed(1)} s [${l.bank}] ${l.text}`);
  check(smoke.length === 1 && /Bravo/.test(smoke[0].text), `smoking badly called once, for the AI car (${smoke.map((l) => l.text).join(' | ')})`);
  check(slow.length === 1 && /Charlie/.test(slow[0].text), 'slowing with damage called once, for the AI car');
  check(wheel.length === 1 && /Alpha/.test(wheel[0].text), 'bent wheel called once');
  const dmgT = com.log.filter((l) => /^dmg_/.test(l.bank)).map((l) => l.t);
  // the booth's 7 s damage cooldown starts when a line is queued; a queued line can wait ~1-2 s behind another call
  // before it is spoken, so the spoken times (l.t) are checked with that allowance
  check(dmgT.every((t, k) => k === 0 || t - dmgT[k - 1] >= 5), `damage lines well apart: 7 s cooldown when queued, >= 5 s spoken (${dmgT.map((t) => t.toFixed(1)).join(', ')})`);
  console.log("  dropped:", JSON.stringify(com.dropped.filter((d) => /dmg/.test(d.bank)))); void banks;
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Determinism (damaged field, same inputs twice)');
{
  const runOnce = () => {
    const cars = Array.from({ length: 6 }, (_, k) => {
      const c = makeCar(T, (T.n - Math.round((10 + k * 8) / T.ds)) % T.n, k % 2 ? 3.5 : -3.5, k === 5 ? 'car' : 'car');
      c.tyreT = 20;
      applyState(c, [{ damage: 0.65 }, { wing: true }, { bend: [0, 0.8, 0, 0] }, { damage: 0.9 }, {}, { damage: 0.3 }][k]);
      return c;
    });
    for (let t = 0; t < 60; t += dt) {
      for (const [k, c] of cars.entries()) stepCar(c, aiInput(c, T, { skill: 0.9 + k * 0.01, lane: 0 }, cars), dt, T);
      collideCars(cars, dt);
      for (const c of cars) c.impact = null;
    }
    return cars.map((c) => [c.x, c.z, c.h, c.v, c.damage].map((x) => x.toFixed(9)).join(',')).join(';');
  };
  const a = runOnce(), b = runOnce();
  check(a === b, 'two runs with damaged cars end in exactly the same state');
}
check(SPECS.car.WING_GRIP === 0.1, `front wing grip loss ${SPECS.car.WING_GRIP}`);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
