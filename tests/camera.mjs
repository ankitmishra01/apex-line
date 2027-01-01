// Headless checks for the driving cameras (src/camrig.js): chase-cam springs, look-into-the-corner, speed FOV,
// the cockpit head under g, reduced motion, and snapping on a reset. Run: node tests/camera.mjs
import { CamRig, CAM } from '../src/camrig.js';
import { Feel } from '../src/feel.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const DT = 1 / 60;
const car = (o = {}) => ({ kind: 'car', x: 0, z: 0, h: 0, v: 0, vy: 0, yawRate: 0, t: 0, ...o });
// drive c for secs with accel a (m/s^2) and yaw rate r, returning the rig
function run(rig, c, secs, { a = 0, r = 0, vy = 0, mode = 'chase', calm = 1 } = {}) {
  for (let t = 0; t < secs; t += DT) {
    c.t += DT; c.v = Math.max(0, c.v + a * DT); c.yawRate = r; c.vy = vy; c.h += r * DT;
    c.x += (Math.cos(c.h) * c.v - Math.sin(c.h) * c.vy) * DT; c.z += (Math.sin(c.h) * c.v + Math.cos(c.h) * c.vy) * DT;
    rig.update(c, { mode, calm });
  }
  return rig;
}
// camera position in the car frame: [forward, right]
const rel = (rig, c, p = rig.pos) => {
  const dx = p.x - c.x, dz = p.z - c.z, ch = Math.cos(c.h), sh = Math.sin(c.h);
  return [dx * ch + dz * sh, -dx * sh + dz * ch];
};

// ---- chase: range breathes with acceleration
{
  const A = new CamRig(), ca = car({ v: 40 }); run(A, ca, 1.5, { a: 10 });
  const B = new CamRig(), cb = car({ v: 60 }); run(B, cb, 1.5, { a: -35 });
  const C = new CamRig(), cc = car({ v: 50 }); run(C, cc, 1.5);
  const da = -rel(A, ca)[0], db = -rel(B, cb)[0], dc = -rel(C, cc)[0];
  console.log(`  chase range: accel ${da.toFixed(2)} m, cruise ${dc.toFixed(2)} m, braking ${db.toFixed(2)} m`);
  check(da > dc + 0.2 && db < dc - 0.5, 'car pulls away under power, the camera closes in under braking');
  check(db > CAM.car.back - 2 && da < CAM.car.back + 1.5, 'range changes stay subtle (within ~1.5 m)');
}
// ---- chase: a slide shows the flank, and the camera looks into the corner
{
  const L = new CamRig(), cl = car({ v: 40 }); run(L, cl, 2, { r: 0.5 });
  const lookSide = rel(L, cl, L.look)[1];
  check(lookSide > 0.5, `looks into a right-hand corner (look point ${lookSide.toFixed(2)} m right of the nose)`);
  const R = new CamRig(), c = car({ v: 40 }); run(R, c, 2, { r: 0.6, vy: -4 });
  const [, side] = rel(R, c);
  console.log(`  right-hander with the rear sliding: camera ${side.toFixed(2)} m to the side`);
  check(Math.abs(side) > 0.3 && Math.abs(side) < 3.5, 'the chase view swings a little off the car\'s axis in a slide, never far');
}
// ---- chase: a quick direction change lags a beat
{
  const R = new CamRig(), c = car({ v: 30 }); run(R, c, 0.5);
  run(R, c, 0.2, { r: 1.2 });
  const lag = Math.atan2(rel(R, c)[1], -rel(R, c)[0]);
  check(lag > 0.02, `camera yaw lags a snap turn (${(lag * 57.3).toFixed(1)} deg behind)`);
  run(R, c, 3);
  check(Math.abs(rel(R, c)[1]) < 0.05, 'and settles back behind the car on the straight');
}
// ---- FOV with speed
{
  const f = (v, calm = 1) => { const R = new CamRig(), c = car({ v }); run(R, c, 3, { calm }); return R.fov; };
  const f0 = f(0), f40 = f(40), f90 = f(90);
  console.log(`  FOV: rest ${f0.toFixed(1)}, 144 km/h ${f40.toFixed(1)}, 324 km/h ${f90.toFixed(1)}; reduced motion at 324 km/h ${f(90, 0.35).toFixed(1)}`);
  check(f0 < f40 && f40 < f90 && f90 < 82, 'FOV opens with speed and stays below 82 deg');
  check(f40 - f0 > (f90 - f40), 'most of the FOV change comes early (flattens at the top)');
  check(f(90, 0.35) < f90 - 4, 'reduced motion: much smaller FOV change');
  const R = new CamRig(), c = car({ v: 90 }); run(R, c, 3); const before = R.fov; run(R, c, 0.3, { a: -45 });
  check(R.fov < before - 0.5, `FOV pulls back under a big stop (${before.toFixed(1)} -> ${R.fov.toFixed(1)})`);
}
// ---- cockpit: head moves with g
{
  const R = new CamRig(), c = car({ v: 70 }); run(R, c, 1, { mode: 'cockpit' });
  const e0 = rel(R, c)[0];
  run(R, c, 0.4, { a: -40, mode: 'cockpit' });
  const e1 = rel(R, c)[0];
  check(e1 > e0 + 0.01 && e1 - e0 < 0.07, `braking throws the head forward (${((e1 - e0) * 100).toFixed(1)} cm)`);
  const Q = new CamRig(), q = car({ v: 50 }); run(Q, q, 1.2, { r: 0.6, mode: 'cockpit' });
  const lat = rel(Q, q)[1];
  check(lat < -0.01 && lat > -0.07, `a right-hander moves the head to the left, outward (${(lat * 100).toFixed(1)} cm)`);
  check(Q.roll > 0 && Q.roll < 0.045, `a small net roll in the corner (${(Q.roll * 57.3).toFixed(2)} deg)`);
  const Z = new CamRig(), z = car({ v: 50 }); run(Z, z, 1.2, { r: 0.6, mode: 'cockpit', calm: 0.35 });
  check(Math.abs(rel(Z, z)[1]) < Math.abs(lat) * 0.7, 'reduced motion: less head movement');
}
// ---- road buzz: only at full motion, grows with speed
{
  const spread = (v, calm) => { const R = new CamRig(), c = car({ v }); let lo = 9, hi = -9; for (let k = 0; k < 120; k++) { run(R, c, DT, { calm }); lo = Math.min(lo, R.pos.y); hi = Math.max(hi, R.pos.y); } return hi - lo; };
  check(spread(85, 1) > spread(25, 1) && spread(85, 1) < 0.03, `road buzz grows with speed and stays tiny (${(spread(85, 1) * 1000).toFixed(1)} mm at 306 km/h)`);
  check(spread(85, 0.35) < 0.002, 'reduced motion: no road buzz');
}
// ---- snapping: a reset onto the track does not swing the camera across the circuit
{
  const R = new CamRig(), c = car({ v: 40 }); run(R, c, 1);
  c.x += 200; c.h = Math.PI / 2; R.update(c, { mode: 'chase' });
  const [f, s] = rel(R, c);
  check(Math.abs(f + CAM.car.back) < 1.5 && Math.abs(s) < 0.2, 'snaps behind the car after a reset');
  const c2 = car({ t: 0 }); R.update(c2, { mode: 'chase' });
  check(Math.abs(rel(R, c2)[1]) < 0.2, 'snaps on a new race (clock back to 0)');
}
// ---- every vehicle kind and view returns finite numbers
{
  let ok = true;
  for (const kind of ['car', 'bike', 'truck']) for (const mode of ['chase', 'cockpit']) {
    const R = new CamRig(), c = car({ kind, v: 30 });
    for (let k = 0; k < 60; k++) { c.t += DT; R.update(c, { mode, eye: kind === 'car' ? null : { x: c.x, y: 1.2, z: c.z } }); }
    ok = ok && [R.pos.x, R.pos.y, R.pos.z, R.look.x, R.look.y, R.look.z, R.fov, R.roll].every(Number.isFinite);
  }
  check(ok, 'car / bike / truck, chase and cockpit: finite output');
}

// ---- surface shake floors (feel.js): kerbs shake more when hit fast; grass / two wheels off a little
{
  const f = new Feel({ mode: 'full', rumble: false });
  f.surface(true, false, 15, DT); const slow = f.trauma.floor;
  f.surface(true, false, 70, DT); const fast = f.trauma.floor;
  f.surface(false, false, 40, DT, 0.5); const edge = f.trauma.floor;
  f.surface(false, false, 40, DT, 0); const road = f.trauma.floor;
  check(fast > slow && fast <= 0.1 && slow >= 0.05, `kerb shake grows with speed (${slow.toFixed(3)} -> ${fast.toFixed(3)})`);
  check(edge > 0 && edge < fast && road === 0, `two wheels off: a light shake (${edge.toFixed(3)}), none on clean tarmac`);
}
console.log(fails ? `\n${fails} FAILED` : '\nall camera checks passed');
process.exit(fails ? 1 : 0);
