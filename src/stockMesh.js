// STOCK: original American-style stock car (closed roof, full fenders, front V8) built procedurally. Local +X is
// forward, +Y up, +Z the driver's right, the same as carMesh.js / truckMesh.js, so main can swap the builders.
// The origin sits on the road midway between the axles (wheelbase 2.8 m, physics SPECS.stock.WB).
// Size: ~5.4 m long over the splitter, 1.98 m wide, ~1.29 m tall at the roof.
//
//   root (position, yaw)
//    ├ wheels: pivot (steer, camber of a bent corner) ├ tyre (lathed) └ spin: faces with a canvas rim, hub, nut
//    └ sprung (pitches / rolls on springs.js BodyMotion 'stock') └ body
//         lower body lofted through superellipse sections, the wheel arches cut by raising the section bottom
//         over each wheel (closed fenders, a lip over the tyre); greenhouse lofted on top with a long raked
//         windscreen and a fastback down to the deck; window openings cut in its livery texture (alpha test),
//         glass on a second skin; roll cage, seat, dash and the driver seen through the side windows, a net on
//         the driver's (left) window; splitter and air dam, big rear spoiler (it can come off), side exhaust on
//         the right, door numbers + roof number, a block of abstract contingency decals, headlight / grille
//         tape / taillight stickers on the nose and tail.
//
// No real series, maker, team, sponsor or driver: the shapes, the decals and the number font are generic, drawn
// from the team colours. Detail follows the graphics quality (quality().level / detail()): Low builds coarser
// sections and skips the small interior and trim parts, so a stock car costs about as much as a single-seater.
//
// userData used elsewhere: kind 'stock', wheels [{pivot, spin, front}] (FR, FL, RR, RL), sprung, motion
// (BodyMotion), rearLight / rainLight (materials), parts { spoiler, splitter } (Groups, hidden when lost),
// eyeMark (driver's eyes; stockEye(mesh, out) gives its world position), number / numMat, grime, dmgZ, glow
// (headlight / tail / rain light glows, Medium / High), disp (steering-wheel gear + rev display, Medium / High),
// wheels[k].wear (tyre wear material, Medium / High). Shared close-up detail comes from vehicleDetail.js.
import * as THREE from '../vendor/three.module.js';
import { poseTyres } from './tyres.js';   // TYRES: deflated / shredded tyres
import { useSkyEnv } from './sky.js';
import { quality, detail } from './quality.js';
import { BodyMotion } from './springs.js';
import { setLightProfile } from './lights.js';
import { RAIN, rainPulse, addGrime, addZoneDamage, bake, loft } from './carMesh.js';
import { makeGlow, setGlow, displayTexture, setDisplay, tyreWearMaterial, poseTyreWear, TYRE_MARK } from './vehicleDetail.js';
import { gearAndRpm } from './audio.js';

// night lights / wet reflections: where a stock car carries its lamps
setLightProfile('stock', { front: 2.65, rear: -2.52, rearY: 0.85, spread: 0.62, head: 1, tail: 0.9 });

const mat = (color, rough = 0.45, metal = 0.25, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const paint = (color, extra = {}, rough = 0.3, metal = 0.08, env = 0.85) =>
  useSkyEnv(new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, clearcoat: 1, clearcoatRoughness: 0.06, ...extra }), env);
const shiny = (m, scale = 1) => useSkyEnv(m, scale);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const luma = (c) => (((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114) / 255;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const STOCK_WB = 2.8, STOCK_R = 0.36;
const XF = STOCK_WB / 2, XR = -STOCK_WB / 2, R = STOCK_R, TRACK = 0.82;
const X0 = -2.5, X1 = 2.62;                  // lower body, tail to nose
const CX0 = -2.0, CX1 = 0.7;                 // greenhouse, deck to cowl
const ARCH = 0.43;                           // wheel-arch radius (the tyre is 0.36)
const DRV_Z = -0.36;                         // the driver sits left of centre
const EYE = V(-0.33, 1.1, DRV_Z);

// ---------- body profile (x -> value), piecewise linear ----------
const lerpTab = (tab, x) => {
  if (x <= tab[0][0]) return tab[0][1];
  for (let k = 1; k < tab.length; k++) if (x <= tab[k][0]) { const [a, va] = tab[k - 1], [b, vb] = tab[k]; return va + (vb - va) * (x - a) / (b - a); }
  return tab[tab.length - 1][1];
};
const TOP = [[-2.5, 0.99], [-2.2, 1.0], [-1.9, 0.98], [-1.4, 0.95], [-0.5, 0.93], [0.6, 0.915], [1.4, 0.865], [2.0, 0.79], [2.35, 0.71], [2.55, 0.61], [2.62, 0.53]];
const WID = [[-2.5, 0.9], [-2.42, 0.95], [-2.2, 0.98], [2.05, 0.98], [2.35, 0.95], [2.52, 0.9], [2.62, 0.83]];
const BOT = [[-2.5, 0.3], [-2.4, 0.17], [-2.25, 0.14], [2.35, 0.14], [2.55, 0.15], [2.62, 0.17]];
function bottomAt(x) {
  let y = lerpTab(BOT, x);
  for (const xw of [XF, XR]) { const dx = x - xw; if (Math.abs(dx) < ARCH) y = Math.max(y, R + Math.sqrt(ARCH * ARCH - dx * dx)); }
  return y;
}
// the greenhouse: [x, height above the section centre, half width]
const CAB = [[-2.0, 0.01, 0.8], [-1.86, 0.1, 0.87], [-1.6, 0.23, 0.9], [-1.35, 0.34, 0.91], [-1.1, 0.405, 0.91], [-0.7, 0.42, 0.91],
  [-0.2, 0.42, 0.91], [-0.02, 0.4, 0.91], [0.15, 0.33, 0.92], [0.35, 0.22, 0.93], [0.55, 0.11, 0.93], [0.7, 0.02, 0.9]];
const CAB_Y = 0.86, CAB_HB = 0.1, CAB_N = 2.8;
// window layout on the greenhouse texture: v round the section (0.25 right side, 0.5 roof, 0.75 left side)
const WIN = { belt: 0.268, edge: 0.383, pillar: 0.396, xA: 0.6, xB: -0.5, xB2: -0.6, xScreen: -0.04, xRear0: -1.12, xRear1: -1.83, xQ0: -1.12, xQ1: -1.4 };

// Lofted body like carMesh.loft (same superellipse rings), but v runs by arc length round each section, so the
// flat bonnet, roof-high flanks and the deck get an even share of the livery texture (the angle parameter crams
// the flat top into a few texels). stations: dense [{x, y, w, ht, hb, n}] ascending in x; caps on both ends.
function ringPts(s, segs) {
  const out = [];
  for (let j = 0; j <= segs; j++) {
    const t = -Math.PI / 2 + (2 * Math.PI * j) / segs;
    const c = Math.cos(t), sn = Math.sin(t), e = 2 / Math.max(0.5, s.n);
    out.push([s.y + (sn > 0 ? s.ht : s.hb) * Math.sign(sn) * Math.pow(Math.abs(sn), e), s.w * Math.sign(c) * Math.pow(Math.abs(c), e)]);
  }
  const L = [0];
  for (let j = 1; j <= segs; j++) L.push(L[j - 1] + Math.hypot(out[j][0] - out[j - 1][0], out[j][1] - out[j - 1][1]));
  return out.map(([y, z], j) => [y, z, L[j] / L[segs]]);
}
function loftArc(st, segs) {
  const pos = [], uv = [], idx = [];
  const x0 = st[0].x, x1 = st[st.length - 1].x, R1 = segs + 1;
  const rings = st.map((s) => ringPts(s, segs));
  st.forEach((s, i) => rings[i].forEach(([y, z, v]) => { pos.push(s.x, y, z); uv.push((s.x - x0) / (x1 - x0), v); }));
  for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < segs; j++) {
    const a = i * R1 + j, b = a + 1, c = a + R1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  for (const [i, front] of [[0, false], [st.length - 1, true]]) {
    const s = st[i], base = pos.length / 3;
    pos.push(s.x, s.y, 0); uv.push(front ? 1 : 0, 0.5);
    rings[i].forEach(([y, z, v]) => { pos.push(s.x, y, z); uv.push(front ? 1 : 0, v); });
    for (let j = 0; j < segs; j++) { if (front) idx.push(base, base + 2 + j, base + 1 + j); else idx.push(base, base + 1 + j, base + 2 + j); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const BODY_N = 5.5;
const stationAt = (x) => { const top = lerpTab(TOP, x), bot = bottomAt(x), yc = (top + bot) / 2; return { x, y: yc, w: lerpTab(WID, x), ht: top - yc, hb: yc - bot, n: BODY_N }; };
// v of a point on the body's typical mid section (the door): a height on a flank, or a lateral offset on top
const REF = ringPts(stationAt(-0.1), 96);
function vOfY(y, right) {   // right half j 0..48: bottom -> right flank -> top (y rising); left half mirrored
  for (let j = 1; j <= 48; j++) {
    const [y0, , v0] = REF[j - 1], [y1, , v1] = REF[j];
    if (y <= y1) { const k = clamp((y - y0) / ((y1 - y0) || 1), 0, 1); const v = v0 + (v1 - v0) * k; return right ? v : 1 - v; }
  }
  return right ? 0.5 : 0.5;
}
function vOfZ(z) {          // on top: from the centre line (v 0.5) out to the shoulder
  const a = Math.abs(z);
  for (let j = 47; j >= 0; j--) {
    const [, z0, v0] = REF[j + 1], [, z1, v1] = REF[j];
    if (a <= z1) { const k = clamp((a - z0) / ((z1 - z0) || 1), 0, 1); const v = v0 + (v1 - v0) * k; return z >= 0 ? v : 1 - v; }
  }
  return z >= 0 ? 0.25 : 0.75;
}

// ---------- quality levels ----------
const LEVEL = {
  low: { step: 0.36, arch: 5, segs: 16, cabSub: 2, cabSegs: 14, tex: 512, lathe: 14, interior: false, trim: false },
  medium: { step: 0.24, arch: 8, segs: 22, cabSub: 3, cabSegs: 20, tex: 1024, lathe: 20, interior: true, trim: true },
  high: { step: 0.18, arch: 10, segs: 28, cabSub: 3, cabSegs: 24, tex: 1024, lathe: 24, interior: true, trim: true },
};
const levelOf = () => { const q = quality().level; return LEVEL[q] ? q : (detail()?.post === 'low' ? 'low' : 'medium'); };

// ---------- canvas textures (null in Node: the tests build the scene graph without a canvas) ----------
const hasDoc = () => typeof document !== 'undefined';
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const NUMBERS = [2, 5, 9, 14, 17, 23, 31, 38, 46, 53, 64, 71, 85, 96];
function raceNumber(livery) {
  if (livery.number) return livery.number;
  const h = ((livery.main * 2654435761) ^ (livery.accent * 40503) ^ (livery.helmet || 0)) >>> 0;
  return NUMBERS[h % NUMBERS.length];
}
// Livery pattern from the colours (0: flank sweep, 1: nose wedge, 2: twin stripes over the car)
const patternOf = (livery) => ((((livery.main >>> 0) * 31 + (livery.accent >>> 0)) >>> 0) % 3);

// Door / roof number: a tall, slanted, hand-cut style, fat outline and a hard drop shadow, on a plain panel
function numberTexture(num, livery, w = 256, h = 192) {
  if (!hasDoc()) return null;
  const [c, x] = canvas(w, h);
  const s = w / 256;
  const lightBody = luma(livery.main) > 0.6;
  const fill = lightBody ? hex(livery.accent) : '#f7f6f1';
  const edge = lightBody ? '#f7f6f1' : hex(livery.accent);
  const shade = luma(livery.accent) > 0.55 && !lightBody ? '#101114' : '#101114';
  x.clearRect(0, 0, w, h);
  const str = String(num);
  x.save();
  x.translate(w / 2, h * 0.54);
  x.transform(1, 0, -0.16, 1, 0, 0);          // slant
  x.font = `900 ${Math.round(150 * s)}px "Arial Black", Impact, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const sc = Math.min(1, (w * 0.86) / x.measureText(str).width);
  x.scale(sc * 0.92, 1.12);
  x.lineJoin = 'miter'; x.miterLimit = 3;
  x.fillStyle = shade; x.strokeStyle = shade; x.lineWidth = 22 * s;
  x.strokeText(str, 9 * s, 7 * s); x.fillText(str, 9 * s, 7 * s);             // hard shadow
  x.strokeStyle = edge; x.lineWidth = 16 * s; x.strokeText(str, 0, 0);        // outline
  x.strokeStyle = shade; x.lineWidth = 5 * s; x.strokeText(str, 0, 0);
  x.fillStyle = fill; x.fillText(str, 0, 0);
  x.restore();
  return tex(c);
}
// Lower body livery. Loft UVs: u along X (0 at the tail, 1 at the nose), v round the section: 0 bottom, 0.25
// the right (+Z) side, 0.5 the top (bonnet / deck), 0.75 the left side.
function bodyTexture(livery, size) {
  if (!hasDoc()) return null;
  const W = size, H = size / 2;
  const [c, x] = canvas(W, H);
  const col = (X) => ((X - X0) / (X1 - X0)) * W, row = (v) => (1 - v) * H;
  const main = hex(livery.main), acc = hex(livery.accent);
  const pin = luma(livery.accent) > 0.5 ? '#141414' : '#f4f4f0';
  const pat = patternOf(livery);
  x.fillStyle = main; x.fillRect(0, 0, W, H);
  // flanks: the design is drawn once per side in (x, height) space
  const P = (X, Y, right) => [col(X), row(vOfY(Y, right))];
  const poly = (pts, right, fill) => { x.fillStyle = fill; x.beginPath(); pts.forEach(([X, Y], k) => { const [a, b] = P(X, Y, right); if (k) x.lineTo(a, b); else x.moveTo(a, b); }); x.closePath(); x.fill(); };
  for (const right of [true, false]) {
    if (pat === 0) {          // a sweep rising from the nose over the rear wheel
      poly([[2.62, 0.2], [2.62, 0.5], [0.8, 0.46], [-1.0, 0.62], [-2.5, 0.9], [-2.5, 0.62], [-1.0, 0.36], [0.8, 0.22]], right, acc);
      poly([[2.62, 0.52], [0.8, 0.5], [-1.0, 0.66], [-2.5, 0.94], [-2.5, 0.965], [-1.0, 0.69], [0.8, 0.53], [2.62, 0.55]], right, pin);
    } else if (pat === 1) {   // the front third in the accent, cut on a rake behind the front wheel
      poly([[2.62, 0.12], [2.62, 0.9], [0.55, 0.95], [0.95, 0.12]], right, acc);
      poly([[0.55, 0.95], [0.95, 0.12], [0.86, 0.12], [0.46, 0.95]], right, pin);
      poly([[-2.5, 0.75], [-1.2, 0.74], [-1.15, 0.79], [-2.5, 0.8]], right, acc);
    } else {                  // twin stripes low along the flank
      poly([[2.62, 0.3], [-2.5, 0.3], [-2.5, 0.4], [2.62, 0.4]], right, acc);
      poly([[2.62, 0.45], [-2.5, 0.45], [-2.5, 0.5], [2.62, 0.5]], right, acc);
    }
  }
  // bonnet and deck (top): pattern-matched stripes, drawn in (x, z) through vOfZ
  const T = (X, Z) => [col(X), row(vOfZ(Z))];
  const polyT = (pts, fill) => { x.fillStyle = fill; x.beginPath(); pts.forEach(([X, Z], k) => { const [a, b] = T(X, Z); if (k) x.lineTo(a, b); else x.moveTo(a, b); }); x.closePath(); x.fill(); };
  if (pat === 2) { for (const z of [-0.26, 0.14]) polyT([[X0, z], [X1, z], [X1, z + 0.12], [X0, z + 0.12]], acc); }
  else if (pat === 1) polyT([[0.6, -0.9], [X1, -0.9], [X1, 0.9], [0.6, 0.9]], acc);
  else { polyT([[X1, -0.3], [0.62, -0.12], [0.62, 0.12], [X1, 0.3]], acc); polyT([[-2.5, -0.5], [-1.9, -0.5], [-1.9, 0.5], [-2.5, 0.5]], acc); }
  // an abstract roundel on the bonnet (no words): a light disc, a ring, two bars and a star in the team colours
  {
    const [cx, cy] = T(1.45, 0), rx = col(1.45 + 0.34) - cx, ry = row(vOfZ(0.34)) - cy;
    const ell = (k) => { x.beginPath(); x.ellipse(cx, cy, Math.abs(rx) * k, Math.abs(ry) * k, 0, 0, Math.PI * 2); };
    x.fillStyle = '#f5f4ef'; ell(1); x.fill();
    x.fillStyle = pat === 1 ? main : acc; ell(0.86); x.fill();
    x.fillStyle = '#f5f4ef'; ell(0.7); x.fill();
    x.fillStyle = pat === 1 ? main : acc;
    x.fillRect(cx - Math.abs(rx) * 0.5, cy - Math.abs(ry) * 0.42, Math.abs(rx) * 0.16, Math.abs(ry) * 0.84);
    x.fillRect(cx - Math.abs(rx) * 0.24, cy - Math.abs(ry) * 0.42, Math.abs(rx) * 0.16, Math.abs(ry) * 0.84);
    x.beginPath();
    for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 0.14 : 0.34; x.lineTo(cx + Math.abs(rx) * (0.3 + rr * Math.cos(an)), cy + Math.abs(ry) * rr * Math.sin(an) * 1.1); }
    x.closePath(); x.fill();
  }
  // interior seen through the windows: the top of the body under the greenhouse is the cockpit floor / dash
  polyT([[-1.85, -0.86], [0.55, -0.86], [0.55, 0.86], [-1.85, 0.86]], '#1b1c1f');
  // dark underside, arch lips and rocker panels
  x.fillStyle = '#121315';
  x.fillRect(0, row(vOfY(0.26, true)), W, H - row(vOfY(0.26, true)));
  x.fillRect(0, 0, W, row(vOfY(0.26, false)));
  // panel seams: door cut lines, fuel filler on the left rear quarter, bonnet pin plates
  x.strokeStyle = 'rgba(0,0,0,0.42)'; x.lineWidth = Math.max(1, W / 700);
  for (const right of [true, false]) for (const X of [0.92, -0.93]) {
    const [a, b] = P(X, 0.3, right), [, b2] = P(X, 0.9, right);
    x.beginPath(); x.moveTo(a, b); x.lineTo(a, b2); x.stroke();
  }
  { const [a, b] = P(-1.95, 0.8, false); x.fillStyle = 'rgba(0,0,0,0.5)'; x.beginPath(); x.arc(a, b, W / 110, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = '#c9ccd1';
  for (const z of [-0.55, 0.55]) { const [a, b] = T(2.42, z); x.beginPath(); x.arc(a, b, W / 260, 0, Math.PI * 2); x.fill(); }
  return tex(c);
}
// Greenhouse: roof in the livery, a windscreen banner band (abstract), pillars; window openings are fully
// transparent (the shell material alpha-tests them away), glass lives on its own skin (glassTexture).
function cabinTexture(livery, size) {
  if (!hasDoc()) return null;
  const W = size, H = size;
  const [c, x] = canvas(W, H);
  const col = (X) => ((X - CX0) / (CX1 - CX0)) * W, row = (v) => (1 - v) * H;
  const main = hex(livery.main), acc = hex(livery.accent);
  x.fillStyle = main; x.fillRect(0, 0, W, H);
  // roof rails in the accent, a thin pinstripe where the roof meets the glass
  x.fillStyle = acc;
  x.fillRect(col(-1.0), row(0.42), col(-0.05) - col(-1.0), row(0.405) - row(0.42));
  x.fillRect(col(-1.0), row(0.595), col(-0.05) - col(-1.0), row(0.58) - row(0.595));
  // windscreen banner: a band across the top of the glass, accent with a plain light stripe (no lettering)
  x.fillRect(col(WIN.xScreen - 0.02), row(0.61), col(0.1) - col(WIN.xScreen - 0.02), row(0.39) - row(0.61));
  x.fillStyle = luma(livery.accent) > 0.5 ? '#1a1b1e' : '#f1f0ea';
  x.fillRect(col(0.0), row(0.53), col(0.07) - col(0.0), row(0.47) - row(0.53));
  return tex(c);
}
// Window shapes on the greenhouse (texture space), shared by the openings mask and the glass skin.
// openings: white = solid shell, black = opening (the shell alpha-tests these away); glass: white = glass.
function windowShapes(x, col, row, open) {
  for (const right of [true, false]) {
    const [v0, v1] = right ? [WIN.belt, WIN.edge] : [1 - WIN.edge, 1 - WIN.belt];
    if (open) x.fillRect(col(WIN.xB), row(v1), col(WIN.xA) - col(WIN.xB), row(v0) - row(v1));   // door window (open)
    // quarter glass behind the B-pillar, its rear edge raked with the fastback
    x.beginPath(); x.moveTo(col(WIN.xB2), row(v0)); x.lineTo(col(WIN.xB2), row(v1)); x.lineTo(col(WIN.xQ0), row(v1)); x.lineTo(col(WIN.xQ1), row(v0)); x.closePath(); x.fill();
  }
  x.fillRect(col(0.1), row(1 - WIN.pillar), col(CX1 + 0.1) - col(0.1), row(WIN.pillar) - row(1 - WIN.pillar));                   // windscreen
  x.fillRect(col(WIN.xRear1), row(1 - WIN.pillar - 0.01), col(WIN.xRear0) - col(WIN.xRear1), row(WIN.pillar + 0.01) - row(1 - WIN.pillar - 0.01));   // rear window
}
let CUT_TEX = null, GLASS_TEX = null;
function windowTexture(size, glass) {
  if (!hasDoc()) return null;
  if (glass ? GLASS_TEX : CUT_TEX) return glass ? GLASS_TEX : CUT_TEX;
  const W = size, H = size;
  const [c, x] = canvas(W, H);
  const col = (X) => ((X - CX0) / (CX1 - CX0)) * W, row = (v) => (1 - v) * H;
  x.fillStyle = glass ? '#000' : '#fff'; x.fillRect(0, 0, W, H);
  x.fillStyle = glass ? '#fff' : '#000';
  windowShapes(x, col, row, !glass);
  const t = tex(c, false);
  if (glass) GLASS_TEX = t; else CUT_TEX = t;
  return t;
}
// Contingency decal block: a grid of small tiles with abstract marks (bars, rings, chevrons, stars), no words.
let DECAL_TEX = null;
function decalTexture() {
  if (!hasDoc()) return null;
  if (DECAL_TEX) return DECAL_TEX;
  const [c, x] = canvas(256, 144);
  x.clearRect(0, 0, 256, 144);
  const inks = ['#d62828', '#1d4ed8', '#111111', '#f2b705', '#138a4b', '#7a1fa2', '#ef6c00', '#0a7ea4'];
  let k = 0;
  for (let r = 0; r < 4; r++) for (let q = 0; q < 3; q++, k++) {
    const x0 = 6 + q * 83, y0 = 5 + r * 34, w = 77, h = 29;
    const dark = (k * 5) % 4 === 0;
    x.fillStyle = dark ? '#16171a' : '#f6f5f0'; x.beginPath(); x.roundRect(x0, y0, w, h, 4); x.fill();
    const ink = inks[(k * 3) % inks.length], ink2 = inks[(k * 5 + 2) % inks.length];
    x.fillStyle = ink; x.strokeStyle = ink2; x.lineWidth = 3;
    switch (k % 6) {
      case 0: x.fillRect(x0 + 8, y0 + 8, 40, 6); x.fillStyle = ink2; x.fillRect(x0 + 8, y0 + 17, 58, 5); break;
      case 1: x.beginPath(); x.arc(x0 + 18, y0 + h / 2, 9, 0, Math.PI * 2); x.fill(); x.fillRect(x0 + 32, y0 + 11, 36, 7); break;
      case 2: x.beginPath(); for (let i = 0; i < 3; i++) { x.moveTo(x0 + 10 + i * 18, y0 + 6); x.lineTo(x0 + 22 + i * 18, y0 + h / 2); x.lineTo(x0 + 10 + i * 18, y0 + h - 6); } x.stroke(); break;
      case 3: x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 4.5 : 11; x.lineTo(x0 + 18 + Math.cos(a) * rr, y0 + h / 2 + Math.sin(a) * rr); } x.closePath(); x.fill(); x.fillStyle = ink2; x.fillRect(x0 + 34, y0 + 9, 34, 11); break;
      case 4: x.fillRect(x0 + 6, y0 + 6, w - 12, h - 12); x.fillStyle = dark ? '#16171a' : '#f6f5f0'; x.fillRect(x0 + 14, y0 + 11, w - 28, h - 22); break;
      default: x.beginPath(); x.moveTo(x0 + 8, y0 + h - 6); x.lineTo(x0 + 28, y0 + 6); x.lineTo(x0 + 48, y0 + h - 6); x.closePath(); x.fill(); x.beginPath(); x.arc(x0 + 60, y0 + h / 2, 7, 0, Math.PI * 2); x.stroke();
    }
  }
  DECAL_TEX = tex(c);
  return DECAL_TEX;
}
// Nose and tail panels: headlight and taillight stickers, the grille opening with strips of tape across it.
let NOSE_TEX = null, TAIL_TEX = null;
function noseTexture() {
  if (!hasDoc()) return null;
  if (NOSE_TEX) return NOSE_TEX;
  const [c, x] = canvas(512, 128);
  x.clearRect(0, 0, 512, 128);
  // grille opening: dark mesh
  x.fillStyle = '#0d0e10'; x.beginPath(); x.roundRect(150, 30, 212, 70, 14); x.fill();
  x.strokeStyle = '#25272b'; x.lineWidth = 2;
  for (let i = 0; i < 30; i++) { x.beginPath(); x.moveTo(150 + i * 8, 30); x.lineTo(150 + i * 8 - 14, 100); x.stroke(); }
  // tape across the grille (silver racer's tape, a little uneven)
  x.fillStyle = 'rgba(206,210,214,0.96)';
  for (const [y, h, a] of [[38, 14, -0.01], [58, 13, 0.012], [78, 12, -0.006]]) { x.save(); x.translate(256, y); x.rotate(a); x.fillRect(-114, 0, 228, h); x.restore(); }
  // lower intake slot
  x.fillStyle = '#0d0e10'; x.beginPath(); x.roundRect(120, 106, 272, 16, 6); x.fill();
  // headlight stickers: printed lamp shapes, raked outboard
  for (const s of [-1, 1]) {
    x.save(); x.translate(256 + s * 178, 52); x.scale(s, 1);
    x.fillStyle = '#18191c'; x.beginPath(); x.moveTo(-58, -20); x.lineTo(48, -26); x.lineTo(70, -8); x.lineTo(62, 24); x.lineTo(-52, 22); x.closePath(); x.fill();
    const g = x.createLinearGradient(-50, -20, 60, 20); g.addColorStop(0, '#f4f6f8'); g.addColorStop(0.5, '#aeb6bf'); g.addColorStop(1, '#eef1f4');
    x.fillStyle = g; x.beginPath(); x.moveTo(-50, -14); x.lineTo(44, -19); x.lineTo(60, -6); x.lineTo(54, 16); x.lineTo(-46, 15); x.closePath(); x.fill();
    x.fillStyle = '#ffffff'; for (const px of [-28, 0, 28]) { x.beginPath(); x.arc(px, 0, 9, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = '#f2b705'; x.fillRect(-46, 10, 24, 4);
    x.restore();
  }
  NOSE_TEX = tex(c);
  return NOSE_TEX;
}
// Emissive mask for the nose sticker: only the three lamp dots of each printed headlight light up after dark.
let NOSE_GLOW = null;
function noseGlowTexture() {
  if (!hasDoc()) return null;
  if (NOSE_GLOW) return NOSE_GLOW;
  const [c, x] = canvas(512, 128);
  x.fillStyle = '#000'; x.fillRect(0, 0, 512, 128);
  for (const s of [-1, 1]) {
    x.save(); x.translate(256 + s * 178, 52); x.scale(s, 1);
    x.fillStyle = '#3a3a3a'; x.beginPath(); x.moveTo(-50, -14); x.lineTo(44, -19); x.lineTo(60, -6); x.lineTo(54, 16); x.lineTo(-46, 15); x.closePath(); x.fill();
    x.fillStyle = '#fff'; for (const px of [-28, 0, 28]) { x.beginPath(); x.arc(px, 0, 9, 0, Math.PI * 2); x.fill(); }
    x.restore();
  }
  NOSE_GLOW = tex(c);
  return NOSE_GLOW;
}
function tailTexture() {
  if (!hasDoc()) return null;
  if (TAIL_TEX) return TAIL_TEX;
  const [c, x] = canvas(512, 160);
  x.clearRect(0, 0, 512, 160);
  for (const s of [-1, 1]) {
    x.save(); x.translate(256 + s * 170, 42); x.scale(s, 1);
    x.fillStyle = '#1a0a0b'; x.beginPath(); x.roundRect(-62, -20, 124, 40, 8); x.fill();
    const g = x.createLinearGradient(0, -16, 0, 16); g.addColorStop(0, '#ff5a52'); g.addColorStop(1, '#8e0f12');
    x.fillStyle = g; x.beginPath(); x.roundRect(-56, -15, 112, 30, 6); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.55)'; x.fillRect(-50, -12, 100, 3);
    x.restore();
  }
  // rear bumper cover line, a tow-loop sticker and the diffuser strakes
  x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(30, 96, 452, 4);
  x.fillStyle = '#f2b705'; x.beginPath(); x.moveTo(242, 110); x.lineTo(270, 110); x.lineTo(256, 126); x.closePath(); x.fill();
  x.fillStyle = '#0d0e10'; x.fillRect(60, 132, 392, 28);
  TAIL_TEX = tex(c);
  return TAIL_TEX;
}
// Window net: a black mesh with a border tape.
let NET_TEX = null;
function netTexture() {
  if (!hasDoc()) return null;
  if (NET_TEX) return NET_TEX;
  const [c, x] = canvas(256, 128);
  x.clearRect(0, 0, 256, 128);
  x.strokeStyle = '#0e0e10'; x.lineWidth = 3.2;
  for (let i = -8; i < 40; i++) { x.beginPath(); x.moveTo(i * 11, 0); x.lineTo(i * 11 + 128, 128); x.stroke(); x.beginPath(); x.moveTo(i * 11, 128); x.lineTo(i * 11 + 128, 0); x.stroke(); }
  x.lineWidth = 12; x.strokeRect(6, 6, 244, 116);
  NET_TEX = tex(c);
  return NET_TEX;
}
// Wheel face: sidewall with lettering, a compound band and small moulded markings (compound, size, rotation
// arrows, wear-indicator marks), a dark five-window rim and a single centre nut. Drawn at 512 px (close-ups).
let WHEEL_TEX = null;
function wheelTexture() {
  if (!hasDoc()) return null;
  if (WHEEL_TEX) return WHEEL_TEX;
  const [c, x] = canvas(512, 512), C = 128, k = 128 / R;
  x.scale(2, 2);                                       // drawn in 256 units at twice the resolution
  x.fillStyle = '#131313'; x.beginPath(); x.arc(C, C, 128, 0, Math.PI * 2); x.fill();
  // moulded sidewall: a faint radial sheen and fine concentric rings
  const sg = x.createRadialGradient(C, C, 0.25 * k, C, C, 128);
  sg.addColorStop(0, '#0d0d0d'); sg.addColorStop(0.5, '#191919'); sg.addColorStop(1, '#0e0e0e');
  x.fillStyle = sg; x.beginPath(); x.arc(C, C, 128, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(255,255,255,0.035)'; x.lineWidth = 0.5;
  for (let r = 0.25 * k; r < 127; r += 1.5) { x.beginPath(); x.arc(C, C, r, 0, Math.PI * 2); x.stroke(); }
  x.strokeStyle = '#212121'; x.lineWidth = 3; x.beginPath(); x.arc(C, C, 0.33 * k, 0, Math.PI * 2); x.stroke();
  x.strokeStyle = '#e9e7df'; x.lineWidth = 3; x.beginPath(); x.arc(C, C, 0.268 * k, 0, Math.PI * 2); x.stroke();   // compound band
  x.fillStyle = '#e9e7df'; x.font = 'bold 15px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const a0 of [0, Math.PI]) {
    const word = 'RACE SLICK';
    for (let i = 0; i < word.length; i++) {
      const a = a0 - 0.6 + i * 0.13;
      x.save(); x.translate(C + Math.cos(a) * 0.3 * k, C + Math.sin(a) * 0.3 * k); x.rotate(a + Math.PI / 2); x.fillText(word[i], 0, 0); x.restore();
    }
  }
  // small markings between the words (generic: compound, size, rotation arrows, wear-indicator triangles)
  const ring = (text, a0, r, size, col, step) => {
    x.fillStyle = col; x.font = `bold ${size}px sans-serif`;
    for (let i = 0; i < text.length; i++) {
      const a = a0 - ((text.length - 1) * step) / 2 + i * step;
      x.save(); x.translate(C + Math.cos(a) * r, C + Math.sin(a) * r); x.rotate(a + Math.PI / 2); x.fillText(text[i], 0, 0); x.restore();
    }
  };
  for (const a0 of [Math.PI / 2, -Math.PI / 2]) {
    ring('OVAL  D2  DRY', a0, 0.3 * k, 7, '#a9a9a9', 0.07);
    ring('280/660 R15', a0, 0.342 * k, 5.5, '#6e6e6e', 0.055);
    ring('\u25B6', a0 - 0.7, 0.3 * k, 7, '#e9e7df', 0); ring('\u25B6', a0 + 0.7, 0.3 * k, 7, '#e9e7df', 0);
  }
  for (let i = 0; i < 6; i++) {                        // tread-wear indicator marks near the shoulder
    const a = (i / 6) * Math.PI * 2 + 0.26;
    x.save(); x.translate(C + Math.cos(a) * 0.35 * k, C + Math.sin(a) * 0.35 * k); x.rotate(a + Math.PI / 2);
    x.fillStyle = '#2a2a2a'; x.beginPath(); x.moveTo(-2.2, 1.5); x.lineTo(2.2, 1.5); x.lineTo(0, -1.5); x.closePath(); x.fill(); x.restore();
  }
  const g = x.createRadialGradient(C, C, 0.03 * k, C, C, 0.24 * k);
  g.addColorStop(0, '#5b6068'); g.addColorStop(0.7, '#2c2f34'); g.addColorStop(1, '#4a4e55');
  x.fillStyle = g; x.beginPath(); x.arc(C, C, 0.245 * k, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#0c0d0f';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    x.save(); x.translate(C + Math.cos(a) * 0.15 * k, C + Math.sin(a) * 0.15 * k); x.rotate(a);
    x.beginPath(); x.ellipse(0, 0, 0.055 * k, 0.04 * k, 0, 0, Math.PI * 2); x.fill(); x.restore();
  }
  x.fillStyle = '#c9a23a'; x.beginPath(); for (let s = 0; s < 6; s++) x.lineTo(C + Math.cos(s * Math.PI / 3) * 0.05 * k, C + Math.sin(s * Math.PI / 3) * 0.05 * k); x.closePath(); x.fill();
  x.fillStyle = '#3a3d42'; x.beginPath(); x.arc(C, C, 0.022 * k, 0, Math.PI * 2); x.fill();
  WHEEL_TEX = tex(c);
  return WHEEL_TEX;
}

// ---------- geometry helpers ----------
const ROD = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const _y = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function rodBetween(mesh, a, b, r) {
  _d.subVectors(b, a);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_y, _d.clone().normalize());
  mesh.scale.set(r, _d.length(), r);
  return mesh;
}
const boxAt = (x0, y0, z0, x1, y1, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
// A side-profile polygon (x, y) extruded across z (from -w/2 to w/2).
function profile(pts, w, bevel = 0.01) {
  const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -(w - 2 * bevel) / 2);
  return g;
}

const GEO = {};
function shared(lvl) {
  if (GEO[lvl]) return GEO[lvl];
  const L = LEVEL[lvl], G = {};
  // lower body: stations every L.step, plus L.arch per half arch, so the arches are round
  const xs = new Set();
  for (let x = X0; x < X1; x += L.step) xs.add(+x.toFixed(3));
  xs.add(X1);
  for (const xw of [XF, XR]) {
    for (let k = -L.arch; k <= L.arch; k++) xs.add(+(xw + ARCH * Math.sin((k / L.arch) * Math.PI / 2)).toFixed(4));
    xs.add(+(xw - ARCH - 0.04).toFixed(3)); xs.add(+(xw + ARCH + 0.04).toFixed(3));
  }
  const st = [...xs].filter((x) => x >= X0 && x <= X1).sort((a, b) => a - b).map(stationAt);
  G.body = loftArc(st, L.segs);
  G.cabin = loft(CAB.map(([x, ht, w]) => ({ x, y: CAB_Y, w, ht, hb: CAB_HB, n: CAB_N })), L.cabSegs, L.cabSub);
  // wheel-well liners (dark boxes inside the arches so the light never shows through under the bonnet)
  G.liner = boxAt(-ARCH - 0.02, 0.13, -0.64, ARCH + 0.02, 0.84, 0.64);
  // splitter, air dam and braces
  G.splitter = profile([[2.42, 0.075], [2.82, 0.075], [2.84, 0.095], [2.42, 0.1]], 1.74, 0.008);
  G.dam = boxAt(2.36, 0.09, -0.82, 2.63, 0.2, 0.82);
  G.brace = boxAt(-0.01, 0.1, -0.012, 0.01, 0.22, 0.012);
  // rear spoiler: a tall blade along the deck edge, leaning back, on three brackets
  G.blade = boxAt(-0.006, 0, -0.86, 0.006, 0.25, 0.86).rotateZ(0.38).translate(-2.44, 0.985, 0);
  G.bracket = profile([[-2.47, 0.99], [-2.4, 0.99], [-2.5, 1.16], [-2.53, 1.16]], 0.012, 0.003);
  G.spoilerEnd = profile([[-2.5, 0.96], [-2.2, 0.96], [-2.4, 1.05], [-2.58, 1.24], [-2.6, 1.2]], 0.012, 0.003);
  // side exhaust (two pipes out of the right rocker, ahead of the rear wheel), and their heat shield
  G.pipe = new THREE.CylinderGeometry(0.048, 0.05, 0.22, 10, 1, true).rotateX(Math.PI / 2);
  G.pipeTip = new THREE.CylinderGeometry(0.053, 0.053, 0.04, 10, 1, true).rotateX(Math.PI / 2);
  G.heat = boxAt(-0.86, 0.26, 0.975, -0.42, 0.29, 0.995);
  // decal planes
  G.door = new THREE.PlaneGeometry(0.66, 0.5);
  G.roofNum = new THREE.PlaneGeometry(0.72, 0.54).rotateX(-Math.PI / 2);
  G.decals = new THREE.PlaneGeometry(0.46, 0.26);
  G.nose = new THREE.PlaneGeometry(1.56, 0.39).rotateY(Math.PI / 2);
  G.tail = new THREE.PlaneGeometry(1.64, 0.51).rotateY(-Math.PI / 2);
  G.net = new THREE.PlaneGeometry(0.86, 0.26);
  // lights: red LED strip under the rear window, a centre rain light
  G.ledBar = boxAt(-0.012, -0.014, -0.62, 0.012, 0.014, 0.62);
  G.rainLamp = boxAt(-0.02, -0.04, -0.07, 0.02, 0.04, 0.07);
  // small mirror on the driver's door, roof flaps, roof rails
  G.mirror = boxAt(-0.07, -0.045, -0.08, 0.07, 0.045, 0.08);
  G.rail = boxAt(-0.45, 0, -0.012, 0.45, 0.035, 0.012);
  // interior
  G.dash = boxAt(0.12, 0.84, -0.78, 0.52, 1.0, 0.78);
  G.seat = boxAt(-0.62, 0.55, -0.24, -0.5, 1.2, 0.24);
  G.seatWing = boxAt(-0.6, 0.95, -0.02, -0.38, 1.18, 0.02);
  G.helmet = new THREE.SphereGeometry(0.15, 12, 9); G.helmet.scale(1.08, 1, 0.96);
  G.visor = new THREE.SphereGeometry(0.153, 10, 5, Math.PI - 0.85, 1.7, 1.12, 0.55); G.visor.scale(1.08, 1, 0.96);
  G.hStripe = new THREE.TorusGeometry(0.151, 0.02, 4, 14, Math.PI); G.hStripe.scale(1.08, 1, 1);
  G.torso = new THREE.SphereGeometry(1, 10, 7); G.torso.scale(0.17, 0.26, 0.23);
  G.wheelRim = new THREE.TorusGeometry(0.18, 0.022, 5, 16).rotateY(Math.PI / 2);
  G.wheelHub = new THREE.CylinderGeometry(0.045, 0.045, 0.06, 8).rotateZ(Math.PI / 2);
  G.wheelSpoke = boxAt(-0.01, -0.17, -0.018, 0.01, 0.0, 0.018);
  G.glove = new THREE.SphereGeometry(0.042, 7, 5);
  // steering-wheel display on the hub, facing the driver (-X): a bezel and the screen (2:1, like the atlas cell)
  G.screenBezel = boxAt(-0.012, -0.034, -0.066, 0.012, 0.034, 0.066);
  G.screen = new THREE.PlaneGeometry(0.11, 0.055).rotateY(-Math.PI / 2);
  // tyres: tread with rounded shoulders; faces carry the canvas
  const lathe = (w) => {
    const hw = w / 2;
    const p = [[R - 0.11, -hw], [R - 0.03, -hw], [R, -hw + 0.04], [R, hw - 0.04], [R - 0.03, hw], [R - 0.11, hw]].map(([a, b]) => new THREE.Vector2(a, b));
    return new THREE.LatheGeometry(p, L.lathe).rotateX(Math.PI / 2);
  };
  G.tyre = lathe(0.3);
  G.face = new THREE.CircleGeometry(R - 0.004, L.lathe);
  G.hub = new THREE.CylinderGeometry(0.07, 0.1, 0.06, 10).rotateX(Math.PI / 2);
  G.rotor = new THREE.CylinderGeometry(0.19, 0.19, 0.03, 16, 1, false).rotateX(Math.PI / 2);
  GEO[lvl] = G;
  return G;
}

let M = null;
function sharedMats() {
  if (M) return M;
  M = {
    tyre: mat(0x141414, 0.9, 0), dark: mat(0x1b1c1f, 0.7, 0.2), black: mat(0x0b0c0e, 0.85, 0.1),
    face: shiny(mat(0xffffff, 0.5, 0.5, { map: wheelTexture() })),
    metal: shiny(mat(0xa7acb3, 0.35, 0.85)), cage: shiny(mat(0xc9ccd0, 0.35, 0.7)), pipe: shiny(mat(0x8a7a66, 0.32, 0.9)),
    glass: shiny(new THREE.MeshPhysicalMaterial({ color: 0x1a2530, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.42,
      depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.02, side: THREE.DoubleSide, alphaMap: windowTexture(512, true) }), 1.5),
    spoiler: shiny(new THREE.MeshPhysicalMaterial({ color: 0x2a2f36, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.55,
      depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide }), 1.2),
    carbon: shiny(new THREE.MeshPhysicalMaterial({ color: 0x111316, roughness: 0.4, metalness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.12 }), 0.5),
    visor: shiny(mat(0x0b1116, 0.05, 0.6)), rotor: mat(0x3b3d40, 0.55, 0.7),
  };
  const sticker = (map, extra = {}) => paint(0xffffff, { map, transparent: true, alphaTest: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra });
  M.decals = sticker(decalTexture()); M.tail = sticker(tailTexture());
  // the nose sticker's printed headlights come up after dark (emissive mask; shared, updateStockMesh sets it)
  const noseGlow = noseGlowTexture();
  M.nose = sticker(noseTexture(), noseGlow ? { emissive: 0xfff1dc, emissiveMap: noseGlow, emissiveIntensity: 0 } : {});
  // the steering-wheel screen without a canvas (Node): a plain dark face, so the scene graph is the same
  M.screen = mat(0x050607, 0.1, 0.3);
  M.net = new THREE.MeshStandardMaterial({ color: 0xffffff, map: netTexture(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 });
  if (!M.net.map) { M.net.opacity = 0.35; }
  M.liner = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.85, metalness: 0.05, side: THREE.BackSide, alphaMap: windowTexture(512, false), alphaTest: 0.5 });
  M.vmatte = mat(0xffffff, 0.8, 0.08, { vertexColors: true });
  M.vmetal = shiny(mat(0xffffff, 0.3, 0.85, { vertexColors: true }));
  return M;
}

function add(parent, geo, m, x = 0, y = 0, z = 0, shadow = false) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  parent.add(mesh);
  return mesh;
}

export function buildStockMesh(livery) {
  const lvl = levelOf(), Lq = LEVEL[lvl];
  const root = new THREE.Group();
  const sprung = new THREE.Group(); root.add(sprung);
  const g = new THREE.Group(); sprung.add(g);
  const G = shared(lvl), M = sharedMats();
  const num = raceNumber(livery);
  const grime = { value: 0 };
  // DAMAGE VISUALS: crumples + scrapes per zone (front, rear, left, right) on the painted shell
  const dmgZ = { value: new THREE.Vector4() }, DBOX = [1.55, 2.65, -1.5, -2.55, 0.7, 1.0, 0.065];
  const bodyM = addGrime(paint(0xffffff, { map: bodyTexture(livery, Lq.tex) }), grime, 0.2, 0.75, dmgZ, DBOX);
  if (!bodyM.map) bodyM.color.setHex(livery.main);
  const cabM = addGrime(paint(0xffffff, { map: cabinTexture(livery, Lq.tex / 2), alphaMap: windowTexture(512, false), alphaTest: 0.5,
    side: Lq.interior ? THREE.FrontSide : THREE.DoubleSide }), grime, 0.5, 0.9, dmgZ, DBOX);
  if (!cabM.map) cabM.color.setHex(livery.main);
  const main = mat(livery.main), accent = mat(livery.accent), helmetM = mat(livery.helmet), suit = mat(livery.main);
  const vpaint = addGrime(paint(0xffffff, { vertexColors: true }), grime, 0.2, 0.75, dmgZ, DBOX);
  const C = (h) => new THREE.Color(h);
  const vmap = new Map([
    [main, [vpaint, C(livery.main)]], [accent, [vpaint, C(livery.accent)]], [helmetM, [vpaint, C(livery.helmet)]],
    [suit, [M.vmatte, C(livery.main)]], [M.dark, [M.vmatte, C(0x1b1c1f)]], [M.black, [M.vmatte, C(0x0b0c0e)]], [M.tyre, [M.vmatte, C(0x141414)]],
    [M.metal, [M.vmetal, C(0xa7acb3)]], [M.cage, [M.vmetal, C(0xc9ccd0)]], [M.pipe, [M.vmetal, C(0x8a7a66)]], [M.rotor, [M.vmatte, C(0x3b3d40)]],
  ]);
  const numTex = numberTexture(num, livery);
  const numM = paint(0xffffff, { map: numTex, emissive: 0xffffff, emissiveMap: numTex, emissiveIntensity: 0,
    transparent: true, alphaTest: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  if (!numTex) numM.opacity = 0;

  // ---- shell ----
  add(g, G.body, bodyM, 0, 0, 0, true);
  add(g, G.cabin, cabM, 0, 0, 0, true);
  add(g, G.cabin, M.glass);
  if (Lq.interior) add(g, G.cabin, M.liner);   // dark headliner and pillar trim, seen from inside and through the windows
  for (const xw of [XF, XR]) add(g, G.liner, M.black, xw, 0, 0);
  add(g, G.dam, M.black);
  // decals: door numbers, contingency blocks, nose / tail stickers, roof number
  for (const s of [-1, 1]) {
    const d = add(g, G.door, numM, -0.12, 0.6, s * 0.992); d.rotation.y = s > 0 ? 0 : Math.PI;
    const k = add(g, G.decals, M.decals, 0.66, 0.42, s * 0.992); k.rotation.y = s > 0 ? 0 : Math.PI;
  }
  add(g, G.roofNum, numM, -0.58, 1.292, 0);
  add(g, G.nose, M.nose, X1 + 0.004, 0.345, 0);
  add(g, G.tail, M.tail, X0 - 0.004, 0.67, 0);
  // side exhaust (right), heat shield above it
  for (const x of [-0.56, -0.7]) { add(g, G.pipe, M.pipe, x, 0.2, 0.93); add(g, G.pipeTip, M.black, x, 0.2, 1.03); }
  add(g, G.heat, M.metal);
  // ---- parts that can come off: the splitter (with the bumper) and the rear spoiler ----
  const splitter = new THREE.Group(); g.add(splitter);
  add(splitter, G.splitter, M.carbon, 0, 0, 0, true);
  for (const z of [-0.6, 0, 0.6]) add(splitter, G.brace, M.dark, 2.5, 0, z);
  const spoiler = new THREE.Group(); g.add(spoiler);
  add(spoiler, G.blade, M.spoiler, 0, 0, 0, true);
  for (const z of [-0.45, 0.45]) add(spoiler, G.bracket, M.metal, 0, 0, z);
  for (const s of [-1, 1]) add(spoiler, G.spoilerEnd, M.black, 0, 0, s * 0.87);
  // ---- lights ----
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x551010, emissive: 0xff1a1a, emissiveIntensity: 0.5 });
  add(g, G.ledBar, lightMat, X0 - 0.012, 0.93, 0);
  const rainMat = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xff0d06, emissiveIntensity: 0, roughness: 0.3 });
  add(g, G.rainLamp, rainMat, X0 - 0.01, 0.52, 0);
  // soft glows (Medium / High; one Points draw call, hidden on Low): the printed headlights, the taillight
  // stickers (brighter on the brakes) and the rain light
  const glow = makeGlow([[X1 + 0.02, 0.38, 0.54, 1, 0, 0, 0.5], [X1 + 0.02, 0.38, -0.54, 1, 0, 0, 0.5],
    [X0 - 0.03, 0.79, 0.545, -1, 0, 0, 0.5], [X0 - 0.03, 0.79, -0.545, -1, 0, 0, 0.5], [X0 - 0.03, 0.52, 0, -1, 0, 0, 0.45]]);
  g.add(glow);
  // ---- trim (not on Low) ----
  if (Lq.trim) {
    add(g, G.mirror, M.black, 0.42, 1.0, -0.9);
    for (const z of [-0.6, 0.6]) add(g, G.rail, accent, -0.5, 1.2, z).rotation.x = z > 0 ? -0.55 : 0.55;
  }
  // ---- interior: roll cage, seat, dash, driver; window net on the driver's side ----
  const cage = (a, b, r = 0.022) => { const m = new THREE.Mesh(ROD, M.cage); rodBetween(m, a, b, r); g.add(m); };
  for (const s of [-1, 1]) {
    cage(V(-0.52, 0.9, s * 0.74), V(-0.5, 1.21, s * 0.6));          // main hoop legs
    cage(V(0.5, 0.92, s * 0.78), V(-0.04, 1.22, s * 0.62));          // A-pillar bars
    cage(V(-0.04, 1.22, s * 0.62), V(-0.5, 1.21, s * 0.6));          // roof rails
    cage(V(0.45, 0.97, s * 0.8), V(-0.5, 0.95, s * 0.79));           // top door bar (shows at the belt line)
    if (Lq.interior) { cage(V(-0.5, 1.21, s * 0.6), V(-1.45, 0.95, s * 0.56)); cage(V(0.35, 0.75, s * 0.8), V(-0.45, 0.85, s * 0.8)); }
  }
  cage(V(-0.5, 1.21, -0.6), V(-0.5, 1.21, 0.6));
  cage(V(-0.04, 1.22, -0.62), V(-0.04, 1.22, 0.62));
  cage(V(-0.52, 0.9, 0.74), V(-0.5, 1.21, -0.6));                    // hoop diagonal
  if (Lq.interior) { add(g, G.dash, M.dark); add(g, G.seatWing, M.dark, 0, 0, DRV_Z - 0.2); add(g, G.seatWing, M.dark, 0, 0, DRV_Z + 0.2); }
  add(g, G.seat, M.dark, 0, 0, DRV_Z);
  const net = add(g, G.net, M.net, -0.08, 1.09, -0.845); net.rotation.y = Math.PI; net.rotation.x = -0.12;
  const driver = new THREE.Group(); g.add(driver);
  add(driver, G.torso, suit, -0.42, 0.86, DRV_Z, true);
  const helmet = new THREE.Group(); helmet.position.set(EYE.x - 0.06, EYE.y - 0.02, EYE.z); g.add(helmet);
  add(helmet, G.helmet, helmetM);
  add(helmet, G.visor, M.visor);
  add(helmet, G.hStripe, accent);
  // low and forward: the cockpit view looks over it
  const swT = new THREE.Group(); swT.position.set(0.08, 0.9, DRV_Z); swT.rotation.z = -0.45; g.add(swT);
  const sw = new THREE.Group(); swT.add(sw);
  add(sw, G.wheelRim, M.black);
  let dispTex = null;
  if (Lq.interior) {
    add(sw, G.wheelHub, M.dark);
    // live display (gear + rev lights, Medium / High): a per-car window into the shared atlas (vehicleDetail.js)
    dispTex = displayTexture();
    const screenMat = dispTex ? shiny(new THREE.MeshStandardMaterial({ color: 0x000000, map: dispTex, emissive: 0xffffff, emissiveMap: dispTex,
      emissiveIntensity: 1.15, roughness: 0.08, metalness: 0.3 }), 0.5) : M.screen;
    add(sw, G.screenBezel, M.black, -0.03, 0.06, 0);
    add(sw, G.screen, screenMat, -0.043, 0.06, 0);
    for (const a of [0, 2.1, -2.1]) add(sw, G.wheelSpoke, M.dark).rotation.x = a;
    for (const s of [-1, 1]) {
      add(sw, G.glove, M.black, -0.02, 0.02, s * 0.175);
      const fore = new THREE.Mesh(ROD, suit); rodBetween(fore, V(-0.02, 0.02, s * 0.175), V(-0.3, -0.12, s * 0.22), 0.038); sw.add(fore);
    }
  }
  const eyeMark = new THREE.Object3D(); eyeMark.position.copy(EYE); eyeMark.position.x += 0.0; eyeMark.position.y += 0.06; g.add(eyeMark);

  // ---- wheels: pivot (steer, camber) -> tyre + spin (faces, hub) ----
  const wheels = [];
  const wheel = (x, z, front) => {
    const s = Math.sign(z);
    const pivot = new THREE.Group(); pivot.position.set(x, R, z); root.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    add(pivot, G.tyre, M.tyre, 0, 0, 0, true);
    const outer = add(spin, G.face, M.face, 0, 0, s * 0.125); if (s < 0) outer.rotation.y = Math.PI;
    if (Lq.trim) { add(spin, G.hub, M.metal, 0, 0, s * 0.12).scale.z = s; add(pivot, G.rotor, M.rotor, 0, 0, -s * 0.02); }
    bake(spin, vmap);
    // Medium / High: the pivot's matte parts (tyre, brake rotor) bake into the tyre wear material in place of
    // the shared matte one, so the draw calls stay the same; only the tyre (TYRE_MARK) gets the tread shader
    let wear = null, vm = vmap;
    if (lvl !== 'low') {
      wear = tyreWearMaterial(R, 0.15, 0);
      vm = new Map(vmap); vm.set(M.tyre, [wear, TYRE_MARK]); vm.set(M.rotor, [wear, new THREE.Color(0x3b3d40)]);
    }
    bake(pivot, vm, true);
    wheels.push({ pivot, spin, front, wear });
  };
  wheel(XF, TRACK, true); wheel(XF, -TRACK, true);
  wheel(XR, TRACK, false); wheel(XR, -TRACK, false);

  bake(helmet, vmap, false);
  bake(sw, vmap, false);
  bake(splitter, vmap);
  bake(spoiler, vmap);
  bake(driver, vmap, true);
  bake(g, vmap);

  const d = root.userData;
  d.kind = 'stock';
  d.wheels = wheels;
  d.sprung = sprung; d.body = g;
  d.parts = { spoiler, splitter }; d.lost = { spoiler: false, splitter: false };
  d.rearLight = lightMat; d.rainLight = rainMat; d.glow = glow; d.headMat = M.nose;
  d.disp = dispTex;
  d.steeringWheel = sw; d.helmet = helmet; d.helmetBase = helmet.position.clone();
  d.eyeMark = eyeMark;
  d.number = num; d.numMat = numM; d.grime = grime;
  d.dmgZ = dmgZ.value; d.zone = [0, 0, 0, 0]; d._imp = null;
  d.phase = (num % 7) * 0.13;
  d.motion = new BodyMotion('stock', STOCK_WB);
  d._t = null; d._v = 0; d._ax = 0; d._ay = 0; d._hy = 0;
  d.level = lvl;
  return root;
}

// Pose the car from the simulation state c (live car, replay proxy or podium proxy).
const WHEEL_SIDE = [1, -1, 1, -1], NO_PARTS = {};
export function updateStockMesh(mesh, c) {
  const d = mesh.userData;
  mesh.position.set(c.x, c.airY || 0, c.z);
  mesh.rotation.y = -c.h;
  const pl = (c.partsLost && !Array.isArray(c.partsLost)) ? c.partsLost : NO_PARTS;
  // ---- parts off: the spoiler (partsLost.rearWing) and the splitter with the bumper ----
  for (const [name, key] of [['spoiler', 'rearWing'], ['splitter', 'bumper']]) {
    const lost = !!pl[key];
    if (lost === d.lost[name]) continue;
    d.lost[name] = lost; d.parts[name].visible = !lost;
  }
  // ---- wheels: steer, spin; a bent corner (c.wheelDamage / replay c.wheelBend) cambers and wobbles ----
  const wdArr = Array.isArray(c.wheelDamage) ? c.wheelDamage : null, wb = c.wheelBend || null;
  for (let k = 0; k < 4; k++) {
    const w = d.wheels[k];
    const bend = clamp(Math.max(wdArr ? wdArr[k] || 0 : 0, wb ? wb[k] || 0 : 0), 0, 1);
    const wob = bend * 0.05 * Math.sin(c.wheelRot || 0);
    w.pivot.rotation.y = (w.front ? -(c.steer || 0) : 0) + WHEEL_SIDE[k] * bend * 0.1 + wob;
    w.pivot.rotation.x = -WHEEL_SIDE[k] * bend * 0.22 + wob * 0.6;
    w.spin.rotation.z = -(c.wheelRot || 0);
  }
  d.steeringWheel.rotation.x = clamp((c.steer || 0) * 7, -2.4, 2.4);
  const braking = (c.input?.brake || 0) > 0.1;
  d.rearLight.emissiveIntensity = braking ? 3.5 : 0.5;

  // ---- body on its springs (sim clock; a replay seek or reset settles them) ----
  const t = c.t || 0, mo = d.motion;
  let dt = d._t === null ? 0 : t - d._t;
  if (d._t !== null && (dt < 0 || dt > 0.25)) { mo.reset(); d._ax = 0; d._ay = 0; d._v = c.v || 0; }
  d._t = t;
  if (!(dt > 0) || dt > 0.25) dt = 0;
  const v = c.v || 0, sp = Math.abs(v);
  // impacts: a fresh c.kick (impact.js) jolts the body and the driver's head
  const kk = c.kick;
  const kickNew = !!kk && (c.kickSeq !== undefined ? c.kickSeq !== d._kseq : kk !== d._kick);
  if (kickNew) {
    d._kick = kk; d._kseq = c.kickSeq;
    mo.front.kick(-(kk.pitch || 0) * mo.wb * 0.5); mo.rear.kick((kk.pitch || 0) * mo.wb * 0.5);
    mo.rollS.kick(kk.roll || 0); mo.hz.kick(kk.head || 0);
  }
  if (dt > 0) {
    const ax = clamp((v - d._v) / dt, -60, 30), ay = clamp(c.ay !== undefined ? c.ay : v * (c.yawRate || 0), -60, 60);
    const k = 1 - Math.exp(-dt * 20);
    d._ax += (ax - d._ax) * k; d._ay += (ay - d._ay) * k;
    mo.step(d._ax, d._ay, dt);
    const hy = -clamp((c.steer || 0) * 2.2 + d._ay * 0.005, -0.4, 0.4);
    d._hy += (hy - d._hy) * (1 - Math.exp(-dt * 5));
  }
  d._v = v;
  const sprung = d.sprung;
  sprung.rotation.z = clamp(mo.pitch, -0.05, 0.05);
  sprung.rotation.x = clamp(mo.roll, -0.065, 0.065);
  const shim = Math.max(0, (c.damage || 0) - 0.4) * 0.025;   // DAMAGE: a wrecked car shakes at speed
  if (shim > 0 && sp > 5) { const k = shim * clamp(sp / 30, 0, 1); sprung.rotation.x += k * Math.sin(t * 13.1 + (c.pullDir || 1)); sprung.rotation.z += k * 0.5 * Math.sin(t * 8.7); }
  sprung.position.y = clamp(mo.heave, -0.06, 0.06) - 0.008 * clamp(sp / 80, 0, 1);
  if (c.kerb && sp > 8) sprung.position.y += 0.014 * Math.sin(t * 88) * clamp(sp / 30, 0, 1);
  const hb = d.helmetBase;
  d.helmet.position.set(hb.x + mo.headX, hb.y, hb.z + mo.headZ);
  d.helmet.rotation.set(clamp(mo.headZ * 2, -0.12, 0.12), d._hy, clamp(-mo.headX * 2, -0.12, 0.12));

  // ---- rain light, lit numbers, grime ----
  d.rainLight.emissiveIntensity = rainPulse(t, d.phase) * 1.1;
  d.rainLight.color.setHex(RAIN.on ? 0x5a1010 : 0x2a0808);
  d.numMat.emissiveIntensity = RAIN.night * 0.4;
  // headlights (the printed lamps) come up after dark and in the rain; glows on Medium / High
  const head = clamp(RAIN.night * 1.5 + (RAIN.on ? 0.45 : 0), 0, 1), rp = rainPulse(t, d.phase);
  d.headMat.emissiveIntensity = 2.2 * head;
  const gl = d.glow;
  gl.visible = quality().level !== 'low' && (head > 0.02 || braking || RAIN.on);
  if (gl.visible) {
    const hk = head * 1.1, tk = braking ? 0.8 + 0.5 * RAIN.night : 0.22 * RAIN.night, rk = rp * 0.5;
    setGlow(gl, 0, hk, hk * 0.93, hk * 0.8); setGlow(gl, 1, hk, hk * 0.93, hk * 0.8);
    setGlow(gl, 2, tk, tk * 0.07, tk * 0.03); setGlow(gl, 3, tk, tk * 0.07, tk * 0.03); setGlow(gl, 4, rk, rk * 0.06, rk * 0.03);
  }
  // steering-wheel display: gear and rev lights (the V8 pulls from ~1,800 to 9,200 rpm)
  if (d.disp) { const gr = gearAndRpm(v, 'stock'); setDisplay(d.disp, v < -0.3 ? -1 : sp < 0.3 ? 0 : gr.gear, (gr.rpm - 4000) / 5200); }
  // tyre wear, heat and flat spots on the tread (Medium / High)
  for (let k = 0; k < 4; k++) if (d.wheels[k].wear) poseTyreWear(d.wheels[k].wear, c.tyres, k ^ 1, c.wheelRot || 0, sp);
  const nLost = (pl.rearWing ? 1 : 0) + (pl.bumper ? 1 : 0) + (pl.panelL ? 1 : 0) + (pl.panelR ? 1 : 0);
  d.grime.value = clamp((c.damage || 0) * 0.7 + Math.max(0, c.laps || 0) * 0.09 + nLost * 0.06, 0, 0.85);
  // DAMAGE VISUALS: each new hit crumples its zone (impact.js parts: nose, rear, sideL, sideR, wheel corners)
  const imp = c.impact, z = d.zone, dm = c.damage || 0;
  if (imp && imp !== d._imp && !c.replay) {
    const part = imp.part === 'sideL' ? 'sidepodL' : imp.part === 'sideR' ? 'sidepodR' : imp.part;
    const ch = Math.cos(c.h), sh = Math.sin(c.h), dx = (imp.x ?? c.x) - c.x, dz = (imp.z ?? c.z) - c.z;
    addZoneDamage(z, part, dx * ch + dz * sh, -dx * sh + dz * ch, imp.sev ?? imp.strength ?? 0);
  }
  d._imp = imp || null;
  if (dm < (d._dmg0 || 0) - 0.05 && !c.replay) z.fill(0);   // a repair / reset took the damage away
  d._dmg0 = dm;
  const base = dm * 0.3;
  d.dmgZ.set(Math.max(z[0], base, pl.bumper ? 0.8 : 0), Math.max(z[1], base, pl.rearWing ? 0.55 : 0),
    Math.max(z[2], base, pl.panelL ? 0.85 : 0), Math.max(z[3], base, pl.panelR ? 0.85 : 0));
  poseTyres(mesh, c, THREE);   // TYRES: a punctured tyre squashes, shreds and runs on the rim
}

// World position of the driver's eyes (for the cockpit camera).
export function stockEye(mesh, out = new THREE.Vector3()) {
  mesh.updateMatrixWorld(true);
  return mesh.userData.eyeMark.getWorldPosition(out);
}
