// Replay recorder + director: ring buffer, interpolation, any grid size, trackside cameras on every circuit.
//   node tests/replay.mjs
import * as THREE from '../vendor/three.module.js';
import { buildTrack } from '../src/track.js';
import { CIRCUITS } from '../src/circuits.js';
import { ReplayRecorder, ReplayPlayer, makeProxies, tracksideCameras } from '../src/replay.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

const T = buildTrack(CIRCUITS[0].layout, CIRCUITS[0]);
for (const N of [6, 12]) {
  const cars = Array.from({ length: N }, (_, k) => ({ kind: k % 2 ? 'bike' : 'car', name: `C${k}`, player: k === N - 1, livery: { main: 0xffffff },
    x: 0, z: 0, h: 0, v: 50, s: 0, laps: 0, input: { brake: 0, throttle: 1 }, lean: 0 }));
  const rec = new ReplayRecorder(N);
  // 400 s of racing at the 120 Hz physics step: each car runs round the centre line at its own speed
  const STEP = 1 / 120;
  for (let t = 0; t < 400; t += STEP) {
    cars.forEach((c, k) => {
      const d = (t * (48 + k)) % T.L, i = Math.floor(d / T.ds) % T.n;
      c.x = T.px[i]; c.z = T.pz[i]; c.h = T.ang[i]; c.s = d; c.laps = Math.floor((t * (48 + k)) / T.L); c.lean = Math.sin(t);
    });
    rec.sample(t, cars, T.L);
  }
  check(rec.count === rec.cap && rec.cap === 9000, `${N} cars: ring holds 5 minutes at 30 Hz (${rec.count} frames)`);
  check(Math.abs(rec.t1 - rec.t0 - 300) < 0.2 && rec.t1 > 399.9, `${N} cars: oldest frame dropped (${rec.t0.toFixed(1)}..${rec.t1.toFixed(1)} s)`);
  check(rec.bytes < 16 * 1048576, `${N} cars: memory ${(rec.bytes / 1048576).toFixed(1)} MB`);
  let mono = true; for (let i = 1; i < rec.count; i++) if (rec.timeAt(i) <= rec.timeAt(i - 1)) mono = false;
  check(mono, `${N} cars: frames in time order across the ring wrap`);
  const pb = new ReplayPlayer(rec, T, cars);
  const px = makeProxies(cars);
  pb.seek(250.01); pb.apply(px);
  const k = 3, d = (250.01 * (48 + k)) % T.L;
  const i = Math.floor(d / T.ds) % T.n;
  check(Math.hypot(px[k].x - T.px[i], px[k].z - T.pz[i]) < 3, `${N} cars: interpolated pose matches the recorded run (${Math.hypot(px[k].x - T.px[i], px[k].z - T.pz[i]).toFixed(2)} m)`);
  check(px.length === N && px.every((p) => isFinite(p.x) && isFinite(p.h)), `${N} cars: a proxy per car`);
  // director: run 60 s of playback, every frame gives a finite camera; it cuts between shot types
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.2, 5000);
  const meshes = cars.map(() => ({ userData: {} }));
  const types = new Set(); let finite = true;
  pb.seek(pb.t0); pb.playing = true;
  for (let f = 0; f < 60 * 60; f++) {
    pb.step(1 / 60); pb.apply(px);
    const info = pb.camera(cam, px, meshes, 1 / 60);
    types.add(info.type);
    if (![cam.position.x, cam.position.y, cam.position.z, cam.fov].every(isFinite)) finite = false;
  }
  check(finite, `${N} cars: camera stays finite`);
  check(types.has('trackside') && types.size >= 3, `${N} cars: director cuts between ${[...types].join(', ')}`);
  pb.follow = 'player'; pb.shot = null; pb.apply(px);
  check(pb.targetIndex(px) === N - 1, `${N} cars: follow-you targets the player`);
}
{
  // near-tied finishers: the director must still follow the real winner (Float32 storage)
  const cars = [0, 1, 2].map((k) => ({ kind: 'car', name: `F${k}`, livery: { main: 0 }, x: k, z: 0, h: 0, v: 40, s: 10, laps: 3,
    finished: k < 2, finishTime: [80.0021, 80.0019][k] ?? 0, input: {} }));
  const rec = new ReplayRecorder(3);
  rec.sample(0, cars, T.L); rec.sample(1, cars, T.L);
  const pb = new ReplayPlayer(rec, T, cars), px = makeProxies(cars);
  pb.seek(0.5); pb.apply(px);
  check(pb.targetIndex(px) === 1, `tied finish: leader is the car that finished 0.2 ms earlier (index ${pb.targetIndex(px)})`);
}
for (const c of CIRCUITS) {
  const Tc = buildTrack(c.layout, c);
  const cams = tracksideCameras(Tc, Math.max(8, Math.min(12, Math.round(Tc.L / 450))));
  const off = cams.every((q) => { let best = Infinity; for (let i = 0; i < Tc.n; i++) best = Math.min(best, Math.hypot(q.x - Tc.px[i], q.z - Tc.pz[i])); return best > Tc.hw + 2; });
  check(cams.length >= 8 && cams.length <= 12 && off, `${c.id}: ${cams.length} trackside cameras, all off the track`);
}
process.exit(fails ? 1 : 0);
