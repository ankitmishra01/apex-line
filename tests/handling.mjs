// Headless handling checks: weight transfer, combined slip and trail braking, lift-off and power understeer, for the
// single-seater, the superbike and the race truck. A wide circular test track, so nothing hits a wall.
// Run: node tests/handling.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, SPECS } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const R = 400, lay = [];
for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2; lay.push([Math.cos(a) * R, Math.sin(a) * R]); }
export const TEST_T = buildTrack(lay, { width: 120, runoff: 30, start: [R, 0] });
const T = TEST_T;
const DT = 1 / 120;

// settle in a steady corner on part throttle for 1 s, then apply `after` for the rest; returns stats after the switch
function corner(kind, v0, after, { secs = 1.8, steer = 0.25, wet = 0 } = {}) {
  T.wet = wet;
  const c = makeCar(T, 0, 0, kind); c.v = v0; c.tyreT = 100;
  let maxSa = 0, yaw = 0, loadMin = 1, loadMax = 0, load20 = null;
  for (let t = 0; t < secs; t += DT) {
    const inp = t < 1 ? { throttle: 0.35, brake: 0, steer } : { steer, ...after };
    stepCar(c, inp, DT, T);
    if (t >= 1) {
      maxSa = Math.max(maxSa, Math.abs(c.slipAngle)); yaw = Math.abs(c.yawRate);
      loadMin = Math.min(loadMin, c.loadF); loadMax = Math.max(loadMax, c.loadF);
      if (load20 === null && t >= 1.02) load20 = c.loadF;
    }
  }
  T.wet = 0;
  return { c, maxSa, yaw, loadMin, loadMax, load20 };
}

for (const kind of ['car', 'bike', 'truck']) {
  const S = SPECS[kind], v0 = kind === 'truck' ? 30 : 45, stat = S.B / S.WB;
  console.log(`\n== ${kind}`);
  const hold = corner(kind, v0, { throttle: 0.35, brake: 0 });
  const coast = corner(kind, v0, { throttle: 0, brake: 0 });
  const trail = corner(kind, v0, { throttle: 0, brake: 0.3 });
  const stomp = corner(kind, v0, { throttle: 0, brake: 1 });
  const power = corner(kind, v0, { throttle: 1, brake: 0 });
  console.log(`  front load share: static ${stat.toFixed(3)}, braking max ${stomp.loadMax.toFixed(3)} (after 20 ms ${stomp.load20.toFixed(3)}), power min ${power.loadMin.toFixed(3)}`);
  console.log(`  yaw rate: hold ${hold.yaw.toFixed(3)}, lift ${coast.yaw.toFixed(3)}, trail brake ${trail.yaw.toFixed(3)}, full brake ${stomp.yaw.toFixed(3)}, full power ${power.yaw.toFixed(3)}`);
  console.log(`  peak rear slip: hold ${hold.maxSa.toFixed(3)}, trail ${trail.maxSa.toFixed(3)}, full brake ${stomp.maxSa.toFixed(3)} (rear peak ${S.ALPHA_PEAK_R})`);
  check(stomp.loadMax > stat + 0.05, `${kind}: braking moves weight onto the front axle (${stat.toFixed(2)} -> ${stomp.loadMax.toFixed(2)})`);
  check(power.loadMin < stat - 0.02, `${kind}: power moves weight onto the rear (${power.loadMin.toFixed(2)})`);
  check(stomp.load20 - stat < 0.6 * (stomp.loadMax - stat), `${kind}: the weight transfer takes time (chassis pitch), not instant`);
  check(trail.yaw > coast.yaw * 1.05, `${kind}: trail braking turns the car in harder than lifting (${trail.yaw.toFixed(3)} vs ${coast.yaw.toFixed(3)})`);
  check(coast.yaw > hold.yaw * 1.02, `${kind}: lifting mid-corner tucks the nose in`);
  check(power.yaw < hold.yaw, `${kind}: full power mid-corner pushes the nose wide (weight off the front)`);
  // the nose-heavy truck (58% on the front axle) only just loosens; the car and bike clearly do
  check(stomp.maxSa > hold.maxSa * (kind === 'truck' ? 1.05 : 1.2), `${kind}: a full stop while turning loosens the rear (slip ${stomp.maxSa.toFixed(3)} vs ${hold.maxSa.toFixed(3)})`);
  check(stomp.maxSa < 0.2 && Math.abs(stomp.c.yawRate) < 1.2, `${kind}: ...but the stability assist keeps it from spinning`);
}
// ---- surfaces: kerbs, two wheels off, wet paint (a tight circle, so it has kerbs)
{
  const r = 120, L2 = [];
  for (let k = 0; k < 36; k++) { const a = (k / 36) * Math.PI * 2; L2.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const T2 = buildTrack(L2, { width: 14, runoff: 11, start: [r, 0] });
  // grip factor after two steps at lateral position lat (m), speed v, wetness wet; steering straight
  const gripAt = (lat, v, wet = 0, TT = T2) => {
    const T2 = TT;
    T2.wet = wet;
    const c = makeCar(T2, 10, lat); c.v = v; c.tyreT = 100;
    for (let k = 0; k < 2; k++) { c.x = T2.px[10] + T2.nx[10] * lat; c.z = T2.pz[10] + T2.nz[10] * lat; c.h = T2.ang[10]; c.v = v; c.vy = 0; c.yawRate = 0; stepCar(c, { throttle: 0, brake: 0, steer: 0 }, DT, T2); }
    T2.wet = 0;
    return { g: c.gripK, c };
  };
  const side = Math.sign(T2.curvS[10]) || 1, hw = T2.hw;
  const road = gripAt(0, 30).g, kSlow = gripAt(side * (hw + 0.6), 15), kFast = gripAt(side * (hw + 0.6), 60);
  const kWet = gripAt(side * (hw + 0.6), 30, 1).g, roadWet = gripAt(0, 30, 1).g;
  // two wheels off where there is no kerb (the wide test circle is too gentle for kerbs)
  const edge = gripAt(T.hw + 0.55, 30, 0, T), grass = gripAt(T.hw + 1.5, 30, 0, T);
  console.log(`\n== surfaces: road ${road.toFixed(3)}, kerb slow ${kSlow.g.toFixed(3)} / fast ${kFast.g.toFixed(3)}, two wheels off ${edge.g.toFixed(3)}, grass ${grass.g.toFixed(3)}, wet road ${roadWet.toFixed(3)}, wet kerb ${kWet.toFixed(3)}`);
  check(kSlow.c.kerb && kFast.c.kerb, 'test car sits on the kerb');
  check(kSlow.g < road && kFast.g < kSlow.g - 0.02, 'kerbs cost grip, more when hit fast');
  check(kWet / roadWet < kFast.g / road - 0.05 || kWet / roadWet < 0.8, 'wet kerbs are much slipperier than the wet road');
  check(!edge.c.onGrass && edge.c.edge > 0.3 && edge.g < road - 0.05 && edge.g > grass.g + 0.05, 'two wheels off: between the road and the grass');
}
// ---- bikes lean: a left-right flick takes the time to roll the bike over; a car just turns
{
  const flick = (kind, v0) => {
    const c = makeCar(T, 0, 0, kind); c.v = v0; c.tyreT = 100;
    let t = 0, tFlip = null, leanMax = 0;
    for (; t < 1.6; t += DT) {
      stepCar(c, { throttle: 0.4, brake: 0, steer: t < 0.7 ? 0.6 : -0.6 }, DT, T);
      if (kind === 'bike') leanMax = Math.max(leanMax, c.leanP);
      if (t > 0.7 && tFlip === null && c.v * c.yawRate < -9.81) tFlip = t - 0.7;   // 1 g the other way
    }
    return { tFlip, leanMax, c };
  };
  const b = flick('bike', 20), car = flick('car', 20);
  console.log(`\n== flick at 72 km/h: 1 g the other way after ${b.tFlip?.toFixed(2)} s on the bike, ${car.tFlip?.toFixed(2)} s in the car; bike leaned to ${(b.leanMax * 57.3).toFixed(0)} deg`);
  check(b.tFlip !== null && car.tFlip !== null && b.tFlip > car.tFlip + 0.06, 'a bike changes direction more slowly than a car (it has to roll over first)');
  check(b.leanMax > 0.6 && b.leanMax <= SPECS.bike.LEAN_MAX, 'the bike leans hard into the corner, within its limit');
  check(Math.abs(b.c.leanP) < SPECS.bike.LEAN_MAX + 1e-9 && b.c.leanP < -0.5, 'and rolls all the way over to the other side');
}
// ---- wet: a slide past the peak is harder to catch (the force drops further)
{
  const slideRear = (wet) => corner("car", 16, { throttle: 1, brake: 0 }, { wet, steer: 0.7, secs: 2.4 }).maxSa;
  const dry = slideRear(0), wet = slideRear(0.8);
  console.log(`  full power at 58 km/h with 70% lock: peak rear slip dry ${dry.toFixed(3)}, wet ${wet.toFixed(3)}`);
  check(wet > dry, 'the same mistake slides further in the wet');
}
// ---- the AI drives by feel on the brakes too: the rear stepping out under braking makes it give pedal back
{
  const cc = CIRCUITS[0], TL = buildTrack(cc.layout, cc);
  // 60 m before the slowest corner, 15 m/s over the speed profile
  let i1 = 0;
  for (let i = 0; i < TL.n; i++) if (TL.vmax[i] < TL.vmax[i1]) i1 = i;
  const i0 = (i1 - Math.round(60 / TL.ds) + TL.n) % TL.n;
  const mk = (sa) => { const c = makeCar(TL, i0, TL.line[i0]); c.v = TL.vmax[i0] + 15; c.tyreT = 100; c.slipAngle = sa; return c; };
  const calm = aiInput(mk(0), TL, { skill: 0.95, lane: 0 }, null), loose = aiInput(mk(0.07), TL, { skill: 0.95, lane: 0 }, null);
  check(i0 >= 0 && calm.brake > 0.5 && loose.brake < calm.brake * 0.8, `AI: hard on the brakes into a corner (${calm.brake.toFixed(2)}), eases off when the rear steps out (${loose.brake.toFixed(2)})`);
}
// ---- a bike lands upright: the lean it had when it took off does not hang on through the jump
{
  const b = makeCar(T, 0, 0, 'bike'); b.v = 45; b.leanP = 0.9; b.air = 0.6;
  for (let t = 0; t < 0.5; t += 1 / 120) { b.air = Math.max(b.air, 0.1); stepCar(b, { throttle: 0.5, brake: 0, steer: 0 }, 1 / 120, T); }
  check(Math.abs(b.leanP) < 0.1, `bike: lean state eases to upright in the air (0.9 -> ${b.leanP.toFixed(3)} rad after 0.5 s)`);
}
console.log(fails ? `\n${fails} FAILED` : '\nall handling checks passed');
process.exit(fails ? 1 : 0);
