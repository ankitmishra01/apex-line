// Headless checks: track sanity, a full 12-car AI race from the grid, and the physics: impacts, damage, slipstream,
// slide recovery, a forced spin, and a crude keyboard driver proving the car is drivable with keys.
// Run: node tests/sim.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars, spinOut, maxSteerAt } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { GRID_SLOTS, gridSlot } from '../src/grid.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const speed = (c) => Math.hypot(c.v, c.vy);
const dt = 1 / 120;

const T = buildTrack();
const WALL = T.wall;
check(T.L > 2500 && T.L < 5000, `lap length ${T.L.toFixed(0)} m`);

// The barriers of different parts of the circuit must not overlap.
let minGap = Infinity, where = '';
for (let i = 0; i < T.n; i += 2) {
  for (let j = i + 2; j < T.n; j += 2) {
    let sep = Math.abs(T.s[j] - T.s[i]); sep = Math.min(sep, T.L - sep);
    if (sep < 120) continue;
    const d = Math.hypot(T.px[i] - T.px[j], T.pz[i] - T.pz[j]);
    if (d < minGap) { minGap = d; where = `s=${T.s[i].toFixed(0)} vs s=${T.s[j].toFixed(0)}`; }
  }
}
check(minGap > 2 * WALL + 6, `closest separate sections ${minGap.toFixed(1)} m (${where}), need > ${2 * WALL + 6}`);
const tight = Math.max(...T.curvS.map(Math.abs));
check(1 / tight > 18, `tightest corner radius ${(1 / tight).toFixed(1)} m`);
check(Math.min(...T.vmax) > 12, `slowest corner speed ${(Math.min(...T.vmax) * 3.6).toFixed(0)} km/h`);

// ---------------------------------------------------------------------------------------------
console.log(`\n== ${GRID_SLOTS} AI cars from the grid, three laps, collisions on (one car is spun out at 60 m/s on lap 2)`);
const skills = Array.from({ length: GRID_SLOTS }, (_, k) => +(0.97 - 0.01 * k).toFixed(2));   // full 12-car grid
const cars = skills.map((skill, k) => {
  const g = gridSlot(T, k);
  const c = makeCar(T, g.i, g.lat);
  Object.assign(c, { drv: { skill, lane: 0 }, laps: -1, check: true, prevS: c.s, lapTimes: [], lapStart: 0,
    grassT: 0, wallHits: 0, carHits: 0, slowT: 0, maxSlowT: 0 });
  return c;
});
const SPUN = 2;
let spunAt = -1, recoveredAt = -1, spunGrass = 0;
let t = 0;
const LAPS = 3;
while (t < 600 && cars.some((c) => c.laps < LAPS)) {
  for (const c of cars) {
    stepCar(c, aiInput(c, T, c.drv, cars), dt, T);
    const inSpinWindow = c === cars[SPUN] && spunAt >= 0 && t - spunAt < 12;
    if (c.onGrass) { if (inSpinWindow) spunGrass += dt; else c.grassT += dt; }
    if (c.laps < LAPS && Math.abs(c.v) < 2 && t > 1) { c.slowT += dt; c.maxSlowT = Math.max(c.maxSlowT, c.slowT); } else c.slowT = 0;
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
    if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) {
      c.laps++; c.check = false;
      if (c.laps >= 1) c.lapTimes.push(t - c.lapStart);
      c.lapStart = t;
    }
    c.prevS = c.s;
  }
  // Forced spin: mid-race, the first moment car SPUN is doing 60 m/s or more on lap 2.
  const sc = cars[SPUN];
  if (spunAt < 0 && sc.laps === 1 && sc.s > T.L * 0.25 && sc.v >= 60) { spinOut(sc, 1); spunAt = t; }
  if (spunAt >= 0 && recoveredAt < 0 && t - spunAt > 1.3 && sc.v > 30 && Math.abs(wrap(sc.h - T.ang[sc.idx])) < 0.4) recoveredAt = t;
  collideCars(cars, dt);
  for (const c of cars) if (c.impact) { if (c.impact.kind === 'wall') c.wallHits++; else c.carHits++; c.impact = null; }
  t += dt;
}
cars.forEach((c, k) => {
  const best = Math.min(...c.lapTimes);
  console.log(`  car ${k} skill ${skills[k]}: laps ${c.laps}, best ${best.toFixed(2)} s, avg ${(T.L / best * 3.6).toFixed(0)} km/h, grass ${c.grassT.toFixed(1)} s, wall hits ${c.wallHits}, car contacts ${c.carHits}, damage ${c.damage.toFixed(2)}`);
  check(c.laps >= LAPS, `car ${k} finished ${LAPS} laps`);
  check(c.grassT < 3 * LAPS, `car ${k} mostly on track (grass ${c.grassT.toFixed(1)} s)`);
  check(best > 60 && best < 85, `car ${k} best lap ${best.toFixed(2)} s is within 60-85 s`);
  check(c.maxSlowT < 4, `car ${k} never stuck (longest spell under 2 m/s: ${c.maxSlowT.toFixed(1)} s)`);
});
const worstDmg = Math.max(...cars.map((c) => c.damage));
check(worstDmg < 0.5, `no heavy crashes in the race, including into the spun car (worst damage ${worstDmg.toFixed(2)})`);
check(spunAt > 0, `car ${SPUN} was spun out at ${spunAt.toFixed(1)} s`);
check(recoveredAt > 0 && recoveredAt - spunAt < 10,
  `spun car recovered (facing forward, > 30 m/s) after ${(recoveredAt - spunAt).toFixed(1)} s (grass meanwhile ${spunGrass.toFixed(1)} s)`);

// ---------------------------------------------------------------------------------------------
console.log('\n== Impacts');
// A car on the start straight, pointed `ang` radians off the track direction toward the right
// barrier, at `v0` m/s, coasting until it hits.
function wallRun(v0, ang) {
  const i = 40;
  const c = makeCar(T, i, 0);
  c.tyreT = 20;
  c.h = T.ang[i] + ang;
  c.v = v0; c.vy = 0;
  // Start close to the barrier so drag hardly matters.
  const lat0 = WALL - 4 - 2.6 * Math.sin(ang);
  c.x = T.px[i] + T.nx[i] * lat0; c.z = T.pz[i] + T.nz[i] * lat0;
  let before = 0, after = 0, hit = null, h0 = 0;
  for (let k = 0; k < 240; k++) {
    const sp = speed(c), hd = c.h;
    stepCar(c, { throttle: 0, brake: 0, steer: 0 }, dt, T);
    if (c.impact && !hit) { hit = c.impact; before = sp; after = speed(c); h0 = hd; }
    c.impact = null;
  }
  return { c, hit, before, after, yaw: wrap(c.h - h0) };
}
const head = wallRun(60, Math.PI / 2);
const loss = 1 - head.after / head.before;
check(head.hit && loss > 0.6, `head-on wall hit at ${head.before.toFixed(1)} m/s loses ${(loss * 100).toFixed(0)}% of speed`);
check(head.c.damage > 0, `head-on hit damages the car (damage ${head.c.damage.toFixed(2)}, wing ${head.c.wingDamage.toFixed(2)}, impact strength ${head.hit?.strength.toFixed(2)})`);
const scrape = wallRun(10, 0.5);
check(scrape.hit && scrape.c.damage < 0.02, `10 m/s scrape barely damages (damage ${scrape.c.damage.toFixed(3)}, wing ${scrape.c.wingDamage.toFixed(3)})`);
const glance = wallRun(50, 0.25);
check(glance.hit && glance.after > 0.6 * glance.before && Math.abs(glance.yaw) > 0.05,
  `50 m/s glancing hit keeps ${(100 * glance.after / glance.before).toFixed(0)}% speed and turns the car ${glance.yaw.toFixed(2)} rad`);

// T-bone: a car at 25 m/s into the side of a stopped car, 1.2 m behind its centre.
{
  const i = 40;
  const B = makeCar(T, i, 0);
  const A = makeCar(T, i, 0);
  const fx = Math.cos(B.h), fz = Math.sin(B.h);
  const hitX = B.x - fx * 1.2, hitZ = B.z - fz * 1.2;
  A.h = B.h + Math.PI / 2;                       // pointing across the track, at B's left side
  A.x = hitX - Math.cos(A.h) * 4.0; A.z = hitZ - Math.sin(A.h) * 4.0;
  A.v = 25;
  const h0 = B.h; let maxYaw = 0, hit = false;
  for (let k = 0; k < 120; k++) {
    for (const c of [A, B]) stepCar(c, { throttle: 0, brake: 0, steer: 0 }, dt, T);
    collideCars([A, B], dt);
    if (B.impact) hit = true;
    A.impact = B.impact = null;
    maxYaw = Math.max(maxYaw, Math.abs(B.yawRate));
  }
  const turned = Math.abs(wrap(B.h - h0));
  check(hit && turned > 0.3, `T-bone at 25 m/s yaws the struck car ${turned.toFixed(2)} rad (peak yaw rate ${maxYaw.toFixed(1)} rad/s)`);
  check(B.damage > 0 && A.wingDamage > 0, `T-bone damages both (struck ${B.damage.toFixed(2)}, hitter wing ${A.wingDamage.toFixed(2)})`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Slipstream and slide recovery (long straight test track)');
const S = buildTrack([[-1000, 0], [0, 0], [1000, 0], [2000, 0], [3000, 0], [4000, 0], [4500, 500], [4000, 1000],
  [-1000, 1000], [-1500, 500]], { start: [0, 0], runoff: 200 });
function topSpeed(tow) {
  const c = makeCar(S, 0, 0); c.tyreT = 20;
  const lead = makeCar(S, 0, 0);
  let top = 0;
  for (let k = 0; k < 120 * 80 && c.s < 3600; k++) {
    stepCar(c, { throttle: 1, brake: 0, steer: 0 }, dt, S);
    if (tow) {   // a car held 15 m ahead, same speed
      lead.h = c.h; lead.v = c.v; lead.x = c.x + Math.cos(c.h) * 15; lead.z = c.z + Math.sin(c.h) * 15;
      collideCars([c, lead], dt);
    } else collideCars([c], dt);
    top = Math.max(top, c.v);
  }
  return { top, tow: c.tow };
}
const solo = topSpeed(false), towed = topSpeed(true);
check(towed.top > solo.top + 2, `towing car reaches ${(towed.top * 3.6).toFixed(0)} km/h vs ${(solo.top * 3.6).toFixed(0)} km/h solo (tow ${towed.tow.toFixed(2)})`);

{
  const c = makeCar(S, 200, 0); c.tyreT = 20; c.v = 40;
  for (let k = 0; k < 60; k++) stepCar(c, { throttle: 0.3, brake: 0, steer: 0 }, dt, S);
  const h0 = c.h; let maxVy = 0;
  // Full lock right, then full lock left (a flick), then hands off.
  for (const st of [1, -1]) for (let k = 0; k < 0.3 * 120; k++) { stepCar(c, { throttle: 0.5, brake: 0, steer: st }, dt, S); maxVy = Math.max(maxVy, Math.abs(c.vy)); }
  let settleT = -1;
  for (let k = 0; k < 2.5 * 120; k++) {
    stepCar(c, { throttle: 0.5, brake: 0, steer: 0 }, dt, S);
    maxVy = Math.max(maxVy, Math.abs(c.vy));
    if (settleT < 0 && Math.abs(c.vy) < 0.4 && Math.abs(c.yawRate) < 0.08) settleT = (k + 1) * dt;
  }
  check(settleT > 0 && settleT < 1.5, `full-lock flick (right-left) at 40 m/s: grip back (|vy| < 0.4 m/s) ${settleT.toFixed(2)} s after release (peak vy ${maxVy.toFixed(1)} m/s, turned ${wrap(c.h - h0).toFixed(2)} rad)`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Keyboard driver: steering only -1/0/+1 (ramped like input.js), throttle and brake on/off');
function keyboardLap(T) {
  const c = makeCar(T, T.n - 6, 0);
  let ramp = 0, t = 0, laps = -1, chk = true, prev = c.s, lapT = 0, grass = 0, worstDh = 0, slow = 0, maxSlow = 0, hits = 0;
  while (t < 200 && laps < 1) {
    const v = Math.max(0, c.v);
    const look = 10 + v * 0.3;
    const j = (c.idx + Math.round(look / T.ds)) % T.n;
    const tx = T.px[j] + T.nx[j] * T.line[j], tz = T.pz[j] + T.nz[j] * T.line[j];
    const err = wrap(Math.atan2(tz - c.z, tx - c.x) - c.h);
    const key = err > 0.03 ? 1 : err < -0.03 ? -1 : 0;
    const rate = key === 0 ? 6 : 3.2;
    ramp += Math.max(-rate * dt, Math.min(rate * dt, key - ramp));
    const k = (c.idx + Math.round((v * 0.45 + 8) / T.ds)) % T.n;
    const want = T.vmax[k] * 0.9;
    const inp = { throttle: v < want - 1 ? 1 : 0, brake: v > want + 2 ? 1 : 0, steer: ramp };
    stepCar(c, inp, dt, T);
    if (c.impact) { hits++; c.impact = null; }
    if (c.onGrass) grass += dt;
    worstDh = Math.max(worstDh, Math.abs(wrap(c.h - T.ang[c.idx])));
    if (Math.abs(c.v) < 2 && t > 2) { slow += dt; maxSlow = Math.max(maxSlow, slow); } else slow = 0;
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) chk = true;
    if (prev > T.L * 0.8 && c.s < T.L * 0.2 && chk) { laps++; chk = false; if (laps === 1) lapT = t; }
    prev = c.s; t += dt;
  }
  return { laps, lapT, grass, worstDh, maxSlow, hits };
}
{
  const r = keyboardLap(T);
  console.log(`  lap ${r.lapT.toFixed(1)} s, grass ${r.grass.toFixed(1)} s, wall hits ${r.hits}, worst heading error ${r.worstDh.toFixed(2)} rad`);
  check(r.laps >= 1, 'keyboard driver completes a flying lap');
  check(r.worstDh < 1.0, `keyboard driver never spins (worst heading error ${r.worstDh.toFixed(2)} rad)`);
  check(r.maxSlow < 2, 'keyboard driver never gets stuck');
  check(r.grass < 3, `keyboard driver stays on the road (grass ${r.grass.toFixed(1)} s)`);
}

console.log(fails ? `\n${fails} check(s) failed` : '\nAll sim checks passed');

// ---- Off track: grass must cost real speed ----
{
  // find the straightest 300 m of the circuit, start 50 m into it
  let straight = 0, bestK = Infinity;
  const w = Math.round(150 / T.ds);
  for (let i = 0; i < T.n; i += 5) {
    let m = 0; for (let k = -w; k <= w; k += 3) m = Math.max(m, Math.abs(T.curvS[(i + k + T.n) % T.n]));
    if (m < bestK) { bestK = m; straight = (i - Math.round(100 / T.ds) + T.n) % T.n; }
  }
  const offTest = (label, inp, secs) => {
    const c = makeCar(T, straight, 0);
    // place it on grass beside a straight-ish section, pointing along the track
    const i = c.idx, lat = T.hw + 3;
    Object.assign(c, { x: T.px[i] + T.nx[i] * lat, z: T.pz[i] + T.nz[i] * lat, h: T.ang[i], v: 70, vy: 0, yawRate: 0 });
    let grass = 0;
    for (let t = 0; t < secs; t += 1 / 120) { stepCar(c, { throttle: 0, brake: 0, steer: 0, ...inp }, 1 / 120, T); if (c.onGrass) grass += 1 / 120; }
    return { v: c.v, grass };
  };
  const coast = offTest('coast', {}, 2);
  check(coast.grass > 1.5 && coast.v < 70 - 9, `coasting on grass from 252 km/h for 2 s drops to ${(coast.v * 3.6).toFixed(0)} km/h (needs > 32 km/h lost)`);
  const flat = offTest('flat', { throttle: 1 }, 2);
  check(flat.v < 70, `full throttle on grass still slows the car (${(flat.v * 3.6).toFixed(0)} km/h after 2 s)`);
  const brake = offTest('brake', { brake: 1 }, 1);
  const c2 = makeCar(T, straight, 0); Object.assign(c2, { v: 70, h: T.ang[c2.idx] });
  for (let t = 0; t < 1; t += 1 / 120) stepCar(c2, { throttle: 0, brake: 1, steer: 0 }, 1 / 120, T);
  check(brake.v > c2.v + 5, `brakes bite less on grass (${(brake.v * 3.6).toFixed(0)} vs ${(c2.v * 3.6).toFixed(0)} km/h on asphalt after 1 s)`);
}
process.exit(fails ? 1 : 0);
