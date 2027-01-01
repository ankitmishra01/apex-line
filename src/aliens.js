// Alien spectators for the space circuits: one original species per world (theme.aliens), drawn the same
// way as the human crowd (crowd.js): one low-poly body per species in a single instanced mesh, with every
// bit of motion (bobbing, waving limbs, swaying necks and tentacles, hopping, hovering) done in the vertex
// shader from a time uniform and the race excitement. A second instanced mesh draws the glowing parts (eyes,
// spots, cores) and a third the glowing signs a few of them hold up. Not cast into the shadow pass.
//   dune-strider  red desert planet: tall, thin, long-necked dune dwellers in rust tones
//   frost-hob     ice moon: squat, plated, furry-looking beings with glowing blue spots
//   magma-kin     lava world: rock-skinned, with magma glowing through the cracks
//   drift-bell    crystal forest: translucent jellyfish-like floaters hovering over the stands
//   rock-skitter  asteroid: small many-eyed hopping critters clinging to rocks
//   mixed         orbital station: a mix of all five, as at a big galactic event
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const lodOf = () => ({ low: 2, medium: 1, high: 0 })[quality().level] ?? 1;

// ---- geometry: parts tagged with a rig (0 body, 1 left limb, 2 right limb, 3 head / neck, 4 tentacles and
// legs that sway, 5 a sign in the right hand), a tone (vertex colour multiplier: 1 main, < 1 darker parts)
// and a glow flag per face (magma cracks). Normals are smoothed on the indexed shape first (rounded bodies),
// then it is made non-indexed so per-face values are free.
function part(geo, rig, tone = 1, glowFaces = 0) {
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
  return g;
}
function merge(parts) {
  const names = ['position', 'normal', 'aRig', 'color', 'aCrack'];
  const out = new THREE.BufferGeometry();
  for (const nm of names) {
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
const eyes = (pts, r, ws = 6, hs = 4, rig = 3) => pts.map(([x, y, z]) => part(ball(r, x, y, z, 1, 1, 0.7, ws, hs), rig));   // rig 3: they move with the head

// Species: body parts, glow parts (eyes, spots, cores: HDR colour, so they bloom), the shoulder pivot (x, y),
// neck height, hover height, colours and size range. part(geometry, rig, tone, crackFaces).
const SPECIES = {
  // tall, thin, long-necked dune dwellers: digitigrade legs, a slender rising torso, a swaying neck and a long
  // wedge head with a sail-like crest and amber eyes
  'dune-strider': (L) => {
    const s = [7, 4, 4][L], b = [[9, 6], [6, 5], [5, 4]][L];
    const body = [
      ...[-1, 1].flatMap((sd) => [
        part(limb([sd * 0.11, 0.62, 0.02], [sd * 0.12, 0, 0.1], 0.07, 0.03, s), 0, 0.55),          // shin, angled back
        part(limb([sd * 0.11, 1.12, -0.04], [sd * 0.11, 0.62, 0.02], 0.09, 0.07, s), 0, 0.65),     // thigh
        part(ball(0.06, sd * 0.12, 0.03, 0.02, 1, 0.5, 1.8, s, 3), 0, 0.45),                        // long foot
      ]),
      part(ball(0.2, 0, 1.45, 0, 1, 2.0, 0.85, b[0], b[1]), 0, 1),                                // torso
      part(limb([0, 1.8, -0.02], [0, 2.45, -0.14], 0.075, 0.045, s), 3, 0.85),                     // neck
      part(ball(0.11, 0, 2.55, -0.24, 0.9, 0.85, 1.9, b[0], b[1]), 3, 1),                          // wedge head
      part(ball(0.13, 0, 2.66, -0.12, 0.25, 1.0, 1.2, s, 3), 3, 0.6),                              // crest sail
      ...[-1, 1].map((sd) => part(limb([sd * 0.17, 1.78, 0], [sd * 0.24, 1.08, -0.05], 0.045, 0.022, s), sd < 0 ? 1 : 2, 0.8)),
    ];
    const glow = eyes([[-0.075, 2.6, -0.36], [0.075, 2.6, -0.36]], 0.03);
    return { body, glow, sh: [0.17, 1.78], neck: 1.85, hover: 0, hand: [0.24, 1.0], colors: [0xd0683a, 0xb8552c, 0xe08a4e, 0xc46a40, 0xe8a060, 0xa84a28], glowCol: [3.0, 1.7, 0.35], scale: [0.8, 1.15] };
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
    ];
    const glow = [
      ...eyes([[-0.14, 0.8, -0.41], [0.14, 0.8, -0.41]], 0.065, [7, 5, 5][L], [5, 3, 3][L], 0),
      ...[[-0.34, 0.52, -0.3], [0.34, 0.48, -0.32], [0, 0.32, -0.42], [-0.2, 0.36, -0.4], [0.22, 0.3, -0.38], [-0.44, 0.7, 0.05], [0.44, 0.66, 0.08]].slice(0, [7, 5, 3][L])
        .map(([x, y, z]) => part(ball(0.04, x, y, z, 1, 1, 0.5, 5, 3), 0)),
    ];
    return { body, glow, sh: [0.42, 0.72], neck: 0.9, hover: 0, hand: [0.55, 0.36], colors: [0xdfe8f2, 0xb8c8dc, 0x9aa8c8, 0xc8bce0, 0x8fa0b0, 0xe8e0d0], glowCol: [0.45, 1.8, 3.4], scale: [0.75, 1.3] };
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
      ...[-1, 1].map((sd) => part(lumpy(0.11, sd * 0.53, 0.72, -0.05, 1, 1, 1, ws - 2, hs - 1, sd * 3), sd < 0 ? 1 : 2, 0.8, 1)),
    ];
    const glow = eyes([[-0.075, 1.66, -0.28], [0.075, 1.66, -0.28]], 0.032, 5, 3);
    return { body, glow, sh: [0.45, 1.33], neck: 1.5, hover: 0, hand: [0.53, 0.7], colors: [0x5a4c46, 0x6a5a50, 0x4a4040, 0x7a6252, 0x56504c], glowCol: [3.4, 1.2, 0.2], crack: [1.7, 0.32, 0.03], scale: [0.8, 1.25] };
  },
  // translucent jellyfish-like floaters: a bell with a glowing core, drifting tentacles, two longer arms
  'drift-bell': (L) => {
    const w = [12, 8, 6][L], tn = [6, 5, 4][L];
    const body = [part(new THREE.SphereGeometry(0.45, w, [5, 4, 3][L], 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 1.55, 0), 0, 1)];
    for (let k = 0; k < tn; k++) {
      const a = (k / tn) * Math.PI * 2, x = Math.cos(a) * 0.28, z = Math.sin(a) * 0.28;
      body.push(part(limb([x, 1.56, z], [x * 1.2, 0.5 + 0.15 * (k % 2), z * 1.2], 0.035, 0.012, 3), 4, 0.8));
    }
    body.push(part(limb([-0.3, 1.52, -0.1], [-0.42, 0.75, -0.15], 0.035, 0.015, 3), 1, 0.9), part(limb([0.3, 1.52, -0.1], [0.42, 0.75, -0.15], 0.035, 0.015, 3), 2, 0.9));
    const glow = [part(new THREE.IcosahedronGeometry(0.15, 0).scale(1, 0.8, 1).translate(0, 1.6, 0), 0), part(new THREE.OctahedronGeometry(0.035).translate(-0.1, 1.72, -0.36), 0), part(new THREE.OctahedronGeometry(0.035).translate(0.1, 1.72, -0.36), 0)];
    return { body, glow, sh: [0.3, 1.52], neck: 1.55, hover: 0.9, hand: [0.45, 0.7], colors: [0x9af0ff, 0xc8a0ff, 0xff9ad8, 0x7affd0, 0xa0c8ff], glowCol: [1.6, 2.4, 3.0], translucent: true, scale: [0.7, 1.3] };
  },
  // small many-eyed hopping critters: a rounded carapace, six bent legs (knee up), two feelers and a cluster of
  // glowing eyes of different sizes
  'rock-skitter': (L) => {
    const s = [5, 4, 3][L];
    const body = [part(ball(0.28, 0, 0.36, 0.02, 1, 0.72, 1.15, [9, 7, 6][L], [6, 5, 4][L]), 0, 1),
      part(ball(0.2, 0, 0.42, 0.2, 1, 0.6, 1, [7, 6, 5][L], [4, 3, 3][L]), 0, 0.75)];
    for (let k = 0; k < 6; k++) {
      const sd = k < 3 ? -1 : 1, f = (k % 3) - 1;
      const knee = [sd * 0.4, 0.42, f * 0.2], foot = [sd * 0.5, 0, f * 0.28];
      body.push(part(limb([sd * 0.2, 0.34, f * 0.14], knee, 0.035, 0.025, s), 4, 0.6), part(limb(knee, foot, 0.025, 0.012, s), 4, 0.55));
    }
    body.push(part(limb([-0.1, 0.5, -0.16], [-0.2, 0.84, -0.2], 0.02, 0.01, s), 1, 0.7), part(limb([0.1, 0.5, -0.16], [0.2, 0.84, -0.2], 0.02, 0.01, s), 2, 0.7));
    const pts = [[0, 0.46, -0.3, 0.055], [-0.12, 0.43, -0.27, 0.04], [0.12, 0.43, -0.27, 0.04], [-0.07, 0.35, -0.31, 0.03], [0.07, 0.35, -0.31, 0.03], [-0.19, 0.36, -0.22, 0.025], [0.19, 0.36, -0.22, 0.025]];
    const glow = pts.slice(0, [7, 5, 3][L]).map(([x, y, z, r]) => part(ball(r, x, y, z, 1, 1, 0.7, 5, 3), 0));
    return { body, glow, sh: [0.1, 0.5], neck: 0.5, hover: 0, hand: [0.2, 0.85], colors: [0x8a8a7a, 0x6a7a8a, 0x9a8a6a, 0xa07a5a, 0x7a6a8a], glowCol: [2.2, 3.0, 0.6], scale: [0.7, 1.4], jumpy: true };
  },
};
// the held sign: a small panel on a stick in the right hand (rig 5)
function signGeometry(hand) {
  const [hx, hy] = hand;
  const panel = new THREE.PlaneGeometry(0.62, 0.42).translate(hx + 0.05, hy + 0.55, -0.12);
  const n = panel.attributes.position.count;
  panel.setAttribute('aRig', new THREE.BufferAttribute(new Float32Array(n).fill(5), 1));
  panel.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  panel.setAttribute('aCrack', new THREE.BufferAttribute(new Float32Array(n), 1));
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

// Vertex animation shared by body, glow and sign meshes. Per instance: aInst = (phase, excite threshold, jumper).
const DECL = `uniform float uTime, uExcite; uniform vec4 uSp; uniform vec2 uHand;
  attribute float aRig, aCrack; attribute vec3 aInst; varying float vCrack, vPh; varying vec3 vLoc;
  vec2 rot2(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  float exOf(){ return smoothstep(aInst.y, aInst.y + 0.15, uExcite); }
  float armA(float side){
    float ph = aInst.x, ex = exOf();
    float waver = step(0.55, fract(ph * 1.7)) * (side > 0.0 ? 1.0 : 0.0);       // some wave one limb all the time
    float relax = 0.12 + 0.08 * sin(uTime * 1.3 + ph);
    float wave = 2.3 + 0.45 * sin(uTime * (3.5 + mod(ph, 2.0)) + ph * 2.0 + side);
    float up = 2.65 + 0.2 * sin(uTime * 6.0 + ph + side);
    return mix(mix(relax, wave, waver), up, ex) * side;
  }`;
const ANIM = `
  vec3 p = transformed;
  float ph = aInst.x, ex = exOf();
  if ((aRig > 0.5 && aRig < 2.5) || aRig > 4.5) {
    float side = aRig < 1.5 ? -1.0 : 1.0;
    vec2 piv = vec2(side * uSp.x, uSp.y);
    p.xy = piv + rot2(p.xy - piv, armA(side));
  }
  if (aRig > 2.5 && aRig < 3.5) p.x += sin(uTime * 1.4 + ph) * 0.12 * max(0.0, p.y - uSp.z) + sin(uTime * 7.0 + ph) * 0.03 * ex;
  if (aRig > 3.5 && aRig < 4.5) { float k = max(0.0, uSp.z - p.y); p.x += sin(uTime * 2.3 + ph + p.y * 4.0) * 0.1 * k; p.z += cos(uTime * 1.9 + ph + p.y * 3.0) * 0.08 * k; }
  float bob = abs(sin(uTime * (2.2 + 2.0 * ex) + ph)) * (0.03 + 0.1 * ex);
  float jump = aInst.z * max(0.0, sin(uTime * 4.5 + ph)) * (0.12 + 0.6 * ex);
  float hover = uSp.w * (0.75 + 0.25 * sin(uTime * 1.1 + ph)) + uSp.w * 0.3 * ex * max(0.0, sin(uTime * 3.0 + ph));
  p.y += bob + jump + hover;
  transformed = p;
  vCrack = aCrack; vPh = ph; vLoc = position;`;
function animate(mat, U, key, { normals = true, frag = null } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = DECL + '\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ANIM);
    if (normals) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      if ((aRig > 0.5 && aRig < 2.5) || aRig > 4.5) objectNormal.xy = rot2(objectNormal.xy, armA(aRig < 1.5 ? -1.0 : 1.0));`);
    sh.fragmentShader = 'varying float vCrack, vPh; varying vec3 vLoc; uniform float uTime; uniform vec3 uCrack;\n' + sh.fragmentShader;
    if (frag) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + frag);
  };
  mat.customProgramCacheKey = () => 'apex-alien-' + key;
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
    uCrack: { value: new THREE.Color(...(sp.crack || [0, 0, 0])) },
  };
  const bodyGeo = merge(sp.body), glowGeo = merge(sp.glow);
  const inst = new Float32Array(N * 3);
  const signers = [];
  spots.forEach((s, k) => {
    inst.set([Math.random() * 6.283, rnd(0.3, 0.85), (sp.jumpy ? Math.random() < 0.6 : Math.random() < 0.12) ? 1 : 0], k * 3);
    if (Math.random() < 0.12) signers.push(k);
  });
  const attach = (geo, list) => {
    const a = new Float32Array(Math.max(1, list.length) * 3);
    list.forEach((k, j) => a.set(inst.subarray(k * 3, k * 3 + 3), j * 3));
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(a, 3));
  };
  const all = spots.map((_, k) => k);
  attach(bodyGeo, all); attach(glowGeo, all);
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: sp.translucent ? 0.25 : 0.8,
    transparent: !!sp.translucent, opacity: sp.translucent ? 0.55 : 1, depthWrite: !sp.translucent, side: sp.translucent ? THREE.DoubleSide : THREE.FrontSide,
    emissive: sp.translucent ? 0x3a6a8a : 0x000000, emissiveIntensity: sp.translucent ? 0.6 : 0 });
  animate(bodyMat, U, name + '-body', { frag: sp.crack ? `
    // magma veins: thin lines where three wavy sheets of the rest-pose position cross zero together
    float vn = abs(sin(vLoc.x * 23.0 + sin(vLoc.y * 17.0) * 1.7) + sin(vLoc.y * 19.0 + sin(vLoc.z * 21.0) * 1.5) + sin(vLoc.z * 25.0 + vLoc.x * 9.0));
    float vein = 1.0 - smoothstep(0.0, 0.3, vn);
    totalEmissiveRadiance += uCrack * vCrack * vein * 1.8 * (0.75 + 0.25 * sin(uTime * 2.3 + vPh + vLoc.y * 4.0));` : null });
  const glowMat = animate(new THREE.MeshBasicMaterial({ color: new THREE.Color(...sp.glowCol) }), U, name + '-glow', { normals: false });
  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = n; m.castShadow = false; m.receiveShadow = !sp.translucent && mat === bodyMat; m.frustumCulled = false; return m; };
  const body = mk(bodyGeo, bodyMat, N), glow = mk(glowGeo, glowMat, N);
  if (sp.translucent) body.renderOrder = 3;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const mats = [];
  spots.forEach((s, k) => {
    q.setFromAxisAngle(up, s.yaw + rnd(-0.3, 0.3));
    const sz = rnd(sp.scale[0], sp.scale[1]) * (Math.random() < 0.12 ? 0.65 : 1);   // a few young ones
    m4.compose(pos.set(s.x, s.y + (s.lift || 0), s.z), q, sc.set(sz * rnd(0.9, 1.12), sz * rnd(0.9, 1.15), sz * rnd(0.9, 1.1)));
    body.setMatrixAt(k, m4); glow.setMatrixAt(k, m4); mats.push(m4.clone());
    body.setColorAt(k, col.setHex(pick(sp.colors)).offsetHSL(rnd(-0.02, 0.02), 0, rnd(-0.06, 0.06)));
  });
  scene.add(body, glow);
  const meshes = [body, glow];
  if (signers.length) {
    const sg = signGeometry(sp.hand);
    attach(sg, signers);
    const signMat = animate(new THREE.MeshBasicMaterial({ map: signTex(), color: new THREE.Color(1.8, 1.8, 1.8), side: THREE.DoubleSide }), U, name + '-sign', { normals: false });
    const signs = mk(sg, signMat, signers.length);
    const SIGN_COLS = [0x40e0ff, 0xff4ad0, 0xffd040, 0x60ff90, 0xff7a40];
    signers.forEach((k, j) => { signs.setMatrixAt(j, mats[k]); signs.setColorAt(j, col.setHex(pick(SIGN_COLS))); });
    scene.add(signs); meshes.push(signs);
  }
  let tris = 0;
  for (const m of meshes) tris += (m.geometry.attributes.position.count / 3) * m.count;
  return { meshes, count: N, tris };
}

// spots: [{x, y, z, yaw}] (crowd.js format, local -z faces the track). species: a key above or 'mixed'.
// opts.rocks: on the asteroid, put a small rock under every fan at ground level for it to cling to.
export function buildAliens(scene, spots, species, opts = {}) {
  const lvl = quality().level;
  const keep = lvl === 'low' ? 0.3 : lvl === 'medium' ? 0.7 : 1;
  spots = spots.filter(() => Math.random() < keep);
  const U = { uTime: { value: 0 }, uExcite: { value: 0.25 } };
  const groups = {};
  const kinds = Object.keys(SPECIES);
  for (const s of spots) {
    const k = species === 'mixed' ? kinds[Math.floor(Math.random() * kinds.length)] : SPECIES[species] ? species : 'rock-skitter';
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
  const built = Object.entries(groups).map(([k, list]) => buildSpecies(scene, k, list, { U })).filter(Boolean);
  let t = 0, ex = 0.25;
  return {
    count: spots.length,
    meshes: built.flatMap((b) => b.meshes).concat(rocks ? [rocks] : []),
    tris: built.reduce((a, b) => a + b.tris, 0),
    species: Object.keys(groups),
    update(dt, excite = 0.25) { t += dt; ex += (excite - ex) * Math.min(1, dt * 3); U.uTime.value = t; U.uExcite.value = ex; },
    setRain() {},
  };
}
