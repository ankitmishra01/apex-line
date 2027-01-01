// PITCREW: the pit stop acted out (src/pitcrew.js + pits.js + people.js), headless.
//   - every class (car, stock car, truck, bike) leaves its box with damage 0, parts refitted, wheels straight
//     and fresh tyres; stock cars have their own timing (heavier wheels, lower limit, no front wing)
//   - the crew walks from the garage to the car, works at its stations, and walks back (people.js with three.js)
//   - the vehicle is jacked up, each wheel comes off and a new one goes on, a lost front wing is replaced, and
//     every value stays finite; the meshes are handed back untouched after the stop
//   - no stops at all in time trial and qualifying (pits disabled)
//   - the HUD line and the booth's lines for a stop
// Run: node tests/pitcrew.mjs
import * as THREE from '../vendor/three.module.js';
import { setQuality } from '../src/quality.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { gridSlot } from '../src/grid.js';
import { CIRCUITS } from '../src/circuits.js';
import { Commentary } from '../src/commentary.js';
import { createPits, servicePlan, pitLimit, PITS } from '../src/pits.js';
import { CREW_ROLES, crewRoles, crewStations, vehiclePose, poseVehicle, newMember, stepMember, stopSummary, spokenWork, workList, LAYOUT } from '../src/pitcrew.js';
import { buildTrackPeople } from '../src/people.js';
import { buildCarMesh, updateCarMesh } from '../src/carMesh.js';
import { buildStockMesh, updateStockMesh } from '../src/stockMesh.js';
import { buildTruckMesh, updateTruckMesh } from '../src/truckMesh.js';
import { buildBikeMesh, updateBikeMesh } from '../src/bikeMesh.js';
import { readFileSync } from 'node:fs';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const fin = (x) => Number.isFinite(x);
const dt = 1 / 120;
const T = buildTrack();
const PIT = { side: -1, s: 25, len: 110, front: T.wall + 9.2 };
const LIV = { main: 0xff6a13, accent: 0x161616, helmet: 0xffd400, number: 9 };
const MESH = { car: [buildCarMesh, updateCarMesh], stock: [buildStockMesh, updateStockMesh], truck: [buildTruckMesh, updateTruckMesh], bike: [buildBikeMesh, updateBikeMesh] };

function mkCar(k, kind = 'car', extra = {}) {
  const g = gridSlot(T, k);
  const c = makeCar(T, g.i, g.lat, kind);
  return Object.assign(c, { name: `D${k}`, livery: { main: 0x2050a0 + k }, drv: { skill: 0.96 - 0.005 * k, lane: 0 }, laps: -1, check: true, prevS: c.s, box: k,
    finished: false, lapStart: 0 }, extra);
}
function race({ cars, totalLaps = 2, tmax = 400, hook = null, enabled = true, com = null, people = null, frame = null }) {
  let t = 0, comT = 0;
  const events = [];
  const pits = createPits(T, PIT, { boxes: 12, onEvent: (e) => { events.push({ ...e, t }); com?.event(e); } });
  com?.reset({ cars, T, circuit: CIRCUITS[0], totalLaps });
  pits.reset(cars, { totalLaps, enabled });
  while (t < tmax && cars.some((c) => !c.finished)) {
    hook?.(t, cars, pits);
    for (const c of cars) {
      pits.update(c, dt, t, { racing: true });
      let inp = pits.driving(c) ? pits.input(c) : aiInput(c, T, c.drv, cars);
      inp = pits.limit(c, inp);
      c.input = inp;
      stepCar(c, inp, dt, T);
      pits.hold(c);
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) {
        c.laps++; c.check = false; c.lapStart = t;
        if (c.laps >= totalLaps && !c.finished) { c.finished = true; c.finishTime = t; }
      }
      c.prevS = c.s;
    }
    collideCars(cars, dt);
    people?.setCrews(pits.crewTargets(cars, people.crewRoles), dt);
    frame?.(t, cars, pits);
    t += dt;
    if (com && (comT += dt) >= 1 / 30) { com.update(comT, { state: 'race', raceT: t, progress: (c) => c.laps * T.L + c.s }); comT = 0; }
  }
  return { t, pits, events };
}
// damage a car the way a crash does: body, parts, bent / lost wheels, worn and punctured tyres
function wreck(c) {
  c.damage = 0.38;
  c.partsLost = c.kind === 'car' ? { frontWing: true, rearWing: true, wheelFL: true } : c.kind === 'stock' ? { rearWing: true, panelL: true } : c.kind === 'bike' ? { fairing: true } : { bumper: true };
  if (c.kind === 'car') c.wingDamage = 1;
  c.wheelDamage = c.kind === 'bike' ? [0.5, 0] : [0, 0.7, 0, 0.3];
  c.wheelBend = c.kind === 'bike' ? [0.5, 0, 0, 0] : [0, 0.7, 0, 0.3];
  for (let w = 0; w < c.tyres.n; w++) { c.tyres.wear[w] = 0.85; c.tyres.flat[w] = 0.3; }
  c.tyres.punct[0] = 1;
}

// ---------------------------------------------------------------------------------------------
console.log('== every class: a real stop (repairs + fresh tyres), acted out on the mesh');
setQuality('high');
for (const kind of ['car', 'stock', 'truck', 'bike']) {
  const a = mkCar(0, kind, { box: 3 });
  const [build, upd] = MESH[kind];
  const mesh = build(LIV), d = mesh.userData;
  const groups = kind === 'bike' ? [d.frontSpin, d.rearSpin] : d.wheels.map((w) => w.pivot);
  const base = groups.map((g) => g.position.clone());
  const wingBase = kind === 'car' ? d.parts.frontWing.position.clone() : null;
  let hit = false, atRelease = null, svAt = null, finite = true, maxLift = 0, liftOk = true;
  const hidden = groups.map(() => false), fitted = groups.map(() => false), moved = groups.map(() => false);
  let wingHidden = false, wingBack = false, afterOk = null;
  race({ cars: [a], hook: (t, cars, pits) => {
    if (!hit && a.laps === 0 && a.s > T.L * 0.5) { hit = true; wreck(a); pits.request(a, 'auto'); }
  }, frame: (t, cars, pits) => {
    const ph = a.pit?.phase || '';
    upd(mesh, a);
    const pose = pits.vehiclePose(a);
    poseVehicle(mesh, kind, pose);
    if (ph === 'service') {
      if (!svAt) svAt = { sv: a.pit.sv, dmg: a.damage };
      const lift = mesh.position.y - (a.airY || 0);
      maxLift = Math.max(maxLift, lift);
      if (lift < -1e-9 || lift > LAYOUT[kind].lift + 1e-9) liftOk = false;
      if (!pose || !fin(pose.lift) || pose.wheels.some((w) => !fin(w.out))) finite = false;
      groups.forEach((g, k) => {
        if (!g.visible) hidden[k] = true;
        if (hidden[k] && g.visible) fitted[k] = true;
        if (g.position.distanceTo(base[k]) > 0.1) moved[k] = true;
        if (![g.position.x, g.position.y, g.position.z].every(fin)) finite = false;
      });
      if (kind === 'car') { if (!d.parts.frontWing.visible) wingHidden = true; if (wingHidden && d.parts.frontWing.visible) wingBack = true; }
    }
    if (ph === 'release' && !atRelease) atRelease = { dmg: a.damage, wing: a.wingDamage || 0, parts: Object.keys(a.partsLost || {}).length, wd: a.wheelDamage, wb: [...(a.wheelBend || [])],
      wear: Math.max(...a.tyres.wear), punct: Math.max(...a.tyres.punct), flat: Math.max(...a.tyres.flat) };
    if (ph === 'exit' && !afterOk) afterOk = groups.every((g, k) => g.visible && g.position.distanceTo(base[k]) < 1e-9) && (!wingBase || (d.parts.frontWing.visible && d.parts.frontWing.position.distanceTo(wingBase) < 1e-9))
      && Math.abs(mesh.position.y - (a.airY || 0)) < 1e-9;
  } });
  check(svAt && svAt.dmg > 0.3 && atRelease, `${kind}: stopped damaged (${svAt?.dmg.toFixed(2)}), served and released`);
  check(atRelease && atRelease.dmg === 0 && atRelease.wing === 0 && atRelease.parts === 0 && !atRelease.wd && atRelease.wb.every((x) => x === 0),
    `${kind}: after the stop damage 0, wing 0, parts refitted, wheels straight (${JSON.stringify(atRelease && { dmg: atRelease.dmg, parts: atRelease.parts, wb: atRelease.wb })})`);
  check(atRelease && atRelease.wear === 0 && atRelease.punct === 0 && atRelease.flat === 0, `${kind}: fresh tyres (wear ${atRelease?.wear}, puncture ${atRelease?.punct}, flat spots ${atRelease?.flat})`);
  check(finite && liftOk && (kind === 'bike' ? maxLift === 0 : maxLift > LAYOUT[kind].lift * 0.95), `${kind}: jacked up ${(maxLift * 100).toFixed(1)} cm (bike: on its stands), every pose value finite`);
  check(hidden.every(Boolean) && fitted.every(Boolean) && (kind === 'bike' || moved.every(Boolean)), `${kind}: every wheel came off and a new one went on (${hidden.length} wheels${kind === 'bike' ? '' : ', slid off the hub first'})`);
  if (kind === 'car') check(wingHidden && wingBack, 'car: the lost front wing is replaced during the stop (hidden, then the new one fitted)');
  check(afterOk === true, `${kind}: after the stop the mesh is handed back (wheels${kind === 'car' ? ', wing' : ''} in place and shown, off the jacks)`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== stock cars: their own timing');
{
  const s = { kind: 'stock', damage: 0.2, wingDamage: 0.5, partsLost: { rearWing: true } }, c = { kind: 'car', damage: 0.2 };
  const sp = servicePlan(s, 'auto'), cp = servicePlan(c, 'auto');
  check(sp.tyresT === PITS.TYRES.stock && PITS.TYRES.stock > PITS.TYRES.car && PITS.TYRES.stock < PITS.TYRES.truck, `stock tyres ${sp.tyresT} s (car ${PITS.TYRES.car}, truck ${PITS.TYRES.truck})`);
  check(!sp.items.some((i) => i.id === 'wing') && sp.items.some((i) => i.label === 'Spoiler'), `no front wing on a stock car; its spoiler is refitted (${sp.items.map((i) => i.label).join(', ')})`);
  check(Math.abs(pitLimit({ kind: 'stock' }) * 3.6 - 72) < 1e-9 && pitLimit({ kind: 'stock' }) < pitLimit({ kind: 'car' }) && pitLimit({ kind: 'stock' }) > pitLimit({ kind: 'truck' }), 'stock pit limit 72 km/h (car 80, truck 60)');
  check(PITS.APP.stock > PITS.APP.car && PITS.QUEUE.stock > PITS.QUEUE.car && sp.total > cp.total, `a longer box than a car, and the same job takes longer (${sp.total.toFixed(2)} s vs ${cp.total.toFixed(2)} s)`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== the crew: out to the car, acting the plan, and back (people.js on every level)');
for (const lvl of ['high', 'medium', 'low']) {
  setQuality(lvl);
  const scene = new THREE.Scene();
  const people = buildTrackPeople(scene, T, {}, { pit: PIT, teamColors: Array.from({ length: 12 }, (_, k) => 0x224488 + k * 0x101010) });
  const roles = crewRoles(lvl);
  check(people.crewRoles.length === roles.length && people.crew.filter(Boolean).length === 12 && people.crew.every((l) => !l || l.length === roles.length),
    `${lvl}: ${roles.length} crew in each of 12 teams (${roles.join(' ')})`);
  const a = mkCar(0, 'car', { box: 5 });
  let hit = false, awayBefore = -1, working = 0, maxAway = 0, lollipopGo = false, crouched = 0, nearCar = true, finite = true;
  const team = people.crew[5];
  race({ cars: [a], people, hook: (t, cars, pits) => {
    if (!hit && a.laps === 0 && a.s > T.L * 0.5) { hit = true; awayBefore = people.crewAway; a.damage = 0.3; a.wingDamage = 1; a.partsLost = { frontWing: true }; pits.request(a, 'auto'); }
  }, frame: (t, cars, pits) => {
    maxAway = Math.max(maxAway, people.crewAway);
    const ph = a.pit?.phase;
    if (ph === 'service' && a.pit.el > 1.2) {
      working = Math.max(working, team.filter((mm) => mm.m.state === 'work').length);
      crouched = Math.max(crouched, ...team.map((mm) => mm.m.crouch));
      for (const mm of team) if (mm.m.state === 'work' && Math.hypot(mm.m.cur[0] - a.x, mm.m.cur[1] - a.z) > 5) nearCar = false;
    }
    if (ph === 'release' && team.some((mm) => mm.m.role === 'lolli' && mm.m.act === 'go')) lollipopGo = true;
  } });
  // the car has gone: everybody walks home
  for (let k = 0; k < 600 && people.crewAway; k++) people.setCrews(new Map(), dt);
  for (const m of people.meshes) for (const x of m.instanceMatrix.array) if (!fin(x)) { finite = false; break; }
  const home = team.every((mm) => mm.m.state === 'home' && mm.m.cur[0] === mm.m.home[0] && mm.m.cur[1] === mm.m.home[1] && mm.m.crouch === 0 && mm.m.act === 'idle');
  check(awayBefore === 0 && maxAway >= roles.length && working === roles.length && nearCar, `${lvl}: nobody out before the stop; all ${working}/${roles.length} at their stations by the car during it`);
  check(crouched > 0.8 && lollipopGo, `${lvl}: wheel guns kneel (crouch ${crouched.toFixed(2)}), the lollipop goes up at the release`);
  check(home && people.crewAway === 0 && finite, `${lvl}: everyone walks back to the garage afterwards, instance matrices finite`);
}
setQuality('high');

// stations and the walk, pure
{
  const job = (phase, el, kind = 'car', sv = { total: 7, tyresT: 3, wingT: 4, bodyT: 1.5, partsT: 0, ov: 1, wing: true }) => ({ kind, o: -1, x: 10, z: 20, h: 0.7, phase, el, sv });
  let ok = true, guns = new Set();
  for (const kind of ['car', 'stock', 'truck', 'bike']) for (const ph of ['box', 'service', 'release']) for (let el = 0; el <= 7; el += 0.05) {
    const st = crewStations(job(ph, el, kind), CREW_ROLES.high);
    for (const [r, v] of Object.entries(st)) {
      if (v && !(v.slice(0, 3).every(fin) && fin(v[4]) && ['idle', 'work', 'go'].includes(v[3]))) ok = false;
      if (kind === 'bike' && /^(gun|tyre)[23]$/.test(r) && v) ok = false;   // a bike has two wheels
    }
    const vp = vehiclePose(job(ph, el, kind));
    if (vp && !(fin(vp.lift) && vp.wheels.every((w) => fin(w.out)))) ok = false;
    if (ph === 'service' && kind === 'car') guns.add(crewStations(job(ph, el), CREW_ROLES.low).gun0.slice(0, 2).map((x) => x.toFixed(1)).join(','));
  }
  check(ok, 'stations and vehicle poses: finite for every class, phase and moment; bikes use two wheel crews');
  check(guns.size === 4, `Low: the one wheel gun walks round all four wheels (${guns.size} stations)`);
  const m = newMember('gun0', [0, 0, 0]);
  const states = new Set();
  for (let k = 0; k < 400; k++) { stepMember(m, [3, 4, 1, 'work', 0.9], dt); states.add(m.state); }
  const there = m.state === 'work' && Math.hypot(m.cur[0] - 3, m.cur[1] - 4) < 1e-6 && m.crouch === 0.9 && m.act === 'work';
  for (let k = 0; k < 400; k++) { stepMember(m, null, dt); states.add(m.state); }
  check(there && m.state === 'home' && m.crouch === 0 && [...states].join('>') === 'out>work>back>home', `member: ${[...states].join(' > ')}, walks ${5 / 4.5 > 1 ? 'about a second' : ''} to a station 5 m away`);
  let nanOk = true; const m2 = newMember('lolli', [0, 0, 0]);
  stepMember(m2, [NaN, 1, 0, 'idle', 0], NaN); stepMember(m2, [1, 1, 0, 'go', 2], 0.1);
  if (!m2.cur.every(fin) || !fin(m2.crouch)) nanOk = false;
  check(nanOk, 'member: bad input (NaN, crouch > 1) never makes a NaN');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== time trial and qualifying: no stops');
{
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  check(/pitsReset\(timeTrial \|\| qs\)/.test(src) && /pits\.reset\(cars, \{ totalLaps, enabled: !timeTrial \}\)/.test(src), 'main.js turns the pits off in time trial and qualifying');
  const cars = [mkCar(0), mkCar(1, 'stock')];
  let req = null, anyPhase = false, crew = 0, pose = false;
  const r = race({ cars, enabled: false, hook: (t, cs, pits) => {
    for (const c of cs) { c.damage = 0.9; c.tyres.wear.fill(0.95); }
    if (req === null) req = [pits.request(cs[0], 'full'), pits.cycle(cs[1])];
    if (cs.some((c) => c.pit?.phase)) anyPhase = true;
    crew = Math.max(crew, pits.crewTargets(cs).size);
    if (cs.some((c) => pits.vehiclePose(c))) pose = true;
  } });
  check(req[0] === false && req[1] === null && !anyPhase && crew === 0 && !pose && r.events.length === 0, 'pits disabled: a wrecked car cannot box (no request, no phase, no crew, no jacks, no events)');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== the HUD line and the booth');
{
  const sv = servicePlan({ kind: 'car', damage: 0.3, wingDamage: 1, partsLost: { frontWing: true, rearWing: true } }, 'auto');
  const line = stopSummary(sv, 6.43);
  check(line === 'Stop 6.4 s: new tyres, new front wing, body repaired, rear wing refitted', `HUD: "${line}"`);
  check(stopSummary(servicePlan({ kind: 'bike' }, 'tyres'), 3.04) === 'Stop 3.0 s: new tyres' && stopSummary(null, 2) === 'Stop 2.0 s', `HUD: "${stopSummary(servicePlan({ kind: 'bike' }, 'tyres'), 3.04)}"`);
  check(spokenWork(sv) === 'new tyres, a new front wing, body repairs and the rear wing refitted' && workList(servicePlan({ kind: 'car', wheelBend: [0, 0.5, 0, 0] }, 'tyres'))[0] === 'new tyres and wheels', `booth: "${spokenWork(sv)}"`);

  const cars = Array.from({ length: 6 }, (_, k) => mkCar(k, 'car', k === 4 ? { player: true, name: 'You' } : {}));
  const you = cars[4], rival = cars[1];
  const com = new Commentary({ seed: 5 });
  const done = new Set();
  race({ cars, totalLaps: 3, com, hook: (t, cs, pits) => {
    if (!done.has(you) && you.laps === 0 && you.s > T.L * 0.4) { done.add(you); you.damage = 0.3; pits.request(you, 'auto'); }
    if (!done.has(rival) && rival.laps === 1 && rival.s > T.L * 0.4) { done.add(rival); rival.damage = 0.5; rival.wingDamage = 1; rival.partsLost = { frontWing: true }; }
  } });
  const said = com.log.filter((l) => /^(pit_|c_pit_)/.test(l.bank));
  const has = (b) => said.some((l) => l.bank === b);
  check(has('pit_work_you') && has('pit_stop_you') && has('pit_work'), `the booth calls your stop and a rival's repair stop (${said.map((l) => `${l.bank}: "${l.text}"`).join(' | ')})`);
  check(said.every((l) => !/\{\w+\}/.test(l.text)), 'every pit line is fully filled in');
  check(rival.pit.stops === 1 && you.pit.stops === 1, 'both stopped once');
}

console.log(fails ? `\n${fails} FAILED` : '\nall pit crew checks passed');
process.exit(fails ? 1 : 0);
