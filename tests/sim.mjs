// Headless checks: track sanity, and every AI driver completing laps on its own.
// Run: node tests/sim.mjs
import { buildTrack, WALL } from '../src/track.js';
import { makeCar, stepCar, collideCars } from '../src/physics.js';
import { aiInput } from '../src/ai.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

const T = buildTrack();
check(T.L > 2500 && T.L < 5000, `lap length ${T.L.toFixed(0)} m`);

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
check(minGap > 2 * WALL + 6, `closest separate sections ${minGap.toFixed(1)} m (${where}), need > ${2 * WALL + 6}`);
const tight = Math.max(...T.curvS.map(Math.abs));
check(1 / tight > 18, `tightest corner radius ${(1 / tight).toFixed(1)} m`);
check(Math.min(...T.vmax) > 12, `slowest corner speed ${(Math.min(...T.vmax) * 3.6).toFixed(0)} km/h`);

// Six AI cars from a grid, three laps, collisions on.
const skills = [0.97, 0.95, 0.93, 0.91, 0.89, 0.87];
const cars = skills.map((skill, k) => {
  const i = (T.n - 6 - k * 4) % T.n;
  const c = makeCar(T, i, k % 2 ? 3.5 : -3.5);
  c.drv = { skill, lane: 0 }; c.laps = -1; c.check = true; c.prevS = c.s; c.lapTimes = []; c.lapStart = 0; c.grassT = 0; c.wallHits = 0;
  return c;
});
const dt = 1 / 120;
let t = 0;
const LAPS = 3;
while (t < 600 && cars.some((c) => c.laps < LAPS)) {
  for (const c of cars) {
    stepCar(c, aiInput(c, T, c.drv, cars), dt, T);
    if (c.onGrass) c.grassT += dt;
    if (c.hitCool === 0.25) c.wallHits++;
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
    if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) {
      c.laps++; c.check = false;
      if (c.laps >= 1) { c.lapTimes.push(t - c.lapStart); }
      c.lapStart = t;
    }
    c.prevS = c.s;
  }
  collideCars(cars);
  t += dt;
}
cars.forEach((c, k) => {
  const best = Math.min(...c.lapTimes);
  console.log(`  car ${k} skill ${skills[k]}: laps ${c.laps}, best ${best.toFixed(2)} s, avg ${(T.L / best * 3.6).toFixed(0)} km/h, grass ${c.grassT.toFixed(1)} s, wall hits ${c.wallHits}`);
  check(c.laps >= LAPS, `car ${k} finished ${LAPS} laps`);
  check(c.grassT < 3 * LAPS, `car ${k} mostly on track (grass ${c.grassT.toFixed(1)} s)`);
});
process.exit(fails ? 1 : 0);
