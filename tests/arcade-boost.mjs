// Headless checks for the Arcade boosts (src/items.js ARCADE BOOST + the physics hooks c.vK / c.vCap /
// fx.surge / fx.bog): Charge Cells (pickup, respawn, ammo cap, top-speed bonus and its cap, loss on a hit),
// the Slide Charge tiers, the Launch Boost and bog, how boosts stack, position-based item odds, AI races
// with every vehicle on several circuits, and Classic racing unchanged. Run: node tests/arcade-boost.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars, spinOut, hop } from '../src/physics.js';
import { aiInput, autoRecover } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { gridSlot } from '../src/grid.js';
import { Commentary, BANKS } from '../src/commentary.js';
import { Arcade, GUN, CELL, BOOST, WEIGHTS, itemWeights, naturalTop, launchGrade,
  aiItemDecision, aiShootDecision, aiHazardOffset } from '../src/items.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const noop = () => {};
const stubFx = { impact: noop, parts: noop, sparks: { emit: noop }, smoke: { emit: noop } };
const circOf = (id) => CIRCUITS.find((c) => c.id === id);
const trackOf = (id) => { const c = circOf(id); return buildTrack(c.layout, c); };
const mkArcade = (T, extra = {}) => new Arcade(new THREE.Scene(), T, { spinOut, hop, effects: stubFx, vrng: mulberry32(7), ...extra });
// a car parked far from everything the Arcade places (no cells, drones or pads near it)
const park = (T, A, c) => { c.x = 1e5; c.z = 1e5; c.v = 0; A.update(0, [c], 10); };

// ---------- placement ----------
console.log('== Charge Cell placement');
for (const circ of CIRCUITS) {
  const T = buildTrack(circ.layout, circ);
  const A = mkArcade(T);
  const kinds = { line: 0, arc: 0, risk: 0 };
  let off = 0, nearStart = 0;
  for (const q of A.cells) { kinds[q.kind]++; if (Math.abs(q.lat) > T.hw - 1.1) off++; if (q.s < 60) nearStart++; }
  const ok = A.cells.length >= 25 && A.cells.length <= 70 && kinds.line >= 15 && kinds.arc >= 5 && kinds.risk >= 3 && !off && !nearStart;
  if (!ok || circ === CIRCUITS[0]) console.log(`  ${circ.id}: ${A.cells.length} cells (line ${kinds.line}, arc ${kinds.arc}, risk ${kinds.risk})`);
  check(ok, `${circ.id}: 25-70 cells in lines, corner arcs and risky spots, all on the asphalt (${A.cells.length}; off ${off})`);
  const B = mkArcade(T);
  check(JSON.stringify(B.cells.map((q) => [q.x, q.z])) === JSON.stringify(A.cells.map((q) => [q.x, q.z])), `${circ.id}: cell placement is deterministic`);
  check(A.cellMesh && A.cellMesh.isInstancedMesh && A.cellMesh.count === A.cells.length && !A.cellMesh.castShadow, `${circ.id}: cells are one instanced mesh, no shadows`);
  A.dispose(); B.dispose();
}

// ---------- cells: pickup, respawn, ammo cap, speed bonus, loss on hit ----------
console.log('\n== Charge Cells');
{
  const T = trackOf('lakeside-park');
  const A = mkArcade(T, { tickFx: true });
  const c = makeCar(T, 10, 0); c.player = true; c.laps = 0;
  A.reset([c]);
  park(T, A, c);
  const q = A.cells[0];
  const take = (cell) => { c.x = cell.x; c.z = cell.z; c.h = 0; A.update(1 / 60, [c], 10); c.x = 1e5; c.z = 1e5; };
  take(q);
  check(!q.active && c.cells === 1 && c.ammo === GUN.ammo + CELL.ammo, `a cell is taken: 1 cell, ammo ${GUN.ammo} -> ${c.ammo}`);
  for (let t = 0; t < CELL.respawn - 0.5; t += 0.1) A.update(0.1, [c], 11 + t);
  check(!q.active, `the cell stays gone for ${CELL.respawn} s`);
  for (let t = 0; t < 1; t += 0.1) A.update(0.1, [c], 20 + t);
  check(q.active, 'then it comes back');
  // ammo cap and lap reload
  for (const cell of A.cells.slice(1, 12)) take(cell);
  check(c.ammo === GUN.max, `ammo tops out at ${GUN.max} (${c.ammo})`);
  check(c.cells === CELL.max, `cells top out at ${CELL.max} (${c.cells})`);
  const k10 = c.vK;
  check(Math.abs(k10 - (1 + CELL.max * CELL.vPer)) < 1e-9, `${CELL.max} cells: top-speed multiplier ${k10.toFixed(4)} (+${((k10 - 1) * 100).toFixed(1)}%)`);
  c.laps = 1; c.ammo = 25; A.update(1 / 60, [c], 30);
  check(c.ammo === 25, 'a new lap does not take rounds above 20 away');
  c.ammo = 3; c.item = 'ammo'; c.itemCount = 1; A.use(c);
  check(c.ammo === GUN.max, `Ammo Crate fills the magazine to ${GUN.max}`);
  // a hit costs cells, and the speed bonus with them
  const other = makeCar(T, 20, 0); A._st(other);
  A._hit(c, other, 'cannon');
  A.update(1 / 60, [c], 31);
  check(c.cells === CELL.max - CELL.lose && c.vK < k10 && Math.abs(c.vK - (1 + c.cells * CELL.vPer)) < 1e-9, `a hit loses ${CELL.lose} cells (${c.cells} left, x${c.vK.toFixed(4)})`);
  A.dispose();
}

// ---------- top speed: the physics hook scales the flat-out speed by vK; Classic is untouched ----------
console.log('\n== top speed');
{
  const T = trackOf('lakeside-park');
  // the longest straight: where curvature stays tiny for the longest run
  let best = 0, bi = 0, run = 0;
  for (let i = 0; i < 2 * T.n; i++) { if (Math.abs(T.curvS[i % T.n]) < 0.0008) { run++; if (run > best) { best = run; bi = (i - run + 1 + T.n) % T.n; } } else run = 0; }
  // terminal speed: flat out for 40 s, the car held on the straight (position and heading reset every step)
  const terminal = (kind, vK) => {
    const c = makeCar(T, bi, T.line[bi], kind);
    c.tyreT = 100;
    if (vK !== undefined) c.vK = vK;
    c.v = naturalTop(c.spec) * 0.97;
    for (let t = 0; t < 40; t += 1 / 120) {
      stepCar(c, { throttle: 1, brake: 0, steer: 0 }, 1 / 120, T);
      c.x = T.px[bi] + T.nx[bi] * T.line[bi]; c.z = T.pz[bi] + T.nz[bi] * T.line[bi]; c.h = T.ang[bi]; c.vy = 0; c.yawRate = 0;
    }
    return c.v;
  };
  const k = 1 + CELL.max * CELL.vPer;
  for (const kind of ['car', 'bike', 'truck', 'stock']) {
    const v1 = terminal(kind, undefined), vk = terminal(kind, k);
    check(Math.abs(vk / v1 - k) < 0.004, `${kind}: flat out ${(v1 * 3.6).toFixed(0)} km/h, with ${CELL.max} cells ${(vk * 3.6).toFixed(0)} km/h (x${(vk / v1).toFixed(4)}, want x${k.toFixed(4)})`);
  }
  // Classic: cars without the Arcade fields step exactly as cars with vK = 1
  const a = makeCar(T, 30, 0), b = makeCar(T, 30, 0);
  b.vK = 1;
  for (let k = 0; k < 600; k++) { const inp = aiInput(a, T, { skill: 0.95, lane: 0 }, [a]); stepCar(a, inp, 1 / 120, T); stepCar(b, inp, 1 / 120, T); }
  check(a.x === b.x && a.z === b.z && a.v === b.v, 'no Arcade fields = bit-identical physics to vK = 1');
}

// ---------- slide charge ----------
console.log('\n== Slide Charge');
{
  const T = trackOf('lakeside-park');
  const A = mkArcade(T, { tickFx: true });
  const c = makeCar(T, 10, 0); c.player = true; c.laps = 0;
  A.reset([c]); park(T, A, c);
  const S = c.spec;
  const hold = (x, secs) => { for (let t = 0; t < secs - 1e-9; t += 1 / 60) { c.v = 30; c.slipAngle = x * S.ALPHA_PEAK_R; A.update(1 / 60, [c], 10); } };
  hold(0.4, 2);
  check(c.slideTier === 0 && A._st(c).slideC === 0, 'a normal corner (slip under half the peak) charges nothing');
  hold(1.0, 0.6);
  check(c.slideTier === 1, `tier 1 after ~0.6 s of a real slide (${A._st(c).slideC.toFixed(2)})`);
  hold(1.0, 0.75);
  check(c.slideTier === 2, `tier 2 after ~1.35 s (${A._st(c).slideC.toFixed(2)})`);
  hold(0, 0.3);
  check(c.fx.surge > 0.7 && c.surgeA === BOOST.slide.accel[1] && A.stats.slide[2] === 1, `releasing a tier 2 slide: ${BOOST.slide.dur[1]} s surge at ${c.surgeA} m/s^2`);
  hold(0, 1.2);
  hold(1.0, 0.6); hold(0, 0.3);
  check(A.stats.slide[1] === 1 && Math.abs(c.fx.surge - (BOOST.slide.dur[0] - 0.3 + BOOST.slide.release)) < 0.1, `tier 1 release: a shorter surge (${c.fx.surge.toFixed(2)} s left)`);
  hold(1.0, 1.0); c.fx.spin = 1; A.update(1 / 60, [c], 10);
  check(A._st(c).slideC === 0 && c.slideTier === 0, 'a spin loses the charge');
  c.fx.spin = 0; hold(0, 1.2);
  // rivals charge later and slower (from a higher slip, 0.85 x skill) and rest between boosts
  const B = BOOST.slide, want = (1.0 - B.aiOn) / (B.full - B.on) * B.ai * 0.9;
  const r = makeCar(T, 20, 0); r.drv = { skill: 0.9 }; A._st(r); r.x = 2e5; r.z = 2e5;
  const rHold = (x, secs, t0) => { for (let t = 0; t < secs - 1e-9; t += 1 / 60) { r.v = 30; r.slipAngle = x * r.spec.ALPHA_PEAK_R; A.update(1 / 60, [r], t0 + t); } };
  rHold(0.6, 1, 10);
  check(A._st(r).slideC === 0, 'a rival at 0.6 of peak slip (ordinary fast cornering) charges nothing');
  rHold(1.0, 1, 11);
  check(Math.abs(A._st(r).slideC - want) < 0.03, `a rival's charge builds at ${want.toFixed(2)}/s in a real slide (${A._st(r).slideC.toFixed(2)})`);
  const nb = () => A.stats.slide[1] + A.stats.slide[2], n0 = nb();
  rHold(1.0, 1.5, 12); rHold(0, 0.3, 13.5);
  const n1 = nb();
  rHold(1.0, 3, 14);
  check(n1 === n0 + 1 && A._st(r).slideC === 0, `then it rests ${B.aiRest} s before charging again`);
  A.dispose();
}

// ---------- launch ----------
console.log('\n== Launch Boost');
{
  check(launchGrade(NaN, 5) === null && launchGrade(5.3, 5) === 'boost' && launchGrade(5, 5) === 'boost' && launchGrade(3.9, 5) === 'bog',
    'throttle after the fifth light = boost, before it = bog, off the throttle = nothing');
  const T = trackOf('lakeside-park');
  const dist = {};
  for (const grade of ['boost', null, 'bog']) {
    const A = mkArcade(T);
    const g = gridSlot(T, 0), c = makeCar(T, g.i, g.lat); c.player = true; c.laps = -1;
    A.reset([c]);
    A.launch(c, grade);
    const s0 = c.s;
    for (let t = 0; t < 3; t += 1 / 120) { stepCar(c, { throttle: 1, brake: 0, steer: 0 }, 1 / 120, T); A.update(1 / 120, [c], t); }
    dist[grade] = ((c.s - s0) + T.L) % T.L;
    A.dispose();
  }
  console.log(`  3 s from the grid: boost ${dist.boost.toFixed(1)} m, normal ${dist.null.toFixed(1)} m, bogged ${dist.bog.toFixed(1)} m`);
  check(dist.boost > dist.null + 3 && dist.boost < dist.null + 12, `a Launch Boost gains a few metres (+${(dist.boost - dist.null).toFixed(1)} m)`);
  check(dist.bog < dist.null - 1, `a bogged launch loses some (${(dist.bog - dist.null).toFixed(1)} m)`);
}

// ---------- stacking ----------
console.log('\n== boosts stack with a cap');
{
  const T = trackOf('lakeside-park');
  const A = mkArcade(T, { tickFx: true });
  const c = makeCar(T, 10, 0); c.player = true;
  A.reset([c]); park(T, A, c);
  A.surge(c, 1, 4.5, 0.03); A.surge(c, 0.5, 6.5, 0.05); A.surge(c, 0.2, 3, 0.01);
  check(c.surgeA === 6.5 && Math.abs(c.fx.surge - 1) < 1e-9 && A._st(c).surgeVk === 0.05, 'surges do not add: the longest timer and the strongest push win');
  c.cells = CELL.max; c.fx.overdrive = 5; A.update(1 / 60, [c], 10);
  check(c.vK <= 1 + BOOST.vCap + 1e-9 && c.vK > 1.1, `cells + surge + Overdrive: top-speed multiplier capped at ${(1 + BOOST.vCap).toFixed(2)} (${c.vK.toFixed(3)})`);
  // everything at once on a straight: the speed never runs away past the ceiling
  for (const kind of ['car', 'truck']) {
    const B = mkArcade(T, { tickFx: false });
    const d = makeCar(T, 30, T.line[30], kind); d.player = true; B.reset([d]);
    const top = naturalTop(d.spec);
    d.v = top * 0.95; d.cells = CELL.max;
    let vmax = 0;
    for (let t = 0; t < 6; t += 1 / 120) {
      Object.assign(d.fx, { nitro: 1, boost: 1, overdrive: 1 }); B.surge(d, 1, 7, 0.05);
      stepCar(d, { throttle: 1, brake: 0, steer: 0 }, 1 / 120, T); B.update(1 / 120, [d], 10 + t);
      d.x = T.px[30] + T.nx[30] * T.line[30]; d.z = T.pz[30] + T.nz[30] * T.line[30]; d.h = T.ang[30]; d.vy = 0; d.yawRate = 0;   // hold it on the straight
      vmax = Math.max(vmax, d.v);
    }
    check(vmax <= top * (1 + BOOST.cap) * 1.03 && vmax > top * 1.08, `${kind}: nitro + pad + surge + Overdrive + cells peak at ${(vmax / top).toFixed(3)}x flat-out (ceiling ${(1 + BOOST.cap).toFixed(2)}x)`);
    B.dispose();
  }
  A.dispose();
}

// ---------- item odds by position ----------
console.log('\n== item odds follow race position');
{
  const share = (w, ids) => ids.reduce((a, k) => a + w[k], 0) / Object.values(w).reduce((a, b) => a + b, 0);
  const DEF = ['shield', 'oil', 'mine'], CATCH = ['seeker', 'emp', 'nitro3', 'overdrive'];
  const w0 = itemWeights(0), w5 = itemWeights(0.5), w1 = itemWeights(1);
  console.log(`  defensive share: leader ${(share(w0, DEF) * 100).toFixed(0)}%, middle ${(share(w5, DEF) * 100).toFixed(0)}%, last ${(share(w1, DEF) * 100).toFixed(0)}%;` +
    ` catch-up share: ${(share(w0, CATCH) * 100).toFixed(0)}%, ${(share(w5, CATCH) * 100).toFixed(0)}%, ${(share(w1, CATCH) * 100).toFixed(0)}%`);
  check(share(w0, DEF) > 0.45 && share(w1, DEF) < 0.15, 'the leader mostly draws defensive items, the last car rarely');
  check(share(w1, CATCH) > 0.5 && share(w0, CATCH) < 0.05 && w0.overdrive === 0 && w0.nitro3 === 0, 'the back of the field draws the catch-up items; the leader never gets Overdrive or a Nitro Pack');
  check(Object.keys(WEIGHTS).every((k) => Arcade.ITEMS[k]) && Object.keys(Arcade.ITEMS).every((k) => WEIGHTS[k]), 'every item has odds and every odds entry is an item');
  // the real draw, through Arcade._roll with a 12-car order
  const T = trackOf('lakeside-park');
  const A = mkArcade(T);
  const cars = Array.from({ length: 12 }, (_, k) => { const c = makeCar(T, 10 + k * 4, 0); c.laps = 0; c.s = 1000 - k * 20; return c; });
  A.reset(cars); A._order = A.order(cars);
  const tally = (c) => { const n = {}; for (let k = 0; k < 3000; k++) { const id = A._roll(c, cars); n[id] = (n[id] || 0) + 1; } return n; };
  const lead = tally(A._order[0]), last = tally(A._order[11]);
  const sh = (n, ids) => ids.reduce((a, k) => a + (n[k] || 0), 0) / 3000;
  check(sh(lead, DEF) > 0.45 && sh(last, CATCH) > 0.5 && !lead.overdrive && (last.overdrive || 0) > 150,
    `drawn: leader ${(sh(lead, DEF) * 100).toFixed(0)}% defensive, last ${(sh(last, CATCH) * 100).toFixed(0)}% catch-up (${last.overdrive} Overdrive in 3000)`);
  A.dispose();
}

// ---------- Overdrive ----------
console.log('\n== Overdrive');
{
  const T = trackOf('lakeside-park');
  const A = mkArcade(T, { tickFx: true });
  const a = makeCar(T, 40, 0), b = makeCar(T, 40, 0);
  a.player = true; a.item = 'overdrive'; a.itemCount = 1;
  A.reset([a, b]); a.item = 'overdrive'; a.itemCount = 1;
  A.use(a);
  check(a.fx.overdrive > 0 && a.fx.surge > 0, 'Overdrive switches on with a surge');
  b.x = a.x + Math.cos(a.h) * 2.5; b.z = a.z + Math.sin(a.h) * 2.5; b.h = a.h; b.v = 30; a.v = 35;
  const v0 = b.v;
  A.update(1 / 60, [a, b], 10);
  check(A.stats.knocks === 1 && b.v < v0 && (A.stats.hits.overdrive || 0) === 1, `a rival it touches is barged aside (${v0} -> ${b.v.toFixed(1)} m/s)`);
  a.cells = 5;
  const before = a.cells;
  A._updateProjectiles(0, [a, b]);
  check(A._absorb(a, b, 'cannon') && a.cells === before && a.fx.overdrive > 0, 'hits just bounce off while it lasts (no cells lost)');
  A.dispose();
}

// ---------- commentary ----------
console.log('\n== commentary');
{
  const banks = ['overdrive', 'overdrive_you', 'hit_overdrive', 'slide_boost', 'slide_boost_you', 'launch_boost', 'launch_boost_you', 'cell_haul', 'cell_haul_you'];
  check(banks.every((b) => (BANKS[b]?.length || 0) >= 2), `new line banks exist (${banks.map((b) => BANKS[b]?.length || 0).join(' ')})`);
  const copied = /mushroom|star power|blue shell|banana|coin|kart/i;
  check(!banks.some((b) => BANKS[b].some((l) => copied.test(l))), 'the new lines use only Apex Line names');
  const T = trackOf('lakeside-park');
  const cars = ['Reyes', 'You', 'Okafor', 'Lind'].map((name, k) => ({ name, player: name === 'You', kind: 'car', livery: { main: 0x3366ff + k * 0x1100 },
    s: 2000 - k * 400, laps: 0, v: 20, h: 0, idx: 0, x: 0, z: 0, lastLap: NaN, lapStart: 0, finished: false, wingDamage: 0, damage: 0, fallen: 0, impact: null }));
  const com = new Commentary({ seed: 3 });
  com.reset({ cars, T, circuit: circOf('lakeside-park'), totalLaps: 3, arcade: true });
  const [lead, you] = cars;
  const progress = (c) => c.laps * T.L + c.s;
  let t = 0;
  const run = (secs) => { for (let k = 0; k < secs * 60; k++) { t += 1 / 60; for (const c of cars) { c.s = (c.s + c.v / 60) % T.L; } com.update(1 / 60, { state: 'race', raceT: t, progress, finishOrder: [] }); } };
  run(30);
  const said = (re) => com.log.filter((l) => re.test(l.bank));
  com.event({ type: 'use', by: you, item: 'overdrive' }); run(4);
  com.event({ type: 'boost', by: you, item: 'slide2' }); run(4);
  com.event({ type: 'boost', by: you, item: 'slide2' }); run(4);   // 4 s later: too soon to say it again
  com.event({ type: 'haul', by: lead, item: 'cell' }); run(4);
  com.event({ type: 'boost', by: cars[3], item: 'slide1' }); run(4);   // tier 1: not news
  console.log(com.log.filter((l) => /overdrive|slide_boost|cell_haul/.test(l.bank)).map((l) => `  [${l.t.toFixed(1)}] ${l.name}: ${l.text}`).join('\n'));
  check(said(/^overdrive_you$/).length === 1, 'your Overdrive is called');
  check(said(/^slide_boost_you$/).length === 1, 'a big slide boost is called, once (no repeat within 15 s)');
  if (!said(/^cell_haul$/).length) console.log('  dropped:', JSON.stringify(com.dropped.filter((d) => /haul/.test(d.bank))), com.dropped.length, 'order', com.order?.map((c) => c.name));
  check(said(/^cell_haul$/).length === 1, "the leader's full haul of Charge Cells is called");
  check(said(/^slide_boost$/).length === 0, 'a small (tier 1) slide boost is not news');
}

// ---------- AI races with everything on ----------
console.log('\n== AI races (8 rivals, 2 laps, every vehicle)');
const RACES = [['marina-quay', 'car'], ['rani-bagh', 'bike'], ['cape-point', 'truck'], ['red-gum-downs', 'stock'], ['lakeside-park', 'car']];
const agg = { uses: {}, cells: 0, slide1: 0, slide2: 0, laps: 0, launch: 0, bog: 0 };
for (const [id, kind] of RACES) {
  const T = trackOf(id);
  const A = mkArcade(T, { seed: 99 });
  const N = 8, LAPS = 2;
  const rnd = mulberry32(id.length * 31 + kind.length);
  const cars = Array.from({ length: N }, (_, k) => {
    const g = gridSlot(T, k), c = makeCar(T, g.i, g.lat, kind);
    Object.assign(c, { drv: { skill: +(0.97 - 0.015 * k).toFixed(3), lane: (k % 3 - 1) * 0.6 }, laps: -1, check: true, prevS: c.s,
      slowT: 0, maxSlow: 0, finished: false, name: `${kind}${k}`, launch: { react: 0.12 + rnd() * 0.3, grip: 0.72 + rnd() * 0.28, calm: 6 + rnd() * 6 } });
    return c;
  });
  A.reset(cars);
  const dt = 1 / 120;
  let t = 0, nan = false;
  while (t < 600 && cars.some((c) => !c.finished)) {
    for (const c of cars) {
      const lane = c.drv.lane + aiHazardOffset(c, T, A, c.drv.lane);
      let inp = aiInput(c, T, { skill: c.finished ? c.drv.skill * 0.75 : c.drv.skill, lane }, cars);
      if (t < c.launch.react + 1.6) inp = t < c.launch.react ? { ...inp, throttle: 0, brake: 1 } : { ...inp, throttle: inp.throttle * c.launch.grip };
      stepCar(c, inp, dt, T);
      autoRecover(c, T, dt);
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) { c.laps++; c.check = false; if (c.laps >= LAPS && !c.finished) { c.finished = true; c.finishTime = t; } }
      c.prevS = c.s;
      if (!c.finished) { if (Math.abs(c.v) < 2 && t > 2) { c.slowT += dt; c.maxSlow = Math.max(c.maxSlow, c.slowT); } else c.slowT = 0; }
      if (!Number.isFinite(c.x) || !Number.isFinite(c.v)) nan = true;
    }
    collideCars(cars, dt);
    A.update(dt, cars, t);
    for (const c of cars) {
      if (!c.finished && (t > c.launch.calm || c.item === 'nitro' || c.item === 'shield') && aiItemDecision(c, cars, T, A)) A.use(c);
      if (!c.finished && t > c.launch.calm - 2 && aiShootDecision(c, cars, A)) A.shoot(c);
      c.impact = null;
    }
    t += dt;
  }
  const st = A.stats;
  for (const [k, v] of Object.entries(st.uses)) agg.uses[k] = (agg.uses[k] || 0) + v;
  agg.cells += st.cells; agg.slide1 += st.slide[1]; agg.slide2 += st.slide[2]; agg.laps += N * LAPS; agg.launch += st.launch.boost; agg.bog += st.launch.bog;
  const worst = Math.max(...cars.map((c) => c.maxSlow));
  const times = cars.filter((c) => c.finished).map((c) => c.finishTime);
  console.log(`  ${id} ${kind}: ${t.toFixed(0)} s, finish ${Math.min(...times).toFixed(1)}-${Math.max(...times).toFixed(1)} s; cells ${st.cells} (lost ${st.cellsLost}), slide boosts ${st.slide[1]}+${st.slide[2]}, launches ${st.launch.boost} boost / ${st.launch.bog} bog,` +
    ` knocks ${st.knocks}, over the ceiling ${st.capped.toFixed(1)} s, uses ${JSON.stringify(st.uses)}`);
  check(cars.every((c) => c.finished), `${id} ${kind}: all ${N} finish ${LAPS} laps`);
  check(worst <= 6, `${id} ${kind}: nobody stuck (longest under 2 m/s ${worst.toFixed(1)} s)`);
  check(!nan, `${id} ${kind}: no NaN`);
  check(st.cells >= N * LAPS * 1.5, `${id} ${kind}: rivals collect cells on their line (${st.cells}, ${(st.cells / (N * LAPS)).toFixed(1)} per car-lap)`);
  check(cars.every((c) => c.ammo <= GUN.max && c.cells <= CELL.max && c.vK <= 1 + BOOST.vCap + 1e-9), `${id} ${kind}: ammo, cells and top-speed bonus stay within their caps`);
  A.dispose();
}
{
  const perLap = (agg.slide1 + agg.slide2) / agg.laps;
  console.log(`  overall: ${(agg.cells / agg.laps).toFixed(1)} cells per car-lap, ${perLap.toFixed(2)} slide boosts per car-lap (${agg.slide2} tier 2), launches ${agg.launch} boost / ${agg.bog} bog, uses ${JSON.stringify(agg.uses)}`);
  check(perLap > 0.2 && perLap < 4, `rivals use slide boosts moderately (${perLap.toFixed(2)} per car-lap)`);
  check(agg.launch > 0 && agg.bog > 0, 'some rivals nail the launch, some bog down');
  check((agg.uses.nitro3 || 0) + (agg.uses.overdrive || 0) + (agg.uses.ammo || 0) > 0, 'rivals use the new items');
}

// ---------- Classic unchanged ----------
console.log('\n== Classic racing unchanged');
{
  // lap 2 of a lone AI driver (skill 0.95) before ARCADE BOOST (commit 7319ddc); Classic never sets vK / vCap / surge
  const BASE = { 'lakeside-park/car': 73.592, 'lakeside-park/bike': 82.558, 'lakeside-park/truck': 100.608, 'lakeside-park/stock': 87.392,
    'marina-quay/car': 80.317, 'marina-quay/bike': 86.808, 'marina-quay/truck': 105.625, 'marina-quay/stock': 93.758 };
  const got = {};
  for (const key of Object.keys(BASE)) {
    const [id, kind] = key.split('/');
    const T = trackOf(id);
    const c = makeCar(T, 5, 0, kind), drv = { skill: 0.95, lane: 0 };
    let t = 0, prevS = c.s, laps = 0, t1 = 0;
    while (t < 400 && laps < 2) { stepCar(c, aiInput(c, T, drv, [c]), 1 / 120, T); t += 1 / 120; if (prevS > T.L * 0.8 && c.s < T.L * 0.2) { laps++; if (laps === 1) t1 = t; } prevS = c.s; }
    got[key] = t - t1;
  }
  const worst = Math.max(...Object.keys(BASE).map((k) => Math.abs(got[k] - BASE[k])));
  check(worst < 0.05, `8 lap times (4 vehicles x 2 circuits) match the pre-Arcade-boost physics (worst ${worst.toFixed(3)} s)`);
}

process.exit(fails ? 1 : 0);
