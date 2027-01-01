// Tyres (src/tyres.js): wear, flat spots from lock-ups, punctures, their effects, the AI, replay storage.
// Headless, deterministic (seeded per car), no DOM, no sound. Run: node tests/tyres.mjs
import { buildTrack } from '../src/track.js';
import { CIRCUITS } from '../src/circuits.js';
import { makeCar, stepCar, collideCars, repairCar } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { GRID_SLOTS, gridSlot } from '../src/grid.js';
import { fixParts } from '../src/impact.js';
import { TYRE, seedTyres, tyreState, lockupRisk, forcePuncture, freshTyres, tyreNeedsPit, tyreHit, packTyres, unpackTyres, makeTyres, tyreSvg, tyreClass } from '../src/tyres.js';
import { ReplayRecorder, ReplayPlayer, makeProxies, NF, REPLAY_FIELDS } from '../src/replay.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const max = (a) => Math.max(...a);
const T = buildTrack();
// long straight with wide run-off (as in tests/impact.mjs)
const S = buildTrack([[-1000, 0], [0, 0], [1000, 0], [2000, 0], [3000, 0], [4000, 0], [4500, 500], [4000, 1000],
  [-1000, 1000], [-1500, 500]], { start: [0, 0], runoff: 200 });

function lapRun(c, T, skill, laps = 1, inputFn = null) {
  let t = 0, n = 0, chk = false, prev = c.s;   // starts on the line: the first crossing completes lap 1
  while (t < 110 * laps + 60 && n < laps) {
    let inp = aiInput(c, T, { skill, lane: 0 }, [c]);
    if (inputFn) inp = inputFn(c, inp, t);
    stepCar(c, inp, dt, T);
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) chk = true;
    if (prev > T.L * 0.8 && c.s < T.L * 0.2 && chk) { n++; chk = false; }
    prev = c.s; t += dt;
  }
  return t;
}
// Straight-line lock-up: get to speed v, then full brake with steering for `secs`
function lockup(kind, v = 40, secs = 1.2, steer = 0.6) {
  const c = makeCar(S, 5, 0, kind);
  c.v = v; c.tyreT = 30;
  let t = 0;
  while (t < secs) { stepCar(c, { throttle: 0, brake: 1, steer }, dt, S); t += dt; }
  return c;
}

// ---------------------------------------------------------------------------------------------
console.log('== 1. State');
{
  const car = makeCar(T, 0, 0, 'car'), bike = makeCar(T, 0, 0, 'bike'), truck = makeCar(T, 0, 0, 'truck');
  check(car.tyres.n === 4 && truck.tyres.n === 4 && bike.tyres.n === 2, 'four tyres on a car and a truck, two on a bike');
  check(['wear', 'flat', 'temp', 'punct', 'puncT'].every((k) => car.tyres[k].length === 4), 'wear, flat, temp, punct and puncT per wheel');
  car.tyres.wear[0] = 0.4; car.tyres.flat[1] = 0.3; forcePuncture(car, 2);
  repairCar(car); fixParts(car);
  check(car.tyres.wear[0] === 0.4 && car.tyres.flat[1] === 0.3 && car.tyres.punct[2] === 1, 'a repair (fixParts) does not renew tyres');
  check(tyreNeedsPit(car), 'tyreNeedsPit: true with a puncture');
  freshTyres(car);
  check(max(car.tyres.wear) === 0 && max(car.tyres.flat) === 0 && max(car.tyres.punct) === 0 && !tyreNeedsPit(car), 'freshTyres renews every wheel');
  car.tyres.wear[3] = 0.8;
  check(tyreNeedsPit(car), 'tyreNeedsPit: true at 80% wear');
}

console.log('\n== 2. A smooth lap barely wears the tyres');
{
  const c = makeCar(T, 0, 0, 'car');
  lapRun(c, T, 0.95, 1);
  const s = tyreState(c);
  console.log(`  wear ${[...c.tyres.wear].map((x) => x.toFixed(3)).join(' ')}, flat ${s.flat.toFixed(3)}`);
  check(s.wear > 0 && s.wear < 0.03, `one AI lap: worst tyre wear ${(s.wear * 100).toFixed(1)}% (< 3%)`);
  check(s.punct === 0, 'no puncture on a smooth lap');
}

console.log('\n== 3. Lock-ups build flat spots');
{
  const c = lockup('car');
  const ty = c.tyres;
  console.log(`  locked ${ty.lockSecs.toFixed(2)} s, flat ${[...ty.flat].map((x) => x.toFixed(3)).join(' ')}`);
  check(ty.lockSecs > 0.5, 'full brake with steering locks the fronts');
  check(max(ty.flat) > 0.15 && ty.flat[1] > ty.flat[0], `flat spot grows on the inside front (FR ${ty.flat[1].toFixed(2)}, FL ${ty.flat[0].toFixed(2)})`);
  check(ty.flat[2] === 0 && ty.flat[3] === 0, 'rears untouched');
  const slow = lockup('car', 20);
  check(slow.tyres.flat[1] < ty.flat[1], `the faster the lock-up, the worse (20 m/s ${slow.tyres.flat[1].toFixed(2)} < 40 m/s ${ty.flat[1].toFixed(2)})`);
  const car = makeCar(S, 5, 0, 'car'); car.v = 40; car.steer = 0.2;
  check(lockupRisk(car, { brake: 1 }) > 0.5 && lockupRisk(car, { brake: 0.3 }) < 0.2, 'lockupRisk: high on full brake with lock, low on a light pedal');
}

console.log('\n== 4. Trucks flat-spot faster, bikes lock the front');
{
  const car = lockup('car', 30), truck = lockup('truck', 30, 1.2, 0.9);
  const rc = max(car.tyres.flat) / Math.max(1e-3, car.tyres.lockSecs), rt = max(truck.tyres.flat) / Math.max(1e-3, truck.tyres.lockSecs);
  console.log(`  flat per locked second: car ${rc.toFixed(3)}, truck ${rt.toFixed(3)}`);
  check(truck.tyres.lockSecs > 0.3 && rt > rc * 1.4, 'a truck builds a flat spot faster than a car for the same lock-up');
  // bike: lean it into a corner, then grab a big handful of front brake
  const b = makeCar(S, 5, 0, 'bike'); b.v = 32; b.tyreT = 30;
  for (let t = 0; t < 1.2; t += dt) stepCar(b, { throttle: 0.3, brake: 0, steer: 0.35 }, dt, S);
  const lean0 = b.lean;
  for (let t = 0; t < 0.8; t += dt) stepCar(b, { throttle: 0, brake: 1, steer: 0.35 }, dt, S);
  console.log(`  bike lean ${lean0.toFixed(2)} rad, flat front ${b.tyres.flat[0].toFixed(3)} rear ${b.tyres.flat[1].toFixed(3)}`);
  check(b.tyres.flat[0] > 0.05 && b.tyres.flat[1] === 0, 'bike: heavy front brake at lean flat-spots the front tyre');
}

console.log('\n== 5. Puncture: speed cap and pull to that side');
{
  const run = (kind, w, secs = 25) => {
    const c = makeCar(S, 5, 0, kind); c.tyreT = 30;
    if (w >= 0) forcePuncture(c, w);
    const h0 = c.h; let vmax = 0, yawSum = 0, yawSq = 0, n = 0;
    for (let t = 0; t < secs; t += dt) {
      stepCar(c, { throttle: 1, brake: 0, steer: 0 }, dt, S);
      vmax = Math.max(vmax, c.v);
      if (t > 4 && t < 9) { yawSq += c.yawRate * c.yawRate; n++; }
      if (t > 4 && t < 4 + dt * 1.5) yawSum = wrap(c.h - h0);
    }
    return { c, vmax, dh: yawSum, yawRms: Math.sqrt(yawSq / Math.max(1, n)) };
  };
  const ok = run('car', -1), fr = run('car', 1), fl = run('car', 0);
  console.log(`  car top speed: fresh ${(ok.vmax * 3.6).toFixed(0)} km/h, punctured ${(fr.vmax * 3.6).toFixed(0)} km/h; heading after 4 s: FR ${fr.dh.toFixed(3)}, FL ${fl.dh.toFixed(3)} rad`);
  check(fr.vmax * 3.6 >= 110 && fr.vmax * 3.6 <= 150 && ok.vmax > fr.vmax * 1.5, 'a punctured car is capped at ~120-150 km/h');
  check(fr.dh > 0.02 && fl.dh < -0.02, 'it pulls to the punctured side (right puncture turns right, left turns left)');
  const tr = run('truck', 2);
  console.log(`  truck punctured: ${(tr.vmax * 3.6).toFixed(0)} km/h`);
  check(tr.vmax * 3.6 < 100, 'a punctured truck is capped lower still');
  const bOk = run('bike', -1, 10), bF = run('bike', 0, 10);
  console.log(`  bike yaw-rate RMS on a straight: fresh ${bOk.yawRms.toFixed(4)}, front puncture ${bF.yawRms.toFixed(4)} rad/s`);
  check(bF.yawRms > bOk.yawRms * 3 && bF.yawRms > 0.02, 'bike: a punctured front makes the steering weave');
  check(bF.c.fallen === 0 && (bF.c.crashes || 0) === 0, 'bike: a front puncture is survivable in a straight line');
}

console.log('\n== 6. Sustained abuse punctures (seeded)');
{
  // Abuse on the long straight: flat out to 50 m/s, then stamp on the brakes with the wheel turned (a heavy
  // lock-up every ~7 s, alternating sides), like a driver locking up into every corner. ~10 stops a lap.
  const abuseRun = (seed, secs) => {
    const c = makeCar(S, 5, 0, 'car'); seedTyres(c, seed); c.tyreT = 30;
    let t = 0, braking = false, side = 1;
    while (t < secs && !c.tyres.punct.some((x) => x)) {
      if (!braking && c.v >= 50) braking = true;
      if (braking && c.v < 18) { braking = false; side = -side; }
      const hErr = wrap(S.ang[c.idx] - c.h), steer = Math.max(-1, Math.min(1, hErr * 3 - c.lat * 0.05));
      stepCar(c, braking ? { throttle: 0, brake: 1, steer: 0.6 * side } : { throttle: 1, brake: 0, steer }, dt, S);
      if (c.s > S.L * 0.5) { c.x -= S.px[c.idx] - S.px[5]; c.z -= S.pz[c.idx] - S.pz[5]; c._lx = c.x; c._lz = c.z; }   // stay on the straight
      t += dt;
    }
    return { c, t, hit: c.tyres.punct.some((x) => x) };
  };
  const a = abuseRun(7, 240);
  console.log(`  seed 7: punctured after ${a.t.toFixed(1)} s, flat ${[...a.c.tyres.flat].map((x) => x.toFixed(2)).join(' ')}, locked ${a.c.tyres.lockSecs.toFixed(1)} s`);
  check(a.hit && a.t < 120, `repeated lock-ups puncture a tyre within ~1.5 laps' time (seed 7: ${a.t.toFixed(1)} s)`);
  // odds within a lap of sustained abuse, over seeds (after a first lap that builds the flat spots)
  let k = 0; const N = 24;
  for (let s = 1; s <= N; s++) if (abuseRun(1000 + s * 17, 75).hit) k++;
  console.log(`  ${k}/${N} punctured within a lap's time (75 s) of abuse`);
  check(k / N > 0.5, `sustained abuse: a puncture is likely (${k}/${N})`);
  const b = abuseRun(7, 240);
  check(b.t === a.t && b.c.x === a.c.x && b.c.tyres.flat.every((x, w) => x === a.c.tyres.flat[w]), 'determinism: same seed, same puncture time and state');
}

console.log('\n== 7. Impacts on a corner');
{
  let cut = 0;
  for (let s = 0; s < 40; s++) {
    const c = makeCar(S, 5, 0, 'car'); seedTyres(c, s);
    tyreHit(c, 30, 1.9, 0.9);   // Big hit on the front-right wheel
    if (c.tyres.punct[1]) cut++;
    if (c.tyres.punct[0] || c.tyres.punct[2] || c.tyres.punct[3]) cut = -99;
  }
  check(cut >= 10 && cut <= 30, `a Big hit on the front-right often cuts that tyre (${cut}/40), no other tyre`);
  let light = 0;
  for (let s = 0; s < 200; s++) { const c = makeCar(S, 5, 0, 'car'); seedTyres(c, s); tyreHit(c, 6, 1.9, 0.9); if (c.tyres.punct.some((x) => x)) light++; }
  check(light < 4, `a light knock rarely does (${light}/200)`);
}

console.log('\n== 8. AI: wear over a race, lock-ups by skill, puncture share');
{
  const race = (circ, scale) => {
    const Tc = buildTrack(circ.layout, circ);
    const cars = Array.from({ length: GRID_SLOTS }, (_, k) => {
      const g = gridSlot(Tc, k), c = makeCar(Tc, g.i, g.lat);
      Object.assign(c, { drv: { skill: +((0.97 - 0.01 * k) * scale).toFixed(3), lane: (k % 3 - 1) * 0.6 }, laps: -1, check: true, prevS: c.s });
      seedTyres(c, 4242 + k);
      return c;
    });
    let t = 0;
    while (t < 500 && cars.some((c) => c.laps < 3)) {
      for (const c of cars) {
        stepCar(c, aiInput(c, Tc, c.drv, cars), dt, Tc);
        if (c.s > Tc.L * 0.4 && c.s < Tc.L * 0.6) c.check = true;
        if (c.prevS > Tc.L * 0.8 && c.s < Tc.L * 0.2 && c.check) { c.laps++; c.check = false; }
        c.prevS = c.s;
      }
      collideCars(cars, dt);
      for (const c of cars) c.impact = null;
      t += dt;
    }
    return cars;
  };
  let punct = 0, total = 0, minWear = 1, lockE = 0, lockH = 0;
  for (const id of ['lakeside-park', 'marina-quay', 'rani-bagh', 'cape-point']) {
    const circ = CIRCUITS.find((c) => c.id === id);
    const easy = race(circ, 0.9), hard = race(circ, 1);
    for (const c of [...easy, ...hard]) { total++; if (c.tyres.punct.some((x) => x)) punct++; minWear = Math.min(minWear, tyreState(c).wear); }
    const le = easy.reduce((a, c) => a + c.tyres.lockSecs, 0), lh = hard.reduce((a, c) => a + c.tyres.lockSecs, 0);
    lockE += le; lockH += lh;
    console.log(`  ${id}: lock-up seconds Easy ${le.toFixed(1)}, Hard ${lh.toFixed(1)}; worst wear ${(max(easy.map((c) => tyreState(c).wear)) * 100).toFixed(1)}%; worst flat ${max([...easy, ...hard].map((c) => tyreState(c).flat)).toFixed(2)}`);
  }
  check(minWear > 0.01, `every AI car wears its tyres over 3 laps (least-worn worst tyre ${(minWear * 100).toFixed(1)}%)`);
  check(lockE > 0 && lockH > 0 && lockE > lockH * 1.3, `AI locks up sometimes, Easy rivals more than Hard (${lockE.toFixed(1)} s vs ${lockH.toFixed(1)} s)`);
  check(punct / total <= 0.03, `3-lap all-AI races: ${punct}/${total} cars punctured (target <= 3%)`);
}

console.log('\n== 9. AI with a puncture limps off line; replay keeps the tyres');
{
  const tc = lapRun(makeCar(T, 0, 0, 'car'), T, 0.95, 1);
  const p = makeCar(T, 0, 0, 'car'); forcePuncture(p, 3);
  let offSum = 0, n = 0;
  const tp = lapRun(p, T, 0.95, 1, (car, inp) => { offSum += Math.abs(car.lat - T.line[car.idx]); n++; return inp; });
  console.log(`  lap: fresh ${tc.toFixed(1)} s, punctured ${tp.toFixed(1)} s; mean distance from the racing line ${(offSum / n).toFixed(1)} m`);
  check(tp > tc + 8, 'a punctured AI car is much slower');
  check(offSum / n > 1.8, 'and keeps off the racing line');
  // replay round trip
  const cars = [makeCar(T, 0, 0, 'car'), makeCar(T, 10, 0, 'bike'), makeCar(T, 20, 0, 'truck')];
  cars.forEach((q, k) => Object.assign(q, { name: `C${k}`, livery: { main: 0 }, input: { brake: 0.5, throttle: 0 }, laps: 0 }));
  cars[0].tyres.wear.set([0.1, 0.5, 0.9, 0.3]); cars[0].tyres.flat[1] = 0.66; forcePuncture(cars[0], 2); cars[0].tyres.flatOn = 1;
  cars[1].tyres.wear[1] = 0.7; forcePuncture(cars[1], 0);
  cars[2].tyres.flat[3] = 1;
  const rec = new ReplayRecorder(3);
  rec.sample(0, cars, T.L); rec.sample(0.04, cars, T.L);
  const pb = new ReplayPlayer(rec, T, cars), px = makeProxies(cars);
  pb.seek(0.04); pb.apply(px);
  const near = (a, b, q) => Math.abs(a - b) <= q;
  const okCar = [0, 1, 2, 3].every((w) => near(px[0].tyres.wear[w], cars[0].tyres.wear[w], 1 / 14)) && near(px[0].tyres.flat[1], 0.66, 1 / 6)
    && px[0].tyres.punct[2] === 1 && px[0].tyres.punct[0] === 0 && px[0].tyres.flatOn === 1 && near(px[0].input.brake, 0.5, 1e-6);
  check(okCar, 'replay: car wear, flat spot, puncture, locked wheel and brake pedal survive the round trip');
  check(px[1].tyres.punct[0] === 1 && near(px[1].tyres.wear[1], 0.7, 1 / 14) && near(px[2].tyres.flat[3], 1, 1e-6), 'replay: bike and truck tyres too');
  check(NF === Math.max(...Object.values(REPLAY_FIELDS)) + 1 && REPLAY_FIELDS.tyres === NF - 1, `replay: tyres field appended last, NF ${NF}`);
  const ty = makeTyres('car'); ty.wear.fill(1); ty.flat.fill(1); ty.punct.fill(1);
  const v = packTyres(ty);
  check(v < 2 ** 24 && Math.fround(v) === v, 'packed tyres fit exactly in a Float32');
  const u = unpackTyres(makeTyres('car'), v, 5);
  check(u.wear.every((x) => x === 1) && u.punct.every((x) => x === 1), 'pack / unpack is lossless at the extremes');
  check((tyreSvg('car').match(/data-t=/g) || []).length === 4 && (tyreSvg('bike').match(/data-t=/g) || []).length === 2, 'HUD: a tyre mark per wheel');
  check(tyreClass(u, 0) === 'punct' && tyreClass(makeTyres('car'), 0) === 'tw0', 'HUD: fresh green, punctured flashing red');
}

console.log(fails ? `\n${fails} tyre check(s) failed` : '\nAll tyre checks passed');
process.exit(fails ? 1 : 0);
