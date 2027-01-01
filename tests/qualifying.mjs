// QUALIFYING (src/qualifying.js), headless: the rivals' generated lap times, the grid they make, the player's
// slot moving with their own time, back-of-grid and random modes, and the same seed giving the same grid.
// Run: node tests/qualifying.mjs
import { buildTrack } from '../src/track.js';
import { CIRCUITS } from '../src/circuits.js';
import { gridSlot, GRID_SLOTS } from '../src/grid.js';
import { parseGrid, backGrid, randomGrid, gridFromTimes, qualiOrder, qualiPace, aiQualiTimes, refLap, rollingStart, ROLL } from '../src/qualifying.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// the field as main.js has it: 11 rivals quickest first, the player last (no skill)
const SKILLS = [0.965, 0.958, 0.95, 0.943, 0.935, 0.928, 0.92, 0.913, 0.905, 0.898, 0.89, null];
const N = SKILLS.length, P = N - 1;
const eff = (d) => SKILLS.map((s) => (s == null ? null : s * d));
const spearman = (a, b) => { const n = a.length; let d2 = 0; for (let k = 0; k < n; k++) d2 += (a[k] - b[k]) ** 2; return 1 - (6 * d2) / (n * (n * n - 1)); };

check(parseGrid('quali') === 'quali' && parseGrid('back') === 'back' && parseGrid('RANDOM') === 'random' && parseGrid('x') === null && parseGrid(null) === null, 'parseGrid reads ?grid= values');
check(N === GRID_SLOTS, `twelve drivers fill the twelve grid slots (${N})`);

// back of the grid: unchanged behaviour, slot = driver index, the player last
const back = backGrid(N);
check(back.every((s, k) => s === k) && back[P] === N - 1, 'back of grid: driver k in slot k, the player in the last slot');

for (const id of [CIRCUITS[0].id, 'palm-reef', 'rimefall']) {
  const circ = CIRCUITS.find((c) => c.id === id) || CIRCUITS[0];
  const T = buildTrack(circ.layout, circ);
  console.log(`\n== ${circ.name} (${(T.L / 1000).toFixed(2)} km)`);
  const rs = rollingStart(T, 'car');
  check(rs.v0 > 10 && rs.v0 <= 35 && Math.abs(T.L - T.s[rs.i] - ROLL) < 2 * T.ds, `rolling start ${ROLL} m before the line at ${(rs.v0 * 3.6).toFixed(0)} km/h`);
  for (const d of [0.96, 0.9]) {
    const pace = qualiPace(T, 'car', eff(d).filter((s) => s != null));
    // spread over steps like main.js does, then finish
    let steps = 0; while (!pace.run(400)) steps += 400;
    const ref = pace.ref;
    check(isFinite(ref.tLo) && isFinite(ref.tHi) && ref.tHi < ref.tLo, `difficulty ${d}: reference laps ${ref.tLo.toFixed(2)} s (slowest rival) / ${ref.tHi.toFixed(2)} s (quickest), ${steps} steps`);
    const times = aiQualiTimes(eff(d), pace, 12345);
    check(isNaN(times[P]) && times.slice(0, P).every((t) => t >= ref.tHi * 0.98 && t <= ref.tLo * 1.02), `rival times inside the reference window (${Math.min(...times.slice(0, P)).toFixed(2)}-${Math.max(...times.slice(0, P)).toFixed(2)} s), player left blank`);
    const ord = qualiOrder(times.slice(0, P));
    const rho = spearman(ord.map((k, p) => p), ord);
    check(rho > 0.75, `rivals ordered by skill with some spread (Spearman ${rho.toFixed(2)}; order ${ord.join(',')})`);
    if (d === 0.96) {
      // the spread does reshuffle somebody over a few seeds
      let shuffled = 0; for (let s = 1; s <= 10; s++) { const o = qualiOrder(aiQualiTimes(eff(d), pace, s).slice(0, P)); if (o.some((k, p) => k !== p)) shuffled++; }
      check(shuffled >= 3, `the spread changes the order on some seeds (${shuffled}/10)`);
      // the grid follows the times; the player's slot moves with their time
      const grid = gridFromTimes(times);
      const bySlot = grid.map((s, k) => [s, k]).sort((a, b) => a[0] - b[0]).map(([, k]) => k);
      check(bySlot.slice(0, P).every((k, p) => p === 0 || times[k] >= times[bySlot[p - 1]]), 'grid slots follow the qualifying times');
      check(grid[P] === N - 1, 'no player time: back of the grid');
      const fast = times.slice(), mid = times.slice(), slow = times.slice();
      fast[P] = Math.min(...times.slice(0, P)) - 0.1;
      const sorted = times.slice(0, P).sort((a, b) => a - b);
      mid[P] = (sorted[4] + sorted[5]) / 2;
      slow[P] = sorted[P - 1] + 5;
      check(gridFromTimes(fast)[P] === 0, 'quickest lap: the player takes pole');
      check(gridFromTimes(mid)[P] === 5, `mid-field lap: the player starts sixth (slot ${gridFromTimes(mid)[P]})`);
      check(gridFromTimes(slow)[P] === N - 1, 'slowest lap: the player starts last');
      const g2 = gridFromTimes(mid);
      check(new Set(g2).size === N && g2.every((s) => s >= 0 && s < N), 'every driver gets one distinct slot');
      // the slots are real places on the track: pole is ahead of the player's slot
      const a = gridSlot(T, g2[bySlot[0]]), b = gridSlot(T, g2[P]);
      check(((T.s[a.i] - T.s[b.i]) % T.L + T.L) % T.L > 0, 'pole stands ahead of the player on the track');
      // same seed -> same times and grid; other seed -> different times
      const again = aiQualiTimes(eff(d), pace, 12345), other = aiQualiTimes(eff(d), pace, 777);
      check(again.every((t, k) => Object.is(t, times[k])), 'same seed: the same rival times');
      check(gridFromTimes(again).join() === grid.join(), 'same seed: the same grid');
      check(other.some((t, k) => isFinite(t) && t !== times[k]), 'another seed: different times');
    }
  }
}

// the reference lap is deterministic (no Math.random in the AI)
{
  const T = buildTrack(CIRCUITS[0].layout, CIRCUITS[0]);
  const a = refLap(T, 'car', 0.92); a.step(); const b = refLap(T, 'car', 0.92); b.step();
  check(isFinite(a.time) && a.time === b.time, `reference lap repeats exactly (${a.time.toFixed(3)} s)`);
  for (const kind of ['bike', 'truck']) {
    const p = qualiPace(T, kind, [0.86, 0.93]); p.run();
    check(isFinite(p.ref.tLo) && isFinite(p.ref.tHi) && p.ref.tHi < p.ref.tLo, `${kind}: reference laps ${p.ref.tLo.toFixed(2)} / ${p.ref.tHi.toFixed(2)} s`);
  }
}

// random grid: a permutation, seeded
{
  const r1 = randomGrid(N, 42), r2 = randomGrid(N, 42), r3 = randomGrid(N, 43);
  check(new Set(r1).size === N && r1.every((s) => s >= 0 && s < N), 'random grid: every driver gets one slot');
  check(r1.join() === r2.join(), 'random grid: the same seed gives the same grid');
  check(r1.join() !== r3.join(), 'random grid: another seed gives another grid');
  let front = 0; for (let s = 1; s <= 200; s++) if (randomGrid(N, s)[P] < 6) front++;
  check(front > 70 && front < 130, `random grid: the player starts in the front half about half the time (${front}/200)`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall qualifying checks passed');
process.exit(fails ? 1 : 0);
