// Headless checks for the race-truck class: performance figures (speed limiter, 0-100, braking, brake fade
// and the water spray), body roll and pitch, heavy yaw inertia, the stronger slipstream, wet grip, AI races
// of twelve trucks on every circuit (lap times compared with the cars), car and bike lap times unchanged,
// Arcade on trucks (items and guns on 5.3 t), a keyboard-style driver, the mesh (triangle cap, pose) and
// the particles. Run: node tests/trucks.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars, spinOut, hop, remount, SPECS, P, latLimit } from '../src/physics.js';
import { aiInput, speedProfile, autoRecover } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { Arcade, aiItemDecision, aiHazardOffset, aiShootDecision } from '../src/items.js';
import { buildTruckMesh, updateTruckMesh, emitTruckFx, truckEye } from '../src/truckMesh.js';
import { gearAndRpm } from '../src/audio.js';
import { vehicleLod, lodStats, LOD } from '../src/lod.js';
import { ReplayRecorder, ReplayPlayer, makeProxies } from '../src/replay.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dt = 1 / 120;
const K = SPECS.truck;
const deg = (r) => (r * 180 / Math.PI).toFixed(1);
const kmh = (v) => (v * 3.6).toFixed(0);

check(K.KIND === 'truck' && K.M > 5000 && K.M < 5600, `truck ${K.M} kg`);
check(Math.abs(K.LIMIT * 3.6 - 160) < 1, `speed limiter ${(K.LIMIT * 3.6).toFixed(0)} km/h`);
check(K.KZ2 > P.KZ2 * 1.4, `yaw inertia per kg ${K.KZ2} m^2 vs car ${P.KZ2}`);
check(SPECS.car === P && SPECS.bike.KIND === 'bike', 'car and bike specs untouched by the truck block');
check(K.WET_MU > 0.2 && K.WET_MU < 0.35, `wet grip factor ${K.WET_MU} (car 0.27, bike 0.3)`);

// ---------------------------------------------------------------------------------------------
console.log('\n== Performance (long straight test track)');
const S = buildTrack([[-1000, 0], [0, 0], [2000, 0], [4000, 0], [6000, 0], [8000, 0], [8500, 500], [8000, 1000],
  [-1000, 1000], [-1500, 500]], { start: [0, 0], runoff: 200 });
function stopFrom(c, v0) {
  c.v = v0; c.vy = 0; c.yawRate = 0;
  const x0 = c.s; let t = 0, water = 0, pitch = 0;
  while (c.v > 0.05 && t < 20) { stepCar(c, { throttle: 0, brake: 1, steer: 0 }, dt, S); t += dt; water = Math.max(water, c.water); pitch = Math.min(pitch, c.pitch); }
  return { d: c.s - x0, t, g: v0 / t / 9.81, water, pitch };
}
{
  const c = makeCar(S, 0, 0, 'truck'); c.tyreT = 20;
  check(c.kind === 'truck' && c.spec === K && c.roll === 0 && c.brakeHeat === 0, 'makeCar(..., "truck") sets kind, spec, roll and brake heat');
  let t = 0, t100 = 0, top = 0, squat = 0;
  while (c.s < 2500 && t < 120) {
    stepCar(c, { throttle: 1, brake: 0, steer: 0 }, dt, S);
    t += dt;
    if (!t100 && c.v >= 100 / 3.6) t100 = t;
    top = Math.max(top, c.v); squat = Math.max(squat, c.pitch);
  }
  console.log(`  0-100 km/h ${t100.toFixed(2)} s, top ${kmh(top)} km/h (limiter), launch squat ${deg(squat)} deg`);
  check(t100 > 4.2 && t100 < 6.5, `0-100 km/h in ${t100.toFixed(2)} s (4.2-6.5)`);
  check(top * 3.6 > 155 && top * 3.6 < 162, `top speed ${(top * 3.6).toFixed(1)} km/h held by the limiter (155-162)`);
  check(squat > 0.005, `the nose lifts under power (${deg(squat)} deg)`);
  // braking from the limiter, cold brakes
  c.brakeHeat = 0;
  const b1 = stopFrom(c, K.LIMIT);
  console.log(`  160-0 km/h (cold): ${b1.d.toFixed(1)} m in ${b1.t.toFixed(2)} s, ${b1.g.toFixed(2)} g mean, brake heat ${c.brakeHeat.toFixed(2)}, dive ${deg(b1.pitch)} deg, water spray ${b1.water.toFixed(2)}`);
  check(b1.d > 80 && b1.d < 125, `160-0 km/h in ${b1.d.toFixed(0)} m (80-125)`);
  check(b1.g > 0.85 && b1.g < 1.15, `mean braking ${b1.g.toFixed(2)} g (0.85-1.15)`);
  check(b1.pitch < -0.015, `the nose dives under braking (${deg(b1.pitch)} deg)`);
  check(b1.water > 0.5, 'water-cooled brakes: the spray runs on a hard stop');
  // brake fade: five stops back to back
  let last = b1;
  for (let k = 0; k < 5; k++) last = stopFrom(c, K.LIMIT);
  console.log(`  after 5 more stops: heat ${c.brakeHeat.toFixed(2)}, ${last.d.toFixed(1)} m (+${((last.d / b1.d - 1) * 100).toFixed(0)}%)`);
  check(last.d > b1.d * 1.04 && last.d < b1.d * 1.25, `hot brakes fade a little (+${((last.d / b1.d - 1) * 100).toFixed(0)}%, 4-25%)`);
  for (let k = 0; k < 60 * 120; k++) stepCar(c, { throttle: 0.3, brake: 0, steer: 0 }, dt, S);
  check(c.brakeHeat < 0.05, `brakes cool on a long straight (heat ${c.brakeHeat.toFixed(3)})`);
}
{
  // Steady circle at the grip limit: the body rolls out of the corner, ~4.5 deg at ~1.1 g (target 3-5).
  const c = makeCar(S, 200, 0, 'truck'); c.tyreT = 20; c.v = 26;
  let maxR = 0, minR = 0, ay = 0, rollAt2 = 0;
  for (let k = 0; k < 4 * 120; k++) {
    stepCar(c, { throttle: 0.55, brake: 0, steer: 1 }, dt, S);
    maxR = Math.max(maxR, c.roll); minR = Math.min(minR, c.roll); ay = Math.max(ay, Math.abs(c.ay));
    if (k === 240) rollAt2 = c.roll;
  }
  console.log(`  full lock right at 26 m/s: peak lateral ${(ay / 9.81).toFixed(2)} g, body roll ${deg(minR)} deg (steady ${deg(rollAt2)})`);
  check(ay / 9.81 > 0.95 && ay / 9.81 < 1.3, `peak lateral ${(ay / 9.81).toFixed(2)} g (0.95-1.3)`);
  check(minR < -0.06 && minR > -K.ROLL_MAX * 1.26 && maxR < 0.01, `turning right rolls the body left (outward), ${deg(minR)} deg`);
  // quick left-right flick at 25 m/s: the body rocks from one side to the other
  const f = makeCar(S, 200, 0, 'truck'); f.tyreT = 20;
  let pos = 0, neg = 0;
  for (let k = 0; k < 150; k++) { f.v = 25; stepCar(f, { throttle: 0.5, brake: 0, steer: -0.6 }, dt, S); pos = Math.max(pos, f.roll); }
  for (let k = 0; k < 150; k++) { f.v = 25; stepCar(f, { throttle: 0.5, brake: 0, steer: 0.6 }, dt, S); neg = Math.min(neg, f.roll); }
  console.log(`  flick left-right at 90 km/h: roll +${deg(pos)} then ${deg(neg)} deg`);
  check(pos > 0.03 && neg < -0.03, 'a direction change rocks the body from one side to the other');
}
{
  // Contact: trucks lean on each other and push (restitution ~0.1), they don't bounce like cars (0.3).
  const sep = (kind) => {
    // centred rear-end hit (contact on the centre line, no lever arm): rebound / closing speed = restitution
    const A = makeCar(S, 200, 0, kind), B = makeCar(S, 200, 0, kind);
    const hx = Math.cos(A.h), hz = Math.sin(A.h), gap = (A.spec.COLL_OFF * 2 + A.spec.COLL_R * 2 - 0.05);
    B.x = A.x + hx * gap; B.z = A.z + hz * gap;
    A.v = 24; B.v = 20;
    collideCars([A, B], dt);
    return (B.v - A.v) / 4;
  };
  const eT = sep('truck'), eC = sep('car');
  console.log(`  rear-end rebound at 4 m/s closing: truck ${(eT * 100).toFixed(0)}%, car ${(eC * 100).toFixed(0)}% of the closing speed`);
  check(eT >= 0.05 && eT <= 0.15 && eC > 0.25, `trucks push instead of bouncing (restitution ${eT.toFixed(2)}, car ${eC.toFixed(2)})`);
  // never above the limiter under power, rollover-free at steady 1 g (roll stays under ROLL_MAX * 1.25)
  const f = makeCar(S, 200, 0, 'truck'); let vmax = 0;
  for (let k = 0; k < 120 * 40; k++) { stepCar(f, { throttle: 1, brake: 0, steer: 0 }, dt, S); vmax = Math.max(vmax, f.v); }
  check(vmax <= 44.45, `limiter holds under power (${(vmax * 3.6).toFixed(1)} km/h)`);
}
{
  // Heavy: step steer at 30 m/s, time to reach 63% of the steady yaw rate (truck vs car).
  const resp = (kind) => {
    const c = makeCar(S, 200, 0, kind); c.tyreT = 20; c.v = 30;
    const r = [];
    for (let k = 0; k < 3 * 120; k++) { stepCar(c, { throttle: 0.5, brake: 0, steer: 0.25 }, dt, S); c.v = 30; r.push(Math.abs(c.yawRate)); }
    const ss = r[r.length - 1];
    return r.findIndex((x) => x > 0.63 * ss) * dt;
  };
  const tc = resp('car'), tt = resp('truck');
  console.log(`  yaw response (63%): car ${tc.toFixed(2)} s, truck ${tt.toFixed(2)} s`);
  check(tt > tc * 1.5, `trucks change direction much more slowly (${tt.toFixed(2)} vs ${tc.toFixed(2)} s)`);
}
{
  // Slipstream: drag cut 15 m behind another vehicle of the same kind.
  const tow = (kind) => {
    const a = makeCar(S, 300, 0, kind), b = makeCar(S, 300 + Math.round(15 / S.ds), 0, kind);
    a.h = b.h = S.ang[300];
    collideCars([a, b], dt);
    return a.tow * a.spec.TOW_DRAG;
  };
  const ct = tow('car'), tt = tow('truck');
  console.log(`  drag cut 15 m behind: car ${(ct * 100).toFixed(0)}%, truck ${(tt * 100).toFixed(0)}%`);
  check(tt > ct * 1.2, 'the big frontal area gives a stronger tow');
}
{
  // Grip-limited: trucks carry much less speed through a tight corner than a car.
  const T = buildTrack();
  const VC = speedProfile(T, P), VT = speedProfile(T, K);
  let minC = Infinity, minT = Infinity, maxDecC = 0, maxDecT = 0;
  for (let i = 0; i < T.n; i++) {
    minC = Math.min(minC, VC[i]); minT = Math.min(minT, VT[i]);
    const j = (i + 1) % T.n;
    maxDecC = Math.max(maxDecC, (VC[i] ** 2 - VC[j] ** 2) / (2 * T.ds)); maxDecT = Math.max(maxDecT, (VT[i] ** 2 - VT[j] ** 2) / (2 * T.ds));
  }
  console.log(`  AI profile: slowest corner car ${kmh(minC)} km/h, truck ${kmh(minT)} km/h; planned braking car ${(maxDecC / 9.81).toFixed(2)} g, truck ${(maxDecT / 9.81).toFixed(2)} g`);
  check(minT < minC * 0.95 && VT.every((v, i) => v <= VC[i] + 1e-9), 'truck corner speeds below the car everywhere');
  check(maxDecT < maxDecC * 0.5, 'the AI plans gentler braking for trucks: it brakes earlier');
  const W = speedProfile(T, K, 1 - K.WET_MU * 1.12);
  check(W.every((v, i) => v <= VT[i] + 1e-9) && Math.min(...W) < minT * 0.9, 'wet profile: slower corners and earlier braking');
}

// ---------------------------------------------------------------------------------------------
function race(T, kind, n, LAPS, opts = {}) {
  const skills = [0.97, 0.95, 0.93, 0.91, 0.89, 0.87, 0.965, 0.945, 0.925, 0.905, 0.885, 0.865];
  const space = opts.space || 4;
  const cars = Array.from({ length: n }, (_, k) => {
    const i = (T.n - 6 - k * space) % T.n;
    const c = makeCar(T, i, k % 2 ? 3.5 : -3.5, kind);
    Object.assign(c, { drv: { skill: skills[k], lane: 0 }, laps: -1, chk: true, prevS: c.s, lapTimes: [], lapStart: 0,
      grassT: 0, slowT: 0, maxSlowT: 0, maxRoll: 0, name: `${kind}${k}`, finished: false, rec: 0 });
    return c;
  });
  const A = opts.arcade;
  A?.reset(cars);
  if (opts.wet) T.wet = opts.wet;
  let t = 0, nan = null;
  while (t < (opts.tMax || 900) && cars.some((c) => !c.finished)) {
    for (const c of cars) {
      const lane = A ? aiHazardOffset(c, T, A, 0) : 0;
      c.input = aiInput(c, T, { skill: c.finished ? c.drv.skill * 0.75 : c.drv.skill, lane }, cars);
      stepCar(c, c.input, dt, T);
      if (opts.recover && autoRecover(c, T, dt)) c.rec++;
      if (c.onGrass) c.grassT += dt;
      if (!c.finished && Math.abs(c.v) < 2 && t > 1) { c.slowT += dt; c.maxSlowT = Math.max(c.maxSlowT, c.slowT); } else c.slowT = 0;
      if (c.kind === 'truck') c.maxRoll = Math.max(c.maxRoll, Math.abs(c.roll));
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.chk = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.chk) {
        c.laps++; c.chk = false;
        if (c.laps >= 1) c.lapTimes.push(t - c.lapStart);
        c.lapStart = t;
        if (c.laps >= LAPS) c.finished = true;
      }
      c.prevS = c.s;
    }
    collideCars(cars, dt);
    if (A) {
      A.update(dt, cars, t);
      for (const c of cars) if (!c.finished && aiItemDecision(c, cars, T, A)) A.use(c);
      for (const c of cars) if (!c.finished && aiShootDecision(c, cars, A)) A.shoot(c);
    }
    for (const c of cars) {
      c.impact = null;
      if (!nan) for (const k of ['x', 'z', 'h', 'v', 'vy', 'yawRate', 'roll', 'pitch']) if (typeof c[k] === 'number' && !Number.isFinite(c[k])) nan = `${c.name}.${k}`;
    }
    t += dt;
  }
  T.wet = 0;
  cars.best = (c) => (c.lapTimes.length ? Math.min(...c.lapTimes) : Infinity);
  cars.nan = nan;
  return cars;
}

// Best laps of the six-car / six-bike AI races in tests/bikes.mjs (same grid, skills and laps) at commit
// a61fb36, before trucks were added: the truck work must not change them. If car or bike physics is changed
// on purpose, refresh these from the bikes.mjs output.
// Refreshed for tyres (src/tyres.js): tyre wear, flat spots and the AI's occasional over-braking change car
// and bike laps on purpose (by -0.4 to +1.0 s; a61fb36 values were 73.27/82.38, 88.82/102.52, 80.99/88.65,
// 67.49/77.93, 78.01/88.03, 68.37/84.60, 83.08/96.41, 85.20/98.53).
// Refreshed for the driving-feel work (weight transfer, friction ellipse, kerbs, bike lean, AI brake feel): car
// -0.3 to +0.7 s, bike -2.9 to -0.2 s (the tyres values were 73.25/82.30, 88.87/102.58, 80.68/88.81, 67.52/78.05,
// 78.03/88.05, 68.38/84.60, 84.10/96.62, 84.78/98.41).
const REF = {
  'lakeside-park': [73.94, 82.07], 'dune-lights': [89.06, 101.74], 'marina-quay': [79.39, 85.91], 'palm-reef': [67.21, 77.35],
  'maple-ridge': [77.80, 87.52], 'red-gum-downs': [68.33, 84.57], 'rani-bagh': [83.86, 96.09], 'cape-point': [84.49, 97.98],
};

console.log(`\n== Twelve AI trucks, two laps, on each of the ${CIRCUITS.length} circuits (vs six AI cars and six AI bikes)`);
const ratios = [];
let rollMin = Infinity, rollMax = 0;
for (const circ of CIRCUITS) {
  const T = buildTrack(circ.layout, circ);
  const cars = race(T, 'car', 6, 2), bikes = race(T, 'bike', 6, 2);
  const trucks = race(T, 'truck', 12, 2, { space: 8, recover: true });
  const cb = Math.min(...cars.map(cars.best)), bb = Math.min(...bikes.map(bikes.best)), tb = Math.min(...trucks.map(trucks.best));
  const ratio = tb / cb;
  ratios.push(ratio);
  const grass = Math.max(...trucks.map((c) => c.grassT)), dmg = Math.max(...trucks.map((c) => c.damage)), rec = trucks.reduce((a, c) => a + c.rec, 0);
  // body roll follows lateral g: on the low-gravity space circuits it is small by design, so judge it on Earth
  if ((circ.gravity ?? 1) >= 1) for (const c of trucks) { rollMin = Math.min(rollMin, c.maxRoll); rollMax = Math.max(rollMax, c.maxRoll); }
  console.log(`  ${circ.name.padEnd(15)} car ${cb.toFixed(2)} s  bike ${bb.toFixed(2)} s  truck ${tb.toFixed(2)} s (x${ratio.toFixed(2)}, ${((ratio - 1) * 100).toFixed(0)}% slower, avg ${(T.L / tb * 3.6).toFixed(0)} km/h)  grass ${grass.toFixed(1)} s  damage ${dmg.toFixed(2)}  recoveries ${rec}`);
  const ref = REF[circ.id];
  if (ref) check(Math.abs(cb - ref[0]) < 0.006 && Math.abs(bb - ref[1]) < 0.006, `${circ.id}: car and bike best laps unchanged (${ref[0]} / ${ref[1]} s)`);
  check(trucks.every((c) => c.laps >= 2), `${circ.id}: all 12 trucks finished 2 laps`);
  check(trucks.every((c) => c.maxSlowT < 3) && rec === 0, `${circ.id}: no truck stuck, no recoveries`);
  check(grass < 2 && dmg < 0.15, `${circ.id}: clean race (worst grass ${grass.toFixed(1)} s, worst damage ${dmg.toFixed(2)})`);
  check(ratio > 1.25 && ratio < 1.85, `${circ.id}: trucks lap at x${ratio.toFixed(2)} the car time (1.25-1.85)`);
  check(Math.max(...trucks.map(trucks.best)) < tb * 1.15, `${circ.id}: slowest truck's best lap within 15% of the fastest`);
  check(!trucks.nan, `${circ.id}: no NaN`);
}
const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
console.log(`  lap time ratio truck / car: mean x${mean.toFixed(2)}, range x${Math.min(...ratios).toFixed(2)}-x${Math.max(...ratios).toFixed(2)}; racing body roll ${deg(rollMin)}-${deg(rollMax)} deg`);
check(mean > 1.3 && mean < 1.6, `trucks ${((mean - 1) * 100).toFixed(0)}% slower than cars per lap on average (30-60%)`);
check(rollMin > 0.04 && rollMax <= K.ROLL_MAX * 1.26, `every truck rolls visibly in the corners (${deg(rollMin)}-${deg(rollMax)} deg)`);

// ---------------------------------------------------------------------------------------------
console.log('\n== Rain: twelve trucks on a fully wet track (Lakeside Park, 2 laps)');
{
  const circ = CIRCUITS[0];
  const T = buildTrack(circ.layout, circ);
  const dry = race(T, 'truck', 12, 2, { space: 8, recover: true }), wet = race(T, 'truck', 12, 2, { space: 8, recover: true, wet: 1 });
  const bd = Math.min(...dry.map(dry.best)), bw = Math.min(...wet.map(wet.best));
  console.log(`  dry ${bd.toFixed(2)} s, wet ${bw.toFixed(2)} s (+${((bw / bd - 1) * 100).toFixed(1)}%), worst grass ${Math.max(...wet.map((c) => c.grassT)).toFixed(1)} s`);
  check(wet.every((c) => c.laps >= 2) && wet.every((c) => c.rec === 0), 'every truck finished in the wet, none stuck');
  check(bw > bd * 1.04 && bw < bd * 1.25, `wet laps ${((bw / bd - 1) * 100).toFixed(1)}% slower (4-25%)`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Arcade on trucks: items and guns on 5.3 t');
{
  const T = buildTrack();
  const a = makeCar(T, 40, 0, 'truck'); a.v = 40;
  const h0 = a.h;
  spinOut(a, 1);
  const v1 = a.v;
  let maxRot = 0;
  for (let k = 0; k < 3 * 120; k++) { stepCar(a, { throttle: 0, brake: 1, steer: 0 }, dt, T); maxRot = Math.max(maxRot, Math.abs(wrap(a.h - h0))); }
  const car = makeCar(T, 40, 0, 'car'); car.v = 40; spinOut(car, 1);
  console.log(`  missile hit at 40 m/s: truck ${v1.toFixed(1)} m/s right after (car ${car.v.toFixed(1)}), rotates up to ${deg(maxRot)} deg`);
  check(v1 < 25 && v1 > 15, `a missile still costs a truck ~45% of its speed (${v1.toFixed(1)} m/s)`);
  check(maxRot > 0.5, `and swings it round (${deg(maxRot)} deg)`);
  const b = makeCar(T, 40, 0, 'truck'); b.v = 30; hop(b, 1);
  let up = 0; for (let k = 0; k < 120; k++) { stepCar(b, { throttle: 0.5, brake: 0, steer: 0 }, dt, T); up = Math.max(up, b.airY); }
  const cc = makeCar(T, 40, 0, 'car'); cc.v = 30; hop(cc, 1);
  let upc = 0; for (let k = 0; k < 120; k++) { stepCar(cc, { throttle: 0.5, brake: 0, steer: 0 }, dt, T); upc = Math.max(upc, cc.airY); }
  check(up > 0.2 && up < upc * 0.7, `a spike mine lifts a truck less than a car (${up.toFixed(2)} vs ${upc.toFixed(2)} m)`);
  remount(a, T);
  check(a.roll === 0 && Math.abs(a.lat) < T.hw && a.v <= 6, 'reset (remount) puts a truck back on the track, body level');

  const circ = CIRCUITS.find((c) => c.id === 'lakeside-park') || CIRCUITS[0];
  const T2 = buildTrack(circ.layout, circ);
  const noop = () => {};
  const fx = { impact: noop, parts: noop, sparks: { emit: noop }, smoke: { emit: noop } };
  // the Arcade draws on Math.random: seed it so this race is reproducible (ARC_SEED=n to try others)
  const seed0 = +(process.env.ARC_SEED || 7), rnd0 = Math.random;
  let sd = seed0 >>> 0;
  Math.random = () => { sd = (sd + 0x6d2b79f5) >>> 0; let t = sd; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const A = new Arcade(new THREE.Scene(), T2, { spinOut, hop, effects: fx });
  const trucks = race(T2, 'truck', 12, 3, { arcade: A, space: 8, recover: true, tMax: 1200 });
  Math.random = rnd0;
  const hits = Object.values(A.stats.hits).reduce((x, y) => x + y, 0);
  console.log(`  ${circ.name}: 12 trucks, item hits ${hits}, gun hits ${A.stats.gunHits}, shots ${A.stats.shots}, recoveries ${trucks.reduce((x, c) => x + c.rec, 0)}, laps ${trucks.map((c) => c.laps).join(' ')}`);
  const last = Math.max(...trucks.map((c) => c.lapStart));
  check(trucks.every((c) => c.laps >= 3) && last < 650, `every truck finished the Arcade race (last home at ${last.toFixed(0)} s)`);
  check(hits >= 3 && A.stats.gunHits >= 10, `items and guns hit trucks (${hits} item hits, ${A.stats.gunHits} rounds)`);
  const worstSlow = Math.max(...trucks.map((c) => c.maxSlowT));
  check(worstSlow < 6, `no truck stuck in Arcade (longest crawl ${worstSlow.toFixed(1)} s)`);
  check(!trucks.nan, 'no NaN in Arcade');
  A.dispose();
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Keyboard driver: steering only -1/0/+1 (ramped like input.js), throttle and brake on/off');
function keyboardLap(T) {
  const c = makeCar(T, T.n - 6, 0, 'truck');
  const VM = speedProfile(T, c.spec);
  let ramp = 0, t = 0, laps = -1, chk = true, prev = c.s, lapT = 0, grass = 0, worstDh = 0, slow = 0, maxSlow = 0;
  while (t < 300 && laps < 1) {
    const v = Math.max(0, c.v);
    const look = 14 + v * 0.4;
    const j = (c.idx + Math.round(look / T.ds)) % T.n;
    const tx = T.px[j] + T.nx[j] * T.line[j], tz = T.pz[j] + T.nz[j] * T.line[j];
    const err = wrap(Math.atan2(tz - c.z, tx - c.x) - c.h);
    const key = err > 0.03 ? 1 : err < -0.03 ? -1 : 0;
    const rate = key === 0 ? 6 : 3.2;
    ramp += Math.max(-rate * dt, Math.min(rate * dt, key - ramp));
    const k = (c.idx + Math.round((v * 0.6 + 10) / T.ds)) % T.n;
    const want = VM[k] * 0.9;
    stepCar(c, { throttle: v < want - 1 ? 1 : 0, brake: v > want + 2 ? 1 : 0, steer: ramp }, dt, T);
    c.impact = null;
    if (c.onGrass) grass += dt;
    worstDh = Math.max(worstDh, Math.abs(wrap(c.h - T.ang[c.idx])));
    if (Math.abs(c.v) < 2 && t > 2) { slow += dt; maxSlow = Math.max(maxSlow, slow); } else slow = 0;
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) chk = true;
    if (prev > T.L * 0.8 && c.s < T.L * 0.2 && chk) { laps++; chk = false; if (laps === 1) lapT = t; }
    prev = c.s; t += dt;
  }
  return { laps, lapT, grass, worstDh, maxSlow };
}
for (const [name, T] of [['default track', buildTrack()], ...CIRCUITS.map((c) => [c.name, buildTrack(c.layout, c)])]) {
  const r = keyboardLap(T);
  console.log(`  ${name.padEnd(15)} lap ${r.lapT.toFixed(1)} s, grass ${r.grass.toFixed(1)} s, worst heading error ${r.worstDh.toFixed(2)} rad`);
  check(r.laps >= 1 && r.worstDh < 1.0 && r.maxSlow < 2 && r.grass < 3, `${name}: keyboard driver completes a flying lap in a truck`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Mesh (scene graph only, no renderer) and particles');
{
  const m = buildTruckMesh({ main: 0xff6a13, accent: 0x161616, helmet: 0xffd400 });
  const d = m.userData;
  let tris = 0, meshes = 0;
  m.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
  const box = new THREE.Box3().setFromObject(m);
  const size = box.getSize(new THREE.Vector3());
  console.log(`  ${tris.toFixed(0)} triangles in ${meshes} meshes; ${size.x.toFixed(2)} x ${size.z.toFixed(2)} x ${size.y.toFixed(2)} m (L x W x H, mirrors included)`);
  check(tris <= 6000, `truck mesh under the 6,000-triangle cap (${tris.toFixed(0)})`);
  check(meshes <= 40, `static parts baked: ${meshes} meshes`);
  check(size.x > 5.6 && size.x < 6.5 && size.y > 3.0 && size.y < 3.6 && box.min.y > -0.05, 'race-truck proportions, wheels on the road');
  const T = buildTrack();
  const c = makeCar(T, 40, 0, 'truck');
  Object.assign(c, { roll: -0.1, pitch: 0.03, steer: 0.2, input: { brake: 1 } });
  updateTruckMesh(m, c);
  check(Math.abs(d.sprung.rotation.x + 0.1) < 1e-9 && Math.abs(d.sprung.rotation.z - 0.03) < 1e-9, 'body rolls and pitches with c.roll / c.pitch');
  check(d.pose.roll === -0.1 && d.pose.pitch === 0.03 && d.pose.steer === 0.2, 'userData.pose exposes roll, pitch and steer (for replays)');
  check(d.wheels.filter((w) => w.front).every((w) => Math.abs(w.pivot.rotation.y + 0.2) < 1e-9) && d.steeringWheel.rotation.x > 1, 'front wheels and the steering wheel turn');
  check(d.rearLight.emissiveIntensity > 2, 'brake light bar lights up on the brakes');
  // replay path: a state without roll / pitch keeps the pose that was set
  d.pose.roll = 0.05; d.pose.pitch = -0.02;
  updateTruckMesh(m, { x: c.x, z: c.z, h: c.h, steer: 0, wheelRot: 0 });
  check(Math.abs(d.sprung.rotation.x - 0.05) < 1e-9 && Math.abs(d.sprung.rotation.z + 0.02) < 1e-9, 'a replay can drive the body roll through userData.pose');
  // the cab rides its own ~1.2 Hz spring on the chassis: a step in chassis roll shows up ~0.1-0.2 s later
  {
    const q = { x: c.x, z: c.z, h: c.h, steer: 0, wheelRot: 0, roll: 0, pitch: 0, t: 10 };
    updateTruckMesh(m, q);
    q.roll = -0.08;
    let t63 = 0;
    for (let k = 1; k <= 120 && !t63; k++) { q.t = 10 + k / 120; updateTruckMesh(m, q); if (d.sprung.rotation.x < -0.08 * 0.63) t63 = k / 120; }
    console.log(`  cab lag behind a chassis roll step: 63% after ${(t63 * 1000).toFixed(0)} ms`);
    { const before = d.sprung.rotation.x; q.roll = -0.2; updateTruckMesh(m, q); q.roll = -0.08;
      check(d.sprung.rotation.x === before, 'a frame with no physics step (high-refresh display) keeps the cab lag'); }
    check(t63 >= 0.08 && t63 <= 0.3, `cab lags the chassis (${(t63 * 1000).toFixed(0)} ms, 80-300)`);
    for (let k = 0; k < 600; k++) { q.t += 1 / 120; updateTruckMesh(m, q); }
    check(Math.abs(d.sprung.rotation.x + 0.08) < 0.002, 'cab settles on the chassis roll');
    q.kick = { roll: 0.03, pitch: -0.02, head: 0.05 }; q.t += 1 / 120; updateTruckMesh(m, q);
    check(Math.abs(d.sprung.rotation.x + 0.05) < 0.003 && Math.abs(d.sprung.rotation.z + 0.02) < 0.003, 'c.kick adds to the cab roll / pitch');
    q.kick = undefined; q.partsLost = ['mirror', 'deflector']; q.t += 1 / 120; updateTruckMesh(m, q);
    check(Number.isFinite(d.sprung.rotation.x) && d.grime.value > 0.1, 'no c.kick is safe; c.partsLost scuffs the body');
  }
  const eye = truckEye(m);
  check(eye.y > 2.3 && eye.y < 2.9, `cockpit eye in the cab, ${eye.y.toFixed(2)} m up`);
  let bad = false;
  m.updateMatrixWorld(true);
  m.traverse((o) => { if (![...o.matrixWorld.elements].every(Number.isFinite)) bad = true; });
  check(!bad, 'no NaN in the mesh transforms');
  // particles: diesel smoke from the stacks on throttle, water spray from hot brakes
  const smoke = [], spray = [];
  let tyre = 0;
  const fx = { tyre() { tyre++; }, smoke: { emit: (...a) => smoke.push(a) }, spray: { emit: (...a) => spray.push(a) }, level: { rate: 1 } };
  const t2 = makeCar(T, 40, 0, 'truck'); t2.v = 5; t2.input = { throttle: 1, brake: 0 };
  for (let k = 0; k < 240; k++) emitTruckFx(fx, t2);
  check(tyre === 240, 'emitTruckFx also runs the shared tyre effects');
  check(smoke.length > 10 && smoke.every((a) => a[1] > 3), `black smoke from the stack tips on throttle (${smoke.length} puffs)`);
  t2.v = 30; t2.water = 1; t2.input = { throttle: 0, brake: 1 };
  for (let k = 0; k < 120; k++) emitTruckFx(fx, t2);
  check(spray.length > 20, `water spray from the brakes (${spray.length} drops)`);
  check(gearAndRpm(44, 'truck').gear === 10 && gearAndRpm(44, 'truck').rpm < 2700 && gearAndRpm(44).gear === 4, 'truck gearbox: 10 speeds, diesel revs; car gears unchanged');
}

{
  // Low-graphics LOD on 12 trucks: only the NEAR_SHADOWS nearest cast shadows; far trucks keep cab, body and wheels
  const ms = Array.from({ length: 12 }, (_, k) => { const m = buildTruckMesh({ main: 0x2255cc + k, accent: 0xffffff, helmet: 0xffcc00 }); m.position.set(k * 30, 0, 0); return m; });
  const cam = { position: new THREE.Vector3(-5, 3, 0) };
  vehicleLod(ms, cam, 'low');
  const st = lodStats(ms);
  let bodyHidden = false;
  for (const m of ms) { if (!m.userData.sprung.visible || m.userData.wheels.some((w) => !w.pivot.visible)) bodyHidden = true;
    m.userData.body.traverse((o) => { if (o.isMesh && !o.visible && o.geometry.boundingSphere.radius > 1) bodyHidden = true; }); }
  console.log(`  LOD on Low, 12 trucks: ${st.shadows} cast shadows, ${st.far} far, ${st.hidden} small parts hidden`);
  check(st.shadows === LOD.NEAR_SHADOWS && st.far > 0 && !bodyHidden, `LOD handles truck meshes (${LOD.NEAR_SHADOWS} shadow casters, far trucks keep body and wheels)`);   // PERF: NEAR_SHADOWS is 3
  // High/Medium while racing: every part drawn; trucks beyond SHADOW_D cast no shadow (the far cascade cannot show it)
  vehicleLod(ms, cam, 'high');
  const sh = lodStats(ms), nearN = ms.filter((m) => Math.hypot(m.position.x + 5, m.position.z) < LOD.SHADOW_D).length;
  check(sh.hidden === 0 && sh.far === 0 && sh.shadows === nearN && nearN > 0 && nearN < 12, `High: all parts drawn, the ${nearN} trucks within ${LOD.SHADOW_D} m cast shadows`);
  vehicleLod(ms, cam, 'full');
  check(lodStats(ms).hidden === 0 && lodStats(ms).shadows === 12, 'full detail restores every truck part and shadow');
}

{
  // Instant replay records truck body roll / pitch and plays it back into the proxies
  const T = buildTrack();
  const c = makeCar(T, 40, 0, 'truck');
  const rec = new ReplayRecorder(1);
  for (let k = 0; k <= 30; k++) { c.roll = -0.05 * k / 30; c.pitch = 0.02 * k / 30; rec.sample(k / 30, [c], T.L); }
  const px = makeProxies([c]), pb = new ReplayPlayer(rec, T, [c]);
  pb.seek(0.5); pb.apply(px);
  check(Math.abs(px[0].roll + 0.025) < 0.002 && Math.abs(px[0].pitch - 0.01) < 0.002, `replay carries truck roll / pitch (${px[0].roll.toFixed(3)}, ${px[0].pitch.toFixed(3)})`);
}

console.log(fails ? `\n${fails} check(s) failed` : '\nAll truck checks passed');
process.exit(fails ? 1 : 0);
