// Headless checks for arcade mode (src/items.js): placement on every circuit, then 12-car AI races
// with items on two circuits. Run: node tests/arcade.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack, locate } from '../src/track.js';
import * as PH from '../src/physics.js';
import { aiInput , autoRecover } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { GRID_SLOTS, gridSlot } from '../src/grid.js';
import { Arcade, aiItemDecision, aiShootDecision, aiHazardOffset } from '../src/items.js';

const { makeCar, stepCar, collideCars } = PH;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// Physics hooks: the real ones when physics.js has them, else simple stand-ins.
const realSpin = typeof PH.spinOut === 'function', realHop = typeof PH.hop === 'function';
const spinOut = realSpin ? PH.spinOut : (c, k) => { c.yawRate += 3 * k; c.v *= 1 - 0.35 * k; };
const hop = realHop ? PH.hop : (c, k) => { c.air = 0.6 * k; c.airY = 0.8 * k; c.v *= 0.85; };
// Does stepCar count c.fx timers down? If not, Arcade does (tickFx).
const fxTicks = (() => {
  const T = buildTrack();
  const c = makeCar(T, 10, 0);
  c.fx = Object.assign(c.fx || {}, { nitro: 1 });
  stepCar(c, { throttle: 0, brake: 0, steer: 0 }, 0.1, T);
  return c.fx.nitro < 1;
})();
console.log(`physics: spinOut ${realSpin ? 'real' : 'stub'}, hop ${realHop ? 'real' : 'stub'}, fx timers ${fxTicks ? 'physics' : 'arcade'}`);

// Deterministic tests: Arcade.vrng (gun spread, hit wobble, particles) defaults to Math.random in live
// play; here every Arcade gets a seeded stream so a failure reproduces exactly.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const VSEED = +(process.env.ARCADE_SEED ?? 12345);
console.log(`vrng seed ${VSEED} (override with ARCADE_SEED)`);
const noop = () => {};
const stubFx = { impact: noop, parts: noop, sparks: { emit: noop }, smoke: { emit: noop } };

// ---------- placement on every circuit ----------
for (const circ of CIRCUITS) {
  const T = buildTrack(circ.layout, circ);
  const scene = new THREE.Scene();
  const A = new Arcade(scene, T, { spinOut, hop, effects: stubFx, tickFx: !fxTicks, vrng: mulberry32(VSEED) });
  const all = [
    ...A.pickups.map((p) => ['pickup', p.x, p.z]),
    ...A.props.map((o) => [o.kind, o.hx, o.hz]),
    ...A.oils.map((o) => ['oil', o.x, o.z]),
    ...A.pads.map((p) => ['pad', p.x, p.z]),
  ];
  const bad = [];
  for (const [kind, x, z] of all) {
    const loc = locate(T, x, z);
    const fromStart = Math.min(loc.s, T.L - loc.s);
    if (!(Math.abs(loc.lat) < T.hw - 1)) bad.push(`${kind} off asphalt lat ${loc.lat.toFixed(1)}`);
    if (!(fromStart >= 80)) bad.push(`${kind} ${fromStart.toFixed(0)} m from start`);
    // corner apexes: nothing within 3 m of the racing line
    if (Math.abs(T.curvS[loc.i]) > 0.008 && Math.abs(loc.lat - T.line[loc.i]) < 3) bad.push(`${kind} on apex line`);
  }
  const rows = A.pickups.length / 4;
  console.log(`  ${circ.id}: ${rows} drone rows, ${A.clusters.length} chicanes (${A.props.length} props), ${A.oils.length} oil, ${A.pads.length} pads`);
  check(rows >= 3 && rows <= 4, `${circ.id}: 3-4 pickup rows (${rows})`);
  check(A.clusters.length >= 2 && A.clusters.length <= 3, `${circ.id}: 2-3 cone/tyre clusters (${A.clusters.length})`);
  check(A.oils.length === 2, `${circ.id}: 2 oil patches (${A.oils.length})`);
  check(A.pads.length >= 4 && A.pads.length <= 6, `${circ.id}: 4-6 boost pads (${A.pads.length})`);
  check(bad.length === 0, `${circ.id}: all ${all.length} hazards/pickups on asphalt, clear of start and apexes${bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''}`);
  // deterministic
  const B = new Arcade(new THREE.Scene(), T, { spinOut, hop, effects: stubFx, vrng: mulberry32(VSEED) });
  check(JSON.stringify(B.pads.map((p) => [p.x, p.z])) === JSON.stringify(A.pads.map((p) => [p.x, p.z])), `${circ.id}: placement is deterministic`);
  A.dispose(); B.dispose();
}

// ---------- races with items ----------
const KEYS = ['x', 'z', 'h', 'v', 'vy', 'yawRate', 's', 'lat', 'damage'];
for (const id of ['lakeside-park', 'marina-quay']) {
  const circ = CIRCUITS.find((c) => c.id === id);
  console.log(`\n== ${circ.name}`);
  const T = buildTrack(circ.layout, circ);
  const scene = new THREE.Scene();
  const events = [];
  const A = new Arcade(scene, T, { spinOut, hop, effects: stubFx, tickFx: !fxTicks, onEvent: (e) => events.push(e), vrng: mulberry32(VSEED) });
  const skills = Array.from({ length: GRID_SLOTS }, (_, k) => +(0.97 - 0.01 * k).toFixed(2));   // full 12-car grid
  const cars = skills.map((skill, k) => {
    const g = gridSlot(T, k);
    const c = makeCar(T, g.i, g.lat);
    c.drv = { skill, lane: 0 }; c.baseLane = 0; c.laps = -1; c.check = true; c.prevS = c.s;
    c.slowT = 0; c.maxSlow = 0; c.finished = false; c.name = `car${k}`;
    return c;
  });
  A.reset(cars);
  const dt = 1 / 120, LAPS = 3;
  let t = 0, nanAt = null, earlyShot = false, badAmmo = false;
  while (t < 900 && cars.some((c) => !c.finished)) {
    for (const c of cars) {
      const off = aiHazardOffset(c, T, A, c.baseLane);
      const drv = { skill: c.finished ? c.drv.skill * 0.75 : c.drv.skill, lane: c.baseLane + off };
      stepCar(c, aiInput(c, T, drv, cars), dt, T);
      autoRecover(c, T, dt);
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) {
        c.laps++; c.check = false;
        if (c.laps >= LAPS && !c.finished) { c.finished = true; c.finishTime = t; }
      }
      c.prevS = c.s;
      if (!c.finished) {
        if (Math.abs(c.v) < 2) { c.slowT += dt; c.maxSlow = Math.max(c.maxSlow, c.slowT); } else c.slowT = 0;
      }
    }
    collideCars(cars, dt);
    A.update(dt, cars, t);
    for (const c of cars) {
      if (!c.finished && aiItemDecision(c, cars, T, A)) A.use(c);
      if (!c.finished && aiShootDecision(c, cars, A)) { if (t < 4) earlyShot = true; A.shoot(c); }
      if ((c.ammo ?? 0) > Arcade.GUN.max || (c.ammo ?? 0) < 0) badAmmo = true;   // Charge Cells top up past 20, to GUN.max
      c.impact = null;                       // main.js consumes impacts
      if (!nanAt) for (const k of KEYS) if (typeof c[k] === 'number' && !Number.isFinite(c[k])) nanAt = `${c.name}.${k} at t=${t.toFixed(2)}`;
    }
    t += dt;
  }
  const st = A.stats;
  const uses = Object.values(st.uses).reduce((a, b) => a + b, 0);
  const hits = Object.values(st.hits).reduce((a, b) => a + b, 0);
  console.log(`  race time ${t.toFixed(1)} s, pickups ${st.pickups}, uses ${uses}, hits ${hits}, blocked ${st.blocked}, hazard contacts ${st.hazardHits}, boost pads ${st.boosts}`);
  for (const k of Object.keys(Arcade.ITEMS)) {
    console.log(`    ${Arcade.ITEMS[k].name.padEnd(13)} used ${String(st.uses[k] || 0).padStart(3)}  hits ${String(st.hits[k] || 0).padStart(3)}`);
  }
  cars.forEach((c) => console.log(`    ${c.name}: laps ${c.laps}${c.finished ? `, finished ${c.finishTime.toFixed(1)} s` : ''}, longest slow ${c.maxSlow.toFixed(1)} s, damage ${(c.damage || 0).toFixed(2)}`));
  for (const c of cars) check(c.finished, `${id}: ${c.name} finished ${LAPS} laps`);
  check(st.pickups > 10, `${id}: pickups collected ${st.pickups} > 10`);
  check(uses > 10, `${id}: items used ${uses} > 10`);
  check(hits >= 3, `${id}: ${hits} item hits >= 3`);
  check(cars.every((c) => c.maxSlow <= 6), `${id}: no car stuck (longest ${Math.max(...cars.map((c) => c.maxSlow)).toFixed(1)} s under 2 m/s)`);
  console.log(`  guns: ${st.shots} rounds fired, ${st.gunHits} landed, ${st.hits.gun || 0} spins, ${st.reloads} lap reloads`);
  check(st.shots > 60, `${id}: guns fired (${st.shots} rounds)`);
  check(st.gunHits > 10, `${id}: rounds hit cars ahead (${st.gunHits})`);
  check(st.reloads >= 3, `${id}: magazines refill on a new lap (${st.reloads})`);
  check(!earlyShot && !badAmmo, `${id}: no firing in the first 4 s and ammo stays within 0..${Arcade.GUN.max}`);
  check(!nanAt, `${id}: no NaN in car state${nanAt ? ' (' + nanAt + ')' : ''}`);
  check(events.filter((e) => e.type === 'pickup').length === st.pickups && events.some((e) => e.type === 'hit'), `${id}: onEvent reports pickups and hits`);
  A.dispose();
}
process.exit(fails ? 1 : 0);
