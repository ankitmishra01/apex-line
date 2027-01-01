// Original race truck (cab-over tractor unit, no trailer) built procedurally. Local +X is forward, +Y up,
// +Z is the driver's right, the same as carMesh.js, so main can swap buildCarMesh/updateCarMesh for these.
// The origin sits on the road midway between the axles (wheelbase 3.7 m, physics SPECS.truck.WB).
// Size: ~6.1 m long over the splitter, 2.55 m wide, ~3.3 m tall at the roof deflector.
//
//   root (position, yaw)
//    ├ wheels: pivot (steer, front only) └ spin (roll); tyres are lathed, faces carry a canvas rim with hub
//    └ sprung (roll centre ~0.9 m up: rolls with c.roll, pitches with c.pitch) └ body
//         tall boxy cab with a lofted livery shell, raked windscreen, roof deflector, sun visor and cab-side
//         extenders, big grille and headlights, bumper with intake and splitter, side skirts, fenders,
//         exhaust stacks, chassis cover, rear crash bumper with mud flaps, brake light bars, mirrors on arms,
//         race number on both doors and the roof; inside: dashboard, roll cage, seat and the driver
//         (helmet in the livery, hands on a steering wheel that turns with the front wheels).
//
// No real manufacturer, logo or series: the shapes and the livery are generic, from the team colours.
// Static parts are baked (carMesh.js bake) into one mesh per material per moving group (~22 meshes a truck).
//
// userData used elsewhere: wheels [{pivot, spin, front}], sprung (the rolling body group), rearLight
// (brake light material), rainLight (material), pose {roll, pitch, steer} (what the mesh shows: replays can
// read or set it), eyeMark (Object3D at the driver's eyes; truckEye(mesh, out) gives its world position).
// emitTruckFx(fx, c) is the truck's per-step particle call (in place of Effects.tyre): diesel smoke from
// the stacks on throttle, the water-cooled brakes' spray, plus the usual tyre smoke, dust and rain spray.
import * as THREE from '../vendor/three.module.js';
import { poseTyres } from './tyres.js';   // TYRES: deflated / shredded tyres
import { useSkyEnv } from './sky.js';
import { RAIN, rainPulse, addGrime, addZoneDamage, bake, mergeGeos, loft } from './carMesh.js';
import { gearAndRpm } from './audio.js';
import { quality } from './quality.js';
import { tyreWearMaterial, poseTyreWear, TYRE_MARK, makeGlow, setGlow } from './vehicleDetail.js';

const mat = (color, rough = 0.45, metal = 0.25, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const paint = (color, extra = {}, rough = 0.32, metal = 0.25, env = 1) =>
  useSkyEnv(new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, clearcoat: 1, clearcoatRoughness: 0.08, ...extra }), env);
const shiny = (m, scale = 1) => useSkyEnv(m, scale);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const luma = (c) => (((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114) / 255;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const TRUCK_WB = 3.7, TRUCK_R = 0.52;
const XF = TRUCK_WB / 2, XR = -TRUCK_WB / 2, R = TRUCK_R;
const ROLL_Y = 0.9;                         // roll centre height
const EYE = V(1.5, 2.63, -0.5);             // driver's eyes (left-hand drive), body frame
export const STACKS = [[0.52, 3.28, 1.02], [0.52, 3.28, -1.02]];   // exhaust stack tips (fwd, up, right)

// ---------- canvas textures (null in Node: the tests build the scene graph without a canvas) ----------
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const NUMBERS = [3, 8, 11, 14, 22, 27, 33, 44, 55, 61, 77, 88];
function raceNumber(livery) {
  const h = ((livery.main * 2654435761) ^ (livery.accent * 40503) ^ (livery.helmet || 0)) >>> 0;
  return NUMBERS[h % NUMBERS.length];
}
function numberTexture(num, livery) {
  if (typeof document === 'undefined') return null;
  const [c, x] = canvas(256, 160);
  x.fillStyle = '#f5f5f2'; x.beginPath(); x.roundRect(14, 12, 228, 136, 30); x.fill();
  x.strokeStyle = hex(livery.accent); x.lineWidth = 6; x.stroke();
  x.fillStyle = luma(livery.accent) < 0.75 ? hex(livery.accent) : hex(livery.main);
  x.font = 'italic 900 112px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), 128, 86);
  return tex(c);
}
// Cab shell livery. Loft UVs: u along X (0 at the cab back, 1 at the front), v round the section:
// 0 bottom, 0.25 the right (+Z) side, 0.5 the top (the cab floor and dash, seen through the glass: dark),
// 0.75 the left side. Base colour, a rising accent sweep on each flank, a thin pinstripe, dark lower edge.
function cabTexture(livery) {
  if (typeof document === 'undefined') return null;
  const [c, x] = canvas(512, 512), W = 512, H = 512;
  const row = (v) => (1 - v) * H;
  const main = hex(livery.main), acc = hex(livery.accent);
  const pin = luma(livery.accent) > 0.5 ? '#151515' : '#f4f4f0';
  x.fillStyle = main; x.fillRect(0, 0, W, H);
  x.fillStyle = '#18191c';
  x.fillRect(0, row(0.06), W, row(0) - row(0.06)); x.fillRect(0, row(1), W, row(0.94) - row(1));   // underside
  x.fillRect(0, row(0.6), W, row(0.4) - row(0.6));                                                  // cab floor / dash
  for (const [v, s] of [[0.25, 1], [0.75, -1]]) {
    // accent sweep: low at the back of the cab, rising toward the front corner
    x.fillStyle = acc;
    x.beginPath();
    x.moveTo(0, row(v - 0.1 * s)); x.lineTo(W * 0.45, row(v - 0.06 * s)); x.lineTo(W, row(v + 0.09 * s));
    x.lineTo(W, row(v + 0.15 * s)); x.lineTo(W * 0.45, row(v + 0.0 * s)); x.lineTo(0, row(v - 0.05 * s)); x.closePath(); x.fill();
    x.fillStyle = pin;
    x.beginPath();
    x.moveTo(0, row(v - 0.035 * s)); x.lineTo(W * 0.45, row(v + 0.015 * s)); x.lineTo(W, row(v + 0.165 * s));
    x.lineTo(W, row(v + 0.18 * s)); x.lineTo(W * 0.45, row(v + 0.028 * s)); x.lineTo(0, row(v - 0.022 * s)); x.closePath(); x.fill();
    // door shut lines and a handle recess (the door spans u ~0.25..1)
    x.strokeStyle = 'rgba(0,0,0,0.45)'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(W * 0.27, row(v - 0.2)); x.lineTo(W * 0.27, row(v + 0.2)); x.stroke();
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(W * 0.31, row(v + 0.13 * s) - 4, 26, 8);
  }
  return tex(c);
}
// Front grille: a dark honeycomb behind horizontal bars, in a bright surround.
function grilleTexture() {
  if (typeof document === 'undefined') return null;
  const [c, x] = canvas(256, 128);
  x.fillStyle = '#0c0d0f'; x.fillRect(0, 0, 256, 128);
  x.strokeStyle = '#26282c'; x.lineWidth = 1.5;
  for (let r = 0; r < 14; r++) for (let k = 0; k < 28; k++) {
    const cx = k * 9.5 + (r % 2) * 4.75, cy = r * 9.5;
    x.beginPath();
    for (let a = 0; a < 6; a++) x.lineTo(cx + Math.cos(a * Math.PI / 3) * 4.6, cy + Math.sin(a * Math.PI / 3) * 4.6);
    x.closePath(); x.stroke();
  }
  for (let r = 0; r < 5; r++) {
    const y = 14 + r * 24;
    const g = x.createLinearGradient(0, y - 4, 0, y + 4);
    g.addColorStop(0, '#d9dde2'); g.addColorStop(0.5, '#7d838b'); g.addColorStop(1, '#3a3e44');
    x.fillStyle = g; x.fillRect(10, y - 4, 236, 8);
  }
  x.strokeStyle = '#c9cdd2'; x.lineWidth = 8; x.beginPath(); x.roundRect(4, 4, 248, 120, 18); x.stroke();
  return tex(c);
}
// Wheel face: sidewall with a band of plain lettering, a polished disc rim with hand holes,
// ten wheel nuts round a raised hub. Shared.
let WHEEL_TEX = null;
function wheelTexture() {
  if (typeof document === 'undefined') return null;
  if (WHEEL_TEX) return WHEEL_TEX;
  const [c, x] = canvas(256, 256), C = 128, k = 128 / R;      // px per metre
  x.fillStyle = '#121212'; x.beginPath(); x.arc(C, C, 128, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#1f1f1f'; x.lineWidth = 3;
  for (const r of [0.48, 0.4]) { x.beginPath(); x.arc(C, C, r * k, 0, Math.PI * 2); x.stroke(); }
  x.fillStyle = '#9a9a9a'; x.font = 'bold 13px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const a0 of [0, Math.PI]) {
    const word = 'RACE  315/70';
    for (let i = 0; i < word.length; i++) {
      const a = a0 - 0.7 + i * 0.125;
      x.save(); x.translate(C + Math.cos(a) * 0.44 * k, C + Math.sin(a) * 0.44 * k); x.rotate(a + Math.PI / 2);
      x.fillText(word[i], 0, 0); x.restore();
    }
  }
  // rim: polished disc, darker dish toward the hub
  const g = x.createRadialGradient(C, C, 0.06 * k, C, C, 0.3 * k);
  g.addColorStop(0, '#8d939b'); g.addColorStop(0.55, '#c9ced4'); g.addColorStop(0.85, '#eef1f4'); g.addColorStop(1, '#9ea4ab');
  x.fillStyle = g; x.beginPath(); x.arc(C, C, 0.3 * k, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#5b6067'; x.lineWidth = 2; x.beginPath(); x.arc(C, C, 0.27 * k, 0, Math.PI * 2); x.stroke();
  // hand holes
  x.fillStyle = '#16171a';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    x.save(); x.translate(C + Math.cos(a) * 0.215 * k, C + Math.sin(a) * 0.215 * k); x.rotate(a);
    x.beginPath(); x.ellipse(0, 0, 0.035 * k, 0.05 * k, 0, 0, Math.PI * 2); x.fill(); x.restore();
  }
  // nut circle
  x.fillStyle = '#5d6168'; x.beginPath(); x.arc(C, C, 0.145 * k, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#d7dadf';
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    x.beginPath();
    for (let s = 0; s < 6; s++) x.lineTo(C + Math.cos(a) * 0.115 * k + Math.cos(s * Math.PI / 3) * 0.018 * k, C + Math.sin(a) * 0.115 * k + Math.sin(s * Math.PI / 3) * 0.018 * k);
    x.closePath(); x.fill();
  }
  x.fillStyle = '#2b2e33'; x.beginPath(); x.arc(C, C, 0.075 * k, 0, Math.PI * 2); x.fill();
  WHEEL_TEX = tex(c);
  return WHEEL_TEX;
}

// ---------- shared geometry (built once) ----------
const ROD = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const _y = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function rodBetween(mesh, a, b, r) {
  _d.subVectors(b, a);
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_y, _d.clone().normalize());
  mesh.scale.set(r, _d.length(), r);
  return mesh;
}
// Box from min/max corners.
const boxAt = (x0, y0, z0, x1, y1, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
// One flat quad (p0..p3 counter-clockwise seen from the front side).
function quad(p0, p1, p2, p3) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...p0, ...p1, ...p2, ...p3], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}
// A side-profile polygon (x, y) extruded across the width (z from -w/2 to w/2), softly bevelled.
function profile(pts, w, bevel = 0.03) {
  const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -(w - 2 * bevel) / 2);
  return g;
}

let G = null;
function shared() {
  if (G) return G;
  G = {};
  // cab shell below the beltline: boxy, with rounded vertical corners at the front (u 0..1 = x 0.72..2.88)
  G.cab = loft([
    { x: 0.72, y: 1.6, w: 1.2, ht: 0.52, hb: 0.5, n: 7 },
    { x: 1.4, y: 1.6, w: 1.22, ht: 0.52, hb: 0.5, n: 7 },
    { x: 2.55, y: 1.6, w: 1.22, ht: 0.52, hb: 0.5, n: 6.5 },
    { x: 2.8, y: 1.6, w: 1.17, ht: 0.51, hb: 0.49, n: 5 },
    { x: 2.88, y: 1.6, w: 1.06, ht: 0.48, hb: 0.46, n: 4 },
  ], 24, 2);
  // roof with the sculpted deflector sweeping up to the back, and the sun visor over the windscreen
  G.roof = profile([[2.62, 2.9], [2.6, 2.98], [2.3, 3.02], [1.6, 3.03], [1.05, 3.22], [0.74, 3.34], [0.7, 3.3], [0.7, 2.9]], 2.36, 0.04);
  G.visor = profile([[2.6, 2.94], [2.82, 2.93], [2.84, 2.96], [2.6, 3.0]], 2.3, 0.015);
  // cab-side extenders: tall fins closing the gap to the chassis behind the cab
  G.extender = profile([[0.74, 1.12], [0.74, 3.28], [0.5, 3.2], [0.42, 2.6], [0.42, 1.3], [0.5, 1.12]], 0.05, 0.01);
  G.backWall = boxAt(0.7, 1.12, -1.16, 0.78, 2.92, 1.16);                     // full-height cab back
  // cab back detail (seen most, from the chase camera): panel seams, a ladder, air / electric lines to the
  // fifth wheel from a bracket, a roof spoiler behind the deflector
  G.seamH = boxAt(-0.01, -0.012, -1.12, 0.01, 0.012, 1.12);
  G.seamV = boxAt(-0.01, -0.78, -0.012, 0.01, 0.78, 0.012);
  G.ladderRail = boxAt(-0.02, 1.22, -0.02, 0.02, 2.88, 0.02);
  G.rung = boxAt(-0.018, -0.014, -0.17, 0.018, 0.014, 0.17);
  G.bracket = boxAt(0.6, 1.86, 0.22, 0.7, 2.08, 0.78);
  const line = (z, droop) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    V(0.6, 1.97, z), V(0.35, 1.8 - droop, z - 0.03), V(0.0, 1.5 - droop, z - 0.1), V(-0.3, 1.32, z - 0.15)]), 10, 0.022, 5, false);
  G.lineR = line(0.34, 0.06); G.lineB = line(0.5, 0.1); G.lineY = line(0.66, 0.14);
  G.spoiler = profile([[0.3, 3.36], [0.78, 3.38], [0.78, 3.43], [0.32, 3.42]], 2.3, 0.01);
  G.spoilerEnd = boxAt(0.28, 3.18, -0.012, 0.8, 3.47, 0.012);
  G.rearNum = new THREE.PlaneGeometry(0.62, 0.39).rotateY(-Math.PI / 2);
  // exposed chassis behind the cab: two rails, a catwalk plate, the fifth-wheel plate (flat disc + throat)
  G.rail = boxAt(-2.56, 0.84, -0.07, 0.7, 1.14, 0.07);
  G.cross = boxAt(-0.04, 0.88, -0.45, 0.04, 1.1, 0.45);
  G.catwalk = boxAt(0.05, 1.12, -0.98, 0.66, 1.16, 0.98);
  G.fifthBase = boxAt(-0.98, 1.14, -0.56, -0.12, 1.2, 0.56);
  G.fifth = new THREE.CylinderGeometry(0.46, 0.46, 0.06, 18).translate(-0.55, 1.23, 0);
  G.throat = boxAt(-1.02, 1.262, -0.08, -0.55, 1.268, 0.08);
  G.shield = new THREE.CylinderGeometry(0.105, 0.105, 0.95, 10, 1, true);
  G.quarter = boxAt(0.74, 2.1, 1.14, 1.32, 2.92, 1.2);                       // rear quarter beside the window
  G.dash = boxAt(2.32, 2.1, -1.12, 2.76, 2.33, 1.12);
  G.seat = mergeGeos([[boxAt(1.12, 2.1, -0.24, 1.26, 2.85, 0.24), null, null, null], [boxAt(1.2, 2.06, -0.24, 1.7, 2.2, 0.24), null, null, null]]);
  // glazing
  G.screen = quad([2.8, 2.12, 1.14], [2.8, 2.12, -1.14], [2.58, 2.9, -1.1], [2.58, 2.9, 1.1]);
  {
    const s = new THREE.Shape([[1.32, 2.12], [2.79, 2.12], [2.57, 2.9], [1.32, 2.9]].map(([a, b]) => new THREE.Vector2(a, b)));
    G.sideGlass = new THREE.ShapeGeometry(s);
  }
  // front end
  G.grille = quad([2.885, 1.3, 0.66], [2.885, 1.3, -0.66], [2.885, 2.0, -0.66], [2.885, 2.0, 0.66]);
  G.headlight = boxAt(-0.02, -0.075, -0.21, 0.02, 0.075, 0.21);
  G.lampBezel = boxAt(-0.03, -0.1, -0.24, 0.0, 0.1, 0.24);
  G.bumper = profile([[2.56, 0.3], [2.98, 0.34], [3.0, 0.9], [2.92, 1.12], [2.56, 1.12]], 2.42, 0.05);
  G.intake = quad([3.006, 0.46, 0.8], [3.006, 0.46, -0.8], [3.006, 0.8, -0.8], [3.006, 0.8, 0.8]);
  G.splitter = profile([[2.5, 0.15], [3.12, 0.15], [3.14, 0.2], [2.5, 0.22]], 2.5, 0.01);
  G.splitFence = boxAt(2.6, 0.2, -0.015, 3.1, 0.34, 0.015);
  // sides and chassis
  G.skirt = profile([[-1.3, 0.24], [1.28, 0.24], [1.3, 1.08], [-1.3, 1.08]], 0.08, 0.02);
  G.skirtStripe = boxAt(-1.28, 0.6, -0.05, 1.27, 0.7, 0.05);
  G.frame = boxAt(-2.85, 0.42, -0.55, 2.6, 0.98, 0.55);
  // half shell over the top of the wheel (axis along Z): the cos(theta) <= 0 half ends up on top after rotateX
  G.fender = new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.42, 14, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
  // rear wheel pods (livery) over the twin tyres, open in the middle so the rails and fifth wheel show
  G.rearPod = profile([[-2.52, 1.02], [-1.2, 1.02], [-1.2, 1.3], [-1.4, 1.38], [-2.38, 1.36], [-2.52, 1.26]], 0.6, 0.03);
  // low rear crash bar carrying the LED light bar, on two brackets off the rails
  G.rearBumper = profile([[-2.98, 0.34], [-2.62, 0.34], [-2.62, 0.8], [-2.94, 0.8], [-2.98, 0.74]], 2.3, 0.03);
  G.bumperArm = boxAt(-2.66, 0.62, -0.06, -2.5, 0.98, 0.06);
  G.flap = boxAt(-0.015, 0.16, -0.21, 0.015, 1.02, 0.21);
  G.flapStripe = boxAt(-0.017, 0.24, -0.21, 0.017, 0.3, 0.21);
  G.lightBar = boxAt(-0.02, -0.045, -0.92, 0.02, 0.045, 0.92);
  G.tailLamp = boxAt(-0.02, -0.12, -0.1, 0.02, 0.12, 0.1);
  G.highBar = boxAt(-0.02, -0.025, -0.5, 0.02, 0.025, 0.5);
  G.stack = new THREE.CylinderGeometry(0.075, 0.075, 2.1, 10, 1, true);
  G.stackTip = new THREE.CylinderGeometry(0.082, 0.082, 0.12, 10, 1, true);
  // mirrors on arms
  G.mirror = boxAt(-0.08, -0.19, -0.1, 0.08, 0.19, 0.1);
  G.mirrorGlass = quad([-0.085, -0.17, 0.085], [-0.085, -0.17, -0.085], [-0.085, 0.17, -0.085], [-0.085, 0.17, 0.085]);
  G.mirrorGlass.rotateY(Math.PI);  // facing back (-X)
  // decals
  G.door = new THREE.PlaneGeometry(0.78, 0.49);
  G.roofNum = new THREE.PlaneGeometry(0.8, 0.5).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
  // driver
  G.helmet = new THREE.SphereGeometry(0.15, 12, 9); G.helmet.scale(1.1, 1, 0.97);
  G.visorH = new THREE.SphereGeometry(0.153, 10, 5, Math.PI - 0.85, 1.7, 1.12, 0.55); G.visorH.scale(1.1, 1, 0.97);
  G.hStripe = new THREE.TorusGeometry(0.151, 0.02, 4, 14, Math.PI); G.hStripe.scale(1.1, 1, 1);
  G.torso = new THREE.SphereGeometry(1, 10, 7); G.torso.scale(0.17, 0.27, 0.24);
  G.wheelRim = new THREE.TorusGeometry(0.19, 0.024, 5, 16).rotateY(Math.PI / 2);
  G.wheelHub = new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8).rotateZ(Math.PI / 2);
  G.wheelSpoke = boxAt(-0.012, -0.18, -0.02, 0.012, 0.0, 0.02);
  G.glove = new THREE.SphereGeometry(0.045, 7, 5);
  // tyres: tread with rounded shoulders, the faces carry the canvas; a raised hub with a cap
  const tyreLathe = (w) => {
    const hw = w / 2;
    const p = [[R - 0.08, -hw], [R - 0.025, -hw], [R, -hw + 0.035], [R, hw - 0.035], [R - 0.025, hw], [R - 0.08, hw]].map(([a, b]) => new THREE.Vector2(a, b));
    const g = new THREE.LatheGeometry(p, 24);
    g.rotateX(Math.PI / 2);
    return g;
  };
  G.tyreF = tyreLathe(0.34);
  // rear: twin tyres with a gap between them
  G.tyreR = mergeGeos([[tyreLathe(0.18).translate(0, 0, 0.1), null, null, null], [tyreLathe(0.18).translate(0, 0, -0.1), null, null, null]]);
  G.face = new THREE.CircleGeometry(R - 0.004, 24);
  G.hub = new THREE.CylinderGeometry(0.075, 0.11, 0.09, 10).rotateX(Math.PI / 2);
  G.hubCap = new THREE.CylinderGeometry(0.045, 0.06, 0.05, 8).rotateX(Math.PI / 2);
  return G;
}

let M = null;
function sharedMats() {
  if (M) return M;
  M = {
    tyre: mat(0x151515, 0.88, 0), dark: mat(0x1a1b1e, 0.7, 0.2), black: mat(0x0b0c0e, 0.85, 0.1),
    face: shiny(mat(0xffffff, 0.45, 0.6, { map: wheelTexture() })),
    chrome: shiny(mat(0xdfe3e8, 0.12, 1.0), 1.3), metal: shiny(mat(0xa7acb3, 0.35, 0.85)),
    glass: shiny(new THREE.MeshPhysicalMaterial({ color: 0x1d2a35, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.38,
      depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.02 }), 1.4),
    mirrorGlass: shiny(mat(0x9fb3c6, 0.04, 0.9)), visor: shiny(mat(0x0b1116, 0.05, 0.6)),
    grille: mat(0xffffff, 0.55, 0.5, { map: grilleTexture() }),
    headlight: new THREE.MeshStandardMaterial({ color: 0xe8eef5, emissive: 0xfff6e0, emissiveIntensity: 1.2, roughness: 0.15, metalness: 0.3 }),
    carbon: shiny(new THREE.MeshPhysicalMaterial({ color: 0x111316, roughness: 0.4, metalness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.12 }), 0.5),
  };
  M.lineR = mat(0xc8231d, 0.6, 0.05); M.lineB = mat(0x1f4fb0, 0.6, 0.05); M.lineY = mat(0xe0b21a, 0.6, 0.05);   // air / electric lines
  M.plate = mat(0x9aa0a8, 0.5, 0.3);   // fifth-wheel plate: light so it reads from the chase camera
  M.vmatte = mat(0xffffff, 0.8, 0.08, { vertexColors: true });
  M.vmetal = shiny(mat(0xffffff, 0.25, 0.9, { vertexColors: true }));
  return M;
}

function add(parent, geo, m, x = 0, y = 0, z = 0, shadow = false) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  parent.add(mesh);
  return mesh;
}

export function buildTruckMesh(livery) {
  const root = new THREE.Group();
  const sprung = new THREE.Group(); sprung.position.y = ROLL_Y; root.add(sprung);
  const g = new THREE.Group(); g.position.y = -ROLL_Y; sprung.add(g);
  const G = shared(), M = sharedMats();
  const num = raceNumber(livery);
  const grime = { value: 0 };
  // DAMAGE VISUALS: dents + scrapes per zone (front, rear, left, right) on the cab shell and painted panels
  const dmgZ = { value: new THREE.Vector4() }, DBOX = [1.7, 3.1, -1.0, -2.9, 0.85, 1.3, 0.07];
  const cabM = addGrime(paint(0xffffff, { map: cabTexture(livery) }), grime, 0.9, 1.5, dmgZ, DBOX);
  const main = mat(livery.main), accent = mat(livery.accent), helmetM = mat(livery.helmet), suit = mat(livery.main);
  const vpaint = addGrime(paint(0xffffff, { vertexColors: true }), grime, 0.25, 0.95, dmgZ, DBOX);   // per truck (grime)
  const C = (h) => new THREE.Color(h);
  const vmap = new Map([
    [main, [vpaint, C(livery.main)]], [accent, [vpaint, C(livery.accent)]], [helmetM, [vpaint, C(livery.helmet)]],
    [M.carbon, [M.carbon, null]],
    [M.lineR, [M.vmatte, C(0xc8231d)]], [M.lineB, [M.vmatte, C(0x1f4fb0)]], [M.lineY, [M.vmatte, C(0xe0b21a)]],
    [M.plate, [M.vmatte, C(0x9aa0a8)]],
    [suit, [M.vmatte, C(livery.main)]], [M.dark, [M.vmatte, C(0x1a1b1e)]], [M.black, [M.vmatte, C(0x0b0c0e)]], [M.tyre, [M.vmatte, C(0x151515)]],
    [M.chrome, [M.vmetal, C(0xdfe3e8)]], [M.metal, [M.vmetal, C(0xa7acb3)]],
  ]);
  const numTex = numberTexture(num, livery);
  const decal = paint(0xffffff, { map: numTex, emissive: 0xffffff, emissiveMap: numTex, emissiveIntensity: 0,
    transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  // ---- cab ----
  add(g, G.cab, cabM, 0, 0, 0, true);
  add(g, G.roof, main, 0, 0, 0, true);
  add(g, G.visor, accent, 0, 0, 0, true);
  add(g, G.backWall, main, 0, 0, 0, true);
  for (const y of [1.55, 2.4]) add(g, G.seamH, M.dark, 0.695, y, 0);
  for (const z of [-0.98, 0.98]) add(g, G.seamV, M.dark, 0.695, 2.0, z);
  for (const z of [-0.74, -0.38]) add(g, G.ladderRail, M.metal, 0.6, 0, z);
  for (let k = 0; k < 6; k++) add(g, G.rung, M.metal, 0.6, 1.4 + k * 0.27, -0.56);
  add(g, G.bracket, M.dark);
  add(g, G.lineR, M.lineR); add(g, G.lineB, M.lineB); add(g, G.lineY, M.lineY);
  add(g, G.spoiler, accent, 0, 0, 0, true);
  for (const z of [-1.15, 1.15]) add(g, G.spoilerEnd, accent, 0, 0, z);
  add(g, G.rearNum, decal, 0.685, 2.62, 0.02);
  for (const s of [-1, 1]) {
    const q = add(g, G.quarter, main, 0, 0, 0, true); q.scale.z = s;
    add(g, G.extender, accent, 0, 0, s * 1.2, true);
    // pillars: A (raked, along the windscreen edge) and B (behind the door glass)
    const a = new THREE.Mesh(ROD, main); rodBetween(a, V(2.8, 2.1, s * 1.155), V(2.575, 2.93, s * 1.115), 0.045); g.add(a);
    const b = new THREE.Mesh(ROD, main); rodBetween(b, V(1.32, 2.08, s * 1.18), V(1.32, 2.93, s * 1.18), 0.04); g.add(b);
    const top = new THREE.Mesh(ROD, main); rodBetween(top, V(1.3, 2.915, s * 1.17), V(2.58, 2.915, s * 1.12), 0.035); g.add(top);
    // side glass
    const sg = add(g, G.sideGlass, M.glass, 0, 0, s * 1.2); if (s < 0) sg.scale.z = -1;
    // mirror on an arm off the A pillar, glass facing back
    const arm1 = new THREE.Mesh(ROD, M.black); rodBetween(arm1, V(2.72, 2.55, s * 1.15), V(2.95, 2.6, s * 1.5), 0.022); g.add(arm1);
    const arm2 = new THREE.Mesh(ROD, M.black); rodBetween(arm2, V(2.76, 2.2, s * 1.18), V(2.95, 2.3, s * 1.5), 0.02); g.add(arm2);
    add(g, G.mirror, main, 2.95, 2.42, s * 1.52, true);
    add(g, G.mirrorGlass, M.mirrorGlass, 2.95, 2.42, s * 1.52);
    // headlights and their bezels in the lower corners of the cab front, grille between
    add(g, G.lampBezel, M.black, 2.895, 1.2, s * 0.88);
    add(g, G.headlight, M.headlight, 2.9, 1.2, s * 0.88);
    // race number on the door, and the stacks behind the cab
    const d = add(g, G.door, decal, 2.05, 1.58, s * 1.228); d.rotation.y = s > 0 ? 0 : Math.PI;
    add(g, G.stack, M.chrome, STACKS[0][0], 2.2, s * STACKS[0][2], true);
    add(g, G.shield, M.metal, STACKS[0][0], 2.15, s * STACKS[0][2]);   // heat shield at the cab corner
    add(g, G.rail, M.black, 0, 0, s * 0.45);
    add(g, G.rearPod, main, 0, 0, s * 0.97, true);
    add(g, G.bumperArm, M.dark, 0, 0, s * 0.45);
    add(g, G.stackTip, M.black, STACKS[0][0], 3.2, s * STACKS[0][2]);
    // skirts and fenders
    add(g, G.skirt, main, 0, 0, s * 1.2, true);
    add(g, G.skirtStripe, accent, 0, 0, s * 1.25);
    for (const x of [XF, XR]) add(g, G.fender, M.black, x, R, s * (x > 0 ? 1.1 : 1.08), true);
    add(g, G.flap, M.black, -2.44, 0, s * 1.06);
    add(g, G.flapStripe, accent, -2.44, 0, s * 1.06);
  }
  add(g, G.screen, M.glass);
  add(g, G.grille, M.grille);
  add(g, G.bumper, accent, 0, 0, 0, true);
  add(g, G.intake, M.black);
  add(g, G.splitter, M.carbon, 0, 0, 0, true);
  for (const z of [-0.9, 0.9]) add(g, G.splitFence, M.carbon, 0, 0, z);
  add(g, G.frame, M.black);
  for (const x of [-1.6, 0.4]) add(g, G.cross, M.black, x, 0, 0);
  add(g, G.catwalk, M.metal);
  add(g, G.fifthBase, M.dark);
  add(g, G.fifth, M.plate, 0, 0, 0, true);
  add(g, G.throat, M.black);
  add(g, G.rearBumper, accent, 0, 0, 0, true);
  add(g, G.roofNum, decal, 1.95, 3.045, 0);
  // ---- interior: dashboard, roll cage, seat, driver ----
  add(g, G.dash, M.dark);
  add(g, G.seat, M.dark, 0, 0, EYE.z);
  for (const s of [-1, 1]) {
    const r1 = new THREE.Mesh(ROD, M.metal); rodBetween(r1, V(1.0, 2.1, s * 1.0), V(1.05, 2.86, s * 0.95), 0.025); g.add(r1);
    const r2 = new THREE.Mesh(ROD, M.metal); rodBetween(r2, V(1.05, 2.86, s * 0.95), V(2.45, 2.84, s * 0.95), 0.025); g.add(r2);
  }
  const cross = new THREE.Mesh(ROD, M.metal); rodBetween(cross, V(1.05, 2.86, -0.95), V(1.05, 2.86, 0.95), 0.025); g.add(cross);
  const driver = new THREE.Group(); g.add(driver);
  add(driver, G.torso, suit, 1.4, 2.36, EYE.z, true);
  const helmet = new THREE.Group(); helmet.position.set(EYE.x - 0.03, EYE.y, EYE.z); driver.add(helmet);
  add(helmet, G.helmet, helmetM);
  add(helmet, G.visorH, M.visor);
  add(helmet, G.hStripe, accent);
  // steering wheel: column tilted toward the driver; turns with the front wheels (sw.rotation.x)
  const swT = new THREE.Group(); swT.position.set(1.86, 2.4, EYE.z); swT.rotation.z = -0.45; driver.add(swT);
  const sw = new THREE.Group(); swT.add(sw);
  add(sw, G.wheelRim, M.black);
  add(sw, G.wheelHub, M.dark);
  for (const a of [0, 2.1, -2.1]) add(sw, G.wheelSpoke, M.dark).rotation.x = a;
  for (const s of [-1, 1]) {
    add(sw, G.glove, M.black, -0.02, 0.02, s * 0.185);
    const fore = new THREE.Mesh(ROD, suit); rodBetween(fore, V(-0.02, 0.02, s * 0.185), V(-0.3, -0.16, s * 0.24), 0.04); sw.add(fore);
    const up = new THREE.Mesh(ROD, suit); rodBetween(up, V(1.42, 2.5, EYE.z + s * 0.2), V(1.6, 2.24, EYE.z + s * 0.27), 0.05); driver.add(up);
  }
  // cockpit camera: just ahead of the helmet centre and a little up, so it looks over the wheel (helmet and
  // visor stay inside the camera's near plane)
  const eyeMark = new THREE.Object3D(); eyeMark.position.set(EYE.x + 0.12, EYE.y + 0.08, EYE.z); g.add(eyeMark);

  // ---- lights ----
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x551010, emissive: 0xff1a1a, emissiveIntensity: 1.1 });   // LED bars, always lit
  add(g, G.lightBar, lightMat, -3.0, 0.66, 0);
  add(g, G.highBar, lightMat, 0.69, 2.86, 0);
  for (const s of [-1, 1]) add(g, G.tailLamp, lightMat, -3.0, 0.48, s * 0.85);
  const rainMat = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xff0d06, emissiveIntensity: 0, roughness: 0.3 });
  add(g, G.tailLamp, rainMat, -3.0, 0.48, 0);
  // soft glows (Medium / High): headlights after dark, tail lamps on the brakes and in the rain
  const glow = makeGlow([[2.94, 1.2, 0.88, 1, 0, 0, 0.8], [2.94, 1.2, -0.88, 1, 0, 0, 0.8],
    [-3.03, 0.48, 0.85, -1, 0, 0, 0.55], [-3.03, 0.48, -0.85, -1, 0, 0, 0.55], [-3.03, 0.48, 0, -1, 0, 0, 0.5]]);
  g.add(glow);

  // ---- wheels: pivot (steer) -> spin; tyres sit on the pivot (round), faces and hubs spin ----
  const wheels = [];
  const wheel = (x, z, w, front) => {
    const s = Math.sign(z);
    const pivot = new THREE.Group(); pivot.position.set(x, R, z); root.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    add(pivot, front ? G.tyreF : G.tyreR, M.tyre, 0, 0, 0, true);
    const outer = add(spin, G.face, M.face, 0, 0, s * (w / 2 - 0.03)); if (s < 0) outer.rotation.y = Math.PI;
    const inner = add(spin, G.face, M.face, 0, 0, -s * (w / 2 - 0.01)); if (s > 0) inner.rotation.y = Math.PI;
    add(spin, G.hub, M.metal, 0, 0, s * (w / 2 + 0.0)).scale.z = s;
    add(spin, G.hubCap, M.chrome, 0, 0, s * (w / 2 + 0.06));
    bake(spin, vmap);
    // Medium / High: the tyre (the pivot's only matte part) bakes into its own tyre wear material
    let wear = null, vm = vmap;
    if (quality().level !== 'low') {
      wear = tyreWearMaterial(R, front ? 0.17 : 0.19, 0);
      vm = new Map(vmap); vm.set(M.tyre, [wear, TYRE_MARK]);
    }
    bake(pivot, vm, true);
    wheels.push({ pivot, spin, front, wear });
  };
  wheel(XF, 1.1, 0.34, true); wheel(XF, -1.1, 0.34, true);
  wheel(XR, 1.08, 0.38, false); wheel(XR, -1.08, 0.38, false);

  bake(helmet, vmap, true);
  bake(sw, vmap, false);
  bake(driver, vmap, true);
  bake(g, vmap);

  const d = root.userData;
  d.kind = 'truck';
  d.wheels = wheels;
  d.sprung = sprung; d.body = g;
  d.rearLight = lightMat; d.rainLight = rainMat; d.glow = glow;
  d.steeringWheel = sw; d.driver = driver;   // driver: hidden while the podium shows them standing
  d.eyeMark = eyeMark;
  d.number = num; d.numMat = decal; d.grime = grime;
  d.dmgZ = dmgZ.value; d.zone = [0, 0, 0, 0]; d._imp = null;
  d.phase = (num % 7) * 0.13;
  d.pose = { roll: 0, pitch: 0, steer: 0 };   // what the mesh shows (replays can record and set this)
  d.cab = { r: 0, p: 0, rv: 0, pv: 0, t: undefined };   // cab-on-chassis lag spring state
  return root;
}

// Pose the truck from the simulation state c (or, for a replay, from c.roll / c.pitch recorded earlier).
const CAB_W = 2 * Math.PI * 1.2, CAB_K = CAB_W * CAB_W, CAB_C = 2 * 0.35 * CAB_W, NO_KICK = { pitch: 0, roll: 0, head: 0 };
// one step of the cab's damped spring toward the chassis value (no per-frame allocations)
function cabSpring(cab, q, qv, tgt, dt) { cab[qv] += (CAB_K * (tgt - cab[q]) - CAB_C * cab[qv]) * dt; cab[q] += cab[qv] * dt; }
export function updateTruckMesh(mesh, c) {
  const d = mesh.userData;
  mesh.position.set(c.x, c.airY || 0, c.z);
  mesh.rotation.y = -c.h;
  for (const w of d.wheels) {
    if (w.front) w.pivot.rotation.y = -(c.steer || 0);
    w.spin.rotation.z = -(c.wheelRot || 0);
  }
  // pose = the chassis attitude (physics, ~1.75 Hz). The cab rides on its own ~1.2 Hz spring on top, so the
  // visible body lags the chassis by ~0.1-0.2 s. A frame with no physics step (dt 0: 120/144 Hz displays)
  // leaves the cab as it is; replays (no c.t), the first frame, a time jump back or a gap >= 0.1 s snap it.
  const roll = c.roll ?? d.pose.roll, pitch = c.pitch ?? d.pose.pitch;
  d.pose.roll = roll; d.pose.pitch = pitch; d.pose.steer = c.steer || 0;
  const cab = d.cab, t = c.t;
  const valid = typeof t === 'number' && typeof cab.t === 'number';
  const dt = valid ? t - cab.t : -1;
  cab.t = t;
  if (dt > 0 && dt < 0.1) { cabSpring(cab, 'r', 'rv', roll, dt); cabSpring(cab, 'p', 'pv', pitch, dt); }
  else if (dt !== 0) { cab.r = roll; cab.p = pitch; cab.rv = cab.pv = 0; }
  // impact kick from the impact / springs modules when present ({pitch, roll, head}, rad); absent = 0
  const kick = c.kick || NO_KICK;
  d.sprung.rotation.set(cab.r + (kick.roll || 0), 0, cab.p + (kick.pitch || 0));
  d.steeringWheel.rotation.x = clamp((c.steer || 0) * 9, -2.4, 2.4);   // ~18:1 steering ratio
  d.rearLight.emissiveIntensity = (c.input?.brake || 0) > 0.1 ? 4 : 1.1;
  d.rainLight.emissiveIntensity = rainPulse(c.t || 0, d.phase) * 1.2;
  d.rainLight.color.setHex(RAIN.on ? 0x5a1010 : 0x2a0808);
  d.numMat.emissiveIntensity = RAIN.night * 0.45;
  // headlights brighten after dark and in the rain; glows on Medium / High
  const head = clamp(RAIN.night * 1.5 + (RAIN.on ? 0.45 : 0), 0, 1), braking = (c.input?.brake || 0) > 0.1;
  M.headlight.emissiveIntensity = 1.2 + 2.6 * head;
  const gl = d.glow, rp = rainPulse(c.t || 0, d.phase);
  gl.visible = quality().level !== 'low' && (head > 0.02 || braking || RAIN.on);
  if (gl.visible) {
    const hk = head * 1.3, tk = braking ? 0.8 + 0.5 * RAIN.night : 0.25 * RAIN.night, rk = rp * 0.5;
    setGlow(gl, 0, hk, hk * 0.93, hk * 0.8); setGlow(gl, 1, hk, hk * 0.93, hk * 0.8);
    setGlow(gl, 2, tk, tk * 0.07, tk * 0.03); setGlow(gl, 3, tk, tk * 0.07, tk * 0.03); setGlow(gl, 4, rk, rk * 0.06, rk * 0.03);
  }
  for (let k = 0; k < 4; k++) if (d.wheels[k].wear) poseTyreWear(d.wheels[k].wear, c.tyres, k ^ 1, c.wheelRot || 0, Math.abs(c.v || 0));
  const lost = Array.isArray(c.partsLost) ? c.partsLost.length : 0;   // panels are baked: lost parts read as dirt/scuffs
  d.grime.value = clamp((c.damage || 0) * 0.7 + Math.max(0, c.laps || 0) * 0.09 + lost * 0.08, 0, 0.85);
  // DAMAGE VISUALS: each new hit dents its zone (impact.js parts: nose, rear, sideL, sideR); lost panels show
  const imp = (c.impact || c.meshImpact), z = d.zone, dm = c.damage || 0;
  if (imp && imp !== d._imp && !c.replay) {
    const part = imp.part === 'sideL' ? 'sidepodL' : imp.part === 'sideR' ? 'sidepodR' : imp.part;
    const ch = Math.cos(c.h), sh = Math.sin(c.h), dx = (imp.x ?? c.x) - c.x, dz = (imp.z ?? c.z) - c.z;
    addZoneDamage(z, part, dx * ch + dz * sh, -dx * sh + dz * ch, imp.sev ?? imp.strength ?? 0);
  }
  d._imp = imp || null;
  if (dm < (d._dmg0 || 0) - 0.05 && !c.replay) z.fill(0);   // a repair / reset took the damage away
  d._dmg0 = dm;
  const pl = c.partsLost && !Array.isArray(c.partsLost) ? c.partsLost : {}, base = dm * 0.3;
  d.dmgZ.set(Math.max(z[0], base, pl.bumper ? 0.7 : 0), Math.max(z[1], base), Math.max(z[2], base, pl.panelL ? 0.8 : 0), Math.max(z[3], base, pl.panelR ? 0.8 : 0));
  poseTyres(mesh, c, THREE);   // TYRES: a punctured tyre squashes, shreds and runs on the rim
}

// World position of the driver's eyes (for the cockpit camera).
export function truckEye(mesh, out = new THREE.Vector3()) {
  mesh.updateMatrixWorld(true);
  return mesh.userData.eyeMark.getWorldPosition(out);
}

// ---------- particles: call once per physics step, in place of Effects.tyre ----------
const SPRAY_WHEELS = [[1.85, 1.15, 1.4], [1.85, -1.15, 1.4], [-1.85, 1.15, 0.6], [-1.85, -1.15, 0.6]];   // fwd, right, share
const DIESEL = new THREE.Color(0x141414), DIESEL2 = new THREE.Color(0x2c2b2a), WATER = new THREE.Color(0xeef3f7);
const fxState = new WeakMap();
export function emitTruckFx(fx, c) {
  if (!fx) return;
  if (fx.tyre) fx.tyre(c);     // slides, lock-ups, grass dust, kerb dust; rain spray via fx.vehicle
  const rate = fx.level?.rate ?? 1;
  const ch = Math.cos(c.h), sh = Math.sin(c.h), rx = -sh, rz = ch;
  const v = c.v || 0, sp = Math.abs(v), thr = c.input?.throttle || 0;
  let st = fxState.get(c);
  if (!st) { st = { gear: 1, puffT: -1 }; fxState.set(c, st); }
  const { gear } = gearAndRpm(v, 'truck');
  // black diesel smoke from the stacks: a haze on full throttle (thicker at low speed), a puff at each upshift
  if (fx.smoke && !(c.air > 0)) {
    // upshift puff, at most one per 0.6 s (gear can flicker at a shift point)
    const now = c.t || 0, shift = gear > st.gear && thr > 0.6 && now - st.puffT > 0.6;
    if (shift) st.puffT = now;
    const p = thr > 0.7 ? (0.05 + 0.1 * Math.max(0, 1 - sp / 40)) * rate : 0;
    for (const [f, u, l] of STACKS) {
      const n = shift ? 3 : Math.random() < p ? 1 : 0;
      for (let k = 0; k < n; k++) {
        const x = c.x + ch * f + rx * l, z = c.z + sh * f + rz * l;
        fx.smoke.emit(x, u + (c.airY || 0), z, ch * v * 0.75 + (Math.random() - 0.5) * 0.6, 1.4 + Math.random() * 1.2,
          sh * v * 0.75 + (Math.random() - 0.5) * 0.6, 1.1 + Math.random() * 0.8, 0.5, 2.6, -0.6, Math.random() < 0.6 ? DIESEL : DIESEL2, shift ? 0.5 : 0.32);
      }
    }
  }
  st.gear = gear;
  // water-cooled brakes: a fine spray from each wheel while they work hot (c.water from the physics)
  const pool = fx.spray || fx.smoke;
  // above ~60 km/h; more from the front axle (it does most of the braking), more when the brakes are hot
  if (pool && (c.water || 0) > 0.15 && sp > 16.7) {
    const heat = 0.7 + 0.6 * (c.brakeHeat || 0);
    for (const [f, l, w] of SPRAY_WHEELS) {
      if (Math.random() > c.water * 0.3 * rate * w * heat) continue;
      const s = Math.sign(l);
      const x = c.x + ch * f + rx * l, z = c.z + sh * f + rz * l;
      pool.emit(x, 0.3 + Math.random() * 0.4, z, ch * v * 0.55 + rx * s * (1 + Math.random() * 2), 0.6 + Math.random() * 1.2,
        sh * v * 0.55 + rz * s * (1 + Math.random() * 2), 0.5 + Math.random() * 0.4, 0.35, 2.2, 0.4, WATER, 0.28);
    }
  }
}
