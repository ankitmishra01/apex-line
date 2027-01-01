// Damage measurement (prints, does not assert): one AI car alone on a circuit, same skill and seed, at
// different damage states, for car, bike and truck. Prints lap time (+% vs clean), top speed, mean
// corner-apex speed and line deviation. tests/damage.mjs asserts the bands on the same measure().
// Run: node tests/damage-measure.mjs [circuit-id]
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { partEffects } from '../src/impact.js';

export const CASES = {
  car: [['clean', {}], ['dmg 0.3', { damage: 0.3 }], ['dmg 0.6', { damage: 0.6 }], ['dmg 0.9', { damage: 0.9 }],
    ['front wing gone', { wing: true }], ['bent wheel FL', { bend: [0, 0.8, 0, 0] }], ['parts (rear wing+pods)', { parts: ['rearWing', 'sidepodL', 'sidepodR'] }]],
  bike: [['clean', {}], ['dmg 0.3', { damage: 0.3 }], ['dmg 0.6', { damage: 0.6 }], ['dmg 0.9', { damage: 0.9 }],
    ['fairing lost', { parts: ['fairing'] }], ['bent fork', { parts: ['fork'] }]],
  truck: [['clean', {}], ['dmg 0.3', { damage: 0.3 }], ['dmg 0.6', { damage: 0.6 }], ['dmg 0.9', { damage: 0.9 }],
    ['bumper+panel', { parts: ['bumper', 'panelL'] }]],
};

export function applyState(c, st) {
  c.damage = st.damage || 0;
  if (st.wing) { c.partsLost.frontWing = true; c.partsLost.frontEndplate = true; c.wingDamage = 1; }
  for (const p of st.parts || []) c.partsLost[p] = true;
  if (st.bend) c.wheelDamage = st.bend.slice();
  if (st.wing || st.parts || st.bend) c.partsFx = partEffects(c);
}

// One car, `laps` laps; returns the mean of laps 2..laps (lap 1 is a standing start) and the stats over them.
export function measure(T, kind, st, { laps = 3, skill = 0.95 } = {}) {
  const c = makeCar(T, 0, 0, kind);
  c.tyreT = 20;
  applyState(c, st);
  const drv = { skill, lane: 0 };
  let t = 0, laps0 = -1, prevS = c.s, chk = true, lapStart = 0;
  const times = [];
  let top = 0, dev2 = 0, devN = 0, prevV = 0, falling = false, grass = 0;
  const apex = [];
  const dt = 1 / 120;
  while (t < 200 * laps && times.length < laps - 1) {
    const inp = aiInput(c, T, drv, [c]);
    c.input = inp;
    stepCar(c, inp, dt, T);
    collideCars([c], dt);
    c.impact = null;
    t += dt;
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) chk = true;
    if (prevS > T.L * 0.8 && c.s < T.L * 0.2 && chk) { laps0++; chk = false; if (laps0 >= 1) times.push(t - lapStart); lapStart = t; }
    prevS = c.s;
    if (laps0 >= 1) {
      top = Math.max(top, c.v);
      const d = c.lat - T.line[c.idx]; dev2 += d * d; devN++;
      if (c.onGrass) grass += dt;
      if (c.v < prevV - 1e-4) falling = true;
      else if (falling && c.v > prevV + 1e-4) { falling = false; if (prevV < 0.85 * top) apex.push(prevV); }
      prevV = c.v;
    }
  }
  const lap = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
  const ap = apex.length ? apex.reduce((a, b) => a + b, 0) / apex.length : 0;
  return { lap, top, apex: ap, dev: Math.sqrt(dev2 / Math.max(1, devN)), grass, damage: c.damage, laps: times.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const id = process.argv[2];
  const circ = id ? CIRCUITS.find((x) => x.id === id) : null;
  const T = circ ? buildTrack(circ.layout, circ) : buildTrack();
  console.log(`circuit: ${circ ? circ.name : 'default'} (${T.L.toFixed(0)} m)`);
  for (const kind of ['car', 'bike', 'truck']) {
    let base = null;
    console.log(`\n${kind}`);
    console.log('  state                     lap s     +%     top km/h  apex km/h  line dev m  grass s');
    for (const [name, st] of CASES[kind]) {
      const r = measure(T, kind, st);
      if (!base) base = r;
      const pct = ((r.lap / base.lap - 1) * 100).toFixed(1);
      console.log(`  ${name.padEnd(24)} ${r.lap.toFixed(2).padStart(7)} ${pct.padStart(6)}  ${(r.top * 3.6).toFixed(1).padStart(8)}  ${(r.apex * 3.6).toFixed(1).padStart(8)}  ${r.dev.toFixed(2).padStart(9)}  ${r.grass.toFixed(1).padStart(6)}`);
    }
  }
}
