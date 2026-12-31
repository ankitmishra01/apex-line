// Original open-wheel single-seater and driver, built procedurally. Local +X is forward, +Y up, +Z right.
// The origin sits on the road midway between the axles (wheelbase 3.6 m, physics SPECS.WB).
// Size: ~5.6 m long, 2.0 m wide over the tyres, ~1.0 m tall at the airbox.
//
// Shapes are lofted from superellipse cross-sections (tapered nose, sculpted sidepods, engine cover), the wings
// are extruded aerofoil sections, and the livery, race number and tyre sidewalls are drawn on canvas textures.
// Geometry that is the same for every car is built once and shared; only livery materials are per car.
//
// userData used elsewhere: wheels [{pivot, spin, front}], frontWing (Group, hidden when the wing is lost),
// rearLight (material). The cockpit camera in main.js sits at (-0.15, 0.92, 0): that point is inside the
// driver's helmet (all of it closer than the camera's near plane), with the halo and wheel below the eye line.
import * as THREE from '../vendor/three.module.js';
import { useSkyEnv } from './sky.js';

const mat = (color, rough = 0.45, metal = 0.25, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
// Clear-coated paint (and carbon): a glossy lacquer over a semi-metallic base that picks up the sky environment.
// Registered with useSkyEnv so it reflects the sky's environment map (main never sets scene.environment).
const paint = (color, extra = {}, rough = 0.35, metal = 0.2, env = 1) =>
  useSkyEnv(new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, clearcoat: 1, clearcoatRoughness: 0.08, ...extra }), env);
const shiny = (m, scale = 1) => useSkyEnv(m, scale);
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const luma = (c) => (((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114) / 255;

// ---------- geometry helpers ----------

// Catmull-Rom between station values.
const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

// A body lofted along X through superellipse cross-sections.
// stations: [{x, y, z?, w, ht, hb, n?}]: centre height y, half-width w, height above (ht) and below (hb) the
// centre, squareness n (2 = ellipse, 4+ = boxy). Stations are smoothed with Catmull-Rom (sub steps each).
// UVs: u runs along X (0 at the rear end, 1 at the front), v round the section: 0 bottom, 0.25 the +Z side,
// 0.5 the top, 0.75 the -Z side, so a livery canvas can be painted by position.
export function loft(stations, segs = 24, sub = 4, caps = true) {
  const S = [];
  const keys = ['x', 'y', 'z', 'w', 'ht', 'hb', 'n'];
  const st = stations.map((s) => ({ z: 0, n: 2.5, ...s }));
  for (let i = 0; i < st.length - 1; i++) {
    const p0 = st[Math.max(0, i - 1)], p1 = st[i], p2 = st[i + 1], p3 = st[Math.min(st.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, o = {};
      for (const key of keys) o[key] = cr(p0[key], p1[key], p2[key], p3[key], t);
      S.push(o);
    }
  }
  S.push({ ...st[st.length - 1] });
  const x0 = Math.min(...S.map((s) => s.x)), x1 = Math.max(...S.map((s) => s.x));
  const pos = [], uv = [], idx = [];
  const ring = (s) => {
    const out = [];
    for (let j = 0; j <= segs; j++) {
      const t = -Math.PI / 2 + (2 * Math.PI * j) / segs;
      const c = Math.cos(t), sn = Math.sin(t), e = 2 / Math.max(0.5, s.n);
      const z = s.z + s.w * Math.sign(c) * Math.pow(Math.abs(c), e);
      const y = s.y + (sn > 0 ? s.ht : s.hb) * Math.sign(sn) * Math.pow(Math.abs(sn), e);
      out.push([s.x, y, z, (s.x - x0) / (x1 - x0 || 1), j / segs]);
    }
    return out;
  };
  S.forEach((s) => ring(s).forEach(([x, y, z, u, v]) => { pos.push(x, y, z); uv.push(u, v); }));
  const R = segs + 1;
  for (let i = 0; i < S.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
      // winding so normals face outward with X increasing along the stations
      if (S[i + 1].x > S[i].x) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  if (caps) {
    for (const [i, front] of [[0, false], [S.length - 1, true]]) {
      const s = S[i], base = pos.length / 3;
      const r = ring(s);
      pos.push(s.x, s.y, s.z); uv.push((s.x - x0) / (x1 - x0 || 1), 0.5);
      r.forEach(([x, y, z, u, v]) => { pos.push(x, y, z); uv.push(u, v); });
      const fwd = (S[S.length - 1].x > S[0].x) === front;
      for (let j = 0; j < segs; j++) {
        if (fwd) idx.push(base, base + 2 + j, base + 1 + j); else idx.push(base, base + 1 + j, base + 2 + j);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// An aerofoil section in X/Y (leading edge at +X), extruded along Z (span), centred on z = 0.
function aerofoil(chord, thick, camber, span, aoa = 0) {
  const shape = new THREE.Shape();
  const N = 8, up = [], lo = [];
  for (let k = 0; k <= N; k++) {
    const t = k / N, x = chord * (1 - t);               // from the leading edge back
    const th = thick * 2.6 * Math.sqrt(t) * (1 - t) * (0.3 + 0.7 * (1 - t * 0.6));
    const cam = -camber * 4 * t * (1 - t);            // inverted: the bulge is underneath (downforce)
    up.push([x, cam + th * 0.55]); lo.push([x, cam - th * 0.45]);
  }
  shape.moveTo(...up[0]);
  for (let k = 1; k <= N; k++) shape.lineTo(...up[k]);
  for (let k = N - 1; k >= 1; k--) shape.lineTo(...lo[k]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -span / 2);                         // trailing edge at x = 0, leading edge forward at +chord
  g.rotateZ(aoa);                                       // negative: leading edge down
  return g;
}

// Flat side-profile plate [[x, y], ...] of thickness t, centred on z = 0.
function plate(pts, t) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 2 });
  g.translate(0, 0, -t / 2);
  return g;
}

// Superellipse face (for intakes), in the Y/Z plane facing +X.
function superFace(w, h, n = 4, segs = 20) {
  const shape = new THREE.Shape();
  for (let j = 0; j <= segs; j++) {
    const t = (2 * Math.PI * j) / segs, c = Math.cos(t), s = Math.sin(t), e = 2 / n;
    const z = w * Math.sign(c) * Math.pow(Math.abs(c), e), y = h * Math.sign(s) * Math.pow(Math.abs(s), e);
    if (j === 0) shape.moveTo(-z, y); else shape.lineTo(-z, y);
  }
  const g = new THREE.ShapeGeometry(shape);
  g.rotateY(Math.PI / 2);
  return g;
}

// Unit rod along +Y (radius 1, length 1, centred), scaled and aimed by rodBetween.
const ROD = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const _y = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function rodBetween(mesh, a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-3;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_y, _d.multiplyScalar(1 / len));
  mesh.scale.set(r, len, r);
  return mesh;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- canvas textures ----------
function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Wheel face: sidewall with a compound band and lettering, a dark ten-spoke rim and a centre nut. Shared.
let WHEEL_TEX = null;
function wheelTexture() {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  if (WHEEL_TEX) return WHEEL_TEX;
  const [c, x] = canvas(256, 256), C = 128;
  x.fillStyle = '#121212'; x.beginPath(); x.arc(C, C, 128, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#1e1e1e'; x.lineWidth = 3;
  for (const r of [120, 90]) { x.beginPath(); x.arc(C, C, r, 0, Math.PI * 2); x.stroke(); }
  x.strokeStyle = '#f2c230'; x.lineWidth = 5; x.beginPath(); x.arc(C, C, 99, 0, Math.PI * 2); x.stroke(); // compound band
  x.fillStyle = '#d8d8d8'; x.font = 'bold 15px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const a0 of [0, Math.PI]) {                     // lettering round the sidewall
    const word = 'APEX  LINE';
    for (let k = 0; k < word.length; k++) {
      const a = a0 - 0.55 + k * 0.12;
      x.save(); x.translate(C + Math.cos(a) * 110, C + Math.sin(a) * 110); x.rotate(a + Math.PI / 2);
      x.fillText(word[k], 0, 0); x.restore();
    }
  }
  // rim
  const g = x.createRadialGradient(C, C, 10, C, C, 84);
  g.addColorStop(0, '#5a5f66'); g.addColorStop(0.75, '#2b2e33'); g.addColorStop(1, '#8b9097');
  x.fillStyle = g; x.beginPath(); x.arc(C, C, 84, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#0c0d0f'; x.beginPath(); x.arc(C, C, 74, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#6d727a';
  for (let k = 0; k < 10; k++) {
    x.save(); x.translate(C, C); x.rotate((k * Math.PI * 2) / 10);
    x.beginPath(); x.moveTo(-5, 14); x.lineTo(5, 14); x.lineTo(9, 76); x.lineTo(-9, 76); x.closePath(); x.fill();
    x.restore();
  }
  x.fillStyle = '#9aa0a8'; x.beginPath(); x.arc(C, C, 20, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#d23a2a'; x.beginPath(); x.arc(C, C, 9, 0, Math.PI * 2); x.fill();   // wheel nut
  WHEEL_TEX = tex(c);
  return WHEEL_TEX;
}

// Roughness (green) and metalness (blue) for the wheel face: matte rubber sidewall, smooth metallic rim.
let WHEEL_PBR = null;
function wheelPbrTexture() {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  if (WHEEL_PBR) return WHEEL_PBR;
  const [c, x] = canvas(256, 256), C = 128;
  x.fillStyle = 'rgb(0,224,0)'; x.fillRect(0, 0, 256, 256);                             // sidewall: rough 0.88, metal 0
  x.fillStyle = 'rgb(0,77,230)'; x.beginPath(); x.arc(C, C, 84, 0, Math.PI * 2); x.fill(); // rim: rough 0.3, metal 0.9
  x.fillStyle = 'rgb(0,230,0)'; x.beginPath(); x.arc(C, C, 74, 0, Math.PI * 2); x.fill();  // dark holes between spokes
  x.fillStyle = 'rgb(0,77,230)';
  for (let k = 0; k < 10; k++) {
    x.save(); x.translate(C, C); x.rotate((k * Math.PI * 2) / 10);
    x.beginPath(); x.moveTo(-5, 14); x.lineTo(5, 14); x.lineTo(9, 76); x.lineTo(-9, 76); x.closePath(); x.fill();
    x.restore();
  }
  x.beginPath(); x.arc(C, C, 20, 0, Math.PI * 2); x.fill();
  WHEEL_PBR = tex(c, false);                          // data texture: stays linear (no sRGB decode)
  return WHEEL_PBR;
}

// The race number: derived from the livery, not tied to anyone.
const NUMBERS = [7, 12, 19, 21, 28, 36, 42, 58, 64, 71, 86, 93];
function raceNumber(livery) {
  const h = ((livery.main * 2654435761) ^ (livery.accent * 40503) ^ (livery.helmet || 0)) >>> 0;
  return NUMBERS[h % NUMBERS.length];
}
function numberTexture(num, livery, w = 256, h = 160) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(w, h);
  x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f5f5f2';
  const r = h * 0.22;
  x.beginPath(); x.roundRect(w * 0.08, h * 0.08, w * 0.84, h * 0.84, r); x.fill();
  x.fillStyle = luma(livery.accent) < 0.75 ? hex(livery.accent) : hex(livery.main);
  x.font = `italic 900 ${Math.round(h * 0.72)}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), w / 2, h * 0.54);
  return tex(c);
}

// Main body livery: base colour, an accent spine over the top, pinstripes, darker belly, accent nose tip.
function bodyTexture(livery, num) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(1024, 256), W = 1024, H = 256;
  const main = hex(livery.main), acc = hex(livery.accent);
  const pin = luma(livery.accent) > 0.5 ? '#151515' : '#f4f4f0';
  x.fillStyle = main; x.fillRect(0, 0, W, H);
  // canvas row r <-> v = 1 - r / H (flipY): bottom v 0 is the last row
  const row = (v) => (1 - v) * H;
  x.fillStyle = '#1b1c20'; x.fillRect(0, row(0.1), W, row(0) - row(0.1)); x.fillRect(0, row(1), W, row(0.9) - row(1));
  // accent spine over the top, widening toward the cockpit
  x.fillStyle = acc;
  x.beginPath();
  x.moveTo(W * 0.05, row(0.5)); x.lineTo(W * 0.42, row(0.54)); x.lineTo(W * 0.62, row(0.57)); x.lineTo(W, row(0.53));
  x.lineTo(W, row(0.47)); x.lineTo(W * 0.62, row(0.43)); x.lineTo(W * 0.42, row(0.46)); x.closePath(); x.fill();
  x.fillStyle = pin;
  for (const v of [0.585, 0.415]) x.fillRect(W * 0.45, row(v) - 1.5, W * 0.55, 3);
  // side flash on the nose and the engine cover
  x.fillStyle = acc;
  for (const v of [0.25, 0.75]) {
    x.beginPath(); x.moveTo(W * 0.68, row(v) - 10); x.lineTo(W * 0.93, row(v) - 4); x.lineTo(W * 0.93, row(v) + 4); x.lineTo(W * 0.68, row(v) + 10); x.fill();
    x.beginPath(); x.moveTo(W * 0.08, row(v) - 3); x.lineTo(W * 0.32, row(v) - 14); x.lineTo(W * 0.32, row(v) - 4); x.lineTo(W * 0.08, row(v) + 5); x.fill();
  }
  x.fillStyle = acc; x.fillRect(W * 0.965, 0, W * 0.035, H);   // nose tip
  // race number on top of the nose at x = 1.95 m (u = 0.8225), reading from behind: text up = +u, right = +Z
  x.save(); x.translate(W * 0.8225, row(0.5)); x.rotate(Math.PI / 2);
  x.fillStyle = '#f5f5f2'; x.beginPath(); x.roundRect(-30, -14, 60, 28, 8); x.fill();
  x.fillStyle = luma(livery.accent) < 0.75 ? acc : main;
  x.font = 'italic 900 24px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.scale(1, 1); x.fillText(String(num), 0, 1.5);
  x.restore();
  return tex(c);
}

// Sidepod livery: base colour with a rising accent sweep on each outer flank and a dark belly.
function podTexture(livery) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(256, 256), W = 256, H = 256;
  const row = (v) => (1 - v) * H;
  x.fillStyle = hex(livery.main); x.fillRect(0, 0, W, H);
  x.fillStyle = '#1b1c20'; x.fillRect(0, row(0.12), W, row(0) - row(0.12)); x.fillRect(0, row(1), W, row(0.88) - row(1));
  x.fillStyle = hex(livery.accent);
  for (const [v, s] of [[0.25, 1], [0.75, -1]]) {
    x.beginPath();
    x.moveTo(0, row(v - 0.06 * s)); x.lineTo(W * 0.55, row(v - 0.02 * s)); x.lineTo(W, row(v + 0.1 * s));
    x.lineTo(W, row(v + 0.16 * s)); x.lineTo(W * 0.55, row(v + 0.04 * s)); x.lineTo(0, row(v - 0.02 * s)); x.closePath(); x.fill();
  }
  return tex(c);
}

// ---------- shared geometry (built once) ----------
const R = 0.36, XF = 1.8, XR = -1.8;      // wheel radius, axle positions
let G = null;
function shared() {
  if (G) return G;
  G = {};
  // tub + nose + engine cover, one smooth loft (u: -2.36 .. 2.88)
  G.body = loft([
    { x: -2.36, y: 0.42, w: 0.03, ht: 0.03, hb: 0.05, n: 2.5 },
    { x: -2.2, y: 0.42, w: 0.07, ht: 0.07, hb: 0.12, n: 3 },
    { x: -1.8, y: 0.44, w: 0.13, ht: 0.14, hb: 0.22, n: 3 },
    { x: -1.3, y: 0.48, w: 0.2, ht: 0.24, hb: 0.26, n: 3 },
    { x: -0.75, y: 0.5, w: 0.27, ht: 0.27, hb: 0.28, n: 3.2 },
    { x: -0.35, y: 0.44, w: 0.32, ht: 0.17, hb: 0.22, n: 3.5 },
    { x: 0.1, y: 0.44, w: 0.33, ht: 0.15, hb: 0.22, n: 3.5 },
    { x: 0.6, y: 0.47, w: 0.3, ht: 0.16, hb: 0.22, n: 3.2 },
    { x: 1.05, y: 0.48, w: 0.25, ht: 0.16, hb: 0.2, n: 3 },
    { x: 1.55, y: 0.46, w: 0.2, ht: 0.135, hb: 0.15, n: 2.8 },
    { x: 2.05, y: 0.4, w: 0.16, ht: 0.105, hb: 0.1, n: 2.6 },
    { x: 2.5, y: 0.33, w: 0.115, ht: 0.075, hb: 0.065, n: 2.4 },
    { x: 2.8, y: 0.285, w: 0.07, ht: 0.045, hb: 0.04, n: 2.2 },
    { x: 2.88, y: 0.275, w: 0.035, ht: 0.02, hb: 0.02, n: 2 },
  ], 28, 4);
  // airbox / roll hoop over the driver's head, blending into the engine cover
  G.airbox = loft([
    { x: -1.55, y: 0.66, w: 0.06, ht: 0.03, hb: 0.06, n: 2.5 },
    { x: -1.0, y: 0.78, w: 0.12, ht: 0.09, hb: 0.12, n: 2.8 },
    { x: -0.62, y: 0.86, w: 0.15, ht: 0.12, hb: 0.14, n: 3 },
    { x: -0.42, y: 0.9, w: 0.13, ht: 0.1, hb: 0.12, n: 3 },
  ], 20, 3);
  G.intake = superFace(0.085, 0.07, 3.5);
  // sidepods (right side; mirrored by scale.z for the left)
  G.pod = loft([
    { x: -1.7, y: 0.21, z: 0.27, w: 0.05, ht: 0.04, hb: 0.06, n: 3 },
    { x: -1.15, y: 0.26, z: 0.36, w: 0.11, ht: 0.08, hb: 0.11, n: 3.5 },
    { x: -0.5, y: 0.32, z: 0.46, w: 0.18, ht: 0.13, hb: 0.15, n: 4 },
    { x: 0.2, y: 0.36, z: 0.51, w: 0.2, ht: 0.18, hb: 0.17, n: 4.5 },
    { x: 0.7, y: 0.37, z: 0.53, w: 0.18, ht: 0.17, hb: 0.16, n: 4.5 },
    { x: 0.88, y: 0.37, z: 0.53, w: 0.15, ht: 0.14, hb: 0.13, n: 4.5 },
  ], 24, 3);
  G.podInlet = superFace(0.13, 0.11, 4.5);
  // floor: plan-view outline, 3 cm thick, with a raised rear diffuser
  const fl = new THREE.Shape([[1.35, 0.2], [1.1, 0.36], [0.85, 0.72], [-1.45, 0.76], [-1.6, 0.6], [-2.05, 0.52], [-2.05, -0.52],
    [-1.6, -0.6], [-1.45, -0.76], [0.85, -0.72], [1.1, -0.36], [1.35, -0.2]].map(([a, b]) => new THREE.Vector2(a, b)));
  G.floor = new THREE.ExtrudeGeometry(fl, { depth: 0.03, bevelEnabled: false });
  G.floor.rotateX(Math.PI / 2); G.floor.translate(0, 0.085, 0);
  G.diffuser = plate([[-1.6, 0.06], [-2.38, 0.26], [-2.38, 0.29], [-1.6, 0.09]], 1.0);
  G.diffFence = plate([[-1.65, 0.07], [-2.38, 0.27], [-2.38, 0.08]], 0.012);
  // fin on the engine cover
  G.fin = plate([[-0.95, 0.9], [-1.9, 0.79], [-2.12, 0.66], [-1.2, 0.68], [-0.92, 0.82]], 0.014);
  // front wing (local: rear attach point at x = 0, elements reach forward to x = 0.6)
  G.fwMain = aerofoil(0.34, 0.035, 0.02, 1.9, -0.05);
  G.fwFlap1 = aerofoil(0.2, 0.03, 0.015, 0.66, -0.32);
  G.fwFlap2 = aerofoil(0.16, 0.025, 0.012, 0.6, -0.55);
  G.fwPlate = plate([[0.64, 0.0], [0.62, 0.08], [0.4, 0.14], [0.04, 0.19], [-0.04, 0.17], [-0.04, 0.0]], 0.016);
  G.fwPylon = plate([[0.15, 0.05], [0.42, 0.05], [0.3, 0.2], [0.06, 0.2]], 0.014);
  // rear wing
  G.rwMain = aerofoil(0.3, 0.05, 0.03, 0.98, -0.12);
  G.rwFlap = aerofoil(0.2, 0.03, 0.02, 0.98, -0.6);
  G.rwBeam = aerofoil(0.2, 0.03, 0.012, 0.7, -0.15);
  G.rwPlate = plate([[-2.2, 0.62], [-2.24, 0.98], [-2.32, 1.03], [-2.64, 1.03], [-2.64, 0.7], [-2.5, 0.56], [-2.3, 0.54]], 0.016);
  G.rwPlateStripe = plate([[-2.27, 0.965], [-2.32, 1.0], [-2.62, 1.0], [-2.62, 0.975]], 0.02);
  G.rwPylon = plate([[-1.95, 0.5], [-2.12, 0.86], [-2.24, 0.86], [-2.14, 0.5]], 0.02);
  // tyre: tread with rounded shoulders (lathe), the face carries the canvas
  const tyreLathe = (w) => {
    const p = [], hw = w / 2;
    p.push(new THREE.Vector2(R - 0.05, -hw));
    for (let k = 0; k <= 4; k++) { const a = -Math.PI / 2 + (k / 4) * (Math.PI / 2); p.push(new THREE.Vector2(R - 0.035 + Math.cos(a) * 0.035, -hw + 0.035 + Math.sin(a) * 0.035)); }
    for (let k = 0; k <= 4; k++) { const a = (k / 4) * (Math.PI / 2); p.push(new THREE.Vector2(R - 0.035 + Math.cos(a) * 0.035, hw - 0.035 + Math.sin(a) * 0.035)); }
    p.push(new THREE.Vector2(R - 0.05, hw));
    const g = new THREE.LatheGeometry(p, 30);
    g.rotateX(Math.PI / 2);
    return g;
  };
  G.tyreF = tyreLathe(0.3); G.tyreR = tyreLathe(0.4);
  G.face = new THREE.CircleGeometry(R - 0.004, 30);
  G.nut = new THREE.CylinderGeometry(0.035, 0.045, 0.05, 8).rotateX(Math.PI / 2);
  G.upright = new THREE.BoxGeometry(0.12, 0.22, 0.06);
  G.duct = new THREE.BoxGeometry(0.22, 0.14, 0.08);
  // mirrors
  G.mirror = new THREE.SphereGeometry(1, 10, 6); G.mirror.scale(0.04, 0.035, 0.075);
  G.mirrorGlass = new THREE.PlaneGeometry(0.13, 0.055).rotateY(-Math.PI / 2);
  // halo: a tube round the cockpit at shoulder/eye-line height and a centre pillar
  const haloPath = new THREE.CatmullRomCurve3([
    V(-0.36, 0.64, -0.29), V(-0.22, 0.76, -0.3), V(0.05, 0.79, -0.27), V(0.3, 0.775, -0.15), V(0.38, 0.77, 0),
    V(0.3, 0.775, 0.15), V(0.05, 0.79, 0.27), V(-0.22, 0.76, 0.3), V(-0.36, 0.64, 0.29)]);
  G.halo = new THREE.TubeGeometry(haloPath, 28, 0.02, 7, false);
  G.haloPillar = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.38, 0.77, 0), V(0.48, 0.73, 0), V(0.6, 0.64, 0)]), 6, 0.019, 7, false);
  G.cockpitRim = new THREE.TorusGeometry(1, 0.06, 5, 24); G.cockpitRim.rotateX(Math.PI / 2); G.cockpitRim.scale(0.42, 0.5, 0.25);
  G.cockpitHole = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2); G.cockpitHole.scale(0.42, 1, 0.25);
  // driver
  G.helmet = new THREE.SphereGeometry(0.145, 18, 12); G.helmet.scale(1.12, 1, 0.97);
  G.visor = new THREE.SphereGeometry(0.149, 14, 6, Math.PI - 0.85, 1.7, 1.12, 0.55); G.visor.scale(1.12, 1, 0.97);
  G.hStripe = new THREE.TorusGeometry(0.147, 0.022, 4, 18, Math.PI); G.hStripe.scale(1.12, 1, 1);
  G.hStripe2 = new THREE.TorusGeometry(0.147, 0.008, 3, 18, Math.PI); G.hStripe2.scale(1.12, 1, 1);
  G.spoiler = new THREE.BoxGeometry(0.06, 0.025, 0.16);
  G.shoulders = new THREE.SphereGeometry(1, 14, 8); G.shoulders.scale(0.15, 0.09, 0.23);
  G.collar = new THREE.TorusGeometry(0.1, 0.035, 5, 14); G.collar.rotateX(Math.PI / 2);
  G.wheelRim = (() => {                                // steering wheel: rounded-rect frame
    const s = new THREE.Shape(); const w = 0.12, h = 0.06, r = 0.025;
    s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r);
    s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r);
    s.quadraticCurveTo(-w, -h, -w + r, -h);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: false, curveSegments: 3 });
    g.translate(0, 0, -0.0175); g.rotateY(Math.PI / 2);   // face the driver (-X)
    return g;
  })();
  G.grip = new THREE.CylinderGeometry(0.022, 0.022, 0.1, 6);
  G.screen = new THREE.PlaneGeometry(0.07, 0.035).rotateY(-Math.PI / 2);
  G.glove = new THREE.SphereGeometry(0.042, 8, 6); G.glove.scale(1.2, 1, 0.9);
  G.decalNose = new THREE.PlaneGeometry(0.3, 0.19).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2);
  G.decalFin = new THREE.PlaneGeometry(0.34, 0.2);
  return G;
}

// Shared plain materials.
let M = null;
function sharedMats() {
  if (M) return M;
  M = {
    carbon: paint(0x0f1114, { clearcoat: 0.6, clearcoatRoughness: 0.15 }, 0.5, 0.3, 0.4),
    carbon2: paint(0x1a1c20, { clearcoat: 0.8, clearcoatRoughness: 0.1 }, 0.4, 0.4, 0.5), tyre: mat(0x141414, 0.88, 0),
    // wheel face: one texture for sidewall + rim; the rim is metallic and smoother via a metalness/roughness map
    face: shiny(mat(0xffffff, 1, 1, { map: wheelTexture(), roughnessMap: wheelPbrTexture(), metalnessMap: wheelPbrTexture() })),
    metal: shiny(mat(0xb8bcc2, 0.25, 0.9)),
    hole: mat(0x0a0b0d, 0.9, 0), glass: shiny(mat(0x8fa6bb, 0.05, 0.8)), visor: shiny(mat(0x0b1116, 0.05, 0.6)),
    glove: mat(0x1e2024, 0.75, 0.05),
    screen: shiny(new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x2aff7a, emissiveIntensity: 0.6, roughness: 0.05, metalness: 0.6 })),
  };
  return M;
}

function add(parent, geo, m, x = 0, y = 0, z = 0, shadow = false) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  parent.add(mesh);
  return mesh;
}

export function buildCarMesh(livery) {
  const g = new THREE.Group();
  const G = shared(), M = sharedMats();
  const num = raceNumber(livery);
  const body = paint(0xffffff, { map: bodyTexture(livery, num) });
  const podM = paint(0xffffff, { map: podTexture(livery) });
  const main = paint(livery.main);
  const accent = paint(livery.accent, {}, 0.38, 0.2);
  const suit = mat(livery.main, 0.7, 0.05);
  const numTex = numberTexture(num, livery);
  const decal = paint(0xffffff, { map: numTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  // ---- chassis ----
  add(g, G.body, body, 0, 0, 0, true);
  add(g, G.airbox, body, 0, 0, 0, true);
  const intake = add(g, G.intake, M.hole, -0.415, 0.905, 0); intake.scale.set(1, 1, 1);
  add(g, G.fin, body, 0, 0, 0, true);
  add(g, G.floor, M.carbon, 0, 0, 0, true);
  const diff = add(g, G.diffuser, M.carbon, 0, 0, 0); diff.scale.z = 1;
  for (const z of [-0.45, -0.2, 0.2, 0.45]) add(g, G.diffFence, M.carbon, 0, 0, z);
  for (const s of [-1, 1]) {
    const pod = add(g, G.pod, podM, 0, 0, 0, true); pod.scale.z = s;
    add(g, G.podInlet, M.hole, 0.885, 0.375, s * 0.53);
    // mirrors on stalks, glass facing the driver
    const st = new THREE.Mesh(ROD, M.carbon); rodBetween(st, V(0.6, 0.6, s * 0.3), V(0.62, 0.73, s * 0.47), 0.012); g.add(st);
    add(g, G.mirror, main, 0.63, 0.75, s * 0.5);
    add(g, G.mirrorGlass, M.glass, 0.588, 0.75, s * 0.5);
    // nose pylons down to the front wing
    add(g, G.fwPylon, M.carbon, 2.33, 0.08, s * 0.07);
  }
  // cockpit: padded rim and dark opening
  add(g, G.cockpitHole, M.hole, 0.02, 0.622, 0);
  add(g, G.cockpitRim, M.carbon, 0.02, 0.63, 0);
  add(g, G.halo, M.carbon2, 0, 0, 0, true);
  add(g, G.haloPillar, M.carbon2, 0, 0, 0);
  // race number on both sides of the fin (the nose number is painted into the body texture)
  for (const s of [-1, 1]) {
    const fd = add(g, G.decalFin, decal, -1.38, 0.79, s * 0.0085);
    if (s < 0) fd.rotation.y = Math.PI;
  }

  // ---- front wing (group pivots at its rear attach point; drooped / hidden by damage) ----
  const fw = new THREE.Group(); fw.position.set(2.36, 0.09, 0);
  add(fw, G.fwMain, M.carbon, 0.26, 0.0, 0, true);
  for (const s of [-1, 1]) {
    add(fw, G.fwFlap1, accent, 0.13, 0.07, s * 0.6);
    add(fw, G.fwFlap2, M.carbon, 0.02, 0.13, s * 0.63);
    add(fw, G.fwPlate, main, 0, 0, s * 0.96, true);
  }
  g.add(fw);

  // ---- rear wing, beam wing, crash structure light ----
  add(g, G.rwMain, M.carbon, -2.54, 0.84, 0, true);
  add(g, G.rwFlap, accent, -2.63, 0.97, 0, true);
  add(g, G.rwBeam, M.carbon, -2.44, 0.5, 0);
  for (const s of [-1, 1]) { add(g, G.rwPlate, main, 0, 0, s * 0.5, true); add(g, G.rwPlateStripe, accent, 0, 0, s * 0.5); }
  add(g, G.rwPylon, M.carbon, 0, 0, 0);
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x551010, emissive: 0xff1a1a, emissiveIntensity: 0.6 });
  add(g, new THREE.BoxGeometry(0.03, 0.07, 0.14), lightMat, -2.38, 0.42, 0);

  // ---- wheels: pivot (steer) -> spinner (roll); suspension to the chassis ----
  const wheels = [];
  const mkWheel = (x, z, w, front) => {
    const s = Math.sign(z);
    const pivot = new THREE.Group(); pivot.position.set(x, R, z);
    const spin = new THREE.Group();
    const t = add(spin, front ? G.tyreF : G.tyreR, M.tyre, 0, 0, 0, true);
    t.receiveShadow = false;
    const outer = add(spin, G.face, M.face, 0, 0, w / 2 + 0.002); if (s < 0) outer.rotation.y = Math.PI;
    const inner = add(spin, G.face, M.face, 0, 0, -w / 2 - 0.002); if (s > 0) inner.rotation.y = Math.PI;
    if (s < 0) { outer.position.z = -outer.position.z; inner.position.z = -inner.position.z; }
    const nut = add(spin, G.nut, M.metal, 0, 0, s * (w / 2 - 0.012));
    nut.rotation.y = 0;
    pivot.add(spin);
    add(pivot, G.upright, M.carbon, 0, 0, -s * (w / 2 + 0.04));
    if (front) add(pivot, G.duct, M.carbon, -0.02, 0.02, -s * (w / 2 + 0.06));
    g.add(pivot);
    // wishbones (A-arms), push rod and track / toe link
    const hubZ = s * (Math.abs(z) - w / 2 - 0.05), cz = s * (front ? 0.17 : 0.16);
    const arms = [
      [V(x + 0.28, R + 0.15, cz), V(x, R + 0.11, hubZ)], [V(x - 0.24, R + 0.15, cz), V(x, R + 0.11, hubZ)],
      [V(x + 0.3, R - 0.1, cz), V(x, R - 0.13, hubZ)], [V(x - 0.26, R - 0.1, cz), V(x, R - 0.13, hubZ)],
      [V(x, R - 0.11, hubZ * 0.97), V(x - 0.12, R + 0.24, cz)],
      [V(x + (front ? 0.08 : -0.1), R - 0.0, cz), V(x + (front ? 0.08 : -0.1), R - 0.01, hubZ)],
    ];
    for (const [a, b] of arms) { const m = new THREE.Mesh(ROD, M.carbon2); rodBetween(m, a, b, 0.016); g.add(m); }
    wheels.push({ pivot, spin, front });
  };
  mkWheel(XF, 0.85, 0.3, true);
  mkWheel(XF, -0.85, 0.3, true);
  mkWheel(XR, 0.8, 0.4, false);
  mkWheel(XR, -0.8, 0.4, false);

  // ---- driver ----
  const driver = new THREE.Group(); g.add(driver);
  add(driver, G.shoulders, suit, -0.3, 0.66, 0, true);
  add(driver, G.collar, M.carbon, -0.27, 0.74, 0);
  const helmet = new THREE.Group(); helmet.position.set(-0.24, 0.88, 0); driver.add(helmet);
  add(helmet, G.helmet, paint(livery.helmet, {}, 0.3, 0.3), 0, 0, 0, true);
  add(helmet, G.visor, M.visor);
  const hs = add(helmet, G.hStripe, accent); hs.rotation.x = 0;
  const hs2 = add(helmet, G.hStripe2, accent, 0, 0, 0.04); const hs3 = add(helmet, G.hStripe2, accent, 0, 0, -0.04);
  hs2.scale.set(0.98, 0.98, 1); hs3.scale.set(0.98, 0.98, 1);
  add(helmet, G.spoiler, accent, -0.15, 0.08, 0).rotation.z = 0.35;
  // steering wheel with grips and a small display; the gloves hold it
  const swT = new THREE.Group(); swT.position.set(0.34, 0.64, 0); swT.rotation.z = -0.35; driver.add(swT);
  const sw = new THREE.Group(); swT.add(sw);          // turns about the column
  add(sw, G.wheelRim, M.carbon);
  add(sw, G.screen, M.screen, -0.02, 0.01, 0);
  const gloves = [];
  for (const s of [-1, 1]) {
    const gp = add(sw, G.grip, M.carbon, -0.005, 0, s * 0.115);
    gp.rotation.z = 0;
    gloves.push(add(sw, G.glove, M.glove, -0.02, 0.0, s * 0.115));
  }
  // arms: shoulder -> elbow -> glove (re-aimed as the wheel turns)
  const armParts = [-1, 1].map((s) => ({
    s, up: (() => { const m = new THREE.Mesh(ROD, suit); driver.add(m); return m; })(),
    lo: (() => { const m = new THREE.Mesh(ROD, suit); driver.add(m); return m; })(),
  }));

  g.userData.wheels = wheels;
  g.userData.frontWing = fw;
  g.userData.rearLight = lightMat;
  g.userData.steeringWheel = sw; g.userData.steeringTilt = swT;
  g.userData.gloves = gloves;
  g.userData.arms = armParts;
  g.userData.number = num;
  poseArms(g, 0);
  return g;
}

const _g = new THREE.Vector3(), _sh = new THREE.Vector3(), _el = new THREE.Vector3();
function poseArms(mesh, wheelAngle) {
  const d = mesh.userData;
  d.steeringWheel.rotation.x = wheelAngle;
  d.steeringWheel.updateMatrix(); d.steeringTilt.updateMatrix();
  d.arms.forEach((a, k) => {
    _g.copy(d.gloves[k].position).applyMatrix4(d.steeringWheel.matrix).applyMatrix4(d.steeringTilt.matrix);
    _sh.set(-0.3, 0.68, a.s * 0.19);
    _el.set(0.0, 0.6, a.s * 0.25);
    rodBetween(a.up, _sh, _el, 0.045);
    rodBetween(a.lo, _el, _g, 0.038);
  });
}

export function updateCarMesh(mesh, c) {
  mesh.position.set(c.x, c.airY || 0, c.z);
  mesh.rotation.y = -c.h;
  for (const w of mesh.userData.wheels) {
    if (w.front) w.pivot.rotation.y = -c.steer;
    w.spin.rotation.z = -c.wheelRot;
  }
  const d = mesh.userData;
  const wd = c.wingDamage || 0;
  d.frontWing.visible = wd < 0.9;
  d.frontWing.rotation.z = -wd * 0.35;          // a damaged wing droops
  d.frontWing.rotation.x = wd * 0.25;
  d.rearLight.emissiveIntensity = (c.input?.brake || 0) > 0.1 ? 3.5 : 0.6;
  const wa = Math.max(-1.6, Math.min(1.6, (c.steer || 0) * 5));
  if (Math.abs(wa - (d._wa || 0)) > 0.01) { d._wa = wa; poseArms(mesh, wa); }
}
