// Both cars in a contact show it: a rear-end shunt and a side swipe must dent BOTH cars' bodywork in the right
// zones (front of the car that hits, rear / side of the car that is hit), and both take damage.
// Run: node tests/contact-damage.mjs
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar, collideCars } from '../src/physics.js';
import { buildCarMesh, updateCarMesh } from '../src/carMesh.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const T = buildTrack(), dt = 1 / 120;
const ZN = ['front', 'rear', 'left', 'right'];

function crash(setup) {
  const a = makeCar(T, 40, 0), b = makeCar(T, 40, 0);
  setup(a, b);
  const ma = buildCarMesh({ main: 0xff0000, accent: 0xffffff, helmet: 0xffffff, number: 1 });
  const mb = buildCarMesh({ main: 0x0000ff, accent: 0xffffff, helmet: 0xffffff, number: 2 });
  let t = 0;
  for (let f = 0; f < 90; f++) {            // 1.5 s at 60 fps, 2 physics steps per frame, impacts consumed like main.js
    for (let k = 0; k < 2; k++) {
      for (const c of [a, b]) stepCar(c, { throttle: c === a ? 0.6 : 0.3, brake: 0, steer: 0 }, dt, T);
      collideCars([a, b], dt);
      for (const c of [a, b]) if (c.impact) { c.meshImpact = c.impact; c.impact = null; }
    }
    t += 1 / 60; a.t = b.t = t;
    updateCarMesh(ma, a); updateCarMesh(mb, b);
  }
  return { a, b, za: ma.userData.zone, zb: mb.userData.zone };
}
const fmt = (z) => z.map((v, k) => `${ZN[k]} ${v.toFixed(2)}`).join(', ');
const top = (z) => ZN[z.indexOf(Math.max(...z))];

// rear-end: A 12 m/s faster, 6 m behind B in the same lane
{
  const r = crash((a, b) => {
    const i = 60, ch = Math.cos(T.h?.[i] ?? 0);
    b.s = a.s; Object.assign(b, { x: a.x + Math.cos(a.h) * 6, z: a.z + Math.sin(a.h) * 6, h: a.h });
    a.v = 40; b.v = 28;
  });
  console.log(`rear-end: hitter [${fmt(r.za)}] dmg ${r.a.damage.toFixed(2)} | hit [${fmt(r.zb)}] dmg ${r.b.damage.toFixed(2)}`);
  check(r.a.damage > 0 && r.b.damage > 0, 'rear-end: both cars take damage');
  check(top(r.za) === 'front' && r.za[0] > 0.05, 'rear-end: the hitter shows a dented nose');
  check(top(r.zb) === 'rear' && r.zb[1] > 0.05, 'rear-end: the car hit shows a dented tail');
}
// side swipe: B alongside A, A steered into it
{
  const r = crash((a, b) => {
    const nx = -Math.sin(a.h), nz = Math.cos(a.h);
    Object.assign(b, { x: a.x + nx * 2.2, z: a.z + nz * 2.2, h: a.h }); a.v = b.v = 35; a.vy = 6;
  });
  console.log(`side swipe: A [${fmt(r.za)}] | B [${fmt(r.zb)}]`);
  const side = (z) => Math.max(z[2], z[3]);
  check(side(r.za) > 0.03 && side(r.zb) > 0.03, 'side swipe: both cars show side scrapes');
}
process.exit(fails ? 1 : 0);
