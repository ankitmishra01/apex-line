// Local scenery for regional circuits. Original buildings in local styles, not copies of real landmarks.
//   south-asia: hill fort with towers and domed pavilions, a temple tower, lakeside ghats,
//               auto-rickshaws, festival bunting, marigold garlands and kites in the sky.
//   cape:       a flat-topped mountain with its cloud "tablecloth", painted terrace houses,
//               a lighthouse, penguins on the beach, protea bushes and fishing boats.
import * as THREE from '../vendor/three.module.js';
import { buildTableMountain, buildRockyHill } from './terrain.js';
import { SKY_SHARED } from './sky.js';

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
  let t = 0;
  return { update(dt, night) { t += dt; for (const f of upd) f(dt, t, night); } };
}
