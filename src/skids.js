// Skid marks: dark, semi-transparent strips laid under the rear tyres while a car locks up, slides or is
// spun by an item, and under a fallen bike as it scrapes along. One ring-buffer mesh of quads (one draw
// call); the oldest marks are overwritten. Marks fade out slowly in the shader (no per-frame CPU work).
// No DOM use, so it can be imported in Node.
//
// Car fields read (all set by physics.js): c.x, c.z, c.h (heading), c.v, c.vy, c.lockup (0..1),
// c.slipAngle (rear slip angle, rad), c.onGrass, c.air, c.fx.spin (Arcade spin timer), c.fx.slick,
// c.kind ('car' | 'bike'), c.fallen (bike on its side).
import * as THREE from '../vendor/three.module.js';

const FADE = 40;          // seconds for a mark to fade away
const MIN_STEP = 0.35;    // metres between mark segments
const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now()) / 1000;

export function createSkids(scene, max = 4000) {
  const t0 = now();
  const pos = new Float32Array(max * 4 * 3);
  const info = new Float32Array(max * 4 * 2);       // (birth time, strength) per vertex
  const idx = new Uint32Array(max * 6);
  for (let q = 0; q < max; q++) {
    const v = q * 4, i = q * 6;
    idx[i] = v; idx[i + 1] = v + 1; idx[i + 2] = v + 2; idx[i + 3] = v + 1; idx[i + 4] = v + 3; idx[i + 5] = v + 2;
  }
  for (let q = 0; q < max * 4; q++) info[q * 2] = -1e6;   // unused quads: long faded
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const infoAttr = new THREE.BufferAttribute(info, 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('skid', infoAttr);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const uTime = { value: 0 };
  const mat = new THREE.MeshBasicMaterial({ color: 0x060606, transparent: true, opacity: 0.72, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSkidTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 skid;\nuniform float uSkidTime;\nvarying float vSkid;\nvarying vec2 vAcross;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAcross = vec2(float(gl_VertexID % 2), position.x * 0.37 + position.z * 0.53);   // 0..1 across; along (m)
        float age = uSkidTime - skid.x;
        vSkid = skid.y * clamp(1.0 - age / ${FADE.toFixed(1)}, 0.0, 1.0) * clamp(age * 4.0 + 0.6, 0.0, 1.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSkid;\nvarying vec2 vAcross;')
      // rubber laid by a tyre: soft edges, darker shoulders, faint lengthwise tread grooves, uneven along its length
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        float x = vAcross.x;
        float edge = smoothstep(0.0, 0.2, x) * smoothstep(1.0, 0.8, x);
        float tread = 0.8 + 0.2 * smoothstep(0.2, 0.6, abs(sin(x * 15.7)));
        float along = 0.82 + 0.18 * sin(vAcross.y * 2.3 + sin(vAcross.y * 0.7) * 3.0);
        gl_FragColor.a *= vSkid * edge * tread * along;`);
  };
  mat.customProgramCacheKey = () => 'skids-v2';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.name = 'skids';
  scene.add(mesh);

  let head = 0, lo = Infinity, hiQ = -1;
  const last = new WeakMap();     // car -> [{x, z} | null per wheel]
  const Y = 0.045;

  function quad(ax, az, bx, bz, w, str) {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    const px = (-dz / l) * w * 0.5, pz = (dx / l) * w * 0.5;
    const q = head, v = q * 12;
    pos[v] = ax - px; pos[v + 1] = Y; pos[v + 2] = az - pz;
    pos[v + 3] = ax + px; pos[v + 4] = Y; pos[v + 5] = az + pz;
    pos[v + 6] = bx - px; pos[v + 7] = Y; pos[v + 8] = bz - pz;
    pos[v + 9] = bx + px; pos[v + 10] = Y; pos[v + 11] = bz + pz;
    const t = now() - t0;
    for (let k = 0; k < 4; k++) { info[q * 8 + k * 2] = t; info[q * 8 + k * 2 + 1] = str; }
    lo = Math.min(lo, q); hiQ = Math.max(hiQ, q);
    head = (head + 1) % max;
  }

  // How hard this car is marking the road, 0..1 (0 = no marks).
  function strength(c) {
    if (!c || c.air > 0 || c.onGrass) return 0;
    const sp = Math.hypot(c.v || 0, c.vy || 0);
    if (sp < 3) return 0;
    if (c.kind === 'bike' && c.fallen > 0) return 0.75;
    let s = Math.max(c.lockup || 0, Math.min(1, (Math.abs(c.slipAngle || 0) - 0.09) / 0.14));
    if (c.fx && (c.fx.spin > 0 || c.fx.slick > 0)) s = Math.max(s, 0.9);
    return s > 0.18 ? Math.min(1, 0.35 + s * 0.65) : 0;
  }

  // Call once per car per frame (or per physics step).
  function add(c, dt) {
    void dt;
    const s = strength(c);
    let prev = last.get(c);
    if (!s) { if (prev) last.set(c, null); return; }
    const bike = c.kind === 'bike';
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    // rear contact patches: car rear axle 1.8 m behind the middle, tyres 0.8 m either side; bike one line
    const truck = c.kind === 'truck';   // TRUCK: rear axle 1.85 m back, tyres ~1.08 m either side
    const back = bike ? (c.fallen > 0 ? 0 : 0.7) : truck ? 1.85 : 1.8;
    const wheels = bike ? [0] : truck ? [-1.08, 1.08] : [-0.8, 0.8];
    const w = bike ? (c.fallen > 0 ? 0.35 : 0.16) : truck ? 0.38 : 0.36;
    const pts = wheels.map((l) => ({ x: c.x - ch * back - sh * l, z: c.z - sh * back + ch * l }));
    if (!prev) { last.set(c, pts); return; }
    const d = Math.hypot(pts[0].x - prev[0].x, pts[0].z - prev[0].z);
    if (d < MIN_STEP) return;
    if (d > 6) { last.set(c, pts); return; }        // a reset or teleport: start a fresh mark
    pts.forEach((p, i) => quad(prev[i].x, prev[i].z, p.x, p.z, w, s));
    last.set(c, pts);
  }

  // Call once per frame: uploads the new quads and moves the fade clock.
  function update() {
    uTime.value = now() - t0;
    if (hiQ >= 0) {
      posAttr.clearUpdateRanges(); infoAttr.clearUpdateRanges();
      posAttr.addUpdateRange(lo * 12, (hiQ - lo + 1) * 12);
      infoAttr.addUpdateRange(lo * 8, (hiQ - lo + 1) * 8);
      posAttr.needsUpdate = true; infoAttr.needsUpdate = true;
      lo = Infinity; hiQ = -1;
    }
  }

  function clear() {
    pos.fill(0);
    for (let q = 0; q < max * 4; q++) { info[q * 2] = -1e6; info[q * 2 + 1] = 0; }
    posAttr.clearUpdateRanges(); infoAttr.clearUpdateRanges();
    posAttr.needsUpdate = true; infoAttr.needsUpdate = true;
    lo = Infinity; hiQ = -1; head = 0;
  }

  return { add, update, clear, mesh };
}
