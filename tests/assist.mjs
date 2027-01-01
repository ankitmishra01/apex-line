// Headless checks for the driving aids (src/assist.js): level mapping, the line colour, brake points, the overtake
// cue, that the AI and the sim are unchanged with the aids on, and that clear() leaves nothing in the scene.
// Run: node tests/assist.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars, SPECS } from '../src/physics.js';
import { aiInput } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { gridSlot } from '../src/grid.js';
import { createAssist, levelFor, parseAssist, profileFor, brakingDistance, colourFor } from '../src/assist.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const circ = CIRCUITS.find((c) => c.id === 'lakeside-park') || CIRCUITS[0];
const T = buildTrack(circ.layout, circ);
const ctx = { active: true, raceT: 30 };

// ---------- levels ----------
check(levelFor('auto', '0.9') === 'full', 'Auto + Easy = Full');
check(levelFor('auto', '0.96') === 'light', 'Auto + Medium = Light');
check(levelFor('auto', '1') === 'off', 'Auto + Hard = Off');
check(levelFor('auto', 'tt') === 'light', 'Auto + time trial = Light');
check(levelFor('off', '0.9') === 'off' && levelFor('full', '1') === 'full' && levelFor('light', '0.9') === 'light', 'an explicit setting overrides the difficulty');
check(parseAssist('full') === 'full' && parseAssist('bogus') === null, '?assist= parsing');

// ---------- place a car on the track ----------
const place = (i, v, lat = T.line[i], kind = 'car') => {
  const c = makeCar(T, i, lat, kind);
  c.v = v; c.player = true;
  return c;
};
// a hard corner at the end of a straight: the slowest corner with 200+ m of flat-out before its braking zone
const VM = profileFor(T);
let apex = -1;
for (let i = 0; i < T.n; i++) {
  const p = (i - 1 + T.n) % T.n, q = (i + 1) % T.n;
  if (!(VM[i] <= VM[p] && VM[i] <= VM[q]) || VM[i] > 50) continue;
  let k = i, flat = 0;
  while (VM[k] < 89 && VM[(k - 1 + T.n) % T.n] >= VM[k] - 0.01) k = (k - 1 + T.n) % T.n;   // back up the braking zone
  while (VM[k] >= 89 && flat < 400) { flat += T.ds; k = (k - 1 + T.n) % T.n; }
  if (flat >= 200 && (apex < 0 || VM[i] < VM[apex])) apex = i;
}
const back = (m) => (apex - Math.round(m / T.ds) + T.n) % T.n;
console.log(`hard corner after a straight at s=${T.s[apex].toFixed(0)} m, ${(VM[apex] * 3.6).toFixed(0)} km/h`);

{
  const scene = new THREE.Scene(), A = createAssist(scene, T);
  A.setLevel('full');
  // fast, 60 m before the hairpin: red
  const c = place(back(60), 80);
  const s1 = A.update(c, [c], 1 / 60, ctx);
  check(s1.colourName === 'red', `80 m/s 60 m before the hardest corner: red (${s1.colourName})`);
  // the longest straight, at a sane speed: green
  let best = 0, run = 0, at = 0;
  for (let i = 0; i < 2 * T.n; i++) { const k = i % T.n; if (Math.abs(T.curvS[k]) < 0.0016 && VM[k] > 85) { run++; if (run > best) { best = run; at = k; } } else run = 0; }
  const mid = (at - Math.floor(best / 2) + T.n) % T.n;
  const s2 = A.update(place(mid, 50), [], 1 / 60, ctx);
  check(s2.colourName === 'green', `50 m/s mid-straight: green (${s2.colourName})`);
  // brake point: the braking zone (brake point to apex) shrinks as the speed drops
  const d0 = back(250);
  const lens = [85, 70, 55].map((v) => { const st = A.update(place(d0, v), [], 1 / 60, ctx); return st.brakeLen; });
  console.log(`  braking zone at 85 / 70 / 55 m/s: ${lens.map((x) => x?.toFixed(0)).join(' / ')} m`);
  check(lens.every((x) => x != null) && lens[0] > lens[1] && lens[1] > lens[2], 'brake-point distance shrinks as speed drops');
  const bd = [80, 60, 40].map((v) => brakingDistance(v, 20));
  check(bd[0] > bd[1] && bd[1] > bd[2], `brakingDistance shrinks with speed (${bd.map((x) => x.toFixed(0)).join(' / ')} m)`);
  // Full shows the HUD hint and the chevrons; Light shows chevrons but no corner hint
  let hintSeen = '';
  const cf = place(back(260), 82);
  for (let k = 0; k < 40; k++) { const st = A.update(cf, [cf], 1 / 30, ctx); if (st.hint) hintSeen = st.hint.text; }
  check(/Brake in \d+ m → \d+ km\/h/.test(hintSeen), `Full: brake countdown hint ("${hintSeen}")`);
  check(A.info().chevrons, 'Full: brake chevrons shown');
  // a moving car (the corner index from nextCorner wobbles as the car moves): the hint must still settle and count down
  {
    const B = createAssist(new THREE.Scene(), T); B.setLevel('full');
    const seen = new Set();
    for (let k = 0; k < 60; k++) { const st = B.update(place(back(280 - k * 2), 70), [], 1 / 30, ctx); if (st.hint) seen.add(st.hint.text); }
    const counts = [...seen].filter((t) => /Brake in/.test(t));
    check(counts.length >= 2, `moving: the brake hint shows and counts down (${[...seen].join(' | ')})`);
    check(B.info().board, 'Full: upright brake board shown');
    B.clear();
  }
  A.setLevel('light');
  check(!A.state.hint, 'changing level clears the hint');
  let lightHint = null;
  for (let k = 0; k < 40; k++) { const st = A.update(cf, [cf], 1 / 30, ctx); if (st.hint) lightHint = st.hint.text; }
  check(!lightHint && A.info().chevrons && !A.info().apex, `Light: chevrons, no corner hint, no apex dot (${lightHint})`);
  check(A.info().segments < 128, `Light: dashed line (${A.info().segments} segments)`);
  // bikes and trucks: their own profiles (trucks brake earlier for a given speed: 40 m/s)
  const bz = ['car', 'bike', 'truck'].map((kind) => brakingDistance(44, 20, SPECS[kind]));
  const vz = ['car', 'bike', 'truck'].map((kind) => profileFor(T, SPECS[kind])[apex]);
  console.log(`  44 -> 20 m/s braking: car ${bz[0].toFixed(0)}, bike ${bz[1].toFixed(0)}, truck ${bz[2].toFixed(0)} m; corner speed car ${vz[0].toFixed(0)}, bike ${vz[1].toFixed(0)}, truck ${vz[2].toFixed(0)} m/s`);
  check(bz[2] > bz[0] && bz[1] > bz[0] && vz[2] < vz[0] && vz[1] < vz[0], 'bikes and trucks: their own profiles (longer braking, slower corners than the single-seater)');
  // ice / low gravity, if a circuit sets them: slower corners, longer braking
  const Tm = Object.assign(Object.create(Object.getPrototypeOf(T)), T, { mu: 0.5 });
  check(profileFor(Tm)[apex] < VM[apex], 'T.mu (ice) lowers the corner speed');
  A.setLevel('off');
  const so = A.update(cf, [cf], 1 / 30, ctx);
  check(!A.info().visible && !so.hint, 'Off: nothing shown');
  // clear(): nothing left
  A.setLevel('full'); A.update(cf, [cf], 1 / 30, ctx);
  const had = scene.children.length;
  A.clear();
  let left = 0; scene.traverse((o) => { if (o.userData.assist) left++; });
  check(had > 0 && left === 0 && scene.children.length === 0, `clear() leaves zero assist objects (${had} before, ${left} after)`);
}

// ---------- overtake cue ----------
{
  const scene = new THREE.Scene(), A = createAssist(scene, T);
  A.setLevel('full');
  // find a braking zone for a right or left corner with ~120 m to the apex
  const i = back(130);
  const me = place(i, 62, 0); me.player = true;
  const k = (i + Math.round(20 / T.ds)) % T.n;
  const rival = makeCar(T, k, 0); rival.v = 50;
  let ot = null;
  for (let f = 0; f < 20; f++) { const st = A.update(me, [me, rival], 1 / 30, ctx); if (st.overtake) ot = st.overtake; }
  check(!!ot && ot.kind === 'inside', `closing on a car before a braking zone: overtake cue (${ot && ot.text})`);
  // a car alongside on the inside: no cue
  const side = ot ? ot.side : 1;
  const along = makeCar(T, i, side * 4); along.v = 62;
  let ot2 = null;
  for (let f = 0; f < 20; f++) { const st = A.update(me, [me, rival, along], 1 / 30, ctx); if (st.overtake) ot2 = st.overtake; }
  check(!ot2, `car alongside: no overtake cue (${ot2 && ot2.text})`);
  A.clear();
}

// ---------- the AI and the sim are unchanged with the aids running ----------
function race(withAssist) {
  const Tr = buildTrack(circ.layout, circ);
  const scene = new THREE.Scene(), A = withAssist ? createAssist(scene, Tr) : null;
  A?.setLevel('full');
  const cars = [0, 1, 2, 3, 4, 5].map((k) => {
    const g = gridSlot(Tr, k), c = makeCar(Tr, g.i, g.lat);
    Object.assign(c, { drv: { skill: 0.96 - k * 0.01, lane: 0 }, laps: -1, prevS: c.s, check: true, lapStart: 0, times: [] });
    return c;
  });
  cars[5].player = true;
  let t = 0;
  const dt = 1 / 120;
  while (t < 260 && cars.some((c) => c.laps < 2)) {
    for (const c of cars) {
      stepCar(c, aiInput(c, Tr, c.drv, cars), dt, Tr);
      if (c.s > Tr.L * 0.4 && c.s < Tr.L * 0.6) c.check = true;
      if (c.prevS > Tr.L * 0.8 && c.s < Tr.L * 0.2 && c.check) { c.laps++; c.check = false; if (c.laps >= 1) c.times.push(t - c.lapStart); c.lapStart = t; }
      c.prevS = c.s;
    }
    collideCars(cars, dt);
    for (const c of cars) c.impact = null;
    if (A) A.update(cars[5], cars, dt, { active: true, raceT: t, arcade: true });
    t += dt;
  }
  A?.clear();
  return cars.map((c) => c.times.map((x) => x.toFixed(4)).join(',')).join(' | ');
}
const off = race(false), on = race(true);
console.log(`  lap times off: ${off}\n  lap times on:  ${on}`);
check(off === on && off.length > 10, 'identical lap times with the aids on and off');

// ---------- brake help (Full) is the player's only, and only when far too fast ----------
{
  const A = createAssist(new THREE.Scene(), T);
  A.setLevel('full');
  const c = place(back(30), 80);
  const human = { throttle: 1, brake: 0, steer: 0, fire: false };
  const out = A.assistInput(c, human);
  check(out.brake > 0 && out.brake <= 0.35 && human.brake === 0, `Full: a little brake when far too fast (${out.brake.toFixed(2)}), keys untouched`);
  A.setLevel('light');
  check(A.assistInput(c, human) === human, 'Light: no brake help');
  A.setLevel('full');
  const slow = place(back(30), 20);
  check(A.assistInput(slow, human) === human, 'Full: no brake help at a sane speed');
}

// ---------- the colour rule ----------
check(colourFor(80, 40, 92) === 2 && colourFor(40, 60, 92) === 0 && colourFor(55, 58, 92) === 1 && colourFor(80, 90, 92) === 0, 'colourFor: red / green / amber / flat-out');

console.log(fails ? `\n${fails} FAILED` : '\nall assist checks passed');
process.exit(fails ? 1 : 0);
