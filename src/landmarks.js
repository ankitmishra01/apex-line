// Local scenery for regional circuits. Original buildings in local styles, not copies of real landmarks.
//   south-asia: hill fort with towers and domed pavilions, a temple tower, lakeside ghats,
//               auto-rickshaws, festival bunting, marigold garlands and kites in the sky.
//   cape:       a flat-topped mountain with its cloud "tablecloth", painted terrace houses,
//               a lighthouse, penguins on the beach, protea bushes and fishing boats.
//   fjord, patagonia, savanna, med-island: see the section at the end of this file.
import * as THREE from '../vendor/three.module.js';
import { buildTableMountain, buildRockyHill } from './terrain.js';
import { SKY_SHARED } from './sky.js';
import { buildFjordWalls, buildGraniteSpires, buildSavannaPlain, buildVolcano, buildAegeanHill, buildBackdrop, buildGlows } from './terrain.js';
import { detail, quality } from './quality.js';
import { locate } from './track.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });

function mesh(geo, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true; return m;
}

// Find a spot near (x, z) at least `r` metres clear of the circuit barriers.
function clearSpot(ctx, x, z, r) {
  for (let k = 0; k < 200; k++) {
    const a = k * 2.4, d = k * 6;
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    if (ctx.clearance(px, pz) > ctx.WALL + r) return [px, pz];
  }
  return [x, z];
}

function dome(r, mat) {
  const g = new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  return new THREE.Mesh(g, mat);
}

// A pavilion: four pillars, a flat slab and a dome (chhatri style).
function pavilion(mat, domeMat, s = 1) {
  const g = new THREE.Group();
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new THREE.CylinderGeometry(0.25 * s, 0.25 * s, 3 * s, 6), mat, x * 1.4 * s, 1.5 * s, z * 1.4 * s));
  g.add(mesh(new THREE.BoxGeometry(3.8 * s, 0.4 * s, 3.8 * s), mat, 0, 3.2 * s, 0));
  const d = dome(1.6 * s, domeMat); d.position.y = 3.4 * s; g.add(d);
  g.add(mesh(new THREE.ConeGeometry(0.2 * s, 0.9 * s, 6), domeMat, 0, 5.3 * s, 0));
  return g;
}

function southAsia(scene, T, circuit, ctx, upd) {
  const sand = std(0xd9a066), sandDark = std(0xb9824a), white = std(0xf2ece0), saffron = std(0xff9933);
  // --- Hill fort to the west: a rocky hill, crenellated walls, round towers, pavilions ---
  const [fx, fz] = clearSpot(ctx, ctx.minX - 330, ctx.cz, 200);
  const { top } = buildRockyHill(scene, fx, fz, 190, 48, 72, 0x9a7b4f, Math.round(fx) & 0xffff);
  const fort = new THREE.Group(); fort.position.set(fx, top, fz); scene.add(fort);
  const W = 110, D = 70, H = 12;
  for (const [x, z, w, d] of [[0, -D / 2, W, 2], [0, D / 2, W, 2], [-W / 2, 0, 2, D], [W / 2, 0, 2, D]]) {
    fort.add(mesh(new THREE.BoxGeometry(w, H, d), sand, x, H / 2, z));
    const n = Math.floor(Math.max(w, d) / 3);
    for (let k = 0; k < n; k++) {                         // merlons along the top
      const t = -0.5 + (k + 0.5) / n;
      fort.add(mesh(new THREE.BoxGeometry(w > d ? 1.4 : 2.2, 1.4, w > d ? 2.2 : 1.4), sandDark, x + (w > d ? t * w : 0), H + 0.7, z + (w > d ? 0 : t * d), false));
    }
  }
  for (const [x, z] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2], [0, -D / 2], [0, D / 2]]) {
    fort.add(mesh(new THREE.CylinderGeometry(5, 6, H + 6, 12), sand, x, (H + 6) / 2, z));
    const p = pavilion(sand, white, 1.1); p.position.set(x, H + 6, z); fort.add(p);
  }
  // a palace block inside the walls with a row of domes
  fort.add(mesh(new THREE.BoxGeometry(50, 18, 26), sand, 0, 9, 0));
  for (let k = -2; k <= 2; k++) { const d = dome(4, white); d.position.set(k * 10, 18, 0); fort.add(d); }
  const flagPole = mesh(new THREE.CylinderGeometry(0.2, 0.2, 10, 5), std(0x444444), 0, 27, 0); fort.add(flagPole);
  const pennant = mesh(new THREE.PlaneGeometry(4, 2.4), new THREE.MeshStandardMaterial({ color: 0xff9933, side: THREE.DoubleSide }), 2, 30.5, 0, false);
  fort.add(pennant);
  upd.push((dt, t) => { pennant.rotation.y = Math.sin(t * 2) * 0.25; });

  // --- Temple tower (shikhara style) to the north ---
  const [tx, tz] = clearSpot(ctx, ctx.cx, ctx.minZ - 200, 40);
  const temple = new THREE.Group(); temple.position.set(tx, 0, tz); scene.add(temple);
  temple.add(mesh(new THREE.BoxGeometry(30, 3, 30), sandDark, 0, 1.5, 0));
  temple.add(mesh(new THREE.BoxGeometry(18, 10, 18), sand, 0, 8, 0));
  for (let k = 0; k < 7; k++) {                           // tapering ribbed tiers
    const w = 16 - k * 2, h = 4;
    const tier = mesh(new THREE.CylinderGeometry(w * 0.45, w * 0.55, h, 8), k % 2 ? sand : sandDark, 0, 13 + k * h + h / 2, 0);
    temple.add(tier);
  }
  temple.add(mesh(new THREE.SphereGeometry(2.4, 10, 8), white, 0, 43.5, 0));
  temple.add(mesh(new THREE.ConeGeometry(0.8, 3.5, 6), std(0xd4a017, { metalness: 0.6, roughness: 0.3 }), 0, 47, 0));
  const tFlag = mesh(new THREE.PlaneGeometry(3, 1.6), new THREE.MeshStandardMaterial({ color: 0xff7a00, side: THREE.DoubleSide }), 1.6, 49, 0, false);
  temple.add(tFlag);
  upd.push((dt, t) => { tFlag.rotation.y = Math.sin(t * 2.6 + 1) * 0.3; });
  for (const s of [-1, 1]) { const p = pavilion(sand, white, 1.3); p.position.set(s * 13, 3, 13); temple.add(p); }

  // --- Ghats: steps down to the lake, with pavilions ---
  if (circuit.waterSide) {
    const shoreX = ctx.maxX + ctx.WALL + 70;
    for (let k = -2; k <= 2; k++) {
      const z = ctx.cz + k * 90;
      const g = new THREE.Group(); g.position.set(shoreX - 4, 0, z); scene.add(g);
      for (let st = 0; st < 5; st++) g.add(mesh(new THREE.BoxGeometry(3, 0.5, 40), st % 2 ? sand : sandDark, st * 3 - 6, 1.2 - st * 0.3, 0, false));
      const p = pavilion(sand, white, 1); p.position.set(-9, 0, 0); g.add(p);
    }
  }

  // --- Auto-rickshaws parked near the start, festival bunting, marigold garlands ---
  const rickYellow = std(0xf2c230), rickGreen = std(0x2e8b3e), black = std(0x1a1a1a), canopy = std(0x111111);
  const rick = (col) => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(2.2, 0.9, 1.3), col, 0, 0.75, 0));
    g.add(mesh(new THREE.BoxGeometry(1.6, 0.9, 1.3), canopy, -0.2, 1.6, 0));
    g.add(mesh(new THREE.BoxGeometry(0.6, 0.9, 0.9), col, 1.15, 0.9, 0));
    for (const [x, z] of [[1.3, 0], [-0.8, 0.6], [-0.8, -0.6]]) g.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 10).rotateX(Math.PI / 2), black, x, 0.3, z));
    return g;
  };
  for (let k = 0; k < 14; k++) {
    const i = (T.n - Math.round((60 + k * 9) / T.ds)) % T.n;
    const lat = -(ctx.WALL + 7 + (k % 2) * 3);
    const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
    if (ctx.clearance(x, z) < ctx.WALL + 3) continue;
    const r = rick(k % 3 ? rickYellow : rickGreen);
    r.position.set(x, 0, z); r.rotation.y = -T.ang[i] + Math.PI / 2 + rnd(-0.3, 0.3); scene.add(r);
  }
  // bunting: strings of triangular pennants across the start straight
  const penCols = [0xff9933, 0xffffff, 0x138808, 0xe63946, 0xf2c230, 0xd6336c];
  const penGeo = new THREE.BufferGeometry();
  penGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.35, 0, 0, 0.35, 0, 0, 0, -0.7, 0], 3));
  penGeo.computeVertexNormals();
  const penMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
  const strings = [];
  for (const sAlong of [30, 90, -40]) {
    const i = (Math.round((((sAlong % T.L) + T.L) % T.L) / T.ds)) % T.n;
    const ax = T.px[i] - T.nx[i] * (T.hw + 3), az = T.pz[i] - T.nz[i] * (T.hw + 3);
    const bx = T.px[i] + T.nx[i] * (T.hw + 3), bz = T.pz[i] + T.nz[i] * (T.hw + 3);
    for (const [x, z] of [[ax, az], [bx, bz]]) scene.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 9, 5), std(0x5a3d22), x, 4.5, z));
    strings.push([ax, az, bx, bz]);
  }
  const perString = 26, pens = new THREE.InstancedMesh(penGeo, penMat, strings.length * perString);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), col = new THREE.Color();
  let n = 0;
  for (const [ax, az, bx, bz] of strings) {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(bz - az, bx - ax));
    for (let k = 0; k < perString; k++) {
      const t = (k + 0.5) / perString;
      p.set(ax + (bx - ax) * t, 8.6 - Math.sin(t * Math.PI) * 1.6, az + (bz - az) * t);
      m4.compose(p, q, one); pens.setMatrixAt(n, m4); pens.setColorAt(n, col.setHex(penCols[n % penCols.length])); n++;
    }
  }
  scene.add(pens);
  // marigold garlands draped along the pit-straight barrier
  const mari = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 6, 4), std(0xff9f1c, { roughness: 0.7 }), 900);
  n = 0;
  for (let sAlong = -220; sAlong < 160 && n < 900; sAlong += 0.45) {
    const i = (Math.round((((sAlong % T.L) + T.L) % T.L) / T.ds)) % T.n;
    for (const side of [-1, 1]) {
      const lat = side * (ctx.WALL - 0.05);
      const sag = Math.abs(Math.sin((sAlong / 3) * Math.PI)) * 0.35;
      p.set(T.px[i] + T.nx[i] * lat, 1.05 - sag, T.pz[i] + T.nz[i] * lat);
      m4.compose(p, q.identity(), one); mari.setMatrixAt(n++, m4);
      if (n >= 900) break;
    }
  }
  mari.count = n; scene.add(mari);
  // kites drifting high over the circuit
  const kiteGeo = new THREE.BufferGeometry();
  kiteGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.4, 0, 1, 0, 0, 0, -1.6, 0, 0, 1.4, 0, 0, -1.6, 0, -1, 0, 0], 3));
  kiteGeo.computeVertexNormals();
  const kites = [];
  for (let k = 0; k < 22; k++) {
    const m = new THREE.Mesh(kiteGeo, new THREE.MeshStandardMaterial({ color: pick(penCols.concat([0x2f7de1, 0x9b59d0])), side: THREE.DoubleSide, emissive: 0x222222 }));
    const base = [ctx.cx + rnd(-ctx.span / 2, ctx.span / 2), rnd(45, 110), ctx.cz + rnd(-ctx.span / 2, ctx.span / 2)];
    m.scale.setScalar(rnd(1.6, 2.6)); m.position.set(...base); scene.add(m);
    kites.push({ m, base, ph: Math.random() * 6 });
  }
  upd.push((dt, t) => {
    for (const k of kites) {
      k.m.position.set(k.base[0] + Math.sin(t * 0.4 + k.ph) * 6, k.base[1] + Math.sin(t * 0.9 + k.ph) * 3, k.base[2] + Math.cos(t * 0.3 + k.ph) * 6);
      k.m.rotation.set(Math.sin(t * 1.3 + k.ph) * 0.3, t * 0.2 + k.ph, Math.sin(t * 1.7 + k.ph) * 0.4);
    }
  });
}

function cape(scene, T, circuit, ctx, upd, lamps) {
  // --- Flat-topped mountain to the east, a pointed peak beside it, and the cloud "tablecloth" ---
  const mx = ctx.maxX + 1500, mz = ctx.cz;
  const tm = buildTableMountain(scene, mx, mz);
  // the "tablecloth": soft cloud lying on the summit and pouring down the cliff face toward the city
  const puff = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    // one soft ellipse with a little texture inside: overlapping sprites blend into a continuous blanket
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 63);
    gr.addColorStop(0, 'rgba(255,255,255,.7)'); gr.addColorStop(0.55, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    for (let k = 0; k < 14; k++) {
      const x = 64 + rnd(-30, 30), y = 64 + rnd(-18, 18), r = rnd(10, 22);
      const gs = g.createRadialGradient(x, y, 0, x, y, r);
      gs.addColorStop(0, 'rgba(255,255,255,.12)'); gs.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gs; g.fillRect(0, 0, 128, 128);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const clothMat = new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0.75, depthWrite: false, fog: false });
  const wispMat = new THREE.SpriteMaterial({ map: puff, transparent: true, opacity: 0.22, depthWrite: false, fog: false });
  const cloth = new THREE.Group(); scene.add(cloth);
  for (let k = 0; k < 110; k++) {
    const sp = new THREE.Sprite(clothMat), w = rnd(420, 760);
    sp.scale.set(w, w * rnd(0.16, 0.22), 1);
    sp.position.set(mx + rnd(-tm.depth, tm.depth * 0.6), tm.top + rnd(25, 60), mz + rnd(-tm.half + 100, tm.half - 100)); cloth.add(sp);
  }
  for (let k = 0; k < 16; k++) {                    // a few wisps pouring over the western edge
    const sp = new THREE.Sprite(wispMat), drop = rnd(0, 1), w = rnd(140, 260);
    sp.scale.set(w * 1.1, w * (0.7 + drop * 0.5), 1);   // thin streaks running down the cliff
    sp.position.set(mx - tm.depth - 60 - drop * 120, tm.top - 10 - drop * 230, mz + rnd(-tm.half + 150, tm.half - 150)); cloth.add(sp);
  }
  // the tablecloth takes the light of the sky: grey and heavier under overcast, dim blue-grey at night
  const clothDay = new THREE.Color(0xffffff), clothGrey = new THREE.Color(0x6c7077), clothNight = new THREE.Color(0x39415a);
  upd.push((dt, t, night) => {
    cloth.position.x = Math.sin(t * 0.05) * 40;
    const oc = SKY_SHARED.uOvercast.value;
    clothMat.color.copy(clothDay).lerp(clothGrey, oc * 0.9).lerp(clothNight, night || 0);
    clothMat.opacity = 0.75 - 0.3 * (night || 0);
    wispMat.color.copy(clothMat.color); wispMat.opacity = 0.22 - 0.1 * (night || 0);
  });

  // --- Rows of brightly painted terrace houses inland (east of the circuit) ---
  const paints = [0xff6fa5, 0x7ed957, 0x3fc1c9, 0xffd23f, 0x8f6bff, 0xff8c42, 0x4d96ff, 0xf25f5c];
  const houseGeo = new THREE.BoxGeometry(1, 1, 1);
  const houses = new THREE.InstancedMesh(houseGeo, std(0xffffff, { roughness: 0.7 }), 420);
  const roofs = new THREE.InstancedMesh(houseGeo, std(0xf4f1ea), 420);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  let n = 0;
  for (let row = 0; row < 6 && n < 420; row++) {
    const x0 = ctx.maxX + ctx.WALL + 60 + row * 26;
    for (let z = ctx.minZ - 150; z < ctx.maxZ + 150 && n < 420; z += rnd(7, 9)) {
      if (ctx.clearance(x0, z) < ctx.WALL + 14) continue;
      const h = rnd(6, 10), w = rnd(6.5, 8.5);
      s.set(10, h, w); p.set(x0, h / 2 + row * 1.5, z);
      m4.compose(p, q, s); houses.setMatrixAt(n, m4); houses.setColorAt(n, col.setHex(pick(paints)));
      s.set(10.4, 0.8, w + 0.2); p.set(x0, h + 0.4 + row * 1.5, z);
      m4.compose(p, q, s); roofs.setMatrixAt(n, m4); n++;
    }
  }
  houses.count = roofs.count = n; houses.castShadow = true; scene.add(houses, roofs);

  // --- Lighthouse on the Atlantic shore, its beam sweeping after dark ---
  const shoreX = ctx.minX - ctx.WALL - 70;
  const [lx, lz] = [shoreX + 10, ctx.minZ - 40];
  const red = std(0xd62828), white = std(0xf7f7f7);
  for (let k = 0; k < 6; k++) scene.add(mesh(new THREE.CylinderGeometry(4 - k * 0.35, 4.3 - k * 0.35, 5, 14), k % 2 ? white : red, lx, 2.5 + k * 5, lz));
  scene.add(mesh(new THREE.CylinderGeometry(2.4, 2.4, 3, 12), std(0x222222), lx, 32, lz));
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff6c8, emissive: 0xfff2a8, emissiveIntensity: 0.4 });
  scene.add(mesh(new THREE.SphereGeometry(1.8, 12, 8), lampMat, lx, 32, lz, false));
  lamps.push(lampMat);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(new THREE.ConeGeometry(14, 260, 16, 1, true), beamMat);
  beam.geometry.translate(0, -130, 0); beam.geometry.rotateZ(Math.PI / 2);
  const pivot = new THREE.Group(); pivot.position.set(lx, 32, lz); pivot.add(beam); scene.add(pivot);
  upd.push((dt, t, night) => { pivot.rotation.y = t * 0.8; beamMat.opacity = night * 0.22; lampMat.emissiveIntensity = 0.4 + night * 3; });

  // --- Penguins on the beach ---
  const pBody = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.22, 0.35, 4, 8), std(0x1a1a1a), 60);
  const pBelly = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 8, 6), std(0xf5f5f5), 60);
  const penguins = [];
  for (let k = 0; k < 60; k++) {
    const x = shoreX - 13 + rnd(-9, 9), z = ctx.cz + rnd(-ctx.span / 2, ctx.span / 2);
    penguins.push({ x, z, ph: Math.random() * 6, dir: Math.random() * 6 });
  }
  upd.push((dt, t) => {
    penguins.forEach((g, k) => {
      const wob = Math.sin(t * 6 + g.ph) * 0.12;
      g.x += Math.cos(g.dir) * dt * 0.25; g.z += Math.sin(g.dir) * dt * 0.25;
      if (Math.random() < dt * 0.2) g.dir += rnd(-1.5, 1.5);
      q.setFromEuler(new THREE.Euler(0, -g.dir, wob));
      s.set(1, 1, 1);
      p.set(g.x, 0.45, g.z); m4.compose(p, q, s); pBody.setMatrixAt(k, m4);
      p.set(g.x + Math.cos(g.dir) * 0.1, 0.45, g.z + Math.sin(g.dir) * 0.1); m4.compose(p, q, s.set(0.9, 1.6, 0.9)); pBelly.setMatrixAt(k, m4);
    });
    pBody.instanceMatrix.needsUpdate = true; pBelly.instanceMatrix.needsUpdate = true;
  });
  scene.add(pBody, pBelly);

  // --- Protea and fynbos bushes in the run-off grass ---
  const bush = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.9, 0), std(0x55663a, { flatShading: true }), 500);
  const flower = new THREE.InstancedMesh(new THREE.ConeGeometry(0.35, 0.6, 7), std(0xe87ea1), 500);
  n = 0;
  for (let k = 0; k < 4000 && n < 500; k++) {
    const x = ctx.cx + rnd(-ctx.span / 2 - 200, ctx.span / 2 + 200), z = ctx.cz + rnd(-ctx.span / 2 - 200, ctx.span / 2 + 200);
    if (x < shoreX + 10) continue;
    const c = ctx.clearance(x, z); if (c < ctx.WALL + 3 || c > ctx.WALL + 120) continue;
    q.identity(); s.setScalar(rnd(0.7, 1.4));
    p.set(x, 0.5, z); m4.compose(p, q, s); bush.setMatrixAt(n, m4);
    p.set(x, 1.3 * s.x, z); m4.compose(p, q, s); flower.setMatrixAt(n, m4);
    flower.setColorAt(n, col.setHex(pick([0xe87ea1, 0xf4a6c0, 0xd9486f, 0xf7e1a0]))); n++;
  }
  bush.count = flower.count = n; scene.add(bush, flower);

  // --- Fishing boats bobbing offshore ---
  const hullCols = [0x2f7de1, 0xd62828, 0xf2c230, 0x33b36b];
  const boats = [];
  for (let k = 0; k < 9; k++) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(9, 1.6, 3), std(pick(hullCols)), 0, 0.5, 0));
    g.add(mesh(new THREE.BoxGeometry(3, 2, 2.4), white, -1.5, 2.2, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 4), std(0x444444), 1.5, 4, 0));
    g.position.set(shoreX - rnd(150, 700), 0, ctx.cz + rnd(-ctx.span / 2, ctx.span / 2)); g.rotation.y = rnd(0, 6);
    scene.add(g); boats.push({ g, ph: Math.random() * 6 });
  }
  upd.push((dt, t) => { for (const b of boats) { b.g.position.y = Math.sin(t * 1.1 + b.ph) * 0.35; b.g.rotation.z = Math.sin(t * 0.9 + b.ph) * 0.06; } });
}

export function buildLandmarks(scene, T, circuit, theme, ctx) {
  const upd = [], lamps = [];
  if (theme.landmarks === 'south-asia') southAsia(scene, T, circuit, ctx, upd);
  if (theme.landmarks === 'cape') cape(scene, T, circuit, ctx, upd, lamps);
  if (theme.landmarks === 'fjord') fjord(scene, T, circuit, ctx, upd, lamps);
  if (theme.landmarks === 'patagonia') patagonia(scene, T, circuit, ctx, upd, lamps);
  if (theme.landmarks === 'savanna') savanna(scene, T, circuit, ctx, upd, lamps);
  if (theme.landmarks === 'med-island') medIsland(scene, T, circuit, ctx, upd, lamps);
  let t = 0;
  return { update(dt, night) { t += dt; for (const f of upd) f(dt, t, night); } };
}

// =====================================================================================================
// Scenery for the fjord, Andes, savanna and Aegean circuits (theme.landmarks 'fjord' | 'patagonia' |
// 'savanna' | 'med-island'). Each region is one function below; shared helpers first. Counts scale with the
// graphics level (Low / Medium / High) so Low stays cheap.
// =====================================================================================================
const LVL = () => ({ low: 0, medium: 1, high: 2 })[quality().level] ?? 1;
const byLvl = (a) => a[LVL()];

// Deterministic picks for the spots world.js keeps for the pits, grandstands and corner fans, so houses and
// props do not land on them: the start straight (both sides) and the five slowest corners (outside).
function trackReserve(T, ctx) {
  const corners = [];
  const order = [...Array(T.n).keys()].filter((i) => i % 4 === 0).sort((a, b) => T.vmax[a] - T.vmax[b]);
  for (const i of order) {
    if (corners.length >= 5) break;
    const s0 = T.s[i];
    if (Math.min(s0, T.L - s0) < 250) continue;
    if (corners.some((j) => { const d = Math.abs(T.s[j] - s0); return Math.min(d, T.L - d) < T.L / 7; })) continue;
    corners.push(i);
  }
  return (x, z, near = 45) => {
    const loc = locate(T, x, z), d = Math.abs(loc.lat);
    if (d > ctx.WALL + near) return false;
    if (loc.s < 210 || loc.s > T.L - 240) return true;
    for (const i of corners) {
      let ds = Math.abs(T.s[i] - loc.s); ds = Math.min(ds, T.L - ds);
      if (ds < 60 && Math.sign(loc.lat) === (-Math.sign(T.curvS[i]) || 1)) return true;
    }
    return false;
  };
}

// Merge indexed geometries into one (position + normal), optionally with a flat colour per part.
function mergeParts(parts) {
  parts = parts.map(([g, c]) => [g.index ? g : g.setIndex([...Array(g.attributes.position.count).keys()]), c]);
  let nv = 0, ni = 0;
  for (const [g] of parts) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const [g, c = [1, 1, 1]] of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3);
    for (let k = 0; k < n; k++) col.set(c, (ov + k) * 3);
    for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + ov;
    oi += g.index.count; ov += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
const boxG = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Gable roof: unit footprint, ridge along z, base at y = 0, apex at y = 1 (indexed, for mergeParts / instancing).
function gableGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, 0.5,       // west slope
    0.5, 0, -0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5,         // east slope
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5,                  // north gable
    -0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, 0.5,                     // south gable
  ], 3));
  g.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6, 8, 10, 9, 11, 13, 12]);
  g.computeVertexNormals();
  return g;
}

// Houses as instanced walls + roofs (+ an optional door on the front face, +z local). Each house:
// { x, y, z, w, h, d, yaw, wall, roof, door, roofH, flat }. Windows that light up after dark go to `glows`.
function buildHouseSet(scene, list, { gable = true, glows = null, doorW = 1.3, doorH = 2.3, shutters = false } = {}) {
  if (!list.length) return;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const walls = new THREE.InstancedMesh(boxG(1, 1, 1, 0, 0.5, 0), std(0xffffff, { roughness: 0.9 }), list.length);
  const roofs = new THREE.InstancedMesh(gable ? gableGeometry() : boxG(1, 1, 1, 0, 0.5, 0), std(0xffffff, { roughness: 0.8, flatShading: true, side: THREE.DoubleSide }), list.length);
  const withDoor = list.filter((h) => h.door != null);
  const doors = withDoor.length ? new THREE.InstancedMesh(boxG(1, 1, 0.25), std(0xffffff, { roughness: 0.6 }), withDoor.length * (shutters ? 3 : 1)) : null;
  let nd = 0;
  list.forEach((h, k) => {
    q.setFromAxisAngle(up, h.yaw || 0);
    m4.compose(p.set(h.x, h.y, h.z), q, s.set(h.w, h.h, h.d)); walls.setMatrixAt(k, m4); walls.setColorAt(k, col.setHex(h.wall));
    const rh = h.roofH ?? (gable ? h.w * 0.32 : 0.5);
    m4.compose(p.set(h.x, h.y + h.h, h.z), q, s.set(h.w * (gable ? 1.1 : 1.04), rh, h.d * (gable ? 1.06 : 1.04))); roofs.setMatrixAt(k, m4); roofs.setColorAt(k, col.setHex(h.roof));
    const fx = Math.sin(h.yaw || 0), fz = Math.cos(h.yaw || 0);          // local +z (front) in world space
    if (h.door != null && doors) {
      const off = (k % 3 - 1) * h.w * 0.22, rx = Math.cos(h.yaw || 0), rz = -Math.sin(h.yaw || 0);
      const gy = h.ground ?? h.y;
      m4.compose(p.set(h.x + fx * (h.d / 2 + 0.05) + rx * off, gy + doorH / 2, h.z + fz * (h.d / 2 + 0.05) + rz * off), q, s.set(doorW, doorH, 1)); doors.setMatrixAt(nd, m4); doors.setColorAt(nd++, col.setHex(h.door));
      if (shutters) for (const sx of [-1, 1]) {
        const wx = -off * 0.6 + sx * h.w * 0.28, wy = Math.min(gy + doorH + 1.4, h.y + h.h - 0.9);
        m4.compose(p.set(h.x + fx * (h.d / 2 + 0.05) + rx * wx, wy, h.z + fz * (h.d / 2 + 0.05) + rz * wx), q, s.set(0.9, 1.1, 1)); doors.setMatrixAt(nd, m4); doors.setColorAt(nd++, col.setHex(h.door));
      }
    }
    if (glows && Math.random() < 0.8) {
      const n = 1 + (Math.random() * 2 | 0);
      for (let j = 0; j < n; j++) {
        const a = rnd(-0.3, 0.3) * h.w, rx = Math.cos(h.yaw || 0), rz = -Math.sin(h.yaw || 0);
        glows.push({ x: h.x + fx * (h.d / 2 + 0.2) + rx * a, y: (h.ground ?? h.y) + rnd(1.6, Math.max(1.8, Math.min(h.h, 7) - 1)), z: h.z + fz * (h.d / 2 + 0.2) + rz * a, color: pick([0xffc870, 0xffd590, 0xffb860]), size: 1.1, mode: 0 });
      }
    }
  });
  walls.castShadow = true; walls.receiveShadow = true; roofs.castShadow = true;
  scene.add(walls, roofs);
  if (doors) { doors.count = nd; scene.add(doors); }
}

// Standard material whose instances sway in the wind (vertex shader, uses SKY_SHARED.uTime). Height-weighted,
// so bases stay put. wind: [x, z] direction; lean: a steady push downwind; amp: metres of sway at 1 m height.
function swayMat(color, { amp = 0.05, lean = 0.4, freq = 1.6, wind = [1, 0], key = '' } = {}) {
  const m = std(color, { flatShading: true, roughness: 0.95 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = SKY_SHARED.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 ip = vec3(0.0);
      #endif
      float hh = max(position.y, 0.0);
      float ph = ip.x * 0.045 + ip.z * 0.031;
      float gust = 0.6 + 0.4 * sin(uTime * 0.35 + ip.x * 0.004);
      float sw = (sin(uTime * ${freq.toFixed(3)} + ph) * 0.55 + sin(uTime * ${(freq * 2.7).toFixed(3)} + ph * 1.9) * 0.2 + ${lean.toFixed(3)} * gust) * hh * hh * ${amp.toFixed(4)};
      transformed.x += sw * ${wind[0].toFixed(3)}; transformed.z += sw * ${wind[1].toFixed(3)};`);
  };
  m.customProgramCacheKey = () => `sway-${key}-${amp}-${lean}-${freq}`;
  return m;
}

// A flag that ripples in the wind: a plane hung from x = 0 along +x, flapping in the vertex shader.
function windFlag(color, w = 6, h = 3.6, strength = 1) {
  const g = new THREE.PlaneGeometry(w, h, 16, 4).translate(w / 2, 0, 0);
  const m = std(color, { side: THREE.DoubleSide, roughness: 0.8 });
  const ph = Math.random() * 6.283;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = SKY_SHARED.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float u = position.x / ${w.toFixed(2)};
      transformed.z += (sin(position.x * 1.4 - uTime * ${(8 * strength).toFixed(2)} + ${ph.toFixed(2)}) * 0.32 + sin(position.x * 3.1 - uTime * 13.0 + position.y) * 0.08) * u * ${strength.toFixed(2)};
      transformed.y -= u * u * ${(0.5 / strength).toFixed(2)};`);
  };
  m.customProgramCacheKey = () => 'wind-flag-' + strength;
  return new THREE.Mesh(g, m);
}

// A soft round puff texture (mist, spray, lenticular cloud layers).
function puffTexture(stretch = 1) {
  const c = document.createElement('canvas'); c.width = 128; c.height = Math.round(128 / stretch);
  const g = c.getContext('2d');
  g.save(); g.scale(1, 1 / stretch);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 63);
  gr.addColorStop(0, 'rgba(255,255,255,.8)'); gr.addColorStop(0.5, 'rgba(255,255,255,.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Simple animal silhouettes (merged boxes, length along +x). kind: zebra | gnu | giraffe | elephant | guanaco.
function animalGeometry(kind) {
  if (kind === 'giraffe') return mergeParts([[boxG(2.2, 1.1, 0.9, 0, 3.0, 0)], [boxG(0.35, 3.2, 0.35, 0.9, 5.0, 0).rotateZ(-0.0)], [boxG(0.9, 0.45, 0.35, 1.25, 6.6, 0)],
    ...[[-0.8, -0.3], [-0.8, 0.3], [0.8, -0.3], [0.8, 0.3]].map(([x, z]) => [boxG(0.22, 2.5, 0.22, x, 1.25, z)])]);
  if (kind === 'elephant') return mergeParts([[boxG(3.6, 2.4, 2.0, 0, 2.6, 0)], [boxG(1.3, 1.5, 1.4, 2.2, 2.9, 0)], [boxG(0.4, 1.9, 0.4, 2.85, 1.7, 0)], [boxG(0.2, 1.3, 1.1, 1.75, 2.9, 1.0)], [boxG(0.2, 1.3, 1.1, 1.75, 2.9, -1.0)],
    ...[[-1.2, -0.6], [-1.2, 0.6], [1.2, -0.6], [1.2, 0.6]].map(([x, z]) => [boxG(0.6, 1.6, 0.6, x, 0.8, z)])]);
  if (kind === 'guanaco') return mergeParts([[boxG(1.5, 0.8, 0.6, 0, 1.4, 0)], [boxG(0.25, 1.0, 0.25, 0.75, 2.1, 0)], [boxG(0.45, 0.25, 0.22, 0.95, 2.6, 0)],
    ...[[-0.55, -0.2], [-0.55, 0.2], [0.55, -0.2], [0.55, 0.2]].map(([x, z]) => [boxG(0.15, 1.1, 0.15, x, 0.55, z)])]);
  const big = kind === 'gnu';   // zebra / wildebeest
  return mergeParts([[boxG(2.0, 1.0, 0.75, 0, 1.45, 0)], [boxG(0.5, 0.9, 0.4, 1.05, 1.85, 0).rotateZ(0)], [boxG(0.7, 0.4, 0.35, 1.45, big ? 1.75 : 2.1, 0)],
    ...[[-0.75, -0.25], [-0.75, 0.25], [0.75, -0.25], [0.75, 0.25]].map(([x, z]) => [boxG(0.17, 1.1, 0.17, x, 0.55, z)])]);
}

// Herds that graze and wander slowly. spots(): returns [x, z] for a herd centre; hAt(x, z) the ground height.
function buildHerds(scene, upd, { kinds, herds, perHerd, spot, hAt, tint }) {
  const all = [];
  for (const kind of kinds) {
    const list = [];
    for (let h = 0; h < herds[kind]; h++) {
      const [hx, hz] = spot(kind), dir = Math.random() * 6.283, n = Math.max(2, Math.round(perHerd[kind] * rnd(0.6, 1.3)));
      for (let k = 0; k < n; k++) list.push({ x: hx + rnd(-30, 30), z: hz + rnd(-30, 30), hx, hz, dir: dir + rnd(-0.5, 0.5), v: rnd(0.25, 0.7), graze: Math.random() * 10, s: rnd(0.85, 1.15) });
    }
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(animalGeometry(kind), std(tint[kind] ?? 0x3a3330, { roughness: 1, flatShading: true }), list.length);
    mesh.castShadow = false; scene.add(mesh);
    all.push({ mesh, list });
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const place = (dt) => {
    for (const { mesh, list } of all) {
      list.forEach((a, k) => {
        a.graze -= dt;
        if (a.graze < 0) {
          a.graze = rnd(4, 14); a.walking = Math.random() < 0.55; a.dir += rnd(-0.6, 0.6);
          if (Math.hypot(a.x - a.hx, a.z - a.hz) > 70) a.dir = Math.atan2(a.hz - a.z, a.hx - a.x) + rnd(-0.3, 0.3);   // stay near the herd's range
        }
        if (a.walking) { a.x += Math.cos(a.dir) * a.v * dt; a.z += Math.sin(a.dir) * a.v * dt; }
        q.setFromAxisAngle(up, -a.dir);
        m4.compose(p.set(a.x, Math.max(0, hAt(a.x, a.z)) - 0.1, a.z), q, s.setScalar(a.s)); mesh.setMatrixAt(k, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  place(0);
  let acc = 0;
  upd.push((dt) => { acc += dt; if (acc > 0.1) { place(acc); acc = 0; } });   // 10 Hz is plenty at this speed
}

// ---------------------------------------------------------------------------------------------------
// Fjord: cliffs and still water, waterfalls, red and ochre timber houses, boathouses, a white church,
// small boats on the water. The aurora is in sky.js (theme.aurora).
function fjord(scene, T, circuit, ctx, upd, lamps) {
  const F = buildFjordWalls(scene, ctx, { seg: detail().terrainSeg, seed: Math.round(T.L) & 0xfff });
  const hAt = F.mesh.heightAt, reserved = trackReserve(T, ctx), glows = [];
  // --- waterfalls down the north cliffs and the far wall ---
  const fallTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(6, 0, 52, 256);
    for (let i = 0; i < 420; i++) {
      const x = 4 + Math.random() * 56, y = Math.random() * 256, l = rnd(60, 200);
      const gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${rnd(0.25, 0.8)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x, y, rnd(1, 3), l); g.fillRect(x, y - 256, rnd(1, 3), l);
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const fallMat = new THREE.MeshLambertMaterial({ map: fallTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: 0xe6f0f6, emissive: 0x1c2c38 });
  const mistMat = new THREE.SpriteMaterial({ map: puffTexture(), transparent: true, opacity: 0.35, depthWrite: false, color: 0xdfe8ee });
  const fall = (x, z0, dir, topH, w) => {
    const pts = [];
    let started = false;
    for (let k = 0, z = z0; k < 300; k++, z += dir * 4) {
      const h = Math.max(hAt(x - w / 2, z), hAt(x, z), hAt(x + w / 2, z));
      if (!(h > -100)) break;
      if (!started && h > 1) started = true;
      if (started) pts.push([z, h]);
      if (h > topH) break;
    }
    if (pts.length < 8) return false;
    pts.reverse();                                        // top first
    const pos = [], uv = [], idx = [];
    let v = 0;
    pts.forEach(([z, h], k) => {
      const t = k / (pts.length - 1), hw = w * (0.35 + 0.65 * t) / 2, y = h + 2.5, zz = z - dir * 3;
      if (k > 0) v += Math.hypot(4, h - pts[k - 1][1]) / 150;
      pos.push(x - hw, y, zz, x + hw, y, zz); uv.push(0, v, 1, v);
      if (k > 0) { const b = k * 2; idx.push(b - 2, b - 1, b, b - 1, b + 1, b); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, fallMat); m.renderOrder = 3; scene.add(m);
    const [zb, hb] = pts[pts.length - 1];
    for (let j = 0; j < 3; j++) { const sp = new THREE.Sprite(mistMat); sp.scale.set(w * 3 + j * 10, w * 1.6 + j * 6, 1); sp.position.set(x + rnd(-6, 6), hb + 6 + j * 5, zb - dir * (6 + j * 4)); scene.add(sp); }
    return true;
  };
  const nFalls = byLvl([3, 5, 7]);
  for (let k = 0, made = 0; k < 40 && made < nFalls; k++) {
    const x = ctx.minX - 500 + Math.random() * (ctx.maxX - ctx.minX + 1000);
    if (fall(x, F.edgeZ(x) + 30, -1, rnd(280, 470), rnd(10, 22))) made++;
  }
  for (let k = 0, made = 0; k < 30 && made < Math.ceil(nFalls / 2); k++) {
    const x = ctx.cx + rnd(-1800, 1800);
    if (fall(x, F.shoreZ + 300, 1, rnd(300, 520), rnd(14, 26))) made++;
  }
  upd.push((dt) => { fallTex.offset.y += dt * 0.9; });

  // --- red and ochre timber houses on the shelf, boathouses at the water ---
  const walls = [0x9e2a22, 0xa8321f, 0xc8892a, 0xb67722, 0xf1ede4, 0x8c2a1f, 0xd2a24a], roofs = [0x2f3236, 0x3a3d40, 0x4d5a3a, 0x2a2c2e];
  const houses = [];
  const want = byLvl([28, 60, 95]);
  const okSpot = (x, z, r) => ctx.clearance(x, z) > ctx.WALL + r && !reserved(x, z) && hAt(x, z) < 1.5 && hAt(x + r, z) < 1.5 && hAt(x - r, z) < 1.5 && hAt(x, z - r) < 1.5 && z < F.shoreZ - r;
  // a few hamlets: a centre, then houses scattered round it
  const centres = [[ctx.minX - 180, ctx.maxZ - 60], [ctx.maxX + 160, ctx.maxZ - 40], [ctx.cx - 200, ctx.cz + 40], [ctx.cx + 250, ctx.minZ - 70], [ctx.minX - 120, ctx.minZ - 40]];
  for (let k = 0; k < want * 30 && houses.length < want; k++) {
    const [cx0, cz0] = centres[k % centres.length];
    const x = cx0 + rnd(-140, 140), z = cz0 + rnd(-90, 90);
    const w = rnd(7, 11), d = rnd(9, 14);
    if (!okSpot(x, z, Math.max(w, d) * 0.8 + 6)) continue;
    if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < Math.max(w, d) + 6)) continue;
    const h = rnd(4.5, 7.5);
    houses.push({ x, y: -0.3, z, w, h, d, yaw: rnd(-0.3, 0.3) + (Math.random() < 0.5 ? 0 : Math.PI / 2), wall: pick(walls), roof: pick(roofs), door: 0xf3efe6, roofH: w * 0.42 });
  }
  // boathouses along the water's edge, gable end to the water
  for (let x = ctx.minX - 400; x < ctx.maxX + 400; x += rnd(40, 120)) {
    const z = F.shoreZ - 9;
    if (ctx.clearance(x, z) < ctx.WALL + 12 || reserved(x, z) || hAt(x, z) > 1) continue;
    houses.push({ x, y: -0.3, z, w: 6, h: 4, d: 10, yaw: Math.PI / 2, wall: pick([0x9e2a22, 0x8c2a1f, 0xb3311f]), roof: 0x2f3236, roofH: 2.4 });
    if (houses.length > want + 24) break;
  }
  buildHouseSet(scene, houses, { gable: true, glows });
  // a white church with a steep roof and a pointed tower
  {
    let spot = null;
    for (let k = 0; k < 200 && !spot; k++) { const x = ctx.minX - 260 + rnd(-120, 120), z = ctx.cz + rnd(-150, 150); if (okSpot(x, z, 22)) spot = [x, z]; }
    if (spot) {
      const g = new THREE.Group(); g.position.set(spot[0], 0, spot[1]); scene.add(g);
      const white = std(0xf2efe8), dark = std(0x2b2e33);
      g.add(mesh(new THREE.BoxGeometry(18, 8, 10), white, 0, 4, 0));
      const r = new THREE.Mesh(gableGeometry(), dark); r.scale.set(10.8, 6, 18.6); r.rotation.y = Math.PI / 2; r.position.y = 8; g.add(r);
      g.add(mesh(new THREE.BoxGeometry(5, 14, 5), white, -10.5, 7, 0));
      g.add(mesh(new THREE.ConeGeometry(3.8, 12, 4).rotateY(Math.PI / 4), dark, -10.5, 20, 0));
      glows.push({ x: spot[0], y: 5, z: spot[1] + 5.2, color: 0xffd08a, size: 1.6, mode: 0 });
    }
  }
  // jetties and small boats on the still water
  const wood = std(0x5a4632), hullC = [0xf2f2f2, 0x2f5f8f, 0x9e2a22, 0x1f3f2f];
  for (let k = 0; k < byLvl([3, 6, 9]); k++) {
    const x = ctx.cx + rnd(-ctx.span * 0.6, ctx.span * 0.6);
    scene.add(mesh(new THREE.BoxGeometry(3, 0.4, 34), wood, x, 0.5, F.shoreZ + 15, false));
    const b = new THREE.Group(); b.position.set(x + 4, 0, F.shoreZ + 22 + rnd(0, 8)); b.rotation.y = rnd(-0.2, 0.2) + Math.PI / 2;
    b.add(mesh(new THREE.BoxGeometry(7, 1.2, 2.4), std(pick(hullC)), 0, 0.4, 0)); b.add(mesh(new THREE.BoxGeometry(2, 1.4, 1.8), std(0xe8e8e8), -0.8, 1.6, 0));
    scene.add(b);
  }
  const boats = [];
  for (let k = 0; k < byLvl([2, 4, 6]); k++) {
    const b = new THREE.Group();
    b.add(mesh(new THREE.BoxGeometry(10, 1.6, 3.2), std(pick(hullC)), 0, 0.5, 0)); b.add(mesh(new THREE.BoxGeometry(3.5, 2, 2.6), std(0xeeeeee), -1, 2.2, 0));
    b.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 9, 4), std(0x444444), 1.5, 5, 0));
    b.position.set(ctx.cx + rnd(-1500, 1500), 0, F.shoreZ + rnd(150, 700)); b.rotation.y = rnd(0, 6);
    scene.add(b); boats.push({ b, ph: Math.random() * 6, v: rnd(0.8, 2.5) });
    glows.push({ x: b.position.x, y: 4.5, z: b.position.z, color: 0xfff0c0, size: 1.2, mode: 0 });
  }
  upd.push((dt, t) => { for (const o of boats) { o.b.position.y = Math.sin(t * 0.6 + o.ph) * 0.12; } });
  // birch trees and boulders on the shelf
  const nB = byLvl([60, 160, 260]);
  const birch = new THREE.InstancedMesh(mergeParts([[boxG(0.35, 7, 0.35, 0, 3.5, 0), [0.9, 0.9, 0.86]], [new THREE.IcosahedronGeometry(2.6, 0).scale(1, 1.5, 1).translate(0, 8, 0), [0.42, 0.55, 0.22]]]),
    std(0xffffff, { vertexColors: true, flatShading: true }), nB);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), col = new THREE.Color();
  let nb = 0;
  for (let k = 0; k < nB * 20 && nb < nB; k++) {
    const x = ctx.cx + rnd(-ctx.span * 0.6, ctx.span * 0.6), z = ctx.cz + rnd(-ctx.span * 0.45, ctx.span * 0.45);
    if (ctx.clearance(x, z) < ctx.WALL + 8 || hAt(x, z) > 2 || z > F.shoreZ - 6 || reserved(x, z)) continue;
    q.setFromAxisAngle(p3.set(0, 1, 0), Math.random() * 6); const sc = rnd(0.7, 1.3);
    m4.compose(p3.set(x, 0, z), q, s3.set(sc, sc, sc)); birch.setMatrixAt(nb, m4);
    birch.setColorAt(nb, col.setRGB(rnd(0.8, 1.05), rnd(0.85, 1.05), rnd(0.7, 0.95)));   // greens to early yellow
    nb++;
  }
  birch.count = nb; scene.add(birch);
  if (glows.length) buildGlows(scene, glows, { grow: 0.004 });
}

// ---------------------------------------------------------------------------------------------------
// Patagonia: granite spires and a glacier across a turquoise lake, a ring of steppe mountains, wind-bent
// shrubs and tussock grass swaying in a strong west wind, flags streaming, lenticular clouds, an estancia
// and a few guanacos.
function patagonia(scene, T, circuit, ctx, upd, lamps) {
  const seg = detail().terrainSeg;
  const ring = buildBackdrop(scene, { kind: 'mountains', color: 0x8a7a58, snow: true, cx: ctx.cx, cz: ctx.cz, span: ctx.span, waterSide: circuit.waterSide || 'north', seed: Math.round(T.L) ^ 0x2c1, seg, trees: null });
  const lake = circuit.waterSide || 'north';
  const dirTo = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }[lake];
  const edge = { north: ctx.minZ, south: ctx.maxZ, east: ctx.maxX, west: ctx.minX }[lake];
  const across = 3300;
  const gx = lake === 'north' || lake === 'south' ? ctx.cx + 500 : edge + dirTo[0] * across;
  const gz = lake === 'north' || lake === 'south' ? edge + dirTo[1] * across : ctx.cz;
  buildGraniteSpires(scene, gx, gz, { seg, toward: [-dirTo[0], -dirTo[1]], seed: 41 });
  const hAt = (x, z) => { const h = ring ? ring.heightAt(x, z) : 0; return h > 0 ? h : 0; };
  const wind = [1, 0.15];                                  // a west wind, a little from the north-west
  const wl = Math.hypot(...wind); wind[0] /= wl; wind[1] /= wl;
  const reserved = trackReserve(T, ctx);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const lakeSide = (x, z) => (lake === 'north' ? z < ctx.minZ - ctx.WALL - 50 : lake === 'south' ? z > ctx.maxZ + ctx.WALL + 50 : lake === 'east' ? x > ctx.maxX + ctx.WALL + 50 : x < ctx.minX - ctx.WALL - 50);
  // --- wind-bent shrubs: low, lopsided cushions leaning downwind ---
  const nS = byLvl([350, 900, 1500]);
  const shrubGeo = new THREE.IcosahedronGeometry(1, 0); shrubGeo.scale(1.5, 0.6, 1.1); shrubGeo.translate(0.5, 0.45, 0);
  const shrubs = new THREE.InstancedMesh(shrubGeo, swayMat(0xffffff, { amp: 0.16, lean: 0.6, freq: 2.2, wind: [1, 0], key: 'shrub' }), nS);
  let n = 0;
  for (let k = 0; k < nS * 12 && n < nS; k++) {
    const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (ctx.WALL + rnd(3, 260) * Math.pow(Math.random(), 0.6));
    const x = T.px[i] + T.nx[i] * lat + rnd(-10, 10), z = T.pz[i] + T.nz[i] * lat + rnd(-10, 10);
    if (ctx.clearance(x, z) < ctx.WALL + 2.5 || lakeSide(x, z) || reserved(x, z, 25)) continue;
    const sc = rnd(0.6, 1.8);
    m4.compose(p3.set(x, 0, z), q.setFromAxisAngle(up, -Math.atan2(wind[1], wind[0])), s3.set(sc * rnd(0.9, 1.4), sc * rnd(0.6, 1), sc));   // local +x downwind
    shrubs.setMatrixAt(n, m4); shrubs.setColorAt(n, col.setHex(pick([0x5a6234, 0x6b6a3a, 0x4d5a30, 0x7a6e40, 0x8a5a3a])).offsetHSL(0, 0, rnd(-0.04, 0.04))); n++;
  }
  shrubs.count = n; scene.add(shrubs);
  // --- tussock grass: pale golden clumps bending in the wind ---
  const nG = byLvl([900, 2600, 5200]);
  const tuftGeo = new THREE.ConeGeometry(0.5, 1.1, 5, 1, true); tuftGeo.translate(0, 0.5, 0);
  const tufts = new THREE.InstancedMesh(tuftGeo, swayMat(0xffffff, { amp: 0.3, lean: 0.5, freq: 3.1, wind, key: 'tussock' }), nG);
  tufts.material.side = THREE.DoubleSide;
  n = 0;
  for (let k = 0; k < nG * 8 && n < nG; k++) {
    const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (ctx.WALL + rnd(1.2, 120));
    const x = T.px[i] + T.nx[i] * lat + rnd(-4, 4), z = T.pz[i] + T.nz[i] * lat + rnd(-4, 4);
    if (ctx.clearance(x, z) < ctx.WALL + 1 || lakeSide(x, z)) continue;
    const sc = rnd(0.6, 1.4);
    m4.compose(p3.set(x, -0.05, z), q.identity(), s3.set(sc, sc * rnd(0.8, 1.3), sc)); tufts.setMatrixAt(n, m4);
    tufts.setColorAt(n, col.setHex(pick([0xc9b77a, 0xb8a466, 0xd6c48a, 0xa89a5e]))); n++;
  }
  tufts.count = n; scene.add(tufts);
  // --- flags streaming along the start straight, and a windsock ---
  const flagCols = [0x2b5fa8, 0xf2f2f2, 0xf2b705, 0x2b5fa8, 0xd2462e, 0xf2f2f2, 0x2b5fa8];
  const yawW = -Math.atan2(wind[1], wind[0]);
  for (let k = 0; k < 7; k++) {
    const i = (Math.round((150 + k * 28) / T.ds) + T.n) % T.n, side = -1, lat = side * (ctx.WALL + 4);   // past the pit lane
    const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
    const pole = mesh(new THREE.CylinderGeometry(0.12, 0.16, 14, 6), std(0xc9ccd1, { metalness: 0.5, roughness: 0.4 }), x, 7, z);
    scene.add(pole);
    const f = windFlag(flagCols[k], 5.5, 3.2, 1.6); f.position.set(x, 12.2, z); f.rotation.y = yawW; scene.add(f);
  }
  {
    const i = (Math.round(380 / T.ds)) % T.n, lat = -(ctx.WALL + 6);
    const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
    scene.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 8, 5), std(0x999999), x, 4, z));
    const sockCv = document.createElement('canvas'); sockCv.width = 64; sockCv.height = 8;
    const sg = sockCv.getContext('2d'); for (let k = 0; k < 5; k++) { sg.fillStyle = k % 2 ? '#f4f4f4' : '#ff6a13'; sg.fillRect(k * 13, 0, 13, 8); }
    const st = new THREE.CanvasTexture(sockCv); st.colorSpace = THREE.SRGBColorSpace;
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.55, 3.2, 10, 1, true).rotateZ(Math.PI / 2).translate(1.6, 0, 0), std(0xffffff, { map: st, side: THREE.DoubleSide }));
    sock.position.set(x, 7.6, z); sock.rotation.y = yawW; scene.add(sock);
    upd.push((dt, t) => { sock.rotation.z = -0.05 + Math.sin(t * 3.1) * 0.04; sock.rotation.y = yawW + Math.sin(t * 1.3) * 0.12; });
  }
  // --- lenticular clouds standing over the peaks: stacked smooth lenses ---
  const lensTex = puffTexture(3.2);
  const lensMat = new THREE.SpriteMaterial({ map: lensTex, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
  const lens = new THREE.Group(); scene.add(lens);
  for (let c = 0; c < 4; c++) {
    const lx = gx + rnd(-2400, 2400), lz = gz + rnd(-600, 900), ly = rnd(2100, 2700), w = rnd(1300, 2400);
    for (let k = 0; k < 4; k++) { const sp = new THREE.Sprite(lensMat); sp.scale.set(w * (1 - k * 0.14), w * 0.16, 1); sp.position.set(lx + rnd(-40, 40), ly + k * 70, lz); lens.add(sp); }
  }
  const cDay = new THREE.Color(0xffffff), cSun = new THREE.Color(0xffc8a8), cNight = new THREE.Color(0x323a52);
  upd.push((dt, t, night) => { lensMat.color.copy(cDay).lerp(cNight, night || 0); lensMat.opacity = 0.85 * (1 - 0.6 * SKY_SHARED.uOvercast.value); });
  void cSun;
  // --- an estancia near the start: white walls, red tin roofs, a wind pump ---
  {
    const houses = [];
    for (let k = 0, tries = 0; k < 7 && tries < 400; tries++) {
      const i = (T.n - Math.round(rnd(250, 600) / T.ds)) % T.n, lat = (ctx.WALL + rnd(45, 120)) * (lake === 'north' ? 1 : -1);
      const x = T.px[i] + T.nx[i] * lat + rnd(-20, 20), z = T.pz[i] + T.nz[i] * lat + rnd(-20, 20);
      if (ctx.clearance(x, z) < ctx.WALL + 25 || lakeSide(x, z) || reserved(x, z)) continue;
      if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < 22)) continue;
      houses.push({ x, y: -0.3, z, w: rnd(8, 12), h: rnd(3.5, 5), d: rnd(12, 20), yaw: -T.ang[i] + rnd(-0.1, 0.1), wall: pick([0xf2efe8, 0xe9e2d2]), roof: pick([0xb5371f, 0xa8321f, 0x8a8f96]), roofH: 2.2 });
      k++;
    }
    const glows = [];
    buildHouseSet(scene, houses, { gable: true, glows });
    if (houses.length) {
      const h0 = houses[0], wx = h0.x + 18, wz = h0.z + 10;
      const steel = std(0x9aa0a6, { metalness: 0.5, roughness: 0.5 });
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const leg = mesh(new THREE.CylinderGeometry(0.08, 0.1, 12, 4), steel, wx + a * 1.1, 6, wz + b * 1.1); leg.rotation.set(b * 0.08, 0, -a * 0.08); scene.add(leg); }
      const rotor = new THREE.Group(); rotor.position.set(wx, 12.2, wz); rotor.rotation.y = yawW + Math.PI / 2; scene.add(rotor);
      for (let k = 0; k < 12; k++) { const bl = mesh(new THREE.BoxGeometry(0.06, 1.8, 0.5), steel, 0, 0, 0); bl.position.set(0, Math.cos(k / 12 * 6.283) * 1.2, Math.sin(k / 12 * 6.283) * 1.2); bl.rotation.x = -k / 12 * 6.283; rotor.add(bl); }
      upd.push((dt) => { rotor.rotation.x += dt * 4.5; });
      if (glows.length) buildGlows(scene, glows, { grow: 0.004 });
    }
  }
  // --- guanacos grazing on the steppe ---
  buildHerds(scene, upd, {
    kinds: ['guanaco'], herds: { guanaco: byLvl([2, 4, 6]) }, perHerd: { guanaco: 7 }, tint: { guanaco: 0xb07a46 }, hAt,
    spot: () => { for (let k = 0; k < 200; k++) { const a = Math.random() * 6.283, r = ctx.span * 0.5 + rnd(80, 600); const x = ctx.cx + Math.cos(a) * r, z = ctx.cz + Math.sin(a) * r; if (ctx.clearance(x, z) > ctx.WALL + 120 && !lakeSide(x, z)) return [x, z]; } return [ctx.cx, ctx.cz + ctx.span]; },
  });
}

// ---------------------------------------------------------------------------------------------------
// Savanna: golden plain to the horizon, a lone snow-capped volcano, flat-topped acacias, termite mounds, red
// earth along the run-off, herds of zebra, wildebeest, giraffe and elephant drifting across the plain, and a
// hot-air balloon or two at golden hour.
function savanna(scene, T, circuit, ctx, upd, lamps) {
  const seg = detail().terrainSeg;
  const P = buildSavannaPlain(scene, ctx, { seg, seed: Math.round(T.L) & 0xfff });
  // the volcano stands to the north-east, beyond the end of the main straight
  const a0 = Math.atan2(T.tz[0], T.tx[0]) - 0.75;
  const vd = 5200, vx = ctx.cx + Math.cos(a0) * vd, vz = ctx.cz + Math.sin(a0) * vd;
  buildVolcano(scene, vx, vz, 1750, 2700, { seg });
  // a cap of cloud lying just under the summit
  {
    const mat = new THREE.SpriteMaterial({ map: puffTexture(3), transparent: true, opacity: 0.55, depthWrite: false, fog: false });
    const cDay = new THREE.Color(0xffffff), cGold = new THREE.Color(0xffd2a0), cNight = new THREE.Color(0x3a3f55);
    for (let k = 0; k < 6; k++) { const sp = new THREE.Sprite(mat); sp.scale.set(rnd(900, 1500), rnd(110, 170), 1); sp.position.set(vx + rnd(-900, 900), 1150 + rnd(-60, 60), vz + rnd(-900, 900)); scene.add(sp); }
    upd.push((dt, t, night) => { mat.color.copy(cDay).lerp(cGold, 0.5).lerp(cNight, night || 0); });
  }
  const hAt = (x, z) => { const h = P.mesh.heightAt(x, z); return h > 0 ? h : 0; };
  const reserved = trackReserve(T, ctx);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  // --- red earth along the run-off (under the verge, gravel and kerbs) and worn patches beyond ---
  {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d'), img = g.createImageData(64, 256);
    for (let y = 0; y < 256; y++) for (let u = 0; u < 64; u++) {
      const o = (y * 64 + u) * 4, v = 0.82 + Math.random() * 0.3, e = u / 63;
      img.data[o] = 168 * v; img.data[o + 1] = 82 * v; img.data[o + 2] = 46 * v;
      img.data[o + 3] = 255 * Math.min(1, Math.max(0, (1 - Math.pow(e, 3)) * 1.3 - Math.random() * 0.35 * e));
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c); tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    const pos = [], uv = [], idx = [];
    for (const o of [-1, 1]) {
      const base0 = pos.length / 3;
      for (let i = 0; i <= T.n; i++) {
        const k = i % T.n, a = T.hw + 0.5, b = ctx.WALL + 7 + 3 * Math.sin(T.s[k] * 0.03);
        pos.push(T.px[k] + T.nx[k] * o * a, -0.035, T.pz[k] + T.nz[k] * o * a, T.px[k] + T.nx[k] * o * b, -0.035, T.pz[k] + T.nz[k] * o * b);
        const v = (i === T.n ? T.L : T.s[k]) / 20; uv.push(0, v, 1, v);
        if (i > 0) { const bb = base0 + i * 2; idx.push(bb - 2, bb - 1, bb, bb - 1, bb + 1, bb); }
      }
    }
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g2.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g2.setIndex(idx); g2.computeVertexNormals();
    // both windings face up: flip the normals where they came out pointing down
    const nr = g2.attributes.normal; for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);
    const earth = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 5, polygonOffsetUnits: 5 }));
    earth.receiveShadow = true; earth.renderOrder = -0.5; scene.add(earth);
  }
  // --- flat-topped acacias out on the plain (the theme's trees fill in near the circuit) ---
  const nA = byLvl([180, 520, 1000]);
  const acaciaGeo = mergeParts([
    [new THREE.CylinderGeometry(0.22, 0.35, 5, 5).translate(0, 2.5, 0), [0.32, 0.25, 0.18]],
    [new THREE.CylinderGeometry(0.15, 0.2, 2.6, 4).rotateZ(0.6).translate(0.75, 5.6, 0), [0.32, 0.25, 0.18]],
    [new THREE.CylinderGeometry(0.15, 0.2, 2.6, 4).rotateZ(-0.6).translate(-0.75, 5.6, 0), [0.32, 0.25, 0.18]],
    [new THREE.CylinderGeometry(5.2, 4.2, 1.1, 9).translate(0, 7.1, 0), [0.38, 0.44, 0.19]],
    [new THREE.CylinderGeometry(3.2, 3.6, 0.8, 8).translate(1.2, 7.8, 0.6), [0.42, 0.48, 0.21]],
  ]);
  const acacias = new THREE.InstancedMesh(acaciaGeo, std(0xffffff, { vertexColors: true, flatShading: true, roughness: 0.95 }), nA);
  let n = 0;
  for (let k = 0; k < nA * 10 && n < nA; k++) {
    const a = Math.random() * 6.283, r = ctx.span * 0.5 + 120 + Math.pow(Math.random(), 1.4) * 3600;
    const x = ctx.cx + Math.cos(a) * r, z = ctx.cz + Math.sin(a) * r;
    if (ctx.clearance(x, z) < ctx.WALL + 30) continue;
    const sc = rnd(0.7, 1.5) * (1 + Math.min(1, r / 3000) * 0.6);
    q.setFromAxisAngle(up, Math.random() * 6.283);
    m4.compose(p3.set(x, hAt(x, z) - 0.2, z), q, s3.set(sc, sc * rnd(0.8, 1.1), sc)); acacias.setMatrixAt(n, m4);
    acacias.setColorAt(n, col.setScalar(rnd(0.8, 1.1))); n++;
  }
  acacias.count = n; scene.add(acacias);
  // --- termite mounds: knobbly red-earth towers ---
  const nM = byLvl([30, 80, 140]);
  const moundGeo = mergeParts([[new THREE.ConeGeometry(1.4, 3.6, 7).translate(0, 1.8, 0)], [new THREE.ConeGeometry(0.6, 2.4, 6).translate(0.5, 2.6, 0.3)], [new THREE.ConeGeometry(0.5, 1.8, 6).translate(-0.6, 2.2, -0.2)]]);
  const mounds = new THREE.InstancedMesh(moundGeo, std(0xffffff, { flatShading: true, roughness: 1 }), nM);
  n = 0;
  for (let k = 0; k < nM * 20 && n < nM; k++) {
    const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (ctx.WALL + rnd(6, 220));
    const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
    if (ctx.clearance(x, z) < ctx.WALL + 5 || reserved(x, z, 20)) continue;
    const sc = rnd(0.6, 1.6);
    m4.compose(p3.set(x, hAt(x, z) - 0.2, z), q.setFromAxisAngle(up, Math.random() * 6), s3.set(sc, sc * rnd(0.9, 1.5), sc)); mounds.setMatrixAt(n, m4);
    mounds.setColorAt(n, col.setHex(pick([0xa65a34, 0x9a5230, 0xb5683e]))); n++;
  }
  mounds.count = n; mounds.castShadow = true; scene.add(mounds);
  // --- tall golden grass swaying gently ---
  const nG = byLvl([800, 2400, 4800]);
  const grassGeo = new THREE.ConeGeometry(0.45, 1.3, 4, 1, true); grassGeo.translate(0, 0.6, 0);
  const grass = new THREE.InstancedMesh(grassGeo, swayMat(0xffffff, { amp: 0.12, lean: 0.15, freq: 1.4, wind: [0.8, 0.6], key: 'savanna-grass' }), nG);
  grass.material.side = THREE.DoubleSide;
  n = 0;
  for (let k = 0; k < nG * 8 && n < nG; k++) {
    const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (ctx.WALL + rnd(1.5, 90));
    const x = T.px[i] + T.nx[i] * lat + rnd(-4, 4), z = T.pz[i] + T.nz[i] * lat + rnd(-4, 4);
    if (ctx.clearance(x, z) < ctx.WALL + 1.2) continue;
    const sc = rnd(0.7, 1.5);
    m4.compose(p3.set(x, -0.05, z), q.identity(), s3.set(sc, sc * rnd(0.8, 1.4), sc)); grass.setMatrixAt(n, m4);
    grass.setColorAt(n, col.setHex(pick([0xd9bf74, 0xc9a85a, 0xe3cd8a, 0xb89a50]))); n++;
  }
  grass.count = n; scene.add(grass);
  // --- herds drifting across the plain ---
  buildHerds(scene, upd, {
    kinds: ['zebra', 'gnu', 'giraffe', 'elephant'],
    herds: { zebra: byLvl([2, 3, 5]), gnu: byLvl([2, 4, 6]), giraffe: byLvl([1, 3, 4]), elephant: byLvl([1, 2, 3]) },
    perHerd: { zebra: 9, gnu: 14, giraffe: 4, elephant: 6 },
    tint: { zebra: 0x5a5856, gnu: 0x2e2a28, giraffe: 0xa8743a, elephant: 0x5e5a56 }, hAt,
    spot: () => { for (let k = 0; k < 300; k++) { const a = Math.random() * 6.283, r = ctx.span * 0.5 + rnd(150, 1400); const x = ctx.cx + Math.cos(a) * r, z = ctx.cz + Math.sin(a) * r; if (ctx.clearance(x, z) > ctx.WALL + 140) return [x, z]; } return [ctx.cx + ctx.span, ctx.cz]; },
  });
  // --- a hot-air balloon or two drifting at golden hour (not on Low) ---
  if (LVL() > 0) {
    const balloons = [];
    for (let k = 0; k < 2; k++) {
      const g = new THREE.Group();
      const env = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12).scale(1, 1.2, 1), std(0xffffff, { roughness: 0.7 }));
      const stripes = document.createElement('canvas'); stripes.width = 128; stripes.height = 4;
      const sg = stripes.getContext('2d'); const cols = k ? ['#e63946', '#f4a261', '#ffd166'] : ['#2a9d8f', '#f4f1de', '#e76f51'];
      for (let j = 0; j < 12; j++) { sg.fillStyle = cols[j % 3]; sg.fillRect(j * 128 / 12, 0, 128 / 12 + 1, 4); }
      const st = new THREE.CanvasTexture(stripes); st.colorSpace = THREE.SRGBColorSpace; env.material.map = st;
      g.add(env); g.add(mesh(new THREE.BoxGeometry(2.2, 1.6, 2.2), std(0x7a5532), 0, -15, 0, false));
      g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 5, 3), std(0x333333), 0, -12, 0, false));
      const a = a0 + 1.6 + k * 0.7, r = ctx.span * 0.5 + 500 + k * 400;
      g.position.set(ctx.cx + Math.cos(a) * r, 170 + k * 60, ctx.cz + Math.sin(a) * r); scene.add(g);
      balloons.push({ g, ph: k * 3 });
    }
    upd.push((dt, t) => { for (const b of balloons) { b.g.position.x += dt * 1.2; b.g.position.y += Math.sin(t * 0.2 + b.ph) * dt * 0.6; } });
  }
}

// ---------------------------------------------------------------------------------------------------
// Aegean hill town: whitewashed cubic houses with blue doors and shutters lining the streets and stacked up
// the hill, churches with blue domes, windmills on the ridge, a covered section where the road runs under the
// old town, a harbour with a breakwater and lighthouse, moored boats, cypresses and bougainvillea.
function medIsland(scene, T, circuit, ctx, upd, lamps) {
  const H = buildAegeanHill(scene, ctx, { seg: detail().terrainSeg, seed: Math.round(T.L) & 0xfff });
  const hAt = (x, z) => { const h = H.mesh.heightAt(x, z); return h > 0 ? h : 0; };
  const reserved = trackReserve(T, ctx), glows = [];
  const blues = [0x1f5fb4, 0x2a6fc9, 0x1a4f9a, 0x2f86c8], whites = [0xf7f5f0, 0xf4f1ea, 0xfbfaf6, 0xefeae0];
  const accents = [0xe9d6a8, 0xf0c9b4, 0xd9e6ef];
  const houses = [];
  const shoreZ = H.shoreZ, waterSide = circuit.waterSide || 'south';
  const seaFront = (x, z) => waterSide === 'south' && z > ctx.maxZ - 4;
  // --- the covered section: the longest straight away from the start runs under the old town ---
  let tun = null;
  {
    let best = null, run = 0;
    for (let i = 0; i < T.n * 2; i++) {
      const k = i % T.n;
      if (Math.abs(T.curvS[k]) < 0.0015) run++; else { if (run > 0) { const k1 = (k - 1 + T.n) % T.n, k0 = (k1 - run + 1 + T.n) % T.n; const sMid = T.s[(k0 + Math.floor(run / 2)) % T.n]; if ((!best || run > best.run) && Math.min(sMid, T.L - sMid) > 450) best = { k0, run }; } run = 0; }
      if (i >= T.n && run === 0) break;
    }
    if (best) {
      const len = Math.min(150, best.run * T.ds * 0.45), kMid = (best.k0 + Math.floor(best.run / 2)) % T.n, half = Math.round(len / 2 / T.ds);
      tun = { k0: (kMid - half + T.n) % T.n, k1: (kMid + half) % T.n, kMid, half };
    }
  }
  const inTunnel = (x, z, pad = 6) => {
    if (!tun) return false;
    const loc = locate(T, x, z); let d = Math.abs(loc.i - tun.kMid); d = Math.min(d, T.n - d);
    return d <= tun.half + pad / T.ds && Math.abs(loc.lat) < ctx.WALL + 14;
  };
  if (tun) {
    const stone = std(0xd8cfbf, { roughness: 0.95 }), stoneDark = std(0xb9ae9a, { roughness: 1 });
    const roofY = 7.4, inner = ctx.WALL + 0.7, outer = ctx.WALL + 3.2;
    const pos = [], idx = [];
    const ks = []; for (let j = -tun.half; j <= tun.half; j++) ks.push((tun.kMid + j + T.n) % T.n);
    // a vaulted ceiling (half-ellipse cross-section) and the side walls, as one strip
    const prof = [];
    for (let a = 0; a <= 10; a++) { const th = Math.PI * a / 10; prof.push([-Math.cos(th) * inner, 5.2 + Math.sin(th) * (roofY - 5.2)]); }
    const cols = prof.length + 2;
    ks.forEach((k, j) => {
      const pr = [[-inner, 0], ...prof, [inner, 0]];
      for (const [l, y] of pr) pos.push(T.px[k] + T.nx[k] * l, y, T.pz[k] + T.nz[k] * l);
      if (j > 0) { const b = j * cols, p0 = b - cols; for (let c = 0; c < cols - 1; c++) idx.push(p0 + c, b + c, p0 + c + 1, p0 + c + 1, b + c, b + c + 1); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const vault = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xcfc4b0, roughness: 1, side: THREE.DoubleSide }));
    vault.castShadow = true; vault.receiveShadow = true; scene.add(vault);
    // the mass of the old town above: thick blocks along the tunnel, then houses on top
    const step = Math.max(1, Math.round(10 / T.ds));
    for (let j = -tun.half; j <= tun.half; j += step) {
      const k = (tun.kMid + j + T.n) % T.n;
      const blk = mesh(new THREE.BoxGeometry(10.5, 3.2, outer * 2 + 2), stoneDark, T.px[k], roofY + 1.5, T.pz[k]);
      blk.rotation.y = -T.ang[k]; scene.add(blk);
      for (const o of [-1, 1]) { const wl = mesh(new THREE.BoxGeometry(10.5, roofY, outer - inner), stone, T.px[k] + T.nx[k] * o * (inner + outer) / 2, roofY / 2, T.pz[k] + T.nz[k] * o * (inner + outer) / 2); wl.rotation.y = -T.ang[k]; scene.add(wl); }
      if (Math.random() < 0.7) houses.push({ x: T.px[k] + rnd(-3, 3), y: roofY + 3.1, z: T.pz[k] + rnd(-3, 3), ground: roofY + 3.1, w: rnd(7, 10), h: rnd(4, 7), d: rnd(7, 11), yaw: -T.ang[k] + (Math.random() < 0.5 ? 0 : Math.PI), wall: pick(whites), roof: pick(whites), door: pick(blues) });
    }
    // portals: arched stone faces at both ends with a band of blue tiles
    for (const [k, dir] of [[tun.k0, -1], [tun.k1, 1]]) {
      const pg = new THREE.Group(); pg.position.set(T.px[k], 0, T.pz[k]); pg.rotation.y = -T.ang[k]; scene.add(pg);
      pg.add(mesh(new THREE.BoxGeometry(0.8, roofY + 4.6, 3.4), stone, 0, (roofY + 4.6) / 2, -(inner + 1.7)));
      pg.add(mesh(new THREE.BoxGeometry(0.8, roofY + 4.6, 3.4), stone, 0, (roofY + 4.6) / 2, inner + 1.7));
      pg.add(mesh(new THREE.BoxGeometry(0.8, 4.4, inner * 2 + 6.8), stone, 0, roofY + 2.4, 0));
      pg.add(mesh(new THREE.BoxGeometry(0.9, 0.7, inner * 2 + 6.8), std(0x1f5fb4), 0, roofY + 1.0, 0));
      void dir;
    }
    // lamps along the crown of the vault, always lit
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffd890, emissiveIntensity: 2.2 });
    for (let j = -tun.half + 2; j <= tun.half - 2; j += Math.max(1, Math.round(12 / T.ds))) {
      const k = (tun.kMid + j + T.n) % T.n;
      const l = mesh(new THREE.BoxGeometry(1.6, 0.18, 0.5), lampMat, T.px[k], roofY - 0.15, T.pz[k], false); l.rotation.y = -T.ang[k]; scene.add(l);
    }
  }
  // --- houses lining the streets, facing the track ---
  const want = byLvl([160, 360, 560]);
  const street = [];
  for (let k = 0; k < want * 6 && street.length < want; k++) {
    const i = Math.floor(Math.random() * T.n), o = Math.random() < 0.5 ? -1 : 1;
    const w = rnd(7, 12), d = rnd(7, 11), h = rnd(5, 11) * (Math.random() < 0.15 ? 1.4 : 1);
    const lat = o * (ctx.WALL + 2.5 + d / 2 + (Math.random() < 0.35 ? rnd(8, 30) : 0));
    const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
    if (ctx.clearance(x, z) < ctx.WALL + 2 + d / 2 || seaFront(x, z) || reserved(x, z, 40) || inTunnel(x, z) || z > shoreZ - 20) continue;
    if (street.some((s) => Math.abs(s.x - x) < (s.w + w) / 2 + 0.5 && Math.abs(s.z - z) < (s.d + d) / 2 + 0.5)) continue;
    const face = Math.atan2(-T.nx[i] * o, -T.nz[i] * o);                // local +z toward the track
    const gy = hAt(x, z);
    street.push({ x, y: Math.min(0, gy) - 0.2, ground: gy, z, w, h: h + Math.max(0, gy), d, yaw: face, wall: Math.random() < 0.12 ? pick(accents) : pick(whites), roof: pick(whites), door: pick(blues) });
  }
  houses.push(...street);
  // --- the town climbing the hill: villages of houses in tight terraces along the contours, stepped lanes
  // running straight up through them, densest near the shore and narrowing toward the top ---
  const wantHill = byLvl([200, 460, 760]);
  // [centre x, half-width at the foot, number of terrace rows]
  const towns = [[ctx.cx - ctx.span * 0.1, ctx.span * 0.24, 26], [ctx.cx + ctx.span * 0.33, ctx.span * 0.13, 15], [ctx.cx - ctx.span * 0.43, ctx.span * 0.07, 9]];
  const footH = hAt(ctx.cx, H.footZ - 2);
  // z (uphill of the foot) where the hill reaches height lv at x: bisection, the hill rises steadily northward
  const zAtLevel = (x, lv) => {
    let zn = H.footZ - 900, zs = H.footZ;
    if (hAt(x, zn) < lv) return null;
    for (let i = 0; i < 14; i++) { const zm = (zn + zs) / 2; if (hAt(x, zm) >= lv) zn = zm; else zs = zm; }
    return (zn + zs) / 2;
  };
  const footprint = (x, z, w, d) => {
    const c = [hAt(x - w / 2, z - d / 2), hAt(x + w / 2, z - d / 2), hAt(x - w / 2, z + d / 2), hAt(x + w / 2, z + d / 2), hAt(x, z)];
    return [Math.min(...c), Math.max(...c)];
  };
  const overlaps = (x, z, w, d, gy, pad = 0.3) => houses.some((s) => Math.abs(s.x - x) < (s.w + w) / 2 + pad && Math.abs(s.z - z) < (s.d + d) / 2 + pad && Math.abs(s.ground - gy) < 7);
  // churches first, so the houses pack around them: blue domes spread through the villages
  const churches = [];
  for (let c = 0, tries = 0; c < byLvl([3, 5, 7]) && tries < 400; tries++) {
    const tw = towns[c % towns.length], k = Math.floor(rnd(1, tw[2] * 0.8));
    const x = tw[0] + rnd(-0.6, 0.6) * tw[1] * (1 - k / tw[2]), z0 = zAtLevel(x, footH + 4 + k * 8);
    if (z0 == null) continue;
    const z = z0 - 6, [lo, hi] = footprint(x, z, 15, 11);
    if (hi - lo > 10 || ctx.clearance(x, z) < ctx.WALL + 20 || inTunnel(x, z) || churches.some((q) => Math.hypot(q.x - x, q.z - z) < 60)) continue;
    churches.push({ x, z, lo, hi });
    houses.push({ x, y: lo - 1, ground: lo, z, w: 15, h: 0.01, d: 11, yaw: 0, ghost: true });   // keeps houses off the plot
    c++;
  }
  const lanes = [];
  let nh = 0;
  for (const [tx, hw, rows] of towns) {
    const laneXs = [];
    for (let lx = tx - hw + rnd(15, 40); lx < tx + hw; lx += rnd(32, 55)) laneXs.push(lx);
    for (let k = 0; k < rows && nh < wantHill; k++) {
      const lv = footH + 4 + k * 8, half = hw * (1 - 0.75 * k / rows) * rnd(0.85, 1.05), fill = 0.97 - 0.4 * k / rows;
      let x = tx - half + rnd(0, 6);
      while (x < tx + half && nh < wantHill) {
        const w = rnd(6, 9.5), d = rnd(6, 8.5), cx = x + w / 2;
        x += w + (Math.random() < 0.2 ? rnd(0.5, 2) : 0.15);
        if (laneXs.some((l) => Math.abs(l - cx) < w / 2 + 2.2)) { x += 1; continue; }        // keep the stepped lanes open
        if (Math.random() > fill) continue;
        const z0 = zAtLevel(cx, lv);
        if (z0 == null) continue;
        const z = z0 - d / 2 - 0.5, [lo, hi] = footprint(cx, z, w, d);
        if (hi - lo > 10 || lo < 0.5 || ctx.clearance(cx, z) < ctx.WALL + 12 || inTunnel(cx, z)) continue;
        if (overlaps(cx, z, w, d, lo)) continue;
        const h = rnd(4, 6.5) + (Math.random() < 0.15 ? 3 : 0);
        houses.push({ x: cx, y: lo - 1.5, ground: lo, z, w, h: h + (hi - lo) + 1.5, d, yaw: rnd(-0.03, 0.03), wall: Math.random() < 0.1 ? pick(accents) : pick(whites), roof: pick(whites), door: pick(blues) });
        nh++;
      }
    }
    lanes.push(...laneXs.map((lx) => [lx, rows]));
  }
  const ghosts = houses.filter((h) => h.ghost);
  for (const g of ghosts) houses.splice(houses.indexOf(g), 1);
  buildHouseSet(scene, houses, { gable: false, glows, doorW: 1.2, doorH: 2.2, shutters: LVL() > 0 });
  // stepped lanes: whitewashed stone stairs straight up between the houses, each step set on the ground
  if (LVL() > 0) {
    const steps = [];
    for (const [lx, rows] of lanes) {
      const top = zAtLevel(lx, footH + 4 + rows * 8 * 0.85);
      if (top == null) continue;
      for (let z = H.footZ - 1; z > top; z -= 2.4) {
        const gy = hAt(lx, z);
        if (gy < 0.3 || ctx.clearance(lx, z) < ctx.WALL + 8) continue;
        steps.push([lx, gy, z]);
      }
    }
    const stair = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 1, 2.6), std(0xe9e3d6, { roughness: 1 }), Math.max(1, steps.length));
    const sm = new THREE.Matrix4();
    steps.forEach(([sx, sy, sz], i) => { sm.makeScale(1, 1.2, 1).setPosition(sx, sy - 0.6, sz); stair.setMatrixAt(i, sm); });
    stair.count = steps.length; stair.receiveShadow = true; scene.add(stair);
  }
  // --- churches with blue domes and little bell towers, on a plinth that reaches the ground on the downhill side ---
  const domeMat = std(0x1f5fb4, { roughness: 0.5 }), white = std(0xf7f5f0);
  for (const { x, z, lo, hi } of churches) {
    const g = new THREE.Group(); g.position.set(x, hi, z); scene.add(g);
    const plinth = hi - lo + 1.5;
    g.add(mesh(new THREE.BoxGeometry(15, plinth, 11), white, 0, -plinth / 2 + 0.2, 0));
    g.add(mesh(new THREE.BoxGeometry(14, 8, 10), white, 0, 4, 0));
    g.add(mesh(new THREE.CylinderGeometry(3.6, 3.6, 2, 16), white, 0, 9, 0));
    const dm = dome(3.8, domeMat); dm.position.y = 10; g.add(dm);
    g.add(mesh(new THREE.BoxGeometry(0.2, 1.8, 0.2), std(0xe8e0cc), 0, 14.6, 0));
    g.add(mesh(new THREE.BoxGeometry(1.2, 0.2, 0.2), std(0xe8e0cc), 0, 14.9, 0));
    g.add(mesh(new THREE.BoxGeometry(3.4, 5, 2.2), white, 5.8, 10.5, 0));
    g.add(mesh(new THREE.BoxGeometry(1.4, 2, 2.4), std(0x2a2a2a), 5.8, 11.5, 0, false));
  }
  // --- windmills along the ridge, sails turning ---
  const mills = [];
  for (let c = 0, tries = 0; c < byLvl([2, 4, 5]) && tries < 600; tries++) {
    const x = ctx.cx + rnd(-ctx.span * 0.6, ctx.span * 0.6), z = H.footZ - rnd(380, 720), gy = hAt(x, z);
    if (gy < 150 || mills.some((m) => Math.abs(m.x - x) < 70)) continue;
    const g = new THREE.Group(); g.position.set(x, gy - 1, z); scene.add(g);
    g.add(mesh(new THREE.CylinderGeometry(3.4, 4, 10, 14), white, 0, 5, 0));
    g.add(mesh(new THREE.ConeGeometry(3.8, 3.4, 14), std(0x8a6a3a), 0, 11.7, 0));
    const hub = new THREE.Group(); hub.position.set(0, 9.5, 4.2); g.add(hub);
    g.rotation.y = Math.atan2(ctx.cx - x, ctx.cz + 400 - z);
    for (let k = 0; k < 8; k++) {
      const arm = new THREE.Group(); arm.rotation.z = k / 8 * 6.283; hub.add(arm);
      arm.add(mesh(new THREE.BoxGeometry(0.15, 8, 0.15), std(0x5a4632), 0, 4, 0, false));
      const sail = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 6).translate(0.85, 4.6, 0), std(0xf4efe2, { side: THREE.DoubleSide })); arm.add(sail);
    }
    mills.push({ x, hub });
  }
  upd.push((dt) => { for (const m of mills) m.hub.rotation.z += dt * 0.9; });
  // --- harbour: a stone breakwater with a lighthouse, a quay and moored boats ---
  if (waterSide === 'south') {
    const blk = std(0xcfc6b2, { roughness: 1 }), bx = ctx.cx + ctx.span * 0.18, L1 = 320, L2 = 180;
    scene.add(mesh(new THREE.BoxGeometry(14, 3.2, L1), blk, bx, 0.6, shoreZ + L1 / 2 - 4));
    scene.add(mesh(new THREE.BoxGeometry(L2, 3.2, 14), blk, bx - L2 / 2 + 7, 0.6, shoreZ + L1 - 4));
    const lx = bx - L2 + 12, lz = shoreZ + L1 - 4;
    scene.add(mesh(new THREE.CylinderGeometry(3.6, 4.4, 4, 14), white, lx, 2, lz));
    for (let k = 0; k < 4; k++) scene.add(mesh(new THREE.CylinderGeometry(2.4 - k * 0.2, 2.6 - k * 0.2, 4.5, 14), white, lx, 6.2 + k * 4.5, lz));
    scene.add(mesh(new THREE.CylinderGeometry(1.8, 1.8, 2.6, 12), std(0x2a6f4a), lx, 25.6, lz));
    scene.add(mesh(new THREE.ConeGeometry(2.2, 1.8, 12), std(0x2a6f4a), lx, 27.8, lz));
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff6c8, emissive: 0xfff2a8, emissiveIntensity: 0.4 });
    scene.add(mesh(new THREE.SphereGeometry(1.3, 12, 8), lampMat, lx, 25.6, lz, false)); lamps.push(lampMat);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(12, 240, 16, 1, true), beamMat); beam.geometry.translate(0, -120, 0); beam.geometry.rotateZ(Math.PI / 2);
    const pivot = new THREE.Group(); pivot.position.set(lx, 25.6, lz); pivot.add(beam); scene.add(pivot);
    upd.push((dt, t, night) => { pivot.rotation.y = t * 0.7; beamMat.opacity = (night || 0) * 0.2; lampMat.emissiveIntensity = 0.4 + (night || 0) * 3; });
    // caiques along the quay and inside the breakwater
    const hulls = [0x1f5fb4, 0xf4f1ea, 0xd2462e, 0x2a9d8f, 0xf2b705];
    const boats = [];
    for (let k = 0; k < byLvl([8, 16, 24]); k++) {
      const g = new THREE.Group();
      g.add(mesh(new THREE.BoxGeometry(7, 1.3, 2.4), std(pick(hulls)), 0, 0.45, 0));
      g.add(mesh(new THREE.BoxGeometry(7.2, 0.25, 2.5), std(0xf4f1ea), 0, 1.15, 0));
      if (Math.random() < 0.5) g.add(mesh(new THREE.BoxGeometry(2.2, 1.3, 1.8), std(0xf4f1ea), -0.8, 1.9, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 4.5, 4), std(0x6a5038), 1.2, 3, 0, false));
      const inside = k % 3 !== 0;
      g.position.set(inside ? bx - rnd(20, L2 - 10) : ctx.cx + rnd(-ctx.span * 0.6, ctx.span * 0.6), 0, inside ? shoreZ + rnd(14, L1 - 30) : shoreZ + rnd(40, 600));
      g.rotation.y = inside ? Math.PI / 2 + rnd(-0.15, 0.15) : rnd(0, 6); scene.add(g); boats.push({ g, ph: Math.random() * 6 });
    }
    upd.push((dt, t) => { for (const b of boats) { b.g.position.y = Math.sin(t * 1.0 + b.ph) * 0.18; b.g.rotation.z = Math.sin(t * 0.8 + b.ph) * 0.04; } });
  }
  // --- cypresses: tall dark spires among the houses and on the hill ---
  const nC = byLvl([60, 160, 260]);
  const cyp = new THREE.InstancedMesh(mergeParts([[new THREE.CylinderGeometry(0.2, 0.3, 2, 5).translate(0, 1, 0), [0.35, 0.27, 0.2]], [new THREE.CylinderGeometry(0.15, 1.35, 1, 7).translate(0, 0.5, 0).scale(1, 11, 1).translate(0, 1.2, 0), [0.15, 0.23, 0.12]]]),
    std(0xffffff, { vertexColors: true, flatShading: true, roughness: 0.95 }), nC);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), col = new THREE.Color();
  let n = 0;
  for (let k = 0; k < nC * 20 && n < nC; k++) {
    const onHill = Math.random() < 0.6;
    const x = ctx.cx + rnd(-ctx.span * 0.6, ctx.span * 0.6), z = onHill ? H.footZ - rnd(5, 420) : ctx.cz + rnd(-ctx.span * 0.4, ctx.span * 0.4);
    const gy = hAt(x, z);
    if (ctx.clearance(x, z) < ctx.WALL + 4 || seaFront(x, z) || inTunnel(x, z) || reserved(x, z, 20) || z > shoreZ - 10) continue;
    if (houses.some((s) => Math.abs(s.x - x) < s.w / 2 + 1.5 && Math.abs(s.z - z) < s.d / 2 + 1.5)) continue;
    const sc = rnd(0.75, 1.35);
    m4.compose(p3.set(x, gy - 0.3, z), q.identity(), s3.set(sc, sc * rnd(0.9, 1.25), sc)); cyp.setMatrixAt(n, m4);
    cyp.setColorAt(n, col.setScalar(rnd(0.8, 1.15))); n++;
  }
  cyp.count = n; cyp.castShadow = LVL() > 0; scene.add(cyp);
  // --- bougainvillea spilling over some street-side walls ---
  if (LVL() > 0) {
    const nBg = byLvl([0, 240, 480]);
    const bg = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), std(0xffffff, { flatShading: true, roughness: 0.8 }), nBg);
    n = 0;
    for (const s of street) {
      if (n >= nBg) break;
      if (Math.random() > 0.35) continue;
      // a cascade hung from the roof line down the wall face: a wide clump at the parapet, smaller ones below
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw), a = rnd(-0.3, 0.3) * s.w;
      const top = s.y + s.h - 0.6, hex = pick([0xd6336c, 0xc2255c, 0xe64980, 0x9c36b5]);
      q.setFromAxisAngle(p3.set(0, 1, 0), s.yaw);
      for (let j = 0; j < 3 && n < nBg; j++) {
        const sw = rnd(1.8, 2.8) * (1 - j * 0.25), drop = j * rnd(1.3, 1.9);
        if (top - drop < s.ground + 1.2) break;
        m4.compose(p3.set(s.x + fx * (s.d / 2 + 0.35) + rx * (a + rnd(-0.6, 0.6)), top - drop, s.z + fz * (s.d / 2 + 0.35) + rz * (a + rnd(-0.6, 0.6))), q, s3.set(sw, rnd(1.0, 1.4), 0.55));
        bg.setMatrixAt(n, m4); bg.setColorAt(n, col.setHex(hex).multiplyScalar(rnd(0.85, 1.1))); n++;
      }
    }
    bg.count = n; scene.add(bg);
  }
  if (glows.length) buildGlows(scene, glows, { grow: 0.004 });
}
