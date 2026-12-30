// Builds the visible circuit: asphalt, kerbs, grass, barriers, start gantry, stands and trees.
import * as THREE from '../vendor/three.module.js';
import { TRACK_WIDTH, WALL, locate } from './track.js';

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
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

export function buildWorld(scene, T) {
  const hw = TRACK_WIDTH / 2;

  // Sky and light
  scene.background = new THREE.Color(0x8ec3ec);
  scene.fog = new THREE.Fog(0xb9d6ee, 350, 1500);
  scene.add(new THREE.HemisphereLight(0xdaeeff, 0x4a6b2f, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(120, 200, 80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 500;
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  // Grass
  const grassTex = canvasTex(256, 256, (c, w, h) => noise(c, w, h, '#3f7a2c', 70, 9000));
  grassTex.repeat.set(220, 220);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4400, 4400),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 6 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(100, -0.08, 300);
  ground.receiveShadow = true;
  scene.add(ground);

  // Asphalt with white edge lines
  const asphalt = canvasTex(256, 256, (c, w, h) => {
    noise(c, w, h, '#3a3c40', 60, 14000);
    c.fillStyle = '#e9e9e9';
    c.fillRect(0, 0, 9, h); c.fillRect(w - 9, 0, 9, h);
  });
  const road = new THREE.Mesh(ribbon(T, -hw, hw, 0.03, 14),
    new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
  road.receiveShadow = true;
  scene.add(road);

  // Kerbs on corners (red/white)
  const kerbTex = canvasTex(64, 64, (c, w, h) => {
    c.fillStyle = '#d8202a'; c.fillRect(0, 0, w, h / 2);
    c.fillStyle = '#f4f4f4'; c.fillRect(0, h / 2, w, h / 2);
  });
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.7 });
  const corner = (k) => Math.abs(T.curvS[k]) > 0.006;
  for (const [a, b] of [[-hw - 1.3, -hw], [hw, hw + 1.3]]) {
    const m = new THREE.Mesh(ribbon(T, a, b, 0.07, 4.5, corner), kerbMat);
    m.receiveShadow = true; scene.add(m);
  }

  // Barriers: blue/white panels with a darker tyre band
  const barrierTex = canvasTex(128, 64, (c, w, h) => {
    c.fillStyle = '#f2f4f7'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1f4fa3'; c.fillRect(0, 0, w / 2, h);
    c.fillStyle = '#1b1d22'; c.fillRect(0, h * 0.78, w, h * 0.22);
  });
  const barrierMat = new THREE.MeshStandardMaterial({ map: barrierTex, side: THREE.DoubleSide, roughness: 0.8 });
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(wall(T, s * WALL, 1.1, 8), barrierMat);
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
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

  // Grandstands along the start straight (outside the barrier, both sides)
  const crowd = canvasTex(256, 64, (c, w, h) => {
    c.fillStyle = '#5a6070'; c.fillRect(0, 0, w, h);
    const cols = ['#e8463c', '#f2c230', '#2f7de1', '#f4f4f4', '#33b36b', '#ff7a1a', '#9b59d0'];
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = cols[i % cols.length]; c.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
  });
  const standMat = new THREE.MeshStandardMaterial({ map: crowd, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.6 });
  for (const [s0, side] of [[-170, 1], [-70, 1], [40, 1], [-120, -1]]) {
    const i = (Math.round((((s0 % T.L) + T.L) % T.L) / T.ds)) % T.n;
    const stand = new THREE.Group();
    for (let r = 0; r < 5; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(80, 1.3, 2.4), standMat);
      step.position.set(0, 0.65 + r * 1.3, r * 2.4); step.castShadow = true; stand.add(step);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(82, 0.4, 14), roofMat);
    roof.position.set(0, 9.5, 4.8); roof.castShadow = true; stand.add(roof);
    const lat = side * (WALL + 5);
    stand.position.set(T.px[i] + T.nx[i] * lat, 0, T.pz[i] + T.nz[i] * lat);
    stand.rotation.y = -T.ang[i] + (side > 0 ? 0 : Math.PI);
    scene.add(stand);
  }

  // Trees, kept well clear of the circuit
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.5, 3, 6);
  const leafGeo = new THREE.ConeGeometry(3, 8, 7);
  const N = 520;
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a3d22 }), N);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x2f6b2a, roughness: 0.9 }), N);
  leaves.castShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3();
  let placed = 0, tries = 0;
  while (placed < N && tries < 20000) {
    tries++;
    const x = -700 + Math.random() * 1500, z = -350 + Math.random() * 1300;
    const loc = locate(T, x, z);
    const d = Math.hypot(x - T.px[loc.i], z - T.pz[loc.i]);
    if (d < WALL + 9) continue;
    const s = 0.7 + Math.random() * 0.8;
    sc3.set(s, s, s);
    m4.compose(p3.set(x, 1.5 * s, z), q, sc3); trunks.setMatrixAt(placed, m4);
    m4.compose(p3.set(x, (3 + 4) * s, z), q, sc3); leaves.setMatrixAt(placed, m4);
    placed++;
  }
  trunks.count = leaves.count = placed;
  scene.add(trunks, leaves);

  return { sun, lights };
}
