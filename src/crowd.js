// Spectators: instanced low-poly people with faces who stand or sit, wave, cheer with both arms up when the
// race gets exciting, fly flags, open umbrellas and pull on ponchos in the rain, and hold up phones at night.
// One merged body mesh draws every fan (legs, tapered torso, neck, two arms with hands, jacket / hoodie / scarf
// variants), with pose, clothing colours and rain response in the vertex shader (one time uniform), so
// thousands of fans cost a handful of draw calls. people.js reuses the same body for marshals and crews.
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';
import { SKY_SHARED } from './sky.js';
import { buildGlows } from './terrain.js';

const SKIN = [0xf1c7a5, 0xe0ac85, 0xc68863, 0x9a6440, 0x6e4529, 0xf5d6bc];
const SHIRTS = [0xe8463c, 0xf2c230, 0x2f7de1, 0xf4f4f4, 0x33b36b, 0xff7a1a, 0x9b59d0, 0x1d3f9a, 0x0fb5a6, 0xd6336c, 0x8bc926, 0x222222];
const FLAG_COLS = [0xff6a13, 0x0fb5a6, 0x1d3f9a, 0xd6336c, 0x8bc926, 0x6b3fd1, 0xe8463c, 0xf2c230, 0x2f7de1, 0x33b36b];
const PANTS = [0x2f4a7a, 0x3b5b8c, 0x22324f, 0x1e1e22, 0x9a8a62, 0x5d6168, 0xc2b28f, 0x3a3a40];
const JACKETS = [0x1e2a3a, 0x7a1f1f, 0x2d4a2d, 0x3a3a40, 0xc9a227, 0x1d3f9a, 0xb5541c, 0x4a2f5a];
const UMBRELLA = [0x1d3f9a, 0xe8463c, 0xf2c230, 0x222222, 0x33b36b, 0xf4f4f4, 0x9b59d0, 0x0fb5a6, 0xff7a1a];

// Flag designs drawn in white and grey so each fan's colour tints them into two tones.
function flagTex(kind) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 40;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 40);
  g.fillStyle = '#5a5a5a';
  if (kind === 0) { g.fillRect(21, 0, 22, 40); }                               // vertical tricolour
  else if (kind === 1) { g.fillRect(0, 13, 64, 14); }                          // horizontal band
  else if (kind === 2) { g.beginPath(); g.moveTo(0, 40); g.lineTo(64, 0); g.lineTo(64, 40); g.fill(); } // diagonal
  else { for (let x = 0; x < 8; x++) for (let y = 0; y < 5; y++) if ((x + y) % 2) g.fillRect(x * 8, y * 8, 8, 8); } // chequered
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Face textures wrapped round the head sphere: the face sits at u = 0.75 (local -z, toward the track).
// Skin areas are white so each fan's skin tone tints them; hair, eyes, brows and mouths stay dark.
const HAIR = ['#20160f', '#3b2616', '#111111', '#6d6a66'];
export function faceTex(style) {
  if (typeof document === 'undefined') return null;
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  const fx = 192;                                  // face centre
  const hair = HAIR[style % HAIR.length];
  // hair: a cap over the crown, deeper at the back of the head
  g.fillStyle = hair;
  if (style !== 2) {
    g.fillRect(0, 0, W, 34);
    g.beginPath(); g.ellipse(64, 34, 92, style === 1 ? 62 : 26, 0, 0, Math.PI * 2); g.fill();   // back of the head
    if (style === 1) { g.fillRect(fx - 44, 30, 12, 54); g.fillRect(fx + 32, 30, 12, 54); }       // long hair framing the face
    g.beginPath(); g.ellipse(fx, 34, 40, 10, 0, 0, Math.PI); g.fill();                         // fringe line
  } else {
    g.fillStyle = 'rgba(30,20,12,.55)'; g.fillRect(0, 0, W, 26);                              // close crop
    g.fillStyle = hair; g.beginPath(); g.ellipse(fx, 86, 26, 18, 0, 0, Math.PI); g.fill();       // beard
    g.fillRect(fx - 26, 78, 52, 9);
  }
  // ears
  g.fillStyle = 'rgba(200,120,100,.35)'; for (const ex of [fx - 64, 0, W]) { g.beginPath(); g.ellipse(ex, 62, 6, 10, 0, 0, 7); g.fill(); }
  // cheeks
  g.fillStyle = 'rgba(220,90,90,.18)';
  g.beginPath(); g.arc(fx - 22, 70, 7, 0, 7); g.arc(fx + 22, 70, 7, 0, 7); g.fill();
  // brows
  g.strokeStyle = '#1a120c'; g.lineWidth = 3.5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(fx - 22, 47); g.lineTo(fx - 8, 45); g.moveTo(fx + 8, 45); g.lineTo(fx + 22, 47); g.stroke();
  if (style === 3) {                               // sunglasses
    g.fillStyle = '#0c0d10';
    g.beginPath(); g.ellipse(fx - 14, 56, 11, 7, 0, 0, 7); g.ellipse(fx + 14, 56, 11, 7, 0, 0, 7); g.fill();
    g.fillRect(fx - 4, 53, 8, 3); g.fillRect(fx - 40, 53, 16, 3); g.fillRect(fx + 24, 53, 16, 3);
  } else {
    g.fillStyle = '#ffffff';
    g.beginPath(); g.ellipse(fx - 14, 56, 7, 5, 0, 0, 7); g.ellipse(fx + 14, 56, 7, 5, 0, 0, 7); g.fill();
    g.fillStyle = '#17110c';
    g.beginPath(); g.arc(fx - 14, 56, 3.4, 0, 7); g.arc(fx + 14, 56, 3.4, 0, 7); g.fill();
  }
  // nose shadow
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(fx + 2, 68, 4, 6, 0, 0, 7); g.fill();
  // mouth: cheering (open) or grinning
  g.fillStyle = '#5a1414';
  if (style === 0 || style === 1) { g.beginPath(); g.ellipse(fx, 80, 9, 7, 0, 0, 7); g.fill(); g.fillStyle = '#c0392b'; g.beginPath(); g.ellipse(fx, 84, 6, 3, 0, 0, 7); g.fill(); }
  else { g.beginPath(); g.ellipse(fx, 78, 12, 6, 0, 0, Math.PI); g.fill(); g.fillStyle = '#f2eee8'; g.fillRect(fx - 9, 78, 18, 2.5); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// The hop every fan shares (body, head, hat, flag, umbrella all use it, so they move together). Divided by
// the instance's height scale so children and tall fans hop the same distance.
const HOP = `
  float ph = aPhase;
  float rate = 5.0 + mod(ph * 7.0, 3.0);
  float hop = max(0.0, sin(uTime * rate + ph)) * (0.04 + 0.32 * uExcite) * step(0.35, fract(ph * 3.1) + uExcite);
  hop /= max(0.2, length(vec3(instanceMatrix[1].xyz)));`;

// Patch a standard material: shared time/excite/rain uniforms, an aPhase attribute and the hop, plus
// optional extra declarations, code before the normal transform (pre) and after begin_vertex (body).
let keySeq = 0;
function animated(mat, uniforms, body = '', { decl = '', pre = '', frag = null } = {}) {
  const key = 'apex-crowd-' + (keySeq++);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uExcite = uniforms.uExcite; sh.uniforms.uRain = uniforms.uRain;
    sh.vertexShader = 'uniform float uTime; uniform float uExcite; uniform float uRain;\nattribute float aPhase;\n' + decl + '\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + HOP + '\n' + pre)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
       ${body}
       transformed.y += hop;`);
    if (frag) { sh.fragmentShader = frag.decl + '\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + frag.body); }
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// ---------------- the person ----------------
// Local frame: feet at y = 0, facing -z (toward the track), x to the fan's left/right. Each vertex carries
// aV = (part, rig, variant):
//   part 0 shirt, 1 trousers, 2 skin, 3 accessory (scarf), 4 shoes, 5 forearm (sleeve or skin), 6 inner shirt,
//        7 darker shirt (pocket), 8 shin (trousers, or skin under shorts)
//   rig  0 body, 1 left arm, 2 right arm, 3 thigh, 4 shin + shoe
//   variant 0 always; 1 jacket, 2 hoodie, 4 scarf (bits of the fan's mask)
export const SHOULDER = { x: 0.215, y: 1.43, arm: 0.6 };
function tag(geo, part, rig, variant) {
  geo.deleteAttribute('uv');
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([part, rig, variant], i * 3);
  geo.setAttribute('aV', new THREE.BufferAttribute(a, 3));
  return geo;
}
function mergeTagged(geos) {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), av = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3); av.set(g.attributes.aV.array, ov * 3);
    for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + ov;
    ov += g.attributes.position.count; oi += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('aV', new THREE.BufferAttribute(av, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
// Level of detail by graphics level: 0 full (high), 1 mid (medium), 2 low. All three share the same rig
// tags, so the body shader animates them the same way.
export const crowdLod = () => ({ low: 2, medium: 1, high: 0 })[quality().level] ?? 1;
// Low: box-ish torso, 4-sided limbs, no hands, shoes or clothing extras (~110 tris).
function personGeometryLow() {
  const P = [];
  const cyl = (r0, r1, h) => new THREE.CylinderGeometry(r0, r1, h, 4, 1, true).rotateY(Math.PI / 4);
  for (const sx of [-1, 1]) {
    const rigArm = sx < 0 ? 1 : 2;
    P.push(tag(cyl(0.06, 0.05, 0.5).translate(sx * 0.1, 0.26, -0.01), 8, 4, 0));                               // shin + foot
    P.push(tag(cyl(0.085, 0.065, 0.44).translate(sx * 0.1, 0.71, 0), 1, 3, 0));                                // thigh
    P.push(tag(cyl(0.055, 0.047, 0.31).translate(sx * SHOULDER.x, SHOULDER.y - 0.15, 0), 0, rigArm, 0));      // upper arm
    P.push(tag(cyl(0.046, 0.04, 0.33).translate(sx * SHOULDER.x, SHOULDER.y - 0.46, 0), 5, rigArm, 0));       // forearm + hand
  }
  P.push(tag(new THREE.BoxGeometry(0.33, 0.17, 0.2).translate(0, 0.95, 0), 1, 0, 0));                           // hips
  const prof = [[0.001, 0.94], [0.15, 0.96], [0.175, 1.3], [0.2, 1.43], [0.06, 1.53]].map(([x, y]) => new THREE.Vector2(x, y));
  const torso = new THREE.LatheGeometry(prof, 4, Math.PI / 4); torso.scale(1, 1, 0.75); torso.computeVertexNormals();
  P.push(tag(torso, 0, 0, 0));
  P.push(tag(cyl(0.05, 0.055, 0.13).translate(0, 1.56, 0), 2, 0, 0));                                          // neck
  return mergeTagged(P);
}
export function personGeometry(lod = crowdLod()) {
  if (lod >= 2) return personGeometryLow();
  const mid = lod === 1;
  const P = [];
  const cyl = (r0, r1, h, seg = 6, open = true) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
  for (const sx of [-1, 1]) {
    const rigArm = sx < 0 ? 1 : 2;
    if (!mid) P.push(tag(new THREE.BoxGeometry(0.1, 0.075, 0.25).translate(sx * 0.1, 0.038, -0.04), 4, 4, 0));    // shoe
    if (mid) {
      P.push(tag(cyl(0.058, 0.05, 0.5, 4).translate(sx * 0.1, 0.26, -0.01), 8, 4, 0));
      P.push(tag(cyl(0.085, 0.062, 0.44, 4).translate(sx * 0.1, 0.71, 0), 1, 3, 0));
      P.push(tag(cyl(0.052, 0.046, 0.31, 4).translate(sx * SHOULDER.x, SHOULDER.y - 0.15, 0), 0, rigArm, 0));
      P.push(tag(cyl(0.045, 0.036, 0.33, 4).translate(sx * SHOULDER.x, SHOULDER.y - 0.46, 0), 5, rigArm, 0));
    }
    if (!mid) P.push(tag(cyl(0.058, 0.048, 0.44, 5).translate(sx * 0.1, 0.29, 0), 8, 4, 0));                                 // shin
    if (!mid) P.push(tag(cyl(0.085, 0.062, 0.44, 5).translate(sx * 0.1, 0.71, 0), 1, 3, 0));                                // thigh
    if (!mid) P.push(tag(cyl(0.052, 0.046, 0.31, 5).translate(sx * SHOULDER.x, SHOULDER.y - 0.15, 0), 0, rigArm, 0));   // upper arm (sleeve)
    if (!mid) P.push(tag(cyl(0.045, 0.036, 0.27, 5).translate(sx * SHOULDER.x, SHOULDER.y - 0.43, 0), 5, rigArm, 0));   // forearm
    if (mid) continue;
    P.push(tag(new THREE.SphereGeometry(0.046, 5, 3).scale(0.75, 1.25, 0.55).translate(sx * SHOULDER.x, SHOULDER.y - 0.6, 0), 2, rigArm, 0)); // hand
    P.push(tag(new THREE.SphereGeometry(0.06, 5, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(sx * (SHOULDER.x - 0.01), SHOULDER.y - 0.02, 0), 0, 0, 0)); // shoulder cap
  }
  P.push(tag(new THREE.BoxGeometry(0.33, 0.17, 0.2).translate(0, 0.95, 0), 1, 0, 0));                           // hips
  // torso: waist, chest and sloping shoulders, flattened front-to-back
  const prof = [[0.001, 0.94], [0.15, 0.96], [0.145, 1.06], [0.165, 1.22], [0.19, 1.36], [0.19, 1.43], [0.12, 1.5], [0.05, 1.53]].map(([x, y]) => new THREE.Vector2(x, y));
  const torso = new THREE.LatheGeometry(mid ? prof.filter((_, i) => i !== 1 && i !== 5) : prof, mid ? 5 : 8); torso.scale(1, 1, 0.6); torso.computeVertexNormals();
  P.push(tag(torso, 0, 0, 0));
  P.push(tag(cyl(0.048, 0.054, 0.13, mid ? 4 : 6).translate(0, 1.56, 0), 2, 0, 0));                                          // neck
  // jacket: open front showing the shirt underneath, and a collar
  P.push(tag(new THREE.BoxGeometry(0.085, 0.44, 0.02).translate(0, 1.18, -0.108), 6, 0, 1));
  if (!mid) P.push(tag(new THREE.TorusGeometry(0.085, 0.022, 3, 8).rotateX(Math.PI / 2).scale(1.15, 1, 0.9).translate(0, 1.5, 0.005), 0, 0, 1));
  // hoodie: hood bunched at the back of the neck, a front pocket
  P.push(tag(new THREE.SphereGeometry(0.12, mid ? 5 : 6, mid ? 2 : 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.05, 0.75, 0.85).translate(0, 1.47, 0.09), 0, 0, 2));
  if (!mid) P.push(tag(new THREE.BoxGeometry(0.22, 0.1, 0.02).translate(0, 1.04, -0.098), 7, 0, 2));
  // scarf round the neck with two tails hanging down the front
  if (!mid) P.push(tag(new THREE.TorusGeometry(0.075, 0.032, 4, 8).rotateX(Math.PI / 2).translate(0, 1.51, 0), 3, 0, 4));
  P.push(tag(new THREE.BoxGeometry(0.065, 0.32, 0.025).translate(-0.04, 1.33, -0.118), 3, 0, 4));
  P.push(tag(new THREE.BoxGeometry(0.065, 0.26, 0.025).translate(0.045, 1.36, -0.122), 3, 0, 4));
  return mergeTagged(P);
}

// Body shader. Per-instance attributes:
//   aStyle = (pose, waveSide (-1 left / 1 right arm active), seated (0/1), flags: 1 long sleeves, 2 shorts)
//   aMisc  = (umbrella threshold, poncho threshold, variant mask, excite threshold)  thresholds > 1 = never
//   aShirt, aPants, aSkin, aAcc colours; aArm = (left, right) arm angles for pose 4 (driven from JS)
// Poses: 0 relaxed (both arms up when excited), 1 waving one arm, 2 holding a flag up, 3 child on shoulders,
//        4 arms set from aArm (marshals), 5 holding a camera with a long lens up to the eye.
export function personMaterial(uniforms) {
  const decl = `attribute vec3 aV; attribute vec4 aStyle, aMisc; attribute vec3 aShirt, aPants, aSkin, aAcc; attribute vec2 aArm;
    varying vec3 vPartCol;
    vec2 rot2(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }`;
  const pre = `
    float part = aV.x, rig = aV.y, vv = aV.z;
    float en = vv < 0.5 ? 1.0 : mod(floor(aMisc.z / vv + 0.01), 2.0);
    float pon = step(aMisc.y, uRain);
    float umb = smoothstep(aMisc.x, aMisc.x + 0.06, uRain);
    float longS = mod(aStyle.w, 2.0), shorts = mod(floor(aStyle.w / 2.0 + 0.01), 2.0);
    float seat = aStyle.z;
    // arm angles: az raises the arm out to the side (0 hanging, ~2.8 straight up), ax swings it forward
    float armS = rig > 0.5 && rig < 2.5 ? (rig < 1.5 ? -1.0 : 1.0) : 0.0;
    float az = 0.0, ax = 0.0;
    if (armS != 0.0) {
      float pose = aStyle.x;
      float act = step(0.0, armS * aStyle.y);
      float ex = smoothstep(aMisc.w, aMisc.w + 0.15, uExcite);
      float relax = 0.1 + 0.04 * sin(uTime * 1.3 + ph);
      float wave = 2.45 + sin(uTime * (3.0 + mod(ph, 2.0)) + ph * 2.0) * (0.4 + 0.45 * uExcite);
      float up = 2.72 + 0.14 * sin(uTime * 6.0 + ph + armS);
      az = mix(relax, up, ex);
      if (pose > 0.5 && pose < 1.5) az = mix(mix(relax, wave, act), up, ex);
      else if (pose > 1.5 && pose < 2.5) az = mix(az, 2.4, act);
      else if (pose > 2.5 && pose < 3.5) az = 2.5 + sin(uTime * 4.0 + ph + armS * 1.3) * 0.35;
      else if (pose > 3.5 && pose < 4.5) az = armS < 0.0 ? aArm.x : aArm.y;
      else if (pose > 4.5) { az = -0.32; ax = 1.62; }
      // an open umbrella is held in the active hand, in front of the chest
      az = mix(az, 0.25, umb * act); ax = mix(ax, 0.7, umb * act);
      if (pose > 4.5 || (pose > 3.5 && pose < 4.5)) { /* camera and marshals keep their pose */ }
      objectNormal.xy = rot2(objectNormal.xy, az * armS);
      objectNormal.yz = rot2(objectNormal.yz, ax);
    }
    float thigh = seat * step(2.5, rig) * step(rig, 3.5);
    if (thigh > 0.5) objectNormal.yz = rot2(objectNormal.yz, 1.5708);
    // colours (a poncho covers the shirt, sleeves and thighs)
    vec3 pc = fract(ph * 3.7) < 0.35 ? vec3(0.95, 0.78, 0.12) : fract(ph * 3.7) < 0.6 ? vec3(0.82, 0.86, 0.9) : fract(ph * 3.7) < 0.8 ? vec3(0.8, 0.12, 0.1) : vec3(0.12, 0.3, 0.75);
    vec3 shirt = mix(aShirt, pc, pon);
    vec3 col = shirt;
    if (part > 0.5 && part < 1.5) col = mix(aPants, pc, pon * step(2.5, rig));
    else if (part > 1.5 && part < 2.5) col = aSkin;
    else if (part > 2.5 && part < 3.5) col = aAcc;
    else if (part > 3.5 && part < 4.5) col = vec3(0.09, 0.09, 0.1);
    else if (part > 4.5 && part < 5.5) col = mix(aSkin, shirt, max(longS, pon));
    else if (part > 5.5 && part < 6.5) col = mix(aAcc, pc, pon);
    else if (part > 6.5 && part < 7.5) col = shirt * 0.78;
    else if (part > 7.5) col = mix(aPants, aSkin, shorts);
    vPartCol = col;`;
  const body = `
    if (en < 0.5) transformed = vec3(0.0, 1.2, 0.0);
    if (thigh > 0.5) { vec2 p = vec2(transformed.y - 0.92, transformed.z); transformed.y = 0.92 - p.y; transformed.z = -p.x; }
    if (seat > 0.5 && rig > 3.5) { transformed.y += 0.44; transformed.z -= 0.44; }
    if (armS != 0.0) {
      vec3 piv = vec3(${SHOULDER.x.toFixed(3)} * armS, ${SHOULDER.y.toFixed(3)}, 0.0);
      vec3 p = transformed - piv;
      p.xy = rot2(p.xy, az * armS);
      p.yz = rot2(p.yz, ax);
      transformed = p + piv;
    }
    if (pon > 0.5 && (part < 0.5 || (part > 6.5 && part < 7.5)) && rig < 0.5) transformed.xz *= 1.12;
    transformed.y -= 0.44 * seat;`;
  const frag = { decl: 'varying vec3 vPartCol;', body: 'diffuseColor.rgb *= vPartCol;' };
  return animated(new THREE.MeshStandardMaterial({ roughness: 0.85 }), uniforms, body, { decl, pre, frag });
}

// Head sphere (centre at the origin; place it at the top of the neck) and a set of hats in one geometry:
// aHat (per vertex) 1 cap, 2 beanie, 3 sun hat, 4 helmet; only the instance's own type is drawn.
export const HEAD_R = 0.115;
export function headGeometry(lod = crowdLod()) { const g = new THREE.SphereGeometry(HEAD_R, [12, 8, 6][lod], [9, 5, 4][lod]); g.scale(0.9, 1.08, 0.97); return g; }
export function hatGeometry(lod = crowdLod(), only = 0) {
  const parts = [];
  const S = (n) => Math.max(4, Math.round(n * [1, 0.67, 0.4][lod])), V = (n) => Math.max(2, Math.round(n * [1, 0.67, 0.4][lod]));
  const add = (g, type) => { if (only && type !== only) return; g.deleteAttribute('uv'); const n = g.attributes.position.count; g.setAttribute('aHat', new THREE.BufferAttribute(new Float32Array(n).fill(type), 1)); parts.push(g); };
  const r = HEAD_R;
  add(new THREE.SphereGeometry(r * 1.07, S(12), V(5), 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.92, 1.08, 0.99).translate(0, 0.006, 0), 1);
  add(new THREE.BoxGeometry(0.15, 0.012, 0.11).translate(0, r * 0.55, -r * 1.02), 1);                                    // cap brim
  add(new THREE.SphereGeometry(r * 1.09, S(12), V(6), 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.93, 1.25, 1.0).translate(0, r * 0.12, 0), 2);  // beanie
  if (lod < 2) add(new THREE.SphereGeometry(0.03, S(6), V(4)).translate(0, r * 1.5, 0), 2);                                                 // pom-pom
  add(new THREE.CylinderGeometry(r * 0.95, r * 1.0, r * 0.55, S(12), 1, false).translate(0, r * 0.82, 0), 3);              // sun hat crown
  add(new THREE.CylinderGeometry(r * 2.0, r * 2.05, 0.012, S(14), 1, false).translate(0, r * 0.55, 0), 3);                 // sun hat brim
  add(new THREE.SphereGeometry(r * 1.32, S(12), V(8), 0, Math.PI * 2, 0, Math.PI * 0.62).scale(0.95, 1.05, 1.05).translate(0, r * 0.05, 0.01), 4); // helmet
  let nv = 0, ni = 0;
  for (const g of parts) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ht = new Float32Array(nv), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3); ht.set(g.attributes.aHat.array, ov);
    for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + ov;
    ov += g.attributes.position.count; oi += g.index.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('aHat', new THREE.BufferAttribute(ht, 1));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
export function hatMaterial(uniforms) {
  return animated(new THREE.MeshStandardMaterial({ roughness: 0.75 }), uniforms, `if (abs(aHat - aHatType) > 0.5) transformed = vec3(0.0);`,
    { decl: 'attribute float aHat; attribute float aHatType;' });
}
export function headMaterial(uniforms, style) {
  return animated(new THREE.MeshStandardMaterial({ map: faceTex(style), roughness: 0.7 }), uniforms, '');
}

// Instance-attribute block for n people (see personMaterial). Returns typed arrays and an attach(geo) helper.
export function personAttributes(n) {
  const A = {
    aPhase: new Float32Array(n), aStyle: new Float32Array(n * 4), aMisc: new Float32Array(n * 4),
    aShirt: new Float32Array(n * 3), aPants: new Float32Array(n * 3), aSkin: new Float32Array(n * 3), aAcc: new Float32Array(n * 3),
    aArm: new Float32Array(n * 2),
  };
  const c = new THREE.Color();
  A.set = (k, o) => {
    A.aPhase[k] = o.phase ?? 0;
    A.aStyle.set([o.pose ?? 0, o.waveSide ?? 1, o.seated ? 1 : 0, (o.longSleeves ? 1 : 0) + (o.shorts ? 2 : 0)], k * 4);
    A.aMisc.set([o.umbrella ?? 9, o.poncho ?? 9, o.variant ?? 0, o.exciteAt ?? 0.6], k * 4);
    A.aShirt.set(c.set(o.shirt ?? 0xffffff).toArray(), k * 3); A.aPants.set(c.set(o.pants ?? 0x2f4a7a).toArray(), k * 3);
    A.aSkin.set(c.set(o.skin ?? SKIN[0]).toArray(), k * 3); A.aAcc.set(c.set(o.acc ?? 0xffffff).toArray(), k * 3);
    A.aArm.set([o.armL ?? 0.1, o.armR ?? 0.1], k * 2);
  };
  A.attach = (geo) => {
    for (const [name, size] of [['aPhase', 1], ['aStyle', 4], ['aMisc', 4], ['aShirt', 3], ['aPants', 3], ['aSkin', 3], ['aAcc', 3], ['aArm', 2]]) {
      const attr = new THREE.InstancedBufferAttribute(A[name], size);
      if (name === 'aArm') attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, attr);
    }
  };
  return A;
}

// Hand position (local, standing, before seating) for a side (-1 / 1) and arm angles az, ax.
export function handLocal(side, az, ax = 0, out = new THREE.Vector3()) {
  const L = SHOULDER.arm;
  let x = side * L * Math.sin(az), y = -L * Math.cos(az), z = 0;
  const c = Math.cos(ax), s = Math.sin(ax);
  const y2 = c * y - s * z, z2 = s * y + c * z;
  return out.set(side * SHOULDER.x + x, SHOULDER.y + y2, z2);
}

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const mkInst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = n; m.castShadow = false; m.frustumCulled = false; return m; };

// Live crowds, so setCrowdRain reaches every crowd built (held weakly; old races can be collected).
const CROWDS = new Set();
let RAIN = 0;
// Rain on every crowd: 0 dry .. 1 downpour. Umbrellas open over a share of the fans as k rises and some pull
// on ponchos. Cheap to call every frame: only acts when k moved by more than 0.02.
export function setCrowdRain(k) {
  k = Math.max(0, Math.min(1, +k || 0));
  RAIN = k;
  for (const ref of CROWDS) { const c = ref.deref(); if (c) c.setRain(k); else CROWDS.delete(ref); }
}

// spots: [{x, y, z, yaw}] where yaw turns the fan to face the track (local -z faces the track).
// opts.climate: 'cold' | 'mild' | 'hot' (defaults from the theme of the sky built last).
export function buildCrowd(scene, spots, extraColors = [], opts = {}) {
  const lvl = quality().level;
  // Medium: 70% of the fans; those at the fence get the mid-detail body, the stands the low one (two crowds,
  // one combined handle).
  if (opts.lod === undefined && lvl === 'medium') {
    spots = spots.filter(() => Math.random() < 0.7);
    const FAR_Y = opts.farY ?? 0.5;
    const parts = [buildCrowd(scene, spots.filter((s) => s.y <= FAR_Y), extraColors, { ...opts, lod: 1 }),
      buildCrowd(scene, spots.filter((s) => s.y > FAR_Y), extraColors, { ...opts, lod: 2 })];
    return {
      count: parts[0].count + parts[1].count,
      meshes: parts.flatMap((c) => c.meshes), phones: parts[0].phones, phonesFar: parts[1].phones, parts,
      update(dt, excite) { for (const c of parts) c.update(dt, excite); },
      setRain(k) { for (const c of parts) c.setRain(k); },
      get rain() { return parts[0].rain; },
    };
  }
  const lod = opts.lod ?? crowdLod();
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0.25 }, uRain: { value: RAIN } };
  const keep = lvl === 'low' ? 0.3 : 1;   // (Medium thins above, before splitting)
  if (keep < 1) spots = spots.filter(() => Math.random() < keep);
  const theme = SKY_SHARED.theme;
  const climate = opts.climate || (theme ? (theme.backdrop?.snow ? 'cold' : theme.trees?.kind === 'round' && theme.backdrop?.kind === 'hills' ? 'cool'
    : ['palm', 'eucalypt', 'banyan'].includes(theme.trees?.kind) ? 'hot' : 'mild') : 'mild');
  const cold = climate === 'cold' ? 1 : climate === 'cool' ? 0.6 : climate === 'hot' ? 0 : 0.3;
  const shirts = SHIRTS.concat(extraColors);

  // ---- who is who ----
  const fans = spots.map((s) => {
    const inStand = s.y > 0.5;
    const f = { s, inStand, flag: Math.random() < 0.3, style: Math.floor(Math.random() * 4) };
    f.seated = inStand && !f.flag && Math.random() < 0.35;
    f.child = !inStand && !f.flag && Math.random() < 0.045;
    return f;
  });
  const people = [];          // bodies to draw: fans + children on shoulders
  for (const f of fans) {
    people.push(f);
    if (f.child) people.push({ parent: f, isChild: true, style: Math.floor(Math.random() * 4) });
  }
  const N = people.length;

  const A = personAttributes(N);
  const geo = personGeometry(lod);
  const bodies = mkInst(geo, personMaterial(uniforms), N);
  // four face styles, one instanced head mesh each; hats one mesh per type
  const styleCount = [0, 0, 0, 0]; people.forEach((p) => styleCount[p.style]++);
  const heads = [0, 1, 2, 3].map((k) => mkInst(headGeometry(lod), headMaterial(uniforms, k), styleCount[k]));
  const headPhase = [0, 1, 2, 3].map((k) => new Float32Array(Math.max(1, styleCount[k])));
  const hatted = [];
  const flagged = [], umbrellas = [], phones = [];

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0), off = new THREE.Vector3(), base = new THREE.Vector3();
  const hi = [0, 0, 0, 0];
  const place = (k, o) => {
    // body matrix
    q.setFromAxisAngle(up, o.yaw);
    m4.compose(o.base, q, sv.set(o.sx, o.sy, o.sx)); bodies.setMatrixAt(k, m4);
    // head on the neck
    const hs = (o.sx + o.sy) * 0.5;
    off.set(0, (1.62 + HEAD_R * 1.05 - (o.seated ? 0.44 : 0)) * o.sy, 0).applyQuaternion(q);
    p.copy(o.base).add(off);
    m4.compose(p, q, sv.set(hs, hs, hs));
    const st = o.style, j = hi[st]++;
    heads[st].setMatrixAt(j, m4); heads[st].setColorAt(j, col.setHex(o.skin)); headPhase[st][j] = o.phase;
    return m4.clone();
  };

  let k = 0;
  for (const f of fans) {
    const s = f.s;
    const yaw = s.yaw + rnd(-0.25, 0.25);
    const sy = rnd(0.9, 1.1), sx = sy * rnd(0.9, 1.18);
    const phase = Math.random() * 6.283;
    const skin = pick(SKIN);
    let variant = 0;
    if (Math.random() < 0.08 + 0.35 * cold) variant |= 1;
    else if (Math.random() < 0.08 + 0.3 * cold) variant |= 2;
    if (Math.random() < 0.07 + 0.3 * cold) variant |= 4;
    const shirt = variant & 1 && Math.random() < 0.6 ? pick(JACKETS) : pick(shirts);
    const waveSide = Math.random() < 0.5 ? -1 : 1;
    const pose = f.flag ? 2 : Math.random() < 0.38 ? 1 : 0;
    const umb = !f.flag && Math.random() < (f.inStand ? 0.12 : 0.45);
    const o = {
      phase, pose, waveSide, seated: f.seated, skin, shirt, variant,
      pants: pick(PANTS), acc: variant & 4 ? pick(FLAG_COLS.concat(extraColors)) : pick([0xf4f4f4, 0xd8d8d8, 0x222222]),
      longSleeves: (variant & 3) || Math.random() < 0.15 + 0.5 * cold, shorts: !(variant & 3) && Math.random() < 0.35 * (1 - cold),
      umbrella: umb ? rnd(0.12, 0.85) : 9, poncho: !umb && Math.random() < 0.3 ? rnd(0.2, 0.95) : 9,
      exciteAt: rnd(0.3, 0.85),
    };
    A.set(k, o);
    base.set(s.x, s.y, s.z);
    place(k, { base, yaw, sx, sy, seated: f.seated, style: f.style, skin, phase });
    q.setFromAxisAngle(up, yaw);
    // hats: caps and sun hats in warm places, beanies in cold ones (not over long hair, except beanies)
    const r = Math.random();
    let hat = 0;
    if (r < 0.25 * cold) hat = 2; else if (r < 0.25 * cold + 0.22) hat = 1; else if (r < 0.25 * cold + 0.22 + 0.1 * (1 - cold)) hat = 3;
    if (f.style === 1 && hat !== 2) hat = 0;
    if (hat) hatted.push({ k: hi[f.style] - 1, st: f.style, hat, color: Math.random() < 0.5 ? shirt : pick(shirts.concat(JACKETS)), phase });
    if (f.flag) flagged.push({ yaw, base: base.clone(), sx, sy, side: waveSide, phase });
    if (umb) umbrellas.push({ yaw, base: base.clone(), sx, sy, side: waveSide, phase, thr: o.umbrella, seated: f.seated });
    if (lvl !== 'low' && !f.flag && Math.random() < 0.14) {
      // a phone held up in front of the face, toward the track
      off.set(waveSide * 0.08, (1.78 - (f.seated ? 0.44 : 0)) * sy, -0.3).applyQuaternion(q);
      phones.push({ x: s.x + off.x, y: s.y + off.y, z: s.z + off.z, color: 0xdfe9ff, size: 0.09, mode: 2, phase: Math.random() * 100 });
    }
    k++;
    if (f.child) {
      // child on the parent's shoulders: sitting, legs either side of the parent's head, arms up
      const cs = rnd(0.52, 0.6);
      off.set(0, 1.5 * sy - 0.92 * cs + 0.44 * cs, 0.16).applyQuaternion(q);
      const cb = base.clone().add(off);
      const cp = people[k];
      const cskin = Math.random() < 0.7 ? skin : pick(SKIN);
      A.set(k, { phase, pose: 3, seated: true, skin: cskin, shirt: pick(shirts), pants: pick(PANTS), shorts: Math.random() < 0.4, longSleeves: cold > 0.5, exciteAt: 0.2, acc: pick(FLAG_COLS) });
      place(k, { base: cb, yaw, sx: cs, sy: cs, seated: true, style: cp.style, skin: cskin, phase });
      if (Math.random() < 0.5) hatted.push({ k: hi[cp.style] - 1, st: cp.style, hat: cold > 0.5 ? 2 : 1, color: pick(shirts), phase });
      k++;
    }
  }

  // ---- hats: copy the head matrices; one mesh per hat type so each fan only draws its own hat ----
  const hatTypes = [...new Set(hatted.map((h) => h.hat))].sort();
  const hatMeshes = hatTypes.map((t) => {
    const list = hatted.filter((h) => h.hat === t);
    const m = mkInst(hatGeometry(lod, t), hatMaterial(uniforms), list.length);
    const ph = new Float32Array(Math.max(1, list.length)), ty = new Float32Array(Math.max(1, list.length)).fill(t);
    list.forEach((h, j) => { heads[h.st].getMatrixAt(h.k, m4); m.setMatrixAt(j, m4); m.setColorAt(j, col.setHex(h.color)); ph[j] = h.phase; });
    m.userData.hatPhase = ph; m.userData.hatType = ty;
    return m;
  });

  // ---- flags: pole + cloth held up in the flag hand ----
  const poleGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.6, 4); poleGeo.translate(0, 0.8, 0);
  const clothGeo = new THREE.PlaneGeometry(0.9, 0.56, 8, 1); clothGeo.translate(0.45, 1.3, 0);
  const poles = mkInst(poleGeo, animated(new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.85 }), uniforms, ''), flagged.length);
  const clothMats = [0, 1, 2, 3].map((j) => animated(new THREE.MeshStandardMaterial({ map: flagTex(j), side: THREE.DoubleSide, roughness: 0.9 }), uniforms,
    `float f = max(transformed.x, 0.0);
     transformed.z += sin(transformed.x * 5.0 - uTime * (7.0 + uExcite * 5.0) + ph) * 0.13 * f;
     transformed.y += sin(transformed.x * 3.0 - uTime * 5.0 + ph) * 0.04 * f;`));
  const clothCount = [0, 0, 0, 0];
  const clothKind = flagged.map(() => { const j = Math.floor(Math.random() * 4); clothCount[j]++; return j; });
  const cloths = clothMats.map((m, j) => mkInst(clothGeo.clone(), m, clothCount[j]));
  const polePhase = new Float32Array(Math.max(1, flagged.length));
  const clothPhase = [0, 1, 2, 3].map((j) => new Float32Array(Math.max(1, clothCount[j])));
  const ci = [0, 0, 0, 0];
  const hand = new THREE.Vector3();
  flagged.forEach((f, j) => {
    q.setFromAxisAngle(up, f.yaw);
    handLocal(f.side, 2.4, 0, hand);
    off.set(hand.x * f.sx, hand.y * f.sy - 0.5, -0.04).applyQuaternion(q);
    p.copy(f.base).add(off);
    m4.compose(p, q, sv.set(1, 1, 1));
    poles.setMatrixAt(j, m4); polePhase[j] = f.phase;
    const kind = clothKind[j], i = ci[kind]++;
    if (f.side < 0) { m4.compose(p, q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(up, Math.PI)), sv); }
    cloths[kind].setMatrixAt(i, m4);
    cloths[kind].setColorAt(i, col.setHex(pick(FLAG_COLS.concat(extraColors))));
    clothPhase[kind][i] = f.phase;
  });

  // ---- umbrellas: canopy + pole, opening as the rain gets heavier ----
  const ug = umbrellaGeometry();
  const umbMesh = mkInst(ug, animated(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }), uniforms,
    `float op = smoothstep(aThr, aThr + 0.06, uRain);
     float can = step(0.5, aCanopy);
     transformed.xz *= mix(1.0, mix(0.15, 1.0, op), can);
     transformed.y = mix(transformed.y, transformed.y * (0.8 + 0.2 * op), can);
     transformed *= step(0.001, op);`, { decl: 'attribute float aThr; attribute float aCanopy;' }), umbrellas.length);
  const umbThr = new Float32Array(Math.max(1, umbrellas.length)), umbPhase = new Float32Array(Math.max(1, umbrellas.length));
  const dir = new THREE.Vector3(), qa = new THREE.Quaternion();
  umbrellas.forEach((u, j) => {
    q.setFromAxisAngle(up, u.yaw);
    handLocal(u.side, 0.25, 0.7, hand);
    const seatDrop = u.seated ? 0.44 : 0;
    const hx = hand.x * u.sx, hy = (hand.y - seatDrop) * u.sy, hz = hand.z;
    // pole from the hand to a point above the head
    const tx = 0, ty = (2.12 - seatDrop) * u.sy, tz = 0.02;
    dir.set(tx - hx, ty - hy, tz - hz);
    const len = dir.length(); dir.normalize();
    qa.setFromUnitVectors(up, dir);
    off.set(hx, hy, hz).applyQuaternion(q);
    p.copy(u.base).add(off);
    m4.compose(p, q.clone().multiply(qa), sv.set(1, len / 1.1, 1));
    umbMesh.setMatrixAt(j, m4); umbMesh.setColorAt(j, col.setHex(pick(UMBRELLA)));
    umbThr[j] = u.thr; umbPhase[j] = u.phase;
  });
  ug.setAttribute('aThr', new THREE.InstancedBufferAttribute(umbThr, 1));

  const setPhase = (mesh, arr) => mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(arr, 1));
  A.attach(bodies.geometry);
  heads.forEach((m, j) => setPhase(m, headPhase[j]));
  for (const m of hatMeshes) { setPhase(m, m.userData.hatPhase); m.geometry.setAttribute('aHatType', new THREE.InstancedBufferAttribute(m.userData.hatType, 1)); }
  setPhase(poles, polePhase);
  cloths.forEach((c, j) => setPhase(c, clothPhase[j]));
  setPhase(umbMesh, umbPhase);
  const meshes = [bodies, ...heads, ...hatMeshes, poles, ...cloths, umbMesh].filter((m) => m.count > 0);
  for (const m of meshes) {
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true;
    scene.add(m);
  }
  // phones at night: small glowing screens with the odd camera flash (not on Low)
  const phoneMesh = phones.length ? buildGlows(scene, phones, { grow: 0.004, fade: [300, 1500] }) : null;

  const crowd = {
    count: N,
    meshes, phones: phoneMesh,
    update(dt, excite) {
      uniforms.uTime.value += dt;
      uniforms.uExcite.value += (excite - uniforms.uExcite.value) * Math.min(1, dt * 3);
    },
    // 0..1; only acts when it moved by more than 0.02
    setRain(k) {
      k = Math.max(0, Math.min(1, +k || 0));
      if (Math.abs(k - uniforms.uRain.value) <= 0.02 && !(k === 0 && uniforms.uRain.value !== 0)) return;
      uniforms.uRain.value = k;
    },
    get rain() { return uniforms.uRain.value; },
  };
  CROWDS.add(new WeakRef(crowd));
  return crowd;
}

// Umbrella: pole along +y from the hand (length 1.1) and an eight-panel canopy in alternating shades.
function umbrellaGeometry() {
  const parts = [];
  const pole = new THREE.CylinderGeometry(0.012, 0.012, 1.25, 4).translate(0, 0.55, 0);
  const handle = new THREE.TorusGeometry(0.04, 0.01, 3, 6, Math.PI).rotateZ(Math.PI).translate(0.04, -0.05, 0);
  const canopy = new THREE.ConeGeometry(0.62, 0.26, 8, 1, true).toNonIndexed().translate(0, 1.1 + 0.13, 0);
  const add = (g, shade, isCanopy) => {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, c = new Float32Array(n * 3), cn = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = typeof shade === 'function' ? shade(Math.floor(i / 3)) : shade;
      c.set(isCanopy ? [s, s, s] : [0.15, 0.15, 0.16], i * 3); cn[i] = isCanopy ? 1 : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aCanopy', new THREE.BufferAttribute(cn, 1));
    parts.push(g);
  };
  add(pole, 0, false); add(handle, 0, false);
  add(canopy, (tri) => (tri % 2 ? 1 : 0.78), true);
  let nv = 0; for (const g of parts) nv += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aCanopy', 1]]) {
    const a = new Float32Array(nv * size); let o = 0;
    for (const g of parts) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  return out;
}
