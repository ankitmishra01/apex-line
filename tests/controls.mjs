// Headless checks for input shaping (src/controls.js): keyboard ramps, counter-steer, the keyboard trail brake, pad
// dead zones and curves, and keyboard laps driven through the real shaper on every vehicle (a deliberately sloppy
// on/off driver who brakes late and keeps the brake key down into the turn). Run: node tests/controls.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar } from '../src/physics.js';
import { speedProfile } from '../src/ai.js';
import { CIRCUITS } from '../src/circuits.js';
import { KeyShaper, KEYS, padSteer, padPedal } from '../src/controls.js';
import { createAssist } from '../src/assist.js';
import * as THREE from '../vendor/three.module.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const dt = 1 / 120;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const timeTo = (f, goal, keys, sp = 0) => { const k = new KeyShaper(); let t = 0; while (t < 3 && !goal(k.step(keys, dt, sp))) t += dt; return t; };

// ---- keyboard shaping
{
  const slow = timeTo(null, (o) => o.steer >= 0.99, { steer: 1 }, 5), fast = timeTo(null, (o) => o.steer >= 0.99, { steer: 1 }, 80);
  check(slow < 0.32 && fast > slow * 1.3 && fast < 0.5, `steering to full lock: ${slow.toFixed(2)} s at 18 km/h, ${fast.toFixed(2)} s at 288 km/h`);
  const k = new KeyShaper(); for (let i = 0; i < 60; i++) k.step({ steer: 1 }, dt, 40);
  let t = 0; while (k.step({ steer: -1 }, dt, 40).steer > 0) t += dt;
  check(t < 1 / KEYS.STEER_LO, `counter-steer is quick: full right to centre in ${t.toFixed(2)} s`);
  const thr = timeTo(null, (o) => o.throttle >= 0.99, { throttle: 1 });
  check(thr > 0.12 && thr < 0.25, `throttle squeezed on over ${thr.toFixed(2)} s`);
  const brk = timeTo(null, (o) => o.brake >= 0.99, { brake: 1 });
  check(brk > 0.05 && brk < 0.15, `brake to full pedal in ${brk.toFixed(2)} s`);
  const s = new KeyShaper(); let o; for (let i = 0; i < 120; i++) o = s.step({ brake: 1, steer: 1 }, dt, 30);
  check(o.brake < 0.85 && o.brake > 0.7, `keyboard trail brake: ${o.brake.toFixed(2)} pedal at full lock`);
  const r = new KeyShaper(); for (let i = 0; i < 60; i++) r.step({ throttle: 1 }, dt); let off = 0; while (r.step({ throttle: 0 }, dt).throttle > 0) off += dt;
  check(off < 0.1, `lifting is quick (${off.toFixed(2)} s)`);
}
// ---- pad
check(padSteer(0.07) === 0 && padSteer(0.09) > 0 && padSteer(0.09) < 0.01, 'pad: dead zone, no jump at its edge');
check(Math.abs(padSteer(1) - 1) < 1e-9 && Math.abs(padSteer(-1) + 1) < 1e-9, 'pad: full stick is full lock');
check(padSteer(0.3) < 0.3 && padSteer(0.3) > 0.15, `pad: gentle centre (0.3 stick -> ${padSteer(0.3).toFixed(2)})`);
check(padPedal(0.03) === 0 && Math.abs(padPedal(1) - 1) < 1e-9 && padPedal(0.5) > 0.45, 'pad: trigger dead zone, full travel');

// ---- keyboard laps through the real shaper: a sloppy on/off driver
function keyboardLap(T, kind, late) {
  const c = makeCar(T, T.n - 6, 0, kind);
  const VM = speedProfile(T, c.spec);
  const sh = new KeyShaper();
  let t = 0, laps = -1, chk = true, prev = c.s, lapT = 0, grass = 0, worstDh = 0, slow = 0, maxSlow = 0, maxSa = 0;
  const keys = { throttle: 0, brake: 0, steer: 0 };
  while (t < 260 && laps < 1) {
    const v = Math.max(0, c.v);
    const look = 10 + v * 0.3;
    const j = (c.idx + Math.round(look / T.ds)) % T.n;
    const tx = T.px[j] + T.nx[j] * T.line[j], tz = T.pz[j] + T.nz[j] * T.line[j];
    const err = wrap(Math.atan2(tz - c.z, tx - c.x) - c.h);
    keys.steer = err > 0.03 ? 1 : err < -0.03 ? -1 : 0;
    // late: looks less far ahead for the braking point and aims a little faster
    const k = (c.idx + Math.round((v * (late ? 0.3 : 0.45) + 8) / T.ds)) % T.n;
    const want = VM[k] * (late ? 0.96 : 0.9);
    keys.throttle = v < want - 1 ? 1 : 0; keys.brake = v > want + 2 ? 1 : 0;
    stepCar(c, sh.step(keys, dt, v), dt, T);
    c.impact = null;
    if (c.onGrass) grass += dt;
    worstDh = Math.max(worstDh, Math.abs(wrap(c.h - T.ang[c.idx])));
    maxSa = Math.max(maxSa, Math.abs(c.slipAngle || 0));
    if (Math.abs(c.v) < 2 && t > 2) { slow += dt; maxSlow = Math.max(maxSlow, slow); } else slow = 0;
    if (c.s > T.L * 0.4 && c.s < T.L * 0.6) chk = true;
    if (prev > T.L * 0.8 && c.s < T.L * 0.2 && chk) { laps++; chk = false; if (laps === 1) lapT = t; }
    prev = c.s; t += dt;
  }
  return { laps, lapT, grass, worstDh, maxSlow, maxSa };
}
for (const id of ['lakeside-park', 'marina-quay', 'rani-bagh']) {
  const cc = CIRCUITS.find((x) => x.id === id);
  const T = buildTrack(cc.layout, cc);
  for (const kind of ['car', 'bike', 'truck']) {
    for (const late of [false, true]) {
      const r = keyboardLap(T, kind, late);
      const tag = `${id} ${kind}${late ? ' (late braker)' : ''}`;
      console.log(`  ${tag}: lap ${r.lapT.toFixed(1)} s, grass ${r.grass.toFixed(1)} s, worst heading error ${r.worstDh.toFixed(2)} rad, peak rear slip ${r.maxSa.toFixed(3)}`);
      check(r.laps >= 1 && r.worstDh < 1.0 && r.maxSlow < 2 && r.grass < 4, `${tag}: keyboard lap, no spin, not stuck, on the road`);
    }
  }
}
// ---- driving aids on the player's inputs (assist.js assistInput): TC on Light; TC, ABS and stability on Full
{
  const T = buildTrack(CIRCUITS[0].layout, CIRCUITS[0]);
  const A = createAssist(new THREE.Scene(), T);
  const car = (o) => Object.assign(makeCar(T, 40, 0), { v: 30, slipAngle: 0, steer: 0 }, o);
  const slideC = car({ slipAngle: 0.14 }), human = { throttle: 1, brake: 0, steer: 0.5, fire: false };
  A.setLevel('off');
  check(A.assistInput(slideC, human) === human, 'aids off: inputs untouched, even in a slide');
  A.setLevel('light');
  const l = A.assistInput(slideC, human);
  check(l.throttle < 0.8 && l.throttle >= 0.15 && human.throttle === 1, `Light: traction control cuts the power in a power slide (${l.throttle.toFixed(2)})`);
  const mild = car({ slipAngle: 0.08 });
  check(A.assistInput(mild, human) === human, 'Light: a small slide is left alone');
  const lock = car({ steer: 0.15 }), stomp = { throttle: 0, brake: 1, steer: 0.5, fire: false };
  check(A.assistInput(lock, stomp) === stomp, 'Light: no ABS');
  A.setLevel('full');
  const f = A.assistInput(lock, stomp);
  const demand = f.brake * (0.55 + Math.min(1.2, 0.15 * 4));
  check(f.brake < 1 && demand < 0.85, `Full: ABS keeps the pedal under the lock-up point while turning (${f.brake.toFixed(2)})`);
  check(A.assistInput(car({ steer: 0 }), stomp) === stomp, 'Full: ABS leaves a straight-line stop alone');
  const loose = car({ steer: 0.02, slipAngle: 0.12 });
  check(A.assistInput(loose, stomp).brake < 0.9, 'Full: the stability aid eases the brake when the rear steps out');
  check(A.assistInput(mild, human).throttle < 1, 'Full: traction control steps in earlier than on Light');
}
console.log(fails ? `\n${fails} FAILED` : '\nall controls checks passed');
process.exit(fails ? 1 : 0);
