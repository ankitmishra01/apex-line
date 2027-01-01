// Trackside signs that make the next corner readable at speed, by day and by night:
//   distance boards (300 / 200 / 100 m) on the approach to every heavy braking zone, on the side the driver lines
//     up on (the outside of the corner);
//   chevron boards on the outside barrier of the slow corners, arrows pointing the way the road turns.
// Both are retroreflective: after dark their own colours glow a little (emissive = map, scaled by night), as real
// signs do in headlights and floodlights. One merged mesh per kind, one shared canvas atlas, so they cost two
// draw calls on every quality level.
import * as THREE from '../vendor/three.module.js';

function atlas() {
  // cells: 0..2 = 300, 200, 100 boards (128 x 192 each); 3 = chevron panel (256 x 128, lower right)
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#20232a'; x.fillRect(0, 0, 512, 256);
  ['300', '200', '100'].forEach((t, i) => {
    const x0 = i * 128;
    x.fillStyle = '#f4f4f0'; x.fillRect(x0 + 6, 6, 116, 180);
    x.fillStyle = '#d8202a'; x.fillRect(x0 + 6, 6, 116, 14); x.fillRect(x0 + 6, 172, 116, 14);
    x.fillStyle = '#111'; x.font = 'bold 50px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(t, x0 + 64, 96);
  });
  // chevron panel: yellow arrows on black, pointing to +u
  const cx0 = 0, cy0 = 192, CW = 512, CH = 64;
  x.fillStyle = '#121212'; x.fillRect(cx0, cy0, CW, CH);
  x.fillStyle = '#ffd21a';
  for (let a = 0; a < 3; a++) {
    const ax = cx0 + 60 + a * 150;
    x.beginPath(); x.moveTo(ax, cy0 + 6); x.lineTo(ax + 50, cy0 + 6); x.lineTo(ax + 100, cy0 + 32); x.lineTo(ax + 50, cy0 + 58);
    x.lineTo(ax, cy0 + 58); x.lineTo(ax + 50, cy0 + 32); x.closePath(); x.fill();
  }
  x.fillStyle = '#f4f4f0'; x.fillRect(cx0, cy0, CW, 3); x.fillRect(cx0, cy0 + CH - 3, CW, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
let ATLAS = null;

// ctx: { runs, barLat(o, k), wallH, lo, clearance(x, z), WALL, avoid(s, o) -> true where a sign must not go (pits) }
// Returns { mats: [material, ...] } whose emissiveIntensity the caller drives with night.
export function buildTrackside(scene, T, ctx) {
  const { runs, barLat, lo, clearance, WALL } = ctx;
  const n = T.n, m1 = 1 / T.ds, wrapK = (k) => ((k % n) + n) % n;
  if (!ATLAS) ATLAS = atlas();
  const mat = new THREE.MeshStandardMaterial({ map: ATLAS, emissive: 0xffffff, emissiveMap: ATLAS, emissiveIntensity: 0, roughness: 0.55, side: THREE.DoubleSide });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x6f757e, metalness: 0.5, roughness: 0.5 });
  const pos = [], uv = [], idx = [], legs = [];
  // a vertical panel centred at (x, z), spanning w along (ux, uz) and from y0 to y1, uv rectangle u0..u1, v0..v1
  const panel = (x, z, ux, uz, w, y0, y1, u0, v0, u1, v1) => {
    const b = pos.length / 3, h = w / 2;
    pos.push(x - ux * h, y0, z - uz * h, x + ux * h, y0, z + uz * h, x + ux * h, y1, z + uz * h, x - ux * h, y1, z - uz * h);
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const straight = (k0, k1) => { for (let k = k0; k <= k1; k++) if (Math.abs(T.curvS[wrapK(k)]) > 0.0045) return false; return true; };
  let boards = 0, chevrons = 0;
  for (const r of runs) {
    if (r.len * T.ds < 8) continue;
    // approach speed: the fastest point in the 330 m before the corner
    let vApp = 0;
    for (let j = 1; j < 330 * m1; j++) vApp = Math.max(vApp, T.vmax[wrapK(r.k0 - j)]);
    const o = r.out;
    // distance boards where the braking is heavy and the approach is straight
    if (vApp - r.minV > 14) {
      [300, 200, 100].forEach((d, i) => {
        const kc = wrapK(r.k0 - Math.round(d * m1));
        if (!straight(r.k0 - Math.round((d + 12) * m1), r.k0 - Math.round((d - 12) * m1))) return;
        if (T.vmax[kc] < r.minV + 8) return;                      // not in the braking zone any more
        if (ctx.avoid(T.s[kc], o)) return;
        const lat = barLat(o, kc) + o * 1.3;
        const x = T.px[kc] + T.nx[kc] * lat, z = T.pz[kc] + T.nz[kc] * lat;
        if (clearance(x, z) < WALL + 0.6) return;
        // faces the oncoming driver: spans across the track direction
        panel(x, z, T.nx[kc], T.nz[kc], 1.4, 1.2, 3.45, i / 4 + 0.006, 1 - 186 / 256, (i + 1) / 4 - 0.006, 1 - 6 / 256);
        for (const s of [-0.55, 0.55]) legs.push([x + T.nx[kc] * s - T.tx[kc] * 0.05, z + T.nz[kc] * s - T.tz[kc] * 0.05, 3.4]);
        boards++;
      });
    }
    // chevrons on the outside barrier through the slow corners
    if (r.minV < 33) {
      const count = lo ? 3 : 5, step = Math.max(6, Math.min(12, r.len * T.ds / count));
      const kStart = wrapK(r.k0 + Math.round(3 * m1));
      for (let c = 0; c < count; c++) {
        const k = wrapK(kStart + Math.round(c * step * m1));
        if (Math.abs(T.curvS[k]) < 0.004) continue;
        if (ctx.avoid(T.s[k], o)) continue;
        const kb = wrapK(k - Math.round(30 * m1));               // face the driver coming from ~30 m back
        const lat = barLat(o, k) + o * 1.6;                    // the inner end stays behind the barrier
        const x = T.px[k] + T.nx[k] * lat, z = T.pz[k] + T.nz[k] * lat;
        if (clearance(x, z) < WALL + 0.4) continue;
        // u grows with the driver's right (+n); arrows point to +u, so flip them for a left-hander
        const turnRight = -o > 0;                                // the road turns away from the outside
        const [u0, u1] = turnRight ? [0, 1] : [1, 0];
        panel(x, z, T.nx[kb], T.nz[kb], 2.6, 1.2, 2.1, u0, 0.004, u1, 64 / 256 - 0.004);
        for (const s of [-1.1, 1.1]) legs.push([x + T.nx[kb] * s + T.tx[kb] * 0.05, z + T.nz[kb] * s + T.tz[kb] * 0.05, 2.1]);
        chevrons++;
      }
    }
  }
  const out = { mats: [mat], boards, chevrons };
  if (!pos.length) return out;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = !lo; m.receiveShadow = true; m.name = 'trackside-signs';
  scene.add(m);
  if (legs.length) {
    const geo = new THREE.BoxGeometry(0.07, 1, 0.07); geo.translate(0, 0.5, 0);
    const inst = new THREE.InstancedMesh(geo, legMat, legs.length);
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    legs.forEach(([x, z, h], i) => inst.setMatrixAt(i, m4.compose(p.set(x, 0, z), q, s.set(1, h, 1))));
    inst.receiveShadow = true; scene.add(inst);
  }
  return out;
}

// Braking marks: dark rubber streaks laid down by locking tyres in the last part of every heavy braking zone,
// along the racing line, darkest just before turn-in. One transparent mesh, one small canvas; all quality levels.
let STREAKS = null;
function streakTex() {
  const W = 128, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
  const lanes = [];
  for (let i = 0; i < 26; i++) lanes.push([Math.random() < 0.5 ? 18 + Math.random() * 30 : 80 + Math.random() * 30, 1 + Math.random() * 3.5, Math.random(), 0.3 + Math.random() * 0.7]);
  for (let y = 0; y < H; y++) {
    const v = 1 - y / H;                                     // canvas top is v = 1 (the corner end)
    const along = Math.min(1, v / 0.8) ** 1.6 * Math.min(1, (1 - v) / 0.12);
    for (let u = 0; u < W; u++) {
      let a = 0;
      for (const [cx, w, start, k] of lanes) {
        if (v < start * 0.7) continue;
        const wob = cx + Math.sin(v * 9 + k * 20) * 1.5;
        a = Math.max(a, k * Math.exp(-(((u - wob) / w) ** 2)));
      }
      const o = (y * W + u) * 4;
      d[o] = d[o + 1] = d[o + 2] = 10; d[o + 3] = Math.min(255, a * along * 200 * (0.8 + Math.random() * 0.2));
    }
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
// zones from the same test as the distance boards: approach 14 m/s faster than the corner
export function buildBrakeMarks(scene, T, runs, hw) {
  const n = T.n, m1 = 1 / T.ds, wrapK = (k) => ((k % n) + n) % n;
  const pos = [], uv = [], idx = [];
  for (const r of runs) {
    if (r.len * T.ds < 8) continue;
    let vApp = 0;
    for (let j = 1; j < 330 * m1; j++) vApp = Math.max(vApp, T.vmax[wrapK(r.k0 - j)]);
    if (vApp - r.minV < 14) continue;
    // the braking zone ends at turn-in; marks cover its last ~60-110 m (longer for bigger stops)
    const len = Math.min(110, 30 + (vApp - r.minV) * 2.2), kEnd = wrapK(r.k0 + Math.round(6 * m1)), N = Math.round(len * m1);
    const hwL = 1.35, lim = hw - 0.4;
    let base = -1;
    for (let j = 0; j <= N; j++) {
      const k = wrapK(kEnd - N + j), c = Math.max(-lim + hwL, Math.min(lim - hwL, T.line[k]));
      const b = pos.length / 3;
      pos.push(T.px[k] + T.nx[k] * (c - hwL), 0.0325, T.pz[k] + T.nz[k] * (c - hwL), T.px[k] + T.nx[k] * (c + hwL), 0.0325, T.pz[k] + T.nz[k] * (c + hwL));
      uv.push(0, j / N, 1, j / N);
      if (base >= 0) idx.push(b - 2, b, b - 1, b - 1, b, b + 1);
      base = b;
    }
  }
  if (!pos.length) return null;
  if (!STREAKS) STREAKS = streakTex();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: STREAKS, transparent: true, depthWrite: false, roughness: 0.7, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 1; m.name = 'brake-marks';
  scene.add(m);
  return m;
}

// Resurfaced sections: a few stretches of newer, darker, finer asphalt laid over the old surface, across the
// full width or one lane, with crisp joins (real circuits are patched section by section). One transparent mesh.
export function buildResurfacing(scene, T, hw, { count = 5, avoidS = [] } = {}) {
  const n = T.n, m1 = 1 / T.ds, wrapK = (k) => ((k % n) + n) % n;
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = 'rgb(14,15,17)'; x.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 2600; i++) { const v = Math.random() < 0.5 ? 0 : 60; x.fillStyle = `rgba(${v},${v},${v},${0.05 + Math.random() * 0.1})`; x.fillRect(Math.random() * 64, Math.random() * 256, 1, 1); }
  x.fillStyle = 'rgba(6,6,7,0.9)'; x.fillRect(0, 0, 64, 2); x.fillRect(0, 254, 64, 2);   // the joins
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const pos = [], uv = [], idx = [];
  const rng = (() => { let s = (Math.round(T.L) * 2654435761) >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  for (let p = 0; p < count; p++) {
    const s0 = (p + 0.2 + rng() * 0.6) / count * T.L;
    if (avoidS.some((a) => Math.min(Math.abs(a - s0), T.L - Math.abs(a - s0)) < 90)) continue;   // clear of the grid and line
    const len = 30 + rng() * 70, k0 = wrapK(Math.round(s0 * m1)), N = Math.max(2, Math.round(len * m1));
    const lane = rng();
    const [a, b] = lane < 0.5 ? [-hw + 0.3, hw - 0.3] : lane < 0.75 ? [-hw + 0.3, 0.2] : [-0.2, hw - 0.3];
    let prev = -1;
    for (let j = 0; j <= N; j++) {
      const k = wrapK(k0 + j), v = j / N;
      const bi = pos.length / 3;
      pos.push(T.px[k] + T.nx[k] * a, 0.0315, T.pz[k] + T.nz[k] * a, T.px[k] + T.nx[k] * b, 0.0315, T.pz[k] + T.nz[k] * b);
      uv.push(0, v, 1, v);
      if (prev >= 0) idx.push(bi - 2, bi, bi - 1, bi - 1, bi, bi + 1);
      prev = bi;
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.32, depthWrite: false, roughness: 0.85, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 1; m.name = 'resurfacing';
  scene.add(m);
  return m;
}

// Footbridges over the track: a steel deck on two concrete towers with stairs, railings and a banner along each
// face (the circuit's name on one side, the game's on the other), mid-way along the longest straights away from the
// start. ctx: { WALL, clear(x, z, r) -> true where a tower footprint is free, avoid(s) -> true where none may go,
// name, colors: [bg, fg], max }. Three draw calls (concrete, steel, banner); castShadow on Medium/High.
export function buildBridges(scene, T, ctx) {
  const n = T.n, m1 = 1 / T.ds, wrapK = (k) => ((k % n) + n) % n;
  const { WALL, lo } = ctx;
  // straights: runs of near-zero curvature at least 160 m long, longest first
  const runs = [];
  let first = 0; while (first < n && Math.abs(T.curvS[first]) < 0.002) first++;
  let cur = null;
  for (let j = 0; j < n; j++) {
    const k = wrapK(first + j);
    if (Math.abs(T.curvS[k]) < 0.002) { if (!cur) { cur = { k0: k, len: 0 }; runs.push(cur); } cur.len++; } else cur = null;
  }
  const picks = [];
  for (const r of runs.filter((r) => r.len * T.ds > 160).sort((a, b) => b.len - a.len)) {
    if (picks.length >= (ctx.max ?? 2)) break;
    for (const fr of [0.55, 0.35, 0.75, 0.2, 0.9]) {                          // mid-straight if it can, else further along
      const k = wrapK(r.k0 + Math.round(r.len * fr));
      if (ctx.avoid(T.s[k])) continue;
      if (picks.some((p) => { const d = Math.abs(T.s[p] - T.s[k]); return Math.min(d, T.L - d) < 300; })) continue;
      const half = WALL + 2.2;
      let ok = true;
      // the towers and their stairs (up to 10 m along the track) must be clear of every other part of the circuit
      for (const o of [-1, 1]) for (const a of [-2, 4, 10]) {
        const kk = wrapK(k + Math.round(a * m1));
        if (!ctx.clear(T.px[kk] + T.nx[kk] * o * (half + 1.3), T.pz[kk] + T.nz[kk] * o * (half + 1.3))) ok = false;
      }
      if (ok) { picks.push(k); break; }
    }
  }
  if (!picks.length) return null;
  const bc = document.createElement('canvas'); bc.width = 1024; bc.height = 128;
  const x = bc.getContext('2d');
  const [bg, fg] = ctx.colors || ['#15171c', '#ffffff'];
  for (const [i, txt] of [[0, (ctx.name || '').toUpperCase()], [1, 'APEX LINE']]) {
    x.fillStyle = i ? '#111317' : bg; x.fillRect(0, i * 64, 1024, 64);
    x.fillStyle = i ? '#ffffff' : fg; x.font = 'bold 40px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(txt, 512, i * 64 + 33);
    x.fillRect(24, i * 64 + 28, 120, 8); x.fillRect(880, i * 64 + 28, 120, 8);
  }
  const bTex = new THREE.CanvasTexture(bc); bTex.colorSpace = THREE.SRGBColorSpace; bTex.anisotropy = 8;
  const concrete = [], steel = [], banner = { p: [], u: [], i: [] };
  const box = (list, w, h, d, px, py, pz, q) => list.push(new THREE.BoxGeometry(w, h, d).applyQuaternion(q).translate(px, py, pz));
  for (const k of picks) {
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -T.ang[k]);   // local x = along the track, z = across (+n)
    const cx = T.px[k], cz = T.pz[k], half = WALL + 2.2, span = 2 * half + 2, H = 6.6;
    const P = (a, b) => [cx + T.tx[k] * a + T.nx[k] * b, cz + T.tz[k] * a + T.nz[k] * b];
    for (const o of [-1, 1]) {
      const [tx, tz] = P(0, o * half); box(concrete, 2.6, H, 2.6, tx, H / 2, tz, yaw);                   // towers
      for (let st = 0; st < 16; st++) {                                                                     // a flight of stairs up the tower's side
        const [qx, qz] = P(1.55 + (15 - st) * 0.5, o * half); box(concrete, 0.5, 0.41 * (st + 1), 1.2, qx, 0.205 * (st + 1), qz, yaw);
      }
    }
    box(steel, 3.0, 0.55, span, cx, H + 0.28, cz, yaw);                                                       // deck
    for (const e of [-1, 1]) {
      const [rx, rz] = P(e * 1.45, 0); box(steel, 0.08, 0.08, span, rx, H + 1.55, rz, yaw);                  // hand rails
      for (let b = -span / 2; b <= span / 2; b += 1.5) { const [px, pz] = P(e * 1.45, b); box(steel, 0.06, 1.0, 0.06, px, H + 1.05, pz, yaw); }
      // banner panel on each face, below the rail: circuit name on the approach side (e = -1), the game's on the other
      const bi = banner.p.length / 3, v0 = e < 0 ? 0.5 : 0, v1 = e < 0 ? 1 : 0.5;
      const [ax, az] = P(e * 1.52, -span / 2), [bx, bz] = P(e * 1.52, span / 2);
      banner.p.push(ax, H - 0.35, az, bx, H - 0.35, bz, bx, H + 0.55, bz, ax, H - 0.35 + 0.9, az);
      const flip = e < 0;   // seen from the approach, +n (driver's right) must read left to right
      banner.u.push(flip ? 0 : 1, v0, flip ? 1 : 0, v0, flip ? 1 : 0, v1, flip ? 0 : 1, v1);
      banner.i.push(bi, bi + 1, bi + 2, bi, bi + 2, bi + 3);
    }
  }
  const merge = (list) => {
    const p = [], nn = [], idx = [];
    for (const g of list) {
      const b = p.length / 3, P = g.attributes.position, N = g.attributes.normal;
      for (let v = 0; v < P.count; v++) { p.push(P.getX(v), P.getY(v), P.getZ(v)); nn.push(N.getX(v), N.getY(v), N.getZ(v)); }
      for (let t = 0; t < g.index.count; t++) idx.push(b + g.index.getX(t));
      g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g.setIndex(idx);
    return g;
  };
  const meshes = [
    new THREE.Mesh(merge(concrete), new THREE.MeshStandardMaterial({ color: 0xb4b6b8, roughness: 0.9 })),
    new THREE.Mesh(merge(steel), new THREE.MeshStandardMaterial({ color: 0x5d646e, metalness: 0.6, roughness: 0.45 })),
  ];
  const bg2 = new THREE.BufferGeometry();
  bg2.setAttribute('position', new THREE.Float32BufferAttribute(banner.p, 3)); bg2.setAttribute('uv', new THREE.Float32BufferAttribute(banner.u, 2));
  bg2.setIndex(banner.i); bg2.computeVertexNormals();
  meshes.push(new THREE.Mesh(bg2, new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.6, side: THREE.DoubleSide })));
  for (const m of meshes) { m.castShadow = !lo; m.receiveShadow = true; m.name = 'footbridge'; m.userData.spots = picks.map((k) => [T.px[k], T.pz[k], k]); scene.add(m); }
  return { count: picks.length, at: picks.map((k) => T.s[k]) };
}

// Floodlit circuits: the light pools (lights.js) sit on the track in front of each tower, so the run-off on the
// outside of a corner (gravel, tyre walls: where a car goes when it gets a corner wrong) fell into the dark.
// Extra towers stand on the outside of every corner, at most every ~45 m along it, and each throws a pool
// across the run-off itself: a ground decal that brightens what is under it (light, not paint), lit at night.
// ctx: { runs, WALL, hw, barLat(o, k), clearance(x, z), towers: [{ x, z }] already standing }.
// Returns { spots: [{ x, z, i, side }] new tower positions, setNight(k) }.
export function buildCornerLights(scene, T, ctx) {
  const n = T.n, m1 = 1 / T.ds, wrapK = (k) => ((k % n) + n) % n;
  const { runs, WALL, hw, barLat, clearance } = ctx;
  const have = ctx.towers.map((t) => [t.x, t.z]);
  const spots = [], pools = [];
  for (const r of runs) {
    if (r.len * T.ds < 10) continue;
    const o = r.out, span = r.len + Math.round(24 * m1), step = Math.max(1, Math.round(Math.min(45, span * T.ds / 2) * m1));
    for (let j = -Math.round(12 * m1); j <= span - Math.round(12 * m1); j += step) {
      const k = wrapK(r.k0 + j);
      if (Math.abs(T.curvS[k]) < 0.003) continue;
      // the pool across the run-off, centred between the kerb and the barrier
      pools.push({ k, o });
      // a tower behind the barrier unless one already stands close by
      const lat = barLat(o, k) + o * 3.2, x = T.px[k] + T.nx[k] * lat, z = T.pz[k] + T.nz[k] * lat;
      if (clearance(x, z) < WALL + 1.5) continue;
      if (have.some(([hx, hz]) => (hx - x) ** 2 + (hz - z) ** 2 < 32 * 32)) continue;
      have.push([x, z]); spots.push({ x, z, i: k, side: o });
    }
  }
  const uK = { value: 0 };
  if (pools.length) {
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uK, uColor: { value: new THREE.Color(1.0, 0.92, 0.78).multiplyScalar(0.95) } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uK; varying vec2 vUv;
        void main() { vec2 p = vUv * 2.0 - 1.0; float f = pow(clamp(1.0 - dot(p, p), 0.0, 1.0), 1.4); gl_FragColor = vec4(uColor * f * uK, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, toneMapped: false, fog: false,
    });
    const inst = new THREE.InstancedMesh(g, mat, pools.length);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    pools.forEach(({ k, o }, i) => {
      const w = WALL - hw + 6, lat = o * (hw + (WALL - hw) * 0.55);
      Q.setFromAxisAngle(UP, -T.ang[k]);
      M.compose(P.set(T.px[k] + T.nx[k] * lat, 0.12, T.pz[k] + T.nz[k] * lat), Q, S.set(56, 1, w)); inst.setMatrixAt(i, M);
    });
    inst.renderOrder = 4; inst.visible = false; inst.name = 'corner-light-pools';
    scene.add(inst);
    return { spots, setNight: (k) => { uK.value = k; inst.visible = k > 0.02; } };
  }
  return { spots, setNight: () => {} };
}
