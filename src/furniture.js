// Trackside furniture, all generic and original: what a driver sees behind the barriers between the grandstands.
//   marshal posts: a small open cabin with a numbered roof board, a fire extinguisher and a flag bin behind the
//     barrier before each corner, with an LED flag panel on a post over the barrier facing the oncoming cars;
//   camera towers: scaffold towers with a platform, railing, a parasol and a TV camera at a few fast corners;
//   pit-wall stands: roofed desks with monitors on the pit-lane side of the pit wall;
//   a big screen beside the main grandstand.
// Everything merges into two meshes (one plain, one with a night glow) over one canvas atlas, so the furniture
// costs two draw calls at every quality level; Low gets fewer posts and no camera towers.
import * as THREE from '../vendor/three.module.js';

// atlas: 512 x 256. Row 0 (y 0..31): solid colour cells 32 px wide. Row 1 (y 32..95): post numbers 1..16 (64 x 64,
// first 8) ... Row 2 (y 96..159): numbers 9..16. Row 3 (y 160..255): the LED panel face (0..127), a monitor face
// (128..255) and the big screen (256..511).
const SOLID = { white: 0, orange: 1, concrete: 2, steel: 3, dark: 4, red: 5, black: 6, yellow: 7, canvas: 8, glass: 9, green: 10 };
const SOLID_COL = ['#eceef0', '#f08a24', '#a9aaa6', '#7b828b', '#2a2e35', '#c92a2a', '#111214', '#f2c200', '#dcdad2', '#22303e', '#2f9e44'];
function atlas(name) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 512, 256);
  SOLID_COL.forEach((col, i) => { x.fillStyle = col; x.fillRect(i * 32, 0, 32, 32); });
  // post numbers: white board, black digits, orange band
  for (let i = 0; i < 16; i++) {
    const x0 = (i % 8) * 64, y0 = 32 + Math.floor(i / 8) * 64;
    x.fillStyle = '#f4f4f2'; x.fillRect(x0 + 2, y0 + 2, 60, 60);
    x.fillStyle = '#f08a24'; x.fillRect(x0 + 2, y0 + 2, 60, 9);
    x.fillStyle = '#111'; x.font = 'bold 36px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(String(i + 1), x0 + 32, y0 + 38);
  }
  // LED flag panel: dark housing, a grid of unlit LEDs with a green frame lit (track clear)
  const py = 160;
  x.fillStyle = '#121416'; x.fillRect(0, py, 128, 96);
  for (let yy = 0; yy < 9; yy++) for (let xx = 0; xx < 13; xx++) {
    const edge = yy === 0 || yy === 8 || xx === 0 || xx === 12;
    x.fillStyle = edge ? '#3fe07a' : '#262a2e'; x.beginPath(); x.arc(10 + xx * 9, py + 12 + yy * 9, 3, 0, 6.283); x.fill();
  }
  // monitor: timing columns on a dark screen
  x.fillStyle = '#0b1420'; x.fillRect(128, py, 128, 96);
  for (let r = 0; r < 8; r++) {
    x.fillStyle = r % 2 ? '#13243a' : '#0f1d30'; x.fillRect(132, py + 6 + r * 11, 120, 10);
    x.fillStyle = '#8fd3ff'; x.fillRect(136, py + 9 + r * 11, 8, 4);
    x.fillStyle = '#d8e2ec'; x.fillRect(150, py + 9 + r * 11, 40 + ((r * 37) % 30), 4);
    x.fillStyle = r === 2 ? '#c77dff' : '#7ee081'; x.fillRect(222, py + 9 + r * 11, 24, 4);
  }
  // big screen: the game's name over a stylised track map and a three-colour band
  const sx = 256;
  const g = x.createLinearGradient(sx, py, sx + 256, py + 96); g.addColorStop(0, '#0d1b2a'); g.addColorStop(1, '#1b263b');
  x.fillStyle = g; x.fillRect(sx, py, 256, 96);
  x.fillStyle = '#e63946'; x.fillRect(sx, py + 84, 86, 12); x.fillStyle = '#f1faee'; x.fillRect(sx + 86, py + 84, 85, 12); x.fillStyle = '#1d3557'; x.fillRect(sx + 171, py + 84, 85, 12);
  x.fillStyle = '#ffffff'; x.font = 'bold 26px Arial, sans-serif'; x.textAlign = 'left'; x.textBaseline = 'middle';
  x.fillText('APEX LINE', sx + 12, py + 24);
  x.font = 'bold 13px Arial, sans-serif'; x.fillStyle = '#a8dadc';
  let label = (name || '').toUpperCase(); while (x.measureText(label).width > 130 && label.length > 4) label = label.slice(0, -1);
  x.fillText(label, sx + 12, py + 50);
  x.strokeStyle = '#ffd166'; x.lineWidth = 3; x.beginPath();
  for (let a = 0; a <= 6.3; a += 0.3) { const rr = 26 + 8 * Math.sin(a * 3) + 4 * Math.cos(a * 5); x.lineTo(sx + 200 + Math.cos(a) * rr, py + 42 + Math.sin(a) * rr * 0.62); }
  x.closePath(); x.stroke();
  x.fillStyle = '#ef476f'; x.beginPath(); x.arc(sx + 226, py + 42, 4, 0, 6.283); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// merges geometries with uvs (position, normal, uv), each part mapped to one atlas rectangle or a solid cell
class Merge {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  add(g, m4, uvRect) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, base = this.p.length / 3;
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m4);
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k).applyMatrix4(m4); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, k).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
      const [u0, v0, u1, v1] = uvRect; const uu = U ? U.getX(k) : 0, vv = U ? U.getY(k) : 0;
      this.u.push(u0 + (u1 - u0) * uu, v0 + (v1 - v0) * vv);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(base + g.index.getX(k));
    else for (let k = 0; k < P.count; k++) this.i.push(base + k);
    g.dispose();
  }
  get count() { return this.p.length / 3; }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    return new THREE.Mesh(g, mat);
  }
}
const px = (x0, y0, x1, y1) => [x0 / 512, 1 - y1 / 256, x1 / 512, 1 - y0 / 256];   // canvas rect -> uv rect (flipY)
const solid = (name) => { const i = SOLID[name]; return px(i * 32 + 12, 12, i * 32 + 20, 20); };
const numberCell = (i) => { i = i % 16; const x0 = (i % 8) * 64, y0 = 32 + Math.floor(i / 8) * 64; return px(x0 + 2, y0 + 2, x0 + 62, y0 + 62); };
const LED = px(2, 162, 126, 254), MONITOR = px(130, 162, 254, 254), SCREEN = px(258, 162, 510, 254);

// ctx: { runs, barLat(o, k), WALL, hw, lo, hi, clearance(x, z), avoid(s, o), stands: [{ i, side, len }], pit, name }
// Returns { mats: [[material, base, nightGain]], posts, towers, stands }.
export function buildFurniture(scene, T, ctx) {
  const { runs, barLat, WALL, lo, hi, clearance } = ctx;
  const n = T.n, m1 = 1 / T.ds, wrapK = (k) => ((k % n) + n) % n;
  const tex = atlas(ctx.name);
  const body = new Merge(), glow = new Merge();
  const Y = new THREE.Vector3(0, 1, 0);
  // a frame at sample k, side o: local x along the track, local z away from the track (o * n), origin at lat
  const frame = (k, o, lat) => {
    const ox = T.px[k] + T.nx[k] * lat, oz = T.pz[k] + T.nz[k] * lat;
    const zx = T.nx[k] * o, zz = T.nz[k] * o;
    // x = y cross z keeps the frame a proper rotation (text on panels reads the right way round); x = o * tangent
    const B = new THREE.Matrix4().makeBasis(new THREE.Vector3(zz, 0, -zx), Y, new THREE.Vector3(zx, 0, zz));
    B.setPosition(ox, 0, oz);
    return B;
  };
  const box = (acc, F, w, h, d, x, y, z, uv) => acc.add(new THREE.BoxGeometry(w, h, d), F.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), uv);
  const cyl = (acc, F, r, h, x, y, z, uv, seg = 8) => acc.add(new THREE.CylinderGeometry(r, r, h, seg), F.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), uv);
  // a flat panel facing -z (toward the track), w x h, centred at (x, y, z)
  const face = (acc, F, w, h, x, y, z, uv) => acc.add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI), F.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), uv);
  const spotFree = (F, pts) => pts.every(([x, z]) => { const v = new THREE.Vector3(x, 0, z).applyMatrix4(F); return clearance(v.x, v.z) > WALL + 0.9; });
  const spotFreeXZ = (F, pts, r) => pts.every(([x, z]) => { const v = new THREE.Vector3(x, 0, z).applyMatrix4(F); return clearance(v.x, v.z) > r; });

  // ---- marshal posts ----
  let posts = 0;
  const placedS = [];
  const minGap = lo ? 700 : 320;
  const cand = runs.filter((r) => r.len * T.ds > 8).map((r) => ({ r, k: wrapK(r.k0 - Math.round(25 * m1)) }));
  for (const { r, k } of cand) {
    if (placedS.some((s0) => { const d = Math.abs(s0 - T.s[k]); return Math.min(d, T.L - d) < minGap; })) continue;
    if (Math.min(T.s[k], T.L - T.s[k]) < 150) continue;
    let done = false;
    for (const o of [-r.out, r.out]) {                       // the inside of the corner first: fans gather on the outside
      if (done || ctx.avoid(T.s[k], o)) continue;
      const lat = barLat(o, k) + o * 2.6;
      const F = frame(k, o, lat);
      if (!spotFree(F, [[-1.5, -0.6], [1.5, -0.6], [-1.5, 1.6], [1.5, 1.6], [0, 0.5]])) continue;
      // cabin: pad, back wall, half side walls, roof, front posts, numbered board
      box(body, F, 3.0, 0.15, 2.4, 0, 0.07, 0.5, solid('concrete'));
      box(body, F, 2.6, 2.2, 0.08, 0, 1.25, 1.55, solid('white'));
      for (const sx of [-1.28, 1.28]) box(body, F, 0.08, 1.1, 1.9, sx, 0.7, 0.6, solid('white'));
      for (const sx of [-1.28, 1.28]) box(body, F, 0.08, 2.2, 0.08, sx, 1.25, -0.35, solid('steel'));
      box(body, F, 3.0, 0.12, 2.4, 0, 2.42, 0.55, solid('orange'));
      face(body, F, 0.9, 0.9, 0, 2.95, -0.55, numberCell(posts));
      box(body, F, 0.9, 0.9, 0.04, 0, 2.95, -0.5, solid('dark'));
      box(body, F, 0.06, 0.55, 0.06, 0, 2.55, -0.5, solid('steel'));
      // extinguisher, flag bin, a bench
      cyl(body, F, 0.09, 0.55, 0.9, 0.42, 1.2, solid('red'));
      box(body, F, 0.5, 0.8, 0.35, -0.8, 0.55, 1.25, solid('yellow'));
      box(body, F, 1.2, 0.08, 0.4, 0.2, 0.55, 1.2, solid('steel'));
      // LED flag panel on a pole just behind the barrier, turned toward the oncoming cars
      // local +x is o * tangent, so turning by o * 0.55 swings the face toward the cars coming from behind
      const PF = frame(k, o, barLat(o, k) + o * 0.5).multiply(new THREE.Matrix4().makeRotationY(o * 0.55));
      box(body, PF, 0.08, 2.0, 0.08, 0, 1.0, 0.1, solid('steel'));
      box(body, PF, 1.0, 0.7, 0.14, 0, 2.2, 0.08, solid('dark'));
      face(glow, PF, 0.9, 0.6, 0, 2.2, -0.0, LED);
      placedS.push(T.s[k]); posts++; done = true;
    }
  }

  // ---- camera towers: outside a few fast corners, clear of everything ----
  let towers = 0;
  const maxT = lo ? 0 : hi ? 4 : 2;
  const fast = runs.filter((r) => !r.slow && r.len * T.ds > 20).sort((a, b) => b.maxC - a.maxC);
  for (const r of fast) {
    if (towers >= maxT) break;
    const k = wrapK(r.k0 + Math.round(r.len * 0.5)), o = r.out;
    if (ctx.avoid(T.s[k], o) || Math.min(T.s[k], T.L - T.s[k]) < 200) continue;
    if (placedS.some((s0) => { const d = Math.abs(s0 - T.s[k]); return Math.min(d, T.L - d) < 40; })) continue;
    const F = frame(k, o, barLat(o, k) + o * 5.5);
    if (!spotFreeXZ(F, [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]], WALL + 2.5)) continue;
    const H = 6;
    for (const sx of [-1.1, 1.1]) for (const sz of [-1.1, 1.1]) box(body, F, 0.09, H, 0.09, sx, H / 2, sz, solid('steel'));
    // braces: horizontal rings every 2 m and a diagonal on each face
    for (let y = 0.3; y < H; y += 2) for (const [w, d, x, z] of [[2.3, 0.05, 0, -1.1], [2.3, 0.05, 0, 1.1], [0.05, 2.3, -1.1, 0], [0.05, 2.3, 1.1, 0]]) box(body, F, w, 0.05, d, x, y, z, solid('steel'));
    for (const [x, z, ry] of [[0, -1.1, 0], [0, 1.1, 0], [-1.1, 0, Math.PI / 2], [1.1, 0, Math.PI / 2]]) {
      const M = F.clone().multiply(new THREE.Matrix4().makeTranslation(x, H / 2, z)).multiply(new THREE.Matrix4().makeRotationY(ry)).multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(H - 0.6, 2.2)));
      body.add(new THREE.BoxGeometry(Math.hypot(H - 0.6, 2.2), 0.045, 0.045), M, solid('steel'));
    }
    box(body, F, 2.6, 0.1, 2.6, 0, H, 0, solid('concrete'));                              // deck
    for (const [w, d, x, z] of [[2.6, 0.05, 0, -1.28], [2.6, 0.05, 0, 1.28], [0.05, 2.6, -1.28, 0], [0.05, 2.6, 1.28, 0]]) box(body, F, w, 0.05, d, x, H + 1.0, z, solid('yellow'));
    for (const sx of [-1.28, 1.28]) for (const sz of [-1.28, 1.28]) box(body, F, 0.05, 1.0, 0.05, sx, H + 0.5, sz, solid('yellow'));
    // camera on a tripod head, lens toward the corner entry, and a parasol
    box(body, F, 0.12, 1.1, 0.12, -0.3, H + 0.6, -0.3, solid('black'));
    box(body, F, 0.7, 0.36, 0.3, -0.3, H + 1.3, -0.3, solid('dark'));
    cyl(body, F.clone().multiply(new THREE.Matrix4().makeTranslation(-0.75, H + 1.32, -0.3)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)), 0.11, 0.35, 0, 0, 0, solid('black'));
    cyl(body, F, 0.025, 2.2, 0.6, H + 1.1, 0.6, solid('steel'), 4);
    body.add(new THREE.ConeGeometry(1.4, 0.5, 8, 1, true), F.clone().multiply(new THREE.Matrix4().makeTranslation(0.6, H + 2.35, 0.6)), solid('orange'));
    towers++;
  }

  // ---- pit-wall stands: roofed desks on the pit-lane side of the wall, one per pair of garages ----
  let stands = 0;
  if (ctx.pit && !lo) {
    const { o, c, len } = ctx.pit, wy = (ctx.wallH ?? 1.1) + 0.08;
    const back = (acc, F, w, h, x, y, z, uv) => acc.add(new THREE.PlaneGeometry(w, h), F.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), uv);
    for (let a = -len / 2 + 8; a <= len / 2 - 8; a += 14) {
      const s0 = T.s[c.k] + a, k = wrapK(Math.round(s0 / T.ds));
      const F = frame(k, o, o * (WALL + 0.1));
      box(body, F, 3.2, 0.08, 0.75, 0, wy, 0.38, solid('dark'));                              // desk at the wall top
      for (const sx of [-1.4, 1.4]) box(body, F, 0.07, wy + 1.45, 0.07, sx, (wy + 1.45) / 2, 0.7, solid('steel'));   // posts on the lane side
      box(body, F, 3.5, 0.08, 1.1, 0, wy + 1.45, 0.35, solid('white'));                        // canopy
      box(body, F, 3.5, 0.2, 0.05, 0, wy + 1.35, -0.2, solid('orange'));                       // canopy fascia
      for (const sx of [-0.8, 0, 0.8]) {                                                       // monitors, facing the crew on the lane side
        box(body, F, 0.62, 0.42, 0.06, sx, wy + 0.37, 0.3, solid('black'));
        back(glow, F, 0.56, 0.36, sx, wy + 0.37, 0.335, MONITOR);
      }
      stands++;
    }
  }

  // ---- big screen beside the main grandstand (the first one placed, on the start straight) ----
  if (ctx.stands.length) {
    const st = ctx.stands[0], o = st.side;
    for (const along of [st.len / 2 + 9, -st.len / 2 - 9]) {
      const k = wrapK(st.i + Math.round(along * m1));
      if (ctx.avoid(T.s[k], o)) continue;
      const F = frame(k, o, o * (WALL + 6));
      if (!spotFreeXZ(F, [[-4, 0], [4, 0], [0, 0.5]], WALL + 3)) continue;
      // face the track but turned a little toward the cars coming down the straight
      const FF = F.clone().multiply(new THREE.Matrix4().makeRotationY(o * 0.35));
      for (const sx of [-2.8, 2.8]) box(body, FF, 0.3, 6.5, 0.3, sx, 3.25, 0.3, solid('steel'));
      box(body, FF, 8.4, 4.9, 0.35, 0, 6.3, 0.2, solid('black'));
      face(glow, FF, 8.0, 4.5, 0, 6.3, 0.02, SCREEN);
      break;
    }
  }

  const out = { mats: [], posts, towers, stands };
  if (body.count) {
    const m = body.mesh(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0.1 }));
    m.castShadow = !lo; m.receiveShadow = true; m.name = 'trackside-furniture'; scene.add(m);
  }
  if (glow.count) {
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.3 });
    const m = glow.mesh(mat); m.name = 'trackside-screens'; scene.add(m);
    out.mats.push([mat, 0.55, 0.5]);
  }
  return out;
}
