// Impact feedback: trauma shake, hit-stop, FOV punch, slow-mo crash cam, rumble, debris pools.
//   node tests/feel.mjs
import * as THREE from '../vendor/three.module.js';
import {
  Feel, Trauma, HitStop, FovPunch, noise1, bandOf, sevOf, readImpact, partKey, rumble, feelMode, crashCamSpot,
  CAM_LIMITS, TRAUMA_DECAY, HITSTOP_CAP_MS, HITSTOP_SCALE, FOV_EASE, SLOWMO, RUMBLE, diagramSvg, DIAGRAM_PARTS,
} from '../src/feel.js';
import { Effects } from '../src/effects.js';
import { setQuality } from '../src/quality.js';
import { buildTrack } from '../src/track.js';
import { makeCar, stepCar } from '../src/physics.js';
import { CIRCUITS } from '../src/circuits.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const DT = 1 / 120;

// ---- bands and severity ----
check(bandOf(1) === 0 && bandOf(2) === 1 && bandOf(5) === 2 && bandOf(15) === 3 && bandOf(30) === 4, 'bands: none / touch / hit / heavy / big at 1, 2, 5, 15, 30 m/s');
check(sevOf(1.5) === 0 && sevOf(30) === 1 && sevOf(10) > sevOf(5), 'severity 0 at 1.5 m/s, 1 at 30, monotonic');
{
  const a = readImpact({ strength: 0.9, x: 1, z: 2, kind: 'wall' }), b = readImpact({ vn: 13, vt: 4, nx: 1, nz: 0, part: 'nose', barrier: 'tyres', sev: 0.4, band: 3 });
  check(a.band === 4 && Math.abs(a.vn - 27) < 1e-9 && b.band === 3 && b.barrier === 'tyres' && b.vt === 4, 'readImpact accepts the legacy {strength} and the new {vn, band, barrier} contract');
}

// ---- trauma ----
{
  const tr = new Trauma({ seed: 3 });
  tr.add(0.4); tr.add(0.9);
  check(tr.t === 1, 'trauma clamps at 1');
  const curve = [];
  let t = 0, zeroAt = null;
  while (t < 1.5) { curve.push(tr.t); tr.update(DT); t += DT; if (zeroAt === null && tr.t === 0) zeroAt = t; }
  const mono = curve.every((v, i) => i === 0 || v <= curve[i - 1]);
  check(mono && zeroAt !== null && zeroAt <= 1 / TRAUMA_DECAY + DT, `trauma decays monotonically to 0 within 1/decay = ${(1 / TRAUMA_DECAY).toFixed(2)} s (at ${zeroAt?.toFixed(3)} s)`);
  check(TRAUMA_DECAY >= 1 && TRAUMA_DECAY <= 1.5, `decay ${TRAUMA_DECAY}/s is inside 1.0-1.5`);
  tr.t = 0.5;
  check(Math.abs(tr.shake - 0.25) < 1e-12, 'shake = trauma squared (0.5 -> 0.25)');
  tr.t = 0; tr.floor = 0.2;
  check(Math.abs(tr.shake - 0.04) < 1e-12, 'a gravel floor of 0.2 keeps a small shake (0.04)');
}
// ---- deterministic smooth noise and limits ----
{
  let same = true, maxAbs = 0, maxStep = 0, differs = false;
  for (let k = 0; k < 2000; k++) {
    const t = k * 0.0173;
    const a = noise1(5, t), b = noise1(5, t);
    if (a !== b) same = false;
    if (noise1(6, t) !== a) differs = true;
    maxAbs = Math.max(maxAbs, Math.abs(a));
    maxStep = Math.max(maxStep, Math.abs(noise1(5, t + 0.001) - a));
  }
  check(same && differs, 'noise is identical for the same seed and t, and differs between seeds');
  check(maxAbs <= 1 && maxStep < 0.01, `noise stays in -1..1 and is smooth (max change ${maxStep.toFixed(4)} per 0.001)`);
  const tr = new Trauma({ seed: 9 }); tr.t = 1;
  const o = {}, o2 = {};
  let ang = 0, off = 0;
  for (let k = 0; k < 3000; k++) {
    tr.sample(CAM_LIMITS.chase, 1, o, k * 0.0041);
    ang = Math.max(ang, Math.abs(o.yaw), Math.abs(o.pitch)); off = Math.max(off, Math.abs(o.x), Math.abs(o.y), Math.abs(o.z));
  }
  check(ang * 180 / Math.PI <= 3 + 1e-9 && off <= 0.25 + 1e-9 && ang > 0, `chase cam shake stays within 3 deg / 0.25 m (max ${(ang * 180 / Math.PI).toFixed(2)} deg, ${off.toFixed(3)} m)`);
  tr.sample(CAM_LIMITS.chase, 1, o, 1.234); tr.sample(CAM_LIMITS.chase, 1, o2, 1.234);
  check(JSON.stringify(o) === JSON.stringify(o2), 'shake output identical for the same seed and t (replays, slow motion)');
  tr.sample(CAM_LIMITS.chase, 0.25, o2, 1.234);
  check(Math.abs(o2.yaw - o.yaw * 0.25) < 1e-12, 'reduced-motion scale 0.25 quarters the shake');
  check(CAM_LIMITS.cockpit.ang === 1.5 && CAM_LIMITS.cockpit.off === 0.03 && CAM_LIMITS.bikeCockpit.ang === 0.75, 'cockpit 1.5 deg / 0.03 m, bike onboard half');
}

// ---- hit-stop ----
{
  const hs = new HitStop();
  check(hs.trigger(1, 3) === 0 && hs.trigger(2, 11) === 0, 'no hit-stop on Touch or Hit');
  const h = hs.trigger(3, 12), h2 = new HitStop().trigger(3, 24.9);
  check(h >= 40 && h2 <= 70, `Heavy hit-stop ${h.toFixed(0)}-${h2.toFixed(0)} ms (40-70)`);
  const b1 = new HitStop().trigger(4, 25), b2 = new HitStop().trigger(4, 60);
  check(b1 >= 80 && b2 <= 120, `Big hit-stop ${b1.toFixed(0)}-${b2.toFixed(0)} ms (80-120)`);
  check(hs.scale === HITSTOP_SCALE && HITSTOP_SCALE === 0.05, 'sim time-scale 0.05 while held (physics still steps)');
  // a pile-up of big hits in one window never adds past 150 ms
  const p = new HitStop();
  let tot = 0;
  for (let k = 0; k < 10; k++) { tot += p.trigger(4, 40); p.update(0.01); }
  check(tot <= HITSTOP_CAP_MS + 1e-9 && tot >= 100, `stacked Big hits capped at ${HITSTOP_CAP_MS} ms (got ${tot.toFixed(0)})`);
  // cooldown: no new hit-stop within 0.5 s after one ends; allowed after
  const c = new HitStop();
  c.trigger(3, 20);
  let t = 0; while (c.active) { c.update(DT); t += DT; }
  c.update(0.2);
  check(c.trigger(4, 30) === 0, 'cooldown: no hit-stop 0.2 s after the last one ended');
  c.update(0.4);
  check(c.trigger(4, 30) > 0, 'after the 0.5 s cooldown a new one fires');
  // eases back to 1 within 60 ms of release
  const e = new HitStop(); e.trigger(4, 30);
  while (e.active) e.update(DT);
  const mid = e.scale;
  for (let k = 0; k < 8; k++) e.update(DT);
  check(mid < 1 && e.scale === 1, 'time-scale eases back to 1 within 60 ms');
  check(new HitStop().trigger(4, 30, { close: true }) === 0 && new HitStop().trigger(4, 30, { replay: true }) === 0, 'skipped in close racing and in replay');
}

// ---- FOV punch ----
{
  const f = new FovPunch();
  check(f.kick(2, 10) === 0, 'no FOV punch on a Hit');
  const a = f.kick(3, 12);
  check(a >= 3 && a <= 5 && Math.abs(f.value - a) < 1e-9, `Heavy punch +${a.toFixed(1)} deg, snaps in at once`);
  const g = new FovPunch(); const b = g.kick(4, 40);
  check(b >= 6 && b <= 8, `Big punch +${b.toFixed(1)} deg (6-8)`);
  let t = 0; while (g.value > 0) { g.update(DT); t += DT; }
  check(t >= 0.25 - DT && t <= 0.4 + DT, `eases back in ${(t * 1000).toFixed(0)} ms (250-400)`);
}

// ---- director: player Big crash, reduced motion, off, close racing, AI crashes ----
const big = readImpact({ vn: 32, band: 4 });
const spot = { x: 10, y: 3, z: 5 };
{
  const f = new Feel({ mode: 'full' });
  f.onImpact(big, { player: true, camSpot: spot, target: { x: 0, z: 0 } });
  check(f.hitStop.active && f.fovPunch.value > 6 && f.trauma.t === 1 && f.crashCam.active, 'player Big crash: trauma 1, hit-stop, FOV punch, slow-mo crash cam');
  // run 2 s of real time: slow-mo scale and duration inside 0.25-0.4x for 0.6-1.2 s
  let slowT = 0, minS = 1, real = 0, sim = 0;
  while (real < 2) { f.update(DT); real += DT; const s = f.simScale; sim += DT * s; minS = Math.min(minS, s); if (f.crashCam.scale <= SLOWMO.scale + 1e-9) slowT += DT; }
  check(minS <= HITSTOP_SCALE + 1e-9, 'hit-stop takes the sim down to 0.05x first');
  check(SLOWMO.scale >= 0.25 && SLOWMO.scale <= 0.4 && slowT >= 0.6 - 0.06 && slowT <= 1.2 + DT, `slow-mo ${SLOWMO.scale}x held ${slowT.toFixed(2)} s (0.6-1.2 s)`);
  check(!f.crashCam.active && f.simScale === 1 && sim < real, `crash cam returns; sim ran ${sim.toFixed(2)} s in ${real.toFixed(2)} s real`);
}
{
  const f = new Feel({ mode: 'calm' });   // prefers-reduced-motion
  f.onImpact(big, { player: true, camSpot: spot, target: { x: 0, z: 0 } });
  check(!f.hitStop.active && f.fovPunch.value === 0 && f.fov(60) === 60 && !f.crashCam.active && f.simScale === 1, 'reduced motion: no hit-stop, no FOV punch, no slow-mo');
  check(f.shakeScale === 0.25, 'reduced motion: shake x0.25');
  const cam = new THREE.PerspectiveCamera(); f.trauma.t = 1;
  f.applyCamera(cam, 'chase');
  const off = cam.position.length();
  check(off > 0 && off <= 0.25 * 0.25 * Math.sqrt(3) + 1e-9, `reduced-motion shake offset ${off.toFixed(4)} m (<= quarter of 0.25 m)`);
  const g = new Feel({ mode: 'off' }); g.onImpact(big, { player: true, camSpot: spot, target: {} }); g.trauma.t = 1;
  const cam2 = new THREE.PerspectiveCamera();
  check(!g.applyCamera(cam2) && cam2.position.length() === 0 && g.simScale === 1, '?shake=0 / Off: camera untouched, time untouched');
  check(feelMode(new URLSearchParams('shake=0')) === 'off' && feelMode(new URLSearchParams('shake=calm')) === 'calm' && feelMode(new URLSearchParams(''), 'calm') === 'calm', 'feelMode reads ?shake= and the saved menu choice');
}
{
  const f = new Feel({ mode: 'full' });
  f.onImpact(big, { player: true, close: true, inControl: true, camSpot: spot, target: {} });
  check(!f.hitStop.active && !f.crashCam.active && f.trauma.t === 1, 'close racing with the player in control: shake only, no hit-stop or slow-mo');
  const g = new Feel({ mode: 'full' });
  g.onImpact(big, { player: false, dist: 40, camSpot: spot, target: {} });
  check(g.trauma.t === 0 && !g.crashCam.active && !g.hitStop.active, 'an AI Big crash 40 m away while you drive: nothing');
  g.onImpact(big, { player: false, dist: 5, camSpot: spot, target: {} });
  check(g.trauma.t > 0 && g.trauma.t < 0.5 && !g.hitStop.active, 'an AI hit within 10 m of the camera adds some trauma, no hit-stop');
  const h = new Feel({ mode: 'full' });
  h.onImpact(big, { player: false, dist: 30, spectating: true, camSpot: spot, target: {} });
  check(h.crashCam.active, 'spectating (computer driving / finished): a nearby AI Big crash gets the crash cam');
  const n = new Feel({ mode: 'full', slowmo: false });
  n.onImpact(big, { player: true, camSpot: spot, target: {} });
  let minS = 1; for (let k = 0; k < 240; k++) { n.update(DT); minS = Math.min(minS, n.simScale); }
  check(minS === 1, 'slowmo off (?slowmo=0, tests): sim time-scale is always exactly 1');
  const s = new Feel({ mode: 'full' });
  s.onImpact(big, { player: true, camSpot: spot, target: {} }); s.crashCam.skip(); s.update(DT);
  check(!s.crashCam.active, 'any input skips the crash cam');
  check(new Feel().onImpact(readImpact({ vn: 8 }), { player: true }) === 2 && new Feel().hitStop.count === 0, 'a Hit never triggers hit-stop');
}

// ---- determinism: hit-stop / slow-mo change sim steps per real frame, never the step ----
{
  const T = buildTrack(CIRCUITS[0].layout, CIRCUITS[0]);
  const run = (useFeel) => {
    const c = makeCar(T, 5, 0, 'car'), f = new Feel({ mode: 'full' });
    let acc = 0, steps = 0, raceT = 0, frames = 0;
    const lapAt = [];
    while (steps < 2400) {
      const real = 1 / 60;
      if (useFeel) { f.update(real); if (frames % 90 === 10) f.onImpact(big, { player: true, camSpot: spot, target: c }); }
      acc += real * (useFeel ? f.simScale : 1);
      while (acc >= DT && steps < 2400) { stepCar(c, { throttle: 1, brake: 0, steer: 0.05 }, DT, T); raceT += DT; steps++; acc -= DT; if (steps % 600 === 0) lapAt.push(+raceT.toFixed(6)); }
      frames++;
    }
    return { x: c.x, z: c.z, v: c.v, raceT, lapAt, frames };
  };
  const a = run(false), b = run(true);
  check(a.x === b.x && a.z === b.z && a.v === b.v && a.raceT === b.raceT && JSON.stringify(a.lapAt) === JSON.stringify(b.lapAt),
    `same 2400 fixed steps give identical physics and sim-time timing with feel on (${a.frames} vs ${b.frames} frames)`);
}

// ---- rumble ----
{
  let calls = 0, last = null;
  const pads = [null, {}, { vibrationActuator: {} }, { vibrationActuator: { playEffect: (type, p) => { calls++; last = [type, p]; return Promise.resolve(); } } }];
  const n = rumble(RUMBLE[4], pads);
  check(n === 1 && calls === 1 && last[0] === 'dual-rumble' && last[1].duration === 300 && last[1].strongMagnitude === 1, 'Big rumble: dual-rumble 300 ms 1.0/1.0; pads without actuators skipped');
  check(RUMBLE[2][0] === 80 && RUMBLE[3][0] === 150 && RUMBLE[2][1] === 0.2 && RUMBLE[3][2] === 0.8, 'Hit 80 ms 0.2/0.4, Heavy 150 ms 0.6/0.8');
  let fired = 0;
  const off = new Feel({ getPads: () => pads, padActive: () => false });
  off.onImpact(big, { player: true });
  const on = new Feel({ getPads: () => [{ vibrationActuator: { playEffect: () => { fired++; } } }], padActive: () => true });
  on.onImpact(big, { player: true });
  check(calls === 1 && fired === 1, 'rumble only when a gamepad is in use');
}

// ---- HUD diagram helpers ----
{
  check(partKey('car', 'frontWing', 0, 0) === 'nose' && partKey('car', 'wheel_fl', 0, 0) === 'fl' && partKey('car', 'rear wheel right', 0, 0) === 'rr' &&
    partKey('car', null, 2.5, 0) === 'nose' && partKey('car', null, -2.4, 0) === 'rear' && partKey('car', null, 0, 0.8) === 'right' && partKey('bike', null, 0.9, 0) === 'front' &&
    partKey('truck', 'cab', 0, 0) === 'cab', 'contact -> diagram part (named parts and contact position)');
  check(partKey('car', 'sidepodL', 0, 0) === 'left' && partKey('car', 'sidepodR', 0, 0) === 'right' && partKey('car', 'wheelFR', 0, 0) === 'fr' &&
    partKey('car', 'wheelRL', 0, 0) === 'rl' && partKey('car', 'frontEndplate', 0, 0) === 'nose' && partKey('car', 'rearWing', 0, 0) === 'rear' &&
    partKey('truck', 'bumper', 0, 0) === 'cab' && partKey('truck', 'panelR', 0, 0) === 'right' && partKey('truck', 'sideL', 0, 0) === 'left' &&
    partKey('bike', 'side', 0, 0) === 'body' && partKey('bike', 'fairing', 0, 0) === 'fairing', 'physics contract part names (impact.js partOf / PART_KEYS) map onto the diagram');
  for (const k of Object.keys(DIAGRAM_PARTS)) {
    const svg = diagramSvg(k);
    check(DIAGRAM_PARTS[k].every((p) => svg.includes(`data-p="${p}"`)), `${k} diagram has every part (${DIAGRAM_PARTS[k].length})`);
  }
  const T = buildTrack(CIRCUITS[0].layout, CIRCUITS[0]), o = {};
  let ok = true;
  for (let k = 0; k < T.n; k += 37) for (const side of [-1, 1]) for (const alt of [0, 1]) {
    crashCamSpot(T, k, side, alt, o);
    const d = Math.hypot(o.x - (T.px[k] + T.nx[k] * T.wall * side), o.z - (T.pz[k] + T.nz[k] * T.wall * side));
    if (d < 13 || d > 25) ok = false;
  }
  check(ok, 'crash cam spot sits 15-25 m (about) from the impact on every part of the lap');
}

// ---- debris pools: 200-impact stress, zero growth ----
for (const level of ['low', 'medium', 'high']) {
  setQuality(level);
  const scene = new THREE.Scene();
  // a small tyre wall so the squash path runs too
  const geo = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 8), inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial(), 40), spots = [];
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 40; i++) { spots.push([i * 0.62, 20, 0, 1]); inst.setMatrixAt(i, m4.makeTranslation(i * 0.62, 0, 20)); }
  scene.add(inst);
  const fx = new Effects(scene, { ground: '#c0a080' });
  fx.attachBarriers({ tyres: { inst, spots }, barrierAt: () => 'armco', surfaceAt: () => 'gravel' });
  const BARS = ['concrete', 'armco', 'safer', 'tyres', 'blocks', 'car', null];
  const opts = { y: 0.3, band: 0, barrier: null, nx: 0, nz: 1, vt: 0 };
  let rng = 12345;
  const rand = () => ((rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const car = { x: 0, z: 0, h: 0.3, v: 30, livery: { main: 0xff6a13 } };
  const burst = (n) => {
    let maxAlive = 0;
    for (let k = 0; k < n; k++) {
      const vn = 2 + rand() * 38;
      opts.band = bandOf(vn); opts.barrier = BARS[k % BARS.length]; opts.vt = (rand() - 0.5) * 50;
      fx.impact(rand() * 20, 19 + rand() * 2, sevOf(vn), 0xff6a13, opts);
      if (k % 9 === 0) fx.partLost(car, ['wheelFL', 'frontWing', 'sidepodR', 'frontEndplate'][(k / 9) % 4], null);
      fx.tyre(Object.assign(car, { onGrass: true, idx: 0, lat: 9, slipAngle: 0.3, kerb: false }));
      for (let s = 0; s < 3; s++) fx.update(1 / 60);
      const st = fx.debris;
      maxAlive = Math.max(maxAlive, st.chip.alive + st.plate.alive);
    }
    return maxAlive;
  };
  burst(200);                       // warm the pools
  const s0 = fx.stats();
  const geos0 = new Set(); scene.traverse((o) => o.geometry && geos0.add(o.geometry));
  const maxAlive = burst(200);
  const s1 = fx.stats();
  const geos1 = new Set(); scene.traverse((o) => o.geometry && geos1.add(o.geometry));
  check(s1.children === s0.children && s1.materials === s0.materials && s1.objects === s0.objects && geos1.size === geos0.size,
    `${level}: 200 more impacts add no children (${s1.children}), materials (${s1.materials}) or geometries (${geos1.size})`);
  check(maxAlive <= s1.shardCap && s1.big <= s1.bigCap, `${level}: live shards ${maxAlive} <= ${s1.shardCap}, big parts ${s1.big} <= ${s1.bigCap}`);
  const SP = { low: [200, 300], medium: [400, 600], high: [600, 900] }[level];
  check(s1.sparks === SP[0] && s1.smoke === SP[1], `${level}: spark pool ${s1.sparks}, smoke/dust pool ${s1.smoke}`);
  check(s1.tyresHit > 0 && s1.blocks > 0, `${level}: tyre-wall squash and energy blocks respond (${s1.tyresHit} tyre hits, ${s1.blocks} blocks)`);
  // the debris all rests and sinks away
  // debris lies on the track for 20-38 s, then sinks away
  for (let k = 0; k < 60 * 12; k++) fx.update(1 / 60);
  const s12 = fx.stats();
  check(s12.alive > 0, `${level}: debris still lies on the track after 12 s (${s12.alive})`);
  for (let k = 0; k < 60 * 33; k++) fx.update(1 / 60);
  const s2 = fx.stats();
  check(s2.alive === 0, `${level}: every shard and part has gone after 45 s`);
  const t0 = performance.now();
  for (let k = 0; k < 200; k++) { opts.band = 4; opts.barrier = 'armco'; fx.impact(k % 20, 20, 1, 0xffffff, opts); }
  const per = (performance.now() - t0) / 200;
  check(per < 0.5, `${level}: ${per.toFixed(3)} ms per Big impact (CPU)`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall feel checks passed');
process.exit(fails ? 1 : 0);
