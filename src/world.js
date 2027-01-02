// Builds the visible circuit and its region: ground, water, asphalt, kerbs, barriers, gantry,
// stands, floodlights, skyline or far hills, trees, and the sky (see sky.js, themes.js).
import * as THREE from '../vendor/three.module.js';
import { locate } from './track.js';
import { createSky, useSkyEnv, addCloudShadows } from './sky.js';
import { buildFurniture } from './furniture.js';
import { waterMaterial, antiTile, windSway, grassDetail, tuneShadows, mowStripes, asphaltDetail, structureDetail } from './materials.js';
import { createTrackLights, createTunnelLights } from './lights.js';
import { buildCrowd, setCrowdNight } from './crowd.js';
import { buildLandmarks } from './landmarks.js';
import { buildBackdrop } from './terrain.js';
import { detail } from './quality.js';
import { createSpaceSky } from './spacesky.js';
import { buildSpaceWorld } from './space.js';
import { buildAliens } from './aliens.js';
import { GRID_SLOTS, gridSlot } from './grid.js';
import { pitGeometry } from './pits.js';   // PITS: entry / exit roads and the gaps in the pit wall
import { buildTrackside, buildBrakeMarks, buildResurfacing, buildBridges, buildCornerLights } from './trackside.js';   // distance boards, chevrons, braking marks

// Palm crown: nine long fronds that arch out and droop, each a folded tapering strip.
function palmFronds(SEG = 6, F = 9) {   // PERF: SEG segments along each of F fronds (3 x 7 on Low)
  const pos = [], idx = [];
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

// A grass clump: B thin blades (one triangle each) fanning out from a small base, leaning different ways.
// Vertex colours run dark at the root to light at the tip; normals lean up so clumps light like the lawn
// around them rather than as flat cards. Same triangle count as the old 5-sided cone (B = 5).
function grassClump(B = 5, r = 0.35, hgt = 0.9, seed = 7) {
  let s = seed >>> 0; const rn = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pos = [], nrm = [], col = [];
  for (let b = 0; b < B; b++) {
    const a = (b / B) * 6.283 + rn() * 0.9, w = 0.055 + rn() * 0.05, h = hgt * (0.65 + rn() * 0.4), lean = r * (0.45 + rn() * 0.55);
    const ca = Math.cos(a), sa = Math.sin(a), bx = ca * r * 0.18, bz = sa * r * 0.18, tx = -sa * w, tz = ca * w;
    const tipX = bx + ca * lean, tipZ = bz + sa * lean;
    pos.push(bx - tx, 0, bz - tz, bx + tx, 0, bz + tz, tipX, h, tipZ);
    for (let v = 0; v < 3; v++) { const l = Math.hypot(ca * 0.35, 1); nrm.push(ca * 0.35 / l, 1 / l, sa * 0.35 / l); }
    const root = 0.58 + rn() * 0.1, tip = 1.0 + rn() * 0.15;
    col.push(root, root, root, root, root, root, tip, tip * 1.02, tip * 0.9);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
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
// latA / latB may be numbers or functions of the sample index (e.g. to follow the racing line).
function ribbon(T, latA, latB, y, vScale, filter) {
  const pos = [], uv = [], idx = [];
  const fA = typeof latA === 'function' ? latA : () => latA, fB = typeof latB === 'function' ? latB : () => latB;
  let run = 0;
  for (let i = 0; i <= T.n; i++) {
    const k = i % T.n;
    const keep = !filter || filter(k);
    if (!keep) { run = 0; continue; }
    const base = pos.length / 3;
    const a = fA(k), b = fB(k);
    pos.push(T.px[k] + T.nx[k] * a, y, T.pz[k] + T.nz[k] * a);
    pos.push(T.px[k] + T.nx[k] * b, y, T.pz[k] + T.nz[k] * b);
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

// A vertical wall along a lateral offset (a number or a function of the sample index), from y0 to y0 + h.
// keep(k) can leave gaps.
function wall(T, lat, h, vScale, keep, y0 = 0) {
  const pos = [], uv = [], idx = [];
  const fL = typeof lat === 'function' ? lat : () => lat;
  let run = 0;
  for (let i = 0; i <= T.n; i++) {
    const k = i % T.n;
    if (keep && !keep(k)) { run = 0; continue; }
    const l = fL(k);
    const x = T.px[k] + T.nx[k] * l, z = T.pz[k] + T.nz[k] * l;
    const v = (i === T.n ? T.L : T.s[k]) / vScale;
    const b = pos.length / 3;
    pos.push(x, y0, z, x, y0 + h, z);
    uv.push(v, 0, v, 1);
    if (run > 0) idx.push(b - 2, b, b - 1, b - 1, b, b + 1);
    run++;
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

// ---------- track-surface helpers ----------

// A strip with a cross-section: profile(k) returns [[lat, y, u], ...] (same length for every k).
// v runs along the track (s / vScale). keep(k) can leave gaps.
function band(T, profile, vScale, keep) {
  const pos = [], uv = [], idx = [];
  let run = 0, cols = 0;
  for (let i = 0; i <= T.n; i++) {
    const k = i % T.n;
    if (keep && !keep(k)) { run = 0; continue; }
    const pr = profile(k);
    cols = pr.length;
    const base = pos.length / 3, v = (i === T.n ? T.L : T.s[k]) / vScale;
    for (const [lat, y, u] of pr) { pos.push(T.px[k] + T.nx[k] * lat, y, T.pz[k] + T.nz[k] * lat); uv.push(u, v); }
    if (run > 0) {
      const p = base - cols;
      for (let c = 0; c < cols - 1; c++) idx.push(p + c, p + c + 1, base + c, p + c + 1, base + c + 1, base + c);
    }
    run++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // strips laid out right-to-left come out facing down; flip those so every band faces up
  const nrm = g.attributes.normal;
  if (nrm.count && nrm.getY(0) < 0) { for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; } g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}

// Merges indexed or non-indexed geometries (position + normal + uv) into one, optionally transformed.
class Acc {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  add(g, m4) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, base = this.p.length / 3;
    const v = new THREE.Vector3(), nm = m4 ? new THREE.Matrix3().getNormalMatrix(m4) : null;
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k); if (m4) v.applyMatrix4(m4); this.p.push(v.x, v.y, v.z);
      if (N) { v.fromBufferAttribute(N, k); if (nm) v.applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); } else this.n.push(0, 1, 0);
      if (U) this.u.push(U.getX(k), U.getY(k)); else this.u.push(0, 0);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(base + g.index.getX(k));
    else for (let k = 0; k < P.count; k++) this.i.push(base + k);
    return this;
  }
  // a quad from four corners (a, b, c, d counter-clockwise seen from the front) and a uv rectangle
  quad(a, b, c, d, u0, v0, u1, v1) {
    const base = this.p.length / 3;
    const e1 = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), e2 = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const nn = e1.cross(e2).normalize();
    for (const q of [a, b, c, d]) { this.p.push(q[0], q[1], q[2]); this.n.push(nn.x, nn.y, nn.z); }
    this.u.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return this;
  }
  // overwrite the uvs of everything added since vertex `from` with one point (a solid colour from an atlas)
  flatUV(from, u, v) { for (let k = from * 2; k < this.u.length; k += 2) { this.u[k] = u; this.u[k + 1] = v; } }
  get count() { return this.p.length / 3; }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    return g;
  }
}

// Theme-independent textures are made once and shared by every circuit (main.js disposes maps on a
// circuit change; a disposed texture simply uploads again when it is next drawn).
const TEX = new Map();
const cached = (key, make) => { if (!TEX.has(key)) TEX.set(key, make()); return TEX.get(key); };

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function texOf(c, srgb, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
// Tangent-space normal map from a greyscale height canvas (wraps at the edges).
function normalFromHeight(hc, strength) {
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = makeCanvas(w, h), ctx = out.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = -(H(x + 1, y) - H(x - 1, y)) / 255 * strength, ny = (H(x, y + 1) - H(x, y - 1)) / 255 * strength;
    const l = Math.hypot(nx, ny, 1), o = (y * w + x) * 4;
    d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
const R = (a, b) => a + Math.random() * (b - a);
// draw fn at (x, y) and its wrapped copies so a tiling texture has no seams
const wrapDraw = (w, h, x, y, r, fn) => { for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) if (x + ox > -r && x + ox < w + r && y + oy > -r && y + oy < h + r) fn(x + ox, y + oy); };

// Asphalt: colour (with the white edge lines), height -> normal, and roughness, from one feature layout.
// The texture spans the full road width (u) and 14 m of length (v).
function asphaltMaps(street, res) {
  const S = res / 512;
  const patches = [], cracks = [], stones = [];
  for (let i = 0; i < 3; i++) patches.push([R(40, 400), R(0, 512), R(50, 110), R(40, 120)]);
  for (let i = 0; i < 9; i++) {
    let x = R(30, 482), y = R(0, 512); const pts = [[x, y]];
    for (let k = 0; k < 7; k++) { x += R(-10, 10); y += R(5, 16); pts.push([x, y]); }
    cracks.push(pts);
  }
  const seamX = R(240, 270);
  for (let i = 0; i < 9000 * S * S; i++) stones.push([R(0, 512), R(0, 512), R(0.5, 1.6), Math.random()]);
  // tar snakes: old cracks routed out and sealed with bitumen, 5-10 cm wide, wandering mostly along the road, glossy.
  // One follows the paving joint for part of its length; the others meander across the lanes.
  const snakes = [];
  { const pts = []; let y = R(0, 200); for (let k = 0; k < 10; k++) { pts.push([seamX + R(-3, 3), y]); y += R(14, 26); } snakes.push(pts); }
  for (let i = 0; i < 4; i++) {
    let x = R(40, 472), y = R(0, 512), a = R(-0.5, 0.5); const pts = [[x, y]];
    for (let k = 0; k < 14; k++) { a += R(-0.55, 0.55); a = Math.max(-1.1, Math.min(1.1, a)); x += Math.sin(a) * 12; y += Math.cos(a) * 12; pts.push([x, y]); }
    snakes.push(pts);
  }
  const snakePath = (ctx, pts, px, py, sc) => { ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo((x - pts[0][0] + px) * sc, (y - pts[0][1] + py) * sc) : ctx.moveTo(px * sc, py * sc))); ctx.stroke(); };
  // painted-line wear: chips where the aggregate shows through, and tyre-scrubbed streaks
  const chips = [];
  for (let i = 0; i < 260; i++) chips.push([Math.random() < 0.5 ? R(0, 9) : 512 - R(0, 9), R(0, 512), R(0.6, 2.2), R(0.35, 0.9)]);
  const W = res, Hh = res;
  // colour
  const col = makeCanvas(512, 512), c = col.getContext('2d');
  // CALM: speck spread 60 -> 34 and the pale stones below at half strength. The fine aggregate comes from the
  // close-range shader (asphaltDetail); at race distance the surface should read as an even dark grey with
  // wear and repairs, not salt-and-pepper that shimmers when the camera moves.
  noise(c, 512, 512, street ? '#34363a' : '#3a3c40', 34, 56000);
  for (const [x, y, w, h] of patches) wrapDraw(512, 512, x, y, 130, (px, py) => {
    c.fillStyle = 'rgba(0,0,0,.055)'; c.fillRect(px, py, w, h);
    c.strokeStyle = 'rgba(12,12,14,.28)'; c.lineWidth = 1; c.strokeRect(px, py, w, h);
  });
  for (const [x, y, r, t] of stones) if (t < 0.25 / S / S * 0.6) { c.fillStyle = `rgba(255,255,255,${R(0.025, 0.075)})`; c.fillRect(x, y, 1, 1); }
  c.strokeStyle = 'rgba(18,18,20,.5)'; c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(seamX, 0); for (let y = 0; y <= 512; y += 32) c.lineTo(seamX + Math.sin(y * 0.03) * 1.5, y); c.stroke();
  c.strokeStyle = 'rgba(8,8,10,.6)'; c.lineWidth = 1.6;
  for (const pts of cracks) wrapDraw(512, 512, pts[0][0], pts[0][1], 120, (px, py) => {
    c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x - pts[0][0] + px, y - pts[0][1] + py) : c.moveTo(px, py))); c.stroke();
  });
  // the off-line edges collect dust and grit blown off the verges: lighter and a touch warmer toward the lines
  for (const [x0, dir] of [[9, 1], [512 - 9, -1]]) {
    const g = c.createLinearGradient(x0, 0, x0 + dir * 70, 0);
    g.addColorStop(0, street ? 'rgba(150,146,138,0.16)' : 'rgba(168,156,130,0.2)'); g.addColorStop(1, 'rgba(168,156,130,0)');
    c.fillStyle = g; c.fillRect(Math.min(x0, x0 + dir * 70), 0, 70, 512);
  }
  c.lineCap = c.lineJoin = 'round';
  for (const pts of snakes) wrapDraw(512, 512, pts[0][0], pts[0][1], 200, (px, py) => {
    c.strokeStyle = 'rgba(14,14,16,.55)'; c.lineWidth = 4.2; snakePath(c, pts, px, py, 1);
    c.strokeStyle = 'rgba(6,6,8,.75)'; c.lineWidth = 2.4; snakePath(c, pts, px, py, 1);
  });
  // edge lines: thermoplastic paint, slightly uneven, grubby at the track-side edge, chipped through in places
  for (const x0 of [0, 512 - 9]) {
    c.fillStyle = '#e6e6e2'; c.fillRect(x0, 0, 9, 512);
    for (let y = 0; y < 512; y += 2) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${R(0.02, 0.07)})`; c.fillRect(x0, y, 9, 2); }
    c.fillStyle = 'rgba(70,66,60,.22)'; c.fillRect(x0 ? x0 : 6, 0, 3, 512);   // the track-side edge picks up rubber and dust
  }
  for (let i = 0; i < 24; i++) { const x0 = Math.random() < 0.5 ? 0 : 512 - 9, y = R(0, 512); c.fillStyle = `rgba(60,60,62,${R(0.12, 0.3)})`; c.fillRect(x0 + R(0, 5), y, R(2, 5), R(6, 30)); }
  for (const [x, y, r, a] of chips) { c.fillStyle = `rgba(52,53,56,${a})`; c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fill(); }
  // height: aggregate bumps, grooved seam, cracks and patch edges
  const hc = makeCanvas(W, Hh), h = hc.getContext('2d');
  h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, W, Hh);
  for (const [x, y, r, t] of stones) {
    const v = 140 + t * 90 | 0; h.fillStyle = `rgb(${v},${v},${v})`;
    h.beginPath(); h.arc(x * S, y * S, r * S, 0, 6.283); h.fill();
    if (t < 0.4) { h.fillStyle = 'rgb(95,95,95)'; h.fillRect(x * S + r * S, y * S + r * S * 0.6, S, S); }
  }
  h.strokeStyle = 'rgb(100,100,100)'; h.lineWidth = 1.5 * S;
  for (const [x, y, w, hh] of patches) wrapDraw(512, 512, x, y, 130, (px, py) => h.strokeRect(px * S, py * S, w * S, hh * S));
  h.beginPath(); h.moveTo(seamX * S, 0); for (let y = 0; y <= 512; y += 32) h.lineTo((seamX + Math.sin(y * 0.03) * 1.5) * S, y * S); h.stroke();
  h.strokeStyle = 'rgb(40,40,40)'; h.lineWidth = 1.8 * S;
  for (const pts of cracks) wrapDraw(512, 512, pts[0][0], pts[0][1], 120, (px, py) => {
    h.beginPath(); pts.forEach(([x, y], k) => (k ? h.lineTo((x - pts[0][0] + px) * S, (y - pts[0][1] + py) * S) : h.moveTo(px * S, py * S))); h.stroke();
  });
  // sealant sits proud of the surface, with smooth edges
  h.lineCap = h.lineJoin = 'round';
  for (const pts of snakes) wrapDraw(512, 512, pts[0][0], pts[0][1], 200, (px, py) => {
    h.strokeStyle = 'rgb(150,150,150)'; h.lineWidth = 4 * S; snakePath(h, pts, px, py, S);
    h.strokeStyle = 'rgb(160,160,160)'; h.lineWidth = 2.2 * S; snakePath(h, pts, px, py, S);
  });
  // painted edge lines are smooth and very slightly raised; chips go down to the aggregate
  h.fillStyle = 'rgb(158,158,158)'; h.fillRect(0, 0, 9 * S, Hh); h.fillRect(W - 9 * S, 0, 9 * S, Hh);
  for (const [x, y, rr] of chips) { h.fillStyle = 'rgb(112,112,112)'; h.beginPath(); h.arc(x * S, y * S, rr * S, 0, 6.283); h.fill(); }
  // roughness (green channel): binder rough, polished stones smoother, sealant in cracks glossy, paint smooth
  const rc = makeCanvas(W, Hh), r = rc.getContext('2d');
  r.fillStyle = 'rgb(225,225,225)'; r.fillRect(0, 0, W, Hh);
  for (const [x, y, rr, t] of stones) if (t > 0.5) { const v = 150 + t * 40 | 0; r.fillStyle = `rgb(${v},${v},${v})`; r.fillRect(x * S, y * S, Math.max(1, rr * S), Math.max(1, rr * S)); }
  r.fillStyle = 'rgb(231,231,231)';
  for (const [x, y, w, hh] of patches) wrapDraw(512, 512, x, y, 130, (px, py) => r.fillRect(px * S + 2, py * S + 2, w * S - 4, hh * S - 4));
  r.strokeStyle = 'rgb(120,120,120)'; r.lineWidth = 2 * S;
  for (const pts of cracks) wrapDraw(512, 512, pts[0][0], pts[0][1], 120, (px, py) => {
    r.beginPath(); pts.forEach(([x, y], k) => (k ? r.lineTo((x - pts[0][0] + px) * S, (y - pts[0][1] + py) * S) : r.moveTo(px * S, py * S))); r.stroke();
  });
  r.lineCap = r.lineJoin = 'round';
  for (const pts of snakes) wrapDraw(512, 512, pts[0][0], pts[0][1], 200, (px, py) => { r.strokeStyle = 'rgb(70,70,70)'; r.lineWidth = 3.6 * S; snakePath(r, pts, px, py, S); });
  r.fillStyle = 'rgb(170,170,170)'; r.fillRect(0, 0, 9 * S, Hh); r.fillRect(W - 9 * S, 0, 9 * S, Hh);
  for (const [x, y, rr] of chips) { r.fillStyle = 'rgb(225,225,225)'; r.beginPath(); r.arc(x * S, y * S, rr * S, 0, 6.283); r.fill(); }
  const out = { map: texOf(col, true), normal: texOf(normalFromHeight(hc, 2.2), false), rough: texOf(rc, false) };
  for (const t of Object.values(out)) t.anisotropy = 16;   // the road is seen at grazing angles; capped by the GPU
  return out;
}

// BoxGeometry uvs in metres for structureDetail: u runs along each face, v up the vertical faces (offset by the box's
// height above the ground, so formwork seams line up between stacked boxes) and across the top/bottom faces.
// Faces in BoxGeometry order: +x, -x (depth x height), +y, -y (width x depth), +z, -z (width x height).
function metricBoxUV(g, w, h, d, x0 = 0, y0 = 0) {
  const uv = g.attributes.uv, base = y0 - h / 2;
  for (let k = 0; k < uv.count; k++) {
    const f = k >> 2, u = uv.getX(k), v = uv.getY(k);
    if (f < 2) uv.setXY(k, u * d, v * h + base);
    else if (f < 4) uv.setXY(k, u * w + x0, v * d);
    else uv.setXY(k, u * w + x0 - w / 2, v * h + base);
  }
  return g;
}

// opts.teamColors: the field's livery colours (crowd shirts and flags); opts.teamAccents: their accent colours.
// PERF: drop whole faces of an indexed geometry by group (BoxGeometry: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z;
// CylinderGeometry: 0 side, 1 top cap, 2 bottom cap). Unused vertices stay; nothing draws them.
function dropGroups(geo, drop) {
  const src = geo.index.array, keep = [];
  geo.groups.forEach((g, gi) => { if (!drop.includes(gi)) for (let i = g.start; i < g.start + g.count; i++) keep.push(src[i]); });
  geo.setIndex(keep); geo.clearGroups();
  return geo;
}

export function buildWorld(scene, T, circuit, theme, opts = {}) {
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
  const sky = theme.space ? createSpaceSky(scene, theme, { heading: Math.atan2(T.tz[0], T.tx[0]) * 180 / Math.PI }) : createSky(scene, theme);   // space circuits: spacesky.js
  tuneShadows(sky.sun);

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
    grassDetail(antiTile(new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 6 })), 20, theme.street ? 0.25 : 0.55));
  ground.rotation.x = -Math.PI / 2; ground.position.set((gx0 + gx1) / 2, -0.08, (gz0 + gz1) / 2);
  ground.receiveShadow = true;
  addCloudShadows(ground.material, 0.5);   // moving cloud shade (Medium/High)
  // mown stripes on lawn regions (theme.mown), strongest near the track (Medium/High)
  if (theme.mown && detail().tufts >= 0.5) {
    const W = 512, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
    const sx = (gx1 - gx0) / W, sz = (gz1 - gz0) / H, pad = 200;
    const i0 = Math.max(0, Math.floor((minX - pad - gx0) / sx)), i1 = Math.min(W - 1, Math.ceil((maxX + pad - gx0) / sx));
    const j0 = Math.max(0, Math.floor((minZ - pad - gz0) / sz)), j1 = Math.min(H - 1, Math.ceil((maxZ + pad - gz0) / sz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const wx = gx0 + (i + 0.5) * sx, wz = gz0 + (j + 0.5) * sz;
      let best = Infinity;
      for (let k = 0; k < T.n; k += 4) { const dd = (wx - T.px[k]) ** 2 + (wz - T.pz[k]) ** 2; if (dd < best) best = dd; }
      const dist = Math.sqrt(best), v = Math.max(0, Math.min(1, (WALL + 170 - dist) / 110));
      d[(j * W + i) * 4] = v * 255; d[(j * W + i) * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    mowStripes(ground.material, c, { tile: 20, width: 7, amount: 0.26 });
  }
  scene.add(ground);

  // Sea or lake beyond one edge of the circuit
  if (circuit.waterSide && theme.water) {
    // animated ripples + live sky reflection (materials.js)
    const waterMat = waterMaterial(theme.water, { calm: !!theme.street });
    Object.assign(waterMat, { polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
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
  }

  // ---------- Track surface, kerbs, run-off and barriers ----------
  const D = detail(), hi = D.tufts >= 1, lo = D.tufts < 0.5;
  const street = !!theme.street, armcoTheme = !street && !theme.floodlights;
  const n = T.n, m1 = 1 / T.ds;                                   // samples per metre
  const wrapK = (k) => ((k % n) + n) % n;
  const sDist = (a, b) => { const d = Math.abs(T.s[a] - T.s[b]); return Math.min(d, T.L - d); };
  const nearStart = (k, d) => Math.min(T.s[k], T.L - T.s[k]) < d;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const sstep = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  // a point at arc length s and lateral offset lat, interpolated between samples
  const at = (s, lat = 0) => {
    s = ((s % T.L) + T.L) % T.L;
    const f = s / T.ds, k = Math.floor(f) % n, k2 = (k + 1) % n, t = f - Math.floor(f), L2 = (a, b) => a + (b - a) * t;
    const nx = L2(T.nx[k], T.nx[k2]), nz = L2(T.nz[k], T.nz[k2]);
    return { x: L2(T.px[k], T.px[k2]) + nx * lat, z: L2(T.pz[k], T.pz[k2]) + nz * lat, k: t < 0.5 ? k : k2, nx, nz,
      tx: L2(T.tx[k], T.tx[k2]), tz: L2(T.tz[k], T.tz[k2]) };
  };
  // where physics puts a kerb: |curvS| > KERB_CURV (0.006), from the edge out to KERB_W (1.3 m)
  const KERB_W = 1.3;
  const isKerb = (k) => Math.abs(T.curvS[k]) > 0.006;
  // samples to the nearest sample (either way round the lap) where pred is false
  const runDist = (pred) => {
    const d = new Float32Array(n).fill(n);
    let start = 0; while (start < n && pred(start)) start++;
    if (start === n) return d;
    for (let j = 0, c = 0; j <= n; j++) { const k = (start + j) % n; c = pred(k) ? c + 1 : 0; d[k] = c; }
    for (let j = 0, c = 0; j <= n; j++) { const k = wrapK(start - j); c = pred(k) ? c + 1 : 0; d[k] = Math.min(d[k], c); }
    return d;
  };
  // kerb ramp: 0 off a corner, rising to 1 over ~4 m inside one, so kerbs start and end smoothly
  const kerbRamp = new Float32Array(n);
  { const d = runDist(isKerb); for (let k = 0; k < n; k++) kerbRamp[k] = sstep(d[k] / (2.2 * m1 + 1)); }
  // corner runs: same-sign stretches of curvature. Slow ones get gravel and tyre walls on the outside,
  // fast ones an asphalt run-off with a painted strip.
  const runs = [];
  {
    let first = 0; while (first < n && Math.abs(T.curvS[first]) > 0.0045) first++;
    let cur = null;
    for (let j = 0; j < n && first < n; j++) {
      const k = (first + j) % n, a = Math.abs(T.curvS[k]), sg = Math.sign(T.curvS[k]);
      if (a <= 0.0045) { cur = null; continue; }
      if (!cur || cur.sg !== sg) { cur = { k0: k, len: 0, sg, minV: Infinity, maxC: 0, apex: k }; runs.push(cur); }
      cur.len++;
      if (T.vmax[k] < cur.minV) cur.minV = T.vmax[k];
      if (a > cur.maxC) { cur.maxC = a; cur.apex = k; }
    }
    for (const r of runs) { r.out = -r.sg; r.slow = r.minV < 36; }
  }
  // per side (0: left, lat < 0; 1: right) zone type per sample: 0 grass, 1 asphalt run-off, 2 gravel
  const zone = [new Uint8Array(n), new Uint8Array(n)], zoneT = [new Float32Array(n), new Float32Array(n)];
  const sideIx = (o) => (o > 0 ? 1 : 0);
  if (!street) {
    for (const r of runs) {
      if (r.len * T.ds < 8) continue;
      const type = r.slow ? 2 : 1, z = zone[sideIx(r.out)];
      const a = Math.round(r.slow ? 20 * m1 : 12 * m1), b = Math.round(r.slow ? 45 * m1 : 30 * m1);
      for (let j = -a; j < r.len + b; j++) { const k = wrapK(r.k0 + j); if (!nearStart(k, 60)) z[k] = Math.max(z[k], type); }
    }
    // taper: 0 at a zone's ends, 1 once 15 m inside it
    for (const si of [0, 1]) {
      const z = zone[si], d1 = runDist((k) => z[k] === 1), d2 = runDist((k) => z[k] === 2);
      for (let k = 0; k < n; k++) zoneT[si][k] = z[k] ? sstep((z[k] === 2 ? d2[k] : d1[k]) / (15 * m1)) : 0;
    }
  }
  // tyre walls: outside the slowest corners (fewer on lower quality). The visible barrier steps back 1.25 m
  // behind them so the tyres' front face sits where physics puts the wall (T.wall - 0.15).
  const TYRE_BACK = 1.25;
  const barOff = [new Float32Array(n), new Float32Array(n)];
  const tyreZones = [];
  {
    const cand = runs.filter((r) => r.minV < (street ? 30 : 36) && r.len * T.ds > 6).sort((a, b) => a.minV - b.minV);
    const maxZ = hi ? 12 : lo ? 2 : 5;
    for (const r of cand) {
      if (tyreZones.length >= maxZ) break;
      const si = sideIx(r.out), k0 = wrapK(r.k0 - Math.round(4 * m1)), len = r.len + Math.round((street ? 22 : 34) * m1);
      // the barrier may only step back where the space behind it is free of other parts of the circuit
      let ok = true;
      for (let j = -3; j < len + 3 && ok; j += 2) {
        const k = wrapK(k0 + j), l = r.out * (WALL + TYRE_BACK + 1.2);
        if (clearance(T, T.px[k] + T.nx[k] * l, T.pz[k] + T.nz[k] * l) < WALL + TYRE_BACK + 0.6) ok = false;
        if (nearStart(k, 120)) ok = false;
      }
      if (!ok) continue;
      tyreZones.push({ si, o: r.out, k0, len });
      const ramp = 2;
      for (let j = -ramp; j < len + ramp; j++) {
        const k = wrapK(k0 + j), f = j < 0 ? (j + ramp) / ramp : j >= len ? (len + ramp - 1 - j) / ramp : 1;
        barOff[si][k] = Math.max(barOff[si][k], TYRE_BACK * clamp01(f));
      }
    }
  }
  const barLat = (o, k) => o * (WALL + barOff[sideIx(o)][k]);
  const wetMats = [];                 // materials that change with setWet: [material, dryRoughness, darken]

  // Asphalt: colour + normal + roughness maps (aggregate, cracks, seams, patches). The colour map spans the
  // road width and 14 m of length; the fine maps are the same layout.
  const AS = cached(`asphalt-${street}-${hi ? 1024 : 512}`, () => asphaltMaps(street, hi ? 1024 : 512));
  const roadMat = new THREE.MeshStandardMaterial({ map: AS.map, normalMap: AS.normal, normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: AS.rough, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  useSkyEnv(roadMat, 0);
  asphaltDetail(roadMat);                 // fine aggregate, bump and damp patches close to the camera (Medium/High)
  const aggWet = [roadMat.userData.uWet];
  const road = new THREE.Mesh(ribbon(T, -hw, hw, 0.03, 14), roadMat);
  road.receiveShadow = true;
  scene.add(road);
  // Glowing edge lines (theme.edgeGlow): on dark or busy ground the track edges must read at a glance,
  // like reflective road lines at night. Unlit, HDR so they bloom a little; a soft halo strip beside each.
  if (theme.edgeGlow) {
    const gc = new THREE.Color(theme.edgeGlow.color ?? 0xe8f6ff).multiplyScalar(theme.edgeGlow.power ?? 1.6);
    const lineM = new THREE.MeshBasicMaterial({ color: gc, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const haloM = new THREE.MeshBasicMaterial({ color: gc.clone().multiplyScalar(0.35), transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const w = theme.edgeGlow.width ?? 0.28, inset = 0.35;
    for (const sgn of [-1, 1]) {
      const a = sgn * (hw - inset), b = sgn * (hw - inset - w);
      scene.add(new THREE.Mesh(ribbon(T, Math.min(a, b), Math.max(a, b), 0.036, 14), lineM));
      const h0 = sgn * (hw - inset + 0.05), h1 = sgn * (hw + 0.9);
      scene.add(new THREE.Mesh(ribbon(T, Math.min(h0, h1), Math.max(h0, h1), 0.034, 14), haloM));
    }
  }
  // Earth circuits after dark: the painted edge lines catch the floodlights and headlights like retroreflective
  // paint (glass beads), so the edges stay readable between the lamps. Invisible by day; faded in with night.
  let nightEdgeMat = null;
  if (!theme.edgeGlow) {
    nightEdgeMat = new THREE.MeshBasicMaterial({ color: 0xdfe6ee, transparent: true, opacity: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const w = 9 / 512 * TRACK_WIDTH, acc = new Acc();
    for (const sgn of [-1, 1]) {
      const a = sgn * hw, b = sgn * (hw - w);
      acc.add(ribbon(T, Math.min(a, b), Math.max(a, b), 0.035, 14));
    }
    var nightEdges = new THREE.Mesh(acc.geo(), nightEdgeMat);
    nightEdges.visible = false; nightEdges.renderOrder = 2; scene.add(nightEdges);
  }
  // run-off: asphalt on street circuits, gravel-tinted verge elsewhere
  if (street) {
    const verge = new THREE.Mesh(ribbon(T, -WALL, WALL, 0.01, 14),
      asphaltDetail(new THREE.MeshStandardMaterial({ color: 0x55575c, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }), { amount: 1.3 }));
    aggWet.push(verge.material.userData.uWet);
    verge.receiveShadow = true; scene.add(verge);
    wetMats.push([verge.material, 1, 0.35]);
  }

  // Rubbered racing line: a darker, slightly smoother band following T.line, two tyre tracks wide.
  const lineTex = cached('rline', () => {
    const c = makeCanvas(64, 256), x = c.getContext('2d'), img = x.createImageData(64, 256);
    const rows = new Float32Array(256).map(() => 0.75 + Math.random() * 0.25);
    for (let y = 0; y < 256; y++) for (let u = 0; u < 64; u++) {
      const t = u / 63, g = (m) => Math.exp(-(((t - m) / 0.13) ** 2));
      const a = (0.55 * (g(0.3) + g(0.7)) + 0.25 * Math.exp(-(((t - 0.5) / 0.32) ** 2))) * rows[y] * (0.85 + Math.random() * 0.3);
      const o = (y * 64 + u) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 12; img.data[o + 3] = Math.min(255, a * 255);
    }
    x.putImageData(img, 0, 0);
    return texOf(c, true);
  });
  const lineMat = new THREE.MeshStandardMaterial({ map: lineTex, transparent: true, opacity: 0.85, roughness: 0.62, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const lineHW = 1.45, lim = hw - 0.25;
  const lineL = (k) => Math.max(-lim, Math.min(lim - 2 * lineHW, T.line[k] - lineHW));
  const racingLine = new THREE.Mesh(ribbon(T, lineL, (k) => lineL(k) + 2 * lineHW, 0.031, 9), lineMat);
  racingLine.receiveShadow = true; racingLine.renderOrder = 1;
  scene.add(racingLine);
  wetMats.push([lineMat, 0.62, 0.3]);

  // Tyre marbles: grey rubber speckle just off the line, on the outside of corners (not on Low).
  if (!lo) {
    const marbleTex = cached('marbles', () => {
      const c = makeCanvas(128, 256), x = c.getContext('2d');
      for (let i = 0; i < 2600; i++) {
        const u = R(0, 128), a = Math.exp(-(((u - 64) / 40) ** 2));
        if (Math.random() > a) continue;
        const v = 30 + Math.random() * 45 | 0;
        x.fillStyle = `rgba(${v},${v},${v + 2},${R(0.5, 0.95)})`;
        const r = R(0.6, 1.6); x.fillRect(u, R(0, 256), r, r);
      }
      return texOf(c, true);
    });
    const mOut = (k) => -Math.sign(T.curvS[k]) || 1;
    const inner = (k) => { const o = mOut(k); return Math.max(-hw + 0.2, Math.min(hw - 0.2, T.line[k] + o * (lineHW + 0.4))); };
    const outer = (k) => { const o = mOut(k); return Math.max(-hw + 0.2, Math.min(hw - 0.2, T.line[k] + o * (lineHW + 3.6))); };
    const marbles = new THREE.Mesh(ribbon(T, inner, outer, 0.032, 5, (k) => Math.abs(T.curvS[k]) > 0.008 && kerbRamp[k] > 0.3),
      new THREE.MeshStandardMaterial({ map: marbleTex, transparent: true, roughness: 0.95, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    marbles.renderOrder = 1; marbles.receiveShadow = true;
    scene.add(marbles);
  }

  // Resurfaced sections: newer, darker asphalt over a few stretches (not on the grid)
  const resurf = !theme.space && buildResurfacing(scene, T, hw, { count: 5, avoidS: [0, T.L - 60] });
  if (resurf) wetMats.push([resurf.material, 0.85, 0.2]);

  // Braking marks: rubber streaks in the last part of each heavy braking zone (trackside.js)
  const brakeMarks = buildBrakeMarks(scene, T, runs, hw);
  if (brakeMarks) wetMats.push([brakeMarks.material, 0.7, 0.2]);

  // Puddles for the wet: dark, glassy decals on the road, faded in by setWet (hidden when dry).
  const puddleTex = cached('puddle', () => {
    const c = makeCanvas(128, 128), x = c.getContext('2d');
    for (let i = 0; i < 9; i++) {
      const px = R(34, 94), py = R(34, 94), r = R(14, 30), g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.65, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 6.283); x.fill();
    }
    return texOf(c, false, false);
  });
  const puddleMat = new THREE.MeshStandardMaterial({ color: 0x3a4250, metalness: 0.7, alphaMap: puddleTex, transparent: true, opacity: 0, roughness: 0.04,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  useSkyEnv(puddleMat, 0);
  {
    const acc = new Acc(), NP = Math.round(T.L / (hi ? 45 : lo ? 140 : 80));
    for (let p = 0; p < NP; p++) {
      const k = Math.floor(Math.random() * n), side = Math.random() < 0.5 ? -1 : 1;
      const lat = side * R(hw * 0.2, hw - 0.9), len = R(2.5, 8), wid = R(1.2, 3.2), y = 0.034;
      const tx = T.tx[k], tz = T.tz[k], nx = T.nx[k], nz = T.nz[k];
      const cx0 = T.px[k] + nx * lat, cz0 = T.pz[k] + nz * lat;
      const P = (a, b) => [cx0 + tx * a + nx * b, y, cz0 + tz * a + nz * b];
      acc.quad(P(-len / 2, wid / 2), P(len / 2, wid / 2), P(len / 2, -wid / 2), P(-len / 2, -wid / 2), 0, 0, 1, 1);
    }
    const g = acc.geo();
    // make sure the quads face up
    if (g.attributes.normal.getY(0) < 0) { const a = g.index.array; for (let t = 0; t < a.length; t += 3) { const q = a[t + 1]; a[t + 1] = a[t + 2]; a[t + 2] = q; } const nn = g.attributes.normal.array; for (let t = 0; t < nn.length; t++) nn[t] = -nn[t]; }
    var puddles = new THREE.Mesh(g, puddleMat);
    puddles.visible = false; puddles.renderOrder = 2; puddles.receiveShadow = true;
    scene.add(puddles);
  }

  // Kerbs: raised, bevelled (rounded profile ~8.5 cm high) on both sides of every corner, where physics has them.
  // Kerb paint: two colour blocks per 2.4 m, brushed paint with chips at the block joints and edges where the
  // concrete shows through, rubber smeared on the track-side edge and dust on the outer one. The normal map adds
  // transverse ripples across the outer two-thirds (the rumble that drivers feel) and a crisp joint every block.
  const kerbMaps = cached(`kerb-${theme.kerb.join('-')}`, () => {
    const W = 128, H = 256, col = makeCanvas(W, H), c = col.getContext('2d'), hc = makeCanvas(W, H), h = hc.getContext('2d');
    c.fillStyle = theme.kerb[0]; c.fillRect(0, 0, W, H / 2);
    c.fillStyle = theme.kerb[1]; c.fillRect(0, H / 2, W, H / 2);
    for (let y = 0; y < H; y += 2) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${R(0.01, 0.05)})`; c.fillRect(0, y, W, 2); }   // brush strokes
    for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${R(0.03, 0.08)})`; c.fillRect(R(0, W), R(0, H), 2, 2); }
    // chipped paint at the joints and along the outer edge (bare grey concrete)
    for (let i = 0; i < 180; i++) {
      const y = [0, H / 2, H][(Math.random() * 3) | 0] + R(-5, 5), x = R(0, W);
      c.fillStyle = `rgba(128,126,120,${R(0.5, 0.9)})`; c.beginPath(); c.ellipse(x, y, R(1, 4), R(0.8, 2.5), R(0, 3), 0, 6.283); c.fill();
    }
    for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(120,118,112,${R(0.4, 0.8)})`; c.beginPath(); c.arc(W - R(0, 14), R(0, H), R(0.8, 2.6), 0, 6.283); c.fill(); }
    // rubber on the track-side edge where tyres ride the kerb, fading in streaks
    const g = c.createLinearGradient(0, 0, W * 0.45, 0); g.addColorStop(0, 'rgba(18,18,18,.55)'); g.addColorStop(1, 'rgba(18,18,18,0)');
    c.fillStyle = g; c.fillRect(0, 0, W * 0.45, H);
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(15,15,15,${R(0.05, 0.18)})`; c.fillRect(R(0, W * 0.6), R(0, H), R(8, 30), R(1, 3)); }
    // dust on the outer edge
    const g2 = c.createLinearGradient(W, 0, W * 0.75, 0); g2.addColorStop(0, 'rgba(150,135,105,.35)'); g2.addColorStop(1, 'rgba(150,135,105,0)');
    c.fillStyle = g2; c.fillRect(W * 0.75, 0, W * 0.25, H);
    // joints: a dark seam between blocks
    c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(0, 0, W, 2); c.fillRect(0, H / 2 - 1, W, 2);
    // height: ripples across the outer part (8 per block), seams, chips
    const img = h.createImageData(W, H);
    for (let y = 0; y < H; y++) {
      const rip = 0.5 + 0.5 * Math.cos((y / (H / 2)) * 8 * 6.283);
      for (let x = 0; x < W; x++) {
        const m = Math.min(1, Math.max(0, (x / W - 0.28) / 0.12)), v = 128 + (rip - 0.5) * 90 * m, o = (y * W + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
      }
    }
    h.putImageData(img, 0, 0);
    h.fillStyle = 'rgb(60,60,60)'; h.fillRect(0, 0, W, 2); h.fillRect(0, H / 2 - 1, W, 2);
    return { map: texOf(col, true), normal: texOf(normalFromHeight(hc, 2.5), false) };
  });
  const kerbTex = kerbMaps.map;
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, normalMap: lo ? null : kerbMaps.normal, normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.55 });
  wetMats.push([kerbMat, 0.55, 0.2]);
  {
    const KH = 0.085;
    const prof = [[-0.03, 0.026], [0.08, 0.05], [0.25, 0.076], [0.45, 0.085], [0.85, 0.085], [1.06, 0.074], [1.2, 0.045], [KERB_W, 0.004]];
    const acc = new Acc();
    for (const o of [-1, 1]) {
      acc.add(band(T, (k) => prof.map(([d, y]) => [o * (hw + d), 0.026 + (y - 0.026) * kerbRamp[k] * (KH / 0.085), Math.max(0, d) / KERB_W]), 2.4,
        (k) => isKerb(k) || kerbRamp[wrapK(k - 1)] > 0 || kerbRamp[wrapK(k + 1)] > 0));
    }
    const kerbs = new THREE.Mesh(acc.geo(), kerbMat);
    kerbs.receiveShadow = true; kerbs.castShadow = hi; scene.add(kerbs);
  }

  // Sausage kerbs at tight chicane apexes (on the inside, just past the kerb)
  {
    const apexes = [];
    for (let r = 0; r < runs.length; r++) {
      const A = runs[r], B = runs[(r + 1) % runs.length];
      if (runs.length < 2 || A.maxC < 0.022 || A.len * T.ds > 110) continue;
      const gap = wrapK(B.k0 - (A.k0 + A.len));
      if (B.sg === A.sg || gap * T.ds > 100 || B.maxC < 0.018 || B.len * T.ds > 110) continue;
      for (const X of [A, B]) if (!apexes.includes(X)) apexes.push(X);
    }
    if (apexes.length) {
      const sTex = cached('sausage', () => canvasTex(16, 64, (c, w, h) => {
        for (let y = 0; y < h; y += 16) { c.fillStyle = '#f2c200'; c.fillRect(0, y, w, 8); c.fillStyle = '#1a1a1a'; c.fillRect(0, y + 8, w, 8); }
      }));
      const geo = new THREE.CapsuleGeometry(0.22, 2.2, 3, 10); geo.rotateZ(Math.PI / 2); geo.scale(1, 0.55, 1);
      const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: sTex, roughness: 0.6 }), apexes.length * 3);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      let c = 0;
      for (const A of apexes) for (const j of [-1, 0, 1]) {
        const k = wrapK(A.apex + Math.round(j * 2.9 * m1)), lat = A.sg * (hw + KERB_W + 0.4);
        q.setFromAxisAngle(up, -T.ang[k]);
        m4.compose(p.set(T.px[k] + T.nx[k] * lat, 0.02, T.pz[k] + T.nz[k] * lat), q, one); inst.setMatrixAt(c++, m4);
      }
      inst.count = c; inst.castShadow = true; inst.receiveShadow = true; scene.add(inst);
    }
  }

  // Run-off (non-street): grass verge edge everywhere, gravel traps outside slow corners, an asphalt
  // run-off with a painted striped strip outside fast ones. Physics treats all of it as off-track.
  if (!street) {
    const gcol = new THREE.Color(theme.ground);
    const vergeTex = canvasTex(64, 256, (c, w, h) => {
      // canvas pixels are sRGB: read the colour out in sRGB (a THREE.Color holds linear values, and writing those
      // raw made the verge a dark, oversaturated green band along every edge; QA #30)
      const img = c.createImageData(w, h), srgb = gcol.clone().offsetHSL(0.012, -0.08, 0.05).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
      for (let y = 0; y < h; y++) for (let u = 0; u < w; u++) {
        const o = (y * w + u) * 4, v = 0.85 + Math.random() * 0.3;
        img.data[o] = Math.min(255, srgb.r * 255 * v); img.data[o + 1] = Math.min(255, srgb.g * 255 * v); img.data[o + 2] = Math.min(255, srgb.b * 255 * v);
        img.data[o + 3] = 255 * Math.min(1, Math.max(0, (1 - u / (w - 1)) * 1.6 - Math.random() * 0.25));
      }
      c.putImageData(img, 0, 0);
    });
    vergeTex.colorSpace = THREE.SRGBColorSpace;
    const acc = new Acc();
    for (const o of [-1, 1]) acc.add(band(T, () => [[o * (hw - 0.05), 0.0, 0], [o * (hw + 2.8), 0.0, 1]], 4));
    const verge = new THREE.Mesh(acc.geo(), new THREE.MeshStandardMaterial({ map: vergeTex, transparent: true, depthWrite: false, roughness: 1 }));
    verge.receiveShadow = true; scene.add(verge);

    // gravel: pebbly texture tinted per region, raised lip on the track side
    const GRAVEL = { alpine: '#a8a399', 'desert-night': '#d8be8e', 'tropical-coast': '#ddd3b8', 'autumn-forest': '#a29a8c',
      outback: '#c79c74', 'south-asia': '#cbb68c', 'cape-coast': '#b8ae9c',
      'nordic-fjord': '#8e8d88', patagonia: '#a89f88', savanna: '#b4633c' };
    const gravelMaps = cached('gravel', () => {
      const S = 256, col = makeCanvas(S, S), c = col.getContext('2d'), hc = makeCanvas(S, S), h = hc.getContext('2d');
      c.fillStyle = '#b9b6b0'; c.fillRect(0, 0, S, S); h.fillStyle = '#404040'; h.fillRect(0, 0, S, S);
      for (let i = 0; i < 5200; i++) {
        const x = R(0, S), y = R(0, S), r = R(1.2, 3.4), v = 120 + Math.random() * 130 | 0, rot = R(0, 3.14), e = R(0.6, 1);
        wrapDraw(S, S, x, y, 5, (px, py) => {
          c.fillStyle = `rgba(0,0,0,.35)`; c.beginPath(); c.ellipse(px + 0.8, py + 0.9, r, r * e, rot, 0, 6.283); c.fill();
          c.fillStyle = `rgb(${v},${v - 4},${v - 10})`; c.beginPath(); c.ellipse(px, py, r, r * e, rot, 0, 6.283); c.fill();
          const hg = h.createRadialGradient(px, py, 0, px, py, r); hg.addColorStop(0, '#f0f0f0'); hg.addColorStop(1, '#505050');
          h.fillStyle = hg; h.beginPath(); h.ellipse(px, py, r, r * e, rot, 0, 6.283); h.fill();
        });
      }
      // raked furrows along the trap (the canvas v axis runs along the track) and a few tyre ruts through it
      for (let x = 0; x < S; x += 21) { c.fillStyle = 'rgba(0,0,0,.07)'; c.fillRect(x, 0, 6, S); h.fillStyle = 'rgba(0,0,0,.18)'; h.fillRect(x, 0, 6, S); }
      return { map: texOf(col, true), normal: texOf(normalFromHeight(hc, 3), false) };
    });
    // stones thrown onto the grass and kerb side of a trap: sparse toward the track, dense at the trap's lip
    const spillTex = cached('gravel-spill', () => {
      const W = 128, H = 256, c = makeCanvas(W, H), x = c.getContext('2d');
      for (let i = 0; i < 3400; i++) {
        const u = Math.pow(Math.random(), 0.45) * W, y = R(0, H), r = R(0.6, 1.8), v = 120 + Math.random() * 120 | 0;
        if (Math.random() > (u / W) ** 1.5 + 0.03) continue;
        x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(u + 0.6, y + 0.6, r, r);
        x.fillStyle = `rgb(${v},${v - 4},${v - 10})`; x.fillRect(u, y, r, r);
      }
      return texOf(c, true);
    });
    const gravelMat = new THREE.MeshStandardMaterial({ color: GRAVEL[circuit.theme] || '#b0a898', map: gravelMaps.map,
      normalMap: gravelMaps.normal, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 1 });
    const gAcc = new Acc();
    for (const o of [-1, 1]) {
      const si = sideIx(o), z = zone[si], t = zoneT[si];
      const outerL = WALL - 0.9;
      gAcc.add(band(T, (k) => {
        const out = outerL + 0.5 * barOff[si][k] / TYRE_BACK;     // up to the tyre wall's belt where there is one
        const inner = hw + 1.45 + (1 - t[k]) * (out - 1.6 - hw - 1.45);
        // the bed sits just under the floodlight pools (lights.js, y 0.05) so they light it; the lip stands proud
        return [[o * (inner - 0.05), 0.0, 0], [o * (inner + 0.12), 0.09, 0.06], [o * (inner + 0.4), 0.042, 0.14],
          [o * (out - 0.2), 0.042, (out - inner) / 3], [o * out, 0.0, (out - inner + 0.2) / 3]];
      }, 3, (k) => z[k] === 2 && t[k] > 0.02));
    }
    if (gAcc.count) { const gm = new THREE.Mesh(gAcc.geo(), gravelMat); gm.receiveShadow = true; scene.add(gm); }
    if (!lo) {   // PERF: not on Low
      const sAcc = new Acc();
      for (const o of [-1, 1]) {
        const si = sideIx(o), z = zone[si], t = zoneT[si];
        sAcc.add(band(T, (k) => {
          const out = WALL - 0.9 + 0.5 * barOff[si][k] / TYRE_BACK, inner = hw + 1.45 + (1 - t[k]) * (out - 1.6 - hw - 1.45);
          const a0 = hw + KERB_W * kerbRamp[k] + 0.05;
          return [[o * Math.min(a0, inner - 0.3), 0.014, 0], [o * (inner + 0.02), 0.014, 1]];
        }, 3, (k) => z[k] === 2 && t[k] > 0.02));
      }
      if (sAcc.count) {
        const sm = new THREE.Mesh(sAcc.geo(), new THREE.MeshStandardMaterial({ color: GRAVEL[circuit.theme] || '#b0a898', map: spillTex, transparent: true,
          depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
        sm.receiveShadow = true; sm.renderOrder = 1; scene.add(sm);
      }
    }

    // asphalt run-off with a painted strip next to the kerb
    const roTex = cached('runoff-asphalt', () => canvasTex(256, 256, (c, w, h) => {
      noise(c, w, h, '#4a4c50', 50, 22000);
      for (let i = 0; i < 6; i++) { c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(R(0, w), R(0, h), R(30, 90), R(30, 90)); }
    }));
    const paintTex = canvasTex(64, 128, (c, w, h) => {
      c.fillStyle = theme.kerb[1]; c.fillRect(0, 0, w, h);
      c.fillStyle = theme.kerb[0];
      for (let y = -h; y < h * 2; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y + 30); c.lineTo(w, y + 62); c.lineTo(0, y + 32); c.fill(); }
      for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(0,0,0,${R(0.03, 0.1)})`; c.fillRect(R(0, w), R(0, h), 2, 2); }
    });
    const roMat = asphaltDetail(new THREE.MeshStandardMaterial({ map: roTex, normalMap: AS.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95 }), { amount: 1.2 });
    aggWet.push(roMat.userData.uWet);
    const paintMat = new THREE.MeshStandardMaterial({ map: paintTex, roughness: 0.6 });
    wetMats.push([roMat, 0.95, 0.4], [paintMat, 0.6, 0.2]);
    const rAcc = new Acc(), pAcc = new Acc();
    for (const o of [-1, 1]) {
      const si = sideIx(o), z = zone[si], t = zoneT[si];
      const keep = (k) => z[k] === 1 && t[k] > 0.02;
      const pIn = (k) => hw + 0.04 + (KERB_W - 0.04) * kerbRamp[k];
      pAcc.add(band(T, (k) => [[o * pIn(k), 0.028, 0], [o * (pIn(k) + 1.2 * t[k] + 0.01), 0.028, 1]], 3, keep));
      rAcc.add(band(T, (k) => {
        const a = pIn(k) + 1.2 * t[k], b = a + 0.01 + (WALL - 0.4 - a) * t[k];
        return [[o * a, 0.024, 0], [o * b, 0.024, (b - a) / 7]];
      }, 7, keep));
    }
    if (rAcc.count) { const m = new THREE.Mesh(rAcc.geo(), roMat); m.receiveShadow = true; scene.add(m); }
    if (pAcc.count) { const m = new THREE.Mesh(pAcc.geo(), paintMat); m.receiveShadow = true; scene.add(m); }
  }

  // Barriers. Concrete (theme colours) along the start straight and on street / floodlit circuits;
  // armco rails on posts on countryside circuits, over a low painted sill.
  const wallH = street ? 1.4 : 1.1;
  const barrierTex = canvasTex(128, 64, (c, w, h) => {
    c.fillStyle = theme.barrier[1]; c.fillRect(0, 0, w, h);
    c.fillStyle = theme.barrier[0]; c.fillRect(0, 0, w / 2, h);
    c.fillStyle = '#1b1d22'; c.fillRect(0, h * 0.78, w, h * 0.22);
    for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(0,0,0,${R(0.02, 0.07)})`; c.fillRect(R(0, w), R(0, h), 2, 2); }
    c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(w - 1, 0, 1, h);
  });
  const barrierMat = new THREE.MeshStandardMaterial({ map: barrierTex, side: THREE.DoubleSide, roughness: 0.8 });
  const concrete = (k) => !armcoTheme || Math.min(T.s[k], T.L - T.s[k]) < 260;
  const postSpots = [];                // [x, z, height, yaw] for one instanced mesh of steel posts
  // PITS: the barrier mesh is built once the pit lane is placed (further down), so it can leave the gaps
  // where the pit entry and exit roads cross it. pitGapK[side][k] = 1 in a gap.
  const pitGapK = [new Uint8Array(n), new Uint8Array(n)];
  const buildBarriers = () => {
    const acc = new Acc();
    for (const o of [-1, 1]) {
      const gap = pitGapK[sideIx(o)];
      acc.add(wall(T, (k) => barLat(o, k), wallH, 8, (k) => concrete(k) && !gap[k]));
      if (armcoTheme) acc.add(wall(T, (k) => barLat(o, k), 0.3, 8, (k) => !concrete(k) && !gap[k]));
    }
    const m = new THREE.Mesh(acc.geo(), barrierMat);
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
  };
  const wallTop = (k) => (concrete(k) ? wallH : 1.06);
  if (armcoTheme) {
    const armco = cached('armco', () => {
      const W = 256, H = 64, col = makeCanvas(W, H), c = col.getContext('2d'), hc = makeCanvas(W, H), h = hc.getContext('2d');
      // the W-beam profile across the rail (canvas y): crest, groove, crest
      for (let y = 0; y < H; y++) {
        const t = y / (H - 1), prof = Math.cos(t * Math.PI * 2) * 0.5 + 0.5;            // 1 at the edges and middle... a W
        const w2 = 0.5 + 0.5 * Math.cos((t - 0.25) * Math.PI * 4);
        const v = 150 + w2 * 70 | 0;
        c.fillStyle = `rgb(${v},${v + 3},${v + 6})`; c.fillRect(0, y, W, 1);
        const hv = 60 + w2 * 160 | 0; h.fillStyle = `rgb(${hv},${hv},${hv})`; h.fillRect(0, y, W, 1);
        void prof;
      }
      for (let i = 0; i < 1500; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${R(0.03, 0.08)})`; c.fillRect(R(0, W), R(0, H), 2, 1); }
      // splice and bolts every 4 m section (u spans 4 m)
      c.fillStyle = 'rgba(30,30,30,.6)'; c.fillRect(0, 0, 3, H);
      for (const x of [10, 128]) for (const y of [16, 48]) { c.fillStyle = '#555a60'; c.beginPath(); c.arc(x, y, 2.5, 0, 6.283); c.fill(); }
      return { map: texOf(col, true), normal: texOf(normalFromHeight(hc, 4), false) };
    });
    const railMat = new THREE.MeshStandardMaterial({ map: armco.map, normalMap: armco.normal, metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide });
    useSkyEnv(railMat, 0.6);
    const acc = new Acc();
    for (const o of [-1, 1]) for (const y0 of [0.42, 0.76]) acc.add(wall(T, (k) => barLat(o, k) - o * 0.1, 0.3, 4, (k) => !concrete(k), y0));
    const rails = new THREE.Mesh(acc.geo(), railMat);
    rails.castShadow = !lo; rails.receiveShadow = true; scene.add(rails);   // PERF: Low: no rail shadows (the lap-long mesh is drawn whole in the shadow pass)
    const every = Math.max(1, Math.round((lo ? 6 : 2.5) * m1));   // PERF: Low 4 -> 6
    for (const o of [-1, 1]) for (let k = 0; k < n; k += every) if (!concrete(k)) {   // (no pit gap is ever on armco: it is near the start)
      const l = barLat(o, k) + o * 0.05;
      postSpots.push([T.px[k] + T.nx[k] * l, T.pz[k] + T.nz[k] * l, 1.08, T.ang[k]]);
    }
  }
  let tyreInfo = null;
  // Tyre walls: stacked tyres two rows deep (one on street and Low) behind a coloured conveyor belt.
  if (tyreZones.length) {
    const tyreTex = cached('tyres', () => canvasTex(128, 256, (c, w, h) => {
      // four tyres per stack: rounded shoulders, a tread band with blocks, a seam where two tyres touch, and
      // sidewalls greyed by sun and dust (some tyres older than others)
      for (let t = 0; t < 4; t++) {
        const y0 = t * 64, age = Math.random() * 0.12, g = c.createLinearGradient(0, y0, 0, y0 + 64);
        g.addColorStop(0, '#030303'); g.addColorStop(0.12, '#1c1c1d'); g.addColorStop(0.3, '#2b2b2c'); g.addColorStop(0.5, '#262627');
        g.addColorStop(0.7, '#2b2b2c'); g.addColorStop(0.88, '#1a1a1b'); g.addColorStop(1, '#030303');
        c.fillStyle = g; c.fillRect(0, y0, w, 64);
        c.fillStyle = `rgba(150,145,135,${age})`; c.fillRect(0, y0 + 6, w, 52);
        for (let x = 0; x < w; x += 8) { c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(x, y0 + 22, 3, 20); c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(x + 4, y0 + 24, 2, 16); }
        for (const yy of [19, 44]) { c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(0, y0 + yy, w, 2); }
        for (let i = 0; i < 80; i++) { c.fillStyle = `rgba(120,110,95,${R(0.05, 0.2)})`; c.fillRect(R(0, w), y0 + R(4, 60), R(1, 4), 1); }
      }
    }));
    const geo = new THREE.CylinderGeometry(0.3, 0.3, 0.92, lo ? 8 : 12, 1);   // PERF: 8 sides on Low
    if (lo) dropGroups(geo, [2]);   // PERF: Low: no bottom cap (on the ground, never seen): 24 triangles, not 32
    geo.translate(0, 0.46, 0);
    // dark caps: vertex colours (white on the sides, near-black on top/bottom)
    const cols = [], nrm = geo.attributes.normal;
    // caps: dark, darkest in the middle (the hollow of the top tyre)
    const tp = geo.attributes.position;
    for (let v = 0; v < nrm.count; v++) { const cap = Math.abs(nrm.getY(v)) > 0.9 ? (Math.hypot(tp.getX(v), tp.getZ(v)) < 0.05 ? 0.015 : 0.22) : 1; cols.push(cap, cap, cap); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const rows = street || lo ? 1 : 2, spots = [];
    for (const zt of tyreZones) {
      const s0 = T.s[wrapK(zt.k0 + 2)], s1 = s0 + (zt.len - 4) * T.ds;
      for (let r = 0; r < rows; r++) for (let s = s0 + r * 0.31; s < s1; s += 0.62) {
        const p = at(s, zt.o * (WALL + 0.17 + r * 0.6));
        spots.push([p.x, p.z, zt.o * p.nx, zt.o * p.nz]);   // + outward normal (FEEL: squash direction)
      }
    }
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: tyreTex, vertexColors: true, roughness: 0.92 }), spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), cc = new THREE.Color();
    spots.forEach(([x, z], i) => {
      q.setFromAxisAngle(up, Math.random() * 6.28);
      m4.compose(p.set(x, 0, z), q, sc.set(1, R(0.97, 1.03), 1)); inst.setMatrixAt(i, m4);
      inst.setColorAt(i, cc.setScalar(R(0.8, 1.1)));
    });
    inst.castShadow = !lo; inst.receiveShadow = true; scene.add(inst);   // PERF: Low: no tyre-wall shadows (every tyre on the lap was drawn in the shadow pass)
    tyreInfo = { inst, spots };   // FEEL: effects.js squashes these on a hit
    // the belt across their front face, where the physics wall is
    const beltTex = canvasTex(128, 32, (c, w, h) => {
      c.fillStyle = theme.barrier[0]; c.fillRect(0, 0, w / 2, h);
      c.fillStyle = theme.barrier[1]; c.fillRect(w / 2, 0, w / 2, h);
      c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(0, 0, w, 2); c.fillRect(0, h - 3, w, 3);
      c.fillStyle = 'rgba(0,0,0,.35)'; for (let x = 8; x < w; x += 32) for (const y of [9, 23]) c.fillRect(x, y, 3, 3);
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(w - 2, 0, 2, h);
    });
    const acc = new Acc();
    for (const zt of tyreZones) {
      const inZ = new Set(); for (let j = 2; j < zt.len - 2; j++) inZ.add(wrapK(zt.k0 + j));
      acc.add(wall(T, (k) => zt.o * (WALL - 0.13), 0.6, 2.4, (k) => inZ.has(k), 0.08));
    }
    const belt = new THREE.Mesh(acc.geo(), new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.75, side: THREE.DoubleSide }));
    belt.castShadow = true; belt.receiveShadow = true; scene.add(belt);
  }
  const fenceRailMat = new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide });
  // Street circuits: catch fence all the way round, on posts
  if (street) {
    const fenceTex = canvasTex(64, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h); c.strokeStyle = 'rgba(200,205,210,0.8)'; c.lineWidth = 1.5;
      for (let i = -64; i < 128; i += 10) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 64, 64); c.stroke(); c.beginPath(); c.moveTo(i + 64, 0); c.lineTo(i, 64); c.stroke(); }
    });
    const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.05 });
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(wall(T, (k) => barLat(s, k) + s * 0.3, 3.2, 3), fenceMat);
      f.position.y = wallH; scene.add(f);
    }
    if (!lo) {   // a tube along the top and a tension cable half-way up (Medium/High)
      const acc = new Acc();
      for (const o of [-1, 1]) for (const [y, h] of [[wallH + 3.14, 0.07], [wallH + 1.6, 0.025]]) acc.add(wall(T, (k) => barLat(o, k) + o * 0.3, h, 3, null, y));
      scene.add(new THREE.Mesh(acc.geo(), fenceRailMat));
    }
    const every = Math.max(1, Math.round((lo ? 8 : 4) * m1));
    for (const o of [-1, 1]) for (let k = 0; k < n; k += every) {
      const l = barLat(o, k) + o * 0.32;
      postSpots.push([T.px[k] + T.nx[k] * l, T.pz[k] + T.nz[k] * l, wallH + 3.3, T.ang[k]]);
    }
  }

  // Start / finish line: chequered band painted across the full width
  const checker = canvasTex(512, 64, (c, w, h) => {
    const N = 28, sq = w / N;
    for (let x = 0; x < N; x++) for (let y = 0; y < 2; y++) {
      c.fillStyle = (x + y) % 2 ? '#141414' : '#f4f4f4'; c.fillRect(x * sq, y * (h / 2), sq + 0.5, h / 2);
    }
  }, false);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_WIDTH, 1.6),
    new THREE.MeshStandardMaterial({ map: checker, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  line.rotation.x = -Math.PI / 2;
  line.rotation.z = -T.ang[0] + Math.PI / 2;
  line.position.set(T.px[0], 0.034, T.pz[0]);
  line.receiveShadow = true;
  scene.add(line);
  // Grid boxes: painted brackets with slot numbers, one per grid slot (src/grid.js: 10 + 8k m behind the line, lat ±3.5)
  {
    const NS = GRID_SLOTS;
    const gridTex = cached('gridnums', () => canvasTex(128 * NS, 128, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      for (let s = 0; s < NS; s++) {
        const x0 = s * 128;
        c.fillStyle = 'rgba(245,245,245,0.95)';
        c.fillRect(x0 + 8, 6, 112, 9);                 // front bar (top of the cell = forward)
        c.fillRect(x0 + 8, 6, 8, 44); c.fillRect(x0 + 112, 6, 8, 44);
        c.font = 'bold 58px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(s + 1), x0 + 64, 82);
      }
    }, false));
    const acc = new Acc();
    for (let k = 0; k < NS; k++) {
      const { i, lat } = gridSlot(T, k), y = 0.034;
      const cxg = T.px[i] + T.nx[i] * lat, czg = T.pz[i] + T.nz[i] * lat, tx = T.tx[i], tz = T.tz[i], nx = T.nx[i], nz = T.nz[i];
      const P = (a, b) => [cxg + tx * a + nx * b, y, czg + tz * a + nz * b];
      // the cell: forward = +v, driver's right = +u; covers 0.6 .. 3.4 m ahead of the car's centre
      const a0 = 0.6, a1 = 3.4, b = 1.4;
      acc.quad(P(a0, -b), P(a0, b), P(a1, b), P(a1, -b), k / NS, 0, (k + 1) / NS, 1);
    }
    const g = acc.geo();
    if (g.attributes.normal.getY(0) < 0) { const a = g.index.array; for (let t = 0; t < a.length; t += 3) { const q = a[t + 1]; a[t + 1] = a[t + 2]; a[t + 2] = q; } const nn = g.attributes.normal.array; for (let t = 0; t < nn.length; t++) nn[t] = -nn[t]; }
    const grid = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: gridTex, transparent: true, roughness: 0.6, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    grid.renderOrder = 2; grid.receiveShadow = true; scene.add(grid);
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
  // Cast concrete (formwork seams, stains, rain streaks, contact shade) and corrugated sheet roofs with a dark
  // underside: structureDetail in materials.js; the boxes carry uvs in metres (metricBoxUV).
  const standMat = structureDetail(new THREE.MeshStandardMaterial({ color: 0xa3a39e, roughness: 0.93 }), { lift: 1.3, panel: 5.5, roofY: 9.3 });
  const seatMat = new THREE.MeshStandardMaterial({ color: theme.barrier ? theme.barrier[0] : '#1f4fa3', roughness: 0.8 });
  const roofMat = structureDetail(new THREE.MeshStandardMaterial({ color: 0xc4c8cd, roughness: 0.5, metalness: 0.35 }), { sheet: true });
  const fanSpots = [];
  const placedStands = [];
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
  const tmp = new THREE.Vector3(), standAcc = new Acc(), seatAcc = new Acc(), roofAcc = new Acc();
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
    // merged per material across every stand (three draw calls in all): stepped concrete terraces closed by a back
    // wall and side walls, coloured seat rows, a roof on posts every ~11 m with a painted fascia along its edge
    const stand = new THREE.Object3D();
    stand.position.set(px, 0, pz);
    const yaw = -T.ang[i] + (side > 0 ? 0 : Math.PI);
    stand.rotation.y = yaw;
    stand.updateMatrixWorld(true);
    const M = stand.matrixWorld, bx = (acc, w, h, d, x, y, z) => acc.add(metricBoxUV(new THREE.BoxGeometry(w, h, d), w, h, d, x, y).translate(x, y, z), M);
    for (let r = 0; r < 5; r++) {
      bx(standAcc, len, 1.3, 2.4, 0, 0.65 + r * 1.3, r * 2.4);
      bx(seatAcc, len, 0.12, 0.3, 0, 1.36 + r * 1.3, r * 2.4 - 1.05);           // painted step nose
      bx(seatAcc, len, 0.45, 0.1, 0, 1.52 + r * 1.3, r * 2.4 + 0.5);            // seat backs behind the fans
    }
    bx(standAcc, len, 9.3, 0.3, 0, 4.65, 11.0);                                  // back wall
    for (const x of [-len / 2 - 0.15, len / 2 + 0.15]) bx(standAcc, 0.3, 7.2, 12.4, x, 3.6, 4.9);   // side walls
    bx(roofAcc, len + 2, 0.4, 14, 0, 9.5, 4.8);
    bx(seatAcc, len + 2.1, 1.0, 0.2, 0, 9.35, -2.25);                           // fascia
    // rounded capping along the top of the fascia and a drip edge under it: the roof line reads as a finished
    // edge instead of a cut slab (same material, no extra draw call)
    seatAcc.add(new THREE.CylinderGeometry(0.16, 0.16, len + 2.3, 10, 1).rotateZ(Math.PI / 2).translate(0, 9.86, -2.25), M);
    bx(standAcc, len + 2, 0.16, 0.5, 0, 8.78, -1.95);
    const posts = Math.max(2, Math.round(len / 11) + 1);
    for (let p = 0; p < posts; p++) bx(roofAcc, 0.35, 9.3, 0.35, -len / 2 + p * len / (posts - 1), 4.65, 10.7);
    placedStands.push({ i, side, len });
    for (let r = 0; r < 5; r++) {
      for (let x = -len / 2 + 0.8; x < len / 2 - 0.6; x += rnd(0.75, 1.1)) {
        if (Math.random() < 0.12) continue;                       // a few empty seats
        tmp.set(x, 1.3 * (r + 1), r * 2.4 - 0.2).applyMatrix4(stand.matrixWorld);
        fanSpots.push({ x: tmp.x, y: tmp.y, z: tmp.z, yaw });
      }
    }
  }
  for (const [acc, m] of [[standAcc, standMat], [seatAcc, seatMat], [roofAcc, roofMat]]) if (acc.count) {
    const mesh = new THREE.Mesh(acc.geo(), m); mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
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
  // ---------- Catch fences, pits, timing tower, hoardings ----------
  // stretches in front of each grandstand, per side
  const standK = [new Uint8Array(n), new Uint8Array(n)];
  for (const st of placedStands) { const half = Math.round((st.len / 2 + 14) * m1); for (let j = -half; j <= half; j++) standK[sideIx(st.side)][wrapK(st.i + j)] = 1; }
  // Catch fence above the barrier in front of the grandstands (street circuits have one all round).
  // Posts everywhere; the see-through mesh only on Medium and High. PITS: built after the pit lane is placed,
  // with no fence over the pit entry / exit gaps.
  const buildFence = () => { if (!street && placedStands.length) {
    if (!lo) {
      const fenceTex = cached('fence-mesh', () => {
        const t = canvasTex(64, 64, (c, w, h) => {
          c.clearRect(0, 0, w, h); c.strokeStyle = 'rgb(196,202,208)'; c.lineWidth = 2;
          for (let i = -64; i < 128; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 64, 64); c.stroke(); c.beginPath(); c.moveTo(i + 64, 0); c.lineTo(i, 64); c.stroke(); }
        });
        t.repeat.set(1, 3.2 / 1.6);
        return t;
      });
      const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, alphaTest: 0.45, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.5 });
      const acc = new Acc();
      for (const o of [-1, 1]) acc.add(wall(T, (k) => barLat(o, k) + o * 0.22, 3.2, 1.6, (k) => standK[sideIx(o)][k] === 1 && !pitGapK[sideIx(o)][k], 1.0));
      if (acc.count) scene.add(new THREE.Mesh(acc.geo(), fenceMat));
      const rAcc = new Acc();   // top tube and a tension cable
      for (const o of [-1, 1]) for (const [y, h] of [[4.13, 0.07], [2.6, 0.025]]) rAcc.add(wall(T, (k) => barLat(o, k) + o * 0.22, h, 3, (k) => standK[sideIx(o)][k] === 1 && !pitGapK[sideIx(o)][k], y));
      if (rAcc.count) scene.add(new THREE.Mesh(rAcc.geo(), fenceRailMat));
    }
    const every = Math.max(1, Math.round(3 * m1));
    for (const o of [-1, 1]) for (let k = 0; k < n; k += every) if (standK[sideIx(o)][k] && !pitGapK[sideIx(o)][k]) {
      const l = barLat(o, k) + o * 0.25;
      postSpots.push([T.px[k] + T.nx[k] * l, T.pz[k] + T.nz[k] * l, 4.25, T.ang[k]]);
    }
  } };

  // Pit lane and garages beside the start straight, on whichever side is free of grandstands.
  const bodyAcc = new Acc();               // light-grey painted structures (garages, roof, tower column)
  // painted cladding: panel joints every 3 m, faint streaks, dark soffits and contact shade (structureDetail)
  const bodyMat = structureDetail(new THREE.MeshStandardMaterial({ color: 0xd3d7de, roughness: 0.75 }), { lift: 3, panel: 3, stains: 0.5 });
  const yawQ = (ang) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -ang);
  const boxAt = (acc, w, h, d, x, y, z, ang) => acc.add(metricBoxUV(new THREE.BoxGeometry(w, h, d), w, h, d, 0, y), new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), yawQ(ang), new THREE.Vector3(1, 1, 1)));
  const PL = 110, PIT_IN = WALL + 0.25, PIT_FRONT = WALL + 9.2, PIT_D = 12;
  let pit = null;
  for (const [o, sc] of [[-1, 25], [1, 25], [-1, 115], [1, 115], [-1, -140], [1, -140]]) {
    const c = at(sc);
    let ok = true;
    for (let a = -PL / 2 - 20; a <= PL / 2 + 20 && ok; a += 4) if (Math.abs(T.curvS[at(sc + a).k]) > 0.0016) ok = false;
    for (let a = -PL / 2 - 10; a <= PL / 2 + 10 && ok; a += 10) for (const l of [WALL + 3, PIT_FRONT, PIT_FRONT + PIT_D + 2]) {
      const x = c.x + c.tx * a + c.nx * o * l, z = c.z + c.tz * a + c.nz * o * l;
      if (clearance(T, x, z) < WALL + 1.5) ok = false;
    }
    for (const st of placedStands) if (ok && st.side === o && sDist(st.i, c.k) < PL / 2 + st.len / 2 + 8) ok = false;
    if (ok) { pit = { o, sc, c }; break; }
  }
  const pitK = new Uint8Array(n);
  const lampMatsExtra = [];
  // PITS: gaps in the pit wall where the entry and exit roads cross it, then the barriers themselves
  const pitGeo = pit && pitGeometry(T, { side: pit.o, s: pit.sc, len: PL, front: PIT_FRONT });
  if (pitGeo) for (let k = 0; k < n; k++) if (pitGeo.inGap(pitGeo.rel(T.s[k]))) pitGapK[sideIx(pit.o)][k] = 1;
  buildBarriers(); buildFence();
  if (pit) {
    const { o, sc, c } = pit, ang = Math.atan2(c.tz, c.tx);
    const k0 = at(sc - PL / 2 - 30).k, k1 = at(sc + PL / 2 + 30).k;
    for (let k = k0; k !== k1; k = (k + 1) % n) pitK[k] = 1;
    // lane surface: worn asphalt with the pit-lane line and a dashed fast-lane line baked in
    const laneTex = cached('pitlane', () => canvasTex(256, 256, (cx, w, h) => {
      noise(cx, w, h, '#45474b', 50, 22000);
      cx.fillStyle = '#ececec'; cx.fillRect(28, 0, 5, h);
      for (let y = 0; y < h; y += 64) cx.fillRect(150, y, 4, 34);
      for (let i = 0; i < 5; i++) { cx.fillStyle = 'rgba(0,0,0,.12)'; cx.fillRect(R(40, 240), R(0, h), R(10, 40), R(20, 60)); }
    }));
    const laneW = PIT_FRONT - PIT_IN;
    const rel = (k) => { let d = T.s[k] - (((sc % T.L) + T.L) % T.L); if (d > T.L / 2) d -= T.L; if (d < -T.L / 2) d += T.L; return d; };
    const lane = new THREE.Mesh(band(T, (k) => {
      const e = clamp01((PL / 2 + 30 - Math.abs(rel(k))) / 25);           // narrows into the wall at both ends
      const w = 0.3 + (laneW - 0.3) * sstep(e);
      return [[o * PIT_IN, 0.02, 0], [o * (PIT_IN + w), 0.02, w / laneW]];
    }, 8, (k) => pitK[k] === 1), asphaltDetail(new THREE.MeshStandardMaterial({ map: laneTex, roughness: 0.9 })));
    aggWet.push(lane.material.userData.uWet);
    lane.receiveShadow = true; scene.add(lane);
    wetMats.push([lane.material, 0.9, 0.35]);
    // garage block, its roof overhang, and the garage fronts (open doors, lit inside after dark)
    const mid = PIT_FRONT + PIT_D / 2, GD = lo ? 0 : 2.6, GH = 4.26;   // Medium/High: garage bays recessed GD metres
    if (GD) {
      const upMid = PIT_FRONT + PIT_D / 2, loMid = PIT_FRONT + GD + (PIT_D - GD) / 2;
      boxAt(bodyAcc, PL, 8 - GH, PIT_D, c.x + c.nx * o * upMid, GH + (8 - GH) / 2, c.z + c.nz * o * upMid, ang);
      boxAt(bodyAcc, PL, GH, PIT_D - GD, c.x + c.nx * o * loMid, GH / 2, c.z + c.nz * o * loMid, ang);
    } else boxAt(bodyAcc, PL, 8, PIT_D, c.x + c.nx * o * mid, 4, c.z + c.nz * o * mid, ang);
    boxAt(bodyAcc, PL + 3, 0.4, 3.4, c.x + c.nx * o * (PIT_FRONT - 1.4), 8.2, c.z + c.nz * o * (PIT_FRONT - 1.4), ang);
    const gar = cached('garage', () => {
      const W = 384, H = 256, col = makeCanvas(W, H), x = col.getContext('2d'), em = makeCanvas(W, H), e = em.getContext('2d');
      x.fillStyle = '#e4e7ec'; x.fillRect(0, 0, W, H); e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
      // upper floor glass band
      x.fillStyle = '#2b3a4c'; x.fillRect(0, 22, W, 64);
      const gg = x.createLinearGradient(0, 22, 0, 86); gg.addColorStop(0, 'rgba(160,190,220,.45)'); gg.addColorStop(1, 'rgba(160,190,220,0)');
      x.fillStyle = gg; x.fillRect(0, 22, W, 64);
      x.fillStyle = '#9aa2ad'; for (let i = 0; i <= W; i += 32) x.fillRect(i - 1, 22, 3, 64);
      e.fillStyle = '#ffe9c4'; for (let i = 0; i < W; i += 32) if (Math.random() < 0.7) e.fillRect(i + 3, 26, 26, 56);
      x.fillStyle = '#c3c8cf'; x.fillRect(0, 92, W, 8);
      // two garages per tile: open door, lit white interior, tool cabinets, half-raised shutter
      for (const g0 of [16, 208]) {
        x.fillStyle = '#f1f2f4'; x.fillRect(g0, 118, 160, 138);
        x.fillStyle = '#d0d4da'; x.fillRect(g0, 200, 160, 56);
        x.fillStyle = '#3a3f47'; x.fillRect(g0 + 6, 160, 40, 40); x.fillRect(g0 + 114, 160, 40, 40);
        x.fillStyle = '#c62828'; x.fillRect(g0 + 8, 164, 36, 4); x.fillRect(g0 + 116, 164, 36, 4);
        x.fillStyle = '#6e7580'; x.fillRect(g0, 118, 160, 22);
        for (let y = 118; y < 140; y += 4) { x.fillStyle = '#5b616b'; x.fillRect(g0, y, 160, 1); }
        x.fillStyle = '#8f96a0'; x.fillRect(g0 - 6, 112, 6, 144); x.fillRect(g0 + 160, 112, 6, 144);
        e.fillStyle = '#d8dce2'; e.fillRect(g0, 140, 160, 116);
        x.fillStyle = '#20252c'; x.fillRect(g0 + 50, 100, 60, 14);
        e.fillStyle = '#7fd0ff'; e.fillRect(g0 + 52, 102, 56, 10);
      }
      return { map: texOf(col, true), em: texOf(em, true) };
    });
    const front = new THREE.MeshStandardMaterial({ map: gar.map, emissive: 0xffffff, emissiveMap: gar.em, emissiveIntensity: 0.15, roughness: 0.6 });
    lampMatsExtra.push([front, 0.15, 1.0]);
    const fa = new Acc();
    // right as seen from the track: viewer looks along o*n, right = (-dz, dx) of that look direction
    const lx = c.nx * o, lz = c.nz * o, rx = -lz, rz = lx;
    const G = (a, y) => [c.x + lx * (PIT_FRONT - 0.03) + rx * a, y, c.z + lz * (PIT_FRONT - 0.03) + rz * a];
    if (!GD) fa.quad(G(-PL / 2, 0), G(PL / 2, 0), G(PL / 2, 7.9), G(-PL / 2, 7.9), 0, 0, PL / 12, 1);
    else {
      // the upper floor on the front face; the garage level is open: a lit back wall GD metres in (the same
      // artwork, so its painted pillars line up with the real ones), pillars between the bays, an epoxy floor,
      // light strips on the ceiling, and tool cabinets and tyre stacks in every bay
      const vG = 1 - 118 / 256;
      fa.quad(G(-PL / 2, GH), G(PL / 2, GH), G(PL / 2, 7.9), G(-PL / 2, 7.9), 0, vG, PL / 12, 1);
      const B = (a, y, d) => [c.x + lx * (PIT_FRONT + d) + rx * a, y, c.z + lz * (PIT_FRONT + d) + rz * a];
      fa.quad(B(-PL / 2, 0, GD - 0.01), B(PL / 2, 0, GD - 0.01), B(PL / 2, GH, GD - 0.01), B(-PL / 2, GH, GD - 0.01), 0, 0, PL / 12, vG);
      // ceiling light strips: a bright spot of the artwork (the lit interior) on thin quads facing down
      const lu = 96 / 384, lv = 1 - 210 / 256;
      for (let a = -PL / 2 + 3; a < PL / 2; a += 6) for (const d of [0.7, 1.8]) {
        const y = GH - 0.02;
        fa.quad(B(a - 1.6, y, d - 0.08), B(a - 1.6, y, d + 0.08), B(a + 1.6, y, d + 0.08), B(a + 1.6, y, d - 0.08), lu, lv, lu + 0.001, lv + 0.001);
      }
      const pm = (a, d) => [c.x + lx * (PIT_FRONT + d) + rx * a, c.z + lz * (PIT_FRONT + d) + rz * a];
      for (let a = -PL / 2; a <= PL / 2 + 0.01; a += 6) { const [x, z] = pm(Math.min(PL / 2 - 0.5, Math.max(-PL / 2 + 0.5, a)), GD / 2); boxAt(bodyAcc, 1.0, GH, GD, x, GH / 2, z, ang); }
      { const [x, z] = pm(0, GD / 2); boxAt(bodyAcc, PL, 0.02, GD, x, 0.01, z, ang); }
      const props = new Acc(), tyreG = new THREE.CylinderGeometry(0.31, 0.31, 0.95, 10);
      for (let a = -PL / 2 + 3; a < PL / 2 - 1; a += 6) {
        const [cx1, cz1] = pm(a - 1.6, GD - 0.35), [cx2, cz2] = pm(a + 1.7, GD - 0.45), [cx3, cz3] = pm(a + 1.0, GD - 0.45);
        boxAt(props, 1.3, 1.0, 0.55, cx1, 0.5, cz1, ang);
        boxAt(props, 1.3, 0.05, 0.6, cx1, 1.02, cz1, ang);
        props.add(tyreG, new THREE.Matrix4().makeTranslation(cx2, 0.48, cz2));
        props.add(tyreG, new THREE.Matrix4().makeTranslation(cx3, 0.48, cz3));
      }
      const pmesh = new THREE.Mesh(props.geo(), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.7 }));
      pmesh.receiveShadow = true; scene.add(pmesh);
    }
    const fm = new THREE.Mesh(fa.geo(), front); fm.receiveShadow = true; scene.add(fm);
    // PITS: entry and exit roads across the run-off, from the track edge to the fast lane (pits.js geometry)
    if (pitGeo) {
      const g = pitGeo, RW = 2.3;
      const road = new THREE.Mesh(band(T, (k) => {
        const r = g.rel(T.s[k]), m = r < 0 ? g.mEntry(r) : g.mExit(r);
        return [[o * (m - RW), 0.03, 0], [o * (m + RW), 0.03, 0.55]];
      }, 8, (k) => { const r = g.rel(T.s[k]); return (r >= g.rE0 - 1 && r <= g.rE1 + 3) || (r >= g.rX0 - 3 && r <= g.rX1 + 1); }), asphaltDetail(lane.material.clone()));
      aggWet.push(road.material.userData.uWet);
      road.material.polygonOffset = true; road.material.polygonOffsetFactor = -1; road.material.polygonOffsetUnits = -1;
      road.receiveShadow = true; scene.add(road);
      wetMats.push([road.material, 0.9, 0.35]);
    }
  }

  // Timing tower near the line: a column with a position list. setTower(lines) redraws it.
  let tower = null;
  {
    const spots = [];
    if (pit) spots.push([pit.o, pit.sc - PL / 2 - 12], [pit.o, pit.sc + PL / 2 + 12]);
    spots.push([1, -15], [-1, -15], [1, 60], [-1, 60], [1, -60], [-1, -60]);
    for (const [o, s0] of spots) {
      const p = at(s0, o * (WALL + 5));
      if (clearance(T, p.x, p.z) < WALL + 3) continue;
      if (placedStands.some((st) => st.side === o && sDist(st.i, p.k) < st.len / 2 + 6)) continue;
      tower = { o, s0, p }; break;
    }
    if (tower) {
      const { o, p } = tower, ang = Math.atan2(p.tz, p.tx);
      boxAt(bodyAcc, 1.1, 17.2, 1.1, p.x, 8.6, p.z, ang);
      // face oncoming cars and the track
      let Nx = -p.tx * 0.75 - p.nx * o * 0.66, Nz = -p.tz * 0.75 - p.nz * o * 0.66; const l = Math.hypot(Nx, Nz); Nx /= l; Nz /= l;
      const cv = makeCanvas(256, 752), ctx = cv.getContext('2d');
      const tex = texOf(cv, true, false); tex.anisotropy = 4;
      const short = circuit.name.toUpperCase();
      tower.draw = (lines) => {
        ctx.fillStyle = '#0a0c11'; ctx.fillRect(0, 0, 256, 752);
        const lum = (h) => { const c = new THREE.Color(h); return 0.3 * c.r + 0.6 * c.g + 0.1 * c.b; };
        ctx.fillStyle = theme.barrier.slice().sort((a, b) => lum(a) - lum(b))[0]; ctx.fillRect(0, 0, 256, 84);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = 'bold 22px Arial, sans-serif'; ctx.fillText('APEX LINE', 128, 26);
        let fs = 26; ctx.font = `bold ${fs}px Arial, sans-serif`;
        while (ctx.measureText(short).width > 236 && fs > 12) { fs--; ctx.font = `bold ${fs}px Arial, sans-serif`; }
        ctx.fillText(short, 128, 60);
        ctx.textAlign = 'left';
        // one row per grid slot (12 rows of 54 px under the header)
        const ROWS = Math.max(GRID_SLOTS, 10), rh = Math.floor((752 - 96) / ROWS), fs0 = Math.min(30, Math.round(rh * 0.5));
        for (let r = 0; r < ROWS; r++) {
          const y = 96 + r * rh, txt = lines && lines[r] != null ? String(lines[r]) : '', mid = y + (rh - 4) / 2;
          ctx.fillStyle = r % 2 ? '#12151c' : '#171b24'; ctx.fillRect(0, y, 256, rh - 4);
          ctx.fillStyle = r === 0 ? '#e0b400' : '#e9edf2'; ctx.fillRect(6, y + 5, 44, rh - 14);
          ctx.fillStyle = '#0a0c11'; ctx.font = `bold ${fs0}px Arial, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(String(r + 1), 28, mid);
          ctx.textAlign = 'left'; ctx.fillStyle = '#f4f6f8';
          let f2 = fs0; ctx.font = `bold ${f2}px Arial, sans-serif`;
          while (ctx.measureText(txt).width > 192 && f2 > 12) { f2--; ctx.font = `bold ${f2}px Arial, sans-serif`; }
          ctx.fillText(txt, 58, mid);
        }
        tex.needsUpdate = true;
      };
      tower.draw(null);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 10.6), new THREE.MeshBasicMaterial({ map: tex }));
      panel.position.set(p.x + Nx * 1.0, 11.8, p.z + Nz * 1.0);
      panel.rotation.y = Math.atan2(Nx, Nz);
      panel.name = 'timing-tower';
      scene.add(panel);
    }
  }
  if (bodyAcc.count) {
    const body = new THREE.Mesh(bodyAcc.geo(), bodyMat);
    body.castShadow = true; body.receiveShadow = true; scene.add(body);
  }

  // Advertising hoardings: original made-up names and abstract logos drawn on one canvas atlas.
  // Free-standing boards behind the barrier on the straights, plus panels on the concrete pit wall.
  {
    const COLS = 2, ROWS = 8, CW = 512, CH = 64;
    const region = (circuit.region || '').split(',')[0].trim().toUpperCase();
    const designs = [
      [circuit.name.toUpperCase(), theme.barrier[0], '#ffffff', 'ring'],
      ['APEX LINE', '#111317', '#ffffff', 'chevron'],
      [`${region} GRAND PRIX`, '#f4f4f4', '#15171c', 'flag'],
      ['ZEPHRANE', '#0d3b66', '#ffffff', 'ring'],
      ['OKTAVIRO', '#f4d35e', '#1a1a1a', 'tri'],
      ['LUMENTAR', '#1b998b', '#ffffff', 'sun'],
      ['VESKARO', '#e84855', '#ffffff', 'chevron'],
      ['QUIRANO', '#2d3047', '#f5f5f5', 'hex'],
      ['TORVELLA', '#ff9b42', '#1a1a1a', 'wave'],
      ['BRISKANO', '#3d5a80', '#ffffff', 'diamond'],
      ['HALVORNE', '#f1f1f1', '#2d6a4f', 'stripes'],
      ['NUVARIQ', '#6a4c93', '#ffffff', 'dots'],
      ['KAVELLO', '#121212', '#f4d35e', 'bolt'],
      ['RACE SAFE · RESPECT THE MARSHALS', '#f6f6f6', '#c62828', 'none'],
      [(circuit.venue || circuit.name).toUpperCase(), theme.barrier[1], '#15171c', 'ring'],
    ];
    const atlas = canvasTex(CW * COLS, CH * ROWS, (c) => {
      designs.forEach(([txt, bg, fg, logo], i) => {
        const x0 = (i % COLS) * CW, y0 = Math.floor(i / COLS) * CH;
        c.save(); c.beginPath(); c.rect(x0, y0, CW, CH); c.clip();
        c.fillStyle = bg; c.fillRect(x0, y0, CW, CH);
        c.fillStyle = fg; c.strokeStyle = fg; c.lineWidth = 4;
        const lx = x0 + 36, ly = y0 + CH / 2;
        if (logo === 'ring') { c.beginPath(); c.arc(lx, ly, 18, 0, 6.283); c.stroke(); c.beginPath(); c.arc(lx, ly, 8, 0, 6.283); c.fill(); }
        if (logo === 'tri') { c.beginPath(); c.moveTo(lx - 18, ly + 16); c.lineTo(lx, ly - 18); c.lineTo(lx + 18, ly + 16); c.closePath(); c.fill(); }
        if (logo === 'sun') { for (let a = 0; a < 12; a++) { c.beginPath(); c.moveTo(lx, ly); c.lineTo(lx + Math.cos(a * 0.5236) * 22, ly + Math.sin(a * 0.5236) * 22); c.stroke(); } c.beginPath(); c.arc(lx, ly, 9, 0, 6.283); c.fill(); }
        if (logo === 'chevron') for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(lx - 18 + k * 13, ly - 16); c.lineTo(lx - 6 + k * 13, ly); c.lineTo(lx - 18 + k * 13, ly + 16); c.stroke(); }
        if (logo === 'hex') { c.beginPath(); for (let a = 0; a < 6; a++) c.lineTo(lx + Math.cos(a * 1.047) * 19, ly + Math.sin(a * 1.047) * 19); c.closePath(); c.stroke(); }
        if (logo === 'wave') { c.beginPath(); for (let t = -20; t <= 20; t += 2) c.lineTo(lx + t, ly + Math.sin(t * 0.3) * 8); c.stroke(); }
        if (logo === 'diamond') { c.beginPath(); c.moveTo(lx, ly - 20); c.lineTo(lx + 16, ly); c.lineTo(lx, ly + 20); c.lineTo(lx - 16, ly); c.closePath(); c.fill(); }
        if (logo === 'stripes') for (let k = 0; k < 4; k++) c.fillRect(lx - 20 + k * 11, ly - 18, 6, 36);
        if (logo === 'dots') for (let k = 0; k < 9; k++) { c.beginPath(); c.arc(lx - 14 + (k % 3) * 14, ly - 14 + Math.floor(k / 3) * 14, 4.5, 0, 6.283); c.fill(); }
        if (logo === 'bolt') { c.beginPath(); c.moveTo(lx + 6, ly - 22); c.lineTo(lx - 12, ly + 3); c.lineTo(lx, ly + 3); c.lineTo(lx - 6, ly + 22); c.lineTo(lx + 12, ly - 3); c.lineTo(lx, ly - 3); c.closePath(); c.fill(); }
        if (logo === 'flag') for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if ((a + b) % 2) c.fillRect(lx - 18 + a * 9, ly - 18 + b * 9, 9, 9);
        const tx0 = logo === 'none' ? x0 + 16 : x0 + 70, room = x0 + CW - 16 - tx0;
        let fs = 40; c.font = `900 ${fs}px Arial, Helvetica, sans-serif`;
        while (c.measureText(txt).width > room && fs > 14) { fs--; c.font = `900 ${fs}px Arial, Helvetica, sans-serif`; }
        c.textBaseline = 'middle'; c.textAlign = logo === 'none' ? 'center' : 'left';
        c.fillText(txt, logo === 'none' ? x0 + CW / 2 : tx0, ly + 2);
        c.restore();
      });
      // last cell: dark grey for backs and legs
      c.fillStyle = '#2a2d33'; c.fillRect((COLS - 1) * CW, (ROWS - 1) * CH, CW, CH);
    }, false);
    const cellUV = (i) => { const cx = i % COLS, cy = Math.floor(i / COLS); return [cx / COLS, 1 - (cy + 1) / ROWS, (cx + 1) / COLS, 1 - cy / ROWS]; };
    const dark = cellUV(COLS * ROWS - 1), darkU = (dark[0] + dark[2]) / 2, darkV = (dark[1] + dark[3]) / 2;
    const acc = new Acc();
    let di = 0;
    const panel = (p, o, len, y0, y1, lat, legs) => {
      // viewer on the track looks along o*n; their right is (-lz, lx)
      const lx = p.nx * o, lz = p.nz * o, rx = -lz, rz = lx;
      const cxp = p.x + p.nx * (lat - 0), czp = p.z + p.nz * (lat - 0);
      const Q = (a, y, back = 0) => [cxp + rx * a + lx * back, y, czp + rz * a + lz * back];
      const [u0, v0, u1, v1] = cellUV(di++ % designs.length);
      acc.quad(Q(-len / 2, y0), Q(len / 2, y0), Q(len / 2, y1), Q(-len / 2, y1), u0, v0, u1, v1);
      if (legs) {
        const from = acc.count;
        acc.quad(Q(len / 2, y0, 0.06), Q(-len / 2, y0, 0.06), Q(-len / 2, y1, 0.06), Q(len / 2, y1, 0.06), 0, 0, 1, 1);
        for (const a of [-len / 2 + 0.6, len / 2 - 0.6]) {
          const q = Q(a, 0, 0.1);
          acc.add(new THREE.BoxGeometry(0.1, y0 + 0.05, 0.1).translate(0, (y0 + 0.05) / 2, 0), new THREE.Matrix4().makeTranslation(q[0], 0, q[2]));
        }
        acc.flatUV(from, darkU, darkV);
      }
    };
    const step = hi ? 46 : lo ? 90 : 64, BL = 8;
    const y0 = street ? 1.5 : 1.18, y1 = y0 + 1.05;
    let side = 1;
    for (let s = 30; s < T.L - 30; s += step) {
      side = -side;
      for (const o of [side, -side]) {
        let ok = true;
        for (const a of [-BL / 2, 0, BL / 2]) {
          const q = at(s + a);
          if (Math.abs(T.curvS[q.k]) > 0.005 || standK[sideIx(o)][q.k] || (pitK[q.k] && pit && pit.o === o) || barOff[sideIx(o)][q.k] > 0) ok = false;
          const w = at(s + a, o * (WALL + 1.3));
          if (ok && clearance(T, w.x, w.z) < WALL + 0.9) ok = false;
        }
        if (tower && sDist(at(s).k, tower.p.k) < 12 && tower.o === o) ok = false;
        if (!ok) continue;
        const p = at(s);
        panel(p, o, BL, y0, y1, o * (WALL + 1.3), true);
        break;
      }
    }
    // pit-wall panels on the concrete start straight (facing the track, on the wall's face)
    if (!lo) for (let s = -200; s < 200; s += 16) for (const o of [-1, 1]) {
      const p = at(s);
      if (!concrete(p.k) || barOff[sideIx(o)][p.k] > 0 || Math.abs(T.curvS[p.k]) > 0.003 || Math.abs(s) < 8) continue;
      if (pitGapK[sideIx(o)][at(s - 3).k] || pitGapK[sideIx(o)][at(s + 3).k]) continue;   // PITS: no panel over a gap
      panel(p, o, 6, 0.14, 0.86, o * (WALL - 0.03), false);
    }
    if (acc.count) {
      const boards = new THREE.Mesh(acc.geo(), new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.55, side: THREE.DoubleSide,
        emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: 0 }));
      boards.castShadow = true; boards.receiveShadow = true; scene.add(boards);
      lampMatsExtra.push([boards.material, 0, 0.32]);
    }
  }

  // Distance boards before the heavy braking zones and chevrons round the slow corners (trackside.js), kept out of the pits
  {
    const avoid = (s0, o) => !!pit && o === pit.o && (() => { const d = Math.abs(s0 - T.s[pit.c.k]); return Math.min(d, T.L - d) < PL / 2 + 55; })();
    const signs = buildTrackside(scene, T, { runs, barLat, lo, WALL, clearance: (x, z) => clearance(T, x, z), avoid });
    for (const m of signs.mats) lampMatsExtra.push([m, 0, 0.45]);
    // marshal posts with LED flag panels, camera towers, pit-wall stands and a big screen (furniture.js)
    if (!theme.space) {
      const fur = buildFurniture(scene, T, { runs, barLat, WALL, hw, lo, hi, clearance: (x, z) => clearance(T, x, z), avoid,
        stands: placedStands, pit: pit && { o: pit.o, c: pit.c, len: PL }, name: circuit.name, wallH });
      for (const e of fur.mats) lampMatsExtra.push(e);
    }
  }
  // Footbridges over the longest straights, clear of the start, the pits and other parts of the circuit (trackside.js)
  {
    const pitS = pit ? T.s[pit.c.k] : null;
    const avoid = (s0) => { const d0 = Math.min(s0, T.L - s0); if (d0 < 220) return true;
      if (pitS == null) return false; const d = Math.abs(s0 - pitS); return Math.min(d, T.L - d) < PL / 2 + 90; };
    buildBridges(scene, T, { WALL, lo, avoid, max: lo ? 1 : 2, name: circuit.name, colors: [theme.barrier[0], '#ffffff'],
      clear: (x, z) => clearance(T, x, z) > WALL + 2.5 });   // its own track is WALL + 3.5 away
  }

  // Steel posts (armco, catch fences): one instanced mesh
  if (postSpots.length) {
    const geo = new THREE.BoxGeometry(0.09, 1, 0.12); geo.translate(0, 0.5, 0);
    if (lo) dropGroups(geo, [2, 3]);   // PERF: Low: four sides only (the 9 x 12 cm top and the buried bottom): 8 triangles, not 12
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x7d838c, metalness: 0.5, roughness: 0.5 }), postSpots.length);
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    postSpots.forEach(([x, z, h, ang], i) => { m4.compose(p.set(x, 0, z), yawQ(ang), sc.set(1, h, 1)); inst.setMatrixAt(i, m4); });
    inst.castShadow = hi; inst.receiveShadow = true; scene.add(inst);
  }

  // space circuits: alien spectators (aliens.js) in place of people, and their own scenery (space.js)
  // CROWDVAR: fans dress for the place (opts.region) and wear the teams' colours (opts.teamAccents pairs with teamColors)
  const crowd = theme.aliens ? buildAliens(scene, fanSpots, theme.aliens, { teamColors: opts.teamColors })
    : buildCrowd(scene, fanSpots, opts.teamColors?.length ? opts.teamColors : [0xff6a13, 0x0fb5a6, 0x1d3f9a, 0xd6336c], { region: circuit.theme, teamAccents: opts.teamAccents });
  const space = theme.space ? buildSpaceWorld(scene, T, circuit, theme, { cx, cz, span, minX, maxX, minZ, maxZ, WALL, ground, placedStands }) : null;
  if (space) updaters.push((dt) => space.update(dt));
  const lmCtx = { cx, cz, span, minX, maxX, minZ, maxZ, WALL, clearance: (x, z) => clearance(T, x, z) };
  const local = theme.landmarks ? buildLandmarks(scene, T, circuit, theme, lmCtx) : null;
  if (lmCtx.tunnel) createTunnelLights(scene, T, lmCtx.tunnel, { width: 2 * (WALL + 0.7) });   // lit road under the tunnel lamps
  if (local) updaters.push((dt) => local.update(dt, sky.state.night));

  // Floodlight towers (lit as the light fades)
  const lampMats = [], floodSpots = [];
  if (theme.floodlights || circuit.timeOfDay === 'night') {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x8a8f98, metalness: 0.5, roughness: 0.5 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xfff4d8, emissiveIntensity: 0 });
    lampMats.push(lampMat);
    // towers every ~75 m, alternating sides, so the light pools overlap and no stretch of the lap is left dark;
    // poles and lamp heads are instanced (two draw calls however long the lap). Heads tilt down toward the track.
    const pole = new THREE.CylinderGeometry(0.25, 0.35, 16, 6), head = new THREE.BoxGeometry(2.6, 1.2, 0.5);
    const every = Math.round(75 / T.ds), towers = [];
    for (let i = 0, k = 0; i < T.n; i += every, k++) {
      const side = k % 2 ? 1 : -1, lat = side * (WALL + 3);
      const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
      if (clearance(T, x, z) < WALL + 1.5) continue;
      towers.push({ x, z, i, side });
      floodSpots.push({ x, z, i, side });
    }
    // extra towers on the outside of every corner, each with a pool of light across the run-off (trackside.js)
    const cl = buildCornerLights(scene, T, { runs, WALL, hw, barLat, clearance: (x, z) => clearance(T, x, z), towers });
    for (const sp of cl.spots) { towers.push(sp); floodSpots.push(sp); }
    updaters.push(() => cl.setNight(sky.state.night));
    if (towers.length) {
      const poles = new THREE.InstancedMesh(pole, poleMat, towers.length), heads = new THREE.InstancedMesh(head, lampMat, towers.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      towers.forEach(({ x, z, i, side }, k) => {
        poles.setMatrixAt(k, m4.compose(p.set(x, 8, z), q.identity(), one));
        e.set(0, -T.ang[i], 0, 'YXZ'); q.setFromEuler(e);
        const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -side * 0.35);
        heads.setMatrixAt(k, m4.compose(p.set(x, 16.2, z), q.multiply(tilt), one));
      });
      poles.castShadow = !lo; scene.add(poles, heads);
    }
  }
  const trackLights = createTrackLights(scene, T, floodSpots);   // light pools, spot lights, vehicle lights (lights.js)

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
  const trunkGeo = new THREE.CylinderGeometry(tr.kind === 'palm' ? 0.22 : 0.35, tr.kind === 'palm' ? 0.32 : 0.5, trunkH, 6, 1, lo);   // PERF: open-ended on Low (ends hidden in the ground and the crown)
  let leafGeo, leafY;
  if (tr.kind === 'pine') {
    leafY = trunkH + 4;
    if (lo) leafGeo = new THREE.ConeGeometry(3, 8, 7);
    else {   // three stacked tiers of drooping boughs, not one cone (same 8 m envelope)
      const acc = new Acc(), M4 = (y) => new THREE.Matrix4().makeTranslation(0, y, 0);
      acc.add(new THREE.ConeGeometry(3.2, 4.6, 9), M4(-1.7)).add(new THREE.ConeGeometry(2.45, 4, 9), M4(0.6)).add(new THREE.ConeGeometry(1.55, 3.4, 8), M4(2.3));
      leafGeo = acc.geo();
    }
  }
  else if (tr.kind === 'palm') { leafGeo = palmFronds(lo ? 3 : 6, lo ? 7 : 9); leafY = trunkH; }   // PERF: half the frond triangles on Low
  else if (tr.kind === 'eucalypt') { leafGeo = new THREE.IcosahedronGeometry(3, 0); leafGeo.scale(1.2, 0.8, 1.2); leafY = trunkH + 1.5; }
  else if (tr.kind === 'banyan') { leafGeo = new THREE.IcosahedronGeometry(3.4, lo ? 0 : 1);   // PERF: 20-triangle crown on Low
    leafGeo.scale(2, 0.75, 2); leafY = trunkH + 2.2; }
  else if (tr.kind === 'umbrella') { leafGeo = new THREE.CylinderGeometry(4.2, 3.2, 1.6, lo ? 7 : 9); leafY = trunkH + 0.8; }   // PERF: 7 sides on Low
  else { leafGeo = new THREE.IcosahedronGeometry(3.4, lo ? 0 : 1); leafY = trunkH + 2.6; }   // PERF: 20-triangle crown on Low
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: tr.kind === 'eucalypt' ? 0xcfc5b4 : 0x5a3d22 }), N);
  // self-shading: crowns darken toward their base and underside (vertex colour x the instance colour)
  {
    leafGeo.computeBoundingBox();
    const P = leafGeo.attributes.position, y0 = leafGeo.boundingBox.min.y, y1 = leafGeo.boundingBox.max.y, cols = new Float32Array(P.count * 3);
    for (let v = 0; v < P.count; v++) { const t = (P.getY(v) - y0) / Math.max(0.01, y1 - y0), c = 0.6 + 0.5 * Math.sqrt(t); cols[v * 3] = cols[v * 3 + 1] = cols[v * 3 + 2] = c; }
    leafGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const leaves = new THREE.InstancedMesh(leafGeo, windSway(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, flatShading: true, side: tr.kind === 'palm' ? THREE.DoubleSide : THREE.FrontSide }),
    tr.kind === 'palm' ? { amp: 0.35, ref: 3, base: -0.5, freq: 1.3, flutter: 0.08 } : { amp: 0.22, ref: 4, base: -3, freq: 0.9 }), N);
  leaves.castShadow = detail().post === 'high';   // tree shadows only on High (thousands of instances)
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
  trunks.castShadow = detail().post === 'high';   // tree shadows only on High (thousands of instances)
  scene.add(trunks, leaves);
  // a second, smaller clump on broadleaf trees so canopies are lumpy, not single balls
  if (tr.kind !== 'pine' && tr.kind !== 'palm' && tr.kind !== 'umbrella') {
    // (Medium/High: a third clump on the opposite side, higher up, so the crown reads as several masses of leaves)
    const leaves2 = new THREE.InstancedMesh(leafGeo, leaves.material, placed), leaves3 = new THREE.InstancedMesh(leafGeo, leaves.material, placed);
    const mm = new THREE.Matrix4(), pp = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3(), p0 = new THREE.Vector3();
    for (let k = 0; k < placed; k++) {
      trunks.getMatrixAt(k, mm); mm.decompose(p0, qq, ss);
      const tsc = ss.x, a = Math.random() * 6.283, off = 2.2 * tsc;
      pp.set(p0.x + Math.cos(a) * off, (leafY - 0.8) * tsc, p0.z + Math.sin(a) * off);
      ss.setScalar(tsc * rnd(0.55, 0.75));
      mm.compose(pp, qq, ss); leaves2.setMatrixAt(k, mm);
      leaves.getColorAt(k, col); leaves2.setColorAt(k, col.offsetHSL(0, 0, -0.05));
      const b = a + Math.PI + rnd(-0.6, 0.6), off3 = 1.7 * tsc;
      pp.set(p0.x + Math.cos(b) * off3, (leafY + 0.9) * tsc, p0.z + Math.sin(b) * off3);
      ss.setScalar(tsc * rnd(0.5, 0.65));
      mm.compose(pp, qq, ss); leaves3.setMatrixAt(k, mm);
      leaves.getColorAt(k, col); leaves3.setColorAt(k, col.offsetHSL(0.005, 0.02, 0.04));   // sunlit top clump
    }
    leaves2.castShadow = leaves3.castShadow = detail().post === 'high';   // tree shadows only on High (thousands of instances)
    if (detail().post !== 'low') scene.add(leaves2, leaves3);
  }

  // Verge detail: grass tufts and stones beyond the barriers (not on street circuits)
  if (!theme.street && theme.tufts !== false) {
    const tuftGeo = grassClump(lo ? 4 : 5, 0.38, 0.85, 11); tuftGeo.translate(0, -0.03, 0);   // PERF: 5 blades = the old cone's 5 triangles; 4 on Low
    // PERF: Low: an 8-triangle stone (the dodecahedron is 36)
    const stoneGeo = lo ? new THREE.OctahedronGeometry(0.5, 0).rotateY(0.4) : new THREE.DodecahedronGeometry(0.45, 0); stoneGeo.scale(1, 0.55, 0.8);
    const NT = Math.round(6000 * detail().tufts), NS = Math.round(700 * detail().tufts);
    const tuftBase = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    // blades are seen from both sides but lit as the lawn: keep the (upward) normal on back faces too
    tuftBase.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\nnormal *= faceDirection;\n#endif'); };
    tuftBase.customProgramCacheKey = () => 'apex-blades';
    const tuftMat = windSway(tuftBase, { amp: 0.05, ref: 0.8, base: 0, freq: 1.7 });
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, NT);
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
    stones.castShadow = !lo;   // PERF: Low: stones cast no shadow
    scene.add(tufts, stones);
    // Medium/High: smaller clumps in the grass run-off between the verge and the barrier, thickest toward the
    // barrier where the mowers don't reach, none on gravel, asphalt run-off or the pit roads.
    if (!lo) {
      const NC = Math.round(Math.min(9000, T.L * 1.6) * detail().tufts), cg = grassClump(6, 0.2, 0.32, 23);
      const clumps = new THREE.InstancedMesh(cg, tuftMat, NC);
      const pitS = pit ? T.s[pit.c.k] : null;
      let nc = 0, tries3 = 0;
      while (nc < NC && tries3 < NC * 6) {
        tries3++;
        const k = Math.floor(Math.random() * n), o = Math.random() < 0.5 ? -1 : 1, si = sideIx(o);
        if (zone[si][k] && zoneT[si][k] > 0) continue;
        if (pitS != null && o === pit.o && sDist(k, pit.c.k) < PL / 2 + 70) continue;
        const inner = hw + (kerbRamp[k] > 0 ? KERB_W : 0) + 2.2, outer = WALL + barOff[si][k] - 0.5;
        if (outer <= inner) continue;
        const f = Math.sqrt(Math.random()), lat = o * (inner + (outer - inner) * f);   // denser toward the barrier
        const x = T.px[k] + T.nx[k] * lat + rnd(-0.5, 0.5), z = T.pz[k] + T.nz[k] * lat + rnd(-0.5, 0.5);
        if (clearance(T, x, z) < hw + 2) continue;                                      // another part of the lap nearby
        q.setFromAxisAngle(p3.set(0, 1, 0), Math.random() * 6.283);
        const sc = rnd(0.7, 1.5) * (0.7 + 0.5 * f); sc3.set(sc, sc * rnd(0.8, 1.3), sc);
        m4.compose(p3.set(x, -0.01, z), q, sc3); clumps.setMatrixAt(nc, m4);
        clumps.setColorAt(nc, col.copy(gcol).offsetHSL(rnd(-0.015, 0.03), rnd(-0.08, 0.06), rnd(-0.06, 0.08)));
        nc++;
      }
      clumps.count = nc; clumps.name = 'runoff-grass';
      if (nc) scene.add(clumps);
    }
  }

  let excite = 0.25;
  function update(dt, focus) {
    sky.update(dt, focus);
    crowd.update(dt, excite);
    for (const u of updaters) u(dt);
    const night = sky.state.night;
    setCrowdNight(night);
    for (const m of lampMats) m.emissiveIntensity = night * 2.2;
    for (const m of windowMats) m.emissiveIntensity = 0.05 + night * 0.9;
    for (const [m, base, k] of lampMatsExtra) m.emissiveIntensity = base + night * k;
    if (nightEdgeMat) { nightEdgeMat.opacity = 0.62 * Math.max(0, night - 0.25) / 0.75; nightEdges.visible = nightEdgeMat.opacity > 0.01; }
  }

  // Wet track (0 dry .. 1 soaked): darker, glossier asphalt that reflects the sky, and puddles fading in.
  // Cheap to call every frame: it only touches materials when k moves by more than 0.01.
  let wetK = -1;
  const dryMats = wetMats.map(([m]) => ({ m, color: m.color.clone() }));
  function setWet(k) {
    k = Math.max(0, Math.min(1, +k || 0));
    if (space && space.setWet(k, roadMat)) return;     // dust or ash on the space circuits, not water
    if (wetK >= 0 && Math.abs(k - wetK) <= 0.01 && !(k === 0 && wetK !== 0) && !(k === 1 && wetK !== 1)) return;
    wetK = k;
    const env = sky.envIntensity ?? 1;
    roadMat.color.setScalar(1 - 0.6 * k); roadMat.normalScale.setScalar(0.9 - 0.78 * k);
    roadMat.roughness = 1 - 0.7 * k;
    roadMat.userData.skyEnvScale = 0.4 * k; roadMat.envMapIntensity = env * 0.4 * k;
    wetMats.forEach(([m, rough, dark], i) => { m.roughness = rough * (1 - 0.65 * k); m.color.copy(dryMats[i].color).multiplyScalar(1 - dark * k); });
    for (const u of aggWet) u.value = k;             // damp patches darken and gloss first (materials.js asphaltDetail)
    const pk = Math.max(0, Math.min(1, (k - 0.2) / 0.6));
    puddles.visible = pk > 0.01;
    puddleMat.opacity = 0.7 * pk;
    puddleMat.userData.skyEnvScale = 1.6 * pk; puddleMat.envMapIntensity = env * 1.6 * pk;   // water mirrors the sky
  }
  // Timing tower: up to 12 lines (GRID_SLOTS), one per position (e.g. 'VERNE  +1.2'). Redraws a canvas; call at most ~1/s.
  function setTower(lines) { if (tower) tower.draw(Array.isArray(lines) ? lines : null); }

  // Podium spot (used after the race by podium.js): in the pit lane if there is one, else beside the start
  // straight on whichever side has room. {x, z, tx, tz, nx, nz, o}: o is the side (+1 = right of the track).
  let podium = null;
  if (pit) { const p = at(pit.sc, pit.o * (WALL + 4.2)); podium = { ...p, o: pit.o }; }
  else {
    for (const [o, s0] of [[1, -40], [-1, -40], [1, 40], [-1, 40], [1, -90], [-1, -90]]) {
      const p = at(s0, o * (WALL + 6));
      if (clearance(T, p.x, p.z) >= WALL + 3) { podium = { ...p, o }; break; }
    }
    if (!podium) podium = { ...at(-40, WALL + 6), o: 1 };
  }

  // FEEL hooks (effects.js barrier responses): barrier type and run-off surface at sample k on a side (+1 right)
  const barrierAt = (k, side) => {
    k = wrapK(k | 0);
    if (barOff[sideIx(side)][k] > 0.6) return 'tyres';
    return concrete(k) ? 'concrete' : 'armco';
  };
  const surfaceAt = (k, side) => {
    k = wrapK(k | 0);
    const z = zone[sideIx(side)][k];
    return street || z === 1 ? 'asphalt' : z === 2 && zoneT[sideIx(side)][k] > 0.3 ? 'gravel' : 'grass';
  };
  const feel = { tyres: tyreInfo, barrierAt, surfaceAt };
  scene.userData.track = { setWet, setTower };    // debug / headless checks
  // after-dark lights: call each frame with the race field (see lights.js)
  const updateLights = (cars, focus, rain = 0) => trackLights.update(cars, focus, sky.state.night, Math.max(0, wetK), rain);
  // audio (sfx.js): grandstand slap-echo zones along the lap, and the run-off surface beside the track
  const standZones = placedStands.map(({ i, side, len }) => ({ type: 'stand', s0: T.s[i] - len / 2 - 10, s1: T.s[i] + len / 2 + 10, side, d: WALL + 9,
    x: T.px[i] + T.nx[i] * side * (WALL + 9), z: T.pz[i] + T.nz[i] * side * (WALL + 9) }));
  const surfaceZone = (k, lat) => ['grass', 'runoff', 'gravel'][zone[sideIx(lat)][((k % n) + n) % n]] || 'grass';
  return { sun: sky.sun, lights, sky, update, updateLights, setExcite: (e) => (excite = e), fans: crowd.count, setWet, setTower, podium, feel, userData: { standZones, surfaceAt: surfaceZone, crowd },
    pit: pit && { side: pit.o, s: pit.sc, len: PL, front: PIT_FRONT }, setWeather: (w) => space?.setWeather(w) };
}
