// Headless checks for the stock-car class (STOCK): spec and performance figures (0-100, ~300 km/h, braking),
// low downforce and much lower corner speeds than the single-seater, the stronger draft, heavier weight
// transfer and a rear that slides, AI races of twelve stock cars on several circuits (every car finishes, none
// stuck, lap times against the single-seater and the race truck), a keyboard-style driver, impacts and parts,
// the V8 four-speed sound model and the mesh (triangles at Low and High, pose, parts, cockpit eye).
// Run: node tests/stock.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars, spinOut, SPECS, P, latLimit } from '../src/physics.js';
import { aiInput, speedProfile, autoRecover } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { IMPACT_CLASS, partOf, breakParts, partEffects } from '../src/impact.js';
import { gearAndRpm, profileFor } from '../src/audio.js';
import { setQuality } from '../src/quality.js';
import { buildStockMesh, updateStockMesh, stockEye } from '../src/stockMesh.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dt = 1 / 120;
const K = SPECS.stock;
const kmh = (v) => (v * 3.6).toFixed(0);

// ---------------------------------------------------------------------------------------------
console.log('== Spec');
check(K.KIND === 'stock' && K.M >= 1500 && K.M <= 1600, `stock car ${K.M} kg`);
check(K.DF < P.DF * 0.25, `little downforce (${K.DF} vs single-seater ${P.DF})`);
check(K.DRAG * K.M > P.DRAG * P.M * 1.4, `much more drag force (${(K.DRAG * K.M).toFixed(2)} vs ${(P.DRAG * P.M).toFixed(2)} N per (m/s)^2)`);
check(K.MU < P.MU && K.TOW_DRAG > P.TOW_DRAG && K.TOW_RANGE > P.TOW_RANGE, 'softer grip, a stronger and longer tow than the single-seater');
check(SPECS.car === P && SPECS.truck.KIND === 'truck' && SPECS.bike.KIND === 'bike', 'other specs untouched');

// ---------------------------------------------------------------------------------------------
console.log('\n== Performance (long straight test track)');
const S = buildTrack([[-1000, 0], [0, 0], [2000, 0], [4000, 0], [6000, 0], [8000, 0], [8500, 500], [8000, 1000],
  [-1000, 1000], [-1500, 500]], { start: [0, 0], runoff: 200 });
function accel(kind) {
  const c = makeCar(S, 0, 0, kind); c.tyreT = 20;
  let t = 0, t100 = 0, t200 = 0, top = 0;
  while (c.s < 7000 && t < 200) { stepCar(c, { throttle: 1, brake: 0, steer: 0 }, dt, S); t += dt; if (!t100 && c.v >= 100 / 3.6) t100 = t; if (!t200 && c.v >= 200 / 3.6) t200 = t; top = Math.max(top, c.v); }
  return { t100, t200, top };
}
function stop(kind, v0) {
  const c = makeCar(S, 100, 0, kind); c.tyreT = 20; c.v = v0;
  const s0 = c.s; let t = 0, loadF = 0;
  while (c.v > 0.05 && t < 20) { stepCar(c, { throttle: 0, brake: 1, steer: 0 }, dt, S); t += dt; loadF = Math.max(loadF, c.loadF || 0); }
  return { d: c.s - s0, g: v0 / t / 9.81, loadF };
}
{
  const a = accel('stock'), ac = accel('car');
  console.log(`  stock car 0-100 ${a.t100.toFixed(2)} s, 0-200 ${a.t200.toFixed(2)} s, top ${kmh(a.top)} km/h (single-seater ${ac.t100.toFixed(2)} s, ${kmh(ac.top)} km/h)`);
  check(a.t100 > 3.0 && a.t100 < 4.5, `0-100 km/h in ${a.t100.toFixed(2)} s (3.0-4.5)`);
  check(a.top * 3.6 > 285 && a.top * 3.6 < 315, `top speed ${kmh(a.top)} km/h on a long straight (285-315)`);
  check(a.t200 > ac.t200 * 1.2, 'slower to 200 km/h than the single-seater');
  const b = stop('stock', 200 / 3.6), bc = stop('car', 200 / 3.6);
  console.log(`  200-0 km/h: stock ${b.d.toFixed(0)} m (${b.g.toFixed(2)} g mean), single-seater ${bc.d.toFixed(0)} m (${bc.g.toFixed(2)} g); peak front load ${(b.loadF * 100).toFixed(0)}% vs ${(bc.loadF * 100).toFixed(0)}%`);
  check(b.g > 1.05 && b.g < 1.5 && b.d > bc.d * 1.3, `brakes ~1.1-1.5 g, much longer stops than the single-seater (${b.d.toFixed(0)} vs ${bc.d.toFixed(0)} m)`);
  const static0 = K.B / K.WB, staticC = P.B / P.WB;
  const perG = (b.loadF - static0) / b.g, perGc = (bc.loadF - staticC) / bc.g;
  check(perG > perGc * 1.1, `heavier weight transfer: ${(perG * 100).toFixed(1)} points of the load to the front per g of braking (single-seater ${(perGc * 100).toFixed(1)})`);
}
{
  // corner speeds: grip-limited lateral acceleration at 30 and 70 m/s
  const r30 = latLimit(30, undefined, K) / latLimit(30, undefined, P), r70 = latLimit(70, undefined, K) / latLimit(70, undefined, P);
  console.log(`  grip vs single-seater: ${(r30 * 100).toFixed(0)}% at 108 km/h, ${(r70 * 100).toFixed(0)}% at 252 km/h`);
  check(r30 < 0.9 && r70 < 0.6, 'much less grip, above all in fast corners (little downforce)');
  // slides more: full throttle out of a slow corner (45 and 72 km/h), the rear's peak slip angle
  const slide = (kind, v0, steer) => {
    const c = makeCar(S, 200, 0, kind); c.tyreT = 20; c.v = v0; let sa = 0;
    for (let k = 0; k < 240; k++) { stepCar(c, { throttle: 1, brake: 0, steer }, dt, S); sa = Math.max(sa, Math.abs(c.slipAngle || 0)); }
    return sa;
  };
  const s12 = slide('stock', 12, 0.7), c12 = slide('car', 12, 0.7), s20 = slide('stock', 20, 1), c20 = slide('car', 20, 1);
  console.log(`  power on out of a corner: rear slip ${s12.toFixed(3)} / ${s20.toFixed(3)} rad at 45 / 72 km/h (single-seater ${c12.toFixed(3)} / ${c20.toFixed(3)})`);
  check(s12 > c12 * 1.2 && s20 > c20 * 1.2, 'the rear steps out on the power more than the single-seater\'s');
  // slipstream
  const tow = (kind) => {
    const a = makeCar(S, 300, 0, kind), b = makeCar(S, 300 + Math.round(20 / S.ds), 0, kind);
    a.h = b.h = S.ang[300];
    collideCars([a, b], dt);
    return a.tow * a.spec.TOW_DRAG;
  };
  const ct = tow('car'), st = tow('stock');
  console.log(`  drag cut 20 m behind: single-seater ${(ct * 100).toFixed(0)}%, stock car ${(st * 100).toFixed(0)}%`);
  check(st > ct * 1.3, 'the stock car draft is stronger');
  // AI profile: slower corners everywhere, gentler planned braking
  const T = buildTrack();
  const VC = speedProfile(T, P), VS = speedProfile(T, K);
  check(Math.min(...VS) < Math.min(...VC) * 0.95 && VS.every((v, i) => v <= VC[i] + 1e-9), `AI profile: corner speeds below the single-seater everywhere (slowest ${kmh(Math.min(...VS))} vs ${kmh(Math.min(...VC))} km/h)`);
}

// ---------------------------------------------------------------------------------------------
function race(T, kind, n, LAPS, space = 6) {
  const skills = [0.97, 0.95, 0.93, 0.91, 0.89, 0.87, 0.965, 0.945, 0.925, 0.905, 0.885, 0.865];
  const cars = Array.from({ length: n }, (_, k) => {
    const c = makeCar(T, (T.n - 6 - k * space) % T.n, k % 2 ? 3.5 : -3.5, kind);
    Object.assign(c, { drv: { skill: skills[k], lane: 0 }, laps: -1, chk: true, prevS: c.s, lapTimes: [], lapStart: 0,
      grassT: 0, slowT: 0, maxSlowT: 0, name: `${kind}${k}`, finished: false, rec: 0, vmax: 0 });
    return c;
  });
  let t = 0, nan = null;
  while (t < 900 && cars.some((c) => !c.finished)) {
    for (const c of cars) {
      c.input = aiInput(c, T, { skill: c.finished ? c.drv.skill * 0.75 : c.drv.skill, lane: 0 }, cars);
      stepCar(c, c.input, dt, T);
      if (autoRecover(c, T, dt)) c.rec++;
      if (c.onGrass) c.grassT += dt;
      c.vmax = Math.max(c.vmax, c.v);
      if (!c.finished && Math.abs(c.v) < 2 && t > 1) { c.slowT += dt; c.maxSlowT = Math.max(c.maxSlowT, c.slowT); } else c.slowT = 0;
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
    for (const c of cars) {
      c.impact = null;
      if (!nan) for (const k of ['x', 'z', 'h', 'v', 'vy', 'yawRate']) if (!Number.isFinite(c[k])) nan = `${c.name}.${k}`;
    }
    t += dt;
  }
  cars.best = (c) => (c.lapTimes.length ? Math.min(...c.lapTimes) : Infinity);
  cars.nan = nan;
  return cars;
}
const RACE_CIRCUITS = ['lakeside-park', 'dune-lights', 'palm-reef', 'maple-ridge', 'rani-bagh', 'nyika-plains', 'cinder-reach'];
console.log(`\n== Twelve AI stock cars, two laps, on ${RACE_CIRCUITS.length} circuits (vs six single-seaters and four race trucks)`);
const ratios = [];
for (const id of RACE_CIRCUITS) {
  const circ = CIRCUITS.find((c) => c.id === id);
  const T = buildTrack(circ.layout, circ);
  const cars = race(T, 'car', 6, 2, 4), trucks = race(T, 'truck', 4, 2, 8), stock = race(T, 'stock', 12, 2);
  const cb = Math.min(...cars.map(cars.best)), tb = Math.min(...trucks.map(trucks.best)), sb = Math.min(...stock.map(stock.best));
  const ratio = sb / cb; ratios.push(ratio);
  const rec = stock.reduce((a, c) => a + c.rec, 0), grass = Math.max(...stock.map((c) => c.grassT)), slow = Math.max(...stock.map((c) => c.maxSlowT));
  const vC = Math.max(...cars.map((c) => c.vmax)), vS = Math.max(...stock.map((c) => c.vmax));
  console.log(`  ${circ.name.padEnd(15)} single-seater ${cb.toFixed(2)} s  stock ${sb.toFixed(2)} s (x${ratio.toFixed(2)})  truck ${tb.toFixed(2)} s  top ${kmh(vS)} vs ${kmh(vC)} km/h  grass ${grass.toFixed(1)} s  recoveries ${rec}`);
  check(stock.every((c) => c.laps >= 2), `${id}: all 12 stock cars finished 2 laps`);
  check(slow < 3 && rec <= 1, `${id}: no stock car stuck (longest crawl ${slow.toFixed(1)} s, ${rec} recoveries)`);
  check(ratio > 1.1 && ratio < 1.45 && sb < tb, `${id}: stock cars lap at x${ratio.toFixed(2)} the single-seater (1.1-1.45) and beat the trucks`);
  check(Math.max(...stock.map(stock.best)) < sb * 1.12, `${id}: slowest stock car's best lap within 12% of the fastest`);
  check(!stock.nan, `${id}: no NaN`);
}
const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
console.log(`  lap time ratio stock / single-seater: mean x${mean.toFixed(2)}`);
check(mean > 1.12 && mean < 1.35, `stock cars ${((mean - 1) * 100).toFixed(0)}% slower per lap on average (12-35%): the corners, not the straights`);

// ---------------------------------------------------------------------------------------------
console.log('\n== Keyboard driver: steering only -1/0/+1 (ramped like input.js), throttle and brake on/off');
function keyboardLap(T) {
  const c = makeCar(T, T.n - 6, 0, 'stock');
  const VM = speedProfile(T, c.spec);
  let ramp = 0, t = 0, laps = -1, chk = true, prev = c.s, lapT = 0, grass = 0, worstDh = 0, slow = 0, maxSlow = 0;
  while (t < 300 && laps < 1) {
    const v = Math.max(0, c.v);
    const j = (c.idx + Math.round((14 + v * 0.4) / T.ds)) % T.n;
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
for (const [name, T] of [['default track', buildTrack()], ...CIRCUITS.filter((c) => (c.gravity ?? 1) >= 1).map((c) => [c.name, buildTrack(c.layout, c)])]) {
  const r = keyboardLap(T);
  console.log(`  ${name.padEnd(15)} lap ${r.lapT.toFixed(1)} s, grass ${r.grass.toFixed(1)} s, worst heading error ${r.worstDh.toFixed(2)} rad`);
  check(r.laps >= 1 && r.worstDh < 1.0 && r.maxSlow < 2 && r.grass < 3, `${name}: keyboard driver completes a flying lap in a stock car`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Impacts, parts, Arcade hits, sound model');
{
  check(!!IMPACT_CLASS.stock && IMPACT_CLASS.stock.e <= 0.25, 'stock impact class: rubs more than it bounces');
  check(partOf('stock', 2.4, 0.2, -1, 0) === 'nose' && partOf('stock', 0, 0.95, 0, -1) === 'sideR' && partOf('stock', -2.4, 0, 1, 0) === 'rear', 'nose, door panel and rear hits are told apart');
  const c = makeCar(S, 100, 0, 'stock');
  breakParts(c, IMPACT_CLASS.stock, 'nose', 20); breakParts(c, IMPACT_CLASS.stock, 'rear', 20); breakParts(c, IMPACT_CLASS.stock, 'sideL', 15);
  check(c.partsLost.bumper && c.partsLost.rearWing && c.partsLost.panelL && !c.partsLost.frontWing, 'hard hits take off the bumper cover, the spoiler and a door panel (no front wing on a stock car)');
  const fx = partEffects(c);
  check(fx.rear > 0 && fx.rear < 0.08 && fx.drag > 0, `a lost spoiler costs a little rear grip (${fx.rear.toFixed(2)})`);
  const a = makeCar(S, 40, 0, 'stock'); a.v = 40; spinOut(a, 1);
  check(a.v > 15 && a.v < 22, `a missile costs a stock car ~half its speed (${a.v.toFixed(1)} m/s)`);
  const p = profileFor('stock');
  check(p.kind === 'stock' && p.cyl === 8 && !p.even && p.gears.length === 5, 'sound: cross-plane V8 (uneven firing), four gears');
  check(gearAndRpm(80, 'stock').gear === 4 && gearAndRpm(20, 'stock').gear === 1 && gearAndRpm(80, 'stock').rpm < 9300, 'HUD gearbox: four speeds, 9,200 rpm');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Mesh (scene graph only, no renderer)');
const livery = { main: 0x1d3f9a, accent: 0xffc72c, helmet: 0xffc72c, number: 19 };
const count = (m) => { let tris = 0, meshes = 0; m.traverse((o) => { if (o.isMesh && o.visible) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } }); return { tris, meshes }; };
const tri = {};
for (const q of ['low', 'high']) {
  setQuality(q);
  const m = buildStockMesh(livery), n = count(m);
  tri[q] = n.tris;
  const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
  console.log(`  ${q}: ${n.tris.toFixed(0)} triangles in ${n.meshes} meshes; ${size.x.toFixed(2)} x ${size.z.toFixed(2)} x ${size.y.toFixed(2)} m (L x W x H)`);
  check(n.meshes <= 40, `${q}: static parts baked (${n.meshes} meshes)`);
  check(size.x > 5.1 && size.x < 5.6 && size.z > 1.9 && size.z < 2.1 && size.y > 1.2 && size.y < 1.4 && box.min.y > -0.01, `${q}: stock-car proportions, wheels on the road`);
}
check(tri.low <= 6500, `Low mesh is cheap: ${tri.low.toFixed(0)} triangles (<= 6,500; the single-seater is ~13,400)`);
check(tri.high <= 14000 && tri.high > tri.low * 1.5, `High mesh: ${tri.high.toFixed(0)} triangles (<= 14,000), more detail than Low`);
setQuality('medium');
{
  const m = buildStockMesh(livery), d = m.userData;
  check(d.kind === 'stock' && d.wheels.length === 4 && d.number === 19, 'userData: kind, four wheels, the livery number');
  const T = buildTrack();
  const c = makeCar(T, 40, 0, 'stock');
  Object.assign(c, { steer: 0.2, input: { brake: 1 }, t: 1 });
  updateStockMesh(m, c);
  check(d.wheels.filter((w) => w.front).every((w) => Math.abs(w.pivot.rotation.y + 0.2) < 1e-9) && d.steeringWheel.rotation.x > 1, 'front wheels and the steering wheel turn');
  check(d.rearLight.emissiveIntensity > 2, 'brake lights on the brakes');
  // the body rolls out of a corner on its springs
  let roll = 0;
  for (let k = 1; k <= 120; k++) { c.t = 1 + k / 120; c.v = 30; c.ay = 13; updateStockMesh(m, c); roll = Math.min(roll, d.sprung.rotation.x); }
  console.log(`  body roll at 1.3 g: ${(-roll * 180 / Math.PI).toFixed(1)} deg`);
  check(roll < -0.025 && roll > -0.07, 'the body leans out of the corner (1.5-4 deg)');
  c.partsLost = { rearWing: true, bumper: true }; updateStockMesh(m, c);
  check(!d.parts.spoiler.visible && !d.parts.splitter.visible && d.dmgZ.x >= 0.8, 'a lost spoiler and bumper show: spoiler gone, splitter gone, nose crumpled');
  c.partsLost = {}; c.damage = 0; updateStockMesh(m, c);
  check(d.parts.spoiler.visible && d.parts.splitter.visible, 'a repair puts them back');
  c.wheelDamage = [0.8, 0, 0, 0]; updateStockMesh(m, c);
  check(Math.abs(d.wheels[0].pivot.rotation.x) > 0.1, 'a bent corner cambers its wheel');
  const eye = stockEye(m);
  check(eye.y > 1.0 && eye.y < 1.2, `cockpit eye in the driver's seat, ${eye.y.toFixed(2)} m up`);
  // replay proxy (no clock, no input) is safe
  updateStockMesh(m, { x: 1, z: 2, h: 0.3, steer: 0, wheelRot: 0, replay: true });
  let bad = false;
  m.updateMatrixWorld(true);
  m.traverse((o) => { if (![...o.matrixWorld.elements].every(Number.isFinite)) bad = true; });
  check(!bad, 'no NaN in the mesh transforms');
}

console.log(fails ? `\n${fails} FAILED` : '\nall stock-car checks passed');
process.exit(fails ? 1 : 0);
