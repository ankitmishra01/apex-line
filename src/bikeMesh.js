// Original superbike and rider built procedurally. Local +X is forward, +Y up, +Z is the
// rider's right, the same as carMesh.js, so main can swap buildCarMesh/updateCarMesh for these.
//
//   root (position, yaw)
//    └ roll (lean about the tyre contact line; lies on its side when fallen)
//       └ wheelie pivot (rear contact) └ stoppie pivot (front contact) └ susp (suspension pitch / heave)
//          └ body (bike + riding rider) ├ swingarm (rear shock) └ fork lowers in the steering (front fork)
//    └ thrown rider (separate, tumbling, world position from c.rider while c.fallen)
//
// userData for the camera: camHeight (eye height above the road, follows the tuck), camFwd (eye ahead
// of the bike centre), camLean (roll angle for a cockpit camera: the bike's lean plus the rider's lean in),
// eye (world position of the rider's eyes, or null while fallen). rainLight (material, see setRainLights).
// Draw calls: static parts are baked (carMesh.js bake) into one mesh per material per moving group, and the
// posed rider parts are proxies drawn by one rebuilt "skin" mesh (userData.skin): about 39 meshes a bike.
//
// Detail: lofted nose cone with twin headlights and a ram-air intake, rounded fairing flanks and tank with a
// canvas livery, smoked screen and dash, round-profile tyres, split spokes, drilled twin front discs and
// calipers, inverted forks, braced swingarm, chain and sprockets, rear shock, side-exit silencer, tail with
// race numbers. Rider: one-piece leathers in the livery with contrasting panels, aero hump, shoulder, elbow
// and knee armour, knee sliders, gloves, boots with toe sliders, full-face helmet with visor and spoiler.
import * as THREE from '../vendor/three.module.js';
import { poseTyres } from './tyres.js';   // TYRES: deflated / shredded tyres
import { useSkyEnv } from './sky.js';
import { quality } from './quality.js';
import { RAIN, rainPulse, addGrime, addZoneDamage, setRainLights, BLUR_V0, BLUR_V1, bake, mergeGeos, carbonWeave } from './carMesh.js';
import { tyreWearMaterial, poseTyreWear, TYRE_MARK } from './vehicleDetail.js';
import { BodyMotion, Spring, slideAlong, slideTime, RIDER_MU, G as GRAV } from './springs.js';
// Rain lights are one switch for cars and bikes; re-exported here for convenience.
export { setRainLights };

const mat = (color, rough = 0.45, metal = 0.25, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
// Clear-coated paint (and carbon): a glossy lacquer over a mostly dielectric base (metalness 0.06: more made
// the sky wash the livery out to pastel), picking up the sky environment.
// Registered with useSkyEnv so it reflects the sky's environment map (main never sets scene.environment).
const paint = (color, extra = {}, rough = 0.35, metal = 0.06, env = 0.75) =>
  useSkyEnv(new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, clearcoat: 1, clearcoatRoughness: 0.08, ...extra }), env);
const shiny = (m, scale = 1) => useSkyEnv(m, scale);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const luma = (c) => (((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114) / 255;

const WB = 1.4, R = 0.31;                  // wheelbase, wheel radius (physics: SPECS.bike)
const XF = WB / 2, XR = -WB / 2;           // axle positions
const HEAD = new THREE.Vector3(0.45, 0.9, 0);   // steering head
const RAKE = Math.atan2(XF - HEAD.x, HEAD.y - R); // fork angle from vertical (~23 degrees)
const FORK = Math.hypot(XF - HEAD.x, HEAD.y - R);
// fairing width: full at the flanks, a narrow pointed nose, tucked in at the belly
const NOSE = (x, y) => clamp(1 - (x - 0.45) / 0.5 * 0.68, 0.32, 1) * (y < 0.4 ? 0.8 : 1);
const PIVOT = new THREE.Vector3(-0.1, 0.46, 0);  // swingarm pivot

function box(w, h, d, m, x, y, z, parent) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  if (parent) parent.add(mesh);
  return mesh;
}
function add(parent, geo, m, x = 0, y = 0, z = 0, shadow = true) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  parent.add(mesh);
  return mesh;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// A rod between two points (unit cylinder along Y, scaled), re-aimed every frame by setLimb.
const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
const LIMB = {};
function limb(r, m, parent, taper = 0.85) {
  const key = r + ':' + taper;
  const g = LIMB[key] || (LIMB[key] = new THREE.CylinderGeometry(r, r * taper, 1, 7, 1, true));
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function setLimb(mesh, a, b) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-3;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(Y, _d.multiplyScalar(1 / len));
  mesh.scale.set(1, len, 1);
}

// Rider "skin": the posed parts (limbs, joints, gloves, boots, sliders, pelvis) are invisible Object3D proxies
// that the pose code moves as before; one vertex-coloured mesh is rebuilt from them after each pose.
function skinPart(parent, geo, colour, list) {
  const o = new THREE.Object3D(); parent.add(o);
  list.push([o, geo, new THREE.Color(colour)]);
  return o;
}
function skinLimb(r, colour, parent, list, taper = 0.85) {
  const key = r + ':' + taper;
  const g = LIMB[key] || (LIMB[key] = new THREE.CylinderGeometry(r, r * taper, 1, 7, 1, true));
  return skinPart(parent, g, colour, list);
}
function buildSkin(list, material) {
  const mesh = new THREE.Mesh(mergeGeos(list.map(([, g, c]) => [g, null, c, null])), material);
  mesh.castShadow = true; mesh.frustumCulled = false; mesh.userData.keep = true;
  mesh.userData.parts = list;
  return mesh;
}
const _sv = new THREE.Vector3(), _sn = new THREE.Matrix3();
function updateSkin(mesh) {
  const P = mesh.geometry.attributes.position, N = mesh.geometry.attributes.normal;
  let k0 = 0;
  for (const [o, g] of mesh.userData.parts) {
    o.updateMatrix(); _sn.getNormalMatrix(o.matrix);
    const GP = g.attributes.position, GN = g.attributes.normal;
    for (let i = 0; i < GP.count; i++) {
      _sv.fromBufferAttribute(GP, i).applyMatrix4(o.matrix); P.setXYZ(k0 + i, _sv.x, _sv.y, _sv.z);
      _sv.fromBufferAttribute(GN, i).applyMatrix3(_sn).normalize(); N.setXYZ(k0 + i, _sv.x, _sv.y, _sv.z);
    }
    k0 += GP.count;
  }
  P.needsUpdate = true; N.needsUpdate = true;
}

// A side-profile polygon [[x, y], ...] extruded across the bike (depth in Z, centred), bevelled.
// taper(x, y) scales the width along the bike (a pointed nose, a slim tail).
// Cap UVs are the profile's own (x, y) in metres, so a livery canvas can be placed by position.
function extrude(pts, depth, m, parent, bevel = 0.025, taper = null, segs = 1) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.002, depth - 2 * bevel), bevelEnabled: true, bevelThickness: bevel,
    bevelSize: bevel * 0.8, bevelSegments: segs, curveSegments: 4 });
  geo.translate(0, 0, -(depth - 2 * bevel) / 2);
  if (taper) {
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setZ(k, pos.getZ(k) * taper(pos.getX(k), pos.getY(k)));
  }
  geo.computeVertexNormals();
  if (segs > 1) smoothNormals(geo, 0.75);
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

// Average the flat normals of coincident vertices whose faces meet at less than `crease` radians, so the
// bevelled panels shade as rounded bodywork instead of facets.
function smoothNormals(geo, crease) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, n = pos.count;
  const groups = new Map(), key = (k) => `${Math.round(pos.getX(k) * 2e3)},${Math.round(pos.getY(k) * 2e3)},${Math.round(pos.getZ(k) * 2e3)}`;
  for (let k = 0; k < n; k++) { const kk = key(k); (groups.get(kk) || groups.set(kk, []).get(kk)).push(k); }
  const out = new Float32Array(n * 3), cos = Math.cos(crease);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), sum = new THREE.Vector3();
  for (const list of groups.values()) {
    for (const i of list) {
      a.fromBufferAttribute(nor, i); sum.set(0, 0, 0);
      for (const j of list) { b.fromBufferAttribute(nor, j); if (a.dot(b) >= cos) sum.add(b); }
      sum.normalize(); out[i * 3] = sum.x; out[i * 3 + 1] = sum.y; out[i * 3 + 2] = sum.z;
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

// Catmull-Rom loft through superellipse sections along X (see carMesh.js); v: 0 bottom, .25 +Z, .5 top, .75 -Z.
const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};
function loft(stations, segs = 20, sub = 3) {
  const S = [], keys = ['x', 'y', 'z', 'w', 'ht', 'hb', 'n'];
  const st = stations.map((s) => ({ z: 0, n: 2.5, ...s }));
  for (let i = 0; i < st.length - 1; i++) {
    const p0 = st[Math.max(0, i - 1)], p1 = st[i], p2 = st[i + 1], p3 = st[Math.min(st.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) { const o = {}; for (const key of keys) o[key] = cr(p0[key], p1[key], p2[key], p3[key], k / sub); S.push(o); }
  }
  S.push({ ...st[st.length - 1] });
  const x0 = S[0].x, x1 = S[S.length - 1].x;
  const pos = [], uv = [], idx = [];
  const ring = (s) => {
    const out = [];
    for (let j = 0; j <= segs; j++) {
      const t = -Math.PI / 2 + (2 * Math.PI * j) / segs, c = Math.cos(t), sn = Math.sin(t), e = 2 / s.n;
      out.push([s.x, s.y + (sn > 0 ? s.ht : s.hb) * Math.sign(sn) * Math.pow(Math.abs(sn), e),
        s.z + s.w * Math.sign(c) * Math.pow(Math.abs(c), e), (s.x - x0) / (x1 - x0), j / segs]);
    }
    return out;
  };
  S.forEach((s) => ring(s).forEach(([x, y, z, u, v]) => { pos.push(x, y, z); uv.push(u, v); }));
  const Rn = segs + 1;
  for (let i = 0; i < S.length - 1; i++) {
    for (let j = 0; j < segs; j++) { const a = i * Rn + j, b = a + 1, c = a + Rn, d = c + 1; idx.push(a, c, b, b, c, d); }
  }
  for (const [i, front] of [[0, false], [S.length - 1, true]]) {
    const s = S[i], base = pos.length / 3;
    pos.push(s.x, s.y, s.z); uv.push(front ? 1 : 0, 0.5);
    ring(s).forEach(([x, y, z, u, v]) => { pos.push(x, y, z); uv.push(u, v); });
    for (let j = 0; j < segs; j++) {
      if (front) idx.push(base, base + 2 + j, base + 1 + j); else idx.push(base, base + 1 + j, base + 2 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- canvas textures ----------
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

// Drilled brake disc (shared): steel ring with cross-drilling and a dark carrier.
let DISC_TEX = null;
function discTexture() {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  if (DISC_TEX) return DISC_TEX;
  const [c, x] = canvas(128, 128), C = 64;
  x.fillStyle = '#2a2c30'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#c4c8cd'; x.beginPath(); x.arc(C, C, 64, 0, Math.PI * 2); x.arc(C, C, 40, 0, Math.PI * 2, true); x.fill();
  x.fillStyle = '#3a3d42';
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2, r = k % 2 ? 50 : 57;
    x.beginPath(); x.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, 2.4, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = '#d0a640';                              // floating-disc buttons
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; x.beginPath(); x.arc(C + Math.cos(a) * 41, C + Math.sin(a) * 41, 3, 0, Math.PI * 2); x.fill(); }
  DISC_TEX = tex(c);
  return DISC_TEX;
}

// Motion-blurred spokes: a translucent disc, denser toward the hub (where the spokes crowd together).
// White, tinted by the per-bike material colour (the spoke colour). Shared.
let SPOKE_BLUR = null;
function spokeBlurTexture() {
  if (typeof document === 'undefined') return null;
  if (SPOKE_BLUR) return SPOKE_BLUR;
  const [c, x] = canvas(128, 128), C = 64;
  const g = x.createRadialGradient(C, C, 12, C, C, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.8)'); g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.92, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0.0)');
  x.fillStyle = g; x.beginPath(); x.arc(C, C, 64, 0, Math.PI * 2); x.fill();
  SPOKE_BLUR = tex(c);
  return SPOKE_BLUR;
}

// The race number: livery.number if given (unique per driver), else derived from the livery colours.
const NUMBERS = [7, 12, 19, 21, 28, 36, 42, 58, 64, 71, 86, 93];
function raceNumber(livery) {
  if (livery.number) return livery.number;
  const h = ((livery.main * 2654435761) ^ (livery.accent * 40503) ^ (livery.helmet || 0)) >>> 0;
  return NUMBERS[h % NUMBERS.length];
}
function numberTexture(num, livery) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(256, 160);
  x.fillStyle = '#f5f5f2'; x.beginPath(); x.ellipse(128, 80, 120, 74, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = luma(livery.accent) < 0.75 ? hex(livery.accent) : hex(livery.main);
  x.font = 'italic 900 112px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), 128, 86);
  return tex(c);
}

// Fairing flank livery, in profile metres: x -0.15..1.0, y 0.2..1.1 (cap UVs are positions).
const FX0 = -0.15, FX1 = 1.0, FY0 = 0.2, FY1 = 1.1;
function flankTexture(livery) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(512, 400), W = 512, H = 400;
  const px = (X) => ((X - FX0) / (FX1 - FX0)) * W, py = (Yv) => (1 - (Yv - FY0) / (FY1 - FY0)) * H;
  x.fillStyle = hex(livery.main); x.fillRect(0, 0, W, H);
  // accent sweep from the nose down and back to the belly
  x.fillStyle = hex(livery.accent);
  x.beginPath(); x.moveTo(px(0.95), py(0.78)); x.lineTo(px(0.55), py(0.62)); x.lineTo(px(0.05), py(0.36)); x.lineTo(px(-0.1), py(0.33));
  x.lineTo(px(-0.1), py(0.44)); x.lineTo(px(0.08), py(0.46)); x.lineTo(px(0.55), py(0.7)); x.lineTo(px(0.95), py(0.86)); x.closePath(); x.fill();
  // thin contrasting pinstripe above it
  x.fillStyle = luma(livery.accent) > 0.5 ? '#151515' : '#f2f2ee';
  x.beginPath(); x.moveTo(px(0.92), py(0.885)); x.lineTo(px(0.55), py(0.73)); x.lineTo(px(0.1), py(0.5)); x.lineTo(px(0.1), py(0.485));
  x.lineTo(px(0.55), py(0.715)); x.lineTo(px(0.92), py(0.87)); x.closePath(); x.fill();
  // dark lower belly and cooling vents
  x.fillStyle = '#18191d'; x.fillRect(0, py(0.3), W, H - py(0.3));
  for (let k = 0; k < 3; k++) {
    const X = 0.42 - k * 0.07;
    x.beginPath(); x.moveTo(px(X), py(0.6 - k * 0.035)); x.lineTo(px(X - 0.1), py(0.52 - k * 0.035)); x.lineTo(px(X - 0.1), py(0.505 - k * 0.035));
    x.lineTo(px(X), py(0.585 - k * 0.035)); x.closePath(); x.fill();
  }
  // panel seams: upper fairing to belly pan, the side panel split and its fasteners
  const seam = (pts) => {
    for (const [col, off, lw] of [['rgba(255,255,255,0.18)', 1.2, 1.1], ['rgba(0,0,0,0.55)', 0, 1.6]]) {
      x.strokeStyle = col; x.lineWidth = lw; x.beginPath();
      pts.forEach(([a, b], k) => (k ? x.lineTo(px(a), py(b) + off) : x.moveTo(px(a), py(b) + off))); x.stroke();
    }
  };
  seam([[-0.1, 0.31], [0.42, 0.29], [0.66, 0.42]]);
  seam([[0.5, 0.94], [0.36, 0.78], [0.3, 0.33]]);
  seam([[0.03, 0.62], [0.12, 0.45], [0.1, 0.32]]);
  for (const [a, b] of [[0.47, 0.88], [0.4, 0.8], [0.34, 0.55], [0.31, 0.38], [0.0, 0.31], [0.25, 0.3], [0.55, 0.35]]) {
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.beginPath(); x.arc(px(a), py(b), 2.4, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.4)'; x.beginPath(); x.arc(px(a) - 0.6, py(b) - 0.6, 1, 0, Math.PI * 2); x.fill();
  }
  const t = tex(c);
  t.repeat.set(1 / (FX1 - FX0), 1 / (FY1 - FY0));
  t.offset.set(-FX0 / (FX1 - FX0), -FY0 / (FY1 - FY0));
  return t;
}

// Nose cone livery (loft UVs): main colour, an accent stripe over the top, darker underside.
function noseTexture(livery) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(128, 128), H = 128;
  const row = (v) => (1 - v) * H;
  x.fillStyle = hex(livery.main); x.fillRect(0, 0, 128, 128);
  x.fillStyle = hex(livery.accent); x.fillRect(0, row(0.56), 128, row(0.44) - row(0.56));
  x.fillStyle = '#18191d'; x.fillRect(0, row(0.08), 128, H); x.fillRect(0, 0, 128, row(0.92));
  return tex(c);
}

// ---------- shared geometry ----------
let G = null;
function shared() {
  if (G) return G;
  G = {};
  // round-profile tyres (lathe about the axle, Z)
  const tyre = (hw) => {
    const p = [new THREE.Vector2(R - 0.1, -hw * 0.8)];
    for (let k = 0; k <= 6; k++) { const a = -Math.PI / 2 + (k / 6) * Math.PI; p.push(new THREE.Vector2(R - hw + hw * Math.cos(a), hw * Math.sin(a))); }
    p.push(new THREE.Vector2(R - 0.1, hw * 0.8));
    const g = new THREE.LatheGeometry(p, 22); g.rotateX(Math.PI / 2);
    return g;
  };
  G.tyreF = tyre(0.06); G.tyreR = tyre(0.095);
    G.rimBand = new THREE.CylinderGeometry(R - 0.105, R - 0.105, 0.1, 20, 1, true).rotateX(Math.PI / 2);
  G.hub = new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8).rotateX(Math.PI / 2);
  G.spoke = new THREE.BoxGeometry(0.022, R - 0.15, 0.018).translate(0, (R - 0.15) / 2 + 0.04, 0);
  G.disc = new THREE.CircleGeometry(0.16, 20); G.discR = new THREE.CircleGeometry(0.11, 16);
  G.sprocket = new THREE.RingGeometry(0.05, 0.1, 14);
  G.sprocketF = new THREE.CircleGeometry(0.045, 12);
  G.caliper = new THREE.BoxGeometry(0.06, 0.11, 0.035);
  // fork: inverted legs, gold outer tubes up top, black lower sliders
  G.forkUp = new THREE.CylinderGeometry(0.034, 0.034, 1, 10);
  G.forkLo = new THREE.CylinderGeometry(0.025, 0.025, 1, 8);
  // swingarm side plate (braced, tapering to the axle)
  const sa = new THREE.Shape([[PIVOT.x + 0.03, PIVOT.y + 0.05], [PIVOT.x - 0.04, PIVOT.y - 0.06], [XR + 0.06, R - 0.03], [XR - 0.04, R - 0.02],
    [XR - 0.04, R + 0.025], [XR + 0.06, R + 0.035], [-0.35, 0.47]].map(([a, b]) => new THREE.Vector2(a, b)));
  G.swingarm = new THREE.ExtrudeGeometry(sa, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  G.swingarm.translate(0, 0, -0.0175);
  // silencer: a squared oval canister along -X from its mouth
  G.silencer = loft([
    { x: -0.48, w: 0.045, ht: 0.055, hb: 0.055, y: 0, n: 3 }, { x: -0.44, w: 0.058, ht: 0.07, hb: 0.07, y: 0, n: 3.2 },
    { x: -0.1, w: 0.058, ht: 0.07, hb: 0.07, y: 0, n: 3.2 }, { x: 0, w: 0.035, ht: 0.04, hb: 0.04, y: 0, n: 2.5 },
  ], 12, 2);
  G.silencerCap = new THREE.CylinderGeometry(0.05, 0.06, 0.04, 14).rotateZ(Math.PI / 2);
  G.silencerHole = new THREE.CircleGeometry(0.03, 12).rotateY(-Math.PI / 2);
  // nose cone: pointed, rounded, with the headlights and ram-air intake let into its front
  G.nose = loft([
    { x: 0.42, y: 0.78, w: 0.14, ht: 0.15, hb: 0.2, n: 2.8 },
    { x: 0.62, y: 0.8, w: 0.145, ht: 0.15, hb: 0.19, n: 2.7 },
    { x: 0.78, y: 0.82, w: 0.125, ht: 0.12, hb: 0.15, n: 2.5 },
    { x: 0.9, y: 0.815, w: 0.088, ht: 0.075, hb: 0.09, n: 2.3 },
    { x: 0.975, y: 0.8, w: 0.045, ht: 0.03, hb: 0.04, n: 2 },
  ], 16, 3);
  G.headlight = new THREE.CircleGeometry(1, 10); G.headlight.scale(0.055, 0.03, 1);
  G.ramAir = new THREE.CircleGeometry(1, 8); G.ramAir.scale(0.035, 0.022, 1);
  G.mirror = new THREE.SphereGeometry(1, 6, 4); G.mirror.scale(0.05, 0.03, 0.06);
  G.dash = new THREE.BoxGeometry(0.06, 0.07, 0.14);
  G.dashScreen = new THREE.PlaneGeometry(0.1, 0.05).rotateY(-Math.PI / 2);
  G.tailNum = new THREE.PlaneGeometry(0.19, 0.095);
  // rider
  G.shell = new THREE.SphereGeometry(0.15, 12, 9); G.shell.scale(1.12, 1, 0.98);
  G.chin = new THREE.SphereGeometry(1, 8, 5); G.chin.scale(0.075, 0.06, 0.12);
  G.visor = new THREE.SphereGeometry(0.153, 10, 4, Math.PI - 0.95, 1.9, 1.08, 0.62); G.visor.scale(1.12, 1, 0.98);
  G.hStripe = new THREE.TorusGeometry(0.152, 0.02, 3, 12, Math.PI); G.hStripe.scale(1.12, 1, 1);
  G.hSpoiler = new THREE.BoxGeometry(0.08, 0.025, 0.15);
  G.chest = new THREE.SphereGeometry(1, 12, 8); G.chest.scale(0.125, 0.27, 0.165);
  G.yoke = new THREE.SphereGeometry(1, 9, 5); G.yoke.scale(0.115, 0.075, 0.2);
  G.panel = new THREE.SphereGeometry(1, 9, 6); G.panel.scale(0.1, 0.17, 0.168);
  G.hump = new THREE.SphereGeometry(1, 8, 5); G.hump.scale(0.07, 0.15, 0.085);
  G.pelvis = new THREE.SphereGeometry(1, 8, 5); G.pelvis.scale(0.13, 0.09, 0.165);
  G.joint = new THREE.SphereGeometry(1, 7, 4);
  G.glove = new THREE.SphereGeometry(1, 7, 4); G.glove.scale(0.055, 0.035, 0.045);
  G.boot = new THREE.SphereGeometry(1, 7, 4); G.boot.scale(0.12, 0.05, 0.048);
  G.slider = new THREE.CylinderGeometry(0.045, 0.045, 0.02, 8).rotateX(Math.PI / 2);
  G.blur = new THREE.CircleGeometry(R - 0.105, 16);
  return G;
}

let SM = null;
function sharedMats() {
  if (SM) return SM;
  SM = {
    dark: mat(0x15171c, 0.6, 0.2), frame: shiny(mat(0x8a9098, 0.35, 0.8)), metal: shiny(mat(0xb8bcc2, 0.25, 0.9)),
    tyre: mat(0x141414, 0.88, 0), rim: shiny(mat(0x2a2d32, 0.3, 0.9)), gold: shiny(mat(0xc9a24a, 0.3, 0.85)),
    disc: shiny(mat(0xffffff, 0.35, 0.8, { map: discTexture(), side: THREE.DoubleSide })), chain: mat(0x3a3a3a, 0.5, 0.7),
    titanium: shiny(mat(0x8d96a2, 0.28, 0.85)), carbon: paint(0x121418, { clearcoat: 0.7, clearcoatRoughness: 0.12 }, 0.45, 0.35, 0.5), hole: mat(0x050506, 0.9, 0),
    visor: shiny(new THREE.MeshStandardMaterial({ color: 0x0c1418, roughness: 0.05, metalness: 0.6 })),
    screen: shiny(new THREE.MeshStandardMaterial({ color: 0x2c3a46, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.6, side: THREE.DoubleSide })),
    lcd: shiny(new THREE.MeshStandardMaterial({ color: 0x102018, emissive: 0x7dffb0, emissiveIntensity: 0.5, roughness: 0.05, metalness: 0.6 })),
    slider: mat(0xe6e6e2, 0.5, 0.05), glove: mat(0x1e2024, 0.75, 0.05), boot: mat(0x18191c, 0.55, 0.1),
    // vertex-coloured materials for the baked (merged) meshes
    vmatte: mat(0xffffff, 0.65, 0.1, { vertexColors: true }),
    vmetal: shiny(mat(0xffffff, 0.3, 0.85, { vertexColors: true })),
    vcarbon: paint(0xffffff, { vertexColors: true, clearcoat: 0.7, clearcoatRoughness: 0.12, map: carbonWeave()[0], roughnessMap: carbonWeave()[1] }, 0.9, 0.35, 0.5),   // VFX: twill weave
  };
  return SM;
}

function wheel(m, front) {
  const spin = new THREE.Group();
  const t = add(spin, front ? G.tyreF : G.tyreR, m.tyre); t.receiveShadow = false;
  add(spin, G.rimBand, m.rim, 0, 0, 0, false);
  add(spin, G.hub, m.metal, 0, 0, 0, false);
  // three split spokes (six blades): you can see the wheel turn; at speed they blur into a disc
  const spokes = [], blurs = [];
  for (let k = 0; k < 3; k++) {
    for (const o of [-0.13, 0.13]) {
      const sp = add(spin, G.spoke, m.spoke, 0, 0, 0, false);
      sp.rotation.z = (k * 2 * Math.PI) / 3 + o;
      spokes.push(sp);
    }
  }
  for (const z of [-0.056, 0.056]) {
    const b = add(spin, G.blur, m.blur, 0, 0, z, false);
    if (z < 0) b.rotation.y = Math.PI;
    b.visible = false; b.renderOrder = 1; blurs.push(b);
  }
  spin.userData.spokes = spokes; spin.userData.blurs = blurs;
  if (front) {
    for (const z of [-0.075, 0.075]) add(spin, G.disc, m.disc, 0, 0, z, false);
  } else {
    add(spin, G.discR, m.disc, 0, 0, 0.075, false);
    const spr = add(spin, G.sprocket, m.gold, 0, 0, -0.1, false); spr.material = m.gold;
    const sprB = add(spin, G.sprocket, m.gold, 0, 0, -0.1, false); sprB.rotation.y = Math.PI;
  }
  return spin;
}

// Full-face helmet, shared by the riding and the thrown rider.
function helmetMesh(m) {
  const h = new THREE.Group();
  add(h, G.shell, m.helmet);
  add(h, G.chin, m.helmet, 0.085, -0.075, 0);
  add(h, G.visor, m.visor, 0, 0, 0, false);
  add(h, G.hStripe, m.accent, 0, 0, 0, false);
  const sp = add(h, G.hSpoiler, m.accent, -0.15, 0.06, 0, false); sp.rotation.z = 0.5;
  return h;
}

export function buildBikeMesh(livery) {
  shared();
  const S = sharedMats();
  const num = raceNumber(livery);
  const m = {
    ...S,
    main: paint(livery.main), accent: paint(livery.accent, {}, 0.38, 0.2),
    spoke: paint(livery.accent, {}, 0.3, 0.6), helmet: paint(livery.helmet, {}, 0.3, 0.3),
    flank: paint(0xffffff, { map: flankTexture(livery) }),
    // per-bike brake discs (they glow when hot) and spoke blur
    disc: shiny(mat(0xffffff, 0.35, 0.8, { map: discTexture(), side: THREE.DoubleSide, emissive: 0xff5a14, emissiveMap: discTexture(), emissiveIntensity: 0 })),
    blur: new THREE.MeshStandardMaterial({ color: livery.accent, map: spokeBlurTexture(), transparent: true, opacity: 0, depthWrite: false, roughness: 0.4, metalness: 0.5 }),
    nose: paint(0xffffff, { map: noseTexture(livery) }),
    suit: mat(livery.main, 0.55, 0.1), suit2: mat(0x1b1d22, 0.7, 0.05),
    panel: mat(luma(livery.main) > 0.6 ? 0x1b1d22 : (luma(livery.accent) > 0.35 ? livery.accent : 0xf0f0ec), 0.55, 0.1),
    num: paint(0xffffff, { map: numberTexture(num, livery), transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff1c4, emissiveIntensity: 1.4 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x551010, emissive: 0xff1a1a, emissiveIntensity: 0.6 });
  const rainMat = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xff0d06, emissiveIntensity: 0, roughness: 0.3 });
  // grime on the lower fairing, belly pan and mudguard, rising with damage and laps
  const grime = { value: 0 };
  // DAMAGE VISUALS: the fairing the bike slid on is scraped through to primer (zones front, rear, left, right)
  const dmgZ = { value: new THREE.Vector4() };
  addGrime(m.flank, grime, 0.22, 0.55, dmgZ, [0.35, 1.0, -0.2, -0.8, 0.05, 0.22, 0.01]);
  m.vpaint = addGrime(paint(0xffffff, { vertexColors: true }), grime, 0.25, 0.6);   // main / accent / helmet, baked

  const root = new THREE.Group();
  const roll = new THREE.Group(); root.add(roll);
  const wheelieP = new THREE.Group(); wheelieP.position.x = XR; roll.add(wheelieP);
  const stoppieP = new THREE.Group(); stoppieP.position.x = WB; wheelieP.add(stoppieP);
  const susp = new THREE.Group(); stoppieP.add(susp);   // fork / shock compression: heave and pitch about the front contact
  const body = new THREE.Group(); body.position.x = -XF; susp.add(body);
  // swingarm: rotates about its pivot as the rear shock compresses (armIn holds parts in body coordinates)
  const arm = new THREE.Group(); arm.position.copy(PIVOT); body.add(arm);
  const armIn = new THREE.Group(); armIn.position.copy(PIVOT).negate(); arm.add(armIn);

  // ---- rear: wheel, swingarm, chain, shock, exhaust, tail ----
  const rearSpin = wheel(m, false); rearSpin.position.set(XR, R, 0); armIn.add(rearSpin);
  for (const s of [-1, 1]) add(armIn, G.swingarm, m.frame, 0, 0, s * 0.13);
  box(0.05, 0.05, 0.3, m.frame, -0.32, 0.46, 0, armIn);                // swingarm brace
  add(armIn, G.caliper, m.gold, XR - 0.12, R + 0.07, 0.11).rotation.z = 0.9;
  // chain runs between the sprockets on the left
  add(body, G.sprocketF, m.gold, -0.04, 0.42, -0.1, false).rotation.y = Math.PI;
  for (const [a, b] of [[V(-0.04, 0.465, -0.1), V(XR, R + 0.1, -0.1)], [V(-0.04, 0.375, -0.1), V(XR, R - 0.1, -0.1)]]) {
    const c = limb(0.009, m.chain, body); setLimb(c, a, b); c.castShadow = false;
  }
  // rear shock: spring and damper under the seat
  const spring = limb(0.03, m.accent, body); setLimb(spring, V(-0.2, 0.42, 0), V(-0.12, 0.72, 0));
  const damper = limb(0.016, m.metal, body); setLimb(damper, V(-0.22, 0.38, 0), V(-0.11, 0.76, 0));
  // exhaust: header under the engine, titanium silencer rising on the right with a carbon end cap
  const h1 = limb(0.026, m.titanium, body); setLimb(h1, V(0.38, 0.52, 0.08), V(0.24, 0.27, 0.1));
  const h2 = limb(0.028, m.titanium, body); setLimb(h2, V(0.24, 0.27, 0.1), V(-0.12, 0.33, 0.16));
  const sil = add(body, G.silencer, m.titanium, -0.12, 0.36, 0.19); sil.rotation.z = -0.38;
  const cap = add(body, G.silencerCap, m.carbon, -0.555, 0.535, 0.19, false); cap.rotation.z = -0.38;
  const hole = add(body, G.silencerHole, m.hole, -0.58, 0.545, 0.19, false); hole.rotation.z = -0.38;
  // tail unit, rising to a sharp point over the rear wheel, with an accent flash and the race number
  extrude([[-0.22, 0.84], [-0.3, 0.93], [-0.74, 1.04], [-0.77, 0.99], [-0.5, 0.86], [-0.34, 0.8]], 0.22, m.main, body, 0.03, null, 2);
  extrude([[-0.62, 1.01], [-0.72, 1.035], [-0.73, 1.015], [-0.64, 0.99]], 0.24, m.accent, body, 0.005);
  for (const s of [-1, 1]) {
    const n = add(body, G.tailNum, m.num, -0.5, 0.925, s * 0.1125, false);
    n.rotation.set(0, s < 0 ? Math.PI : 0, s < 0 ? 0.245 : -0.245);
  }
  extrude([[-0.08, 0.92], [-0.34, 0.95], [-0.38, 0.89], [-0.06, 0.86]], 0.2, m.dark, body, 0.025, null, 2);   // seat pad
  box(0.14, 0.04, 0.16, m.dark, -0.62, 0.86, 0, body);          // hugger
  const rearLight = box(0.03, 0.05, 0.12, lightMat, -0.765, 0.995, 0, body);
  rearLight.rotation.z = 0.25; rearLight.castShadow = false;
  // rain light: a second lamp under the tail, off until setRainLights(true)
  const rain = box(0.02, 0.03, 0.08, rainMat, -0.755, 0.94, 0, body); rain.rotation.z = 0.25; rain.castShadow = false;
  const plate = box(0.02, 0.07, 0.1, m.dark, -0.74, 0.86, 0, body); plate.rotation.z = -0.4;

  // ---- middle: engine, frame, tank, pegs ----
  box(0.46, 0.34, 0.28, m.dark, 0.08, 0.47, 0, body);                 // engine block
  box(0.22, 0.18, 0.3, m.carbon, 0.16, 0.66, 0, body);                // cylinder head
  for (const s of [-1, 1]) {
    box(0.18, 0.15, 0.04, m.metal, 0.02, 0.45, s * 0.15, body);       // engine side covers
    const spar = limb(0.04, m.frame, body);
    setLimb(spar, V(HEAD.x, HEAD.y - 0.05, s * 0.13), V(PIVOT.x, PIVOT.y + 0.06, s * 0.13));
    spar.scale.x = 1.7;
    const sub = limb(0.012, m.frame, body); setLimb(sub, V(-0.1, 0.6, s * 0.1), V(-0.45, 0.88, s * 0.08));
    box(0.07, 0.02, 0.06, m.dark, -0.2, 0.42, s * 0.2, body);         // foot pegs
    const hanger = box(0.1, 0.02, 0.02, m.frame, -0.17, 0.48, s * 0.16, body); hanger.rotation.z = -0.6;
  }
  // tank, rounded, with an accent stripe and a knee recess, flowing into the seat
  extrude([[0.47, 0.9], [0.42, 1.04], [0.14, 1.09], [-0.06, 0.97], [-0.04, 0.86], [0.4, 0.84]], 0.36, m.main, body, 0.06, null, 3);
  extrude([[0.42, 1.06], [0.14, 1.105], [0.0, 1.03], [0.14, 1.075]], 0.1, m.accent, body, 0.01, null, 2);

  // ---- front fairing, nose, screen, headlights ----
  // flanks: swept back past the engine to the belly pan, livery painted on by position
  extrude([[0.86, 0.9], [0.58, 0.98], [0.44, 0.86], [0.2, 0.7], [0.02, 0.62], [-0.1, 0.48],
    [-0.04, 0.29], [0.42, 0.25], [0.68, 0.4], [0.86, 0.62]], 0.42, m.flank, body, 0.05, NOSE, 3);
  add(body, G.nose, m.nose);
  for (const s of [-1, 1]) {                          // twin headlights angled into the nose sides
    const surround = add(body, G.headlight, m.hole, 0.872, 0.8, s * 0.1, false);
    surround.rotation.y = s > 0 ? 0.3 : Math.PI - 0.3; surround.scale.set(1.25, 1.35, 1);
    const hl = add(body, G.headlight, headMat, 0.874, 0.8, s * 0.1015, false);
    hl.rotation.y = s > 0 ? 0.3 : Math.PI - 0.3;
    const mir = add(body, G.mirror, m.main, 0.64, 1.0, s * 0.22, false);
    const mst = limb(0.008, m.dark, body); setLimb(mst, V(0.66, 0.96, s * 0.15), V(0.645, 0.99, s * 0.2));
    mir.castShadow = false;
  }
  add(body, G.ramAir, m.hole, 0.976, 0.8, 0, false).rotation.y = Math.PI / 2;
  const screen = extrude([[0.8, 0.935], [0.66, 1.03], [0.52, 1.1], [0.49, 1.08], [0.56, 0.98], [0.7, 0.93]], 0.3, m.screen, body, 0.005, NOSE);
  screen.castShadow = false;
  const dash = add(body, G.dash, m.dark, 0.56, 0.99, 0, false); dash.rotation.z = 0.5;
  const lcd = add(body, G.dashScreen, m.lcd, 0.525, 1.0, 0, false); lcd.rotation.z = 0.5;

  // ---- steering: fork, front wheel, bars ----
  const forkP = new THREE.Group(); forkP.position.copy(HEAD); forkP.rotation.z = RAKE; body.add(forkP);
  const steer = new THREE.Group(); forkP.add(steer);
  const forkLow = new THREE.Group(); steer.add(forkLow);   // slides up the fork axis as the fork compresses
  for (const s of [-1, 1]) {
    const up = add(steer, G.forkUp, m.gold, 0, -0.2, s * 0.09); up.scale.y = 0.5;
    const lo = add(forkLow, G.forkLo, m.dark, 0, -FORK + 0.18, s * 0.09); lo.scale.y = 0.4;
    box(0.06, 0.06, 0.05, m.dark, 0, -FORK, s * 0.09, forkLow);     // axle clamp
    add(forkLow, G.caliper, m.gold, -0.12, -FORK + 0.1, s * 0.075).rotation.z = 0.7;
  }
  box(0.09, 0.04, 0.25, m.carbon, 0, 0.04, 0, steer);                 // top clamp
  box(0.09, 0.04, 0.23, m.carbon, 0, -0.1, 0, steer);                 // bottom clamp
  const bars = limb(0.018, m.dark, steer);
  setLimb(bars, V(-0.04, -0.02, -0.3), V(-0.04, -0.02, 0.3));
  for (const s of [-1, 1]) { const lever = limb(0.007, m.metal, steer); setLimb(lever, V(0.0, -0.01, s * 0.18), V(0.04, -0.03, s * 0.29)); }
  const gripL = new THREE.Object3D(); gripL.position.set(-0.05, -0.02, -0.27); steer.add(gripL);
  const gripR = new THREE.Object3D(); gripR.position.set(-0.05, -0.02, 0.27); steer.add(gripR);
  const frontSpin = wheel(m, true); frontSpin.position.set(0, -FORK, 0); frontSpin.rotation.z = -RAKE; forkLow.add(frontSpin);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(R + 0.025, 0.03, 3, 10, Math.PI * 0.55), m.main);
  guard.scale.set(1, 1, 2.3); guard.position.set(0, -FORK, 0); guard.rotation.z = Math.PI * 0.25 - RAKE;
  forkLow.add(guard);

  // ---- riding rider ----
  const rider = new THREE.Group(); body.add(rider);
  const skin = [];
  const col = { suit: livery.main, suit2: 0x1b1d22, panel: m.panel.color.getHex(), glove: 0x1e2024, boot: 0x18191c, slider: 0xe6e6e2 };
  const pelvis = skinPart(rider, G.pelvis, col.suit2, skin);
  const torso = new THREE.Group(); rider.add(torso);
  add(torso, G.chest, m.suit, 0.02, 0.25, 0);                         // leathers
  for (const s of [-1, 1]) add(torso, G.panel, m.panel, 0.02, 0.18, s * 0.012);  // contrasting side panels
  add(torso, G.yoke, m.accent, 0.02, 0.43, 0);                        // shoulder yoke
  add(torso, G.hump, m.suit, -0.1, 0.42, 0);                          // aero hump
  add(torso, G.hump, m.accent, -0.105, 0.43, 0, false).scale.set(1.04, 0.6, 0.4);
  const helmet = helmetMesh(m); helmet.position.set(0.08, 0.64, 0); torso.add(helmet);
  helmet.rotation.order = 'ZYX';                       // pitch in the torso frame, then turn the head, then tilt
  const shoulderL = new THREE.Object3D(); shoulderL.position.set(0.04, 0.47, -0.18); torso.add(shoulderL);
  const shoulderR = new THREE.Object3D(); shoulderR.position.set(0.04, 0.47, 0.18); torso.add(shoulderR);
  for (const s of [-1, 1]) add(torso, G.joint, m.panel, 0.04, 0.46, s * 0.175).scale.set(0.06, 0.05, 0.05);   // shoulder armour
  const eyeMark = new THREE.Object3D(); eyeMark.position.set(0.16, 0.66, 0); torso.add(eyeMark);
  const arms = [-1, 1].map(() => {
    const elbow = skinPart(rider, G.joint, col.panel, skin); elbow.scale.setScalar(0.058);
    const hand = skinPart(rider, G.glove, col.glove, skin);
    return { up: skinLimb(0.062, col.suit, rider, skin), lo: skinLimb(0.053, col.suit, rider, skin, 0.8), hand, elbow };   // leathers: arms fuller than bare limbs
  });
  const legs = [-1, 1].map(() => {
    const kneeCap = skinPart(rider, G.joint, col.suit, skin); kneeCap.scale.setScalar(0.084);
    const knee = skinPart(rider, G.slider, col.slider, skin);
    const boot = skinPart(rider, G.boot, col.boot, skin);
    const toe = skinPart(rider, G.slider, col.slider, skin); toe.scale.set(0.5, 0.5, 0.8);
    return { up: skinLimb(0.085, col.suit, rider, skin), lo: skinLimb(0.064, col.suit, rider, skin, 0.8),
      shaft: skinLimb(0.055, col.boot, rider, skin, 0.9), boot, knee, kneeCap, toe };
  });
  const skinMesh = buildSkin(skin, m.vmatte); rider.add(skinMesh);

  // ---- thrown rider (used while fallen) ----
  const thrown = new THREE.Group(); thrown.visible = false; root.add(thrown);
  const tb = new THREE.Group(); thrown.add(tb);         // tumbling frame, centre of the body
  const tc = add(tb, G.chest, m.suit, 0.05, 0, 0); tc.rotation.z = -Math.PI / 2;
  const ty = add(tb, G.yoke, m.accent, 0.25, 0, 0); ty.rotation.z = -Math.PI / 2;
  const th = helmetMesh(m); th.position.set(0.42, 0, 0); th.rotation.z = -Math.PI / 2; tb.add(th);
  for (const s of [-1, 1]) {
    const arm = limb(0.05, m.suit, tb); setLimb(arm, V(0.25, 0, s * 0.18), V(0.45, 0.05, s * 0.5));
    add(tb, G.glove, m.glove, 0.47, 0.05, s * 0.52);
    const leg = limb(0.07, m.suit, tb); setLimb(leg, V(-0.2, 0, s * 0.1), V(-0.75, -0.02, s * 0.28));
    const bt = add(tb, G.boot, m.boot, -0.8, 0.05, s * 0.29); bt.rotation.z = Math.PI / 2;
  }

  // ---- bake static parts: one mesh per material in each moving group (wheels, steering, helmet, torso, body) ----
  const C = (h) => new THREE.Color(h);
  const vmap = new Map([
    [m.main, [m.vpaint, C(livery.main)]], [m.accent, [m.vpaint, C(livery.accent)]], [m.helmet, [m.vpaint, C(livery.helmet)]],
    [m.dark, [m.vmatte, C(0x15171c)]], [m.tyre, [m.vmatte, C(0x141414)]], [m.boot, [m.vmatte, C(0x18191c)]],
    [m.glove, [m.vmatte, C(0x1e2024)]], [m.slider, [m.vmatte, C(0xe6e6e2)]], [m.suit, [m.vmatte, C(livery.main)]],
    [m.suit2, [m.vmatte, C(0x1b1d22)]], [m.panel, [m.vmatte, m.panel.color.clone()]],
    [m.frame, [m.vmetal, C(0x8a9098)]], [m.metal, [m.vmetal, C(0xb8bcc2)]], [m.rim, [m.vmetal, C(0x2a2d32)]],
    [m.gold, [m.vmetal, C(0xc9a24a)]], [m.chain, [m.vmetal, C(0x3a3a3a)]], [m.titanium, [m.vmetal, C(0x8d96a2)]],
    [m.carbon, [m.vcarbon, C(0x121418)]],
  ]);
  // Medium / High: each spinner's tyre (its only matte part) bakes into its own tyre wear material instead
  // of the shared matte one, so the draw calls stay the same
  const wearOn = quality().level !== 'low';
  for (const sp of [rearSpin, frontSpin]) {
    let vm = vmap;
    if (wearOn) {
      sp.userData.wear = tyreWearMaterial(R, sp === frontSpin ? 0.06 : 0.095, 0);
      vm = new Map(vmap); vm.set(m.tyre, [sp.userData.wear, TYRE_MARK]);
    }
    const out = bake(sp, vm, false);
    sp.userData.spokes = out.get(m.spoke); sp.userData.blurs = out.get(m.blur);
    for (const b of sp.userData.blurs) { b.visible = false; b.renderOrder = 1; }
  }
  // the tyres cast the wheel shadows; the spinner's baked tyre/rim mesh is the only one that needs to
  for (const sp of [rearSpin, frontSpin]) for (const o of sp.children) if (o.material === m.vmatte || (o.material === sp.userData.wear && o.material)) o.castShadow = true;
  bake(forkLow, vmap);
  bake(steer, vmap);
  bake(armIn, vmap);
  bake(helmet, vmap, true);
  bake(torso, vmap, true);
  bake(body, vmap);
  bake(tb, vmap, true);

  root.userData = {
    kind: 'bike', roll, wheelieP, stoppieP, susp, body, arm, forkLow, rearSpin, frontSpin, forkP, steer, gripL, gripR,
    rider, pelvis, torso, helmet, shoulderL, shoulderR, eyeMark, arms, legs, thrown, tb, skin: skinMesh,
    rearLight: lightMat, headLight: headMat, number: num, rainLight: rainMat, discMat: m.disc, blurMat: m.blur, grime, dmgZ: dmgZ.value, zone: [0, 0, 0, 0],
    phase: (num % 7) * 0.13, _t: null, _heat: 0, _look: 0,
    camHeight: 1.22, camFwd: 0.1, camLean: 0, eye: new THREE.Vector3(), eyeValid: false,
    // springs (springs.js, sim clock): fork / shock, rider head, countersteer cue
    spins: [rearSpin, frontSpin], grips: [gripL, gripR], shoulders: [shoulderL, shoulderR],   // per-frame loops
    motion: new BodyMotion('bike', WB), cs: new Spring(5, 0.6), _v: 0, _ax: 0, _lean: 0, _sp: 0, _h: 0,
    // crash sequence state (lowside / highside), set when the bike first shows fallen
    crash: { on: false, type: 'lowside', side: 1, lean0: 0, v0: 0, h0: 0, x0: 0, z0: 0, T: 0 },
    riderWorld: new THREE.Vector3(),     // where the thrown rider is drawn (world), for cameras / effects
  };
  root.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  return root;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _k = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3();
const _m = new THREE.Matrix4();

// Grip position in the body frame (follows the steering).
function gripInBody(d, grip, out) {
  d.forkP.updateMatrix(); d.steer.updateMatrix();
  _m.multiplyMatrices(d.forkP.matrix, d.steer.matrix);
  return out.copy(grip.position).applyMatrix4(_m);
}

// Crash sequences (rider and bike), read from c.crashType ('lowside' | 'highside'; null -> lowside, the common
// case) and the time since the crash (c.fallenT). Everything is a function of the crash start (captured on the
// first fallen frame) and T, so it pauses, slows and replays with the sim clock.
//  lowside (~2-3 s): the front tucks, the bike falls to the inside and slides on its side; the rider touches
//    down with it, rolls once or twice and slides feet first beside the bike, then sits up.
//  highside (~3-4 s): the rear steps out (0-0.2 s), grip returns and the bike snaps upright and past vertical
//    (0.2-0.35 s), the rider is launched over the bars 1.2-2 m up, flips 1-2 times in the air, lands, tumbles
//    3-6 times and slides; the bike cartwheels once and ends on its other side.
// The rider slides on rider-on-asphalt friction (mu 0.64): distance v^2 / (2 mu g), springs.js slideDistance.
const TWO_PI = Math.PI * 2;
const wrapPi = (a) => a - TWO_PI * Math.floor((a + Math.PI) / TWO_PI);
const sm = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
// Highside rider launch: apex height and time of flight from the speed at the crash.
export function highsideFlight(v0) {
  const H = 1.1 + 0.3 * clamp((v0 - 10) / 40, 0, 1);       // apex above the road (m), airborne 0.6-0.8 s
  const vy = Math.sqrt(2 * GRAV * (H - 0.9));               // from the seat, 0.9 m
  const tAir = (vy + Math.sqrt(vy * vy + 2 * GRAV * (0.9 - 0.25))) / GRAV;
  return { H, vy, tAir };
}
export const HS_LAUNCH = 0.25;                              // s after the crash the rider leaves the seat
const HS_KEEP = 0.85;                                       // share of the speed the launched rider keeps
// Rider pose for a crash type at time T (s), v0 the speed at the crash. Fills out:
//  lat (m outward from the corner), y (m), along (m slid, used when physics has no rider), rollX (tumble about
//  the travel axis), flipZ (flip about the shoulders), yaw (0 head first -> PI feet first), sit (0..1), vr (m/s).
export function crashPose(type, T, v0, out) {
  if (type === 'highside') {
    const f = highsideFlight(v0), tl = T - HS_LAUNCH, vl = v0 * HS_KEEP;
    const k = clamp((v0 - 15) / 35, 0, 1);
    const turns = 1 + Math.round(k);                        // flips in the air
    const rolls = 3 + Math.round(3 * k);                    // tumbles after landing
    out.lat = (1.2 + 0.04 * v0) * sm(tl / f.tAir);
    if (tl < 0) { out.y = 0.9; out.flipZ = 0; out.rollX = 0; }
    else if (tl < f.tAir) {
      out.y = 0.9 + f.vy * tl - 0.5 * GRAV * tl * tl;
      out.flipZ = -TWO_PI * turns * (tl / f.tAir); out.rollX = 0;
    } else {
      const u = tl - f.tAir;
      out.y = 0.25 + 0.35 * Math.abs(Math.sin(u * 7)) * Math.exp(-u * 3);
      out.flipZ = -TWO_PI * turns;
      out.rollX = (rolls * TWO_PI + Math.PI) * (1 - Math.exp(-u * 2.2));
    }
    out.along = tl < 0 ? v0 * T : v0 * HS_LAUNCH + (tl < f.tAir ? vl * tl : vl * f.tAir + slideAlong(vl, tl - f.tAir));
    out.vr = tl < f.tAir ? vl : Math.max(0, vl - RIDER_MU * GRAV * (tl - f.tAir));
    out.yaw = Math.PI * sm((tl - f.tAir - 0.6) / 1.2);
    out.sit = sm((tl - f.tAir - slideTime(vl) - 0.3) / 0.8);
  } else {
    const rolls = Math.min(1, Math.floor(v0 / 18));
    out.lat = 0.9 * sm(T / 0.6);
    out.y = 0.9 + (0.25 - 0.9) * sm(T / 0.4);
    out.flipZ = 0;
    out.rollX = (Math.PI + TWO_PI * rolls) * (1 - Math.exp(-T * 2.5));
    out.yaw = Math.PI * sm((T - 0.3) / 0.9);
    out.along = slideAlong(v0, T);
    out.vr = Math.max(0, v0 - RIDER_MU * GRAV * T);
    out.sit = sm((T - slideTime(v0) - 0.3) / 0.8);
  }
  return out;
}
// Bike attitude in a crash: roll (rad, + toward +Z), extra yaw (rad), lift (m), steer (rad).
export function crashBikePose(type, T, side, lean0, out) {
  if (type === 'highside') {
    out.yaw = side * 0.35 * sm(T / 0.2) * (1 - sm((T - 0.2) / 0.25));     // the rear steps out, then snaps back
    if (T < 0.2) out.roll = lean0 + side * 0.08 * sm(T / 0.2);
    else if (T < 0.35) out.roll = lean0 + side * 0.08 + (-side * 0.4 - lean0 - side * 0.08) * sm((T - 0.2) / 0.15);
    else out.roll = -side * (0.4 + (TWO_PI + 1.05) * (1 - Math.exp(-(T - 0.35) * 3.2)));   // cartwheels once
    const u = (T - 0.35) / 0.9;
    out.lift = u > 0 && u < 1 ? 0.8 * Math.sin(Math.PI * u) : 0;
    out.steer = 0.45 * Math.sin(T * 26) * Math.exp(-T * 2);                 // bars flap
  } else {
    out.yaw = 0;
    out.roll = lean0 + (side * 1.45 - lean0) * sm(T / 0.4);                 // falls to the inside
    out.lift = 0;
    out.steer = -side * 0.5 * sm(T / 0.12);                                  // the front tucks into the corner
  }
  return out;
}
const _cp = { lat: 0, y: 0, along: 0, rollX: 0, flipZ: 0, yaw: 0, sit: 0, vr: 0 };
const _cb = { roll: 0, yaw: 0, lift: 0, steer: 0 };

export function updateBikeMesh(mesh, c) {
  const d = mesh.userData;
  mesh.position.set(c.x, c.airY || 0, c.z);
  mesh.rotation.y = -c.h;
  const fallen = c.fallen > 0;
  const lean = c.lean || 0;
  const t = c.t || 0;
  let dt = d._t === null ? 0 : t - d._t;
  // time went backward or jumped (reset, replay seek): settle the springs instead of carrying stale motion
  if (d._t !== null && (dt < 0 || dt > 0.25)) { d.motion.reset(); d.cs.reset(0); d._ax = 0; d._v = c.v || 0; d._lean = lean; }
  d._t = t;
  if (!(dt > 0) || dt > 0.25) dt = 0;
  const sp = Math.abs(c.v || 0);
  // crash start: capture what the sequence is built from (speed / lean / heading from the last riding frame)
  const cr = d.crash;
  // the crash clock ran backward (replay scrub): start the sequence again from the state at hand
  if (fallen && cr.on && c.fallenT !== undefined && c.fallenT < cr.T - 1e-6) { cr.on = false; d._sp = 0; }
  if (fallen && !cr.on) {
    cr.on = true; cr.type = c.crashType === 'highside' ? 'highside' : 'lowside';
    // side = the inside of the corner (the lean at the crash); physics flips fallSide outward for a highside
    cr.side = Math.sign(d._sp > 0 ? d._lean : 0) || (cr.type === 'highside' ? -(c.fallSide || 1) : (c.fallSide || 1));
    cr.lean0 = d._sp > 0 ? d._lean : lean; cr.v0 = Math.max(d._sp, Math.hypot(c.v || 0, c.vy || 0));
    cr.h0 = d._sp > 0 ? d._h : c.h; cr.x0 = c.x; cr.z0 = c.z; cr.T = 0;
  } else if (!fallen) cr.on = false;
  if (fallen) cr.T = c.fallenT !== undefined ? c.fallenT : cr.T + dt;
  if (fallen) {
    // roll about the contact line; a fallen bike lies on its fairing and bar end, lifted a little
    crashBikePose(cr.type, cr.T, cr.side, cr.lean0, _cb);
    d.roll.rotation.x = _cb.roll;
    d.roll.position.y = 0.3 * clamp((Math.abs(wrapPi(_cb.roll)) - 0.8) / 0.65, 0, 1) + _cb.lift;
    mesh.rotation.y = -(c.h + _cb.yaw);
    d.steer.rotation.y = _cb.steer;
    d.motion.reset(); d.cs.reset(0);
    d.susp.position.y = 0; d.susp.rotation.z = 0; d.forkLow.position.y = 0; d.arm.rotation.z = 0;
  } else {
    d.roll.rotation.x = lean;
    d.roll.position.y = 0;
    // ---- suspension: the fork dives on the brakes, the shock squats on the throttle, both sink with lean ----
    const mo = d.motion;
    if (dt > 0) {
      const ax = clamp(((c.v || 0) - d._v) / dt, -40, 20);
      d._ax += (ax - d._ax) * (1 - Math.exp(-dt * 20));
      mo.step(d._ax, c.ay || 0, dt);
      // countersteer cue: the bars turn briefly the opposite way as the bike rolls into a corner
      d.cs.step(clamp(((lean - d._lean) / dt) * 0.12, -0.12, 0.12), dt);
    }
    const load = 0.035 * clamp(1 / Math.cos(Math.min(1.2, Math.abs(lean))) - 1, 0, 1.2);
    const cf = clamp(-mo.front.x + load, -0.03, 0.11), crr = clamp(-mo.rear.x + load * 0.7, -0.03, 0.07);
    d.susp.position.y = -cf;
    d.susp.rotation.z = (crr - cf) / WB;
    d.forkLow.position.y = cf / Math.cos(RAKE);
    d.arm.rotation.z = -crr / (PIVOT.x - XR);
    d.steer.rotation.y = -(c.steer || 0) * 1.6 + d.cs.x;
    d._lean = lean; d._sp = Math.hypot(c.v || 0, c.vy || 0); d._h = c.h;
  }
  d._v = c.v || 0;
  d.wheelieP.rotation.z = fallen ? 0 : (c.wheelie || 0) * 0.42;
  d.stoppieP.rotation.z = fallen ? 0 : -(c.stoppie || 0) * 0.16;
  d.rearSpin.rotation.z = -(c.wheelRot || 0);
  d.frontSpin.rotation.z = -RAKE - (c.wheelRot || 0);
  poseTyres(mesh, c, THREE);   // TYRES: a punctured tyre goes soft, shreds and runs on the rim
  poseTyreWear(d.frontSpin.userData.wear, c.tyres, 0, 0, sp); poseTyreWear(d.rearSpin.userData.wear, c.tyres, 1, 0, sp);
  d.rearLight.emissiveIntensity = (c.input?.brake || 0) > 0.1 || (c.stoppie || 0) > 0.2 ? 3.5 : 0.6;
  d.headLight.emissiveIntensity = fallen ? 0.4 : 1.4;
  // brake discs heat with hard braking at speed and cool over ~1.5 s; spokes blur at speed; rain light; grime
  const heatIn = fallen ? 0 : (c.input?.brake || 0) * clamp((sp - 12) / 40, 0, 1);
  if (dt > 0) d._heat = heatIn > 0.05 ? Math.min(1, d._heat + heatIn * 1.3 * dt) : Math.max(0, d._heat - dt / 1.5);
  d.discMat.emissiveIntensity = Math.pow(d._heat, 1.5) * 2.2;
  const bk = quality().level === 'low' ? 0 : clamp((sp - BLUR_V0) / (BLUR_V1 - BLUR_V0), 0, 1);
  d.blurMat.opacity = bk * bk * (3 - 2 * bk);
  for (const w of d.spins) {
    for (const b of w.userData.blurs) b.visible = bk > 0.01;
    for (const s of w.userData.spokes) s.visible = bk < 0.85;
  }
  d.rainLight.emissiveIntensity = rainPulse(t, d.phase) * 1.2;
  d.rainLight.color.setHex(RAIN.on ? 0x5a1010 : 0x2a0808);
  d.grime.value = clamp((c.damage || 0) * 0.7 + Math.max(0, c.laps || 0) * 0.09, 0, 0.8);
  // DAMAGE VISUALS: sliding on its side scrapes that flank (a rotation about +X by + rolls the top to +Z)
  const zn = d.zone, dmg = c.damage || 0;
  const imp = (c.impact || c.meshImpact);
  if (imp && imp !== d._dimp && !c.replay) {   // a contact scuffs the side (or end) it landed on
    const ch = Math.cos(c.h), sh = Math.sin(c.h), dx = (imp.x ?? c.x) - c.x, dz = (imp.z ?? c.z) - c.z;
    addZoneDamage(zn, imp.part === 'front' ? 'nose' : imp.part === 'rear' ? 'rear' : null, dx * ch + dz * sh, -dx * sh + dz * ch, (imp.sev ?? imp.strength ?? 0) * 0.8);
  }
  d._dimp = imp || null;
  if (fallen && dt > 0 && sp > 2 && !c.replay) { const k = d.roll.rotation.x > 0 ? 3 : 2; zn[k] = Math.min(1, zn[k] + dt * (0.25 + sp * 0.05)); }
  if (dmg < (d._dmg0 || 0) - 0.05 && !c.replay) zn.fill(0);   // a repair / reset took the damage away
  d._dmg0 = dmg;
  const db = dmg * 0.35, fl = c.partsLost?.fairing ? 0.6 : 0;
  d.dmgZ.set(Math.max(zn[0], db), Math.max(zn[1], db), Math.max(zn[2], db, fl), Math.max(zn[3], db, fl));

  // highside: the rider stays on for the first instant while the rear steps out
  // (a physics ragdoll rider, c.rider.mu set, is launched at once: follow it)
  const full = !!(c.rider && c.rider.mu !== undefined);
  const onBike = fallen && cr.type === 'highside' && cr.T < HS_LAUNCH && !full;
  d.rider.visible = !fallen || onBike;
  d.thrown.visible = fallen && !onBike;
  if (fallen && !onBike) {
    crashPose(cr.type, cr.T, cr.v0, _cp);
    // horizontal: the physics rider when there is one (it stops at barriers), else slid from the crash point;
    // plus the sequence's sideways offset, outward from the corner
    const fx0 = Math.cos(cr.h0), fz0 = Math.sin(cr.h0), ox = fz0 * cr.side, oz = -fx0 * cr.side;
    let wx, wz;
    // a physics ragdoll rider (impact.js launchRider: slide on mu 0.64, launched outward) is followed as is
    if (c.rider) { wx = c.rider.x; wz = c.rider.z; } else { wx = cr.x0 + fx0 * _cp.along; wz = cr.z0 + fz0 * _cp.along; }
    if (!full) { wx += ox * _cp.lat; wz += oz * _cp.lat; }
    const hh = c.h + _cb.yaw, ch = Math.cos(hh), sh = Math.sin(hh);
    const dx = wx - c.x, dz = wz - c.z;
    const y = (full ? Math.max(0.25, c.rider.y) : _cp.y) + _cp.sit * 0.22;
    d.thrown.position.set(dx * ch + dz * sh, y - (c.airY || 0), -dx * sh + dz * ch);
    d.riderWorld.set(wx, y, wz);
    // along the direction of travel at the crash (head first), turning feet first as it slides; tumbles about
    // the travel axis, flips about the shoulders, sits up at rest
    d.thrown.rotation.set(0, -(cr.h0 - hh) - _cp.yaw, 0);
    d.tb.rotation.set(_cp.rollX, 0, _cp.flipZ + _cp.sit * 1.0);
    d.eyeValid = false;
    d.camLean = 0;
    return;
  }

  // ---- rider pose: tuck, hang off the inside, knee out, arms to the bars ----
  const tuck = clamp(c.tuck || 0, 0, 1);
  const side = Math.sign(lean) || 1;
  const hang = clamp(Math.abs(lean) / 0.9, 0, 1);
  const hip = _a.set(-0.24 + 0.04 * tuck, 0.97 - 0.03 * tuck - 0.04 * hang, side * 0.2 * hang);
  hip.z = side * 0.16 * hang;
  d.pelvis.position.copy(hip);
  d.pelvis.rotation.x = side * 0.25 * hang;
  d.torso.position.copy(hip);
  d.torso.position.x += d.motion.headX * 0.6;          // weight forward on the brakes, back on the throttle
  // pitch forward (0.75 rad sitting up on the brakes ... 1.25 rad flat on the tank), lean in further than the bike
  const pitch = 0.8 + 0.32 * tuck - 0.2 * (c.stoppie || 0) + 0.1 * (c.wheelie || 0);
  d.torso.rotation.set(side * 0.28 * hang, -side * 0.15 * hang, -pitch);
  // head up, eyes on the road: tucked low behind the screen on the straights, turned to look through the
  // corner (toward the apex) and tilted back toward level as the bike leans
  if (dt > 0) d._look += (-side * 0.5 * hang - d._look) * (1 - Math.exp(-dt * 4));
  d.helmet.position.set(0.08 + 0.03 * tuck + d.motion.headX * 0.5, 0.64 - 0.045 * tuck, d.motion.headZ * 0.5);
  d.helmet.rotation.set(-lean * 0.3, d._look, pitch - 0.35 - 0.3 * tuck);
  d.torso.updateMatrix();
  // arms: shoulder -> elbow (out and down) -> grip
  for (let k = 0; k < 2; k++) {
    const grip = d.grips[k], s = k ? 1 : -1;
    const sh = _b.copy(d.shoulders[k].position).applyMatrix4(d.torso.matrix);
    const gp = gripInBody(d, grip, _k);
    const el = _e.addVectors(sh, gp).multiplyScalar(0.5);
    el.y -= 0.06 + 0.04 * tuck; el.z += s * 0.08;
    const a = d.arms[k];
    setLimb(a.up, sh, el); setLimb(a.lo, el, gp);
    a.elbow.position.copy(el);
    a.hand.position.copy(gp);
  }
  // legs: hip -> knee -> peg; the inside knee goes out toward the road
  for (let k = 0; k < 2; k++) {
    const s = k ? 1 : -1;
    const inside = s === side ? hang : 0;
    const hj = _b.set(hip.x, hip.y - 0.04, hip.z + s * 0.12);
    const peg = _k.set(-0.2, 0.47, s * 0.2);
    const knee = _e.set(0.1 - 0.04 * inside, 0.72 - 0.1 * inside, s * (0.2 + 0.32 * inside));
    const L = d.legs[k];
    setLimb(L.up, hj, knee); setLimb(L.lo, knee, peg);
    // boot shaft up the lower shin, toe on the peg
    setLimb(L.shaft, peg, _f.lerpVectors(peg, knee, 0.5));
    L.boot.position.set(peg.x + 0.02, peg.y - 0.03, peg.z + s * 0.02);
    L.toe.position.set(peg.x + 0.1, peg.y - 0.04, peg.z + s * 0.045);
    L.kneeCap.position.copy(knee);
    // the slider sits on the outside of the knee, facing the road when hung off
    L.knee.position.set(knee.x + 0.02, knee.y - 0.01, knee.z + s * 0.065);
    L.knee.rotation.set(-s * 0.5 * inside, 0, 0);
  }
  updateSkin(d.skin);
  // camera helpers
  mesh.updateMatrixWorld(true);
  d.eyeMark.getWorldPosition(d.eye);
  d.eyeValid = true;
  const eyeLocal = _a.copy(d.eyeMark.position).applyMatrix4(d.torso.matrix);
  d.camHeight = eyeLocal.y + (c.airY || 0);
  d.camFwd = eyeLocal.x;
  d.camLean = lean + side * 0.28 * hang * 0.6;
}

// Bike particles, in place of Effects.tyre for a bike: sparks and dust while it slides on its side,
// knee-slider sparks at full lean, smoke when a tyre locks or slides, dust off the track.
const SPARK = new THREE.Color(0xffb347), SPARK2 = new THREE.Color(0xfff1b0), SMOKE = new THREE.Color(0xd9dcdf);
export function emitBikeFx(fx, c) {
  if (!fx || !fx.sparks) return;
  if (fx.vehicle) fx.vehicle(c, true);              // exhaust haze and pops, wet-weather spray
  const fx_ = Math.cos(c.h), fz = Math.sin(c.h), rx = -fz, rz = fx_;
  const sp = Math.hypot(c.v, c.vy || 0);
  if (c.fallen > 0) {
    if (sp > 3 && !c.onGrass) {
      const n = sp > 15 ? 3 : 1;
      for (let k = 0; k < n; k++) {
        const along = (Math.random() - 0.5) * 1.4, side = (c.fallSide || 1) * 0.3;
        const vx = c.v * fx_ * 0.6, vz = c.v * fz * 0.6;
        fx.sparks.emit(c.x + fx_ * along + rx * side, 0.12, c.z + fz * along + rz * side,
          vx + (Math.random() - 0.5) * 4, 1 + Math.random() * 3, vz + (Math.random() - 0.5) * 4,
          0.2 + Math.random() * 0.35, 0.16, -0.08, 14, Math.random() < 0.5 ? SPARK : SPARK2, 1);
      }
    }
    if (sp > 2 && Math.random() < 0.4) {
      const col = c.onGrass ? fx.dirt || SMOKE : SMOKE;
      fx.smoke.emit(c.x, 0.2, c.z, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), 1.2, 0.8, 3, 0, col, c.onGrass ? 0.45 : 0.25);
    }
    if (c.rider && c.rider.y < 0.3 && Math.hypot(c.rider.vx, c.rider.vz) > 4 && Math.random() < 0.35) {
      fx.smoke.emit(c.rider.x, 0.2, c.rider.z, 0, 0.5, 0, 0.9, 0.6, 2, 0, c.onGrass ? fx.dirt || SMOKE : SMOKE, 0.3);
    }
    return;
  }
  // knee slider touching down at full lean
  const side = Math.sign(c.lean || 0);
  if (Math.abs(c.lean || 0) > 0.88 && sp > 15 && Math.random() < 0.25) {
    const kx = c.x + rx * side * 0.75, kz = c.z + rz * side * 0.75;
    fx.sparks.emit(kx, 0.06, kz, -fx_ * 3 + (Math.random() - 0.5), 0.6 + Math.random(), -fz * 3 + (Math.random() - 0.5),
      0.12 + Math.random() * 0.12, 0.08, -0.04, 10, SPARK2, 0.8);
  }
  const slide = Math.min(1, Math.abs(c.slipAngle || 0) * 4) * Math.min(1, Math.abs(c.v) / 15);
  const lock = (c.lockup || 0) * Math.min(1, Math.abs(c.v) / 20);
  const amt = Math.max(slide, lock);
  if (amt > 0.15 && Math.random() < amt) {
    const back = lock > slide ? 0.7 : -0.7;
    fx.smoke.emit(c.x + fx_ * back, 0.25, c.z + fz * back, -fx_ * c.v * 0.1 + (Math.random() - 0.5), 0.5 + Math.random() * 0.5,
      -fz * c.v * 0.1 + (Math.random() - 0.5), 1.2 + Math.random(), 0.7, 4, 0, SMOKE, 0.25 * amt + 0.08);
  }
  if (c.onGrass && Math.abs(c.v) > 8 && Math.random() < 0.5) {
    fx.smoke.emit(c.x - fx_ * 0.8, 0.2, c.z - fz * 0.8, -fx_ * 2 + (Math.random() - 0.5) * 2, 1 + Math.random(), -fz * 2 + (Math.random() - 0.5) * 2,
      0.9, 0.7, 3, 1, fx.dirt || SMOKE, 0.45);
  }
}
