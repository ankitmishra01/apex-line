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
// and a glow flag per face (magma cracks). Non-indexed, so flat-shaded and per-face values are free.
function part(geo, rig, tone = 1, glowFaces = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.computeVertexNormals();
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
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(A.x, A.y, A.z);
  return g;
}
const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1, ws = 8, hs = 6) => new THREE.SphereGeometry(r, ws, hs).scale(sx, sy, sz).translate(x, y, z);

// Species: body parts, glow parts, the shoulder pivot (x, y), neck height, hover, colours.
const SPECIES = {
  'dune-strider': (L) => {
    const s = [7, 5, 4][L], b = [[10, 7], [7, 5], [5, 4]][L];
    const body = [
      part(limb([-0.11, 0, 0.02], [-0.09, 1.15, 0], 0.045, 0.06, s), 0, 0.55), part(limb([0.11, 0, 0.02], [0.09, 1.15, 0], 0.045, 0.06, s), 0, 0.55),
      part(limb([0, 1.0, 0.02], [0, 1.92, 0], 0.2, 0.13, s), 0, 1),
      part(new THREE.ConeGeometry(0.09, 0.5, 4).rotateX(0.25).translate(0, 2.0, 0.12), 0, 0.6),   // back crest
      part(limb([0, 1.82, 0], [0, 2.5, -0.16], 0.055, 0.04, s), 3, 0.8),
      part(ball(0.1, 0, 2.58, -0.26, 1.0, 0.95, 2.1, b[0], b[1]), 3, 1),
      part(new THREE.ConeGeometry(0.05, 0.3, 4).rotateX(-0.9).translate(0, 2.7, -0.12), 3, 0.5),
      part(limb([-0.16, 1.82, 0], [-0.21, 1.0, -0.04], 0.035, 0.03, s), 1, 0.8), part(limb([0.16, 1.82, 0], [0.21, 1.0, -0.04], 0.035, 0.03, s), 2, 0.8),
    ];
    const glow = [part(ball(0.028, -0.07, 2.62, -0.44, 1, 1, 1, 6, 4), 3), part(ball(0.028, 0.07, 2.62, -0.44, 1, 1, 1, 6, 4), 3)];
    return { body, glow, sh: [0.16, 1.82], neck: 1.85, hover: 0, hand: [0.22, 0.95], colors: [0xd0683a, 0xb8552c, 0xe08a4e, 0xc46a40, 0xe8a060, 0xa84a28], glowCol: [2.4, 1.5, 0.4], scale: [0.92, 1.08] };
  },
  'frost-hob': (L) => {
    const s = [7, 5, 4][L];
    const body = [
      part(new THREE.IcosahedronGeometry(0.5, L < 1 ? 1 : 0).scale(1, 0.85, 0.9).translate(0, 0.58, 0), 0, 1),
      part(limb([-0.18, 0, 0], [-0.18, 0.22, 0], 0.1, 0.1, s), 0, 0.6), part(limb([0.18, 0, 0], [0.18, 0.22, 0], 0.1, 0.1, s), 0, 0.6),
      part(new THREE.ConeGeometry(0.08, 0.28, 5).rotateZ(0.4).translate(-0.24, 1.05, 0), 3, 0.7), part(new THREE.ConeGeometry(0.08, 0.28, 5).rotateZ(-0.4).translate(0.24, 1.05, 0), 3, 0.7),
      part(limb([-0.4, 0.72, 0], [-0.52, 0.36, -0.06], 0.08, 0.07, s), 1, 0.85), part(limb([0.4, 0.72, 0], [0.52, 0.36, -0.06], 0.08, 0.07, s), 2, 0.85),
    ];
    const glow = [
      part(ball(0.04, -0.12, 0.78, -0.44, 1, 1, 0.6, 6, 4), 0), part(ball(0.04, 0.12, 0.78, -0.44, 1, 1, 0.6, 6, 4), 0),
      ...[[-0.35, 0.55, -0.28], [0.35, 0.5, -0.3], [0, 0.95, -0.2], [-0.2, 0.36, -0.4], [0.22, 0.32, -0.38], [-0.42, 0.75, 0.05], [0.42, 0.7, 0.08]].slice(0, [7, 5, 3][L])
        .map(([x, y, z]) => part(ball(0.045, x, y, z, 1, 1, 0.5, 5, 3), 0)),
    ];
    return { body, glow, sh: [0.4, 0.72], neck: 0.9, hover: 0, hand: [0.55, 0.32], colors: [0xdfe8f2, 0xb8c8dc, 0x9aa8c8, 0xc8bce0, 0x8fa0b0, 0xe8e0d0], glowCol: [0.4, 1.6, 3.2], scale: [0.95, 1.15] };
  },
  'magma-kin': (L) => {
    const body = [
      part(new THREE.DodecahedronGeometry(0.45, L < 2 ? 1 : 0).scale(1, 1.25, 0.8).translate(0, 1.0, 0), 0, 1, 0.13),
      part(new THREE.DodecahedronGeometry(0.22, 0).translate(0, 1.72, -0.02), 3, 0.9, 0.12),
      part(new THREE.BoxGeometry(0.22, 0.56, 0.22).translate(-0.17, 0.28, 0), 0, 0.7, 0.12), part(new THREE.BoxGeometry(0.22, 0.56, 0.22).translate(0.17, 0.28, 0), 0, 0.7, 0.12),
      part(new THREE.BoxGeometry(0.17, 0.68, 0.17).translate(-0.47, 1.02, 0), 1, 0.8, 0.15), part(new THREE.BoxGeometry(0.17, 0.68, 0.17).translate(0.47, 1.02, 0), 2, 0.8, 0.15),
    ];
    const glow = [part(new THREE.BoxGeometry(0.07, 0.035, 0.03).translate(-0.08, 1.75, -0.2), 3), part(new THREE.BoxGeometry(0.07, 0.035, 0.03).translate(0.08, 1.75, -0.2), 3)];
    return { body, glow, sh: [0.45, 1.36], neck: 1.55, hover: 0, hand: [0.5, 0.7], colors: [0x5a4c46, 0x6a5a50, 0x4a4040, 0x7a6252, 0x56504c], glowCol: [3.2, 1.1, 0.2], crack: [1.7, 0.32, 0.03], scale: [0.95, 1.12] };
  },
  'drift-bell': (L) => {
    const w = [12, 8, 6][L], tn = [6, 5, 4][L];
    const body = [part(new THREE.SphereGeometry(0.45, w, [5, 4, 3][L], 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 1.55, 0), 0, 1)];
    for (let k = 0; k < tn; k++) {
      const a = (k / tn) * Math.PI * 2, x = Math.cos(a) * 0.28, z = Math.sin(a) * 0.28;
      body.push(part(limb([x, 1.56, z], [x * 1.2, 0.5 + 0.15 * (k % 2), z * 1.2], 0.035, 0.012, 3), 4, 0.8));
    }
    body.push(part(limb([-0.3, 1.52, -0.1], [-0.42, 0.75, -0.15], 0.035, 0.015, 3), 1, 0.9), part(limb([0.3, 1.52, -0.1], [0.42, 0.75, -0.15], 0.035, 0.015, 3), 2, 0.9));
    const glow = [part(new THREE.IcosahedronGeometry(0.15, 0).scale(1, 0.8, 1).translate(0, 1.6, 0), 0), part(new THREE.OctahedronGeometry(0.035).translate(-0.1, 1.72, -0.36), 0), part(new THREE.OctahedronGeometry(0.035).translate(0.1, 1.72, -0.36), 0)];
    return { body, glow, sh: [0.3, 1.52], neck: 1.55, hover: 0.9, hand: [0.45, 0.7], colors: [0x9af0ff, 0xc8a0ff, 0xff9ad8, 0x7affd0, 0xa0c8ff], glowCol: [1.6, 2.4, 3.0], translucent: true, scale: [0.85, 1.2] };
  },
  'rock-skitter': (L) => {
    const body = [part(ball(0.28, 0, 0.34, 0, 1, 0.78, 1.1, [9, 6, 5][L], [6, 4, 3][L]), 0, 1)];
    for (let k = 0; k < 6; k++) {
      const sd = k < 3 ? -1 : 1, f = (k % 3) - 1;
      body.push(part(limb([sd * 0.18, 0.3, f * 0.15], [sd * 0.4, 0, f * 0.24], 0.025, 0.018, 4), 4, 0.6));
    }
    body.push(part(limb([-0.12, 0.5, -0.1], [-0.2, 0.82, -0.12], 0.02, 0.012, 4), 1, 0.7), part(limb([0.12, 0.5, -0.1], [0.2, 0.82, -0.12], 0.02, 0.012, 4), 2, 0.7));
    const eyes = [[-0.13, 0.42, -0.25], [0, 0.46, -0.28], [0.13, 0.42, -0.25], [-0.07, 0.33, -0.3], [0.07, 0.33, -0.3], [-0.2, 0.33, -0.2], [0.2, 0.33, -0.2]];
    const glow = eyes.slice(0, [7, 5, 3][L]).map(([x, y, z], k) => part(ball(k === 1 ? 0.05 : 0.035, x, y, z, 1, 1, 1, 5, 3), 0));
    return { body, glow, sh: [0.12, 0.5], neck: 0.5, hover: 0, hand: [0.2, 0.85], colors: [0x8a8a7a, 0x6a7a8a, 0x9a8a6a, 0xa07a5a, 0x7a6a8a], glowCol: [2.2, 3.0, 0.6], scale: [0.9, 1.25], jumpy: true };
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
  attribute float aRig, aCrack; attribute vec3 aInst; varying float vCrack, vPh;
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
  vCrack = aCrack; vPh = ph;`;
function animate(mat, U, key, { normals = true, frag = null } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = DECL + '\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ANIM);
    if (normals) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      if ((aRig > 0.5 && aRig < 2.5) || aRig > 4.5) objectNormal.xy = rot2(objectNormal.xy, armA(aRig < 1.5 ? -1.0 : 1.0));`);
    sh.fragmentShader = 'varying float vCrack, vPh; uniform float uTime; uniform vec3 uCrack;\n' + sh.fragmentShader;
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
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: sp.translucent ? 0.25 : 0.8, flatShading: true,
    transparent: !!sp.translucent, opacity: sp.translucent ? 0.55 : 1, depthWrite: !sp.translucent, side: sp.translucent ? THREE.DoubleSide : THREE.FrontSide,
    emissive: sp.translucent ? 0x3a6a8a : 0x000000, emissiveIntensity: sp.translucent ? 0.6 : 0 });
  animate(bodyMat, U, name + '-body', { frag: sp.crack ? 'totalEmissiveRadiance += uCrack * vCrack * (0.75 + 0.25 * sin(uTime * 2.3 + vPh + vCrack * 9.0));' : null });
  const glowMat = animate(new THREE.MeshBasicMaterial({ color: new THREE.Color(...sp.glowCol) }), U, name + '-glow', { normals: false });
  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = n; m.castShadow = false; m.receiveShadow = !sp.translucent && mat === bodyMat; m.frustumCulled = false; return m; };
  const body = mk(bodyGeo, bodyMat, N), glow = mk(glowGeo, glowMat, N);
  if (sp.translucent) body.renderOrder = 3;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const mats = [];
  spots.forEach((s, k) => {
    q.setFromAxisAngle(up, s.yaw + rnd(-0.3, 0.3));
    const sz = rnd(sp.scale[0], sp.scale[1]);
    m4.compose(pos.set(s.x, s.y + (s.lift || 0), s.z), q, sc.set(sz, sz, sz));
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
