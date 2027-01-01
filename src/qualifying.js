// QUALIFYING: how the starting grid is decided (menu "Start", ?grid=).
//   back    you start from the back (the rivals in their DRIVERS order, quickest first)
//   quali   you drive one timed flying lap alone; the rivals' times are generated, not driven: two reference laps
//           by the real AI and physics (the slowest and the quickest rival's skill) set the pace, each rival is
//           placed between them by skill, plus a small seeded spread. The grid follows the times; no time = back.
//   random  the grid is shuffled by the race seed
// Pure logic, no DOM: main.js runs the player's lap and shows the table; tests/qualifying.mjs runs this headless.
import { makeCar, stepCar, SPECS } from './physics.js';
import { aiInput, autoRecover, speedProfile } from './ai.js';

export const GRID_MODES = ['quali', 'back', 'random'];
export const parseGrid = (v) => {
  const s = String(v || '').toLowerCase();
  return s === 'quali' || s === 'qualifying' || s === 'q' ? 'quali' : s === 'back' ? 'back' : s === 'random' || s === 'shuffle' ? 'random' : null;
};

// Same generator as main.js's race seed (LCG), so ?seed=N replays the same grid.
export function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

// Grid slot for each driver index (slots[k] = 0 is pole). DRIVERS order, the player last: back of the grid.
export const backGrid = (n) => Array.from({ length: n }, (_, k) => k);
export function randomGrid(n, seed) {
  const r = seeded((seed ^ 0x6a09e667) >>> 0), order = backGrid(n);
  for (let k = n - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
  return slotsFromOrder(order);
}
// order[p] = driver index in grid position p  ->  slots[driver index] = p
export function slotsFromOrder(order) { const s = []; order.forEach((k, p) => (s[k] = p)); return s; }
// Running order of a qualifying session: quickest first; no time (NaN / Infinity) at the back in driver order.
export function qualiOrder(times) {
  return times.map((t, k) => k).sort((a, b) => {
    const ta = isFinite(times[a]) && times[a] > 0 ? times[a] : Infinity, tb = isFinite(times[b]) && times[b] > 0 ? times[b] : Infinity;
    return ta - tb || a - b;
  });
}
export const gridFromTimes = (times) => slotsFromOrder(qualiOrder(times));

// Where a qualifying lap starts: a rolling start ROLL metres before the line (every circuit has 230 m of straight
// there), already at a fair speed, so the clock starts on a flying lap. The reference laps start the same way.
export const ROLL = 220;
export function rollingStart(T, kind = 'car') {
  const i = ((T.n - Math.round(ROLL / T.ds)) % T.n + T.n) % T.n;
  const vm = speedProfile(T, SPECS[kind] || SPECS.car)[i];
  return { i, v0: Math.min(35, vm * 0.7) };
}

// One AI flying lap on track T, run a few steps at a time (main.js spreads it over the player's lap, no hitch).
// step(n) -> true when done; .time = the lap from line to line (NaN if it never got round).
export function refLap(T, kind, skill, { dt = 1 / 120, maxT = 600 } = {}) {
  const st = rollingStart(T, kind), c = makeCar(T, st.i, 0, kind);
  c.v = st.v0;
  let t = 0, t0 = NaN, laps = -1, check = true, prevS = c.s;
  const run = { time: NaN, done: false, step(n = Infinity) {
    for (let k = 0; k < n && !run.done; k++) {
      stepCar(c, aiInput(c, T, { skill, lane: 0 }, [c]), dt, T); autoRecover(c, T, dt); t += dt;
      if (c.s > T.L * 0.4 && c.s < T.L * 0.6) check = true;
      if (prevS > T.L * 0.8 && c.s < T.L * 0.2 && check) { check = false; if (++laps === 0) t0 = t; else { run.time = t - t0; run.done = true; } }
      prevS = c.s;
      if (t > maxT) run.done = true;
    }
    return run.done;
  } };
  return run;
}

// Reference pace for a field: laps at the lowest and highest skill, then any skill in between (log-time
// interpolation; the AI's lap time is not simply 1 / skill). Falls back to the speed profile if a lap fails.
export function qualiPace(T, kind, skills) {
  const lo = Math.min(...skills), hi = Math.max(...skills);
  const a = refLap(T, kind, lo), b = hi - lo > 1e-4 ? refLap(T, kind, hi) : a;
  const profile = (sk) => { const vm = speedProfile(T, SPECS[kind] || SPECS.car); let s = 0; for (let i = 0; i < T.n; i++) s += T.ds / Math.max(5, vm[i] * sk); return s * 1.12; };
  return {
    get done() { return a.done && b.done; },
    run(n = Infinity) { a.step(n); if (b !== a) b.step(n); return this.done; },
    lapAt(sk) {
      this.run();
      const ta = isFinite(a.time) ? a.time : profile(lo), tb = isFinite(b.time) ? b.time : profile(hi);
      if (b === a || hi - lo < 1e-4) return ta * (lo / sk) ** 0.6;
      const f = (sk - lo) / (hi - lo);
      return Math.exp(Math.log(ta) + (Math.log(tb) - Math.log(ta)) * f);
    },
    get ref() { return { lo, hi, tLo: a.time, tHi: b.time }; },
  };
}

// The rivals' qualifying times. skills[k]: effective skill (skill x difficulty) of driver k, or null for the
// player (left NaN: main.js fills in your lap). spread: 1 sigma as a fraction of the lap (0.25 %).
export function aiQualiTimes(skills, pace, seed, spread = 0.0025) {
  const r = seeded((seed ^ 0x3c6ef372) >>> 0);
  return skills.map((sk) => {
    const g = r() + r() + r() - 1.5;   // about normal, sigma 0.5
    return sk == null ? NaN : pace.lapAt(sk) * (1 + g * 2 * spread);
  });
}
