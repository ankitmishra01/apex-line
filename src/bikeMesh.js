// Low-poly original superbike and rider built from primitives. Local +X is forward, +Y up, +Z is the
// rider's right, the same as carMesh.js, so main can swap buildCarMesh/updateCarMesh for these.
//
//   root (position, yaw)
//    └ roll (lean about the tyre contact line; lies on its side when fallen)
//       └ wheelie pivot (rear contact) └ stoppie pivot (front contact) └ body (bike + riding rider)
//    └ thrown rider (separate, tumbling, world position from c.rider while c.fallen)
//
// userData for the camera: camHeight (eye height above the road, follows the tuck), camFwd (eye ahead
// of the bike centre), camLean (roll angle for a cockpit camera: the bike's lean plus the rider's lean in),
// eye (world position of the rider's eyes, or null while fallen).
import * as THREE from '../vendor/three.module.js';

const mat = (color, rough = 0.45, metal = 0.25) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const WB = 1.4, R = 0.31;                  // wheelbase, wheel radius (physics: SPECS.bike)
const XF = WB / 2, XR = -WB / 2;           // axle positions
const HEAD = new THREE.Vector3(0.45, 0.9, 0);   // steering head
const RAKE = Math.atan2(XF - HEAD.x, HEAD.y - R); // fork angle from vertical (~23 degrees)
const FORK = Math.hypot(XF - HEAD.x, HEAD.y - R);
// fairing width: full at the flanks, a narrow pointed nose, tucked in at the belly
const NOSE = (x, y) => clamp(1 - (x - 0.45) / 0.5 * 0.68, 0.32, 1) * (y < 0.4 ? 0.8 : 1);

function box(w, h, d, m, x, y, z, parent) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  if (parent) parent.add(mesh);
  return mesh;
}

// A rod between two points (unit cylinder along Y, scaled), re-aimed every frame by setLimb.
const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
function limb(r, m, parent) {
  const g = new THREE.CylinderGeometry(r, r * 0.85, 1, 7);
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

// A side-profile polygon [[x, y], ...] extruded across the bike (depth in Z, centred), lightly bevelled.
// taper(x) scales the width along the bike (a pointed nose, a slim tail).
function extrude(pts, depth, m, parent, bevel = 0.025, taper = null) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  geo.translate(0, 0, -(depth - 2 * bevel) / 2);
  if (taper) {
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setZ(k, pos.getZ(k) * taper(pos.getX(k), pos.getY(k)));
    geo.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function wheel(m) {
  const spin = new THREE.Group();
  const tGeo = new THREE.TorusGeometry(R - 0.055, 0.055, 8, 22);
  const tyre = new THREE.Mesh(tGeo, m.tyre); tyre.castShadow = true;
  const rimGeo = new THREE.TorusGeometry(R - 0.115, 0.014, 5, 22);
  const rim = new THREE.Mesh(rimGeo, m.rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 10).rotateX(Math.PI / 2), m.metal);
  spin.add(tyre, rim, hub);
  // five spokes: you can see the wheel turn
  for (let k = 0; k < 5; k++) {
    const sp = box(0.022, R - 0.12, 0.022, m.spoke, 0, 0, 0, null);
    sp.geometry.translate(0, (R - 0.12) / 2, 0);
    sp.rotation.z = (k * 2 * Math.PI) / 5;
    spin.add(sp);
  }
  // brake disc
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 16).rotateX(Math.PI / 2), m.metal);
  disc.position.z = 0.07;
  spin.add(disc);
  return spin;
}

// Rider parts shared by the riding and the thrown rider.
function helmetMesh(livery, m) {
  const h = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), mat(livery.helmet, 0.3, 0.3));
  shell.scale.set(1.12, 1, 1); shell.castShadow = true;
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.152, 12, 8, Math.PI - 0.9, 1.8, 1.1, 0.75), m.visor);
  visor.rotation.y = 0; visor.scale.set(1.12, 1, 1);
  // a stripe in the accent colour, front to back over the top
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.018, 4, 16, Math.PI), m.accent);
  stripe.scale.set(1.12, 1, 1);
  h.add(shell, visor, stripe);
  return h;
}

export function buildBikeMesh(livery) {
  const m = {
    main: mat(livery.main, 0.32, 0.35), accent: mat(livery.accent, 0.4, 0.2),
    dark: mat(0x15171c, 0.6, 0.2), frame: mat(0x8a9098, 0.35, 0.8), metal: mat(0xb8bcc2, 0.25, 0.9),
    tyre: mat(0x111111, 0.9, 0), rim: mat(0x2a2d33, 0.35, 0.6), spoke: mat(livery.accent, 0.35, 0.5),
    suit: mat(livery.main, 0.55, 0.1), suit2: mat(0x1b1d22, 0.7, 0.05), glove: mat(0x202226, 0.7, 0.05),
    visor: new THREE.MeshStandardMaterial({ color: 0x0c1418, roughness: 0.1, metalness: 0.6 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x3a4a58, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.45 }),
  };
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6dd, emissive: 0xfff1c4, emissiveIntensity: 1.4 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x551010, emissive: 0xff1a1a, emissiveIntensity: 0.6 });

  const root = new THREE.Group();
  const roll = new THREE.Group(); root.add(roll);
  const wheelieP = new THREE.Group(); wheelieP.position.x = XR; roll.add(wheelieP);
  const stoppieP = new THREE.Group(); stoppieP.position.x = WB; wheelieP.add(stoppieP);
  const body = new THREE.Group(); body.position.x = -XF; stoppieP.add(body);

  // ---- rear: wheel, swingarm, exhaust, tail ----
  const rearSpin = wheel(m); rearSpin.position.set(XR, R, 0); body.add(rearSpin);
  const PIVOT = new THREE.Vector3(-0.1, 0.46, 0);
  for (const s of [-1, 1]) {
    const arm = limb(0.028, m.frame, body);
    setLimb(arm, new THREE.Vector3(PIVOT.x, PIVOT.y, s * 0.1), new THREE.Vector3(XR, R, s * 0.1));
    arm.scale.x = arm.scale.z = 1.4;
  }
  const exhaust = limb(0.055, m.metal, body);
  setLimb(exhaust, new THREE.Vector3(-0.2, 0.36, 0.17), new THREE.Vector3(-0.62, 0.55, 0.17));
  const tip = limb(0.04, m.dark, body);
  setLimb(tip, new THREE.Vector3(-0.6, 0.54, 0.17), new THREE.Vector3(-0.66, 0.575, 0.17));
  // tail unit, rising to a sharp point over the rear wheel, with an accent flash
  extrude([[-0.22, 0.84], [-0.3, 0.93], [-0.74, 1.04], [-0.77, 0.99], [-0.5, 0.86], [-0.34, 0.8]], 0.22, m.main, body);
  extrude([[-0.42, 0.955], [-0.7, 1.02], [-0.71, 1.0], [-0.45, 0.93]], 0.235, m.accent, body, 0.005);
  box(0.14, 0.04, 0.16, m.dark, -0.62, 0.86, 0, body);          // hugger
  const rearLight = box(0.03, 0.05, 0.12, lightMat, -0.765, 0.995, 0, body);
  rearLight.rotation.z = 0.25;

  // ---- middle: engine, frame, tank, seat ----
  box(0.46, 0.36, 0.3, m.dark, 0.08, 0.47, 0, body);              // engine block
  box(0.2, 0.2, 0.26, m.metal, 0.16, 0.66, 0, body);               // cylinder head / airbox
  for (const s of [-1, 1]) {
    const spar = limb(0.04, m.frame, body);
    setLimb(spar, new THREE.Vector3(HEAD.x, HEAD.y - 0.05, s * 0.13), new THREE.Vector3(PIVOT.x, PIVOT.y + 0.06, s * 0.13));
    spar.scale.x = 1.6;
    box(0.06, 0.06, 0.06, m.dark, -0.2, 0.42, s * 0.2, body);      // foot pegs
  }
  extrude([[0.47, 0.9], [0.42, 1.04], [0.14, 1.08], [-0.06, 0.97], [-0.04, 0.86], [0.4, 0.84]], 0.36, m.main, body);  // tank
  extrude([[0.4, 1.065], [0.14, 1.1], [0.0, 1.03], [0.14, 1.07]], 0.1, m.accent, body, 0.005);                   // tank stripe
  extrude([[-0.04, 0.87], [-0.08, 0.92], [-0.36, 0.93], [-0.38, 0.86]], 0.26, m.dark, body, 0.02);              // seat

  // ---- front fairing, screen, headlight ----
  // full fairing: pointed nose, flanks swept back past the engine, belly pan; an accent flash on each side
  extrude([[0.94, 0.79], [0.8, 0.96], [0.58, 1.0], [0.44, 0.86], [0.2, 0.7], [0.02, 0.62], [-0.1, 0.48],
    [-0.04, 0.29], [0.42, 0.25], [0.68, 0.4], [0.86, 0.62]], 0.42, m.main, body, 0.025, NOSE);
  extrude([[0.78, 0.6], [0.56, 0.58], [0.1, 0.4], [0.02, 0.33], [0.3, 0.36], [0.62, 0.52]], 0.45, m.accent, body, 0.005, NOSE);
  extrude([[0.9, 0.66], [0.84, 0.6], [0.62, 0.56], [0.7, 0.64]], 0.44, m.dark, body, 0.005, NOSE);  // air intake
  const screen = extrude([[0.8, 0.95], [0.54, 1.1], [0.5, 1.08], [0.58, 0.98]], 0.32, m.screen, body, 0.005, NOSE);
  screen.castShadow = false;
  for (const s of [-1, 1]) {            // twin headlights in the nose
    const hl = box(0.05, 0.04, 0.07, headMat, 0.915, 0.775, s * 0.05, body);
    hl.rotation.z = -0.6; hl.castShadow = false;
  }

  // ---- steering: fork, front wheel, bars ----
  const forkP = new THREE.Group(); forkP.position.copy(HEAD); forkP.rotation.z = RAKE; body.add(forkP);
  const steer = new THREE.Group(); forkP.add(steer);
  for (const s of [-1, 1]) {
    const leg = limb(0.03, m.metal, steer);
    setLimb(leg, new THREE.Vector3(0, 0.05, s * 0.09), new THREE.Vector3(0, -FORK, s * 0.09));
    const slider = limb(0.036, m.dark, steer);
    setLimb(slider, new THREE.Vector3(0, -FORK + 0.25, s * 0.09), new THREE.Vector3(0, -FORK, s * 0.09));
  }
  box(0.08, 0.04, 0.24, m.dark, 0, 0.04, 0, steer);                // top clamp
  const bars = limb(0.018, m.dark, steer);
  setLimb(bars, new THREE.Vector3(-0.04, 0.0, -0.3), new THREE.Vector3(-0.04, 0.0, 0.3));
  const gripL = new THREE.Object3D(); gripL.position.set(-0.05, 0.0, -0.27); steer.add(gripL);
  const gripR = new THREE.Object3D(); gripR.position.set(-0.05, 0.0, 0.27); steer.add(gripR);
  const frontSpin = wheel(m); frontSpin.position.set(0, -FORK, 0); frontSpin.rotation.z = -RAKE; steer.add(frontSpin);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(R + 0.02, 0.03, 4, 10, Math.PI * 0.55), m.main);
  guard.scale.set(1, 1, 2.5); guard.position.set(0, -FORK, 0); guard.rotation.z = Math.PI * 0.25 - RAKE;
  steer.add(guard);

  // ---- riding rider ----
  const rider = new THREE.Group(); body.add(rider);
  const pelvis = box(0.24, 0.14, 0.3, m.suit2, 0, 0, 0, rider);
  const torso = new THREE.Group(); rider.add(torso);
  box(0.22, 0.5, 0.32, m.suit, 0.02, 0.26, 0, torso);              // chest and back
  box(0.2, 0.08, 0.36, m.accent, 0.03, 0.4, 0, torso);             // shoulder stripe
  box(0.1, 0.18, 0.12, m.suit2, -0.1, 0.46, 0, torso);             // aero hump
  const helmet = helmetMesh(livery, m); helmet.position.set(0.08, 0.64, 0); torso.add(helmet);
  const shoulderL = new THREE.Object3D(); shoulderL.position.set(0.04, 0.47, -0.18); torso.add(shoulderL);
  const shoulderR = new THREE.Object3D(); shoulderR.position.set(0.04, 0.47, 0.18); torso.add(shoulderR);
  const eyeMark = new THREE.Object3D(); eyeMark.position.set(0.16, 0.66, 0); torso.add(eyeMark);
  const arms = [-1, 1].map(() => ({ up: limb(0.05, m.suit, rider), lo: limb(0.042, m.suit, rider), hand: box(0.08, 0.06, 0.07, m.glove, 0, 0, 0, rider) }));
  const legs = [-1, 1].map(() => ({ up: limb(0.07, m.suit, rider), lo: limb(0.055, m.suit2, rider), boot: box(0.2, 0.08, 0.08, m.suit2, 0, 0, 0, rider),
    knee: box(0.08, 0.1, 0.06, m.accent, 0, 0, 0, rider) }));

  // ---- thrown rider (used while fallen) ----
  const thrown = new THREE.Group(); thrown.visible = false; root.add(thrown);
  const tb = new THREE.Group(); thrown.add(tb);         // tumbling frame, centre of the body
  box(0.5, 0.22, 0.34, m.suit, 0.05, 0, 0, tb);
  const th = helmetMesh(livery, m); th.position.set(0.42, 0, 0); th.rotation.z = -Math.PI / 2; tb.add(th);
  for (const s of [-1, 1]) {
    const arm = limb(0.05, m.suit, tb); setLimb(arm, new THREE.Vector3(0.25, 0, s * 0.18), new THREE.Vector3(0.45, 0.05, s * 0.5));
    const leg = limb(0.07, m.suit, tb); setLimb(leg, new THREE.Vector3(-0.2, 0, s * 0.1), new THREE.Vector3(-0.75, -0.02, s * 0.28));
    box(0.08, 0.2, 0.08, m.suit2, -0.78, 0.05, s * 0.29, tb);
  }

  root.userData = {
    kind: 'bike', roll, wheelieP, stoppieP, body, rearSpin, frontSpin, forkP, steer, gripL, gripR,
    rider, pelvis, torso, helmet, shoulderL, shoulderR, eyeMark, arms, legs, thrown, tb,
    rearLight: lightMat, headLight: headMat,
    camHeight: 1.22, camFwd: 0.1, camLean: 0, eye: new THREE.Vector3(), eyeValid: false,
  };
  root.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
  return root;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _k = new THREE.Vector3(), _e = new THREE.Vector3();
const _m = new THREE.Matrix4();

// Grip position in the body frame (follows the steering).
function gripInBody(d, grip, out) {
  d.forkP.updateMatrix(); d.steer.updateMatrix();
  _m.multiplyMatrices(d.forkP.matrix, d.steer.matrix);
  return out.copy(grip.position).applyMatrix4(_m);
}

export function updateBikeMesh(mesh, c) {
  const d = mesh.userData;
  mesh.position.set(c.x, c.airY || 0, c.z);
  mesh.rotation.y = -c.h;
  const fallen = c.fallen > 0;
  const lean = c.lean || 0;
  // Roll about the contact line; a fallen bike lies on its fairing and bar end, lifted a little.
  d.roll.rotation.x = lean;
  d.roll.position.y = fallen ? 0.3 * clamp((Math.abs(lean) - 0.8) / 0.65, 0, 1) : 0;
  d.wheelieP.rotation.z = fallen ? 0 : (c.wheelie || 0) * 0.42;
  d.stoppieP.rotation.z = fallen ? 0 : -(c.stoppie || 0) * 0.16;
  d.steer.rotation.y = fallen ? 0.5 * (c.fallSide || 1) : -(c.steer || 0) * 1.6;   // bars snap to lock in a crash
  d.rearSpin.rotation.z = -(c.wheelRot || 0);
  d.frontSpin.rotation.z = -RAKE - (c.wheelRot || 0);
  d.rearLight.emissiveIntensity = (c.input?.brake || 0) > 0.1 || (c.stoppie || 0) > 0.2 ? 3.5 : 0.6;
  d.headLight.emissiveIntensity = fallen ? 0.4 : 1.4;

  d.rider.visible = !fallen;
  d.thrown.visible = fallen && !!c.rider;
  if (fallen && c.rider) {
    const r = c.rider, ch = Math.cos(c.h), sh = Math.sin(c.h);
    const dx = r.x - c.x, dz = r.z - c.z;
    d.thrown.position.set(dx * ch + dz * sh, r.y - (c.airY || 0), -dx * sh + dz * ch);
    // tumble about the direction of travel, ending face down, flat on the road
    const vh = Math.atan2(r.vz, r.vx) - c.h;
    d.thrown.rotation.set(0, -vh, 0);
    d.tb.rotation.set(r.rot, 0, r.y > 0.4 ? r.rot * 0.5 : 0);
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
  // pitch forward (0.75 rad sitting up on the brakes ... 1.25 rad flat on the tank), lean in further than the bike
  const pitch = 0.8 + 0.32 * tuck - 0.2 * (c.stoppie || 0) + 0.1 * (c.wheelie || 0);
  d.torso.rotation.set(side * 0.28 * hang, -side * 0.15 * hang, -pitch);
  d.helmet.rotation.set(0, 0, pitch - 0.35 - 0.25 * tuck);   // head up, eyes on the road
  d.torso.updateMatrix();
  // arms: shoulder -> elbow (out and down) -> grip
  [d.gripL, d.gripR].forEach((grip, k) => {
    const s = k ? 1 : -1;
    const sh = _b.copy((k ? d.shoulderR : d.shoulderL).position).applyMatrix4(d.torso.matrix);
    const gp = gripInBody(d, grip, _k);
    const el = _e.addVectors(sh, gp).multiplyScalar(0.5);
    el.y -= 0.06 + 0.04 * tuck; el.z += s * 0.08;
    const a = d.arms[k];
    setLimb(a.up, sh, el); setLimb(a.lo, el, gp);
    a.hand.position.copy(gp);
  });
  // legs: hip -> knee -> peg; the inside knee goes out toward the road
  for (let k = 0; k < 2; k++) {
    const s = k ? 1 : -1;
    const inside = s === side ? hang : 0;
    const hj = _b.set(hip.x, hip.y - 0.04, hip.z + s * 0.12);
    const peg = _k.set(-0.2, 0.47, s * 0.2);
    const knee = _e.set(0.1 - 0.04 * inside, 0.72 - 0.1 * inside, s * (0.2 + 0.32 * inside));
    const L = d.legs[k];
    setLimb(L.up, hj, knee); setLimb(L.lo, knee, peg);
    L.boot.position.set(peg.x - 0.02, peg.y - 0.02, peg.z + s * 0.02);
    L.knee.position.set(knee.x + 0.03, knee.y, knee.z + s * 0.04);
  }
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
