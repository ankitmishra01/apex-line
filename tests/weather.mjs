// Headless checks for weather: wet grip slows every car and bike by a realistic margin, everyone still
// finishes, the AI stays on the road, changeable mode brings rain part-way through a race for some seeds,
// and a dry line forms as the rain stops. Run: node tests/weather.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars } from '../src/physics.js';
import { aiInput, autoRecover } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { createWeather } from '../src/weather.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;

function race(T, kind, LAPS, weather) {
  const skills = [0.97, 0.95, 0.93, 0.91, 0.89, 0.87];
  const cars = skills.map((skill, k) => {
    const c = makeCar(T, (T.n - 6 - k * 4) % T.n, k % 2 ? 3.5 : -3.5, kind);
    return Object.assign(c, { drv: { skill, lane: 0 }, laps: -1, chk: true, prevS: c.s, lapTimes: [], lapStart: 0, grassT: 0, finished: false, spins: 0 });
  });
  T.wet = weather?.wet || 0; T.lineDry = weather?.lineDry || 0;
  let t = 0, events = [];
  while (t < 700 && cars.some((c) => !c.finished)) {
    if (weather) { const ev = weather.update(dt, true); if (ev) events.push([ev, t]); T.wet = weather.wet; T.lineDry = weather.lineDry; }
    for (const c of cars) {
      stepCar(c, aiInput(c, T, c.drv, cars), dt, T);
      autoRecover(c, T, dt);
      if (c.onGrass && !(c.fallen > 0)) c.grassT += dt;
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.chk = true;
      if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.chk) {
        c.laps++; c.chk = false;
        if (c.laps >= 1) c.lapTimes.push(t - c.lapStart);
        c.lapStart = t;
        if (c.laps >= LAPS) c.finished = true;
      }
      c.prevS = c.s;
    }
    collideCars(cars, dt);
    for (const c of cars) c.impact = null;
    t += dt;
  }
  cars.best = Math.min(...cars.map((c) => (c.lapTimes.length ? Math.min(...c.lapTimes) : Infinity)));
  cars.events = events; cars.t = t;
  T.wet = 0; T.lineDry = 0;
  return cars;
}

console.log('== Full wet vs dry, 6 AI cars and 6 AI bikes, 2 laps');
for (const circ of CIRCUITS.slice(0, 4)) {
  for (const kind of ['car', 'bike']) {
    const T = buildTrack(circ.layout, circ);
    const dry = race(T, kind, 2);
    const wet = race(T, kind, 2, createWeather({ mode: 'wet', seed: 7 }));
    const slower = wet.best / dry.best - 1;
    const grass = Math.max(...wet.map((c) => c.grassT));
    console.log(`  ${circ.name.padEnd(15)} ${kind.padEnd(4)} dry ${dry.best.toFixed(2)} s  wet ${wet.best.toFixed(2)} s  (+${(slower * 100).toFixed(1)}%)  worst grass ${grass.toFixed(1)} s  recoveries ${wet.reduce((a, c) => a + (c.recoveries || 0), 0)}`);
    check(slower > 0.06 && slower < 0.25, `${circ.id} ${kind}: wet laps ${(slower * 100).toFixed(1)}% slower (6-25%)`);
    check(wet.every((c) => c.laps >= 2), `${circ.id} ${kind}: all 6 finish in the wet`);
    check(grass < 6, `${circ.id} ${kind}: AI keeps it on the road in the wet (worst grass ${grass.toFixed(1)} s)`);
  }
}

console.log('\n== Changeable weather');
{
  let rainy = 0, mid = 0, dried = 0;
  const N = 400;
  for (let seed = 1; seed <= N; seed++) {
    const w = createWeather({ mode: 'changeable', seed, raceSecs: 300 });
    let first = null, line = 0;
    for (let t = 0; t < 600; t += 0.5) {
      const ev = w.update(0.5, true); if (ev === 'rain' && first === null) first = t;
      if (w.rain === 0 && w.wet > 0.2) line = Math.max(line, w.lineDry);
    }
    if (w.plan) rainy++;
    if (first !== null && first > 30 && first < 260) mid++;
    if (w.plan && w.plan.end < 400 && line > 0.5) dried++;
  }
  console.log(`  ${rainy}/${N} races get rain, ${mid} start it between 30 s and 260 s, ${dried} dry out with a line`);
  check(rainy / N > 0.25 && rainy / N < 0.45, `rain in ${(100 * rainy / N).toFixed(0)}% of changeable races (25-45%)`);
  check(mid === rainy, 'every shower starts part-way through the race');
  check(dried > 0, 'showers that pass leave a drying track with a dry line');
  const dry = createWeather({ mode: 'dry', seed: 3 });
  for (let t = 0; t < 600; t += 1) dry.update(1, true);
  check(dry.rain === 0 && dry.wet === 0, 'dry mode never rains');
  const a = createWeather({ mode: 'changeable', seed: 42 }), b = createWeather({ mode: 'changeable', seed: 42 });
  for (let t = 0; t < 300; t += 0.5) { a.update(0.5, true); b.update(0.5, true); }
  check(a.wet === b.wet && a.rain === b.rain, 'same seed, same weather');
}

console.log('\n== A shower arrives mid-race and hits everyone');
{
  const circ = CIRCUITS[0], T = buildTrack(circ.layout, circ);
  let seed = 1, w;
  for (; seed < 500; seed++) { w = createWeather({ mode: 'changeable', seed, raceSecs: 160 }); if (w.plan && w.plan.end === Infinity) break; }
  const cars = race(T, 'car', 3, w);
  const startEv = cars.events.find((e) => e[0] === 'rain');
  console.log(`  seed ${seed}: rain at ${startEv ? startEv[1].toFixed(0) : '-'} s of ${cars.t.toFixed(0)} s`);
  check(!!startEv && startEv[1] > 10, 'rain starts after the start');
  const slowedAll = cars.every((c) => c.lapTimes.length >= 3 && c.lapTimes[2] > c.lapTimes[0] * 1.03);
  check(slowedAll, `every car's last lap is slower than its first (${cars.map((c) => (c.lapTimes[2] / c.lapTimes[0]).toFixed(2)).join(', ')})`);
}

console.log(fails ? `\n${fails} weather check(s) FAILED` : '\nAll weather checks passed');
process.exit(fails ? 1 : 0);
