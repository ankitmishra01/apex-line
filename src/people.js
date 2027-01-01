// People at the trackside who are not fans: marshals in orange hi-vis overalls at marshal posts (raised
// platform with a small hut) every ~400 m on alternating sides outside the barrier, who wave a yellow flag when
// a car near their post spins, crashes or stops off the track, with a second marshal on the radio; photographers
// in vests with long white lenses on monopods at the slow corners; a pit crew for every team in team overalls in
// front of the garages (wheel-gun operators in full-face helmets, tyre carriers holding a wheel, a crew chief);
// and a starter on a rostrum by the gantry. Everyone turns their head to follow the cars.
// Everything is instanced and reuses the fan body, heads, hair and hats from crowd.js. No DOM at import time
// (Node tests can import it); face textures are only made when a document exists.
import * as THREE from '../vendor/three.module.js';
import { locate } from './track.js';
import { quality } from './quality.js';
import { personGeometry, personMaterial, personAttributes, headSet, headMaterial, wearMaterial, handLocal, crowdLod, setCrowdCars,
  SKIN, HAIR_COLS, NECK_TOP, HEAD_UP, FACE, HAT, HAIR } from './crowd.js';

const ORANGE = 0xff6a10, YELLOW = 0xffd400;
const TEAM = [0xd62828, 0x1d3f9a, 0x0fb5a6, 0xff7a1a, 0x33b36b, 0x6b3fd1, 0xf2c230];
// Phases whose fract(ph * 3.1) < 0.35 (calm people).
const calm = (j) => (j % 31 + 0.1) / 3.1;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const luma = (c) => (0.3 * ((c >> 16) & 255) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255)) / 255;
// Arm poses (az, ax, elbow, ay) solved for where the hands must be (see handLocal).
const ARMS = {
  rest: [0.1, 0.05, 0.2, 0], radio: [0.39, 1.34, 2.48, -0.19], hip: [0.55, -0.1, 1.9, 0.6],
  gunR: [0.01, 0.17, 1.05, -0.38], gunL: [-0.35, 0.45, 0.68, 0.02], tyre: [-0.06, -0.14, 1.59, 0.42], fold: [0.05, 0.15, 1.55, -1.0],
  camR: [0.42, 0.96, 2.31, -0.23], camL: [-1.01, 1.24, 1.77, -1.11],
};
const armOpts = (L, R) => ({ armL: L[0], axL: L[1], ebL: L[2], ayL: L[3], armR: R[0], axR: R[1], ebR: R[2], ayR: R[3] });

// A car in trouble: spinning (Arcade items or a big hit), a fallen bike, sliding well sideways, or stopped
// off the track.
function inTrouble(c, T) {
  if (!c) return false;
  if (c.fx && c.fx.spin > 0) return true;
  if (c.fallen > 0) return true;
  const v = Math.abs(c.v || 0);
  if (Math.abs(c.slipAngle || 0) > 0.6 && v > 3) return true;
  if (v < 3 && Math.abs(c.lat ?? 0) > T.hw + 0.5) return true;
  return false;
}

// Merge [geometry, [r, g, b]] pairs into one vertex-coloured geometry.
function coloured(parts) {
  let nv = 0, ni = 0;
  for (const [g] of parts) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const [g, c] of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3);
    for (let k = 0; k < n; k++) col.set(c, (ov + k) * 3);
    for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + ov;
    ov += n; oi += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
// Flag: pole along +y (grip at y = 0) and a cloth along +x from the top; cloth vertices ripple in the shader.
function flagGeometry() {
  const pole = new THREE.CylinderGeometry(0.014, 0.016, 1.3, 5).translate(0, 0.45, 0).toNonIndexed();
  const cloth = new THREE.PlaneGeometry(0.75, 0.52, 8, 1).translate(0.375, 0.84, 0).toNonIndexed();
  const parts = [[pole, 0.18, 0], [cloth, 1, 1]];
  let nv = 0; for (const [g] of parts) nv += g.attributes.position.count;
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), cl = new Float32Array(nv);
  let o = 0;
  for (const [g, c, isCloth] of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    for (let k = 0; k < n; k++) { col.set([c, c, c], (o + k) * 3); cl[o + k] = isCloth; }
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aCloth', new THREE.BufferAttribute(cl, 1));
  return out;
}
function flagMaterial(uTime) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime; attribute float aCloth;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float f = max(transformed.x, 0.0) * aCloth;
      transformed.z += sin(transformed.x * 6.0 - uTime * 11.0 + instanceMatrix[3].x) * 0.12 * f;
      transformed.y += sin(transformed.x * 4.0 - uTime * 8.0) * 0.03 * f;`);
  };
  m.customProgramCacheKey = () => 'apex-people-flag';
  return m;
}
// Hand-held kit in one vertex-coloured mesh per kind, origin at the grip:
// camera (body + long white lens with a black hood + monopod to the ground; origin at the camera body),
// radio (handset + antenna), wheel gun (body, socket, handles, air hose), wheel (tyre + rim, axis along z).
function kitGeometry(kind, lod) {
  const s = lod ? 6 : 12;
  if (kind === 'camera') return coloured([
    [new THREE.BoxGeometry(0.15, 0.115, 0.09), [0.05, 0.05, 0.055]],
    [new THREE.BoxGeometry(0.05, 0.035, 0.05).translate(0, 0.07, 0.0), [0.05, 0.05, 0.055]],
    [new THREE.CylinderGeometry(0.05, 0.058, 0.3, s).rotateX(Math.PI / 2).translate(0, -0.005, -0.2), [0.86, 0.86, 0.82]],
    [new THREE.CylinderGeometry(0.066, 0.06, 0.08, s).rotateX(Math.PI / 2).translate(0, -0.005, -0.38), [0.86, 0.86, 0.82]],
    [new THREE.CylinderGeometry(0.074, 0.07, 0.11, s, 1, true).rotateX(Math.PI / 2).translate(0, -0.005, -0.47), [0.05, 0.05, 0.05]],
    [new THREE.CylinderGeometry(0.061, 0.061, 0.03, s).rotateX(Math.PI / 2).translate(0, -0.005, -0.3), [0.1, 0.1, 0.1]],
    [new THREE.CylinderGeometry(0.011, 0.014, 1.6, 5).translate(0, -0.86, -0.28), [0.12, 0.12, 0.13]],
  ]);
  if (kind === 'radio') return coloured([
    [new THREE.BoxGeometry(0.03, 0.12, 0.055).translate(0, 0.03, 0), [0.08, 0.08, 0.09]],
    [new THREE.CylinderGeometry(0.004, 0.005, 0.09, 4).translate(0.006, 0.13, 0.015), [0.05, 0.05, 0.05]],
  ]);
  if (kind === 'gun') return coloured([
    [new THREE.CylinderGeometry(0.045, 0.045, 0.2, s).rotateX(Math.PI / 2).translate(0, 0, -0.05), [0.12, 0.12, 0.13]],
    [new THREE.CylinderGeometry(0.03, 0.03, 0.1, s).rotateX(Math.PI / 2).translate(0, 0, -0.2), [0.7, 0.7, 0.72]],
    [new THREE.BoxGeometry(0.03, 0.1, 0.03).translate(0, -0.06, 0.02), [0.15, 0.15, 0.16]],
    [new THREE.CylinderGeometry(0.012, 0.012, 0.14, 5).rotateZ(Math.PI / 2).translate(0, 0.02, -0.09), [0.15, 0.15, 0.16]],
    [new THREE.TorusGeometry(0.35, 0.012, 4, s, Math.PI * 0.6).rotateY(Math.PI / 2).translate(0, -0.33, 0.1), [0.85, 0.3, 0.1]],
  ]);
  return coloured([
    [new THREE.TorusGeometry(0.255, 0.085, lod ? 5 : 8, lod ? 12 : 20), [0.07, 0.07, 0.075]],
    [new THREE.CylinderGeometry(0.19, 0.19, 0.12, lod ? 8 : 16).rotateX(Math.PI / 2), [0.55, 0.56, 0.6]],
  ]);
}

// scene, T (buildTrack), theme (themes.js), ctx:
//   clearance(x, z)  distance from (x, z) to the circuit centreline (default: computed with locate())
//   teamColors       pit-crew suit colours, hex, one per team (default: a generic palette); the crew grows with it
//   teamAccents      optional accent colour per team (default: white or black, whichever contrasts)
//   pit              { side, s, len, front } from world.js: crews stand in front of the garages (default: behind
//                    the wall on the start straight on pitSide)
//   spacing          metres between marshal posts (default 400)
//   pitSide          -1 or 1: which side of the start straight the pit crew stands on without ctx.pit (default -1)
// Returns { update(dt, cars), setFlag(i, colour), posts, starter, count, meshes }.
//   update(dt, cars): cars = array of car states from physics.js (reads x, z, v, lat, slipAngle, fx.spin,
//     fallen, laps, s, player); call every frame. A post's marshal waves yellow for 3.5 s after a car in trouble
//     passes within 60 m. Also shares the cars with every crowd (heads follow them, fans cheer the leader).
//   setFlag(i, colour): post i shows and waves `colour` (hex, e.g. 0x1faa3a green, 0x2f7de1 blue) until
//     cleared with null; setFlag(-1, colour) sets the starter's flag (null hides it).
export function buildTrackPeople(scene, T, theme, ctx = {}) {
  // full detail on High; the lighter body on Medium and Low (they are drawn wherever they are round the lap)
  const lvl = quality().level, lod = lvl === 'high' ? crowdLod() : 1;
  const WALL = T.wall, L = T.L;
  const clearance = ctx.clearance || ((x, z) => { const l = locate(T, x, z); return Math.hypot(x - T.px[l.i], z - T.pz[l.i]); });
  const idxAt = (s) => Math.round((((s % L) + L) % L) / T.ds) % T.n;
  const yawAt = (i, side) => -T.ang[i] + (side > 0 ? 0 : Math.PI);
  const ptAt = (i, lat, along = 0) => [T.px[i] + T.nx[i] * lat + T.tx[i] * along, T.pz[i] + T.nz[i] * lat + T.tz[i] * along];
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 }, uRain: { value: 0 }, uCalm: { value: 1 } };

  const specs = [];          // people
  const boxes = [];          // [x, y, z, yaw, sx, sy, sz, colour] structural boxes (bottom-centred)
  const tyres = [];          // [x, y, z, yaw, upright]
  const kit = { camera: [], radio: [], gun: [], wheel: [] };   // [person index, side, offset]
  const box = (fx, fz, yaw, lx, ly, lz, sx, sy, sz, c) => {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    boxes.push([fx + cs * lx + sn * lz, ly, fz - sn * lx + cs * lz, yaw, sx, sy, sz, c]);
  };
  const local = (fx, fz, yaw, lx, lz) => { const cs = Math.cos(yaw), sn = Math.sin(yaw); return [fx + cs * lx + sn * lz, fz - sn * lx + cs * lz]; };

  // ---- marshal posts ----
  const posts = [];
  const spacing = ctx.spacing || 400;
  for (let s0 = 180, k = 0; s0 < L - 120; s0 += spacing, k++) {
    let placed = null;
    for (const side of [k % 2 ? 1 : -1, k % 2 ? -1 : 1]) {
      for (const shift of [0, 25, -25, 50, -50]) {
        const i = idxAt(s0 + shift), lat = side * (WALL + 3.4);
        const [x, z] = ptAt(i, lat);
        const yaw = yawAt(i, side);
        // the whole post (and the marshal beside it) must be clear of every part of the circuit
        const ok = [[0, 0], [1.6, 1.2], [-1.6, 1.2], [2.4, -0.4], [0, 2.4]].every(([lx, lz]) => { const [px, pz] = local(x, z, yaw, lx, lz); return clearance(px, pz) > WALL + 1.6; });
        if (ok) { placed = { i, side, x, z, yaw, s: T.s[i] }; break; }
      }
      if (placed) break;
    }
    if (!placed) continue;
    const { x, z, yaw } = placed;
    const post = { ...placed, index: posts.length, auto: 0, manual: null, colour: null, marshal: -1, flag: -1 };
    // platform on four legs, a small hut behind it, an orange board on the front rail, a roof
    for (const [lx, lz] of [[-1.2, -0.9], [1.2, -0.9], [-1.2, 0.9], [1.2, 0.9]]) box(x, z, yaw, lx, 0, lz, 0.12, 1.0, 0.12, 0x9aa0a8);
    box(x, z, yaw, 0, 1.0, 0, 2.7, 0.14, 2.2, 0xb9bec4);
    box(x, z, yaw, 0, 1.14, -1.05, 2.7, 0.45, 0.06, ORANGE);
    box(x, z, yaw, 0, 1.59, -1.05, 2.7, 0.06, 0.06, 0xf2f2f2);
    box(x, z, yaw, 0, 1.14, 0.55, 2.1, 1.9, 1.0, 0xe9ecef);
    box(x, z, yaw, -0.6, 1.6, 0.04, 0.6, 0.5, 0.03, 0x3a4a5a);           // hut window
    box(x, z, yaw, 0, 3.04, 0.3, 2.9, 0.1, 2.6, 0xd85a1a);
    box(x, z, yaw, 1.1, 1.14, 0.95, 0.05, 1.9, 0.05, 0x9aa0a8);
    box(x, z, yaw, 1.6, 0, 0.6, 0.22, 0.5, 0.22, 0xd62828);              // extinguisher
    // two marshals: the flag marshal at the front rail, a second one on the ground beside the post on the radio
    post.marshal = specs.length;
    specs.push({ kind: 'marshal', pos: [...local(x, z, yaw, 0.35, -0.55), 1.14], yaw, post });
    const [mx, mz] = local(x, z, yaw, 2.2, -0.5);
    if (Math.random() < 0.6) kit.radio.push([specs.length, 1]);
    specs.push({ kind: 'marshal2', pos: [mx, mz, 0], yaw: yaw + rnd(-0.4, 0.4), radio: kit.radio.length && kit.radio[kit.radio.length - 1][0] === specs.length });
    posts.push(post);
  }

  // ---- photographers at the slowest corners, on the outside, looking up the road ----
  const corners = [];
  const order = [...Array(T.n).keys()].filter((i) => i % 4 === 0).sort((a, b) => T.vmax[a] - T.vmax[b]);
  for (const i of order) {
    if (corners.length >= (lvl === 'low' ? 2 : 4)) break;
    const s0 = T.s[i];
    if (Math.min(s0, L - s0) < 200) continue;
    if (corners.some((j) => { const d = Math.abs(T.s[j] - s0); return Math.min(d, L - d) < L / 8; })) continue;
    corners.push(i);
  }
  for (const ci of corners) {
    const side = Math.sign(T.curvS[ci]) || -1;            // the inside of the corner (fans line the outside)
    const n = 2 + Math.floor(Math.random() * 2);
    for (let k = 0; k < n; k++) {
      const i = (ci + Math.round((k * 3.2 - 14) / T.ds) + T.n) % T.n;
      const [x, z] = ptAt(i, side * (WALL + 1.9 + (k % 2) * 0.8));
      if (clearance(x, z) < WALL + 1.2) continue;
      // turned toward the cars coming in (upstream is -tangent)
      const yaw = yawAt(i, side) - side * rnd(0.35, 0.7);
      kit.camera.push([specs.length, 0]);
      specs.push({ kind: 'photo', pos: [x, z, 0], yaw });
    }
  }

  // ---- pit crews: one per team, in front of their garage (or behind the wall on the start straight) ----
  const teams = (ctx.teamColors && ctx.teamColors.length ? ctx.teamColors : TEAM).slice();
  const accents = teams.map((c, k) => ctx.teamAccents?.[k] ?? (luma(c) > 0.55 ? 0x161616 : 0xf4f4f4));
  const perTeam = lvl === 'low' ? 1 : lvl === 'medium' ? 2 : 3;
  const pit = ctx.pit;
  const pitSide = pit ? pit.side : ctx.pitSide || -1;
  const crewOf = [];   // PITS: team index -> [{ k (person index), role }]
  teams.forEach((team, t) => {
    let i, lat0;
    if (pit) {
      const len = pit.len || 110;
      i = idxAt(pit.s - len / 2 + (t + 0.5) * (len / teams.length));
      lat0 = (pit.front || WALL + 9.2) - 1.6;
    } else {
      i = idxAt(34 + t * 9); lat0 = WALL + 3.5;
    }
    for (let r = 0; r < perTeam; r++) {
      const along = [0, 1.4, -1.6][r];
      const lat = pitSide * (lat0 - [0, 0.5, 0.9][r] + rnd(-0.2, 0.2));
      const [x, z] = ptAt(i, lat, along);
      if (clearance(x, z) < WALL + 1.2) continue;
      const yaw = yawAt(i, pitSide) + rnd(-0.35, 0.35) + (r === 2 ? rnd(-1, 1) : 0);
      const role = ['gun', 'tyre', 'chief'][r];
      if (role === 'gun') kit.gun.push([specs.length, 1]);
      if (role === 'tyre') kit.wheel.push([specs.length, 0]);
      (crewOf[t] || (crewOf[t] = [])).push({ k: specs.length, role });   // PITS: who is in this team's crew
      specs.push({ kind: 'crew', role, pos: [x, z, 0], yaw, team, accent: accents[t] });
    }
    // a stack of tyres in blankets beside the garage door
    if (lvl !== 'low') {
      const [tx, tz] = ptAt(i, pitSide * (lat0 + 0.8), 3.2);
      for (let h = 0; h < 3; h++) tyres.push([tx, 0.11 + h * 0.22, tz, yawAt(i, pitSide), false]);
    }
  });

  // ---- the starter, on a rostrum beside the gantry ----
  let starter = null;
  for (const s of [-7, -12, 6, -18]) {
    const i = idxAt(s), side = pitSide, lat = side * (WALL + 1.6);
    const [x, z] = ptAt(i, lat);
    if (clearance(x, z) < WALL + 0.8) continue;
    const yaw = yawAt(i, side);
    box(x, z, yaw, 0, 0, 0.1, 1.5, 2.1, 1.5, 0xdfe3e8);
    box(x, z, yaw, 0, 2.1, -0.65, 1.5, 0.5, 0.06, 0x2b2b2b);
    starter = { index: specs.length, colour: 0x1faa3a, flag: -1 };
    specs.push({ kind: 'starter', pos: [x, z, 2.1], yaw });
    break;
  }

  // ---- bodies, heads, hair and hats ----
  const N = specs.length;
  const A = personAttributes(N);
  const M = new Float32Array(Math.max(1, N) * 16);
  const heads = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const people = specs.map((sp, k) => {
    const phase = calm(k);
    const female = sp.kind !== 'crew' && Math.random() < 0.3 || sp.kind === 'crew' && Math.random() < 0.15;
    const sy = female ? rnd(0.92, 1.0) : rnd(0.95, 1.07), build = Math.random() ** 1.5 * 0.7, sx = sy * (1 + build * 0.1);
    const skin = pick(SKIN), hs = sy * rnd(0.97, 1.02);
    const o = { phase, skin, longSleeves: true, exciteAt: 9, variant: 0, female, build, hairCol: pick(HAIR_COLS.slice(0, 10)), shoes: 0x1b1b1d, pose: 4, ...armOpts(ARMS.rest, ARMS.rest) };
    const h = { skin, cell: female ? pick(FACE.WOMAN) : pick(FACE.MAN), phase, hair: female ? pick([HAIR.PONY, HAIR.BUN, HAIR.SHORT]) : pick([HAIR.SHORT, HAIR.SHORT, HAIR.BUZZ]), hairCol: o.hairCol, hat: 0, hatCol: 0, exciteAt: 9, seated: 0, ratio: sy / hs };
    if (sp.kind === 'marshal' || sp.kind === 'marshal2') {
      Object.assign(o, { shirt: ORANGE, pants: ORANGE, acc: 0xf0f0f0, print: 2, ...(sp.radio ? armOpts(ARMS.rest, ARMS.radio) : armOpts(ARMS.rest, Math.random() < 0.5 ? ARMS.hip : ARMS.rest)) });
      if (Math.random() < 0.65) { h.hat = HAT.CAP; h.hatCol = 0xf4f4f4; }
    } else if (sp.kind === 'photo') {
      Object.assign(o, { pose: 5, shirt: pick([0x2b2f36, 0x4a4f3a, 0x3a3a40, 0x6b6250]), pants: pick([0x22252a, 0x4a4436, 0x2f3a4a]), acc: pick([0xe8e4d8, 0x3a4a5a, 0x22252a]), variant: 1 });
      if (Math.random() < 0.6) { h.hat = pick([HAT.CAP, HAT.SUN]); h.hatCol = pick([0x2b2b2b, 0xc2b28f, 0x1d3f9a]); }
      if (h.cell === FACE.MAN[1] || Math.random() < 0.3) h.cell = FACE.MAN[0];
    } else if (sp.kind === 'crew') {
      Object.assign(o, { shirt: sp.team, pants: sp.team, acc: sp.accent, print: 3, shoes: 0x161616 });
      if (sp.role === 'gun') { Object.assign(o, armOpts(ARMS.gunL, ARMS.gunR)); h.hat = HAT.FULLFACE; h.hatCol = sp.team; }
      else if (sp.role === 'tyre') { Object.assign(o, armOpts(ARMS.tyre, ARMS.tyre)); h.hat = HAT.HELMET; h.hatCol = sp.team; }
      else { Object.assign(o, armOpts(ARMS.fold, ARMS.fold)); h.hat = HAT.CAP; h.hatCol = sp.accent === 0xf4f4f4 ? sp.team : 0x161616; }
    } else if (sp.kind === 'starter') {
      Object.assign(o, { shirt: 0xf4f4f4, pants: 0x1e1e22, acc: 0x1e1e22, variant: 1, armL: 0.1, armR: 2.55 });
    }
    A.set(k, o);
    const [x, z, y] = sp.pos;
    q.setFromAxisAngle(up, sp.yaw);
    p.set(x, y || 0, z);
    m4.compose(p, q, sv.set(sx, sy, sx)).toArray(M, k * 16);
    p.set(x, (y || 0) + NECK_TOP * sy + HEAD_UP * hs, z);
    heads.push({ ...h, m: new THREE.Matrix4().compose(p, q, sv.set(hs, hs, hs)) });
    return { ...sp, sx, sy, o };
  });
  const inst = A.attrs();
  const bgeo = new THREE.BufferGeometry(), src = personGeometry(lod);
  for (const k in src.attributes) bgeo.setAttribute(k, src.attributes[k]);
  bgeo.setIndex(src.index); for (const k in inst) bgeo.setAttribute(k, inst[k]);
  bgeo.boundingSphere = src.boundingSphere;
  const bodies = new THREE.InstancedMesh(bgeo, personMaterial(uniforms), Math.max(1, N));
  bodies.count = N; bodies.userData.people = true;
  bodies.instanceMatrix = new THREE.InstancedBufferAttribute(M, 16);
  const headMeshes = N ? headSet(heads).meshes(lod, headMaterial(uniforms), wearMaterial(uniforms)) : [];
  const armAttr = inst.aArm;

  // ---- flags: one per marshal post (hidden until used) and the starter's ----
  const flagOwners = [];
  posts.forEach((post) => { post.flag = flagOwners.length; flagOwners.push({ person: post.marshal, post }); });
  if (starter) { starter.flag = flagOwners.length; flagOwners.push({ person: starter.index, starter: true }); }
  const flags = new THREE.InstancedMesh(flagGeometry(), flagMaterial(uniforms.uTime), Math.max(1, flagOwners.length));
  flags.count = flagOwners.length;
  for (let j = 0; j < flagOwners.length; j++) flags.setColorAt(j, col.setHex(YELLOW));
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const hand = new THREE.Vector3(), qz = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
  function poseFlag(j, az, colour) {
    const f = flagOwners[j], pp = people[f.person];
    if (colour == null) { flags.setMatrixAt(j, zero); return; }
    handLocal(1, az, 0, hand, 0.2);
    q.setFromAxisAngle(up, pp.yaw);
    p.set(hand.x * pp.sx, hand.y * pp.sy, hand.z * pp.sx).applyQuaternion(q).add(sv.set(pp.pos[0], pp.pos[2] || 0, pp.pos[1]));
    qz.setFromAxisAngle(zAxis, Math.PI + az);
    m4.compose(p, q.multiply(qz), sv.set(1, 1, 1));
    flags.setMatrixAt(j, m4); flags.setColorAt(j, col.setHex(colour));
  }
  flagOwners.forEach((f, j) => { if (f.starter) poseFlag(j, 2.55, starter.colour); else poseFlag(j, 0, null); });
  if (flags.instanceColor) flags.instanceColor.needsUpdate = true;

  // ---- structures, tyres, hand-held kit ----
  const boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const structs = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), Math.max(1, boxes.length));
  structs.count = boxes.length;
  boxes.forEach(([x, y, z, yaw, a, b, c, colr], k) => {
    m4.compose(p.set(x, y, z), q.setFromAxisAngle(up, yaw), sv.set(a, b, c)); structs.setMatrixAt(k, m4); structs.setColorAt(k, col.setHex(colr));
  });
  structs.castShadow = true; structs.receiveShadow = true;
  const tyreMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.24, 0.1, 6, 14), new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.9 }), Math.max(1, tyres.length));
  tyreMesh.count = tyres.length;
  const xRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  tyres.forEach(([x, y, z, yaw, upright], k) => {
    q.setFromAxisAngle(up, yaw); if (!upright) q.multiply(xRot);
    m4.compose(p.set(x, y, z), q, sv.set(1, 1, 1)); tyreMesh.setMatrixAt(k, m4);
  });
  const kitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 });
  const kitMeshes = [];
  // where each item sits in the person's local frame (scaled by the body)
  const kitAt = {
    camera: () => hand.set(0.03, 1.645, -0.17),
    radio: () => handLocal(1, ...ARMS.radio.slice(0, 2), hand, ARMS.radio[2], ARMS.radio[3]),
    gun: () => { const a = handLocal(1, ARMS.gunR[0], ARMS.gunR[1], new THREE.Vector3(), ARMS.gunR[2], ARMS.gunR[3]); const b = handLocal(-1, ARMS.gunL[0], ARMS.gunL[1], new THREE.Vector3(), ARMS.gunL[2], ARMS.gunL[3]); return hand.copy(a).add(b).multiplyScalar(0.5); },
    wheel: () => handLocal(1, ARMS.tyre[0], ARMS.tyre[1], hand, ARMS.tyre[2], ARMS.tyre[3]).setX(0),
  };
  const qk = new THREE.Quaternion(), tilt = new THREE.Quaternion();
  for (const kind of ['camera', 'radio', 'gun', 'wheel']) {
    const list = kit[kind];
    if (!list.length) continue;
    const m = new THREE.InstancedMesh(kitGeometry(kind, lod), kitMat, list.length);
    list.forEach(([pi], k) => {
      const pp = people[pi];
      kitAt[kind]();
      q.setFromAxisAngle(up, pp.yaw);
      p.set(hand.x * pp.sx, hand.y * pp.sy, hand.z * pp.sx).applyQuaternion(q).add(sv.set(pp.pos[0], pp.pos[2] || 0, pp.pos[1]));
      qk.copy(q);
      if (kind === 'radio') qk.multiply(tilt.setFromAxisAngle(zAxis, 0.3));
      if (kind === 'gun') qk.multiply(tilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.35));
      m4.compose(p, qk, sv.set(1, 1, 1)); m.setMatrixAt(k, m4);
    });
    kitMeshes.push(m);
  }

  const meshes = [bodies, ...headMeshes, flags, structs, tyreMesh, ...kitMeshes].filter((m) => m.count > 0);
  for (const m of meshes) { m.frustumCulled = false; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.instanceMatrix.needsUpdate = true; scene.add(m); }

  // ---- PITS: crews walk out to a car in their box (pits.js crewTargets gives where to stand) ----
  // Each crew member's instance matrices (body, head, hair / hat, hand-held kit) are moved as one rigid body:
  // M = T(pos) * Ry(yaw - yaw0) * T(-home) * M0. Only members away from home are touched, so it costs nothing
  // between stops.
  const crew = [];
  if (crewOf.length && N) {
    const wearIdx = new Map();           // the same ordering as crowd.js headSet: wear types by first use
    const types = [];
    heads.forEach((h, k) => { for (const tp of [h.hair, h.hat]) if (tp) { if (!types.includes(tp)) types.push(tp); } });
    const counts = types.map(() => 0);
    heads.forEach((h, k) => { for (const tp of [h.hair, h.hat]) if (tp) { const ti = types.indexOf(tp); wearIdx.set(`${k}:${tp}`, [ti, counts[ti]++]); } });
    const kitKinds = ['camera', 'radio', 'gun', 'wheel'].filter((kd) => kit[kd].length);
    crewOf.forEach((list, t) => {
      crew[t] = (list || []).map(({ k, role }) => {
        const pp = people[k], refs = [[bodies.instanceMatrix, k]];
        if (headMeshes[0]) refs.push([headMeshes[0].instanceMatrix, k]);
        for (const tp of [heads[k].hair, heads[k].hat]) if (tp) { const w = wearIdx.get(`${k}:${tp}`); if (w && headMeshes[1 + w[0]]) refs.push([headMeshes[1 + w[0]].instanceMatrix, w[1]]); }
        kitKinds.forEach((kd, mi) => { const j = kit[kd].findIndex(([pi]) => pi === k); if (j >= 0 && kitMeshes[mi]) refs.push([kitMeshes[mi].instanceMatrix, j]); });
        return { role, home: [pp.pos[0], pp.pos[1], pp.yaw], cur: [pp.pos[0], pp.pos[1], pp.yaw], away: false,
          refs: refs.map(([a, i]) => [a, i, a.array.slice(i * 16, i * 16 + 16)]) };
      });
    });
  }
  const _D = new THREE.Matrix4(), _R = new THREE.Matrix4(), _B = new THREE.Matrix4(), _o = new THREE.Matrix4();
  const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  function placeCrew(m) {
    const [hx, hz, hy] = m.home, [x, z, yaw] = m.cur;
    _D.makeTranslation(-hx, 0, -hz).premultiply(_R.makeRotationY(wrapA(yaw - hy))).premultiply(_B.makeTranslation(x, 0, z));
    for (const [a, i, m0] of m.refs) { _o.fromArray(m0).premultiply(_D).toArray(a.array, i * 16); a.needsUpdate = true; }
  }
  // targets: Map(team -> { gun, tyre, chief }: [x, z, yaw] or null); everyone else walks home. dt: seconds.
  function setCrews(targets, dt) {
    if (!crew.length) return;
    const step = Math.max(0, dt) * 4.5, turn = Math.max(0, dt) * 7;   // walk 4.5 m/s, turn 7 rad/s
    crew.forEach((list, t) => {
      if (!list) return;
      const tg = targets?.get(t);
      for (const m of list) {
        const want = (tg && tg[m.role]) || m.home;
        const c = m.cur, dx = want[0] - c[0], dz = want[1] - c[1], d = Math.hypot(dx, dz), dy = wrapA(want[2] - c[2]);
        if (d < 1e-3 && Math.abs(dy) < 1e-3) { if (m.away && want === m.home) { m.away = false; c[0] = want[0]; c[1] = want[1]; c[2] = want[2]; placeCrew(m); } continue; }
        const f = d > step ? step / d : 1;
        c[0] += dx * f; c[1] += dz * f;
        // face where they are walking, then the target heading once there
        const head = d > 0.35 ? Math.atan2(-dx, -dz) : want[2];
        c[2] = wrapA(c[2] + Math.max(-turn, Math.min(turn, wrapA(head - c[2]))));
        m.away = true;
        placeCrew(m);
      }
    });
  }

  let t = 0;
  const waving = new Set();
  function setFlag(i, colour) {
    if (i === -1 || i === 'starter') {
      if (!starter) return;
      starter.colour = colour ?? null;
      armAttr.setXY(starter.index, 0.1, colour == null ? 0.12 : 2.55); armAttr.needsUpdate = true;
      poseFlag(starter.flag, 2.55, starter.colour);
      flags.instanceMatrix.needsUpdate = true; if (flags.instanceColor) flags.instanceColor.needsUpdate = true;
      return;
    }
    const post = posts[i]; if (!post) return;
    post.manual = colour ?? null;
  }
  const R2 = 60 * 60;
  function update(dt, cars = []) {
    t += dt;
    uniforms.uTime.value = t;
    setCrowdCars(cars);
    let dirty = false;
    for (const post of posts) {
      if (post.auto > 0) post.auto = Math.max(0, post.auto - dt);
      for (const c of cars) {
        if (!c || c.pit?.phase) continue;   // PITS: a car stopped in the pits is not in trouble
        const dx = c.x - post.x, dz = c.z - post.z;
        if (dx * dx + dz * dz < R2 && inTrouble(c, T)) post.auto = 3.5;
      }
      const colour = post.manual != null ? post.manual : post.auto > 0 ? YELLOW : null;
      const was = post.colour;
      post.colour = colour;
      if (colour != null) {
        // a vigorous wave, the flag swept back and forth above the head
        const az = 2.35 + Math.sin(t * 7 + post.index) * 0.5;
        armAttr.setXY(post.marshal, 0.12, az);
        poseFlag(post.flag, az, colour);
        dirty = true; waving.add(post);
      } else if (was != null) {
        armAttr.setXY(post.marshal, 0.1, 0.1);
        poseFlag(post.flag, 0, null);
        dirty = true; waving.delete(post);
      }
    }
    if (dirty) {
      armAttr.needsUpdate = true; flags.instanceMatrix.needsUpdate = true;
      if (flags.instanceColor) flags.instanceColor.needsUpdate = true;
    }
  }

  return { update, setFlag, setCrews, posts, starter, count: N, meshes, get waving() { return waving.size; },
    get crewAway() { let n = 0; for (const l of crew) if (l) for (const m of l) if (m.away) n++; return n; } };
}
