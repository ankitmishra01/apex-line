// Headless checks for every circuit in src/circuits.js: geometry rules, then a 12-car AI race from the grid.
// Run: node tests/circuits.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars } from '../src/physics.js';
import { autoRecover, aiInput } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { THEMES as THEME_DEFS } from '../src/themes.js';
import { GRID_SLOTS, gridSlot } from '../src/grid.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

const THEMES = ['alpine', 'desert-night', 'harbour-city', 'tropical-coast', 'autumn-forest', 'outback', 'south-asia', 'cape-coast',
  'nordic-fjord', 'patagonia', 'savanna', 'med-island',
  // space circuits (group 'space')
  'red-planet', 'ice-moon', 'lava-world', 'crystal-forest', 'orbital-station', 'asteroid'];
const LAPS = 2;
const summary = [];

check(CIRCUITS.length === THEMES.length, `${CIRCUITS.length} circuits`);
check(THEMES.every((th) => CIRCUITS.filter((c) => c.theme === th).length === 1), 'each theme used exactly once');
check(new Set(CIRCUITS.map((c) => c.id)).size === CIRCUITS.length, 'circuit ids are unique');

for (const c of CIRCUITS) {
  console.log(`\n== ${c.name} (${c.theme}, ${c.region})`);
  check(['day', 'sunset', 'dusk', 'night'].includes(c.timeOfDay), `time of day '${c.timeOfDay}'`);
  check([null, 'north', 'south', 'east', 'west'].includes(c.waterSide), `water side ${c.waterSide}`);
  check(typeof c.blurb === 'string' && c.blurb.length > 20, 'has a blurb');

  const T = buildTrack(c.layout, c);
  const street = !!THEME_DEFS[c.theme]?.street;   // street circuits (harbour, Aegean town, Meridian Station deck) may be tighter

  // Size: lap length and bounding box.
  check(T.L >= 2600 && T.L <= 5500, `lap length ${T.L.toFixed(0)} m`);
  const ext = Math.max(...T.px.map(Math.abs), ...T.pz.map(Math.abs));
  check(ext <= 920, `bounding box within ±${ext.toFixed(0)} m`);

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
  check(minGap > 2 * T.wall + 6, `closest separate sections ${minGap.toFixed(1)} m (${where}), need > ${2 * T.wall + 6}`);

  const tight = Math.max(...T.curvS.map(Math.abs));
  const rMin = street ? 14 : 18;
  check(1 / tight >= rMin, `tightest corner radius ${(1 / tight).toFixed(1)} m (min ${rMin})`);
  check(Math.min(...T.vmax) > 13, `slowest corner speed ${Math.min(...T.vmax).toFixed(1)} m/s`);

  // Start/finish sits on a straight: low curvature for 120 m either side of index 0.
  const w = Math.ceil(120 / T.ds);
  let startCurv = 0;
  for (let k = -w; k <= w; k++) startCurv = Math.max(startCurv, Math.abs(T.curvS[(k + T.n) % T.n]));
  check(startCurv < 0.002, `start straight curvature ${startCurv.toFixed(4)} /m within ±120 m`);

  // All grid slots on the straight behind the line, inside the track edges.
  {
    let gc = 0, gl = 0;
    for (let k = 0; k < GRID_SLOTS; k++) { const g = gridSlot(T, k); gc = Math.max(gc, Math.abs(T.curvS[g.i])); gl = Math.max(gl, Math.abs(g.lat) + 1.2); }
    check(gc < 0.002 && gl < T.hw, `${GRID_SLOTS} grid slots fit on the straight (curvature ${gc.toFixed(4)} /m, widest ${gl.toFixed(1)} m < ${T.hw} m)`);
  }
  // The full grid of AI cars, collisions on (same loop as tests/sim.mjs).
  const skills = Array.from({ length: GRID_SLOTS }, (_, k) => +(0.97 - 0.01 * k).toFixed(2));   // full 12-car grid
  const cars = skills.map((skill, k) => {
    const g = gridSlot(T, k);
    const car = makeCar(T, g.i, g.lat);
    car.drv = { skill, lane: 0 }; car.laps = -1; car.check = true; car.prevS = car.s; car.lapTimes = []; car.lapStart = 0; car.grassT = 0; car.wallHits = 0;
    return car;
  });
  const dt = 1 / 120;
  let t = 0;
  while (t < 600 && cars.some((car) => car.laps < LAPS)) {
    for (const car of cars) {
      stepCar(car, aiInput(car, T, car.drv, cars), dt, T);
      autoRecover(car, T, dt);   // as in the game (main.js): race control puts a stranded car back after 3 s
      if (car.onGrass) car.grassT += dt;
      // crest landings (space circuits): count grass in the 3 s after touching down, unless another car hit it
      // since (contact sets car.bump; collideCars runs after this loop, so a hit shows up on the next step)
      if (car.air > 0) { car.flew = true; car.landT = -1; } else if (car.flew) { car.flew = false; car.landT = t; car.jumps = (car.jumps || 0) + 1; }
      if (car.landT >= 0 && car.bump > 0) car.landT = -1;
      car.bump = 0;
      if (car.landT >= 0 && t - car.landT < 3 && car.onGrass) car.landGrass = (car.landGrass || 0) + dt;
      if (car.hitCool === 0.25) car.wallHits++;
      if (car.s > T.L * 0.4 && car.s < T.L * 0.6) car.check = true;
      if (car.prevS > T.L * 0.8 && car.s < T.L * 0.2 && car.check) {
        car.laps++; car.check = false;
        if (car.laps >= 1) car.lapTimes.push(t - car.lapStart);
        car.lapStart = t;
      }
      car.prevS = car.s;
    }
    collideCars(cars);
    t += dt;
  }
  // a car with a puncture limps to the pits in the game; this test has no pits (tests/pits.mjs covers that),
  // so a punctured car is reported and left out of the pace and finish checks
  const punctured = (car) => !!(car.tyres && car.tyres.punctures > 0);
  const bests = cars.map((car) => (car.lapTimes.length && !punctured(car) ? Math.min(...car.lapTimes) : Infinity));
  cars.forEach((car, k) => {
    const best = bests[k];
    if (punctured(car)) { console.log(`  car ${k} skill ${skills[k]}: PUNCTURE (would pit in the game), laps ${car.laps}, grass ${car.grassT.toFixed(1)} s: pace checks skipped`); return; }
    console.log(`  car ${k} skill ${skills[k]}: laps ${car.laps}, best ${best.toFixed(2)} s, avg ${(T.L / best * 3.6).toFixed(0)} km/h, grass ${car.grassT.toFixed(1)} s, wall hits ${car.wallHits}`);
    check(car.laps >= LAPS, `car ${k} finished ${LAPS} laps`);
    const grassMax = (T.mu ? 5 : 2) * LAPS;   // polished ice (Rimefall): 5 s a lap of brushing the run-off on ~135 s laps
    check(car.grassT < grassMax, `car ${k} mostly on track (grass ${car.grassT.toFixed(1)} s, limit ${grassMax} s)`);
  });
  if (T.crests) {
    const jumps = cars.reduce((n, car) => n + (car.jumps || 0), 0), lg = Math.max(...cars.map((car) => car.landGrass || 0));
    check(jumps > 0 && lg < 0.2, `crest landings stay on the asphalt (${jumps} jumps, worst ${lg.toFixed(2)} s on the grass within 3 s of a clean landing)`);
  }
  const worstDmg = Math.max(...cars.map((car) => car.damage || 0)), firstLap = Math.max(...cars.filter((car) => !punctured(car)).map((car) => car.lapTimes[0] || Infinity));
  check(worstDmg < 0.5, `no heavy crashes from the ${GRID_SLOTS}-car start (worst damage ${worstDmg.toFixed(2)})`);
  check(firstLap < Math.min(...bests) * 1.5, `whole field through lap 1 without a pile-up (slowest first lap ${firstLap.toFixed(1)} s)`);
  const best = Math.min(...bests), worst = Math.max(...bests.filter(Number.isFinite));
  const kmh = (T.L / best) * 3.6;
  check(kmh > 100 && kmh < 320, `best lap average ${kmh.toFixed(0)} km/h is plausible`);
  check(worst < best * 1.25, `slowest car's best lap within 25% of the fastest (${worst.toFixed(1)} vs ${best.toFixed(1)} s)`);
  summary.push(`${c.name.padEnd(15)} ${(T.L / 1000).toFixed(2)} km  best ${best.toFixed(2)} s  avg ${kmh.toFixed(0)} km/h`);
}

console.log('\nSummary');
for (const line of summary) console.log(`  ${line}`);
console.log(fails ? `\n${fails} check(s) failed` : '\nAll circuit checks passed');
process.exit(fails ? 1 : 0);
