// Headless checks for the podium celebration (src/celebrate.js via src/podium.js): the animation runs without
// errors for every podium line-up, the drivers actually leave the ground, the player's driver reacts the most,
// second place is rueful before applauding, faces get drawn, and Low quality stays cheap.
// Run: node tests/podium.mjs
import * as THREE from '../vendor/three.module.js';
import { setQuality } from '../src/quality.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// A do-nothing 2D canvas, so podium.js (number plates) and the face drawing run under Node.
let draws = 0;
const ctx2d = new Proxy({}, {
  get: (o, k) => (k in o ? o[k] : (k === 'fillText' || k === 'fill' ? () => { draws++; } : () => ({ addColorStop() {} }))),
  set: (o, k, v) => { o[k] = v; return true; },
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
const { createPodium } = await import('../src/podium.js');

const LIV = [
  { main: 0x0fb5a6, accent: 0xf4f4f4, helmet: 0xffffff }, { main: 0x1d3f9a, accent: 0xffc72c, helmet: 0xffc72c },
  { main: 0xd6336c, accent: 0x111111, helmet: 0xf4f4f4 },
];
const spot = { x: 100, z: -40, tx: 1, tz: 0, nx: 0, nz: 1, o: 1 };
function run(youAt, { secs = 30, calm = false, kind = 'car' } = {}) {
  const scene = new THREE.Scene();
  const drivers = [0, 1, 2].map((k) => ({ livery: LIV[k], player: k === youAt, name: `Driver ${k + 1}`, kind }));
  const pod = createPodium(scene, spot, { colors: LIV.map((l) => l.main), count: 50, drivers, calm });
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 2000);
  const trace = [[], [], []];
  let err = null, camOk = true;
  try {
    for (let t = 0; t < secs; t += 1 / 60) {
      pod.update(1 / 60, 1 / 60);
      pod.camera(cam, t, calm);
      if (![cam.position.x, cam.position.y, cam.position.z].every(Number.isFinite)) camOk = false;
      pod.celebration.stats().forEach((s, k) => trace[k].push(s));
    }
  } catch (e) { err = e; }
  const st = pod.celebration.stats();
  pod.dispose();
  return { err, st, trace, camOk, scene };
}

for (const youAt of [0, 1, 2, -1]) {
  const label = youAt >= 0 ? `player P${youAt + 1}` : 'player off the podium';
  console.log(`\n== ${label}`);
  const d0 = draws;
  const r = run(youAt);
  check(!r.err, `30 s of celebration runs without errors${r.err ? ': ' + r.err.stack : ''}`);
  if (r.err) continue;
  check(r.trace.every((tr) => tr.every((s) => s.finite)), 'every pose is finite');
  check(r.camOk, 'camera positions are finite through wide shots and close-ups');
  const air = r.st.map((s) => s.maxAir);
  check(air[0] > 0.35, `the winner leaves the ground (max ${air[0].toFixed(2)} m)`);
  check(air[1] > 0.08 && air[2] > 0.12, `second and third hop too (max ${air[1].toFixed(2)} / ${air[2].toFixed(2)} m)`);
  // feet back on the step between jumps: every driver is grounded at some point after its first jump
  check(r.trace.every((tr) => tr.some((s, i) => i > 120 && s.air === 0)), 'drivers land again');
  if (youAt >= 0) check(air[youAt] === Math.max(...air), `your driver jumps highest (${air.map((a) => a.toFixed(2)).join(' / ')})`);
  const b1 = r.trace[1].map((s) => s.beat), iR = b1.indexOf('rueful'), iC = b1.indexOf('clap');
  check(iR >= 0 && iC > iR, 'second place is rueful first, then applauds');
  check(iR / 60 < 1.5 && (iC - iR) / 60 < 3.6, `the rueful moment is brief (${((iC - iR) / 60).toFixed(1)} s)`);
  check(r.st[0].beats.includes('trophy') && r.st[0].beats.includes('pump') && r.st[0].beats.includes('wave'), `winner: ${r.st[0].beats.join(', ')}`);
  check(r.st[2].beats.includes('clap') && r.st[2].beats.includes('wave2'), `third: ${r.st[2].beats.join(', ')}`);
  // out of step: the three never take off on the same frame
  const takeoff = r.trace.map((tr) => tr.findIndex((s) => s.air > 0));
  check(new Set(takeoff).size === 3, `drivers start out of step (first take-off at ${takeoff.map((f) => (f / 60).toFixed(2)).join(' / ')} s)`);
  check(draws > d0, 'faces are drawn');
  // expressions change over time (canvas redraws on expression change)
  check(r.trace.every((tr) => new Set(tr.map((s) => s.face)).size > 4), 'faces change expression');
  check(r.scene.children.length === 0, 'dispose removes everything');
}

console.log('\n== reduced motion and vehicles');
{
  const full = run(0, { secs: 12 }), calm = run(0, { secs: 12, calm: true });
  check(!calm.err && calm.st[0].maxAir < full.st[0].maxAir * 0.5, `reduced motion: smaller jumps (${calm.st[0].maxAir.toFixed(2)} vs ${full.st[0].maxAir.toFixed(2)} m)`);
  for (const kind of ['bike', 'truck']) { const r = run(1, { secs: 6, kind }); check(!r.err, `${kind} podium runs`); }
}

console.log('\n== quality');
{
  const tris = (q) => {
    setQuality(q);
    const scene = new THREE.Scene();
    const pod = createPodium(scene, spot, { count: 10, drivers: [0, 1, 2].map((k) => ({ livery: LIV[k], name: `D${k}` })) });
    let n = 0, m = 0;
    pod.celebration.group.traverse((o) => { if (o.isMesh) { m++; const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    pod.dispose();
    return { n, m };
  };
  const lo = tris('low'), hi = tris('high');
  check(lo.n < hi.n * 0.5, `Low figures are lighter: ${lo.n} vs ${hi.n} triangles (${lo.m} / ${hi.m} meshes)`);
  check(lo.n < 12000, `Low: three drivers, helmets and trophy under 12k triangles (${lo.n})`);
  setQuality('auto');
}

console.log(fails ? `\n${fails} FAILED` : '\nall podium checks passed');
process.exit(fails ? 1 : 0);
