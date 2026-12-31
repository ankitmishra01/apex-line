// Championship points / standings logic and ghost-lap encode/decode round trip (src/championship.js,
// src/ghost.js). Run: node tests/championship.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import {
  pointsTable, pointsFor, newSeason, applyResult, standings, seasonDone, nextCircuit, saveSeason, loadSeason, SEASON_KEY,
} from '../src/championship.js';
import {
  Recorder, encodeGhost, decodeGhost, sampleGhost, ghostTimeAt, saveGhostIfBest, loadGhost, ghostKey, ghostBytes, GHOST_HZ,
} from '../src/ghost.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// in-memory localStorage stand-in, optional quota (characters)
function memStore(quota = Infinity) {
  const m = new Map();
  return {
    get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => m.delete(k),
    setItem: (k, v) => {
      let used = 0; for (const [a, b] of m) if (a !== k) used += a.length + b.length;
      if (used + k.length + String(v).length > quota) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
      m.set(k, String(v));
    },
  };
}

// ---------------- points tables ----------------
check(pointsTable(6).join('-') === '10-8-6-5-4-3', `6 starters score 10-8-6-5-4-3 (${pointsTable(6).join('-')})`);
check(pointsTable(12).join('-') === '25-18-15-12-10-8-6-4-2-1', `12 starters: top ten score 25-18-15-12-10-8-6-4-2-1`);
check(pointsTable(10).length === 10 && pointsTable(20).length === 10, 'ten or more starters: ten scoring places');
check(pointsTable(3).join('-') === '10-8-6' && pointsTable(1).join('-') === '10', 'tiny grids take the top of the small table');
for (let n = 1; n <= 24; n++) {
  const t = pointsTable(n);
  const ok = t.length <= n && t.every((p, k) => p > 0 && (k === 0 || p < t[k - 1]));
  if (!ok) check(false, `points table for ${n} starters strictly decreasing and no longer than the grid`);
}
check(pointsFor(11, 12) === 0 && pointsFor(9, 12) === 1 && pointsFor(0, 12) === 25, 'P12 of 12 scores 0, P10 scores 1, P1 scores 25');

// ---------------- seasons, any grid size ----------------
const ids = CIRCUITS.map((c) => c.id);
for (const N of [6, 12]) {
  const drivers = Array.from({ length: N }, (_, k) => ({ name: `D${k}`, color: k * 0x111111, player: k === N - 1 }));
  const s = newSeason({ circuits: ids, drivers });
  check(s.order.length === ids.length && nextCircuit(s) === ids[0], `N=${N}: full season covers all ${ids.length} circuits in order`);
  // race 1: D0 wins, D1 second...; race 2: reversed
  const fwd = drivers.map((d) => d.name), rev = [...fwd].reverse();
  const got = applyResult(s, fwd);
  check(got.D0 === pointsTable(N)[0] && s.round === 1 && nextCircuit(s) === ids[1], `N=${N}: winner gets ${pointsTable(N)[0]}, season advances to round 2`);
  applyResult(s, rev);
  const tab = standings(s);
  check(tab.length === N, `N=${N}: standings table has ${N} rows`);
  const total = s.drivers.reduce((a, d) => a + d.points, 0);
  const want = 2 * pointsTable(N).reduce((a, b) => a + b, 0);
  check(total === want, `N=${N}: points awarded add up (${total} = ${want})`);
  check(tab.every((d, k) => k === 0 || tab[k - 1].points >= d.points), `N=${N}: standings sorted by points`);
  const wins = s.drivers.filter((d) => d.wins).map((d) => d.name).sort().join(',');
  check(wins === `D0,D${N - 1}`, `N=${N}: wins counted (${wins})`);
  // tie on points and wins -> count-back on best finishes, then name
  check(tab[0].points === tab[1].points ? tab[0].finishes.some((f) => f === 1) : true, `N=${N}: tie-break uses count-back`);
  // play out the season
  while (!seasonDone(s)) applyResult(s, fwd);
  check(seasonDone(s) && nextCircuit(s) === null && standings(s)[0].name === 'D0', `N=${N}: season ends after ${ids.length} races, D0 champion`);
  check(Object.keys(applyResult(s, fwd)).length === 0 && s.races.length === ids.length, `N=${N}: results after the last race are ignored`);
}
{
  const s = newSeason({ circuits: ids, drivers: [{ name: 'A' }, { name: 'B', player: true }], short: true });
  check(s.order.length === 4 && s.order[0] === ids[0] && new Set(s.order).size === 4 && newSeason({ circuits: [...ids, 'x1', 'x2', 'x3', 'x4'], drivers: [] }).order.length === ids.length + 4 && new Set(newSeason({ circuits: [...ids, 'x1', 'x2', 'x3', 'x4'], drivers: [], short: true }).order).size === 4, `short season: 4 different circuits (${s.order.join(', ')})`);
  applyResult(s, ['A', 'B', 'C']);         // a driver who wasn't there at the start joins the table
  check(standings(s).length === 3 && s.drivers.find((d) => d.name === 'C').points === pointsTable(3)[2], 'a grid that grows mid-season adds drivers with their points');
  const st = memStore();
  check(saveSeason(st, s) && st.getItem(SEASON_KEY), 'season saves');
  { const st3 = memStore(); saveSeason(st3, { ...s, vehicle: 'truck' }); check(loadSeason(st3)?.vehicle === 'truck', 'a race-truck season loads'); }
  const back = loadSeason(st);
  check(back && back.round === 1 && back.drivers.length === 3 && back.order.join() === s.order.join(), 'season reloads with round, drivers and order');
  st.setItem(SEASON_KEY, '{not json'); check(loadSeason(st) === null, 'a corrupt save loads as no season');
  const bad = (patch) => { const st2 = memStore(); st2.setItem(SEASON_KEY, JSON.stringify({ ...s, ...patch })); return loadSeason(st2, ids); };
  check(bad({}) !== null, 'a valid save passes the checks');
  check(bad({ round: 1.5 }) === null && bad({ round: -1 }) === null && bad({ round: 5 }) === null, 'round must be an integer from 0 to the season length');
  check(bad({ order: [...s.order.slice(0, 3), 'gone-circuit'] }) === null, 'a season naming a circuit that no longer exists is dropped');
  check(bad({ vehicle: 'plane' }) === null && bad({ vehicle: 'truck' }) !== null, 'vehicle must be car, bike or truck');
  { const st3 = memStore(); st3.setItem(SEASON_KEY, JSON.stringify(s));
    check(loadSeason(st3, ids, ['A', 'B', 'C']) !== null && loadSeason(st3, ids, ['A', 'B', 'C', 'D']) === null && loadSeason(st3, ids, ['A', 'B', 'X']) === null,
      'a season saved with a different field (other driver count or names) is dropped'); }
}

// ---------------- ghost: record a real lap, encode, decode ----------------
for (const kind of ['car', 'bike', 'truck']) {
  const circuit = CIRCUITS[1];
  const T = buildTrack(circuit.layout, circuit);
  const c = makeCar(T, 0, 0, kind);
  const rec = new Recorder(kind, T.L);
  const dt = 1 / 120;
  let t = 0, s0 = c.s, travelled = 0, prevS = c.s;
  while (t < 200) {
    const inp = aiInput(c, T, { skill: 0.93, lane: 0 }, [c]);
    c.input = inp; stepCar(c, inp, dt, T); t += dt;
    let ds = c.s - prevS; if (ds < -T.L / 2) ds += T.L; if (ds > T.L / 2) ds -= T.L; travelled += ds; prevS = c.s;
    rec.push(t, c);
    if (travelled >= T.L) break;
  }
  const g = rec.finish(t);
  const str = encodeGhost(g);
  const back = decodeGhost(str);
  check(back.frames.length === g.frames.length && Math.abs(back.frames.length - t * GHOST_HZ) <= 2, `${kind}: ${g.frames.length} frames for a ${t.toFixed(1)} s lap at ${GHOST_HZ} Hz`);
  let ex = 0, eh = 0, el = 0;
  g.frames.forEach((f, i) => {
    const b = back.frames[i];
    ex = Math.max(ex, Math.abs(f.x - b.x), Math.abs(f.z - b.z)); eh = Math.max(eh, Math.abs(f.h - b.h));
    if (kind === 'bike') el = Math.max(el, Math.abs(f.lean - b.lean));
    if (kind === 'truck') el = Math.max(el, Math.abs(f.roll - b.roll), Math.abs(f.pitch - b.pitch));   // truck body roll / pitch
  });
  check(ex <= 0.026 && eh <= 0.0006 && el <= 0.006, `${kind}: round trip within quantisation (pos ${ex.toFixed(3)} m, heading ${eh.toFixed(4)} rad, lean ${el.toFixed(4)})`);
  check(str.length < 40000, `${kind}: stored size ${(str.length / 1024).toFixed(1)} KB for one lap (${(str.length / g.frames.length).toFixed(1)} chars/frame)`);
  check(Math.abs(back.time - t) < 0.001, `${kind}: lap time kept (${back.time})`);
  const terr = Math.max(...g.frames.map((f, i) => Math.abs(back.frames[i].t - f.t)));
  check(terr <= 0.0006 && g.frames.every((f, i) => f.t >= i / GHOST_HZ - 1e-6 && f.t < i / GHOST_HZ + 1 / 100), `${kind}: real elapsed time stored per frame (max round-trip error ${terr.toFixed(4)} s)`);
  const mid = sampleGhost(back, t / 2);
  const fm = g.frames[Math.round(t / 2 * GHOST_HZ)];
  check(mid && Math.hypot(mid.x - fm.x, mid.z - fm.z) < 3, 'sampling mid-lap interpolates near the recorded pose');
  check(sampleGhost(back, t + 2) === null && sampleGhost(back, -1) === null, 'no pose before the lap or after it ends');
  // delta lookup: at the distance the ghost had covered at time tq, the ghost time is ~tq
  let worst = 0;
  for (const tq of [5, 20, t * 0.5, t * 0.9]) {
    const sq = sampleGhost(back, tq).s;
    worst = Math.max(worst, Math.abs(ghostTimeAt(back, sq) - tq));
  }
  check(worst < 0.06, `${kind}: ghost time at distance matches (worst ${worst.toFixed(3)} s)`);
  check(Number.isNaN(ghostTimeAt(back, -50)) && Number.isNaN(ghostTimeAt(back, T.L + 500)), 'delta is NaN off the end of the lap');
}

// ---------------- ghost storage: best only, budget, quota ----------------
{
  const mk = (time, n = 1500) => {
    const frames = []; for (let i = 0; i < n; i++) frames.push({ t: i / GHOST_HZ, x: i * 2.5, z: Math.sin(i / 40) * 30, h: i / 100, s: i * 2.5, v: 50, airY: 0, steer: Math.sin(i / 25) * 0.1, brake: i % 90 < 10 ? 1 : 0 });
    return { v: 1, hz: GHOST_HZ, kind: 'car', time, frames };
  };
  const st = memStore();
  const k = ghostKey('lakeside-park', 'car', 'gp');
  check(saveGhostIfBest(st, k, mk(80)).saved, 'first ghost saved');
  check(!saveGhostIfBest(st, k, mk(81)).saved && loadGhost(st, k).time === 80, 'a slower lap does not replace the ghost');
  check(saveGhostIfBest(st, k, mk(79.5)).saved && loadGhost(st, k).time === 79.5, 'a faster lap replaces it');
  // fill well past the budget: oldest ghosts are dropped, total stays under it
  let one = 0;
  for (let i = 0; i < 40; i++) one = saveGhostIfBest(st, ghostKey(`c${i}`, 'car', 'gp'), mk(70 + i)).bytes;
  check(ghostBytes(st) <= 200 * 1024 + 2000 && loadGhost(st, ghostKey('c39', 'car', 'gp')), `ghost store stays under ~200 KB (${(ghostBytes(st) / 1024).toFixed(0)} KB, ${(one / 1024).toFixed(1)} KB each), newest kept`);
  // quota error: storage smaller than the budget
  const tiny = memStore(one * 2.5);
  let ok = true;
  for (let i = 0; i < 6; i++) ok = saveGhostIfBest(tiny, ghostKey(`q${i}`, 'car', 'gp'), mk(60)).saved && ok;
  check(ok && loadGhost(tiny, ghostKey('q5', 'car', 'gp')), 'quota errors: older ghosts dropped and the new one saved');
  const none = memStore(10);
  const r = saveGhostIfBest(none, k, mk(50));
  check(!r.saved && r.error === 'QuotaExceededError', 'no room at all: not saved, no exception');
  check(loadGhost(memStore(), 'nope') === null, 'missing ghost loads as null');
  const bad = memStore(); bad.setItem(k, '{"v":3,"n":5,"d":"AA"}');
  check(loadGhost(bad, k) === null, 'a corrupt ghost loads as null');
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
