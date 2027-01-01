// PITCREW: the pit stop acted out. Who in a team's crew stands where during a stop, what the vehicle does
// (jacked up, each wheel pulled off and a new one fitted, a new front wing), the crew's walk out to the car and
// back to the garage, and the one-line summary of a stop. Pure logic: no three.js and no DOM, so the Node tests
// drive it. pits.js builds a "job" per car in its box (crewJob), people.js draws the crew from crewStations()
// and stepMember(), main.js poses the vehicle meshes with poseVehicle().
//
// A job: { kind, o, x, z, h, phase, el, sv }
//   kind   'car' | 'stock' | 'truck' | 'bike'
//   o      garage side of the car, +1 = the car's right
//   x z h  where the car sits in its box (world), heading h (physics convention: forward = (cos h, sin h))
//   phase  'box' (the car is arriving), 'service' (the crew is working), 'release' (done, lollipop up)
//   el     seconds into the service
//   sv     { total, tyresT, wingT, bodyT, partsT, ov, wing } from pits.js servicePlan (+ ov = PITS.OVERHEAD)
//
// The timeline of a service (as pits.js times it): the jacks go in, then the tyres (all wheels at once on a car,
// stock car or truck; a bike's rear then front) and the front wing together, then the body and parts, then the
// jacks drop and the lollipop goes up.

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sstep = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

// Crew members per team by graphics level (people.js builds these; Low: fewer people, simpler motion).
//   lolli   release person with the lollipop board in front of the car
//   jackF/R front and rear jack
//   gunK    wheel gun on wheel K (kneels at the wheel)
//   tyreK   tyre carrier at wheel K (takes the old wheel off, fits the new one)
//   wing    front wing / bodywork
export const CREW_ROLES = {
  high: ['lolli', 'jackF', 'jackR', 'gun0', 'gun1', 'gun2', 'gun3', 'tyre0', 'tyre1', 'tyre2', 'tyre3', 'wing'],
  medium: ['lolli', 'jackF', 'jackR', 'gun0', 'gun1', 'gun2', 'gun3'],
  low: ['lolli', 'gun0'],          // one gun walks round the wheels
};
export const crewRoles = (level) => CREW_ROLES[level] || CREW_ROLES.medium;

// Vehicle layout in its own frame: f forward, l right (metres), from the meshes. wheels in mesh order
// ([FR, FL, RR, RL]; a bike [front, rear]); half: each tyre's half width; side: body half width;
// lift: how far the jacks raise it; pull: how far a wheel slides off its hub before it is lifted away.
export const LAYOUT = {
  car: { wheels: [[1.8, 0.85], [1.8, -0.85], [-1.8, 0.8], [-1.8, -0.8]], half: [0.15, 0.15, 0.2, 0.2], nose: 2.6, tail: -2.45, side: 0.75, lift: 0.055, pull: 0.45 },
  stock: { wheels: [[1.4, 0.82], [1.4, -0.82], [-1.4, 0.82], [-1.4, -0.82]], half: [0.13, 0.13, 0.13, 0.13], nose: 2.62, tail: -2.5, side: 0.98, lift: 0.07, pull: 0.4 },
  truck: { wheels: [[1.85, 1.1], [1.85, -1.1], [-1.85, 1.08], [-1.85, -1.08]], half: [0.17, 0.17, 0.19, 0.19], nose: 3.05, tail: -3.1, side: 1.25, lift: 0.08, pull: 0.5 },
  bike: { wheels: [[0.7, 0], [-0.7, 0]], half: [0.06, 0.1], nose: 1.15, tail: -1.1, side: 0.35, lift: 0, pull: 0 },
};
export const layoutOf = (kind) => LAYOUT[kind] || LAYOUT.car;

// ---------------------------------------------------------------------------------------------
// Timeline
// Progress of wheel k's change: < 0 not started, 0..1 in progress, > 1 done.
export function wheelU(job, k) {
  const sv = job.sv, el = num(job.el), a = num(sv?.ov, 1) * 0.5, tT = Math.max(0.1, num(sv?.tyresT, 3));
  if (job.phase === 'release') return 2;
  if (job.phase !== 'service' || !sv) return -1;
  if (job.kind === 'bike') { const n = k === 1 ? 0 : 1; return (el - a - n * tT / 2) / (tT / 2); }   // rear first, then front
  return (el - a - k * 0.04 * tT) / (tT * 0.88);
}
// What a wheel looks like at progress u: slid out along its axle (0..1 of LAYOUT.pull), hidden while it is
// swapped, fitted = the new wheel is on (shown even when the old one had come off in a crash).
export function wheelLook(u) {
  if (!(u >= 0.2)) return { out: 0, hidden: false, fitted: false };
  if (u < 0.45) return { out: sstep((u - 0.2) / 0.25), hidden: false, fitted: false };
  if (u < 0.55) return { out: 1, hidden: true, fitted: false };
  if (u < 0.8) return { out: 1 - sstep((u - 0.55) / 0.25), hidden: false, fitted: true };
  return { out: 0, hidden: false, fitted: true };
}
// The front wing change (cars only): 0..1 through sv.wingT (< 0 before, > 1 done).
export function wingU(job) {
  const sv = job.sv;
  if (!sv || !sv.wing || !(sv.wingT > 0)) return -1;
  if (job.phase === 'release') return 2;
  if (job.phase !== 'service') return -1;
  return (num(job.el) - num(sv.ov, 1) * 0.5) / sv.wingT;
}
// Repairs (body and parts) run after the tyres and the wing: 0..1 (< 0 before, > 1 done); -1 with none.
export function repairU(job) {
  const sv = job.sv;
  const rT = num(sv?.bodyT) + num(sv?.partsT);
  if (!sv || !(rT > 0)) return -1;
  if (job.phase === 'release') return 2;
  if (job.phase !== 'service') return -1;
  return (num(job.el) - num(sv.ov, 1) * 0.5 - Math.max(num(sv.tyresT), num(sv.wingT))) / rT;
}
// How high the jacks hold the vehicle (m).
export function liftOf(job) {
  if (job.phase !== 'service' || !job.sv) return 0;
  const L = layoutOf(job.kind), el = num(job.el), S = Math.max(0.7, num(job.sv.total, 1));
  return L.lift * Math.min(sstep(el / 0.35), sstep((S - el) / 0.3));
}
// Everything the vehicle mesh needs: { lift, wheels: [{ out (m), hidden, fitted }], wing: { out (m), hidden, fitted } | null }.
export function vehiclePose(job) {
  if (!job || (job.phase !== 'service' && job.phase !== 'release')) return null;
  const L = layoutOf(job.kind);
  const wheels = L.wheels.map((_, k) => { const w = wheelLook(wheelU(job, k)); return { out: w.out * L.pull, hidden: w.hidden, fitted: w.fitted }; });
  let wing = null;
  const v = wingU(job);
  if (v >= 0) {
    const hidden = v > 0.38 && v < 0.6, fitted = v >= 0.6;
    const out = v < 0.38 ? sstep((v - 0.12) / 0.26) : v >= 0.6 ? 1 - sstep((v - 0.6) / 0.25) : 1;
    wing = { out: out * 0.5, hidden, fitted };
  }
  return { lift: liftOf(job), wheels, wing };
}

// ---------------------------------------------------------------------------------------------
// Crew stations: role -> [x, z, yaw, act, crouch] in the world (people.js yaw: facing (fx, fz) = atan2(-fx, -fz)),
// act 'idle' | 'work' | 'go' (the lollipop raised), crouch 0 standing .. 1 down on the heels. A role with no
// part in this stop is null (it stays by the garage). roles: the team's crew (CREW_ROLES[level]).
export function crewStations(job, roles = CREW_ROLES.high) {
  const out = {};
  if (!job) return out;
  const L = layoutOf(job.kind), W = L.wheels, n = W.length, o = job.o >= 0 ? 1 : -1, bike = job.kind === 'bike';
  const ch = Math.cos(job.h), sh = Math.sin(job.h), rx = -sh, rz = ch;
  const at = (f, l, lf, ll, act = 'idle', crouch = 0) => {
    const px = job.x + ch * f + rx * l, pz = job.z + sh * f + rz * l;
    const tx = job.x + ch * lf + rx * ll, tz = job.z + sh * lf + rz * ll;
    return [px, pz, Math.atan2(-(tx - px), -(tz - pz)), act, crouch];
  };
  const ph = job.phase, service = ph === 'service', release = ph === 'release';
  const side = (k) => (bike ? o : Math.sign(W[k][1]) || o);
  const rep = repairU(job), repairing = rep >= 0 && rep <= 1;
  const gunsOut = roles.filter((r) => /^gun[0-3]$/.test(r)).length;
  // garage-side wheels do the body work once the tyres are on (two people at most)
  const bodyCrew = [...Array(n).keys()].filter((k) => side(k) === o).slice(0, 2);
  // a lone gun walks round the wheels: near front, near rear, far rear, far front (bike: rear, front)
  const order = bike ? [1, 0] : [...Array(n).keys()].sort((p, q) => (side(q) === o) - (side(p) === o) || (side(p) === o ? W[q][0] - W[p][0] : W[p][0] - W[q][0]));
  for (const role of roles) {
    let st = null;
    const m = /^(gun|tyre)(\d)$/.exec(role);
    if (m) {
      let k = +m[2];
      const roving = m[1] === 'gun' && gunsOut === 1;
      if (roving) {
        const a = num(job.sv?.ov, 1) * 0.5, tT = Math.max(0.1, num(job.sv?.tyresT, 3));
        k = order[clamp(Math.floor(((num(job.el) - a) / tT) * n), 0, n - 1)];
        if (!service) k = order[0];
      }
      if (k >= n) { out[role] = null; continue; }
      const [wf, wl] = W[k], s = side(k), u = wheelU(job, k);
      if (m[1] === 'gun') {
        const l = wl + s * (L.half[k] + 0.5);
        if (ph === 'box') st = at(wf, l + s * 0.45, wf, wl);
        else if (release) st = at(wf, l + s * 0.9, wf, wl);
        else if (u <= 1.05 || roving) st = at(wf, l, wf, wl, 'work', 0.9);
        else if (repairing && bodyCrew.includes(k)) st = at(wf * 0.3, s * (L.side + 0.5), wf * 0.3, 0, 'work', 0.35);
        else st = at(wf, l + s * 0.3, wf, wl);
      } else {
        // carriers stand off the end of the car beside the gun (bike: on the other side)
        const s2 = bike ? -o : s, f = wf + (wf >= 0 ? 0.7 : -0.7), l0 = wl + s2 * (L.half[k] + 0.85);
        const fit = sstep((u - 0.45) / 0.3) * (1 - sstep((u - 0.9) / 0.15));
        if (ph === 'box') st = at(f, l0 + s2 * 0.4, wf, wl);
        else if (release) st = at(f, l0 + s2 * 0.8, wf, wl);
        else if (u < 1.05) st = at(f - (f - wf) * 0.35 * fit, l0 - s2 * 0.3 * fit, wf, wl, 'work', 0.45);
        else st = at(f, l0 + s2 * 0.2, wf, wl);
      }
    } else if (role === 'jackF') {
      if (ph === 'box') st = at(L.nose + 1.4, 0, 0, 0);
      else if (release) st = at(L.nose + 0.4, o * (L.side + 1.3), L.nose, 0);
      else st = at(L.nose + 0.55, 0, 0, 0, 'work', 0.25);
    } else if (role === 'jackR') {
      if (ph === 'box') st = at(L.tail - 0.4, o * (L.side + 1.4), 0, 0);
      else st = at(L.tail - 0.55, 0, 0, 0, service ? 'work' : 'idle', service ? 0.25 : 0);
    } else if (role === 'wing') {
      const v = wingU(job);
      const spare = at(L.nose - 0.6, -o * (L.side + 1.1), L.nose - 0.6, 0);
      if (service && v >= -0.05 && v <= 1.05) st = at(L.nose - 0.25, -o * (L.side * 0.8 + 0.45), L.nose - 0.25, 0, 'work', 0.6);
      else if (service && repairing) st = at(-0.3, -o * (L.side + 0.5), -0.3, 0, 'work', 0.35);
      else st = spare;
    } else if (role === 'lolli') {
      st = at(L.nose + 1.15, o * (L.side * 0.6 + 0.35), 0, 0, release ? 'go' : 'idle', 0);
    }
    out[role] = st;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// One crew member walking between the garage and the car.
//   m = newMember(role, [x, z, yaw])  state 'home' -> 'out' (walking to the car) -> 'work' (at the station)
//                                     -> 'back' (walking home) -> 'home'
//   stepMember(m, want, dt) -> true if the member moved or changed pose (redraw). want: a crewStations entry
//   or null (go home).
export const WALK = 4.5, TURN = 7, CROUCH_RATE = 3.5;
export function newMember(role, home) {
  return { role, home: home.slice(0, 3), cur: home.slice(0, 3), state: 'home', act: 'idle', crouch: 0 };
}
export function stepMember(m, want, dt) {
  dt = Math.max(0, num(dt));
  const tgt = want || m.home, c = m.cur;
  const dx = num(tgt[0]) - c[0], dz = num(tgt[1]) - c[1], d = Math.hypot(dx, dz), dy = wrapA(num(tgt[2]) - c[2]);
  let changed = false;
  if (d > 1e-3 || Math.abs(dy) > 1e-3) {
    const step = dt * WALK, f = d > step ? step / d : 1;
    c[0] += dx * f; c[1] += dz * f;
    const head = d > 0.35 ? Math.atan2(-dx, -dz) : tgt[2];   // face where they walk, then the station's heading
    c[2] = wrapA(c[2] + clamp(wrapA(head - c[2]), -dt * TURN, dt * TURN));
    changed = dt > 0;
  }
  const there = Math.hypot(tgt[0] - c[0], tgt[1] - c[1]) < 0.05;
  const was = m.state;
  m.state = want ? (there ? 'work' : 'out') : there ? 'home' : 'back';
  if (m.state === 'home' && was !== 'home') { c[0] = m.home[0]; c[1] = m.home[1]; c[2] = m.home[2]; changed = true; }
  const act = m.state === 'work' ? want[3] || 'idle' : 'idle';
  const cw = m.state === 'work' ? clamp(num(want[4]), 0, 1) : 0;
  const nc = m.crouch + clamp(cw - m.crouch, -dt * CROUCH_RATE, dt * CROUCH_RATE);
  if (act !== m.act || Math.abs(nc - m.crouch) > 1e-6 || was !== m.state) changed = true;
  m.act = act; m.crouch = nc;
  return changed;
}

// ---------------------------------------------------------------------------------------------
// Pose a vehicle mesh for its stop (after its own update): raised on the jacks, wheels sliding off and on, the
// front wing swapped. pose: vehiclePose(job) or null (hands everything back). Works on carMesh / stockMesh /
// truckMesh (userData.wheels[k].pivot, userData.parts, userData.lost) and bikeMesh (userData.frontSpin / rearSpin).
export function poseVehicle(mesh, kind, pose) {
  const d = mesh?.userData;
  if (!d) return;
  const st = d._pitcrew;
  if (!pose) {
    if (st?.on) { restore(d, st); st.on = false; }
    return;
  }
  const s = st || (d._pitcrew = { on: false, base: new Map() });
  s.on = true;
  mesh.position.y += num(pose.lift);
  const groups = kind === 'bike' ? [d.frontSpin, d.rearSpin] : (d.wheels || []).map((w) => w.pivot);
  const lost = d.lost || {}, names = ['wheelFR', 'wheelFL', 'wheelRR', 'wheelRL'];
  groups.forEach((g, k) => {
    const w = pose.wheels[k];
    if (!g || !w) return;
    // only the axis this moves is touched (z: along the axle); tyres.js owns y and scale (a flat tyre squashes)
    const z0 = baseOf(s, g, 'z'), side = kind === 'bike' ? 0 : Math.sign(z0) || 1;
    g.position.z = z0 + side * num(w.out);
    const gone = kind !== 'bike' && lost[names[k]];
    g.visible = w.hidden ? false : w.fitted ? true : !gone;
    // the new wheel is round even if the old one was flat (tyres.js re-squashes it until the stop ends)
    const u = g.userData;
    if (w.fitted && u && u.ty0 !== undefined) { g.scale.set(1, 1, 1); g.position.y = u.ty0; if (u.shred) u.shred.visible = false; }
  });
  const fw = kind === 'car' ? d.parts?.frontWing : null;
  if (fw && pose.wing) {
    fw.position.x = baseOf(s, fw, 'x') + num(pose.wing.out);
    fw.visible = pose.wing.hidden ? false : pose.wing.fitted ? true : !lost.frontWing;
  }
}
function baseOf(s, g, axis) {
  let b = s.base.get(g);
  if (!b) { b = { axis, v: g.position[axis] }; s.base.set(g, b); }
  return b.v;
}
function restore(d, s) {
  const lost = d.lost || {};
  const byPart = new Map(Object.entries(d.parts || {}).map(([k, g]) => [g, k]));
  for (const [g, b] of s.base) {
    g.position[b.axis] = b.v;
    const part = byPart.get(g);
    g.visible = part ? !lost[part] : true;
  }
}

// ---------------------------------------------------------------------------------------------
// "Stop 6.4 s: new tyres, front wing, body repaired" from a servicePlan result and the stop's length (s).
export function stopSummary(sv, secs) {
  const head = `Stop ${num(secs).toFixed(1)} s`;
  if (!sv || !sv.items) return head;
  const work = workList(sv);
  return work.length ? `${head}: ${work.join(', ')}` : head;
}
// What the crew did, in words: ['new tyres', 'new front wing', 'body repaired', 'rear wing refitted'].
export function workList(sv) {
  const out = [];
  for (const it of sv?.items || []) {
    if (it.id === 'tyres') out.push(sv.plan?.wheels ? 'new tyres and wheels' : 'new tyres');
    else if (it.id === 'wing') out.push(/new/i.test(it.label) ? 'new front wing' : 'front wing');
    else if (it.id === 'body') out.push('body repaired');
  }
  const parts = (sv?.items || []).filter((it) => /^part:/.test(it.id));
  if (parts.length === 1) out.push(`${parts[0].label.toLowerCase()} refitted`);
  else if (parts.length > 1) out.push(`${parts.length} parts refitted`);
  return out;
}
// The same, as the booth says it: "new tyres and a new front wing", "new tyres, body repairs and parts refitted".
export function spokenWork(sv) {
  const say = workList(sv).map((w) => (w === 'new front wing' ? 'a new front wing' : w === 'front wing' ? 'front wing repairs' : w === 'body repaired' ? 'body repairs'
    : / refitted$/.test(w) ? (/^\d/.test(w) ? 'parts refitted' : 'the ' + w) : w));
  if (!say.length) return '';
  return say.length === 1 ? say[0] : say.slice(0, -1).join(', ') + ' and ' + say[say.length - 1];
}
