// Damped springs (src/springs.js): natural frequency and damping ratio within 5 %, stability at large
// steps, impact kicks, per-class body-motion presets, rider slide distance.
//   node tests/springs.mjs
import { Spring, analytic, bodyMotion, BodyMotion, slideDistance, slideAlong, slideTime, G } from '../src/springs.js';
import { crashPose, crashBikePose, highsideFlight, HS_LAUNCH, buildBikeMesh, updateBikeMesh } from '../src/bikeMesh.js';
import { buildCarMesh, updateCarMesh, setPartLostHook, cornerOf } from '../src/carMesh.js';
import { REPLAY_FIELDS, NF, ReplayRecorder, makeProxies } from '../src/replay.js';
import { fixParts } from '../src/impact.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.abs(b);

// Release from x = 1 toward 0 and measure the free response: frequency from the zero-crossing spacing
// (half a damped period) and damping from the logarithmic decrement of successive extrema.
function measure(f, z, frameDt) {
  const s = new Spring(f, z, 1);
  const zeros = [], ext = [];
  let t = 0, prev = 1, peak = 0;
  for (let i = 0; i < 20 / frameDt && zeros.length < 4; i++) {
    s.step(0, frameDt); t += frameDt;
    if (Math.sign(s.x) !== Math.sign(prev)) {
      zeros.push(t - frameDt + frameDt * prev / (prev - s.x));     // linear interpolation of the crossing
      if (zeros.length > 1) ext.push(peak);
      peak = 0;
    }
    peak = Math.max(peak, Math.abs(s.x));
    prev = s.x;
  }
  const halfT = (zeros[3] - zeros[1]) / 2;
  const wd = Math.PI / halfT;
  const delta = Math.log(ext[0] / ext[1]);                         // per half period
  const zm = delta / Math.sqrt(Math.PI * Math.PI + delta * delta);
  const fn = wd / Math.sqrt(1 - zm * zm) / (2 * Math.PI);
  return { fn, zm };
}

console.log('== Frequency and damping');
for (const [f, z] of [[1.2, 0.3], [1.8, 0.5], [2.2, 0.55], [4, 0.5], [4.4, 0.65], [5, 0.2]]) {
  for (const dt of [1 / 120, 1 / 60]) {
    const { fn, zm } = measure(f, z, dt);
    check(near(fn, f, 0.05) && near(zm, z, 0.05), `${f} Hz, z ${z} at ${(1 / dt).toFixed(0)} fps: measured ${fn.toFixed(3)} Hz, z ${zm.toFixed(3)}`);
  }
}

console.log('\n== Against the exact solution');
{
  let worst = 0;
  for (const [f, z] of [[3.8, 0.65], [2, 1], [1.2, 0.45]]) {
    const s = new Spring(f, z, 0.03); s.v = -0.2;
    for (let i = 1; i <= 120; i++) { s.step(0.01, 1 / 120); worst = Math.max(worst, Math.abs(s.x - analytic(0.03, -0.2, 0.01, f, z, i / 120))); }
  }
  check(worst < 0.0015, `semi-implicit spring tracks the analytic oscillator (max error ${(worst * 1000).toFixed(2)} mm)`);
  const c = new Spring(3, 1, 1);
  let min = 1; for (let i = 0; i < 240; i++) { c.step(0, 1 / 120); min = Math.min(min, c.x); }
  check(min > -1e-3, 'critically damped spring does not overshoot');
}

console.log('\n== Robustness');
{
  const s = new Spring(18, 0.3, 0.04);                       // kerb hop: stiff, light damping
  for (let i = 0; i < 50; i++) s.step(0, 0.25);              // huge frame steps
  check(Number.isFinite(s.x) && Math.abs(s.x) < 0.04, 'stiff spring stays stable with 0.25 s steps');
  const p = new Spring(4, 0.5, 0.3); p.step(0, 0); p.step(0, -1); p.step(0, NaN);
  check(p.x === 0.3 && p.v === 0, 'zero, negative or NaN dt leaves the spring still (paused / hit-stop)');
  const k = new Spring(4, 0.6); k.kick(0.5);
  let peak = 0, end = 0; for (let i = 0; i < 240; i++) { k.step(0, 1 / 120); peak = Math.max(peak, k.x); end = k.x; }
  check(peak > 0.005 && Math.abs(end) < 1e-3, `impact kick shows an overshoot (${(peak * 1000).toFixed(1)} mm) and settles`);
}

console.log('\n== Body-motion presets');
{
  const car = bodyMotion('car'), bike = bodyMotion('bike'), tr = bodyMotion('truck');
  check(car.pitchF >= 3.5 && car.pitchR <= 5 && car.pitchR / car.pitchF >= 1.1 && car.pitchR / car.pitchF <= 1.2,
    `single-seater ${car.pitchF}/${car.pitchR} Hz, rear 10-20 % stiffer`);
  check([bike.pitchF, bike.pitchR].every((f) => f >= 1.5 && f <= 2.5), `bike ${bike.pitchF}/${bike.pitchR} Hz (1.5-2.5)`);
  check([tr.pitchF, tr.pitchR].every((f) => f >= 1.5 && f <= 2) && tr.cab && tr.cab.f < tr.pitchF, `truck ${tr.pitchF}/${tr.pitchR} Hz, cab ${tr.cab.f} Hz`);
  check(bodyMotion('nope') === car, 'unknown class falls back to the car');
  const deg = (r) => (r * 180) / Math.PI;
  const run = (cls, wb, ax, ay) => { const b = new BodyMotion(cls, wb); for (let i = 0; i < 600; i++) b.step(ax, ay, 1 / 120); return b; };
  const brake = run('car', 3.6, -4.5 * G, 0), corner = run('car', 3.6, 0, 4 * G);
  check(deg(-brake.pitch) >= 0.5 && deg(-brake.pitch) <= 1.3 + 1e-9, `car dives ${deg(-brake.pitch).toFixed(2)} deg at 4.5 g braking (0.5-1.3)`);
  check(deg(-corner.roll) >= 0.5 && deg(-corner.roll) <= 1.0 + 1e-9, `car rolls ${deg(-corner.roll).toFixed(2)} deg to the outside at 4 g (0.5-1.0)`);
  check(corner.headZ < -0.035 && corner.headZ >= -0.06, `driver head pushed out ${(corner.headZ * 100).toFixed(1)} cm (cap 6)`);
  const tb = run('truck', 4, -1.0 * G, 0), tc = run('truck', 4, 0, 1.1 * G);
  check(deg(-tb.pitch) >= 1.5 && deg(-tb.pitch) <= 3, `truck pitches ${deg(-tb.pitch).toFixed(2)} deg braking at 1 g (1.5-3)`);
  check(deg(-tc.roll) >= 3 && deg(-tc.roll) <= 5, `truck rolls ${deg(-tc.roll).toFixed(2)} deg at 1.1 g (3-5)`);
  // cab lag: on a step input the cab reaches half its final roll later than the chassis does
  const b = new BodyMotion('truck', 4); let tCh = 0, tCab = 0;
  const finalCh = tc.roll, finalCab = tc.cabRoll;
  for (let i = 1; i < 240; i++) {
    b.step(0, 1.1 * G, 1 / 120);
    if (!tCh && b.roll < 0.5 * finalCh) tCh = i / 120;
    if (!tCab && b.cabRoll < 0.5 * finalCab) tCab = i / 120;
  }
  check(tCab - tCh >= 0.03 && tCab - tCh <= 0.25, `truck cab lags the chassis by ${((tCab - tCh) * 1000).toFixed(0)} ms`);
  const k = new BodyMotion('car'); k.kick(1, -1, 0); k.step(0, 0, 1 / 60);
  check(k.pitch < 0 && Math.abs(k.roll) < 1e-9 && k.headX > 0, 'nose impact dives the nose, head snaps forward, no roll');
  const r = new BodyMotion('car'); r.kick(1, 0, -1); r.step(0, 0, 1 / 60);
  check(r.roll > 0 && r.headZ > 0, 'hit on the right rolls the top and snaps the head toward the impact');
}

console.log('\n== Rider slide');
{
  const v = 30;
  check(near(slideDistance(v), 71.7, 0.01), `108 km/h on tarmac: ${slideDistance(v).toFixed(1)} m (v^2 / 2 mu g, mu 0.64)`);
  check(Math.abs(slideAlong(v, 99) - slideDistance(v)) < 1e-9 && near(slideAlong(v, slideTime(v) / 2), 0.75 * slideDistance(v), 1e-9),
    'slideAlong stops at the slide distance');
  check(slideDistance(v, 1.0) < 50, 'gravel / grass (mu 1.0) slides shorter');
}

console.log('\n== Crash sequences (bikeMesh.js)');
{
  const p = {};
  for (const v of [15, 30, 50]) {
    const f = highsideFlight(v);
    check(f.H >= 1.0 && f.H <= 2.5 && f.tAir >= 0.4 && f.tAir <= 0.82, `highside at ${v} m/s: apex ${f.H.toFixed(2)} m, airborne ${f.tAir.toFixed(2)} s`);
    let maxY = 0, flips = 0;
    for (let t = 0; t < 1.5; t += 0.005) { crashPose('highside', t, v, p); maxY = Math.max(maxY, p.y); flips = Math.max(flips, -p.flipZ / (2 * Math.PI)); }
    check(maxY > 1.0 && flips >= 0.99 && flips <= 2.01, `highside rider: up ${maxY.toFixed(2)} m, ${flips.toFixed(1)} flips in the air`);
    crashPose('highside', 20, v, p);
    const tumbles = (p.rollX - Math.PI) / (2 * Math.PI);
    check(tumbles >= 2.9 && tumbles <= 6.01 && p.sit > 0.99 && p.vr === 0, `highside: ${tumbles.toFixed(1)} tumbles, slides to rest and sits up`);
    crashPose('lowside', 20, v, p);
    const d = slideDistance(v);
    check(Math.abs(p.along - d) <= 0.15 * d && p.rollX / (2 * Math.PI) <= 3, `lowside rider slides ${p.along.toFixed(1)} m (v^2/2 mu g ${d.toFixed(1)} m), ${(p.rollX / (2 * Math.PI)).toFixed(1)} rolls`);
    crashPose('lowside', 0.5, v, p);
    check(p.y < 0.3 && p.lat > 0.3, 'lowside: rider down with the bike in 0.4 s, beside it');
  }
  const b = {};
  crashBikePose('lowside', 0.5, 1, 0.9, b);
  check(Math.abs(b.roll - 1.45) < 1e-6, 'lowside: bike falls to the inside and lies on its side');
  crashBikePose('highside', 0.1, 1, 0.9, b);
  check(b.yaw > 0.1, `highside: rear steps out (${(b.yaw * 57.3).toFixed(0)} deg)`);
  crashBikePose('highside', 0.35, 1, 0.9, b);
  check(b.roll < -0.3, 'highside: bike snaps upright and past vertical toward the outside');
  crashBikePose('highside', 6, 1, 0.9, b);
  const rest = b.roll + 2 * Math.PI;
  check(Math.abs(rest + 1.45) < 0.01, 'highside: bike cartwheels once and ends on its outside');
  // mesh: rider leaves the seat only after the launch
  const m = buildBikeMesh({ main: 0xff6a13, accent: 0x161616, helmet: 0xffd400 });
  const c = { x: 0, z: 0, h: 0, v: 30, vy: 0, lean: 0.8, t: 0, fallen: 0, fallSide: 1 };
  updateBikeMesh(m, c);
  Object.assign(c, { t: 0.01, fallen: 2.5, fallenT: 0.1, crashType: 'highside', rider: null });
  updateBikeMesh(m, c);
  check(m.userData.rider.visible && !m.userData.thrown.visible, 'highside: rider still on the bike at 0.1 s');
  Object.assign(c, { t: 0.6, fallenT: 0.6 }); updateBikeMesh(m, c);
  check(!m.userData.rider.visible && m.userData.thrown.visible && m.userData.thrown.position.y > 1.0, `highside: rider airborne at 0.6 s (${m.userData.thrown.position.y.toFixed(2)} m)`);
  // riding suspension: the fork dives under braking
  const m2 = buildBikeMesh({ main: 0xff6a13, accent: 0x161616, helmet: 0xffd400 });
  const c2 = { x: 0, z: 0, h: 0, v: 50, vy: 0, lean: 0, t: 0, fallen: 0 };
  for (let i = 0; i < 40; i++) { c2.t += 1 / 60; c2.v -= 12 / 60; updateBikeMesh(m2, c2); }
  check(m2.userData.forkLow.position.y > 0.03 && m2.userData.susp.rotation.z < -0.01, `bike fork compresses ${(m2.userData.forkLow.position.y * 1000).toFixed(0)} mm and the nose dips on the brakes`);
}

console.log('\n== Car parts and body motion (carMesh.js)');
{
  const lost = [];
  setPartLostHook((car, part, mtx) => lost.push([part, mtx.elements.every(Number.isFinite)]));
  const m = buildCarMesh({ main: 0xff6a13, accent: 0x161616, helmet: 0xffd400 }), d = m.userData;
  const c = { x: 0, z: 0, h: 0, v: 60, vy: 0, steer: 0, wheelRot: 0, t: 0, damage: 0, wingDamage: 0 };
  updateCarMesh(m, c);
  for (let i = 0; i < 60; i++) { c.t += 1 / 60; c.v -= 40 / 60; updateCarMesh(m, c); }
  const dive = -d.sprung.rotation.z * 57.3;
  check(dive > 0.5 && dive < 1.6, `car dives ${dive.toFixed(2)} deg under 4 g braking`);
  check(d.helmet.position.x > d.helmetBase.x + 0.02, 'driver head forward on the brakes');
  c.partsLost = { frontWing: true, wheelRL: true };
  updateCarMesh(m, c); updateCarMesh(m, c);
  check(!d.parts.frontWing.visible && !d.parts.wheelRL.visible && d.parts.wheelFL.visible && d.parts.rearWing.visible, 'lost parts hide, the rest stay');
  check(lost.length === 2 && lost.every(([, ok]) => ok), `onPartLost fires once per part (${lost.map((l) => l[0])})`);
  c.partsLost = {}; updateCarMesh(m, c);
  check(d.parts.frontWing.visible && d.parts.wheelRL.visible, 'parts come back after a repair');
  check(cornerOf('wheelFL') === 1 && cornerOf('front-right wheel') === 0 && cornerOf('RL') === 3 && cornerOf('nose') === -1, 'impact part names map to corners');
  c.wheelDamage = [0, 0.8, 0, 0]; c.wheelRot = 1; updateCarMesh(m, c);
  const cam = Math.abs(d.wheels[1].pivot.rotation.x) * 57.3;
  check(cam > 10 && cam < 20, `bent corner cambers ${cam.toFixed(1)} deg`);
  // replay / podium proxies show the loss but never fire the debris hook
  lost.length = 0;
  const px = makeProxies([{ kind: 'car', x: 0, z: 0, h: 0 }])[0];
  const m2 = buildCarMesh({ main: 0x2255ff, accent: 0x161616, helmet: 0xffffff });
  updateCarMesh(m2, px); px.partsLost.frontWing = true; px.t = 0.1; updateCarMesh(m2, px);
  check(!m2.userData.parts.frontWing.visible && lost.length === 0, 'replay proxy hides the lost wing without firing the hook');
  // a live hit on a wheel bends it; fixParts (every repair path) straightens it
  const c3 = { x: 0, z: 0, h: 0, v: 40, vy: 0, steer: 0, wheelRot: 0, t: 0, damage: 0.3, wingDamage: 0 };
  const m3 = buildCarMesh({ main: 0x22aa55, accent: 0x161616, helmet: 0xffffff });
  updateCarMesh(m3, c3);
  c3.impact = { vn: 24, sev: 0.79, part: 'wheelFL', x: 1.8, z: -0.9 }; c3.t = 1 / 60; updateCarMesh(m3, c3); c3.t = 1.5 / 60; updateCarMesh(m3, c3);
  check(c3.wheelBend[1] > 0.5 && Math.abs(m3.userData.wheels[1].pivot.rotation.x) > 0.15, `heavy wheel hit bends the corner (${c3.wheelBend[1].toFixed(2)})`);
  fixParts(c3); c3.t = 2 / 60; updateCarMesh(m3, c3);
  check(c3.wheelBend[1] === 0 && Math.abs(m3.userData.wheels[1].pivot.rotation.x) < 0.02, 'repair straightens it');
  // springs settle when time runs backward (reset / seek)
  m3.userData.motion.front.kick(1); c3.t = 0; updateCarMesh(m3, c3);
  check(m3.userData.motion.front.v === 0, 'time going backward resets the body springs');
  setPartLostHook(null);
}

console.log('\n== Replay fields');
{
  const idx = Object.values(REPLAY_FIELDS);
  check(new Set(idx).size === idx.length && idx.every((i) => Number.isInteger(i) && i >= 0 && i < NF), `F indices unique and below NF (${NF})`);
  // wheel bend and crash clock survive a record / play round trip
  const rec = new ReplayRecorder(1);
  const car = { kind: 'car', x: 0, z: 0, h: 0, v: 10, fallen: 1, fallenT: 0.7, crashType: 'highside', wheelBend: [0, 0.6, 0, 0], partsLost: { frontWing: true } };
  rec.sample(0, [car], 100); car.x = 1; rec.sample(1, [car], 100);
  const o = rec.off(0) + 1;
  check(Math.abs(rec.buf[o + REPLAY_FIELDS.bendFL] - 0.6) < 1e-6 && Math.abs(rec.buf[o + REPLAY_FIELDS.fallenT] - 0.7) < 1e-6 && rec.buf[o + REPLAY_FIELDS.crash] === 2,
    'replay records wheel bend, crash clock and type');
}

console.log(fails ? `\n${fails} check(s) failed` : '\nAll spring checks passed');
process.exit(fails ? 1 : 0);
