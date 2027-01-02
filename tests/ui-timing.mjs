// HUD timing logic (src/ui/timing.js): sectors, personal bests, lap delta, gaps to the cars either side.
// Run: node tests/ui-timing.mjs
import { LapTiming, sectorOf, grade, signed, neighbours, SECTORS, gapToLeader } from '../src/ui/timing.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

check(SECTORS === 3, 'three sectors a lap');
check(sectorOf(0, 900) === 0 && sectorOf(299, 900) === 0 && sectorOf(300, 900) === 1 && sectorOf(899, 900) === 2, 'sectorOf splits the lap by distance');
check(sectorOf(-10, 900) === 2 && sectorOf(905, 900) === 0, 'sectorOf wraps distances outside the lap');
check(grade(10, Infinity) === 'first' && grade(9, 10) === 'pb' && grade(11, 10) === 'slower' && grade(NaN, 1) === 'none', 'grade: first, pb, slower, none');
check(signed(0.423) === '+0.42' && signed(-1.5) === '−1.50' && signed(NaN) === '', 'signed uses + and a real minus');

// Drive two laps at constant speed: 30 s a lap, second lap quicker in sector 2 only.
const L = 900, t = new LapTiming(L);
t.startLap(0);
const drive = (t0, secs) => {   // secs: time for each sector
  let now = t0;
  for (let k = 0; k < SECTORS; k++) {
    const steps = 50;
    for (let i = 1; i <= steps; i++) { now += secs[k] / steps; const s = (k + i / steps) * L / SECTORS; t.update(Math.min(s, L - 0.01), now); }
  }
  return now;
};
let end = drive(0, [10, 10, 10]);
t.endLap(end, end);
let ev = t.take();
check(ev.filter((e) => e.type === 'sector').length === 3, `lap 1: three sector events (${ev.length})`);
check(ev.every((e) => e.grade === 'first'), 'lap 1: nothing to compare with');
check(ev.at(-1).type === 'lap' && Math.abs(ev.at(-1).time - 30) < 0.5, `lap 1 event has the lap time (${ev.at(-1).time})`);
t.startLap(end);
const end2 = drive(end, [10.5, 8, 10]);
t.endLap(end2, end2 - end);
ev = t.take();
const sec = ev.filter((e) => e.type === 'sector');
check(sec[0].grade === 'slower' && sec[1].grade === 'pb', `lap 2: S1 slower, S2 personal best (${sec.map((e) => e.grade)})`);
check(sec[0].delta > 0.3 && sec[1].delta < -1.5, `lap 2: running delta to the best lap (${sec.map((e) => e.delta.toFixed(2))})`);
const lap = ev.find((e) => e.type === 'lap');
check(lap.grade === 'pb' && lap.delta < -1.4, `lap 2 is a personal best by ~1.5 s (${lap.delta.toFixed(2)})`);
check(Math.abs(t.bestLap - 28.5) < 0.2, `best lap kept (${t.bestLap.toFixed(2)})`);

// a spin backwards over a sector line doesn't close the sector twice
const t2 = new LapTiming(L); t2.startLap(0);
t2.update(310, 10); t2.update(290, 11); t2.update(310, 12);
check(t2.take().length === 1, 'reversing over a sector line counts once');

// neighbours
const cars = ['a', 'b', 'me', 'd'].map((n) => ({ n }));
const gaps = { a: 0, b: 1.2, me: 2.0, d: 2.7 };
const nb = neighbours(cars, cars[2], (c) => gaps[c.n]);
check(nb.ahead.car.n === 'b' && Math.abs(nb.ahead.gap - 0.8) < 1e-9, 'car ahead and its gap');
check(nb.behind.car.n === 'd' && Math.abs(nb.behind.gap - 0.7) < 1e-9, 'car behind and its gap');
const lead = neighbours(cars, cars[0], (c) => gaps[c.n]);
check(lead.ahead === null && lead.behind.car.n === 'b', 'the leader has nobody ahead');
const last = neighbours(cars, cars[3], () => NaN);
check(last.behind === null && isNaN(last.ahead.gap), 'last car: nobody behind; unknown gaps are NaN');

// Tower gaps: 12 cars at different constant speeds round a 3 km lap; every 0.2 s (as the HUD does) the gaps read
// in order down the running order and match the true time gap within a split's worth of error.
{
  const L2 = 3000, SPL = 48, first = new Map();
  const cars = Array.from({ length: 12 }, (_, k) => ({ v: 60 - k * 0.9 + (k % 3) * 0.2, d: -k * 8, laps: -1, s: 0, k: -1 }));
  let ordered = true, worst = 0, t = 0, samples = 0;
  for (let step = 0; step < 120 * 200; step++) {
    t += 1 / 120;
    for (const c of cars) {
      c.d += c.v / 120; c.laps = Math.floor(c.d / L2); c.s = c.d - c.laps * L2;
      const k = c.laps * SPL + Math.floor((c.s / L2) * SPL);
      if (c.laps >= 0 && k !== c.k) { c.k = k; if (!first.has(k)) first.set(k, t); }
    }
    if (step % 24) continue;
    const order = [...cars].sort((a, b) => b.d - a.d), lead = order[0];
    let prev = -1;
    for (const c of order.slice(1)) {
      if (lead.d - c.d > L2 || c.laps < 0) continue;
      const g = gapToLeader(first, c.laps, c.s, L2, SPL, t);
      if (g == null) continue;
      samples++;
      if (g < prev - 1e-9) ordered = false;
      prev = g;
      // true gap: when did the first car pass this distance? (leader speed is constant here)
      const trueGap = (lead.d - c.d) / lead.v;
      worst = Math.max(worst, Math.abs(g - trueGap));
    }
  }
  check(ordered && samples > 1000, `tower gaps never shrink down the order (${samples} readings)`);
  check(worst < 0.25, `tower gaps match the true gap to the leader within 0.25 s, a quarter of a split (worst error ${worst.toFixed(3)} s)`);
  check(gapToLeader(new Map(), -1, 10, 900, 48, 5) === null, 'no gap before a car has crossed the line');
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
