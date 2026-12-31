// Spectators: instanced low-poly fans that bounce, wave their arms and fly flags.
// All animation runs in the vertex shader (one time uniform), so thousands of fans cost little.
import * as THREE from '../vendor/three.module.js';

const SKIN = [0xf1c7a5, 0xe0ac85, 0xc68863, 0x9a6440, 0x6e4529, 0xf5d6bc];
const SHIRTS = [0xe8463c, 0xf2c230, 0x2f7de1, 0xf4f4f4, 0x33b36b, 0xff7a1a, 0x9b59d0, 0x1d3f9a, 0x0fb5a6, 0xd6336c, 0x8bc926, 0x222222];
const FLAG_COLS = [0xff6a13, 0x0fb5a6, 0x1d3f9a, 0xd6336c, 0x8bc926, 0x6b3fd1, 0xe8463c, 0xf2c230, 0x2f7de1, 0x33b36b];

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
function faceTex(style) {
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

function animated(mat, uniforms, body) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uExcite = uniforms.uExcite;
    sh.vertexShader = 'uniform float uTime; uniform float uExcite;\nattribute float aPhase;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float ph = aPhase;
       float rate = 5.0 + mod(ph * 7.0, 3.0);
       float hop = max(0.0, sin(uTime * rate + ph)) * (0.04 + 0.32 * uExcite) * step(0.35, fract(ph * 3.1) + uExcite);
       ${body}
       transformed.y += hop;`);
  };
  return mat;
}

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// spots: [{x, y, z, yaw}] where yaw turns the fan to face the track (local -z faces the track).
export function buildCrowd(scene, spots, extraColors = []) {
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0.25 } };
  const N = spots.length;
  const shirts = SHIRTS.concat(extraColors);

  const bodyGeo = new THREE.BoxGeometry(0.5, 0.72, 0.3); bodyGeo.translate(0, 0.36, 0);
  const legGeo = new THREE.BoxGeometry(0.42, 0.5, 0.26); legGeo.translate(0, -0.25 + 0.0, 0);
  const headGeo = new THREE.SphereGeometry(0.16, 18, 12); headGeo.scale(0.92, 1.05, 0.95); headGeo.translate(0, 0.92, 0);
  // baseball caps on some fans: a dome over the crown and a brim pointing at the track
  const capGeo = new THREE.SphereGeometry(0.172, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.4); capGeo.scale(0.92, 1.05, 0.95); capGeo.translate(0, 0.935, 0);
  const brimGeo = new THREE.BoxGeometry(0.2, 0.018, 0.13); brimGeo.translate(0, 1.0, -0.17);
  // an arm pivoting at the shoulder, waved in the shader
  const armGeo = new THREE.BoxGeometry(0.11, 0.55, 0.11); armGeo.translate(0, 0.275, 0);
  // flag: pole + cloth, cloth hinged at the pole (x = 0)
  const poleGeo = new THREE.CylinderGeometry(0.02, 0.02, 1.6, 4); poleGeo.translate(0, 0.8, 0);
  const clothGeo = new THREE.PlaneGeometry(0.9, 0.56, 8, 1); clothGeo.translate(0.45, 1.3, 0);

  const mk = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = false; m.frustumCulled = false; return m; };
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
  const bodies = mk(bodyGeo, animated(std({}), uniforms, ''), N);
  const legs = mk(legGeo, animated(std({ color: 0x2b2f3a }), uniforms, ''), N);
  // four face styles (short hair, long hair, beard, sunglasses), one instanced mesh each
  const style = spots.map(() => Math.floor(Math.random() * 4));
  const styleCount = [0, 0, 0, 0]; style.forEach((k) => styleCount[k]++);
  const heads = [0, 1, 2, 3].map((k) => { const m = mk(headGeo.clone(), animated(std({ map: faceTex(k), roughness: 0.7 }), uniforms, ''), Math.max(1, styleCount[k])); m.count = styleCount[k]; return m; });
  const headPhase = [0, 1, 2, 3].map((k) => new Float32Array(Math.max(1, styleCount[k])));
  const hi = [0, 0, 0, 0];
  const capped = [];
  spots.forEach((s, k) => { if (style[k] !== 1 && Math.random() < 0.3) capped.push(k); });
  const caps = mk(capGeo, animated(std({ roughness: 0.8 }), uniforms, ''), Math.max(1, capped.length));
  const brims = mk(brimGeo, animated(std({ roughness: 0.8 }), uniforms, ''), Math.max(1, capped.length));
  caps.count = brims.count = capped.length;
  const capPhase = new Float32Array(Math.max(1, capped.length));
  let ck = 0;
  const arms = mk(armGeo, animated(std({}), uniforms,
    `float sw = sin(uTime * (3.0 + mod(ph, 2.0)) + ph * 2.0) * (0.5 + 0.6 * uExcite);
     float a = 2.6 + sw;                                   // arm raised above the head, waving
     float cx = cos(a), sx = sin(a);
     transformed.xy = vec2(cx * transformed.x - sx * transformed.y, sx * transformed.x + cx * transformed.y);`), N);
  const flagged = [];
  spots.forEach((s, k) => { if (Math.random() < 0.38) flagged.push(k); });
  const poles = mk(poleGeo, animated(std({ color: 0x3a3a3a }), uniforms, ''), flagged.length);
  const clothMats = [0, 1, 2, 3].map((k) => animated(std({ map: flagTex(k), side: THREE.DoubleSide, roughness: 0.9 }), uniforms,
    `float f = max(transformed.x, 0.0);
     transformed.z += sin(transformed.x * 5.0 - uTime * (7.0 + uExcite * 5.0) + ph) * 0.13 * f;
     transformed.y += sin(transformed.x * 3.0 - uTime * 5.0 + ph) * 0.04 * f;`));
  const clothCount = [0, 0, 0, 0];
  const clothKind = flagged.map(() => { const k = Math.floor(Math.random() * 4); clothCount[k]++; return k; });
  const cloths = clothMats.map((m, k) => mk(clothGeo, m, Math.max(1, clothCount[k])));
  cloths.forEach((c, k) => (c.count = clothCount[k]));

  const phase = new Float32Array(N), polePhase = new Float32Array(flagged.length);
  const clothPhase = [0, 1, 2, 3].map((k) => new Float32Array(Math.max(1, clothCount[k])));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), col = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  const off = new THREE.Vector3();
  const ci = [0, 0, 0, 0];
  let fk = 0;
  spots.forEach((s, k) => {
    const sc = rnd(0.92, 1.1);
    s1.set(sc, sc, sc);
    q.setFromAxisAngle(up, s.yaw + rnd(-0.25, 0.25));
    const base = new THREE.Vector3(s.x, s.y + 0.5 * sc, s.z);
    m4.compose(base, q, s1);
    bodies.setMatrixAt(k, m4); legs.setMatrixAt(k, m4);
    const hs = style[k], hj = hi[hs]++;
    heads[hs].setMatrixAt(hj, m4);
    const shirt = pick(shirts);
    bodies.setColorAt(k, col.setHex(shirt));
    heads[hs].setColorAt(hj, col.setHex(pick(SKIN)));
    if (capped[ck] === k) {
      caps.setMatrixAt(ck, m4); brims.setMatrixAt(ck, m4);
      const cc = Math.random() < 0.5 ? shirt : pick(shirts);
      caps.setColorAt(ck, col.setHex(cc)); brims.setColorAt(ck, col.setHex(cc));
      capPhase[ck] = 0; ck++;
    }
    // arm on one side at the shoulder; flag holders hold the pole in that hand
    const side = Math.random() < 0.5 ? -1 : 1;
    off.set(side * 0.3, 0.68, 0).multiplyScalar(sc).applyQuaternion(q);
    p.copy(base).add(off);
    m4.compose(p, q, s1); arms.setMatrixAt(k, m4);
    arms.setColorAt(k, col.setHex(shirt));
    phase[k] = Math.random() * 6.283;
    headPhase[hs][hj] = phase[k];
    if (capped[ck - 1] === k) capPhase[ck - 1] = phase[k];
    if (flagged[fk] === k) {
      off.set(side * 0.42, 0.75, -0.05).multiplyScalar(sc).applyQuaternion(q);
      p.copy(base).add(off);
      m4.compose(p, q, s1);
      poles.setMatrixAt(fk, m4); polePhase[fk] = phase[k];
      const kind = clothKind[fk], j = ci[kind]++;
      cloths[kind].setMatrixAt(j, m4);
      cloths[kind].setColorAt(j, col.setHex(pick(FLAG_COLS.concat(extraColors))));
      clothPhase[kind][j] = phase[k];
      fk++;
    }
  });
  const setPhase = (mesh, arr) => mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(arr, 1));
  // geometries are per-mesh, so each gets its own phase attribute
  for (const m of [bodies, legs, arms]) setPhase(m, phase);
  heads.forEach((m, k) => setPhase(m, headPhase[k]));
  setPhase(caps, capPhase); brims.geometry = brimGeo.clone(); setPhase(brims, capPhase);
  setPhase(poles, polePhase);
  cloths.forEach((c, k) => { c.geometry = clothGeo.clone(); setPhase(c, clothPhase[k]); });
  for (const m of [bodies, legs, ...heads, caps, brims, arms, poles, ...cloths]) {
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true;
    scene.add(m);
  }
  // Separate geometry objects for meshes sharing a phase array are needed because attributes live on geometry.
  return {
    count: N,
    update(dt, excite) {
      uniforms.uTime.value += dt;
      uniforms.uExcite.value += (excite - uniforms.uExcite.value) * Math.min(1, dt * 3);
    },
  };
}
