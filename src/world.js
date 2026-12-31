// Builds the visible circuit and its region: ground, water, asphalt, kerbs, barriers, gantry,
// stands, floodlights, skyline or far hills, trees, and the sky (see sky.js, themes.js).
import * as THREE from '../vendor/three.module.js';
import { locate } from './track.js';
import { createSky } from './sky.js';
import { buildCrowd } from './crowd.js';
import { buildLandmarks } from './landmarks.js';
import { buildBackdrop } from './terrain.js';
import { detail } from './quality.js';

// Palm crown: nine long fronds that arch out and droop, each a folded tapering strip.
function palmFronds() {
  const pos = [], idx = [];
  const F = 9, SEG = 6;
  for (let f = 0; f < F; f++) {
    const a = (f / F) * Math.PI * 2 + (f % 2) * 0.2, ca = Math.cos(a), sa = Math.sin(a);
    const len = 4.2 + (f % 3) * 0.5, lift = 0.9 - (f % 2) * 0.5;
    const base = pos.length / 3;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG, r = len * t, y = lift * Math.sin(t * Math.PI * 0.7) - 2.2 * t * t;
      const w = 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.05)) + 0.05, fold = 0.25 * w;
      pos.push(ca * r - sa * w, y - fold, sa * r + ca * w);   // one edge
      pos.push(ca * r, y + fold * 0.3, sa * r);                // midrib
      pos.push(ca * r + sa * w, y - fold, sa * r - ca * w);   // other edge
      if (k > 0) {
        const p0 = base + (k - 1) * 3, p1 = base + k * 3;
        idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1, p0 + 1, p0 + 2, p1 + 1, p0 + 2, p1 + 2, p1 + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

function noise(ctx, w, h, base, spread, n) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = Math.random() * spread - spread / 2;
    ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

// A strip following the centreline between two lateral offsets, at height y.
function ribbon(T, latA, latB, y, vScale, filter) {
  const pos = [], uv = [], idx = [];
  let run = 0;
  for (let i = 0; i <= T.n; i++) {
    const k = i % T.n;
    const keep = !filter || filter(k);
    if (!keep) { run = 0; continue; }
    const base = pos.length / 3;
    pos.push(T.px[k] + T.nx[k] * latA, y, T.pz[k] + T.nz[k] * latA);
    pos.push(T.px[k] + T.nx[k] * latB, y, T.pz[k] + T.nz[k] * latB);
    const v = (i === T.n ? T.L : T.s[k]) / vScale;
    uv.push(0, v, 1, v);
    if (run > 0) idx.push(base - 2, base - 1, base, base - 1, base + 1, base);
    run++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A vertical wall along a lateral offset.
function wall(T, lat, h, vScale) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= T.n; i++) {
    const k = i % T.n;
    const x = T.px[k] + T.nx[k] * lat, z = T.pz[k] + T.nz[k] * lat;
    const v = (i === T.n ? T.L : T.s[k]) / vScale;
    const b = pos.length / 3;
    pos.push(x, 0, z, x, h, z);
    uv.push(v, 0, v, 1);
    if (i > 0) idx.push(b - 2, b, b - 1, b - 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const rnd = (a, b) => a + Math.random() * (b - a);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

// Distance from (x, z) to the circuit centreline.
function clearance(T, x, z) {
  const loc = locate(T, x, z);
  return Math.hypot(x - T.px[loc.i], z - T.pz[loc.i]);
}

export function buildWorld(scene, T, circuit, theme) {
  const hw = T.hw, WALL = T.wall, TRACK_WIDTH = T.width;
  const updaters = [];

  // Bounds of the circuit
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < T.n; i++) {
    minX = Math.min(minX, T.px[i]); maxX = Math.max(maxX, T.px[i]);
    minZ = Math.min(minZ, T.pz[i]); maxZ = Math.max(maxZ, T.pz[i]);
  }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const span = Math.max(maxX - minX, maxZ - minZ);

  // Sky, sun, clouds and time of day
  const sky = createSky(scene, theme);

  // Ground
  const groundTex = canvasTex(512, 512, (c, w, h) => {
    noise(c, w, h, theme.ground, theme.groundSpread, 30000);
    // soft light and dark patches so the ground does not read as one flat colour
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * w, y = Math.random() * h, r = rnd(20, 70), dark = Math.random() < 0.5;
      const gr = c.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, dark ? 'rgba(0,0,0,.10)' : 'rgba(255,255,230,.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr; for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) c.fillRect(x - r + ox, y - r + oy, r * 2, r * 2);
    }
    // short blade strokes
    for (let i = 0; i < 5000; i++) {
      const x = Math.random() * w, y = Math.random() * h, v = Math.random() < 0.5 ? 0 : 255;
      c.strokeStyle = `rgba(${v},${v},${v},${rnd(0.04, 0.1)})`; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + rnd(-1.5, 1.5), y - rnd(2, 5)); c.stroke();
    }
  });
  const G = span + 5200;
  groundTex.repeat.set(G / 20, G / 20);
  // the ground stops at the shoreline so it never fights the water for depth far away
  let gx0 = cx - G / 2, gx1 = cx + G / 2, gz0 = cz - G / 2, gz1 = cz + G / 2;
  if (circuit.waterSide && theme.water) {
    const edge = WALL + 70 + 0.5;
    if (circuit.waterSide === 'east') gx1 = maxX + edge;
    if (circuit.waterSide === 'west') gx0 = minX - edge;
    if (circuit.waterSide === 'south') gz1 = maxZ + edge;
    if (circuit.waterSide === 'north') gz0 = minZ - edge;
  }
  groundTex.repeat.set((gx1 - gx0) / 20, (gz1 - gz0) / 20);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(gx1 - gx0, gz1 - gz0),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 6 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set((gx0 + gx1) / 2, -0.08, (gz0 + gz1) / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  // Sea or lake beyond one edge of the circuit
  if (circuit.waterSide && theme.water) {
    const waterTex = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = hex(theme.water); c.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) {
        c.fillStyle = `rgba(255,255,255,${rnd(0.04, 0.16)})`;
        c.fillRect(Math.random() * w, Math.random() * h, rnd(6, 22), 1.5);
      }
    });
    waterTex.repeat.set(60, 60);
    const waterMat = new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.12, metalness: 0.35,
      polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
    const gap = WALL + 70, W = 9000;
    const side = circuit.waterSide;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(W, W), waterMat);
    water.rotation.x = -Math.PI / 2;
    const off = W / 2;
    if (side === 'south') water.position.set(cx, -0.05, maxZ + gap + off);
    if (side === 'north') water.position.set(cx, -0.05, minZ - gap - off);
    if (side === 'east') water.position.set(maxX + gap + off, -0.05, cz);
    if (side === 'west') water.position.set(minX - gap - off, -0.05, cz);
    scene.add(water);
    // a beach or quay strip along the shoreline
    const shore = new THREE.Mesh(new THREE.PlaneGeometry(side === 'south' || side === 'north' ? W : 26, side === 'south' || side === 'north' ? 26 : W),
      new THREE.MeshStandardMaterial({ color: theme.street ? 0x8d8f93 : 0xe3cf9a, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }));
    shore.rotation.x = -Math.PI / 2;
    if (side === 'south') shore.position.set(cx, -0.06, maxZ + gap - 13);
    if (side === 'north') shore.position.set(cx, -0.06, minZ - gap + 13);
    if (side === 'east') shore.position.set(maxX + gap - 13, -0.06, cz);
    if (side === 'west') shore.position.set(minX - gap + 13, -0.06, cz);
    scene.add(shore);
    updaters.push((dt) => { waterTex.offset.x += dt * 0.004; waterTex.offset.y += dt * 0.0025; });
  }

  // Asphalt with white edge lines
  const asphalt = canvasTex(512, 512, (c, w, h) => {
    noise(c, w, h, theme.street ? '#34363a' : '#3a3c40', 60, 56000);
    // aggregate glints, sealed cracks and patch repairs
    for (let i = 0; i < 2500; i++) { c.fillStyle = `rgba(255,255,255,${rnd(0.05, 0.16)})`; c.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
    c.strokeStyle = 'rgba(10,10,12,.45)'; c.lineWidth = 1.5;
    for (let i = 0; i < 7; i++) { let x = rnd(30, w - 30), y = Math.random() * h; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rnd(-12, 12); y += rnd(6, 18); c.lineTo(x, y); } c.stroke(); }
    for (let i = 0; i < 4; i++) { c.fillStyle = 'rgba(0,0,0,.10)'; c.fillRect(rnd(40, w - 120), Math.random() * h, rnd(40, 90), rnd(30, 80)); }
    // darker rubbered band down the middle where cars run
    const gr = c.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0.2, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,.16)'); gr.addColorStop(0.8, 'rgba(0,0,0,0)');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e9e9e9';
    c.fillRect(0, 0, 9, h); c.fillRect(w - 9, 0, 9, h);
  });
  const road = new THREE.Mesh(ribbon(T, -hw, hw, 0.03, 14),
    new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
  road.receiveShadow = true;
  scene.add(road);
  // run-off: asphalt on street circuits, gravel-tinted verge elsewhere
  if (theme.street) {
    const verge = new THREE.Mesh(ribbon(T, -WALL, WALL, 0.01, 14),
      new THREE.MeshStandardMaterial({ color: 0x55575c, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }));
    verge.receiveShadow = true; scene.add(verge);
  }

  // Kerbs on corners
  const kerbTex = canvasTex(64, 64, (c, w, h) => {
    c.fillStyle = theme.kerb[0]; c.fillRect(0, 0, w, h / 2);
    c.fillStyle = theme.kerb[1]; c.fillRect(0, h / 2, w, h / 2);
  });
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.7 });
  const corner = (k) => Math.abs(T.curvS[k]) > 0.006;
  for (const [a, b] of [[-hw - 1.3, -hw], [hw, hw + 1.3]]) {
    const m = new THREE.Mesh(ribbon(T, a, b, 0.07, 4.5, corner), kerbMat);
    m.receiveShadow = true; scene.add(m);
  }

  // Barriers (taller concrete walls with a catch fence on street circuits)
  const wallH = theme.street ? 1.4 : 1.1;
  const barrierTex = canvasTex(128, 64, (c, w, h) => {
    c.fillStyle = theme.barrier[1]; c.fillRect(0, 0, w, h);
    c.fillStyle = theme.barrier[0]; c.fillRect(0, 0, w / 2, h);
    c.fillStyle = '#1b1d22'; c.fillRect(0, h * 0.78, w, h * 0.22);
  });
  const barrierMat = new THREE.MeshStandardMaterial({ map: barrierTex, side: THREE.DoubleSide, roughness: 0.8 });
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(wall(T, s * WALL, wallH, 8), barrierMat);
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
  if (theme.street) {
    const fenceTex = canvasTex(64, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h); c.strokeStyle = 'rgba(200,205,210,0.8)'; c.lineWidth = 1.5;
      for (let i = -64; i < 128; i += 10) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 64, 64); c.stroke(); c.beginPath(); c.moveTo(i + 64, 0); c.lineTo(i, 64); c.stroke(); }
    });
    const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.05 });
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(wall(T, s * (WALL + 0.3), 3.2, 3), fenceMat);
      f.position.y = wallH; scene.add(f);
    }
  }

  // Start / finish line and grid boxes
  const checker = canvasTex(256, 32, (c, w, h) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
      c.fillStyle = (x + y) % 2 ? '#111' : '#fafafa'; c.fillRect(x * 16, y * 16, 16, 16);
    }
  }, false);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_WIDTH, 2.4),
    new THREE.MeshStandardMaterial({ map: checker, roughness: 0.8 }));
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = -T.ang[0] + Math.PI / 2;
  line.position.set(T.px[0], 0.09, T.pz[0]);
  scene.add(line);
  const gridMat = new THREE.MeshBasicMaterial({ color: 0xf0f0f0 });
  for (let k = 0; k < 6; k++) {
    const i = (T.n - Math.round((10 + k * 8) / T.ds)) % T.n;
    const lat = k % 2 ? 3.5 : -3.5;
    const slot = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 3.2), gridMat);
    slot.rotation.x = -Math.PI / 2; slot.rotation.z = -T.ang[i] + Math.PI / 2;
    const fx = T.px[i] + T.nx[i] * lat + T.tx[i] * 3.2, fz = T.pz[i] + T.nz[i] * lat + T.tz[i] * 3.2;
    slot.position.set(fx, 0.09, fz);
    scene.add(slot);
  }

  // Start gantry with five red lights (used for the countdown)
  const gantry = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.6, roughness: 0.4 });
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 0.5), steel);
    post.position.set(0, 4, s * (hw + 2.5)); post.castShadow = true; gantry.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.4, TRACK_WIDTH + 5.5), steel);
  beam.position.set(0, 7.6, 0); beam.castShadow = true; gantry.add(beam);
  const lights = [];
  for (let k = 0; k < 5; k++) {
    const m = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0x000000 });
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.42, 18), m);
    l.position.set(-0.41, 7.6, (k - 2) * 1.2); l.rotation.y = -Math.PI / 2;
    gantry.add(l); lights.push(m);
  }
  gantry.position.set(T.px[0], 0, T.pz[0]);
  gantry.rotation.y = -T.ang[0];
  scene.add(gantry);

  // Grandstands: along the start straight and outside the slowest corners, filled with fans
  const standMat = new THREE.MeshStandardMaterial({ color: 0x9aa0aa, roughness: 0.95 });
  const seatMat = new THREE.MeshStandardMaterial({ color: theme.barrier ? theme.barrier[0] : '#1f4fa3', roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.6 });
  const fanSpots = [];
  const idxAt = (s0) => (Math.round((((s0 % T.L) + T.L) % T.L) / T.ds)) % T.n;
  const standPlan = [[idxAt(-170), 1, 80], [idxAt(-70), 1, 80], [idxAt(40), 1, 80], [idxAt(-120), -1, 80]];
  // the slowest corners, at least a quarter lap apart and away from the start
  const corners = [];
  const order = [...Array(T.n).keys()].filter((i) => i % 4 === 0).sort((a, b) => T.vmax[a] - T.vmax[b]);
  for (const i of order) {
    if (corners.length >= 5) break;
    const s0 = T.s[i];
    if (Math.min(s0, T.L - s0) < 250) continue;
    if (corners.some((j) => { const d = Math.abs(T.s[j] - s0); return Math.min(d, T.L - d) < T.L / 7; })) continue;
    corners.push(i);
  }
  corners.slice(0, 3).forEach((i) => standPlan.push([i, -Math.sign(T.curvS[i]) || 1, 44]));
  const tmp = new THREE.Vector3();
  for (const [i, side, len] of standPlan) {
    const lat = side * (WALL + 5);
    const px = T.px[i] + T.nx[i] * lat, pz = T.pz[i] + T.nz[i] * lat;
    // every part of the stand must be clear of the circuit
    let ok = true;
    for (const along of [-len / 2, 0, len / 2]) for (const back of [0, 12]) {
      const x = px + T.tx[i] * along + T.nx[i] * side * back, z = pz + T.tz[i] * along + T.nz[i] * side * back;
      if (clearance(T, x, z) < WALL + 3) ok = false;
    }
    if (!ok) continue;
    const stand = new THREE.Group();
    for (let r = 0; r < 5; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(len, 1.3, 2.4), standMat);
      step.position.set(0, 0.65 + r * 1.3, r * 2.4); step.castShadow = true; step.receiveShadow = true; stand.add(step);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.3), seatMat);
      lip.position.set(0, 1.36 + r * 1.3, r * 2.4 - 1.05); stand.add(lip);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 0.4, 14), roofMat);
    roof.position.set(0, 9.5, 4.8); roof.castShadow = true; stand.add(roof);
    for (const x of [-len / 2, len / 2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 9.5, 0.4), roofMat);
      post.position.set(x, 4.75, 11); stand.add(post);
    }
    stand.position.set(px, 0, pz);
    const yaw = -T.ang[i] + (side > 0 ? 0 : Math.PI);
    stand.rotation.y = yaw;
    scene.add(stand);
    stand.updateMatrixWorld(true);
    for (let r = 0; r < 5; r++) {
      for (let x = -len / 2 + 0.8; x < len / 2 - 0.6; x += rnd(0.75, 1.1)) {
        if (Math.random() < 0.12) continue;                       // a few empty seats
        tmp.set(x, 1.3 * (r + 1), r * 2.4 - 0.2).applyMatrix4(stand.matrixWorld);
        fanSpots.push({ x: tmp.x, y: tmp.y, z: tmp.z, yaw });
      }
    }
  }
  // Fans standing along the fence at more corners
  for (const i of corners) {
    const side = -Math.sign(T.curvS[i]) || 1;
    for (let k = -40; k <= 40; k += 1.6) {
      const j = (i + Math.round(k / T.ds) + T.n) % T.n;
      for (const extra of [0, 1.4]) {
        if (Math.random() < 0.25) continue;
        const lat = side * (WALL + 2.6 + extra + rnd(0, 0.5));
        const x = T.px[j] + T.nx[j] * lat + rnd(-0.3, 0.3), z = T.pz[j] + T.nz[j] * lat + rnd(-0.3, 0.3);
        if (clearance(T, x, z) < WALL + 2) continue;
        if (circuit.waterSide === 'south' && z > maxZ + WALL + 40) continue;
        fanSpots.push({ x, y: 0, z, yaw: -T.ang[j] + (side > 0 ? 0 : Math.PI) });
      }
    }
  }
  const crowd = buildCrowd(scene, fanSpots, [0xff6a13, 0x0fb5a6, 0x1d3f9a, 0xd6336c]);
  const local = theme.landmarks ? buildLandmarks(scene, T, circuit, theme, { cx, cz, span, minX, maxX, minZ, maxZ, WALL, clearance: (x, z) => clearance(T, x, z) }) : null;
  if (local) updaters.push((dt) => local.update(dt, sky.state.night));

  // Floodlight towers (lit as the light fades)
  const lampMats = [];
  if (theme.floodlights || circuit.timeOfDay === 'night') {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x8a8f98, metalness: 0.5, roughness: 0.5 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xfff4d8, emissiveIntensity: 0 });
    lampMats.push(lampMat);
    const pole = new THREE.CylinderGeometry(0.25, 0.35, 16, 6), head = new THREE.BoxGeometry(2.6, 1.2, 0.5);
    const every = Math.round(110 / T.ds);
    for (let i = 0, k = 0; i < T.n; i += every, k++) {
      const side = k % 2 ? 1 : -1, lat = side * (WALL + 3);
      const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
      if (clearance(T, x, z) < WALL + 1.5) continue;
      const p = new THREE.Mesh(pole, poleMat); p.position.set(x, 8, z); scene.add(p);
      const h = new THREE.Mesh(head, lampMat); h.position.set(x, 16.2, z); h.rotation.y = -T.ang[i]; scene.add(h);
    }
  }

  // City skyline (harbour circuit): towers whose windows light up after dark
  const windowMats = [];
  if (theme.backdrop.kind === 'skyline') {
    const winTex = canvasTex(64, 128, (c, w, h) => {
      c.fillStyle = '#2a2f3a'; c.fillRect(0, 0, w, h);
      for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) {
        c.fillStyle = Math.random() < 0.55 ? '#ffd890' : '#1c2028'; c.fillRect(x, y, 4, 5);
      }
    });
    const tints = [0x9aa3b0, 0x7f8a99, 0xb9c0c9, 0x6b7584, 0xa8b4c4];
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let t = 0; t < 5; t++) {
      const mat = new THREE.MeshStandardMaterial({ color: tints[t], map: winTex, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0, roughness: 0.6, metalness: 0.2 });
      windowMats.push(mat);
      const N = 60, inst = new THREE.InstancedMesh(geo, mat, N);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
      let n = 0, tries = 0;
      while (n < N && tries < 4000) {
        tries++;
        const a = Math.random() * Math.PI * 2, r = rnd(span * 0.15, span * 0.5 + 900);
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (circuit.waterSide === 'south' && z > maxZ + 20) continue;
        if (circuit.waterSide === 'north' && z < minZ - 20) continue;
        if (circuit.waterSide === 'east' && x > maxX + 20) continue;
        if (circuit.waterSide === 'west' && x < minX - 20) continue;
        const wdt = rnd(18, 40), dep = rnd(18, 40);
        if (clearance(T, x, z) < WALL + 8 + Math.max(wdt, dep) * 0.75) continue;
        const ht = rnd(25, 60) + (r > span * 0.5 ? rnd(40, 160) : 0);
        s.set(wdt, ht, dep); p.set(x, ht / 2, z);
        m4.compose(p, q, s); inst.setMatrixAt(n++, m4);
      }
      inst.count = n; inst.castShadow = true; scene.add(inst);
    }
  }

  // Far backdrop: sculpted mountains, dunes, hills or mesas on a ring around the circuit
  const bd = theme.backdrop;
  if (bd.kind !== 'skyline') {
    buildBackdrop(scene, { kind: bd.kind, color: bd.color, snow: bd.snow, cx, cz, span, waterSide: circuit.waterSide,
      seed: Math.round(T.L) ^ 0x5bd1, seg: detail().terrainSeg });
  }

  // Trees or palms, kept well clear of the circuit
  const tr = theme.trees;
  const N = tr.count;
  const trunkH = tr.kind === 'palm' ? 8 : tr.kind === 'eucalypt' || tr.kind === 'umbrella' ? 7 : tr.kind === 'banyan' ? 3.5 : 3;
  const trunkGeo = new THREE.CylinderGeometry(tr.kind === 'palm' ? 0.22 : 0.35, tr.kind === 'palm' ? 0.32 : 0.5, trunkH, 6);
  let leafGeo, leafY;
  if (tr.kind === 'pine') { leafGeo = new THREE.ConeGeometry(3, 8, 7); leafY = trunkH + 4; }
  else if (tr.kind === 'palm') { leafGeo = palmFronds(); leafY = trunkH; }
  else if (tr.kind === 'eucalypt') { leafGeo = new THREE.IcosahedronGeometry(3, 0); leafGeo.scale(1.2, 0.8, 1.2); leafY = trunkH + 1.5; }
  else if (tr.kind === 'banyan') { leafGeo = new THREE.IcosahedronGeometry(3.4, 1); leafGeo.scale(2, 0.75, 2); leafY = trunkH + 2.2; }
  else if (tr.kind === 'umbrella') { leafGeo = new THREE.CylinderGeometry(4.2, 3.2, 1.6, 9); leafY = trunkH + 0.8; }
  else { leafGeo = new THREE.IcosahedronGeometry(3.4, 1); leafY = trunkH + 2.6; }
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: tr.kind === 'eucalypt' ? 0xcfc5b4 : 0x5a3d22 }), N);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true, side: tr.kind === 'palm' ? THREE.DoubleSide : THREE.FrontSide }), N);
  leaves.castShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3(), col = new THREE.Color();
  const region = span * 0.5 + 450;
  let placed = 0, tries = 0;
  while (placed < N && tries < 30000) {
    tries++;
    const x = cx + rnd(-region, region), z = cz + rnd(-region, region);
    if (circuit.waterSide === 'south' && z > maxZ + WALL + 50) continue;
    if (circuit.waterSide === 'north' && z < minZ - WALL - 50) continue;
    if (circuit.waterSide === 'east' && x > maxX + WALL + 50) continue;
    if (circuit.waterSide === 'west' && x < minX - WALL - 50) continue;
    if (clearance(T, x, z) < WALL + 9) continue;
    const s = rnd(0.7, 1.5);
    sc3.set(s, s, s);
    q.setFromAxisAngle(p3.set(0, 1, 0), Math.random() * 6);
    m4.compose(p3.set(x, (trunkH / 2) * s, z), q, sc3); trunks.setMatrixAt(placed, m4);
    m4.compose(p3.set(x, leafY * s, z), q, sc3); leaves.setMatrixAt(placed, m4);
    leaves.setColorAt(placed, col.setHex(tr.colors[placed % tr.colors.length]).offsetHSL(0, 0, rnd(-0.04, 0.04)));
    placed++;
  }
  trunks.count = leaves.count = placed;
  trunks.castShadow = true;
  scene.add(trunks, leaves);
  // a second, smaller clump on broadleaf trees so canopies are lumpy, not single balls
  if (tr.kind !== 'pine' && tr.kind !== 'palm' && tr.kind !== 'umbrella') {
    const leaves2 = new THREE.InstancedMesh(leafGeo, leaves.material, placed);
    const mm = new THREE.Matrix4(), pp = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3();
    for (let k = 0; k < placed; k++) {
      trunks.getMatrixAt(k, mm); mm.decompose(pp, qq, ss);
      const tsc = ss.x, a = Math.random() * 6.283, off = 2.2 * tsc;
      pp.set(pp.x + Math.cos(a) * off, (leafY - 0.8) * tsc, pp.z + Math.sin(a) * off);
      ss.setScalar(tsc * rnd(0.55, 0.75));
      mm.compose(pp, qq, ss); leaves2.setMatrixAt(k, mm);
      leaves.getColorAt(k, col); leaves2.setColorAt(k, col.offsetHSL(0, 0, -0.05));
    }
    leaves2.castShadow = true; scene.add(leaves2);
  }

  // Verge detail: grass tufts and stones beyond the barriers (not on street circuits)
  if (!theme.street) {
    const tuftGeo = new THREE.ConeGeometry(0.35, 0.9, 5); tuftGeo.translate(0, 0.4, 0);
    const stoneGeo = new THREE.DodecahedronGeometry(0.45, 0); stoneGeo.scale(1, 0.55, 0.8);
    const NT = Math.round(6000 * detail().tufts), NS = Math.round(700 * detail().tufts);
    const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), NT);
    const stones = new THREE.InstancedMesh(stoneGeo, new THREE.MeshStandardMaterial({ color: 0x8a8680, roughness: 0.95, flatShading: true }), NS);
    const gcol = new THREE.Color(theme.ground);
    let nt = 0, ns = 0, tries2 = 0;
    while ((nt < NT || ns < NS) && tries2 < 60000) {
      tries2++;
      const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (WALL + rnd(1.5, 55));
      const x = T.px[i] + T.nx[i] * lat + rnd(-3, 3), z = T.pz[i] + T.nz[i] * lat + rnd(-3, 3);
      if (clearance(T, x, z) < WALL + 1.2) continue;
      if (circuit.waterSide === 'south' && z > maxZ + WALL + 50) continue;
      if (circuit.waterSide === 'north' && z < minZ - WALL - 50) continue;
      if (circuit.waterSide === 'east' && x > maxX + WALL + 50) continue;
      if (circuit.waterSide === 'west' && x < minX - WALL - 50) continue;
      q.setFromAxisAngle(p3.set(0, 1, 0), Math.random() * 6);
      if (nt < NT && (ns >= NS || Math.random() < 0.9)) {
        const sc = rnd(0.6, 1.5); sc3.set(sc * rnd(0.8, 1.3), sc, sc * rnd(0.8, 1.3));
        m4.compose(p3.set(x, -0.05, z), q, sc3); tufts.setMatrixAt(nt, m4);
        tufts.setColorAt(nt, col.copy(gcol).offsetHSL(rnd(-0.02, 0.03), rnd(-0.05, 0.1), rnd(-0.1, 0.06)));
        nt++;
      } else if (ns < NS) {
        const sc = rnd(0.5, 1.8); sc3.set(sc, sc, sc);
        m4.compose(p3.set(x, 0, z), q, sc3); stones.setMatrixAt(ns, m4);
        stones.setColorAt(ns, col.setHex(0x8a8680).offsetHSL(0, 0, rnd(-0.12, 0.08)));
        ns++;
      }
    }
    tufts.count = nt; stones.count = ns;
    stones.castShadow = true;
    scene.add(tufts, stones);
  }

  let excite = 0.25;
  function update(dt, focus) {
    sky.update(dt, focus);
    crowd.update(dt, excite);
    for (const u of updaters) u(dt);
    const night = sky.state.night;
    for (const m of lampMats) m.emissiveIntensity = night * 2.2;
    for (const m of windowMats) m.emissiveIntensity = 0.05 + night * 0.9;
  }

  return { sun: sky.sun, lights, sky, update, setExcite: (e) => (excite = e), fans: crowd.count };
}
