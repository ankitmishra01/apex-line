// Headless checks for the superbike class: performance figures, lean / wheelie / stoppie / tuck ranges,
// crashes and remounts, 12-bike AI races on every circuit (compared with the cars), a mixed car + bike
// race, an Arcade race on bikes, and a keyboard-style rider. Run: node tests/bikes.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars, spinOut, hop, remount, SPECS, P } from '../src/physics.js';
import { aiInput, speedProfile } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { GRID_SLOTS, gridSlot } from '../src/grid.js';
import { Arcade, aiItemDecision, aiHazardOffset } from '../src/items.js';
import { buildBikeMesh, updateBikeMesh, emitBikeFx } from '../src/bikeMesh.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dt = 1 / 120;
const B = SPECS.bike;
const deg = (r) => (r * 180 / Math.PI).toFixed(0);

check(SPECS.car === P, 'SPECS.car is the car spec P');
check(B.M > 200 && B.M < 280 && B.WB > 1.3 && B.WB < 1.5, `bike ${B.M} kg, wheelbase ${B.WB} m`);
check(2 * B.COLL_R <= 1.0, `bike collision width ${(2 * B.COLL_R).toFixed(2)} m`);

// ---------------------------------------------------------------------------------------------
console.log('\n== Performance (long straight test track)');
const S = buildTrack([[-1000, 0], [0, 0], [2000, 0], [4000, 0], [6000, 0], [8000, 0], [8500, 500], [8000, 1000],
  [-1000, 1000], [-1500, 500]], { start: [0, 0], runoff: 200 });
{
  const c = makeCar(S, 0, 0, 'bike'); c.tyreT = 20;
  check(c.kind === 'bike' && c.spec === B, 'makeCar(..., "bike") sets kind and spec');
  let t = 0, t100 = 0, top = 0, wh = 0, whAt100 = 0, tuck = 0;
  while (c.s < 3400 && t < 120) {
    stepCar(c, { throttle: 1, brake: 0, steer: 0 }, dt, S);
    t += dt;
    if (!t100 && c.v >= 100 / 3.6) { t100 = t; whAt100 = c.wheelie; }
    top = Math.max(top, c.v); wh = Math.max(wh, c.wheelie); if (c.v > 70) tuck = Math.max(tuck, c.tuck);
  }
  console.log(`  0-100 km/h ${t100.toFixed(2)} s, top ${(top * 3.6).toFixed(0)} km/h, peak wheelie ${wh.toFixed(2)}, tuck ${tuck.toFixed(2)}`);
  check(t100 > 2.5 && t100 < 3.6, `0-100 km/h in ${t100.toFixed(2)} s (2.5-3.6)`);
  check(top * 3.6 > 285 && top * 3.6 < 315, `top speed ${(top * 3.6).toFixed(0)} km/h (285-315)`);
  check(wh > 0.6 && wh <= 1, `full-throttle launch lifts the front (wheelie ${wh.toFixed(2)})`);
  check(c.wheelie < 0.02, `no wheelie at ${(c.v * 3.6).toFixed(0)} km/h (${c.wheelie.toFixed(3)})`);
  check(tuck > 0.8 && tuck <= 1, `rider tucks on the straight (${tuck.toFixed(2)})`);
  // Hard braking from top speed: about 1.2-1.4 g, and the rear lifts (stoppie).
  const v0 = c.v; let st = 0, tb = 0;
  while (c.v > 20) { stepCar(c, { throttle: 0, brake: 1, steer: 0 }, dt, S); tb += dt; st = Math.max(st, c.stoppie); }
  const g = (v0 - c.v) / tb / 9.81;
  console.log(`  braking ${(v0 * 3.6).toFixed(0)}-${(c.v * 3.6).toFixed(0)} km/h: ${g.toFixed(2)} g mean, peak stoppie ${st.toFixed(2)}`);
  check(g > 1.15 && g < 1.5, `mean braking ${g.toFixed(2)} g (1.15-1.5, drag included)`);
  check(st > 0.6 && st <= 1, `hard braking lifts the rear (stoppie ${st.toFixed(2)})`);
  for (let k = 0; k < 240; k++) stepCar(c, { throttle: 0.4, brake: 0, steer: 0 }, dt, S);
  check(c.stoppie < 0.02 && c.wheelie < 0.02 && Math.abs(c.lean) < 0.02, 'cruising straight: no wheelie, stoppie or lean');
}
{
  // Steady circle at the grip limit: lean = atan(ay / g), never past 60 degrees; turning right leans right.
  const c = makeCar(S, 200, 0, 'bike'); c.tyreT = 20; c.v = 30;
  let maxLean = 0, minLean = 0, ayMax = 0;
  for (let k = 0; k < 4 * 120; k++) {
    stepCar(c, { throttle: 0.6, brake: 0, steer: 1 }, dt, S);
    maxLean = Math.max(maxLean, c.lean); minLean = Math.min(minLean, c.lean); ayMax = Math.max(ayMax, Math.abs(c.ay));
  }
  console.log(`  full lock right at 30 m/s: lean ${deg(maxLean)} deg, peak lateral ${(ayMax / 9.81).toFixed(2)} g`);
  check(maxLean > 0.6 && maxLean <= B.LEAN_MAX + 1e-9 && minLean > -0.05, `turning right leans right, ${deg(maxLean)} deg <= 60`);
  check(ayMax / 9.81 > 1.25 && ayMax / 9.81 < 1.65, `peak lateral ${(ayMax / 9.81).toFixed(2)} g (1.3-1.5 target)`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Crash and remount');
const T0 = buildTrack();
function wallRun(v0, ang) {
  const i = 40;
  const c = makeCar(T0, i, 0, 'bike'); c.tyreT = 20;
  c.h = T0.ang[i] + ang; c.v = v0;
  const lat0 = T0.wall - 3 - 1.2 * Math.sin(ang);
  c.x = T0.px[i] + T0.nx[i] * lat0; c.z = T0.pz[i] + T0.nz[i] * lat0;
  return c;
}
{
  const c = wallRun(30, Math.PI / 2);
  let fellAt = -1, upAt = -1, maxSep = 0, t = 0, inpWhileDown = null, hitStrength = 0, slid = 0, x0 = 0, z0 = 0;
  while (t < 8) {
    const inp = aiInput(c, T0, { skill: 0.95, lane: 0 }, [c]);
    if (c.fallen > 0 && !inpWhileDown) inpWhileDown = inp;
    stepCar(c, inp, dt, T0);
    t += dt;
    if (c.impact) { hitStrength = Math.max(hitStrength, c.impact.strength); c.impact = null; }
    if (fellAt < 0 && c.fallen > 0) { fellAt = t; x0 = c.x; z0 = c.z; }
    if (c.fallen > 0 && c.rider) { maxSep = Math.max(maxSep, Math.hypot(c.rider.x - c.x, c.rider.z - c.z)); slid = Math.hypot(c.x - x0, c.z - z0); }
    if (fellAt >= 0 && upAt < 0 && !(c.fallen > 0)) {
      upAt = t;
      const dh = Math.abs(wrap(c.h - T0.ang[c.idx]));
      console.log(`  remounted ${(upAt - fellAt).toFixed(2)} s after the crash at lat ${c.lat.toFixed(1)}, heading error ${dh.toFixed(3)}, ${c.v.toFixed(1)} m/s`);
      check(Math.abs(c.lat) < T0.hw && dh < 0.05 && c.v <= B.REMOUNT_V + 1e-9, 'remounts on the track, facing forward, at low speed');
    }
  }
  console.log(`  30 m/s into the wall: impact strength ${hitStrength.toFixed(2)}, fell at ${fellAt.toFixed(2)} s, bike slid ${slid.toFixed(1)} m, rider thrown up to ${maxSep.toFixed(1)} m from the bike`);
  check(fellAt >= 0 && fellAt < 0.5, 'a 30 m/s wall hit throws the rider off');
  check(c.crashes === 1, `one crash counted (${c.crashes})`);
  check(upAt > 0 && Math.abs(upAt - fellAt - B.FALL_T) < 0.05, `rider remounts after ${B.FALL_T} s`);
  check(maxSep > 0.5, `rider separated from the bike (${maxSep.toFixed(1)} m)`);
  check(inpWhileDown && !inpWhileDown.throttle && !inpWhileDown.brake && !inpWhileDown.steer, 'AI gives no input while fallen');
  check(c.v > 25 && c.fallen === 0, `back up to speed after the remount (${c.v.toFixed(1)} m/s at t=8 s)`);
}
{
  const c = wallRun(10, 0.5);
  for (let k = 0; k < 240; k++) { stepCar(c, { throttle: 0, brake: 0, steer: 0 }, dt, T0); c.impact = null; }
  check(c.crashes === 0, '10 m/s barrier scrape does not crash the bike');
  const d = makeCar(T0, 40, 0, 'bike'); d.v = 40; spinOut(d, 0.9);
  check(d.fallen > 0, 'Arcade spinOut(0.9) on a bike throws the rider off');
  const e = makeCar(T0, 40, 0, 'bike'); e.v = 40; spinOut(e, 0.5);
  check(!(e.fallen > 0) && e.v < 40, 'spinOut(0.5) only wobbles and slows it');
  const f = makeCar(T0, 40, 0, 'bike'); f.v = 40; spinOut(f, 1);
  for (let k = 0; k < 60; k++) stepCar(f, { throttle: 0, brake: 0, steer: 0 }, dt, T0);
  remount(f, T0);
  check(f.fallen === 0 && !f.rider && Math.abs(f.lat) < T0.hw, 'remount() (manual reset) puts the rider back on the track');
  const g = makeCar(T0, 40, 0, 'bike'); g.v = 40; hop(g, 1);
  let up = 0; for (let k = 0; k < 120; k++) { stepCar(g, { throttle: 0.5, brake: 0, steer: 0 }, dt, T0); up = Math.max(up, g.airY); }
  check(up > 0.5 && !(g.fallen > 0), `hop() lifts a bike (${up.toFixed(2)} m) without crashing it`);
}
{
  // Car into the back of a bike at 20 m/s closing speed: the bike goes down, the car hardly notices.
  const i = 40;
  const bk = makeCar(T0, i, 0, 'bike'); bk.v = 20;
  const car = makeCar(T0, (i - 4 + T0.n) % T0.n, 0, 'car'); car.v = 40; car.h = T0.ang[i];
  for (let k = 0; k < 120 && !(bk.fallen > 0); k++) {
    stepCar(bk, { throttle: 0.3, brake: 0, steer: 0 }, dt, T0); stepCar(car, { throttle: 0.3, brake: 0, steer: 0 }, dt, T0);
    collideCars([car, bk], dt);
  }
  check(bk.fallen > 0 && car.v > 25, `car rear-ending a bike at ~20 m/s closing crashes the bike (car keeps ${car.v.toFixed(1)} m/s)`);
}

// ---------------------------------------------------------------------------------------------
function race(T, kinds, LAPS, opts = {}) {
  const skills = Array.from({ length: GRID_SLOTS }, (_, k) => +(0.97 - 0.01 * k).toFixed(2));   // full 12-car grid
  const cars = kinds.map((kind, k) => {
    const g = gridSlot(T, k);
    const c = makeCar(T, g.i, g.lat, kind);
    Object.assign(c, { drv: { skill: skills[k], lane: 0 }, laps: -1, chk: true, prevS: c.s, lapTimes: [], lapStart: 0,
      grassT: 0, slowT: 0, maxSlowT: 0, maxLean: 0, maxWheelie: 0, maxStoppie: 0, name: `${kind}${k}`, finished: false });
    return c;
  });
  const A = opts.arcade;
  A?.reset(cars);
  let t = 0, nan = null;
  while (t < (opts.tMax || 600) && cars.some((c) => !c.finished)) {
    for (const c of cars) {
      const lane = A ? aiHazardOffset(c, T, A, 0) : 0;
      stepCar(c, aiInput(c, T, { skill: c.finished ? c.drv.skill * 0.75 : c.drv.skill, lane }, cars), dt, T);
      if (c.onGrass && !(c.fallen > 0)) c.grassT += dt;
      if (!c.finished && Math.abs(c.v) < 2 && t > 1 && !(c.fallen > 0)) { c.slowT += dt; c.maxSlowT = Math.max(c.maxSlowT, c.slowT); } else c.slowT = 0;
      if (c.kind === 'bike' && !(c.fallen > 0)) {
        c.maxLean = Math.max(c.maxLean, Math.abs(c.lean)); c.maxWheelie = Math.max(c.maxWheelie, c.wheelie); c.maxStoppie = Math.max(c.maxStoppie, c.stoppie);
      }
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
    if (A) { A.update(dt, cars, t); for (const c of cars) if (!c.finished && aiItemDecision(c, cars, T, A)) A.use(c); }
    for (const c of cars) {
      c.impact = null;
      if (!nan) for (const k of ['x', 'z', 'h', 'v', 'vy', 'yawRate', 'lean']) if (typeof c[k] === 'number' && !Number.isFinite(c[k])) nan = `${c.name}.${k}`;
    }
    t += dt;
  }
  cars.best = (c) => (c.lapTimes.length ? Math.min(...c.lapTimes) : Infinity);
  cars.nan = nan;
  return cars;
}

console.log(`\n== ${GRID_SLOTS} AI bikes, two laps, on each of the ${CIRCUITS.length} circuits (vs ${GRID_SLOTS} AI cars)`);
const gaps = [];
let leanMax = 0, leanMin = Infinity, whMax = 0, stMax = 0;
for (const circ of CIRCUITS) {
  const T = buildTrack(circ.layout, circ);
  const cars = race(T, Array(GRID_SLOTS).fill('car'), 2);
  const bikes = race(T, Array(GRID_SLOTS).fill('bike'), 2);
  const cb = Math.min(...cars.map(cars.best)), bb = Math.min(...bikes.map(bikes.best));
  const gap = bb / cb - 1;
  gaps.push(gap);
  const grass = Math.max(...bikes.map((c) => c.grassT)), crashes = bikes.reduce((a, c) => a + c.crashes, 0);
  for (const b of bikes) { leanMax = Math.max(leanMax, b.maxLean); leanMin = Math.min(leanMin, b.maxLean); whMax = Math.max(whMax, b.maxWheelie); stMax = Math.max(stMax, b.maxStoppie); }
  console.log(`  ${circ.name.padEnd(15)} car best ${cb.toFixed(2)} s  bike best ${bb.toFixed(2)} s (${(gap * 100).toFixed(1)}% slower, avg ${(T.L / bb * 3.6).toFixed(0)} km/h)  worst grass ${grass.toFixed(1)} s  crashes ${crashes}  max lean ${deg(Math.max(...bikes.map((b) => b.maxLean)))} deg`);
  check(bikes.every((b) => b.laps >= 2), `${circ.id}: all ${GRID_SLOTS} bikes finished 2 laps`);
  check(grass < 2, `${circ.id}: bikes stay on the asphalt (worst grass ${grass.toFixed(1)} s)`);
  check(bikes.every((b) => b.maxSlowT < 4), `${circ.id}: no bike stuck`);
  check(crashes <= 1, `${circ.id}: ${crashes} crash(es) in a clean AI race`);
  check(gap > 0.03 && gap < 0.25, `${circ.id}: bikes ${(gap * 100).toFixed(1)}% slower than cars per lap (3-25%)`);
  const worst = Math.max(...bikes.map(bikes.best));
  check(worst < bb * 1.25, `${circ.id}: slowest bike's best lap within 25% of the fastest`);
  check(!bikes.nan, `${circ.id}: no NaN`);
}
const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
console.log(`  mean gap ${(mean * 100).toFixed(1)}%, lean ${deg(leanMin)}-${deg(leanMax)} deg, peak wheelie ${whMax.toFixed(2)}, peak stoppie ${stMax.toFixed(2)}`);
check(mean > 0.05 && mean < 0.2, `bikes ${(mean * 100).toFixed(1)}% slower than cars on average (5-20%)`);
check(leanMax <= B.LEAN_MAX + 1e-9 && leanMin > 0.6, `racing lean between ${deg(leanMin)} and ${deg(leanMax)} deg (<= 60)`);
check(whMax > 0.5 && whMax <= 1 && stMax > 0.3 && stMax <= 1, 'wheelies at the start, stoppies into hairpins, both within 0..1');

// ---------------------------------------------------------------------------------------------
console.log('\n== Mixed race: 6 cars and 6 bikes, default track, 3 laps');
{
  const kinds = Array.from({ length: GRID_SLOTS }, (_, k) => (k % 2 ? 'bike' : 'car'));
  const all = race(T0, kinds, 3);
  for (const c of all) console.log(`  ${c.name.padEnd(6)} laps ${c.laps}, best ${all.best(c).toFixed(2)} s, crashes ${c.crashes ?? '-'}, damage ${c.damage.toFixed(2)}, grass ${c.grassT.toFixed(1)} s`);
  check(all.every((c) => c.laps >= 3), 'every car and bike finished');
  check(all.every((c) => c.maxSlowT < 4), 'nobody stuck');
  check(!all.nan, 'no NaN');
  const cb = Math.min(...all.filter((c) => c.kind === 'car').map(all.best)), bb = Math.min(...all.filter((c) => c.kind === 'bike').map(all.best));
  check(bb > cb, `cars lap faster than bikes in the same race (${cb.toFixed(1)} vs ${bb.toFixed(1)} s)`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Arcade race on bikes (items, hazards, crashes)');
{
  const circ = CIRCUITS.find((c) => c.id === 'lakeside-park') || CIRCUITS[0];
  const T = buildTrack(circ.layout, circ);
  const noop = () => {};
  const fx = { impact: noop, parts: noop, sparks: { emit: noop }, smoke: { emit: noop } };
  const A = new Arcade(new THREE.Scene(), T, { spinOut, hop, effects: fx });
  const bikes = race(T, Array(GRID_SLOTS).fill('bike'), 3, { arcade: A, tMax: 900 });
  const crashes = bikes.reduce((a, c) => a + c.crashes, 0);
  const hits = Object.values(A.stats.hits).reduce((a, b) => a + b, 0);
  console.log(`  ${circ.name}: item hits ${hits}, crashes ${crashes}, laps ${bikes.map((b) => b.laps).join(' ')}`);
  check(bikes.every((b) => b.laps >= 3), 'every bike finished the Arcade race');
  check(bikes.every((b) => b.maxSlowT < 6), 'no bike stuck in Arcade');
  check(hits >= 3 && crashes >= 1, `items knock riders off (${crashes} crashes from ${hits} hits)`);
  check(!bikes.nan, 'no NaN in Arcade');
  A.dispose();
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Keyboard rider: steering only -1/0/+1 (ramped like input.js), throttle and brake on/off');
function keyboardLap(T) {
  const c = makeCar(T, T.n - 6, 0, 'bike');
  const VM = speedProfile(T, c.spec);
  let ramp = 0, t = 0, laps = -1, chk = true, prev = c.s, lapT = 0, grass = 0, worstDh = 0, slow = 0, maxSlow = 0, hits = 0;
  while (t < 240 && laps < 1) {
    const v = Math.max(0, c.v);
    const look = 10 + v * 0.3;
    const j = (c.idx + Math.round(look / T.ds)) % T.n;
    const tx = T.px[j] + T.nx[j] * T.line[j], tz = T.pz[j] + T.nz[j] * T.line[j];
    const err = wrap(Math.atan2(tz - c.z, tx - c.x) - c.h);
    const key = err > 0.03 ? 1 : err < -0.03 ? -1 : 0;
    const rate = key === 0 ? 6 : 3.2;
    ramp += Math.max(-rate * dt, Math.min(rate * dt, key - ramp));
    const k = (c.idx + Math.round((v * 0.45 + 8) / T.ds)) % T.n;
    const want = VM[k] * 0.9;
    stepCar(c, { throttle: v < want - 1 ? 1 : 0, brake: v > want + 2 ? 1 : 0, steer: ramp }, dt, T);
    if (c.impact) { hits++; c.impact = null; }
    if (c.onGrass) grass += dt;
    worstDh = Math.max(worstDh, Math.abs(wrap(c.h - T.ang[c.idx])));
    if (Math.abs(c.v) < 2 && t > 2) { slow += dt; maxSlow = Math.max(maxSlow, slow); } else slow = 0;
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) chk = true;
    if (prev > T.L * 0.8 && c.s < T.L * 0.2 && chk) { laps++; chk = false; if (laps === 1) lapT = t; }
    prev = c.s; t += dt;
  }
  return { laps, lapT, grass, worstDh, maxSlow, hits, crashes: c.crashes };
}
for (const [name, T] of [['default track', T0], ...CIRCUITS.map((c) => [c.name, buildTrack(c.layout, c)])]) {
  const r = keyboardLap(T);
  console.log(`  ${name.padEnd(15)} lap ${r.lapT.toFixed(1)} s, grass ${r.grass.toFixed(1)} s, wall hits ${r.hits}, crashes ${r.crashes}, worst heading error ${r.worstDh.toFixed(2)} rad`);
  check(r.laps >= 1 && r.crashes === 0 && r.worstDh < 1.0 && r.maxSlow < 2 && r.grass < 3,
    `${name}: keyboard rider completes a flying lap without falling`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Mesh (scene graph only, no renderer)');
{
  const m = buildBikeMesh({ main: 0xff6a13, accent: 0x161616, helmet: 0xffd400 });
  const d = m.userData;
  let tris = 0;
  m.traverse((o) => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  console.log(`  ${tris.toFixed(0)} triangles`);
  check(tris < 6000, `low-poly bike + rider (${tris.toFixed(0)} triangles)`);
  const c = makeCar(T0, 40, 0, 'bike');
  updateBikeMesh(m, c);
  const h0 = d.camHeight;
  Object.assign(c, { tuck: 1 }); updateBikeMesh(m, c);
  check(h0 > 1.15 && h0 < 1.45 && d.camHeight < h0 - 0.1 && d.camHeight > 0.9, `eye height ${h0.toFixed(2)} m sitting up, ${d.camHeight.toFixed(2)} m tucked`);
  Object.assign(c, { tuck: 0, lean: 0.9, steer: 0.05 }); updateBikeMesh(m, c);
  check(Math.abs(d.roll.rotation.x - 0.9) < 1e-9 && d.camLean > 0.9 && d.eyeValid, `rolls with the lean, camera lean ${d.camLean.toFixed(2)} rad`);
  const lk = d.legs[1].lo.position.z, rk = d.legs[0].lo.position.z;
  check(lk > 0.3 && Math.abs(rk) < 0.3, 'inside knee out when leaning right');
  Object.assign(c, { lean: 0, wheelie: 1 }); updateBikeMesh(m, c);
  check(d.wheelieP.rotation.z > 0.3, 'front lifts for a wheelie');
  Object.assign(c, { wheelie: 0, stoppie: 1 }); updateBikeMesh(m, c);
  check(d.stoppieP.rotation.z < -0.1, 'rear lifts for a stoppie');
  // fallen: rider off and tumbling, bike on its side
  c.v = 30; spinOut(c, 1);
  const fx = { n: 0, sparks: { emit() { fx.n++; } }, smoke: { emit() {} } };
  for (let k = 0; k < 60; k++) { stepCar(c, { throttle: 0, brake: 0, steer: 0 }, dt, T0); emitBikeFx(fx, c); }
  updateBikeMesh(m, c);
  check(!d.rider.visible && d.thrown.visible && Math.abs(d.roll.rotation.x) > 1.2 && d.thrown.position.length() > 0.5,
    'fallen: rider thrown clear, bike lying on its side');
  check(fx.n > 20, `sliding bike throws sparks (${fx.n})`);
  let bad = false;
  m.updateMatrixWorld(true);
  m.traverse((o) => { if (![...o.matrixWorld.elements].every(Number.isFinite)) bad = true; });
  check(!bad, 'no NaN in the mesh transforms');
}

console.log(fails ? `\n${fails} check(s) failed` : '\nAll bike checks passed');
process.exit(fails ? 1 : 0);
