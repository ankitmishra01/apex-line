// People at the trackside who are not fans: marshals in orange at marshal posts (raised platform with a small
// hut) every ~400 m on alternating sides outside the barrier, who wave a yellow flag when a car near their post
// spins, crashes or stops off the track; photographers with long lenses at the slow corners; a pit crew in team
// colours behind the wall on the start straight; and a starter on a rostrum by the gantry.
// Everything is instanced (about nine draw calls in all) and reuses the fan body from crowd.js. No DOM at
// import time (Node tests can import it); face textures are only made when a document exists.
import * as THREE from '../vendor/three.module.js';
import { locate } from './track.js';
import { quality } from './quality.js';
import { personGeometry, personMaterial, personAttributes, headGeometry, headMaterial, hatGeometry, hatMaterial, handLocal, HEAD_R } from './crowd.js';

const ORANGE = 0xff6a10, YELLOW = 0xffd400;
const SKIN = [0xf1c7a5, 0xe0ac85, 0xc68863, 0x9a6440, 0x6e4529, 0xf5d6bc];
const TEAM = [0xd62828, 0x1d3f9a, 0x0fb5a6, 0xff7a1a, 0x33b36b, 0x6b3fd1, 0xf2c230];
// Phases whose fract(ph * 3.1) < 0.35, so the shared crowd hop never fires for these people.
const calm = (j) => (j % 31 + 0.1) / 3.1;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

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

// Flag: pole along +y (grip at y = 0) and a cloth along +x from the top; cloth vertices ripple in the shader.
function flagGeometry() {
  const pole = new THREE.CylinderGeometry(0.016, 0.016, 1.3, 4).translate(0, 0.45, 0).toNonIndexed();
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
// Camera with a long telephoto lens pointing along -z; body at the origin.
function cameraGeometry() {
  const parts = [
    [new THREE.BoxGeometry(0.14, 0.11, 0.09), [0.06, 0.06, 0.07]],
    [new THREE.CylinderGeometry(0.052, 0.058, 0.36, 10).rotateX(Math.PI / 2).translate(0, 0.0, -0.23), [0.88, 0.88, 0.85]],
    [new THREE.CylinderGeometry(0.068, 0.068, 0.1, 10).rotateX(Math.PI / 2).translate(0, 0.0, -0.45), [0.12, 0.12, 0.13]],
    [new THREE.CylinderGeometry(0.012, 0.012, 1.1, 4).translate(0, -0.6, -0.2), [0.12, 0.12, 0.13]],       // monopod
  ];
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

// scene, T (buildTrack), theme (themes.js), ctx:
//   clearance(x, z)  distance from (x, z) to the circuit centreline (default: computed with locate())
//   teamColors       pit-crew suit colours, hex (default: a generic palette)
//   spacing          metres between marshal posts (default 400)
//   pitSide          -1 or 1: which side of the start straight the pit crew stands on (default -1)
// Returns { update(dt, cars), setFlag(i, colour), posts, starter, count, meshes }.
//   update(dt, cars): cars = array of car states from physics.js (reads x, z, v, lat, slipAngle, fx.spin,
//     fallen); call every frame. A post's marshal waves yellow for 3.5 s after a car in trouble passes
//     within 60 m.
//   setFlag(i, colour): post i shows and waves `colour` (hex, e.g. 0x1faa3a green, 0x2f7de1 blue) until
//     cleared with null; setFlag(-1, colour) sets the starter's flag (null hides it).
export function buildTrackPeople(scene, T, theme, ctx = {}) {
  const lvl = quality().level;
  const WALL = T.wall, L = T.L;
  const clearance = ctx.clearance || ((x, z) => { const l = locate(T, x, z); return Math.hypot(x - T.px[l.i], z - T.pz[l.i]); });
  const idxAt = (s) => Math.round((((s % L) + L) % L) / T.ds) % T.n;
  const yawAt = (i, side) => -T.ang[i] + (side > 0 ? 0 : Math.PI);
  const ptAt = (i, lat, along = 0) => [T.px[i] + T.nx[i] * lat + T.tx[i] * along, T.pz[i] + T.nz[i] * lat + T.tz[i] * along];
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 }, uRain: { value: 0 } };

  const specs = [];          // people
  const boxes = [];          // [x, y, z, yaw, sx, sy, sz, colour] structural boxes (bottom-centred)
  const tyres = [];          // [x, y, z, yaw, upright]
  const cams = [];           // photographer index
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
    // two marshals: the flag marshal at the front rail, a second one on the ground beside the post
    post.marshal = specs.length;
    specs.push({ kind: 'marshal', pos: [...local(x, z, yaw, 0.35, -0.55), 1.14], yaw, post });
    const [mx, mz] = local(x, z, yaw, 2.2, -0.5);
    specs.push({ kind: 'marshal2', pos: [mx, mz, 0], yaw: yaw + rnd(-0.4, 0.4) });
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
      cams.push(specs.length);
      specs.push({ kind: 'photo', pos: [x, z, 0], yaw });
    }
  }

  // ---- pit crew on the start straight, behind the wall ----
  const pitSide = ctx.pitSide || -1;
  const teams = (ctx.teamColors && ctx.teamColors.length ? ctx.teamColors : TEAM).slice();
  // two crew per team, so every team in the field is represented (all 12 on Medium/High, half on Low)
  const crew = Math.min(lvl === 'low' ? 12 : 24, 2 * teams.length);
  for (let k = 0, tries = 0; k < crew && tries < 120; tries++) {
    const s = 34 + tries * 4.5 + rnd(-1, 1);
    const i = idxAt(s), lat = pitSide * (WALL + rnd(2.2, 6.5));
    const [x, z] = ptAt(i, lat);
    if (clearance(x, z) < WALL + 1.2) continue;
    const team = teams[(lvl === 'low' ? teams.length - 1 - 2 * Math.floor(k / 2) : Math.floor(k / 2)) % teams.length];   // Low: every other team, the last (yours) first
    const yaw = yawAt(i, pitSide) + rnd(-0.9, 0.9);
    specs.push({ kind: 'crew', pos: [x, z, 0], yaw, team, helmet: k % 4 === 0 });
    if (k % 4 === 1) tyres.push([x + T.tx[i] * 0.6, 0.33, z + T.tz[i] * 0.6, yaw, true]);
    if (k % 4 === 2) { const [tx, tz] = ptAt(i, lat + pitSide * 1.2, 1.5); for (let h = 0; h < 3; h++) tyres.push([tx, 0.11 + h * 0.22, tz, yaw, false]); }
    if (k % 4 === 3) { const [bx, bz] = ptAt(i, lat + pitSide * 0.9, -1.4); boxes.push([bx, 0, bz, yaw, 0.6, 0.9, 0.45, team]); }
    k++;
  }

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

  // ---- bodies, heads, hats ----
  const N = specs.length;
  const A = personAttributes(N);
  const bodies = new THREE.InstancedMesh(personGeometry(), personMaterial(uniforms), Math.max(1, N));
  const heads = new THREE.InstancedMesh(headGeometry(), headMaterial(uniforms, 0), Math.max(1, N));
  const hats = new THREE.InstancedMesh(hatGeometry(), hatMaterial(uniforms), Math.max(1, N));
  bodies.count = heads.count = N;
  const headPhase = new Float32Array(Math.max(1, N)), hatPhase = new Float32Array(Math.max(1, N)), hatType = new Float32Array(Math.max(1, N));
  let nh = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const people = specs.map((sp, k) => {
    const phase = calm(k);
    const sy = rnd(0.94, 1.08), sx = sy * rnd(0.95, 1.12), skin = pick(SKIN);
    const o = { phase, skin, longSleeves: true, exciteAt: 9, variant: 0 };
    let hat = 0, hatCol = 0xffffff;
    if (sp.kind === 'marshal' || sp.kind === 'marshal2') Object.assign(o, { pose: 4, shirt: ORANGE, pants: ORANGE, acc: 0xf0f0f0, variant: 1, armL: 0.1, armR: 0.12 }), (hat = Math.random() < 0.6 ? 1 : 0), (hatCol = 0xf4f4f4);
    else if (sp.kind === 'photo') Object.assign(o, { pose: 5, shirt: pick([0x2b2f36, 0x4a4f3a, 0x3a3a40, 0x6b6250]), pants: pick([0x22252a, 0x4a4436, 0x2f3a4a]), acc: 0xff8a1a, variant: Math.random() < 0.5 ? 1 : 0 }), (hat = Math.random() < 0.6 ? pick([1, 3]) : 0), (hatCol = pick([0x2b2b2b, 0xc2b28f, 0x1d3f9a]));
    else if (sp.kind === 'crew') Object.assign(o, { pose: 4, shirt: sp.team, pants: sp.team, acc: 0x222222, armL: rnd(0.08, 0.3), armR: rnd(0.08, 0.3) }), (hat = sp.helmet ? 4 : Math.random() < 0.6 ? 1 : 0), (hatCol = sp.helmet ? sp.team : 0x1e1e22);
    else if (sp.kind === 'starter') Object.assign(o, { pose: 4, shirt: 0xf4f4f4, pants: 0x1e1e22, acc: 0x1e1e22, variant: 1, armL: 0.1, armR: 2.55 }), (hat = 0);
    A.set(k, o);
    const [x, z, y] = sp.pos;
    q.setFromAxisAngle(up, sp.yaw);
    p.set(x, y || 0, z);
    m4.compose(p, q, sv.set(sx, sy, sx)); bodies.setMatrixAt(k, m4);
    const hs = (sx + sy) / 2;
    p.set(x, (y || 0) + (1.62 + HEAD_R * 1.05) * sy, z);
    m4.compose(p, q, sv.set(hs, hs, hs)); heads.setMatrixAt(k, m4); heads.setColorAt(k, col.setHex(skin)); headPhase[k] = phase;
    if (hat) { hats.setMatrixAt(nh, m4); hats.setColorAt(nh, col.setHex(hatCol)); hatPhase[nh] = phase; hatType[nh] = hat; nh++; }
    return { ...sp, sx, sy, o };
  });
  hats.count = nh;
  A.attach(bodies.geometry);
  heads.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(headPhase, 1));
  hats.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(hatPhase, 1));
  hats.geometry.setAttribute('aHatType', new THREE.InstancedBufferAttribute(hatType, 1));
  const armAttr = bodies.geometry.getAttribute('aArm');

  // ---- flags: one per marshal post (hidden until used) and the starter's ----
  const flagOwners = [];
  posts.forEach((post) => { post.flag = flagOwners.length; flagOwners.push({ person: post.marshal, post }); });
  if (starter) { starter.flag = flagOwners.length; flagOwners.push({ person: starter.index, starter: true }); }
  const flags = new THREE.InstancedMesh(flagGeometry(), flagMaterial(uniforms.uTime), Math.max(1, flagOwners.length));
  flags.count = flagOwners.length;
  for (let j = 0; j < flagOwners.length; j++) flags.setColorAt(j, new THREE.Color(YELLOW));
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const hand = new THREE.Vector3(), qz = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1);
  function poseFlag(j, az, colour) {
    const f = flagOwners[j], pp = people[f.person];
    if (colour == null) { flags.setMatrixAt(j, zero); return; }
    handLocal(1, az, 0, hand);
    q.setFromAxisAngle(up, pp.yaw);
    p.set(hand.x * pp.sx, hand.y * pp.sy, hand.z).applyQuaternion(q).add(sv.set(pp.pos[0], pp.pos[2] || 0, pp.pos[1]));
    qz.setFromAxisAngle(zAxis, Math.PI + az);
    m4.compose(p, q.multiply(qz), sv.set(1, 1, 1));
    flags.setMatrixAt(j, m4); flags.setColorAt(j, col.setHex(colour));
  }
  flagOwners.forEach((f, j) => { if (f.starter) poseFlag(j, 2.55, starter.colour); else poseFlag(j, 0, null); });
  if (flags.instanceColor) flags.instanceColor.needsUpdate = true;

  // ---- structures, tyres, cameras ----
  const boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const structs = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), Math.max(1, boxes.length));
  structs.count = boxes.length;
  boxes.forEach(([x, y, z, yaw, a, b, c, colr], k) => {
    m4.compose(p.set(x, y, z), q.setFromAxisAngle(up, yaw), sv.set(a, b, c)); structs.setMatrixAt(k, m4); structs.setColorAt(k, col.setHex(colr));
  });
  structs.castShadow = true; structs.receiveShadow = true;
  const tyreMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.24, 0.1, 6, 14), new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.9 }), Math.max(1, tyres.length));
  tyreMesh.count = tyres.length;
  tyres.forEach(([x, y, z, yaw, upright], k) => {
    q.setFromAxisAngle(up, yaw); if (!upright) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    m4.compose(p.set(x, y, z), q, sv.set(1, 1, 1)); tyreMesh.setMatrixAt(k, m4);
  });
  const camMesh = new THREE.InstancedMesh(cameraGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), Math.max(1, cams.length));
  camMesh.count = cams.length;
  cams.forEach((pi, k) => {
    const pp = people[pi];
    q.setFromAxisAngle(up, pp.yaw);
    p.set(0, 1.66 * pp.sy, -0.13).applyQuaternion(q).add(sv.set(pp.pos[0], 0, pp.pos[1]));
    m4.compose(p, q, sv.set(1, 1, 1)); camMesh.setMatrixAt(k, m4);
  });

  const meshes = [bodies, heads, hats, flags, structs, tyreMesh, camMesh].filter((m) => m.count > 0);
  for (const m of meshes) { m.frustumCulled = false; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.instanceMatrix.needsUpdate = true; scene.add(m); }
  if (!N) { /* nothing placed */ }

  let t = 0, waving = new Set();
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
    let dirty = false;
    for (const post of posts) {
      if (post.auto > 0) post.auto = Math.max(0, post.auto - dt);
      for (const c of cars) {
        if (!c) continue;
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
        armAttr.setXY(post.marshal, 0.1, 0.12);
        poseFlag(post.flag, 0, null);
        dirty = true; waving.delete(post);
      }
    }
    if (dirty) {
      armAttr.needsUpdate = true; flags.instanceMatrix.needsUpdate = true;
      if (flags.instanceColor) flags.instanceColor.needsUpdate = true;
    }
  }

  return { update, setFlag, posts, starter, count: N, meshes, get waving() { return waving.size; } };
}
