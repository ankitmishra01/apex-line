// Pit stops (src/pits.js), headless: a forced stop at the right garage with service and release, repairs and
// refitted parts, the total time a stop costs, lap counting and positions through a lane that crosses the line,
// the limiter, the computer's decisions (boxes at >= 45% damage, not on the last lap unless crippled), two
// teammates queueing for one box, unsafe-release protection, the service hooks, optional tyre data, bikes and
// trucks, a circuit with no pit, and determinism.
// Run: node tests/pits.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { gridSlot } from '../src/grid.js';
import { CIRCUITS } from '../src/circuits.js';
import { Commentary } from '../src/commentary.js';
import { createPits, pitGeometry, registerPitService, wantsPit, pitIssue, pitAdvice, crippled, servicePlan, pitLimit, PITS, inPits } from '../src/pits.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;
const T = buildTrack();
const PIT = (s = 25, side = -1) => ({ side, s, len: 110, front: T.wall + 9.2 });

// One race: cars race (AI), the pits run exactly as main.js wires them, laps counted like main.js.
function mkCar(k, kind = 'car', extra = {}) {
  const g = gridSlot(T, k);
  const c = makeCar(T, g.i, g.lat, kind);
  return Object.assign(c, { name: `D${k}`, drv: { skill: 0.96 - 0.005 * k, lane: 0 }, laps: -1, check: true, prevS: c.s, box: k,
    finished: false, lapStart: 0, lapT: [] }, extra);
}
function race({ cars, pit = PIT(), totalLaps = 3, tmax = 600, hook = null, collide = true, pitsOn = true, input = null, com = null }) {
  const events = [];
  let t = 0;
  const pits = createPits(T, pitsOn ? pit : null, { boxes: 12, onEvent: (e) => { events.push({ ...e, t }); com?.event(e); } });
  com?.reset({ cars, T, circuit: CIRCUITS[0], totalLaps });
  let comT = 0;
  pits.reset(cars, { totalLaps });
  const fin = [];
  while (t < tmax && cars.some((c) => !c.finished)) {
    hook?.(t, cars, pits);
    for (const c of cars) {
      pits.update(c, dt, t, { racing: true });
      let inp = pits.driving(c) ? pits.input(c) : input?.(c, pits) || aiInput(c, T, c.drv, cars);
      inp = pits.limit(c, inp);
      c.input = inp;
      stepCar(c, inp, dt, T);
      pits.hold(c);
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) {
        c.laps++; c.check = false;
        if (c.laps >= 1) c.lapT.push(t - c.lapStart);
        c.lapStart = t;
        if (c.laps >= totalLaps && !c.finished) { c.finished = true; c.finishTime = t; fin.push(c); }
      }
      c.prevS = c.s;
    }
    if (collide) collideCars(cars, dt);
    t += dt;
    if (com && (comT += dt) >= 1 / 30) { com.update(comT, { state: 'race', raceT: t, progress: (c) => c.laps * T.L + c.s }); comT = 0; }
  }
  return { t, pits, events, fin };
}
const rel = (pits, c) => pits.g.rel(c.s);

// ---------------------------------------------------------------------------------------------
console.log('== geometry');
{
  const g = pitGeometry(T, PIT());
  check(g && g.rE0 < g.gapE[0] && g.gapE[0] < g.gapE[1] && g.gapE[1] < -55 && g.limIn < -55 && g.limOut > 55, `entry road ${g.rE0.toFixed(0)} m, wall gap ${g.gapE.map((x) => x.toFixed(0)).join('..')}, limiter ${g.limIn}..${g.limOut}`);
  check(g.mEntry(g.rE0) < T.hw && Math.abs(g.mEntry(g.rE1) - g.Lf) < 1e-6 && g.mEntry(g.gapE[1]) > T.wall, 'the entry road leaves the track edge and is through the pit wall before the lane starts');
  check(g.Lb - g.Lf > 3 && g.Lf - 1 > T.wall && g.Lb + 1.3 < g.F, `fast lane ${g.Lf.toFixed(1)} m, box line ${g.Lb.toFixed(1)} m, between the wall ${T.wall} and the garages ${g.F.toFixed(1)}`);
  check(pitGeometry(T, null) === null && !createPits(T, null).active, 'no pit: no geometry, inactive pits');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== a forced stop: right garage, service, release; repairs, parts and the service hook');
let hookCalls = [];
const unhook = registerPitService((c, plan) => hookCalls.push({ name: c.name, tyres: plan.tyres, body: plan.body }));
{
  const a = mkCar(0, 'car', { box: 7 });
  let serviceAt = null, releasedAt = null, outAt = null, phases = [];
  let hitMid = false;
  const r = race({ cars: [a], totalLaps: 2, hook: (t, cars, pits) => {
    if (!hitMid && a.laps === 0 && a.s > T.L * 0.5) {
      hitMid = true;
      a.damage = 0.32; a.wingDamage = 1; a.partsLost = { frontWing: true, rearWing: true, sidepodL: true }; a.wheelDamage = [0, 0.8, 0, 0]; a.wheelBend = [0, 0.8, 0, 0];
      pits.request(a, 'auto');
    }
    const ph = a.pit?.phase || '';
    if (phases[phases.length - 1] !== ph) phases.push(ph);
    if (ph === 'service' && !serviceAt) serviceAt = { t, rel: rel(pits, a), m: pits.g.o * a.lat, dmg: a.damage, wing: a.wingDamage };
    if (ph === 'release' && !releasedAt) releasedAt = { t, dmg: a.damage, wing: a.wingDamage, parts: Object.keys(a.partsLost).length, wd: a.wheelDamage, wb: a.wheelBend.slice() };
    if (ph === 'out' && !outAt) outAt = t;
  } });
  const g = r.pits.g, want = g.boxRel(7, 12);
  check(phases.join('>') === '>in>box>service>release>out>exit>', `phases ${phases.join(' > ')}`);
  check(serviceAt && Math.abs(serviceAt.rel - want) < 0.75 && Math.abs(serviceAt.m - g.Lb) < 0.1, `stopped at box 7 (rel ${serviceAt?.rel.toFixed(2)}, want ${want.toFixed(2)}; lateral ${serviceAt?.m.toFixed(2)})`);
  check(serviceAt && serviceAt.dmg > 0.3 && serviceAt.wing === 1, 'damaged on arrival');
  check(releasedAt && releasedAt.dmg === 0 && releasedAt.wing === 0 && releasedAt.parts === 0 && !releasedAt.wd && releasedAt.wb.every((x) => x === 0), 'after the stop: body and wing repaired, parts refitted, wheels straight');
  const sv = servicePlan({ kind: 'car', damage: 0.32, wingDamage: 1, partsLost: { frontWing: true, rearWing: true, sidepodL: true }, wheelDamage: [0, 0.8, 0, 0] }, 'auto');
  check(releasedAt && Math.abs(releasedAt.t - serviceAt.t - sv.total) < 0.05, `service took ${(releasedAt.t - serviceAt.t).toFixed(2)} s (plan ${sv.total.toFixed(2)} s: ${sv.items.map((i) => `${i.label} ${i.t}`).join(', ')})`);
  check(Math.abs(sv.bodyT - 0.32 * 10 * 1.5) < 1e-9 && sv.tyresT === 3 && sv.wingT === PITS.WING, 'service times: 1.5 s per 10% body damage, 3 s of tyres, a new wing');
  check(a.pit.stops === 1 && a.finished && a.laps === 2, `one stop, race finished (${a.laps} laps)`);
  check(hookCalls.length === 1 && hookCalls[0].tyres === true && hookCalls[0].body === true, `pitService hooks called once with { tyres: true } (${JSON.stringify(hookCalls)})`);
  check(r.events.map((e) => e.type).join(',') === 'pit_in,pit_stop,pit_service,pit_out', `events: ${r.events.map((e) => e.type).join(', ')}`);
  const out = r.events.find((e) => e.type === 'pit_out');
  check(out && out.secs > 10 && out.secs < 30 && out.stop > sv.total - 0.01, `pit_out carries the lane time ${out?.secs.toFixed(1)} s and the stop ${out?.stop.toFixed(1)} s`);
  // tyres only: the body damage stays
  const sv2 = servicePlan({ kind: 'car', damage: 0.4, wingDamage: 1 }, 'tyres');
  check(sv2.items.length === 1 && sv2.total === PITS.OVERHEAD + 3, `"Tyres only" skips the repairs (${sv2.total} s)`);
}
unhook();
{
  hookCalls = [];
  const a = mkCar(0);
  race({ cars: [a], totalLaps: 2, hook: (t, cars, pits) => { if (a.laps === 0 && a.s > T.L * 0.5 && !a.pit?.want && !a.pit?.stops && !a.pit?.phase) pits.request(a, 'tyres'); } });
  check(a.pit.stops === 1 && hookCalls.length === 0, 'unregistered hooks are not called');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== total pit loss (stop vs the same car not stopping)');
function lossRun(kind, dmg, doPit, plan = 'auto') {
  const a = mkCar(0, kind);
  let mark = null, set = false;
  const target = pitGeometry(T, PIT()).rX1 + 250;
  race({ cars: [a], totalLaps: 5, tmax: 400, collide: false, pitsOn: true, hook: (t, cars, pits) => {
    if (!set && a.laps === 0 && a.s > T.L * 0.5) { set = true; a.damage = dmg; if (doPit) pits.request(a, plan); }
    if (mark == null && a.laps === 1 && rel(pits, a) > target && rel(pits, a) < target + 60) { mark = t; a.finished = true; }
  } });
  return mark;
}
const losses = {};
for (const [kind, dmg, plan, lo, hi] of [['car', 0, 'tyres', 16, 21], ['car', 0.3, 'auto', 18, 25], ['bike', 0.2, 'auto', 16, 28], ['truck', 0.2, 'auto', 16, 28]]) {
  const loss = lossRun(kind, dmg, true, plan) - lossRun(kind, dmg, false);
  losses[`${kind}-${plan}-${dmg}`] = loss;
  check(loss > lo && loss < hi, `${kind}, ${Math.round(dmg * 100)}% damage, ${plan}: a stop costs ${loss.toFixed(1)} s (want ${lo}-${hi})`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== laps and positions through a lane that crosses the start/finish line');
for (const s0 of [25, -40, 70]) {
  const a = mkCar(0), b = mkCar(1);
  const g = pitGeometry(T, PIT(s0));
  const lineRel = g.rel(0);
  let worstBack = 0, worstJump = 0, prevP = null, inLaneCross = false, set = false;
  const prog = (c) => c.laps * T.L + c.s;
  const r = race({ cars: [a, b], pit: PIT(s0), totalLaps: 3, collide: false, hook: (t, cars, pits) => {
    if (!set && a.laps === 0 && a.s > T.L * 0.5) { set = true; pits.request(a, 'tyres'); }
    if (a.laps >= 0) {
      const p = prog(a);
      if (prevP != null) { worstBack = Math.max(worstBack, prevP - p); worstJump = Math.max(worstJump, p - prevP); }
      prevP = p;
    }
    if (inPits(a) && Math.abs(rel(pits, a) - lineRel) < 2 && pits.g.o * a.lat > T.hw + 1) inLaneCross = true;
  } });
  check(lineRel > g.rE1 - 40 && lineRel < g.rX0 && inLaneCross, `pit centre s=${s0}: the line is ${lineRel.toFixed(0)} m from the pit centre, in the pit lane / entry road, and the pitting car crossed it there off the track`);
  check(a.laps === 3 && b.laps === 3 && a.lapT.length === 3 && a.finished && b.finished, `both finish 3 laps (${a.laps}, ${b.laps}), no extra or missing lap`);
  check(worstBack < 1 && worstJump < 1.5, `race progress never goes backwards more than the box snap (${worstBack.toFixed(2)} m) or jumps (${worstJump.toFixed(2)} m per step)`);
  const slowest = Math.max(...a.lapT), fastest = Math.min(...a.lapT);
  check(slowest - fastest > 12 && a.pit.stops === 1 && r.fin[0] === b, `the stop lap is slower by ${(slowest - fastest).toFixed(1)} s and the car that stopped finishes behind (${r.fin.map((c) => c.name).join(', ')})`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== the limiter holds (computer and keyboard, car / bike / truck)');
for (const kind of ['car', 'bike', 'truck']) {
  const a = mkCar(0, kind, { player: true });
  let vmax = 0, vmaxKeys = 0, set = false;
  // keyboard: after the stop you drive out yourself, flat out, pure pursuit on the fast lane
  const keys = (c, pits) => {
    if (!inPits(c)) return null;
    const g = pits.g, p = pits.point(rel(pits, c) + 12, g.Lf);
    const a2 = Math.atan2(p.z - c.z, p.x - c.x) - c.h;
    return { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(a2), Math.cos(a2)) * 3)) };
  };
  race({ cars: [a], totalLaps: 2, input: keys, hook: (t, cars, pits) => {
    if (!set && a.laps === 0 && a.s > T.L * 0.5) { set = true; pits.request(a, 'tyres'); }
    const r = rel(pits, a);
    if (a.pit?.lim && r > pits.g.limIn + 8) { vmax = Math.max(vmax, a.v); if (a.pit.phase === 'exit' && !a.pit.auto) vmaxKeys = Math.max(vmaxKeys, a.v); }
  } });
  const lim = pitLimit(a);
  check(vmax > lim - 1.5 && vmax < lim + 0.5 && vmaxKeys > lim - 1.5 && vmaxKeys < lim + 0.5, `${kind}: limit ${(lim * 3.6).toFixed(0)} km/h, max in the lane ${(vmax * 3.6).toFixed(1)} km/h, flat out on the keys ${(vmaxKeys * 3.6).toFixed(1)} km/h`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== the computer decides');
{
  check(wantsPit({ damage: 0.46, laps: 0 }, 3) && !wantsPit({ damage: 0.44, laps: 0 }, 3), 'damage >= 45% boxes, below does not');
  check(wantsPit({ damage: 0, wingDamage: 1, laps: 0, kind: 'car' }, 3) && wantsPit({ damage: 0, partsLost: { wheelFL: true }, laps: 0 }, 3) && wantsPit({ damage: 0, wheelDamage: [0, 0.7, 0, 0], laps: 0 }, 3), 'a lost front wing, a lost or badly bent wheel box');
  check(!wantsPit({ damage: 0.5, laps: 2 }, 3) && wantsPit({ damage: 0.8, laps: 2 }, 3) && wantsPit({ damage: 0, laps: 2, partsLost: { wheelRR: true } }, 3), 'not on the last lap unless crippled');
  check(!wantsPit({ damage: 0.5, laps: 0 }, 1) && wantsPit({ damage: 0.9, laps: 0 }, 1), 'a 1-lap race: only a crippled car stops');
  check(pitIssue({ damage: 0 }) === null && pitIssue({ damage: 0, tyres: [{ wear: 0.2 }, { wear: 0.85 }] }) === 'tyres' && pitIssue({ damage: 0, tyres: { wheels: [{ wear: 0.1, puncture: true }] } }) === 'puncture',
    'c.tyres is optional: worn (>= 0.8) and punctured tyres are reasons when it exists');
  check(crippled({ damage: 0, tyres: [{ puncture: 1 }] }) && wantsPit({ damage: 0, laps: 2, tyres: [{ puncture: 1 }] }, 3), 'a puncture is crippling: it boxes on the last lap');
  check(/Damage 40%/.test(pitAdvice({ damage: 0.4 }) || '') && pitAdvice({ damage: 0.1 }) === null && pitAdvice({ damage: 0.4, pit: { phase: '', want: true } }) === null, `pitAdvice: "${pitAdvice({ damage: 0.4 })}", null when fine or already boxing`);

  // a full race: one car damaged to 50% on lap 1 boxes; one damaged on the last lap does not; one crippled there does
  const cars = Array.from({ length: 8 }, (_, k) => mkCar(k));
  const hurt = cars[3], late = cars[5], wreck = cars[6];
  const done = new Set();
  const com = new Commentary({ seed: 3 });
  const r = race({ cars, totalLaps: 3, com, hook: (t, cs) => {
    if (!done.has(hurt) && hurt.laps === 0 && hurt.s > T.L * 0.3) { done.add(hurt); hurt.damage = 0.5; }
    if (!done.has(late) && late.laps === 2 && late.s > T.L * 0.3) { done.add(late); late.damage = 0.55; }
    if (!done.has(wreck) && wreck.laps === 2 && wreck.s > T.L * 0.3) { done.add(wreck); wreck.damage = 0.85; }
  } });
  check(hurt.pit.stops === 1 && hurt.damage < 0.05, `AI at 50% damage boxed (${hurt.pit.stops} stop) and was repaired (${hurt.damage.toFixed(2)})`);
  check(late.pit.stops === 0 && late.damage > 0.5, `AI damaged on the last lap stays out (${late.pit.stops} stops)`);
  check(wreck.pit.stops === 1, `AI crippled (85%) on the last lap still boxes (${wreck.pit.stops} stop)`);
  check(cars.every((c) => c.finished && c.laps === 3) && r.fin.length === 8 && new Set(r.fin).size === 8, `every car finishes, results complete (${r.fin.map((c) => c.name + (c.pit.stops ? '*' : '')).join(' ')})`);
  check(cars.filter((c) => c !== hurt && c !== wreck).every((c) => c.pit.stops === 0), 'nobody else stopped');
  const pitLines = com.log.filter((l) => /^(pit_|c_pit_)/.test(l.bank));
  check(pitLines.some((l) => /pit_in/.test(l.bank)) && pitLines.some((l) => /pit_stop/.test(l.bank)), `commentary calls the stops (${pitLines.map((l) => `"${l.text}"`).join(' ')})`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== two teammates queue for one box');
{
  const a = mkCar(0, 'car', { box: 6 }), b = mkCar(1, 'car', { box: 6 });
  let set = false, overlap = false, bQueued = false, aRelease = null, bService = null, bWaitStopped = false;
  race({ cars: [a, b], totalLaps: 2, hook: (t, cars, pits) => {
    if (!set && a.laps === 0 && a.s > T.L * 0.5 && b.s > T.L * 0.45) { set = true; pits.request(a, 'full'); pits.request(b, 'full'); a.damage = 0.4; b.damage = 0.2; }
    const pa = a.pit?.phase, pb = b.pit?.phase;
    if ((pa === 'service' || pa === 'release') && (pb === 'service' || pb === 'release')) overlap = true;
    if (b.pit?.queued) bQueued = true;
    if (b.pit?.queued && Math.abs(b.v) < 0.3 && pa === 'service') bWaitStopped = true;
    if (pa === 'out' && aRelease == null) aRelease = t;
    if (pb === 'service' && bService == null) bService = t;
  } });
  check(a.pit.stops === 1 && b.pit.stops === 1, `both stopped once (${a.pit.stops}, ${b.pit.stops})`);
  check(bQueued && bWaitStopped && !overlap && aRelease != null && bService > aRelease, `the second car waited short of the box (${bQueued}, stopped ${bWaitStopped}) and was served after the first left (${aRelease?.toFixed(1)} s -> ${bService?.toFixed(1)} s)`);
  check(a.damage === 0 && b.damage === 0 && a.finished && b.finished, 'both repaired and finished');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== unsafe-release protection');
{
  const a = mkCar(0, 'car', { box: 3 }), c = mkCar(2, 'car', { box: 11 });
  let set = false, forced = false, heldSeen = 0, outRel = null, cRelAtOut = null, cPassed = null;
  race({ cars: [a, c], totalLaps: 2, collide: false, hook: (t, cars, pits) => {
    if (!set && a.laps === 0 && a.s > T.L * 0.5) { set = true; pits.request(a, 'tyres'); }
    const g = pits.g, br = g.boxRel(3, 12);
    // c follows about 25 s behind, boxing for the last garage: it drives past a's box in the fast lane
    if (set && !c.pit?.want && !c.pit?.phase && !c.pit?.stops && a.pit?.phase === 'service') pits.request(c, 'tyres');
    // hold a's stop until c is right there, then let it finish
    if (a.pit?.phase === 'service') {
      const rc = rel(pits, c);
      if (c.pit?.phase && rc > br - 20 && rc < br - 4 && !forced) { forced = true; a.pit.el = a.pit.sv.total; }
      else if (!forced) a.pit.el = Math.min(a.pit.el, a.pit.sv.total - 0.2);
    }
    if (a.pit?.phase === 'release') heldSeen = Math.max(heldSeen, a.pit.held);
    if (a.pit?.phase === 'out' && outRel == null) { outRel = br; cRelAtOut = rel(pits, c); }
    if (cPassed == null && c.pit?.phase && rel(pits, c) > br + 5) cPassed = t;
  } });
  check(forced && heldSeen > 0.2, `service ended with a car coming down the fast lane: held in the box ${heldSeen.toFixed(2)} s`);
  check(cRelAtOut != null && cRelAtOut > outRel + 4, `released only once it had passed (it was ${(cRelAtOut - outRel).toFixed(1)} m past the box)`);
  check(a.pit.stops === 1 && c.pit.stops === 1 && a.finished && c.finished, 'both stops completed');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== bikes and trucks');
for (const kind of ['bike', 'truck']) {
  const a = mkCar(0, kind, { box: 4 });
  let set = false, upright = true, stand = 0, at = null;
  const r = race({ cars: [a], totalLaps: 2, hook: (t, cars, pits) => {
    if (!set && a.laps === 0 && a.s > T.L * 0.5) { set = true; a.damage = 0.3; pits.request(a, 'auto'); }
    if (a.pit?.phase === 'service') {
      if (kind === 'bike') { upright = upright && Math.abs(a.lean) < 1e-9; stand = Math.max(stand, a.stoppie); }
      if (!at) at = { rel: rel(pits, a), m: pits.g.o * a.lat };
    }
  } });
  const g = r.pits.g, sv = servicePlan({ kind, damage: 0.3 }, 'auto');
  check(a.pit.stops === 1 && a.damage === 0 && a.finished && at && Math.abs(at.rel - g.boxRel(4, 12)) < 0.75, `${kind}: stopped in its box, repaired, finished`);
  if (kind === 'bike') check(upright && stand > 0.1 && sv.tyresT === 2 * PITS.BIKE_WHEEL && sv.tyresT > PITS.TYRES.car, `bike: upright on its rear stand (${stand.toFixed(2)}), two wheels take ${sv.tyresT} s`);
  else check(sv.tyresT === PITS.TYRES.truck && PITS.APP.truck > PITS.APP.car && pitLimit(a) < pitLimit({ kind: 'car' }), `truck: ${sv.tyresT} s of tyres, a longer box, ${(pitLimit(a) * 3.6).toFixed(0)} km/h limit`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== crew');
{
  const a = mkCar(0, 'car', { box: 2 });
  let set = false, near = null, homeBefore = null;
  race({ cars: [a], totalLaps: 2, hook: (t, cars, pits) => {
    if (!set && a.laps === 0 && a.s > T.L * 0.5) { set = true; pits.request(a, 'tyres'); homeBefore = pits.crewTargets(cars).size; }
    if (a.pit?.phase === 'service' && a.pit.el > 1.5 && !near) {
      const m = pits.crewTargets(cars).get(2);
      near = m && ['lolli', 'jackF', 'jackR', 'gun0', 'gun1', 'gun2', 'gun3', 'tyre0', 'wing'].every((r) => m[r] && Math.hypot(m[r][0] - a.x, m[r][1] - a.z) < 4.5);
    }
  } });
  check(homeBefore === 0 && near, 'crew targets: nobody out before the stop; lollipop, both jacks, four guns, tyre carriers and the wing man round the car during it (PITCREW)');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== no pit on this circuit, and determinism');
{
  const run = (pitsOn) => {
    const cars = Array.from({ length: 6 }, (_, k) => mkCar(k));
    race({ cars, totalLaps: 2, pitsOn, hook: (t, cs) => { if (t > 30 && t < 30.01) cs[2].damage = 0.6; } });
    return cars.map((c) => [c.x.toFixed(6), c.z.toFixed(6), c.laps, c.finishTime?.toFixed(4), c.pit?.stops ?? null, c.damage.toFixed(4)].join('|')).join(';');
  };
  const none = run(false);
  const cars = Array.from({ length: 6 }, (_, k) => mkCar(k));
  const rr = race({ cars, totalLaps: 2, pitsOn: false, hook: (t, cs) => { if (t > 30 && t < 30.01) cs[2].damage = 0.6; } });
  check(!rr.pits.active && !rr.pits.enabled && rr.events.length === 0 && cars.every((c) => !c.pit && !c.pitBounds), 'no pit: no pit state, no events, no lane walls');
  check(cars[2].damage > 0.55 && cars[2].finished, 'a damaged car there just races on');
  // the same race without the pits module at all
  const bare = Array.from({ length: 6 }, (_, k) => mkCar(k));
  let t = 0;
  while (t < 600 && bare.some((c) => !c.finished)) {
    if (t > 30 && t < 30.01) bare[2].damage = 0.6;
    for (const c of bare) {
      const inp = aiInput(c, T, c.drv, bare); c.input = inp; stepCar(c, inp, dt, T);
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) { c.laps++; c.check = false; if (c.laps >= 2 && !c.finished) { c.finished = true; c.finishTime = t; } }
      c.prevS = c.s;
    }
    collideCars(bare, dt); t += dt;
  }
  const sig = (cs) => cs.map((c) => [c.x.toFixed(6), c.z.toFixed(6), c.laps, c.finishTime?.toFixed(4), c.damage.toFixed(4)].join('|')).join(';');
  check(sig(bare) === sig(cars), 'with no pit the race is identical to one without the pits module');
  const p1 = run(true), p2 = run(true);
  check(p1 === p2 && p1 !== none, 'with pits: the same race twice gives identical results (and differs: the damaged car boxed)');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== every circuit: a stop completes');
for (const circ of CIRCUITS) {
  const TT = buildTrack(circ.layout, circ);
  // the pit is where world.js would put it: try the same candidates and take the first with room behind the wall
  let pit = null;
  for (const [o, sc] of [[-1, 25], [1, 25], [-1, 115], [1, 115], [-1, -140], [1, -140]]) {
    const cand = { side: o, s: sc, len: 110, front: TT.wall + 9.2 };
    const g = pitGeometry(TT, cand);
    let ok = true;
    for (let r = g.rE0; r <= g.rX1 && ok; r += 6) {
      const i = Math.floor(((((sc + r) % TT.L) + TT.L) % TT.L) / TT.ds) % TT.n;
      if (Math.abs(TT.curvS[i]) > 0.02) ok = false;
      for (let j = 0; j < TT.n && ok; j += 3) {
        let sep = Math.abs(TT.s[j] - TT.s[i]); sep = Math.min(sep, TT.L - sep);
        if (sep < 250) continue;
        const x = TT.px[i] + TT.nx[i] * o * g.F, z = TT.pz[i] + TT.nz[i] * o * g.F;
        if (Math.hypot(x - TT.px[j], z - TT.pz[j]) < TT.wall + 2) ok = false;
      }
    }
    if (Math.abs(TT.curvS[Math.floor((((sc % TT.L) + TT.L) % TT.L) / TT.ds)]) > 0.0016) ok = false;
    if (ok) { pit = cand; break; }
  }
  if (!pit) { console.log(`  ${circ.id}: no clear pit site in this headless check, skipped`); continue; }
  const g0 = gridSlot(TT, 0), a = makeCar(TT, g0.i, g0.lat, 'car');
  Object.assign(a, { drv: { skill: 0.95, lane: 0 }, laps: -1, check: true, prevS: a.s, box: 5, finished: false });
  const pits = createPits(TT, pit, { boxes: 12 });
  pits.reset([a], { totalLaps: 2 });
  let t = 0, set = false;
  while (t < 500 && !a.finished) {
    if (!set && a.laps === 0 && a.s > TT.L * 0.5) { set = true; a.damage = 0.3; pits.request(a, 'auto'); }
    pits.update(a, dt, t, { racing: true });
    let inp = pits.driving(a) ? pits.input(a) : aiInput(a, TT, a.drv, [a]);
    inp = pits.limit(a, inp); stepCar(a, inp, dt, TT); pits.hold(a);
    if (a.s > TT.L * 0.4 && a.s < TT.L * 0.6) a.check = true;
    if (a.prevS > TT.L * 0.8 && a.s < TT.L * 0.2 && a.check) { a.laps++; a.check = false; if (a.laps >= 2) a.finished = true; }
    a.prevS = a.s; t += dt;
  }
  check(a.pit?.stops === 1 && a.damage === 0 && a.finished, `${circ.id}: stop completed (${a.pit?.stops} stop, ${t.toFixed(0)} s)`);
}

console.log(`\n${fails ? fails + ' FAILED' : 'all pit checks passed'}`);
process.exit(fails ? 1 : 0);
