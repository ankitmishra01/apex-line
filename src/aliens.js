// Alien spectators for the space circuits: one original species per world (theme.aliens), drawn the same
// way as the human crowd (crowd.js): one low-poly body per species in a single instanced mesh, with every
// bit of motion (bobbing, swaying, breathing, looking about, waving limbs, swaying necks and tentacles, hopping,
// hovering) done in the vertex shader from a time uniform, the race excitement and the cars going by. A second
// instanced mesh draws the glowing parts (eyes, spots, cores) and a third the glowing signs a few of them hold
// up. Not cast into the shadow pass.
//   dune-strider  red desert planet: tall, thin, long-necked dune dwellers in rust tones
//   frost-hob     ice moon: squat, plated, furry-looking beings with glowing blue spots
//   magma-kin     lava world: rock-skinned, with magma glowing through the cracks
//   drift-bell    crystal forest: translucent jellyfish-like floaters hovering over the stands
//   rock-skitter  asteroid: small many-eyed hopping critters clinging to rocks
//   coil-warden   orbital station: gourd-bodied hosts on a skirt of curling tentacles, with two eye stalks
//   mixed         orbital station: mostly coil-wardens, with visitors of the other five, as at a big event
// CROWDVAR: within a species no two look alike. Per individual: size and proportions, a colour morph, markings
// (spots, stripes, rings, patches or speckles, in a second colour, glowing on the bioluminescent kinds), glow
// colour, optional parts (extra eyes, antennae or fronds, a visor, a sash or scarf in a team's colours), the
// idle style (bob, sway, breathe, look about) and its phase. They cheer like fans: limbs up and bouncing as the
// race heats up, and a bright pulse of their glow when the leader (or the player) goes past.
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';
import { CROWD_CARS } from './crowd.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const lodOf = () => ({ low: 2, medium: 1, high: 0 })[quality().level] ?? 1;

// ---- geometry: parts tagged with a rig (0 body, 1 left limb, 2 right limb, 3 head / neck, 4 tentacles and
// legs that sway, 5 a sign in the right hand), a tone (vertex colour multiplier: 1 main, < 1 darker parts),
// a glow flag per face (magma cracks), an optional-part bit (aOpt: drawn only for individuals with that bit)
// and a paint flag (aPaint: 1 coloured with the individual's marking colour, e.g. a sash; -1 never marked, e.g.
// a visor). Normals are smoothed
// on the indexed shape first (rounded bodies), then it is made non-indexed so per-face values are free.
function part(geo, rig, tone = 1, glowFaces = 0, opt = 0, paint = 0) {
  if (geo.index) geo.computeVertexNormals();
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  if (!geo.index) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const r = new Float32Array(n).fill(rig), c = new Float32Array(n * 3), gl = new Float32Array(n);
  for (let i = 0; i < n; i += 3) {
    const glow = Math.random() < glowFaces ? 0.6 + Math.random() * 0.4 : 0;
    for (let k = 0; k < 3; k++) { c.set([tone, tone, tone], (i + k) * 3); gl[i + k] = glow; }
  }
  g.setAttribute('aRig', new THREE.BufferAttribute(r, 1));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aCrack', new THREE.BufferAttribute(gl, 1));
  g.setAttribute('aOpt', new THREE.BufferAttribute(new Float32Array(n).fill(opt), 1));
  g.setAttribute('aPaint', new THREE.BufferAttribute(new Float32Array(n).fill(paint), 1));
  return g;
}
const NAMES = ['position', 'normal', 'aRig', 'color', 'aCrack', 'aOpt', 'aPaint'];
function merge(parts) {
  const out = new THREE.BufferGeometry();
  for (const nm of NAMES) {
    const sz = parts[0].attributes[nm].itemSize;
    const total = parts.reduce((a, g) => a + g.attributes[nm].count, 0);
    const arr = new Float32Array(total * sz);
    let o = 0;
    for (const g of parts) { arr.set(g.attributes[nm].array, o); o += g.attributes[nm].array.length; }
    out.setAttribute(nm, new THREE.BufferAttribute(arr, sz));
  }
  return out;
}
// a limb or neck: a tapered cylinder from point a to point b
function limb(a, b, r0, r1, seg) {
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(A.x, A.y, A.z);
  return g;
}
const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1, ws = 8, hs = 6) => new THREE.SphereGeometry(r, ws, hs).scale(sx, sy, sz).translate(x, y, z);
// a ring (scarf, sash, collar): a flat torus round the vertical, tilted by rx / rz
const ring = (r, tube, y, rx = 0, rz = 0, rs = 3, ts = 8, z = 0) => new THREE.TorusGeometry(r, tube, rs, ts).rotateX(Math.PI / 2 + rx).rotateZ(rz).translate(0, y, z);

// Rounded shapes: ellipsoids (low-segment spheres), tapered limbs, and a lumpy rock-skinned blob (sphere pushed about by a cheap hash so no two lobes match).
function lumpy(r, x, y, z, sx, sy, sz, ws, hs, seed) {
  const g = new THREE.SphereGeometry(r, ws, hs).scale(sx, sy, sz);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const k = 1 + 0.13 * Math.sin(vx * 17 + seed) * Math.sin(vy * 13 + seed * 2) + 0.08 * Math.sin(vz * 21 + vy * 7 + seed);
    p.setXYZ(i, vx * k, vy * k, vz * k);
  }
  return g.translate(x, y, z);
}
// glowing eyes (rig 3: they move with the head); on Low a cheaper ball, so the optional parts cost nothing extra
const eyes = (L, pts, r, ws = 6, hs = 4, rig = 3, opt = 0) => pts.map(([x, y, z]) => part(ball(r, x, y, z, 1, 1, 0.7, L === 2 || (opt && L) ? 4 : ws, L === 2 || (opt && L) ? 2 : hs), rig, 1, 0, opt));

// Species: body parts, glow parts (eyes, spots, cores: HDR colour, so they bloom), the shoulder pivot (x, y),
// neck height, hover height, colour morphs, marking kinds and colours, glow colours, optional-part odds (by bit),
// how strongly the markings glow (bio), and size range. part(geometry, rig, tone, crackFaces, opt, paint).
// Optional bits: 1 extra eyes, 2 antennae / fronds / feelers, 4 visor, 8 sash / scarf / collar (painted).
// Marking kinds: 1 spots, 2 stripes, 3 rings, 4 patches, 5 speckles.
const SPECIES = {
  // tall, thin, long-necked dune dwellers: digitigrade legs, a slender rising torso, a swaying neck and a long
  // wedge head with a sail-like crest and amber eyes
  'dune-strider': (L) => {
    const s = [7, 4, 4][L], b = [[9, 6], [6, 5], [5, 4]][L];
    const body = [
      ...[-1, 1].flatMap((sd) => [
        part(limb([sd * 0.11, 0.62, 0.02], [sd * 0.12, 0, 0.1], 0.07, 0.03, s), 0, 0.55),          // shin, angled back
        part(limb([sd * 0.11, 1.12, -0.04], [sd * 0.11, 0.62, 0.02], 0.09, 0.07, s), 0, 0.65),     // thigh
        part(ball(0.06, sd * 0.12, 0.03, 0.02, 1, 0.5, 1.8, L === 2 ? 3 : s, L === 2 ? 2 : 3), 0, 0.45),   // long foot
      ]),
      part(ball(0.2, 0, 1.45, 0, 1, 2.0, 0.85, b[0], b[1]), 0, 1),                                // torso
      part(limb([0, 1.8, -0.02], [0, 2.45, -0.14], 0.075, 0.045, s), 3, 0.85),                     // neck
      part(ball(0.11, 0, 2.55, -0.24, 0.9, 0.85, 1.9, b[0], b[1]), 3, 1),                          // wedge head
      part(ball(0.13, 0, 2.66, -0.12, 0.25, 1.0, 1.2, L === 2 ? 3 : s, L === 2 ? 2 : 3), 3, 0.6),  // crest sail
      ...[-1, 1].map((sd) => part(limb([sd * 0.17, 1.78, 0], [sd * 0.24, 1.08, -0.05], 0.045, 0.022, s), sd < 0 ? 1 : 2, 0.8)),
      // optional: feathery head fronds (2), a dark sand visor (4), a woven sash across the chest (8)
      ...[-1, 1].map((sd) => part(limb([sd * 0.04, 2.62, -0.18], [sd * 0.15, 2.98, -0.06], 0.014, 0.004, 3), 3, 0.7, 0, 2)),
      part(ball(0.1, 0, 2.61, -0.31, 1.0, 0.32, 0.62, L === 2 ? 4 : 8, 2), 3, 0.1, 0, 4, -1),
      ...(L < 2 ? [part(ring(0.2, 0.022, 1.5, 0, 0.75, L ? 2 : 3, L ? 8 : 10), 0, 1, 0, 8, 1)] : []),
    ];
    const glow = [...eyes(L, [[-0.075, 2.6, -0.36], [0.075, 2.6, -0.36]], 0.03),
      ...eyes(L, [[-0.045, 2.67, -0.33], [0.045, 2.67, -0.33]], 0.016, 5, 3, 3, 1),
      ...[-1, 1].map((sd) => part(ball(0.022, sd * 0.15, 2.99, -0.06, 1, 1, 1, L === 2 ? 3 : 5, 2), 3, 1, 0, 2))];
    return { body, glow, sh: [0.17, 1.78], neck: 1.85, hover: 0, hand: [0.24, 1.0],
      colors: [0xd0683a, 0xb8552c, 0xe08a4e, 0xc46a40, 0xe8a060, 0xa84a28, 0x9a5a3a, 0xd89a6a],
      marks: [2, 2, 3, 4, 0], markCols: [0x5a2a14, 0x3a1a0c, 0xf0c890, 0x7a3a1a, 0xe8d8b0],
      glowCols: [[3.0, 1.7, 0.35], [3.2, 2.4, 0.5], [2.4, 1.1, 0.3], [2.6, 2.8, 0.9]], opts: { 1: 0.25, 2: 0.35, 4: 0.18, 8: 0.25 }, bio: 0.3, scale: [0.78, 1.18] };
  },
  // squat, plated and furry: a round body with overlapping back plates, stubby legs, short thick arms, ear
  // horns, big glowing blue eyes and blue spots
  'frost-hob': (L) => {
    const s = [7, 5, 5][L], b = [[10, 7], [7, 5], [7, 5]][L];
    const body = [
      part(ball(0.48, 0, 0.6, 0, 1, 0.88, 0.92, b[0], b[1]), 0, 1),
      ...[[0, 0.92, 0.2, 0.3], [0, 0.66, 0.38, 0.3], [-0.26, 0.78, 0.28, 0.22], [0.26, 0.78, 0.28, 0.22]].slice(0, [4, 3, 2][L])
        .map(([x, y, z, r]) => part(ball(r, x, y, z, 1, 0.45, 0.8, s, 3), 0, 0.72)),               // back plates
      ...[-1, 1].map((sd) => part(limb([sd * 0.2, 0.25, 0], [sd * 0.21, 0, -0.03], 0.13, 0.11, s), 0, 0.6)),
      ...[-1, 1].map((sd) => part(new THREE.ConeGeometry(0.075, 0.3, 5).rotateZ(-sd * 0.5).translate(sd * 0.25, 1.06, 0.02), 3, 0.75)),
      ...[-1, 1].map((sd) => part(limb([sd * 0.42, 0.72, 0], [sd * 0.55, 0.4, -0.06], 0.1, 0.075, s), sd < 0 ? 1 : 2, 0.85)),
      // optional: curled antler tufts (2), snow goggles (4), a thick knitted-looking scarf (8)
      ...[-1, 1].map((sd) => part(new THREE.ConeGeometry(0.045, 0.26, 4).rotateZ(-sd * 1.1).translate(sd * 0.36, 1.12, 0.04), 3, 0.9, 0, 2)),
      part(ball(0.16, 0, 0.8, -0.38, 2.0, 0.55, 0.5, L === 2 ? 5 : 9, 2), 0, 0.12, 0, 4, -1),
      part(ring(0.38, 0.07, 0.98, 0.08, 0, L ? 2 : 3, [12, 8, 6][L]), 0, 1, 0, 8, 1),
    ];
    const glow = [
      ...eyes(L, [[-0.14, 0.8, -0.41], [0.14, 0.8, -0.41]], 0.065, [7, 5, 5][L], [5, 3, 3][L], 0),
      ...eyes(L, [[0, 0.94, -0.4]], 0.045, 5, 3, 0, 1),                                             // a third eye
      ...[[-0.34, 0.52, -0.3], [0.34, 0.48, -0.32], [0, 0.32, -0.42], [-0.2, 0.36, -0.4], [0.22, 0.3, -0.38], [-0.44, 0.7, 0.05], [0.44, 0.66, 0.08]].slice(0, [7, 5, 3][L])
        .map(([x, y, z]) => part(ball(0.04, x, y, z, 1, 1, 0.5, L === 2 ? 4 : 5, L === 2 ? 2 : 3), 0)),
    ];
    return { body, glow, sh: [0.42, 0.72], neck: 0.9, hover: 0, hand: [0.55, 0.36],
      colors: [0xdfe8f2, 0xb8c8dc, 0x9aa8c8, 0xc8bce0, 0x8fa0b0, 0xe8e0d0, 0xa8d0d8, 0x7a8aa8],
      marks: [1, 4, 5, 1, 0], markCols: [0x5a7ad8, 0x2a3a6a, 0xf8fbff, 0x7ac8e8, 0x4a4a70],
      glowCols: [[0.45, 1.8, 3.4], [0.4, 2.8, 2.6], [1.6, 1.2, 3.4], [2.2, 2.6, 3.2]], opts: { 1: 0.2, 2: 0.3, 4: 0.18, 8: 0.35 }, bio: 1.2, scale: [0.72, 1.32] };
  },
  // rock-skinned: a hunched lumpy body and head of basalt with magma glowing through the cracks, heavy
  // tapered arms with club fists, thick legs, ember eyes
  'magma-kin': (L) => {
    const s = [7, 5, 4][L], ws = [9, 7, 6][L], hs = [7, 5, 4][L];
    const body = [
      part(lumpy(0.44, 0, 1.0, 0.04, 1, 1.15, 0.82, ws, hs, 1.3), 0, 1, 1),
      part(lumpy(0.2, 0, 1.62, -0.1, 1.05, 0.95, 1, ws - 1, hs - 1, 4.1), 3, 0.9, 1),
      ...[-1, 1].map((sd) => part(limb([sd * 0.18, 0.62, 0.02], [sd * 0.2, 0, 0], 0.15, 0.11, s), 0, 0.75, 1)),
      ...[-1, 1].map((sd) => part(limb([sd * 0.42, 1.3, 0], [sd * 0.52, 0.78, -0.04], 0.13, 0.08, s), sd < 0 ? 1 : 2, 0.85, 1)),
      ...[-1, 1].map((sd) => part(lumpy(0.11, sd * 0.53, 0.72, -0.05, 1, 1, 1, L === 2 ? 3 : ws - 2, L === 2 ? 2 : hs - 1, sd * 3), sd < 0 ? 1 : 2, 0.8, 1)),
      // optional: basalt horns (2), a heat visor (4), shoulder spikes (8, in the marking colour: obsidian or ash)
      ...[-1, 1].map((sd) => part(new THREE.ConeGeometry(0.05, 0.24, 4).rotateZ(-sd * 0.35).translate(sd * 0.12, 1.84, -0.08), 3, 0.6, 0, 2)),
      part(ball(0.13, 0, 1.66, -0.24, 1.25, 0.3, 0.55, L === 2 ? 4 : 8, 2), 3, 0.08, 0, 4, -1),
      ...(L < 2 ? [-1, 1] : []).map((sd) => part(new THREE.ConeGeometry(0.07, 0.26, 4).rotateZ(-sd * 0.9).translate(sd * 0.42, 1.44, 0.05), 0, 1, 0, 8, 1)),
    ];
    const glow = [...eyes(L, [[-0.075, 1.66, -0.28], [0.075, 1.66, -0.28]], 0.032, 5, 3),
      ...eyes(L, [[-0.1, 1.58, -0.26], [0.1, 1.58, -0.26]], 0.02, 4, 2, 3, 1)];
    return { body, glow, sh: [0.45, 1.33], neck: 1.5, hover: 0, hand: [0.53, 0.7],
      colors: [0x5a4c46, 0x6a5a50, 0x4a4040, 0x7a6252, 0x56504c, 0x3e3a3c, 0x6e5a4a],
      marks: [3, 4, 5, 0], markCols: [0x1c1a1c, 0x8a7a6a, 0x2a1a14, 0xa09080],
      glowCols: [[3.4, 1.2, 0.2], [3.4, 2.0, 0.3], [3.0, 0.6, 0.15], [3.6, 2.6, 0.8]], crack: [1.7, 0.32, 0.03], opts: { 1: 0.22, 2: 0.35, 4: 0.15, 8: 0.3 }, bio: 0, scale: [0.78, 1.28] };
  },
  // translucent jellyfish-like floaters: a bell with a glowing core, drifting tentacles, two longer arms
  'drift-bell': (L) => {
    const w = [12, 8, 6][L], tn = [6, 5, 3][L];
    const body = [part(new THREE.SphereGeometry(0.45, w, [5, 4, 3][L], 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 1.55, 0), 0, 1)];
    for (let k = 0; k < tn; k++) {
      const a = (k / tn) * Math.PI * 2, x = Math.cos(a) * 0.28, z = Math.sin(a) * 0.28;
      body.push(part(limb([x, 1.56, z], [x * 1.2, 0.5 + 0.15 * (k % 2), z * 1.2], 0.035, 0.012, 3), 4, 0.8));
    }
    body.push(part(limb([-0.3, 1.52, -0.1], [-0.42, 0.75, -0.15], 0.035, 0.015, 3), 1, 0.9), part(limb([0.3, 1.52, -0.1], [0.42, 0.75, -0.15], 0.035, 0.015, 3), 2, 0.9));
    // optional: two long trailing feelers (2), a frilled rim round the bell (8, painted)
    body.push(part(limb([0.1, 1.56, 0.12], [0.16, 0.05, 0.2], 0.02, 0.006, 3), 4, 0.7, 0, 2), part(limb([-0.12, 1.56, 0.1], [-0.2, 0.1, 0.16], 0.02, 0.006, 3), 4, 0.7, 0, 2));
    if (L < 2) body.push(part(ring(0.46, 0.035, 1.56, 0, 0, L ? 2 : 3, L ? 8 : 12), 0, 1, 0, 8, 1));
    const glow = [part((L === 2 ? new THREE.OctahedronGeometry(0.15) : new THREE.IcosahedronGeometry(0.15, 0)).scale(1, 0.8, 1).translate(0, 1.6, 0), 0), part(new THREE.OctahedronGeometry(0.035).translate(-0.1, 1.72, -0.36), 0), part(new THREE.OctahedronGeometry(0.035).translate(0.1, 1.72, -0.36), 0),
      // optional: a ring of eye-spots round the rim (1)
      ...(L < 2 ? [0.9, 1.6, 2.3] : []).map((a) => part(new THREE.OctahedronGeometry(0.024).translate(Math.sin(a + 2.2) * 0.42, 1.6, -Math.cos(a + 2.2) * 0.42), 0, 1, 0, 1))];
    return { body, glow, sh: [0.3, 1.52], neck: 1.55, hover: 0.9, hand: [0.45, 0.7],
      colors: [0x9af0ff, 0xc8a0ff, 0xff9ad8, 0x7affd0, 0xa0c8ff, 0xffd08a, 0xb0ffa0],
      marks: [1, 3, 5, 0], markCols: [0xffffff, 0x3a6aff, 0xff5ab0, 0x5affc8, 0xfff07a],
      glowCols: [[1.6, 2.4, 3.0], [3.0, 1.4, 2.6], [1.2, 3.0, 1.8], [3.0, 2.6, 1.2], [2.2, 1.6, 3.4]], translucent: true, opts: { 1: 0.3, 2: 0.4, 8: 0.3 }, bio: 1.6, scale: [0.68, 1.32] };
  },
  // small many-eyed hopping critters: a rounded carapace, six bent legs (knee up), two feelers and a cluster of
  // glowing eyes of different sizes
  'rock-skitter': (L) => {
    const s = [5, 4, 3][L];
    const body = [part(ball(0.28, 0, 0.36, 0.02, 1, 0.72, 1.15, [9, 7, 6][L], [6, 5, 4][L]), 0, 1),
      part(ball(0.2, 0, 0.42, 0.2, 1, 0.6, 1, [7, 6, 4][L], [4, 3, 3][L]), 0, 0.75)];
    for (let k = 0; k < 6; k++) {
      const sd = k < 3 ? -1 : 1, f = (k % 3) - 1;
      const knee = [sd * 0.4, 0.42, f * 0.2], foot = [sd * 0.5, 0, f * 0.28];
      body.push(part(limb([sd * 0.2, 0.34, f * 0.14], knee, 0.035, 0.025, s), 4, 0.6), part(limb(knee, foot, 0.025, 0.012, s), 4, 0.55));
    }
    body.push(part(limb([-0.1, 0.5, -0.16], [-0.2, 0.84, -0.2], 0.02, 0.01, s), 1, 0.7), part(limb([0.1, 0.5, -0.16], [0.2, 0.84, -0.2], 0.02, 0.01, s), 2, 0.7));
    // optional: a second, longer pair of feelers (2), a ridge of spines along the shell (8, painted), a tiny visor (4)
    body.push(...[-1, 1].map((sd) => part(limb([sd * 0.06, 0.52, -0.2], [sd * 0.3, 0.95, -0.02], 0.014, 0.005, 3), 3, 0.65, 0, 2)));
    body.push(...[0.0, 0.18, 0.34].slice(0, L === 2 ? 1 : 3).map((z, i) => part(new THREE.ConeGeometry(0.045 - i * 0.008, 0.16, 4).translate(0, 0.6 - i * 0.03, z), 0, 1, 0, 8, 1)));
    if (L < 2) body.push(part(ball(0.11, 0, 0.42, -0.29, 1.7, 0.4, 0.5, 7, 2), 0, 0.12, 0, 4, -1));
    const pts = [[0, 0.46, -0.3, 0.055], [-0.12, 0.43, -0.27, 0.04], [0.12, 0.43, -0.27, 0.04], [-0.07, 0.35, -0.31, 0.03], [0.07, 0.35, -0.31, 0.03], [-0.19, 0.36, -0.22, 0.025], [0.19, 0.36, -0.22, 0.025]];
    // the first three eyes always; the rest of the cluster on some individuals (1)
    const glow = pts.slice(0, [7, 5, 5][L]).map(([x, y, z, r], i) => part(ball(r, x, y, z, 1, 1, 0.7, L === 2 ? 4 : 5, L === 2 ? 2 : 3), 0, 1, 0, i < 3 ? 0 : 1));
    return { body, glow, sh: [0.1, 0.5], neck: 0.5, hover: 0, hand: [0.2, 0.85],
      colors: [0x8a8a7a, 0x6a7a8a, 0x9a8a6a, 0xa07a5a, 0x7a6a8a, 0x5a6a5a, 0xb09a7a],
      marks: [1, 2, 5, 4, 0], markCols: [0x2a2a24, 0xd8c8a0, 0x4a3a5a, 0xa0a890, 0x6a4a30],
      glowCols: [[2.2, 3.0, 0.6], [3.0, 2.4, 0.4], [0.6, 3.0, 2.2], [3.0, 1.0, 0.8]], opts: { 1: 0.5, 2: 0.35, 4: 0.1, 8: 0.35 }, bio: 0.6, scale: [0.68, 1.45], jumpy: true };
  },
  // gourd-bodied hosts of the station: a pear-shaped body on a skirt of short curling tentacles, a frilled collar,
  // two slender eye stalks with glowing bulbs, and two long arm tentacles that wave
  'coil-warden': (L) => {
    const s = [7, 5, 4][L], w = [12, 8, 5][L], tn = [8, 6, 4][L];
    const gourd = new THREE.LatheGeometry([[0.001, 0.32], [0.2, 0.36], [0.3, 0.52], [0.3, 0.72], [0.22, 0.92], [0.16, 1.08], [0.13, 1.2], [0.001, 1.3]]
      .filter((_, i) => L < 2 || (i !== 3 && i !== 5 && i !== 1)).map(([r, y]) => new THREE.Vector2(r, y)), w);
    const body = [part(gourd.scale(1, 1, 0.88), 0, 1),
      part(ring(0.2, 0.045, 1.02, 0.15, 0, L ? 2 : 3, [12, 8, 5][L], 0.01), 0, 0.7)];       // frilled collar
    for (let k = 0; k < tn; k++) {
      const a = (k / tn) * Math.PI * 2 + 0.3, x = Math.cos(a), z = Math.sin(a);
      const knee = [x * 0.34, 0.2, z * 0.34];
      if (L === 2) body.push(part(limb([x * 0.18, 0.38, z * 0.18], [x * 0.42, 0.0, z * 0.42], 0.06, 0.014, 3), 4, 0.75));
      else body.push(part(limb([x * 0.18, 0.38, z * 0.18], knee, 0.06, 0.04, 3), 4, 0.75), part(limb(knee, [x * 0.42, 0.0, z * 0.42], 0.04, 0.012, 3), 4, 0.7));
    }
    for (const sd of [-1, 1]) body.push(part(limb([sd * 0.07, 1.22, -0.03], [sd * 0.16, 1.62, -0.1], 0.022, 0.013, L === 2 ? 3 : 4), 3, 0.85));   // eye stalks
    for (const sd of [-1, 1]) body.push(part(limb([sd * 0.26, 0.84, -0.02], [sd * 0.5, 0.36, -0.1], 0.045, 0.012, s), sd < 0 ? 1 : 2, 0.9));    // arm tentacles
    // optional: a third eye stalk (1), head fronds (2), a station visor band (4), a sash in the marking colour (8)
    body.push(part(limb([0, 1.26, 0.0], [0, 1.66, 0.04], 0.018, 0.011, 3), 3, 0.85, 0, 1));
    body.push(...(L < 2 ? [-1, 1] : []).map((sd) => part(limb([sd * 0.04, 1.28, 0.06], [sd * 0.2, 1.5, 0.2], 0.016, 0.004, 3), 3, 0.75, 0, 2)));
    body.push(part(ball(0.15, 0, 1.08, -0.16, 1.45, 0.3, 0.65, L === 2 ? 5 : 9, 2), 0, 0.1, 0, 4, -1));
    if (L < 2) body.push(part(ring(0.29, 0.025, 0.66, 0, 0.6, L ? 2 : 3, L ? 8 : 10), 0, 1, 0, 8, 1));
    const bulb = (x, y, z, r, opt) => part(ball(r, x, y, z, 1, 1, 1, L === 2 ? 4 : 6, L === 2 ? 2 : 4), 3, 1, 0, opt);
    const glow = [bulb(-0.16, 1.65, -0.11, 0.045, 0), bulb(0.16, 1.65, -0.11, 0.045, 0), bulb(0, 1.69, 0.04, 0.04, 1),
      part(new THREE.OctahedronGeometry(0.05).scale(1, 1.3, 0.5).translate(0, 0.8, -0.27), 0)];           // a glowing chest mark
    return { body, glow, sh: [0.26, 0.84], neck: 1.15, hover: 0, hand: [0.5, 0.36],
      colors: [0x6a9a8a, 0x8a7ab0, 0xb08a6a, 0x5a8aa8, 0xa0a0a8, 0x9ab06a, 0xb06a7a, 0x6a6a9a],
      marks: [2, 3, 1, 4, 5, 0], markCols: [0xf0e8d0, 0x2a2a40, 0xffb040, 0x40d0ff, 0xd04a8a, 0x1a3a2a],
      glowCols: [[0.6, 2.8, 3.2], [3.2, 0.9, 2.4], [3.0, 2.6, 0.6], [1.4, 3.2, 1.0], [2.6, 2.6, 3.2]], opts: { 1: 0.25, 2: 0.35, 4: 0.2, 8: 0.35 }, bio: 0.9, scale: [0.82, 1.22] };
  },
};
export const SPECIES_NAMES = Object.keys(SPECIES);
// the station's visitors (four kinds, so the station draws no more meshes than before)
const VISITORS = ['dune-strider', 'frost-hob', 'drift-bell', 'rock-skitter'];
// the held sign: a small panel on a stick in the right hand (rig 5)
function signGeometry(hand) {
  const [hx, hy] = hand;
  const panel = new THREE.PlaneGeometry(0.62, 0.42).translate(hx + 0.05, hy + 0.55, -0.12);
  const n = panel.attributes.position.count;
  panel.setAttribute('aRig', new THREE.BufferAttribute(new Float32Array(n).fill(5), 1));
  panel.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  for (const nm of ['aCrack', 'aOpt', 'aPaint']) panel.setAttribute(nm, new THREE.BufferAttribute(new Float32Array(n), 1));
  return panel;
}
// glyph signs in an invented script, drawn white so each holder's colour tints them
let SIGN_TEX = null;
function signTex() {
  if (SIGN_TEX || typeof document === 'undefined') return SIGN_TEX;
  const c = document.createElement('canvas'); c.width = 128; c.height = 88;
  const g = c.getContext('2d');
  g.fillStyle = '#1a1a1e'; g.fillRect(0, 0, 128, 88);
  g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.strokeRect(4, 4, 120, 80);
  g.lineWidth = 4; g.lineCap = 'round';
  for (let k = 0; k < 4; k++) {                         // four glyphs: arcs, bars and dots
    const x = 20 + k * 29, y = 44;
    g.beginPath();
    if (k % 2) { g.arc(x, y, 9, Math.PI * 0.2, Math.PI * 1.6); g.moveTo(x, y - 16); g.lineTo(x, y + 16); }
    else { g.moveTo(x - 9, y - 14); g.lineTo(x + 9, y - 2); g.lineTo(x - 9, y + 10); g.moveTo(x + 6, y + 15); g.arc(x + 4, y + 15, 2, 0, 7); }
    g.stroke();
  }
  SIGN_TEX = new THREE.CanvasTexture(c); SIGN_TEX.colorSpace = THREE.SRGBColorSpace;
  return SIGN_TEX;
}

// Vertex animation shared by body, glow and sign meshes. Per instance: aInst = (phase, excite threshold, jumper),
// aVar = (marking colour 0xRRGGBB, marking kind + 8 * idle style, optional-part bits, marking scale).
// uCars: the leader and the player (crowd.js), so they cheer and flash as those cars go by.
const DECL = `uniform float uTime, uExcite; uniform vec4 uSp; uniform vec2 uHand; uniform vec4 uCars[4];
  attribute float aRig, aCrack, aOpt, aPaint; attribute vec3 aInst; attribute vec4 aVar;
  varying float vCrack, vPh, vFlash, vPaint, vMk, vMs; varying vec3 vLoc, vMarkCol;
  vec2 rot2(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  vec3 unpackHex(float h){ float r = floor((h + 0.5) / 65536.0); float g = floor((h + 0.5 - r * 65536.0) / 256.0); float b = h - r * 65536.0 - g * 256.0; return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
  float flashOf(){
    vec3 ip = instanceMatrix[3].xyz; float f = 0.0;
    for (int i = 0; i < 2; i++) { vec4 c = uCars[i]; f = max(f, c.w * c.z * smoothstep(60.0, 12.0, length(c.xy - ip.xz))); }
    return f;
  }
  float exOf(){ return max(smoothstep(aInst.y, aInst.y + 0.15, uExcite), flashOf()); }
  float armA(float side){
    float ph = aInst.x, ex = exOf();
    float waver = step(0.55, fract(ph * 1.7)) * (side > 0.0 ? 1.0 : 0.0);       // some wave one limb all the time
    float relax = 0.12 + 0.08 * sin(uTime * 1.3 + ph);
    float wave = 2.3 + 0.45 * sin(uTime * (3.5 + mod(ph, 2.0)) + ph * 2.0 + side);
    float up = 2.65 + 0.2 * sin(uTime * 6.0 + ph + side);
    return mix(mix(relax, wave, waver), up, ex) * side;
  }
  float idleTurn(){ return floor(aVar.y / 8.0 + 0.01) > 2.5 ? 0.45 * sin(uTime * 0.37 + aInst.x * 3.0) : 0.0; }`;
const ANIM = `
  vec3 p = transformed;
  float ph = aInst.x, ex = exOf(), idl = floor(aVar.y / 8.0 + 0.01);
  if (aOpt > 0.5 && mod(floor(aVar.z / aOpt + 0.01), 2.0) < 0.5) p = vec3(0.0, uSp.y, 0.0);      // optional part not worn
  if ((aRig > 0.5 && aRig < 2.5) || aRig > 4.5) {
    float side = aRig < 1.5 ? -1.0 : 1.0;
    vec2 piv = vec2(side * uSp.x, uSp.y);
    p.xy = piv + rot2(p.xy - piv, armA(side));
  }
  if (aRig > 2.5 && aRig < 3.5) p.x += sin(uTime * 1.4 + ph) * 0.12 * max(0.0, p.y - uSp.z) + sin(uTime * 7.0 + ph) * 0.03 * ex;
  if (aRig > 3.5 && aRig < 4.5) { float k = max(0.0, uSp.z - p.y); p.x += sin(uTime * 2.3 + ph + p.y * 4.0) * 0.1 * k; p.z += cos(uTime * 1.9 + ph + p.y * 3.0) * 0.08 * k; }
  // idle style: 0 bob, 1 sway from the feet, 2 breathe (swell and settle), 3 look about (turn to and fro)
  float calm = 1.0 - ex;
  if (idl > 0.5 && idl < 1.5) p.x += sin(uTime * 0.9 + ph) * 0.05 * p.y * calm;
  else if (idl > 1.5 && idl < 2.5) { float br = 1.0 + 0.035 * sin(uTime * 1.6 + ph) * calm; p.xz *= br; p.y *= 1.0 + 0.5 * (br - 1.0); }
  p.xz = rot2(p.xz, idleTurn() * calm);
  float bob = abs(sin(uTime * (2.2 + 2.0 * ex) + ph)) * ((idl < 0.5 ? 0.03 : 0.01) + 0.1 * ex);
  float jump = aInst.z * max(0.0, sin(uTime * 4.5 + ph)) * (0.12 + 0.6 * ex);
  float hover = uSp.w * (0.75 + 0.25 * sin(uTime * 1.1 + ph)) + uSp.w * 0.3 * ex * max(0.0, sin(uTime * 3.0 + ph));
  p.y += bob + jump + hover;
  transformed = p;
  vCrack = aCrack; vPh = ph; vLoc = position; vFlash = flashOf(); vPaint = aPaint;
  vMarkCol = unpackHex(aVar.x); vMk = mod(aVar.y, 8.0); vMs = aVar.w;`;
// markings from the rest-pose position: 1 spots, 2 stripes, 3 rings, 4 patches, 5 speckles (main-tone faces only)
const MARKS = `
  float mk = 0.0;
  {
    vec3 q = vLoc * (5.0 * vMs);
    if (vMk > 0.5 && vMk < 1.5) { vec3 c = floor(q); vec3 f = fract(q) - 0.5; float h = fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453); mk = step(length(f), 0.16 + 0.22 * h) * step(0.3, h); }
    else if (vMk > 1.5 && vMk < 2.5) mk = step(0.55, fract(atan(vLoc.x, vLoc.z) * 1.3 * vMs + sin(vLoc.y * 7.0) * 0.35));
    else if (vMk > 2.5 && vMk < 3.5) mk = step(0.62, fract(vLoc.y * 4.5 * vMs));
    else if (vMk > 3.5 && vMk < 4.5) mk = step(0.2, sin(q.x * 0.9 + 1.3) * sin(q.y * 0.8 + 2.1) * sin(q.z * 1.1 + 0.4) * 2.0);
    else if (vMk > 4.5) { vec3 c = floor(q * 3.0); mk = step(0.82, fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453)); }
  }`;
function animate(mat, U, key, { normals = true, frag = null, body = false, glow = false } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.uniforms.uCars = CROWD_CARS;
    sh.vertexShader = DECL + '\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ANIM);
    if (normals) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      if ((aRig > 0.5 && aRig < 2.5) || aRig > 4.5) objectNormal.xy = rot2(objectNormal.xy, armA(aRig < 1.5 ? -1.0 : 1.0));`);
    sh.fragmentShader = 'varying float vCrack, vPh, vFlash, vPaint, vMk, vMs; varying vec3 vLoc, vMarkCol; uniform float uTime, uBio; uniform vec3 uCrack;\n' + sh.fragmentShader;
    if (body) {
      // markings and painted parts in the individual's second colour; bioluminescent markings glow, and flash
      // as the leader goes by
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        ${MARKS}
        mk *= step(abs(vPaint), 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vMarkCol, max(mk * 0.85, max(vPaint, 0.0)));`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vMarkCol * mk * uBio * (0.35 + 2.2 * vFlash * (0.6 + 0.4 * sin(uTime * 12.0 + vPh)));
        ${frag || ''}`);
    } else if (frag) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + frag);
    if (glow) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= 1.0 + vFlash * (1.6 + 1.2 * sin(uTime * 14.0 + vPh));`);
  };
  mat.customProgramCacheKey = () => 'apex-alien2-' + key;
  return mat;
}

function buildSpecies(scene, name, spots, opts) {
  const L = lodOf();
  const sp = SPECIES[name](L);
  const N = spots.length;
  if (!N) return null;
  const U = {
    uTime: opts.U.uTime, uExcite: opts.U.uExcite,
    uSp: { value: new THREE.Vector4(sp.sh[0], sp.sh[1], sp.neck, sp.hover) }, uHand: { value: new THREE.Vector2(...sp.hand) },
    uCrack: { value: new THREE.Color(...(sp.crack || [0, 0, 0])) }, uBio: { value: sp.bio || 0 },
  };
  const bodyGeo = merge(sp.body), glowGeo = merge(sp.glow);
  const inst = new Float32Array(N * 3), vars = new Float32Array(N * 4);
  const team = opts.teamColors?.length ? opts.teamColors : null;
  const signers = [], roster = [];
  let prev = '';
  spots.forEach((s, k) => {
    inst.set([Math.random() * 6.283, rnd(0.25, 0.9), (sp.jumpy ? Math.random() < 0.6 : Math.random() < 0.12) ? 1 : 0], k * 3);
    // markings, optional parts and idle style; a painted sash / scarf is usually a team's colour
    let bits = 0;
    for (const b of [1, 2, 4, 8]) if (Math.random() < (sp.opts[b] || 0)) bits |= b;
    let mark = pick(sp.marks), markCol = pick(sp.markCols);
    if (bits & 8 && team && Math.random() < 0.75) markCol = pick(team);
    let idle = Math.floor(Math.random() * 4);
    let sig = `${mark}|${markCol}|${bits}|${idle}`;
    if (sig === prev) { idle = (idle + 1) % 4; mark = (mark + 1) % 6; sig = `${mark}|${markCol}|${bits}|${idle}`; }
    prev = sig;
    vars.set([markCol, mark + 8 * idle, bits, rnd(0.7, 1.4)], k * 4);
    if (Math.random() < 0.12) signers.push(k);
  });
  const attach = (geo, list) => {
    const a = new Float32Array(Math.max(1, list.length) * 3), v = new Float32Array(Math.max(1, list.length) * 4);
    list.forEach((k, j) => { a.set(inst.subarray(k * 3, k * 3 + 3), j * 3); v.set(vars.subarray(k * 4, k * 4 + 4), j * 4); });
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(a, 3));
    geo.setAttribute('aVar', new THREE.InstancedBufferAttribute(v, 4));
  };
  const all = spots.map((_, k) => k);
  attach(bodyGeo, all); attach(glowGeo, all);
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: sp.translucent ? 0.25 : 0.8,
    transparent: !!sp.translucent, opacity: sp.translucent ? 0.55 : 1, depthWrite: !sp.translucent, side: sp.translucent ? THREE.DoubleSide : THREE.FrontSide,
    emissive: sp.translucent ? 0x3a6a8a : 0x000000, emissiveIntensity: sp.translucent ? 0.6 : 0 });
  animate(bodyMat, U, name + '-body', { body: true, frag: sp.crack ? `
    // magma veins: thin lines where three wavy sheets of the rest-pose position cross zero together
    float vn = abs(sin(vLoc.x * 23.0 + sin(vLoc.y * 17.0) * 1.7) + sin(vLoc.y * 19.0 + sin(vLoc.z * 21.0) * 1.5) + sin(vLoc.z * 25.0 + vLoc.x * 9.0));
    float vein = 1.0 - smoothstep(0.0, 0.3, vn);
    totalEmissiveRadiance += uCrack * vCrack * vein * 1.8 * (0.75 + 0.25 * sin(uTime * 2.3 + vPh + vLoc.y * 4.0)) * (1.0 + 1.5 * vFlash);` : null });
  const glowMat = animate(new THREE.MeshBasicMaterial({ color: 0xffffff }), U, name + '-glow', { normals: false, glow: true });
  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = n; m.castShadow = false; m.receiveShadow = !sp.translucent && mat === bodyMat; m.frustumCulled = false; return m; };
  const body = mk(bodyGeo, bodyMat, N), glow = mk(glowGeo, glowMat, N);
  if (sp.translucent) body.renderOrder = 3;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const mats = [];
  spots.forEach((s, k) => {
    q.setFromAxisAngle(up, s.yaw + rnd(-0.3, 0.3));
    const young = Math.random() < 0.12;
    const sz = rnd(sp.scale[0], sp.scale[1]) * (young ? 0.62 : 1);   // a few young ones
    const sx = sz * rnd(0.86, 1.16), sy = sz * rnd(0.86, 1.18);       // stocky or lanky
    m4.compose(pos.set(s.x, s.y + (s.lift || 0), s.z), q, sc.set(sx, sy, sx * rnd(0.92, 1.08)));
    body.setMatrixAt(k, m4); glow.setMatrixAt(k, m4); mats.push(m4.clone());
    const base = pick(sp.colors);
    body.setColorAt(k, col.setHex(base).offsetHSL(rnd(-0.035, 0.035), rnd(-0.08, 0.06), rnd(-0.09, 0.09)));
    const g = pick(sp.glowCols), gk = rnd(0.75, 1.2);
    glow.setColorAt(k, col.setRGB(g[0] * gk, g[1] * gk, g[2] * gk));
    roster.push({ species: name, size: sz, sx, sy, color: base, glow: sp.glowCols.indexOf(g), mark: vars[k * 4 + 1] % 8, markCol: vars[k * 4], bits: vars[k * 4 + 2], idle: Math.floor(vars[k * 4 + 1] / 8), young });
  });
  scene.add(body, glow);
  const meshes = [body, glow];
  if (signers.length) {
    const sg = signGeometry(sp.hand);
    attach(sg, signers);
    const signMat = animate(new THREE.MeshBasicMaterial({ map: signTex(), color: new THREE.Color(1.8, 1.8, 1.8), side: THREE.DoubleSide }), U, name + '-sign', { normals: false });
    const signs = mk(sg, signMat, signers.length);
    const SIGN_COLS = [0x40e0ff, 0xff4ad0, 0xffd040, 0x60ff90, 0xff7a40];
    signers.forEach((k, j) => { signs.setMatrixAt(j, mats[k]); signs.setColorAt(j, col.setHex(team && Math.random() < 0.6 ? pick(team) : pick(SIGN_COLS))); });
    scene.add(signs); meshes.push(signs);
  }
  let tris = 0;
  for (const m of meshes) tris += (m.geometry.attributes.position.count / 3) * m.count;
  // AUTO QUALITY: when the level changes mid-session, swap to that level's body/glow shapes (same rig, same
  // instance data) and thin the crowd by drawing fewer instances. The list was shuffled at build, so a lower count
  // drops a random spread of fans rather than whole stands. Signs follow their holders.
  const geos = { [L]: [bodyGeo, glowGeo] };
  let curL = L;
  const setDetail = (lv, keep) => {
    const l2 = { low: 2, medium: 1, high: 0 }[lv] ?? 1;
    if (l2 !== curL) {
      if (!geos[l2]) { const s2 = SPECIES[name](l2), b2 = merge(s2.body), g2 = merge(s2.glow); attach(b2, all); attach(g2, all); geos[l2] = [b2, g2]; }
      body.geometry = geos[l2][0]; glow.geometry = geos[l2][1]; curL = l2;
    }
    const n = Math.max(1, Math.round(N * keep));
    body.count = glow.count = n;
    if (meshes[2]) meshes[2].count = signers.filter((k) => k < n).length;
  };
  const dispose = () => { for (const [b, g] of Object.values(geos)) { b.dispose(); g.dispose(); } };
  return { meshes, count: N, tris, roster, setDetail, dispose };
}

// spots: [{x, y, z, yaw}] (crowd.js format, local -z faces the track). species: a key above or 'mixed'.
// opts.teamColors: the field's colours (sashes, scarves and signs). On the asteroid a small rock goes under every
// fan at ground level for it to cling to.
export function buildAliens(scene, spots, species, opts = {}) {
  // density by level: build with everyone Medium or High would ever draw, so Auto can step up without a rebuild
  const KEEP = { low: 0.3, medium: 0.7, high: 1 };
  const lvl = quality().level;
  const keepMax = lvl === 'low' ? KEEP.low : 1;
  spots = spots.filter(() => Math.random() < keepMax);
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  const U = { uTime: { value: 0 }, uExcite: { value: 0.25 } };
  const groups = {};
  for (const s of spots) {
    // the station: mostly its own coil-wardens, with visitors of every other kind
    const k = species === 'mixed' ? (Math.random() < 0.7 ? 'coil-warden' : pick(VISITORS)) : SPECIES[species] ? species : 'rock-skitter';
    (groups[k] ||= []).push(s);
  }
  // asteroid critters at the fences cling to small boulders
  let rocks = null;
  const ground = species === 'rock-skitter' ? (groups['rock-skitter'] || []).filter((s) => s.y < 0.5) : [];
  if (ground.length) {
    const g = new THREE.DodecahedronGeometry(0.5, 0); g.scale(1.2, 0.7, 1.1);
    rocks = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x5e5850, roughness: 0.95, flatShading: true }), ground.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    ground.forEach((s, k) => {
      const r = rnd(0.7, 1.3);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
      m4.compose(p.set(s.x, 0.12 * r, s.z), q, sc.set(r, r, r)); rocks.setMatrixAt(k, m4);
      s.lift = 0.38 * r;
    });
    rocks.castShadow = false; rocks.receiveShadow = true;
    scene.add(rocks);
  }
  const built = Object.entries(groups).map(([k, list]) => buildSpecies(scene, k, list, { U, teamColors: opts.teamColors })).filter(Boolean);
  if (lvl !== 'low') for (const b of built) b.setDetail(lvl, KEEP[lvl]);
  let t = 0, ex = 0.25;
  const counts = {};
  for (const [k, list] of Object.entries(groups)) counts[k] = list.length;
  return {
    get count() { let n = 0; for (const b of built) n += b.meshes[0].count; return n; },   // fans drawn now
    built: spots.length,
    meshes: built.flatMap((b) => b.meshes).concat(rocks ? [rocks] : []),
    get tris() { return this.drawnTris(); },
    species: Object.keys(groups),
    counts,
    roster: built.flatMap((b) => b.roster),
    update(dt, excite = 0.25) { t += dt; ex += (excite - ex) * Math.min(1, dt * 3); U.uTime.value = t; U.uExcite.value = ex; },
    // AUTO QUALITY: main.js calls this when the level changes; returns the triangles now drawn
    setDetail(lv) {
      const keep = lvl === 'low' ? 1 : KEEP[lv] ?? KEEP.medium;
      for (const b of built) b.setDetail(lvl === 'low' ? 'low' : lv, keep);
      return this.drawnTris();
    },
    drawnTris() { let n = 0; for (const b of built) for (const m of b.meshes) n += (m.geometry.attributes.position.count / 3) * m.count; return n; },
    setRain() {},
  };
}
