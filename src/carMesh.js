// Original open-wheel single-seater and driver, built procedurally. Local +X is forward, +Y up, +Z right.
// The origin sits on the road midway between the axles (wheelbase 3.6 m, physics SPECS.WB).
// Size: ~5.6 m long, 2.0 m wide over the tyres, ~1.0 m tall at the airbox.
//
// Shapes are lofted from superellipse cross-sections (tapered nose, sculpted sidepods, engine cover), the wings
// are extruded aerofoil sections, and the livery, race number and tyre sidewalls are drawn on canvas textures.
// Geometry that is the same for every car is built once and shared; only livery materials are per car. After
// building, static parts are baked (bake()) into one mesh per material per moving group, about 32 meshes a car.
//
// userData used elsewhere: wheels [{pivot, spin, front}] (FR, FL, RR, RL, each its own pivot), frontWing and
// rearWing (Groups, hidden when lost), parts (name -> Group: frontWing, rearWing, wheelFL/FR/RL/RR), head (driver
// head offset for a cockpit camera), motion (springs.js BodyMotion),
// rearLight (material), sprung (the body group that pitches and rolls on its suspension), rainLight (material).
// setRainLights(on, night) switches the rear rain lights of every car and bike (shared state, read each frame).
// The cockpit camera in main.js sits at (-0.15, 0.92, 0): that point is inside the
// driver's helmet (all of it closer than the camera's near plane), with the halo and wheel below the eye line.
import * as THREE from '../vendor/three.module.js';
import { poseTyres } from './tyres.js';   // TYRES: deflated / shredded tyres
import { useSkyEnv } from './sky.js';
import { quality } from './quality.js';
import { BodyMotion } from './springs.js';
import { gearAndRpm } from './audio.js';
import { lampMaterial, lampTextures, lampUv, makeGlow, setGlow, displayTexture, setDisplay, tyreWearMaterial, poseTyreWear, TYRE_MARK } from './vehicleDetail.js';

const mat = (color, rough = 0.45, metal = 0.25, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
// Clear-coated paint (and carbon): a glossy lacquer over a mostly dielectric base (metalness 0.06: more made
// the sky wash the livery out to pastel), picking up the sky environment.
// Registered with useSkyEnv so it reflects the sky's environment map (main never sets scene.environment).
const paint = (color, extra = {}, rough = 0.35, metal = 0.06, env = 0.75) =>
  useSkyEnv(new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, clearcoat: 1, clearcoatRoughness: 0.08, ...extra }), env);
const shiny = (m, scale = 1) => useSkyEnv(m, scale);
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const luma = (c) => (((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114) / 255;

// ---------- geometry helpers ----------

// Catmull-Rom between station values.
const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

// A body lofted along X through superellipse cross-sections.
// stations: [{x, y, z?, w, ht, hb, n?}]: centre height y, half-width w, height above (ht) and below (hb) the
// centre, squareness n (2 = ellipse, 4+ = boxy). Stations are smoothed with Catmull-Rom (sub steps each).
// UVs: u runs along X (0 at the rear end, 1 at the front), v round the section: 0 bottom, 0.25 the +Z side,
// 0.5 the top, 0.75 the -Z side, so a livery canvas can be painted by position.
export function loft(stations, segs = 24, sub = 4, caps = true) {
  const S = [];
  const keys = ['x', 'y', 'z', 'w', 'ht', 'hb', 'n'];
  const st = stations.map((s) => ({ z: 0, n: 2.5, ...s }));
  for (let i = 0; i < st.length - 1; i++) {
    const p0 = st[Math.max(0, i - 1)], p1 = st[i], p2 = st[i + 1], p3 = st[Math.min(st.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, o = {};
      for (const key of keys) o[key] = cr(p0[key], p1[key], p2[key], p3[key], t);
      S.push(o);
    }
  }
  S.push({ ...st[st.length - 1] });
  const x0 = Math.min(...S.map((s) => s.x)), x1 = Math.max(...S.map((s) => s.x));
  const pos = [], uv = [], idx = [];
  const ring = (s) => {
    const out = [];
    for (let j = 0; j <= segs; j++) {
      const t = -Math.PI / 2 + (2 * Math.PI * j) / segs;
      const c = Math.cos(t), sn = Math.sin(t), e = 2 / Math.max(0.5, s.n);
      const z = s.z + s.w * Math.sign(c) * Math.pow(Math.abs(c), e);
      const y = s.y + (sn > 0 ? s.ht : s.hb) * Math.sign(sn) * Math.pow(Math.abs(sn), e);
      out.push([s.x, y, z, (s.x - x0) / (x1 - x0 || 1), j / segs]);
    }
    return out;
  };
  S.forEach((s) => ring(s).forEach(([x, y, z, u, v]) => { pos.push(x, y, z); uv.push(u, v); }));
  const R = segs + 1;
  for (let i = 0; i < S.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
      // winding so normals face outward with X increasing along the stations
      if (S[i + 1].x > S[i].x) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  }
  if (caps) {
    for (const [i, front] of [[0, false], [S.length - 1, true]]) {
      const s = S[i], base = pos.length / 3;
      const r = ring(s);
      pos.push(s.x, s.y, s.z); uv.push((s.x - x0) / (x1 - x0 || 1), 0.5);
      r.forEach(([x, y, z, u, v]) => { pos.push(x, y, z); uv.push(u, v); });
      const fwd = (S[S.length - 1].x > S[0].x) === front;
      for (let j = 0; j < segs; j++) {
        if (fwd) idx.push(base, base + 2 + j, base + 1 + j); else idx.push(base, base + 1 + j, base + 2 + j);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// An aerofoil section in X/Y (leading edge at +X), extruded along Z (span), centred on z = 0.
function aerofoil(chord, thick, camber, span, aoa = 0) {
  const shape = new THREE.Shape();
  const N = 8, up = [], lo = [];
  for (let k = 0; k <= N; k++) {
    const t = k / N, x = chord * (1 - t);               // from the leading edge back
    const th = thick * 2.6 * Math.sqrt(t) * (1 - t) * (0.3 + 0.7 * (1 - t * 0.6));
    const cam = -camber * 4 * t * (1 - t);            // inverted: the bulge is underneath (downforce)
    up.push([x, cam + th * 0.55]); lo.push([x, cam - th * 0.45]);
  }
  shape.moveTo(...up[0]);
  for (let k = 1; k <= N; k++) shape.lineTo(...up[k]);
  for (let k = N - 1; k >= 1; k--) shape.lineTo(...lo[k]);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -span / 2);                         // trailing edge at x = 0, leading edge forward at +chord
  g.rotateZ(aoa);                                       // negative: leading edge down
  return g;
}

// Flat side-profile plate [[x, y], ...] of thickness t, centred on z = 0.
function plate(pts, t) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 2 });
  g.translate(0, 0, -t / 2);
  return g;
}

// Superellipse face (for intakes), in the Y/Z plane facing +X.
function superFace(w, h, n = 4, segs = 20) {
  const shape = new THREE.Shape();
  for (let j = 0; j <= segs; j++) {
    const t = (2 * Math.PI * j) / segs, c = Math.cos(t), s = Math.sin(t), e = 2 / n;
    const z = w * Math.sign(c) * Math.pow(Math.abs(c), e), y = h * Math.sign(s) * Math.pow(Math.abs(s), e);
    if (j === 0) shape.moveTo(-z, y); else shape.lineTo(-z, y);
  }
  const g = new THREE.ShapeGeometry(shape);
  g.rotateY(Math.PI / 2);
  return g;
}

// Unit rod along +Y (radius 1, length 1, centred), scaled and aimed by rodBetween.
const ROD = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
const _y = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function rodBetween(mesh, a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-3;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_y, _d.multiplyScalar(1 / len));
  mesh.scale.set(r, len, r);
  return mesh;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- canvas textures ----------
function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- shared state and shader helpers (used by bikeMesh.js too) ----------

// Rain lights: one switch for every car and bike, read each frame by updateCarMesh / updateBikeMesh.
// night (0..1) makes the rain lights and the illuminated race numbers a little brighter after dark.
export const RAIN = { on: false, night: 0 };
export function setRainLights(on, night = 0) {
  RAIN.on = !!on;
  RAIN.night = Math.max(0, Math.min(1, +night || 0));
}
// Gentle pulse for a rain light (seconds, per-vehicle phase): never fully off, peaks about twice a second.
export function rainPulse(t, phase = 0) {
  if (!RAIN.on) return 0;
  const p = 0.5 + 0.5 * Math.sin((t + phase) * Math.PI * 2 * 2.1);
  return (1.1 + 0.9 * RAIN.night) * (0.4 + 0.6 * p * p);
}

// Grime: lower panels pick up a dusty, streaky film. u = { value: 0..1 } (one per vehicle), height range in
// metres above the road (world Y, the road is at y = 0). Patches the standard/physical shader.
const GRIME_COL = new THREE.Color(0x4a4236);
// VFX: wet bodywork. One shared uniform (0..1, the track wetness; effects.js setWet writes it): paint darkens a
// touch and turns glassier, top surfaces most (rain sits on them), and the road grime is washed thin.
export const VEHICLE_WET = { value: 0 };
// DAMAGE VISUALS (optional dmg = { value: Vector4(front, rear, left, right) 0..1 }, plus dmgBox = the vehicle's
// zone extents [front x0, x1, rear x0, x1, side z0, z1] in the mesh's local metres): panels in a hit zone are
// pushed in by a lumpy dent field (vertex displacement, with the normal bent to match so the light catches the
// crumples), and scraped: lengthwise scratches through the paint to grey primer and dark carbon, and black
// rubber scuffs. Both fade in with the zone's damage, so a light tap leaves scuffs and a big hit a crumpled nose.
const DENT_GLSL = `
  uniform vec4 uDmg, uDmgF; uniform vec3 uDmgS;
  varying vec3 vDmgP; varying float vDmgW;
  float dmgW(vec3 p) {
    return uDmg.x * smoothstep(uDmgF.x, uDmgF.y, p.x) + uDmg.y * (1.0 - smoothstep(uDmgF.w, uDmgF.z, p.x))
      + uDmg.z * smoothstep(uDmgS.x, uDmgS.y, -p.z) + uDmg.w * smoothstep(uDmgS.x, uDmgS.y, p.z);
  }
  float dentF(vec3 p) {
    vec3 q = p * vec3(5.3, 6.1, 5.7);
    float n = sin(q.x + 1.7 * sin(q.y * 0.9 + q.z * 0.6)) * sin(q.z * 1.3 + q.y * 0.8 + 0.6 * sin(q.x * 1.9));
    return clamp(dmgW(p), 0.0, 1.0) * (0.3 + 0.7 * (0.5 + 0.5 * n)) * uDmgS.z;
  }`;
export function addGrime(material, u, y0 = 0.12, y1 = 0.42, dmg = null, dmgBox = null) {
  if (!material) return material;
  const B = dmgBox || [0.9, 2.5, -0.9, -2.3, 0.22, 0.55, 0.05];
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uGrime = u; sh.uniforms.uGrimeCol = { value: GRIME_COL }; sh.uniforms.uGrimeY = { value: new THREE.Vector2(y0, y1) };
    sh.uniforms.uWet = VEHICLE_WET;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGrimeP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrimeP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGrimeP; uniform float uGrime, uWet; uniform vec3 uGrimeCol; uniform vec2 uGrimeY;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gStreak = 0.55 + 0.45 * sin(vGrimeP.x * 21.0 + sin(vGrimeP.z * 13.0) * 2.0 + vGrimeP.y * 9.0);
        float gk = uGrime * (1.0 - smoothstep(uGrimeY.x, uGrimeY.y, vGrimeP.y)) * gStreak * (1.0 - 0.5 * uWet);
        diffuseColor.rgb = mix(diffuseColor.rgb, uGrimeCol, clamp(gk, 0.0, 0.85));
        diffuseColor.rgb *= 1.0 - 0.14 * uWet;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.85, clamp(gk, 0.0, 1.0));
        float wetUp = uWet * (0.55 + 0.45 * clamp(normalize(cross(dFdx(vGrimeP), dFdy(vGrimeP))).y, 0.0, 1.0));
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.35, wetUp);`);
    if (!dmg) return;
    // uDmgF = (front zone start, front zone full, rear zone start, rear zone full) along x
    sh.uniforms.uDmg = dmg; sh.uniforms.uDmgF = { value: new THREE.Vector4(B[0], B[1], B[2], B[3]) };
    sh.uniforms.uDmgS = { value: new THREE.Vector3(B[4], B[5], B[6]) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + DENT_GLSL)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 dN0 = objectNormal; float dDent = 0.0;
        if (dot(uDmg, vec4(1.0)) > 0.001) {
          dDent = dentF(position);
          const float e = 0.045;
          vec3 dg = vec3(dentF(position + vec3(e, 0.0, 0.0)), dentF(position + vec3(0.0, e, 0.0)), dentF(position + vec3(0.0, 0.0, e))) - dDent;
          dg /= e;
          objectNormal = normalize(objectNormal + (dg - dN0 * dot(dN0, dg)) * 2.2);
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed -= dN0 * dDent;
        vDmgP = position; vDmgW = clamp(dmgW(position), 0.0, 1.0);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vDmgP; varying float vDmgW;
        float dH(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float dN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(dH(i), dH(i + vec2(1.0, 0.0)), f.x), mix(dH(i + vec2(0.0, 1.0)), dH(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (vDmgW > 0.01) {
          vec3 dp = vDmgP;
          // scratches run lengthwise (the car slides along what it hits): thin random lines across y / z, each
          // broken into dashes along x; a few cut through to the dark carbon, most to grey primer
          float lane = (dp.y * 0.8 + dp.z * 0.6) * 260.0;
          float id = floor(lane), fr = fract(lane);
          float rnd = dH(vec2(id, 7.1));
          float dash = smoothstep(0.35, 0.65, dN(vec2(dp.x * (2.0 + rnd * 6.0) + rnd * 40.0, id)));
          float scr = step(1.0 - 0.2 * vDmgW, rnd) * dash * smoothstep(0.5, 0.2, abs(fr - 0.5)) * smoothstep(0.08, 0.45, vDmgW);
          // rubber and road scuffs: soft blotchy patches
          float n = dN(dp.xz * vec2(7.0, 9.0) + dp.y * 6.0) * 0.65 + dN(dp.xz * 23.0 - dp.y * 11.0) * 0.35;
          float scuff = smoothstep(0.7 - 0.14 * vDmgW, 0.9, n) * smoothstep(0.12, 0.6, vDmgW);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.033, 0.03), scuff * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, rnd > 0.985 ? vec3(0.05) : vec3(0.66, 0.66, 0.64), scr * 0.75);
          roughnessFactor = mix(roughnessFactor, 0.8, clamp(scr + scuff * 0.6, 0.0, 1.0));
        }`);
  };
  material.customProgramCacheKey = () => `grime${y0},${y1}${dmg ? 'd' : ''}`;
  return material;
}

// Merge geometries into one indexed BufferGeometry (position, normal, uv, and color when any part has one).
// list items: [geometry, Matrix4 | null, THREE.Color | null, [u, v] | null]: the colour fills a vertex-colour
// attribute (white when missing), [u, v] replaces every uv of that part (a flat patch of a shared texture).
// A mirroring matrix (negative determinant) flips the winding so faces stay outward.
export function mergeGeos(list) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const anyCol = list.some((it) => it[2]);
  for (const [geo, m, c, uvo] of list) {
    const base = pos.length / 3;
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv;
    if (m) nm.getNormalMatrix(m);
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k); if (m) v.applyMatrix4(m); pos.push(v.x, v.y, v.z);
      if (N) { v.fromBufferAttribute(N, k); if (m) v.applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); } else nor.push(0, 1, 0);
      if (uvo) uv.push(uvo[0], uvo[1]); else if (U) uv.push(U.getX(k), U.getY(k)); else uv.push(0, 0);
      if (anyCol) col.push(c ? c.r : 1, c ? c.g : 1, c ? c.b : 1);
    }
    const flip = m && m.determinant() < 0;
    const n = geo.index ? geo.index.count : P.count, at = (k) => (geo.index ? geo.index.getX(k) : k);
    for (let k = 0; k < n; k += 3) {
      if (flip) idx.push(base + at(k), base + at(k + 2), base + at(k + 1));
      else idx.push(base + at(k), base + at(k + 1), base + at(k + 2));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (anyCol) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// Bake every static mesh under `group` into one mesh per material (and per cast-shadow flag), placed in the
// group's frame. vmap: Map(material -> [vertex-colour material, THREE.Color]) folds plain-colour parts into a
// shared vertex-coloured material. Meshes flagged userData.keep (animated) or already baked are left alone.
// shadow: true / false forces the cast-shadow flag of every merged mesh. Returns Map(material -> [meshes]).
const _inv = new THREE.Matrix4();
export function bake(group, vmap = null, shadow = undefined) {
  group.updateMatrixWorld(true);
  _inv.copy(group.matrixWorld).invert();
  const buckets = new Map(), kill = [];
  group.traverse((o) => {
    if (!o.isMesh || o.userData.keep || o.userData.baked) return;
    const mapped = vmap && vmap.get(o.material);
    const m = mapped ? mapped[0] : o.material;
    const sh = shadow === undefined ? !!o.castShadow : shadow;
    if (!buckets.has(m)) buckets.set(m, new Map());
    const bm = buckets.get(m);
    if (!bm.has(sh)) bm.set(sh, { items: [], order: 0 });
    const b = bm.get(sh);
    b.items.push([o.geometry, new THREE.Matrix4().multiplyMatrices(_inv, o.matrixWorld), mapped ? mapped[1] : null, o.userData.uv || null]);
    b.order = Math.max(b.order, o.renderOrder || 0);
    kill.push(o);
  });
  for (const o of kill) o.parent.remove(o);
  const out = new Map();
  for (const [m, bm] of buckets) {
    for (const [sh, b] of bm) {
      const mesh = new THREE.Mesh(mergeGeos(b.items), m);
      mesh.castShadow = sh; mesh.renderOrder = b.order; mesh.userData.baked = true;
      group.add(mesh);
      if (!out.has(m)) out.set(m, []);
      out.get(m).push(mesh);
    }
  }
  return out;
}
const M4 = (x, y, z, rz = 0, ry = 0, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));

// Engraved panel line on a canvas: a dark groove with a faint highlight on one edge.
function groove(x, pts, w = 1.6) {
  x.lineCap = 'round';
  for (const [col, off, lw] of [['rgba(255,255,255,0.16)', 1.2, w * 0.7], ['rgba(0,0,0,0.5)', 0, w]]) {
    x.strokeStyle = col; x.lineWidth = lw; x.beginPath();
    pts.forEach(([a, b], k) => (k ? x.lineTo(a, b + off) : x.moveTo(a, b + off)));
    x.stroke();
  }
}
function fasteners(x, pts) {
  for (const [a, b] of pts) {
    x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.arc(a, b, 2.1, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.35)'; x.beginPath(); x.arc(a - 0.5, b - 0.5, 0.9, 0, Math.PI * 2); x.fill();
  }
}
// Body panel layout in loft UV (u along X: -2.36 .. 2.88 m, v round the section), drawn on a W x H canvas.
const BODY_U = (xm) => (xm + 2.36) / 5.24;
function bodyPanels(x, W, H, bump = false) {
  const row = (v) => (1 - v) * H;
  const lw = bump ? 3 : 1.6;
  const draw = bump ? (pts) => { x.strokeStyle = '#000'; x.lineWidth = lw; x.beginPath(); pts.forEach(([a, b], k) => (k ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); }
    : (pts) => groove(x, pts, lw);
  // ring seams: nose to tub, cockpit front, engine cover front, gearbox cover
  for (const xm of [1.28, 0.55, -0.58, -1.62]) draw([[BODY_U(xm) * W, row(0.06)], [BODY_U(xm) * W, row(0.94)]]);
  // lower side seams (tub to floor fairing) and the engine-cover hatch
  for (const v of [0.17, 0.83]) draw([[BODY_U(-1.62) * W, row(v)], [BODY_U(1.28) * W, row(v)]]);
  for (const v of [0.36, 0.64]) draw([[BODY_U(-1.62) * W, row(v)], [BODY_U(-0.58) * W, row(v)]]);
  // a small service hatch on each side of the nose
  for (const v of [0.3, 0.7]) {
    const a = BODY_U(1.5) * W, b = BODY_U(1.85) * W;
    draw([[a, row(v) - 8], [b, row(v) - 8], [b, row(v) + 8], [a, row(v) + 8], [a, row(v) - 8]]);
  }
  if (!bump) {
    const pts = [];
    for (const v of [0.36, 0.64]) for (let k = 0; k < 6; k++) pts.push([(BODY_U(-1.55) + k * 0.035) * W, row(v) + (v < 0.5 ? -5 : 5)]);
    for (const v of [0.3, 0.7]) for (const xm of [1.52, 1.83]) pts.push([BODY_U(xm) * W, row(v)]);
    fasteners(x, pts);
  }
}
// Shared bump map of the body panel seams (same UV layout as the livery).
let BODY_BUMP = null, POD_BUMP = null;
function bodyBump() {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  if (BODY_BUMP) return BODY_BUMP;
  const [c, x] = canvas(1024, 256);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 1024, 256);
  bodyPanels(x, 1024, 256, true);
  BODY_BUMP = tex(c, false);
  return BODY_BUMP;
}
// Sidepod loft: u along X -1.7 .. 0.88 m.
const POD_U = (xm) => (xm + 1.7) / 2.58;
function podPanels(x, W, H, bump = false) {
  const row = (v) => (1 - v) * H;
  const draw = bump ? (pts) => { x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); pts.forEach(([a, b], k) => (k ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); }
    : (pts) => groove(x, pts, 1.4);
  draw([[POD_U(0.62) * W, row(0.05)], [POD_U(0.62) * W, row(0.95)]]);      // inlet surround
  draw([[POD_U(-0.85) * W, row(0.05)], [POD_U(-0.85) * W, row(0.95)]]);    // rear bodywork
  for (const v of [0.14, 0.86]) draw([[POD_U(-0.85) * W, row(v)], [POD_U(0.62) * W, row(v)]]);
  if (!bump) {
    const pts = [];
    for (const v of [0.3, 0.5, 0.7]) pts.push([POD_U(0.58) * W, row(v)], [POD_U(-0.81) * W, row(v)]);
    fasteners(x, pts);
  }
}
function podBump() {
  if (typeof document === 'undefined') return null;
  if (POD_BUMP) return POD_BUMP;
  const [c, x] = canvas(256, 256);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 256);
  podPanels(x, 256, 256, true);
  POD_BUMP = tex(c, false);
  return POD_BUMP;
}

// Motion-blurred wheel face for high speed: the sidewall lettering smears into a ring, the spokes into a
// translucent grey disc you can half see the brake through. Shared; faded in per car by opacity.
let BLUR_TEX = null;
function wheelBlurTexture() {
  if (typeof document === 'undefined') return null;
  if (BLUR_TEX) return BLUR_TEX;
  const [c, x] = canvas(256, 256), C = 128;
  x.fillStyle = '#131313'; x.beginPath(); x.arc(C, C, 128, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(150,150,150,0.28)'; x.lineWidth = 12; x.beginPath(); x.arc(C, C, 110, 0, Math.PI * 2); x.stroke();  // smeared lettering
  x.strokeStyle = '#1d1d1d'; x.lineWidth = 3; for (const r of [120, 90]) { x.beginPath(); x.arc(C, C, r, 0, Math.PI * 2); x.stroke(); }
  x.strokeStyle = '#f2c230'; x.lineWidth = 5; x.beginPath(); x.arc(C, C, 99, 0, Math.PI * 2); x.stroke();
  // rim lip stays solid; the spoked area turns into a translucent blur, darker toward the hub
  const g = x.createRadialGradient(C, C, 10, C, C, 84);
  g.addColorStop(0, '#5a5f66'); g.addColorStop(0.75, '#2b2e33'); g.addColorStop(1, '#8b9097');
  x.fillStyle = g; x.beginPath(); x.arc(C, C, 84, 0, Math.PI * 2); x.fill();
  x.save(); x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; x.beginPath(); x.arc(C, C, 74, 0, Math.PI * 2); x.fill(); x.restore();
  const s = x.createRadialGradient(C, C, 14, C, C, 76);
  s.addColorStop(0, 'rgba(110,116,124,0.75)'); s.addColorStop(0.5, 'rgba(84,88,95,0.5)'); s.addColorStop(1, 'rgba(70,74,80,0.35)');
  x.fillStyle = s; x.beginPath(); x.arc(C, C, 74, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#9aa0a8'; x.beginPath(); x.arc(C, C, 20, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#d23a2a'; x.beginPath(); x.arc(C, C, 9, 0, Math.PI * 2); x.fill();
  BLUR_TEX = tex(c);
  return BLUR_TEX;
}
// VFX: carbon-fibre weave (2x2 twill) for every carbon part: [colour map, roughness map]. Each tow is a lit
// strip whose sheen runs along it, the two directions alternating in the twill's stepped diagonal, so the clear
// coat picks out the weave as the light moves. Repeats 6 times per UV unit. Shared; null in Node.
let WEAVE = null;
export function carbonWeave() {
  if (typeof document === 'undefined') return [null, null];
  if (WEAVE) return WEAVE;
  const N = 128, T = 16;                                   // 8 x 8 tows
  const [c, x] = canvas(N, N), [r, y] = canvas(N, N);
  for (let i = 0; i < N / T; i++) for (let j = 0; j < N / T; j++) {
    const horiz = ((i + j) >> 1) % 2 === 0;                // 2/2 twill: runs of two, stepped by one each row
    const g = horiz ? x.createLinearGradient(0, j * T, 0, j * T + T) : x.createLinearGradient(i * T, 0, i * T + T, 0);
    g.addColorStop(0, '#7d7f84'); g.addColorStop(0.5, horiz ? '#f0f1f4' : '#c2c4c9'); g.addColorStop(1, '#7d7f84');
    x.fillStyle = g; x.fillRect(i * T, j * T, T, T);
    y.fillStyle = horiz ? 'rgb(0,110,0)' : 'rgb(0,165,0)'; y.fillRect(i * T, j * T, T, T);   // roughness 0.43 / 0.65
  }
  WEAVE = [tex(c), tex(r, false)];
  for (const t of WEAVE) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); }
  return WEAVE;
}
// VFX: heat-tinted titanium for the tailpipe: blued and purple where it runs hottest (toward the engine), gold
// and straw further back, bare metal near the tip, with a sooty lip. uv v runs along the pipe (1 = the exit).
let HEAT_TINT = null;
function heatTintTexture() {
  if (typeof document === 'undefined') return null;
  if (HEAT_TINT) return HEAT_TINT;
  const [c, x] = canvas(4, 128);
  const g = x.createLinearGradient(0, 0, 0, 128);          // row 0 = v 1 (the exit)
  g.addColorStop(0, '#2a2624'); g.addColorStop(0.07, '#5a544c'); g.addColorStop(0.12, '#c9c3b8');
  g.addColorStop(0.35, '#d8c28a'); g.addColorStop(0.55, '#b98a3e'); g.addColorStop(0.72, '#5b4a8c');
  g.addColorStop(0.88, '#3b5d9c'); g.addColorStop(1, '#6f7fa8');
  x.fillStyle = g; x.fillRect(0, 0, 4, 128);
  HEAT_TINT = tex(c);
  return HEAT_TINT;
}
// Carbon brake disc seen through the spokes: dark ring with rows of cooling holes on a carrier bell.
// The emissive map is the friction ring only, hottest at the outer edge, so the glow sits where it should.
let DISC_TEX = null, DISC_HEAT = null;
function discTextures() {
  if (typeof document === 'undefined') return [null, null];
  if (DISC_TEX) return [DISC_TEX, DISC_HEAT];
  const [c, x] = canvas(128, 128), C = 64;
  x.fillStyle = '#17181b'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#3b3d42'; x.beginPath(); x.arc(C, C, 64, 0, Math.PI * 2); x.arc(C, C, 36, 0, Math.PI * 2, true); x.fill();
  x.fillStyle = '#0d0e10';
  for (let r = 40; r < 62; r += 5) for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2 + r * 0.05;
    x.beginPath(); x.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, 1.1, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = '#55585e';
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; x.beginPath(); x.arc(C + Math.cos(a) * 26, C + Math.sin(a) * 26, 3.5, 0, Math.PI * 2); x.fill(); }
  DISC_TEX = tex(c);
  const [h, y] = canvas(128, 128);
  y.fillStyle = '#000'; y.fillRect(0, 0, 128, 128);
  const g = y.createRadialGradient(C, C, 36, C, C, 64);
  g.addColorStop(0, '#3a3a3a'); g.addColorStop(0.6, '#c8c8c8'); g.addColorStop(1, '#ffffff');
  y.fillStyle = g; y.beginPath(); y.arc(C, C, 64, 0, Math.PI * 2); y.arc(C, C, 36, 0, Math.PI * 2, true); y.fill();
  DISC_HEAT = tex(h);
  return [DISC_TEX, DISC_HEAT];
}

// Wheel face: sidewall with a compound band and lettering, a dark ten-spoke rim and a centre nut. Shared.
let WHEEL_TEX = null;
function wheelTexture() {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  if (WHEEL_TEX) return WHEEL_TEX;
  const [c, x] = canvas(512, 512), C = 128;
  x.scale(2, 2);                                       // drawn in 256 units at twice the resolution (close-ups)
  x.fillStyle = '#121212'; x.beginPath(); x.arc(C, C, 128, 0, Math.PI * 2); x.fill();
  // moulded sidewall: a faint radial sheen and fine concentric texture rings
  const sg0 = x.createRadialGradient(C, C, 84, C, C, 128);
  sg0.addColorStop(0, '#0c0c0c'); sg0.addColorStop(0.5, '#181818'); sg0.addColorStop(1, '#0e0e0e');
  x.fillStyle = sg0; x.beginPath(); x.arc(C, C, 128, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(255,255,255,0.035)'; x.lineWidth = 0.5;
  for (let r = 86; r < 127; r += 1.5) { x.beginPath(); x.arc(C, C, r, 0, Math.PI * 2); x.stroke(); }
  x.strokeStyle = '#1e1e1e'; x.lineWidth = 3;
  for (const r of [120, 90]) { x.beginPath(); x.arc(C, C, r, 0, Math.PI * 2); x.stroke(); }
  x.strokeStyle = '#f2c230'; x.lineWidth = 5; x.beginPath(); x.arc(C, C, 99, 0, Math.PI * 2); x.stroke(); // compound band
  x.fillStyle = '#d8d8d8'; x.font = 'bold 15px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const a0 of [0, Math.PI]) {                     // lettering round the sidewall
    const word = 'APEX  LINE';
    for (let k = 0; k < word.length; k++) {
      const a = a0 - 0.55 + k * 0.12;
      x.save(); x.translate(C + Math.cos(a) * 110, C + Math.sin(a) * 110); x.rotate(a + Math.PI / 2);
      x.fillText(word[k], 0, 0); x.restore();
    }
  }
  // small moulded markings between the names: compound, size, rotation arrow, wear-indicator triangles
  const ring = (text, a0, r, size, col, step) => {
    x.fillStyle = col; x.font = `bold ${size}px sans-serif`;
    for (let k = 0; k < text.length; k++) {
      const a = a0 - ((text.length - 1) * step) / 2 + k * step;
      x.save(); x.translate(C + Math.cos(a) * r, C + Math.sin(a) * r); x.rotate(a + Math.PI / 2); x.fillText(text[k], 0, 0); x.restore();
    }
  };
  for (const a0 of [Math.PI / 2, -Math.PI / 2]) {
    ring('SLICK  C3  DRY', a0, 111, 7, '#a9a9a9', 0.062);
    ring('305/680 R18', a0, 122.5, 5.5, '#6e6e6e', 0.052);
    x.fillStyle = '#f2c230'; ring('\u25B2', a0 - 0.62, 111, 7, '#f2c230', 0); ring('\u25B2', a0 + 0.62, 111, 7, '#f2c230', 0);
  }
  for (let k = 0; k < 6; k++) {                        // tread-wear indicator marks
    const a = (k / 6) * Math.PI * 2 + 0.26;
    x.save(); x.translate(C + Math.cos(a) * 125, C + Math.sin(a) * 125); x.rotate(a + Math.PI / 2);
    x.fillStyle = '#2a2a2a'; x.beginPath(); x.moveTo(-2.2, 1.5); x.lineTo(2.2, 1.5); x.lineTo(0, -1.5); x.closePath(); x.fill(); x.restore();
  }
  // rim
  const g = x.createRadialGradient(C, C, 10, C, C, 84);
  g.addColorStop(0, '#5a5f66'); g.addColorStop(0.75, '#2b2e33'); g.addColorStop(1, '#8b9097');
  x.fillStyle = g; x.beginPath(); x.arc(C, C, 84, 0, Math.PI * 2); x.fill();
  // open between the spokes (alpha-tested), so the brake disc behind shows through
  x.save(); x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; x.beginPath(); x.arc(C, C, 74, 0, Math.PI * 2); x.fill(); x.restore();
  // machined lip at the rim opening, then ten anthracite spokes with a bright machined edge down one side
  x.strokeStyle = '#c3c8ce'; x.lineWidth = 4; x.beginPath(); x.arc(C, C, 80, 0, Math.PI * 2); x.stroke();
  for (let k = 0; k < 10; k++) {
    x.save(); x.translate(C, C); x.rotate((k * Math.PI * 2) / 10);
    const sg = x.createLinearGradient(-9, 0, 9, 0);
    sg.addColorStop(0, '#2a2d32'); sg.addColorStop(0.55, '#3d4148'); sg.addColorStop(1, '#4a4f57');
    x.fillStyle = sg;
    x.beginPath(); x.moveTo(-5, 14); x.lineTo(5, 14); x.lineTo(9, 76); x.lineTo(-9, 76); x.closePath(); x.fill();
    x.strokeStyle = '#a9afb7'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(5, 16); x.lineTo(9, 75); x.stroke();
    x.restore();
  }
  x.fillStyle = '#2c2f34'; x.beginPath(); x.arc(C, C, 24, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#9aa0a8'; x.beginPath(); x.arc(C, C, 20, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#d23a2a'; x.beginPath(); x.arc(C, C, 9, 0, Math.PI * 2); x.fill();   // wheel nut
  WHEEL_TEX = tex(c);
  return WHEEL_TEX;
}

// Roughness (green) and metalness (blue) for the wheel face: matte rubber sidewall, smooth metallic rim.
let WHEEL_PBR = null;
function wheelPbrTexture() {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  if (WHEEL_PBR) return WHEEL_PBR;
  const [c, x] = canvas(256, 256), C = 128;
  x.fillStyle = 'rgb(0,224,0)'; x.fillRect(0, 0, 256, 256);                             // sidewall: rough 0.88, metal 0
  x.fillStyle = 'rgb(0,77,230)'; x.beginPath(); x.arc(C, C, 84, 0, Math.PI * 2); x.fill(); // rim: rough 0.3, metal 0.9
  x.fillStyle = 'rgb(0,230,0)'; x.beginPath(); x.arc(C, C, 74, 0, Math.PI * 2); x.fill();  // dark holes between spokes
  x.fillStyle = 'rgb(0,77,230)';
  for (let k = 0; k < 10; k++) {
    x.save(); x.translate(C, C); x.rotate((k * Math.PI * 2) / 10);
    x.beginPath(); x.moveTo(-5, 14); x.lineTo(5, 14); x.lineTo(9, 76); x.lineTo(-9, 76); x.closePath(); x.fill();
    x.restore();
  }
  x.beginPath(); x.arc(C, C, 20, 0, Math.PI * 2); x.fill();
  WHEEL_PBR = tex(c, false);                          // data texture: stays linear (no sRGB decode)
  return WHEEL_PBR;
}

// The race number: livery.number if given (unique per driver), else derived from the livery colours.
const NUMBERS = [7, 12, 19, 21, 28, 36, 42, 58, 64, 71, 86, 93];
function raceNumber(livery) {
  if (livery.number) return livery.number;
  const h = ((livery.main * 2654435761) ^ (livery.accent * 40503) ^ (livery.helmet || 0)) >>> 0;
  return NUMBERS[h % NUMBERS.length];
}
function numberTexture(num, livery, w = 256, h = 160) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(w, h);
  x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f5f5f2';
  const r = h * 0.22;
  x.beginPath(); x.roundRect(w * 0.08, h * 0.08, w * 0.84, h * 0.84, r); x.fill();
  x.fillStyle = luma(livery.accent) < 0.75 ? hex(livery.accent) : hex(livery.main);
  x.font = `italic 900 ${Math.round(h * 0.72)}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), w / 2, h * 0.54);
  return tex(c);
}

// Main body livery: base colour, an accent spine over the top, pinstripes, darker belly, accent nose tip.
function bodyTexture(livery, num) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(1024, 256), W = 1024, H = 256;
  const main = hex(livery.main), acc = hex(livery.accent);
  const pin = luma(livery.accent) > 0.5 ? '#151515' : '#f4f4f0';
  x.fillStyle = main; x.fillRect(0, 0, W, H);
  // canvas row r <-> v = 1 - r / H (flipY): bottom v 0 is the last row
  const row = (v) => (1 - v) * H;
  x.fillStyle = '#1b1c20'; x.fillRect(0, row(0.1), W, row(0) - row(0.1)); x.fillRect(0, row(1), W, row(0.9) - row(1));
  // accent spine over the top, widening toward the cockpit
  x.fillStyle = acc;
  x.beginPath();
  x.moveTo(W * 0.05, row(0.5)); x.lineTo(W * 0.42, row(0.54)); x.lineTo(W * 0.62, row(0.57)); x.lineTo(W, row(0.53));
  x.lineTo(W, row(0.47)); x.lineTo(W * 0.62, row(0.43)); x.lineTo(W * 0.42, row(0.46)); x.closePath(); x.fill();
  x.fillStyle = pin;
  for (const v of [0.585, 0.415]) x.fillRect(W * 0.45, row(v) - 1.5, W * 0.55, 3);
  // side flash on the nose and the engine cover
  x.fillStyle = acc;
  for (const v of [0.25, 0.75]) {
    x.beginPath(); x.moveTo(W * 0.68, row(v) - 10); x.lineTo(W * 0.93, row(v) - 4); x.lineTo(W * 0.93, row(v) + 4); x.lineTo(W * 0.68, row(v) + 10); x.fill();
    x.beginPath(); x.moveTo(W * 0.08, row(v) - 3); x.lineTo(W * 0.32, row(v) - 14); x.lineTo(W * 0.32, row(v) - 4); x.lineTo(W * 0.08, row(v) + 5); x.fill();
  }
  x.fillStyle = acc; x.fillRect(W * 0.965, 0, W * 0.035, H);   // nose tip
  // small abstract decals (no makers' marks): chevrons on the engine cover, tech stickers on the nose flanks,
  // a rescue-marker triangle ahead of the cockpit and thin outline stripes along the side flashes
  for (const v of [0.34, 0.66]) {
    for (let k = 0; k < 3; k++) {
      const u0 = W * (0.21 + k * 0.022), yy = row(v);
      x.fillStyle = k === 2 ? pin : acc; x.globalAlpha = 0.9;
      x.beginPath(); x.moveTo(u0, yy - 7); x.lineTo(u0 + 9, yy); x.lineTo(u0, yy + 7); x.lineTo(u0 - 5, yy + 7); x.lineTo(u0 + 4, yy); x.lineTo(u0 - 5, yy - 7); x.closePath(); x.fill();
    }
    x.globalAlpha = 1;
  }
  for (const v of [0.22, 0.78]) {
    const u0 = W * 0.6, yy = row(v);
    x.fillStyle = '#f2f2ee'; x.fillRect(u0, yy - 6, 30, 12);
    x.fillStyle = '#141414'; for (let k = 0; k < 11; k++) x.fillRect(u0 + 2 + k * 2.4 + (k % 3 === 0 ? 0.6 : 0), yy - 4, k % 2 ? 0.9 : 1.6, 6);
    x.fillStyle = acc; x.fillRect(u0, yy + 4.5, 30, 1.5);
    x.strokeStyle = pin; x.lineWidth = 1;
    x.beginPath(); x.moveTo(W * 0.68, row(v) - 12.5); x.lineTo(W * 0.93, row(v) - 6); x.stroke();
    x.beginPath(); x.moveTo(W * 0.68, row(v) + 12.5); x.lineTo(W * 0.93, row(v) + 6); x.stroke();
  }
  x.save(); x.translate(BODY_U(0.72) * W, row(0.5)); x.rotate(Math.PI / 2);
  x.fillStyle = '#141414'; x.beginPath(); x.moveTo(0, -9); x.lineTo(8, 6); x.lineTo(-8, 6); x.closePath(); x.fill();
  x.fillStyle = '#f2c230'; x.beginPath(); x.moveTo(0, -6); x.lineTo(5.5, 4.2); x.lineTo(-5.5, 4.2); x.closePath(); x.fill();
  x.restore();
  bodyPanels(x, W, H);
  // race number on top of the nose at x = 1.95 m (u = 0.8225), reading from behind: text up = +u, right = +Z
  x.save(); x.translate(W * 0.8225, row(0.5)); x.rotate(Math.PI / 2);
  x.fillStyle = '#f5f5f2'; x.beginPath(); x.roundRect(-30, -14, 60, 28, 8); x.fill();
  x.fillStyle = luma(livery.accent) < 0.75 ? acc : main;
  x.font = 'italic 900 24px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.scale(1, 1); x.fillText(String(num), 0, 1.5);
  x.restore();
  return tex(c);
}

// Sidepod livery: base colour with a rising accent sweep on each outer flank and a dark belly.
function podTexture(livery) {
  if (typeof document === 'undefined') return null;   // Node tests build the scene graph without a canvas
  const [c, x] = canvas(256, 256), W = 256, H = 256;
  const row = (v) => (1 - v) * H;
  x.fillStyle = hex(livery.main); x.fillRect(0, 0, W, H);
  x.fillStyle = '#1b1c20'; x.fillRect(0, row(0.12), W, row(0) - row(0.12)); x.fillRect(0, row(1), W, row(0.88) - row(1));
  x.fillStyle = hex(livery.accent);
  for (const [v, s] of [[0.25, 1], [0.75, -1]]) {
    x.beginPath();
    x.moveTo(0, row(v - 0.06 * s)); x.lineTo(W * 0.55, row(v - 0.02 * s)); x.lineTo(W, row(v + 0.1 * s));
    x.lineTo(W, row(v + 0.16 * s)); x.lineTo(W * 0.55, row(v + 0.04 * s)); x.lineTo(0, row(v - 0.02 * s)); x.closePath(); x.fill();
  }
  // speed lines trailing the sweep and a small tech sticker by the inlet (abstract, no makers' marks)
  const pin = luma(livery.accent) > 0.5 ? '#151515' : '#f4f4f0';
  for (const [v, s] of [[0.25, 1], [0.75, -1]]) {
    x.fillStyle = pin;
    for (let k = 0; k < 3; k++) x.fillRect(W * (0.05 + k * 0.06), row(v + (0.1 + k * 0.025) * s) - 1, W * (0.32 - k * 0.08), 2);
    x.fillStyle = '#f2f2ee'; x.fillRect(W * 0.8, row(v - 0.02 * s) - 5, 22, 10);
    x.fillStyle = hex(livery.accent); x.fillRect(W * 0.8, row(v - 0.02 * s) - 5, 5, 10);
    x.fillStyle = '#1a1a1a'; for (let k = 0; k < 6; k++) x.fillRect(W * 0.8 + 7 + k * 2.4, row(v - 0.02 * s) - 3, 1.1, 6);
  }
  podPanels(x, W, H);
  return tex(c);
}

// ---------- shared geometry (built once) ----------
const R = 0.36, XF = 1.8, XR = -1.8;      // wheel radius, axle positions
let G = null;
function shared() {
  if (G) return G;
  G = {};
  // tub + nose + engine cover, one smooth loft (u: -2.36 .. 2.88)
  G.body = loft([
    { x: -2.36, y: 0.42, w: 0.03, ht: 0.03, hb: 0.05, n: 2.5 },
    { x: -2.2, y: 0.42, w: 0.07, ht: 0.07, hb: 0.12, n: 3 },
    { x: -1.8, y: 0.44, w: 0.13, ht: 0.14, hb: 0.22, n: 3 },
    { x: -1.3, y: 0.48, w: 0.2, ht: 0.24, hb: 0.26, n: 3 },
    { x: -0.75, y: 0.5, w: 0.27, ht: 0.27, hb: 0.28, n: 3.2 },
    { x: -0.35, y: 0.44, w: 0.32, ht: 0.17, hb: 0.22, n: 3.5 },
    { x: 0.1, y: 0.44, w: 0.33, ht: 0.15, hb: 0.22, n: 3.5 },
    { x: 0.6, y: 0.47, w: 0.3, ht: 0.16, hb: 0.22, n: 3.2 },
    { x: 1.05, y: 0.48, w: 0.25, ht: 0.16, hb: 0.2, n: 3 },
    { x: 1.55, y: 0.46, w: 0.2, ht: 0.135, hb: 0.15, n: 2.8 },
    { x: 2.05, y: 0.4, w: 0.16, ht: 0.105, hb: 0.1, n: 2.6 },
    { x: 2.5, y: 0.33, w: 0.115, ht: 0.075, hb: 0.065, n: 2.4 },
    { x: 2.8, y: 0.285, w: 0.07, ht: 0.045, hb: 0.04, n: 2.2 },
    { x: 2.88, y: 0.275, w: 0.035, ht: 0.02, hb: 0.02, n: 2 },
  ], 28, 4);
  // airbox / roll hoop over the driver's head, blending into the engine cover
  G.airbox = loft([
    { x: -1.55, y: 0.66, w: 0.06, ht: 0.03, hb: 0.06, n: 2.5 },
    { x: -1.0, y: 0.78, w: 0.12, ht: 0.09, hb: 0.12, n: 2.8 },
    { x: -0.62, y: 0.86, w: 0.15, ht: 0.12, hb: 0.14, n: 3 },
    { x: -0.42, y: 0.9, w: 0.13, ht: 0.1, hb: 0.12, n: 3 },
  ], 20, 3);
  G.intake = superFace(0.085, 0.07, 3.5);
  // sidepods (right side; mirrored by scale.z for the left)
  G.pod = loft([
    { x: -1.7, y: 0.21, z: 0.27, w: 0.05, ht: 0.04, hb: 0.06, n: 3 },
    { x: -1.15, y: 0.26, z: 0.36, w: 0.11, ht: 0.08, hb: 0.11, n: 3.5 },
    { x: -0.5, y: 0.32, z: 0.46, w: 0.18, ht: 0.13, hb: 0.15, n: 4 },
    { x: 0.2, y: 0.36, z: 0.51, w: 0.2, ht: 0.18, hb: 0.17, n: 4.5 },
    { x: 0.7, y: 0.37, z: 0.53, w: 0.18, ht: 0.17, hb: 0.16, n: 4.5 },
    { x: 0.88, y: 0.37, z: 0.53, w: 0.15, ht: 0.14, hb: 0.13, n: 4.5 },
  ], 24, 3);
  G.podInlet = superFace(0.13, 0.11, 4.5);
  // floor: plan-view outline, 3 cm thick, with a raised rear diffuser
  const fl = new THREE.Shape([[1.35, 0.2], [1.1, 0.36], [0.85, 0.72], [-1.45, 0.76], [-1.6, 0.6], [-2.05, 0.52], [-2.05, -0.52],
    [-1.6, -0.6], [-1.45, -0.76], [0.85, -0.72], [1.1, -0.36], [1.35, -0.2]].map(([a, b]) => new THREE.Vector2(a, b)));
  G.floor = new THREE.ExtrudeGeometry(fl, { depth: 0.03, bevelEnabled: false });
  G.floor.rotateX(Math.PI / 2); G.floor.translate(0, 0.085, 0);
  G.diffuser = plate([[-1.6, 0.06], [-2.38, 0.26], [-2.38, 0.29], [-1.6, 0.09]], 1.0);
  G.diffFence = plate([[-1.65, 0.07], [-2.38, 0.27], [-2.38, 0.08]], 0.012);
  // fin on the engine cover
  G.fin = plate([[-0.95, 0.9], [-1.9, 0.79], [-2.12, 0.66], [-1.2, 0.68], [-0.92, 0.82]], 0.014);
  // front wing (local: rear attach point at x = 0, elements reach forward to x = 0.6)
  G.fwMain = aerofoil(0.34, 0.035, 0.02, 1.9, -0.05);
  G.fwFlap1 = aerofoil(0.2, 0.03, 0.015, 0.66, -0.32);
  G.fwFlap2 = aerofoil(0.16, 0.025, 0.012, 0.6, -0.55);
  G.fwPlate = plate([[0.64, 0.0], [0.62, 0.08], [0.4, 0.14], [0.04, 0.19], [-0.04, 0.17], [-0.04, 0.0]], 0.016);
  G.fwPylon = plate([[0.15, 0.05], [0.42, 0.05], [0.3, 0.2], [0.06, 0.2]], 0.014);
  // rear wing
  G.rwMain = aerofoil(0.3, 0.05, 0.03, 0.98, -0.12);
  G.rwFlap = aerofoil(0.2, 0.03, 0.02, 0.98, -0.6);
  G.rwBeam = aerofoil(0.2, 0.03, 0.012, 0.7, -0.15);
  G.rwPlate = plate([[-2.2, 0.62], [-2.24, 0.98], [-2.32, 1.03], [-2.64, 1.03], [-2.64, 0.7], [-2.5, 0.56], [-2.3, 0.54]], 0.016);
  G.rwPlateStripe = plate([[-2.27, 0.965], [-2.32, 1.0], [-2.62, 1.0], [-2.62, 0.975]], 0.02);
  G.rwPylon = plate([[-1.95, 0.5], [-2.12, 0.86], [-2.24, 0.86], [-2.14, 0.5]], 0.02);
  // tyre: tread with rounded shoulders (lathe), the face carries the canvas
  const tyreLathe = (w) => {
    const p = [], hw = w / 2;
    p.push(new THREE.Vector2(R - 0.05, -hw));
    for (let k = 0; k <= 4; k++) { const a = -Math.PI / 2 + (k / 4) * (Math.PI / 2); p.push(new THREE.Vector2(R - 0.035 + Math.cos(a) * 0.035, -hw + 0.035 + Math.sin(a) * 0.035)); }
    for (let k = 0; k <= 4; k++) { const a = (k / 4) * (Math.PI / 2); p.push(new THREE.Vector2(R - 0.035 + Math.cos(a) * 0.035, hw - 0.035 + Math.sin(a) * 0.035)); }
    p.push(new THREE.Vector2(R - 0.05, hw));
    const g = new THREE.LatheGeometry(p, 30);
    g.rotateX(Math.PI / 2);
    return g;
  };
  G.tyreF = tyreLathe(0.3); G.tyreR = tyreLathe(0.4);
  G.face = new THREE.CircleGeometry(R - 0.004, 30);
  // VFX: deep-dish wheel. The outer face is split: the sidewall ring stays flush with the tyre, the spoked
  // centre sits 4.5 cm inboard at the bottom of a rim barrel, with a machined lip round the opening. UVs keep
  // the shared wheel texture's layout (uv = 0.5 + xy / 2R), so both pieces draw from the same canvas.
  const RIN = (R - 0.004) * 84 / 128;
  G.sideRing = new THREE.RingGeometry(RIN, R - 0.004, 30, 1);
  G.spokes = new THREE.CircleGeometry(RIN, 30);
  { const U = G.spokes.attributes.uv, k = RIN / (R - 0.004); for (let i = 0; i < U.count; i++) U.setXY(i, 0.5 + (U.getX(i) - 0.5) * k, 0.5 + (U.getY(i) - 0.5) * k); }
  G.barrel = new THREE.CylinderGeometry(RIN, RIN, 0.045, 30, 1, true).rotateX(Math.PI / 2);
  { const I = G.barrel.index.array, N = G.barrel.attributes.normal.array;   // seen from inside: turn it inside out
    for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
    for (let i = 0; i < N.length; i++) N[i] = -N[i]; }
  G.lip = new THREE.TorusGeometry(RIN, 0.007, 3, 30);
  G.DISH = 0.045;
  G.nut = new THREE.CylinderGeometry(0.035, 0.045, 0.05, 8).rotateX(Math.PI / 2);
  G.upright = new THREE.BoxGeometry(0.12, 0.22, 0.06);
  G.duct = new THREE.BoxGeometry(0.22, 0.14, 0.08);
  // mirrors
  G.mirror = new THREE.SphereGeometry(1, 10, 6); G.mirror.scale(0.04, 0.035, 0.075);
  G.mirrorGlass = new THREE.PlaneGeometry(0.13, 0.055).rotateY(-Math.PI / 2);
  // the glass shows a dim reflected sky over a darker band of road (two vertex-coloured strips)
  G.mirrorSky = new THREE.PlaneGeometry(0.13, 0.024).rotateY(-Math.PI / 2).translate(-0.001, 0.0155, 0);
  G.mirrorRoad = new THREE.PlaneGeometry(0.13, 0.031).rotateY(-Math.PI / 2).translate(-0.001, -0.012, 0);
  // halo: a tube round the cockpit at shoulder/eye-line height and a centre pillar
  const haloPath = new THREE.CatmullRomCurve3([
    V(-0.36, 0.64, -0.29), V(-0.22, 0.76, -0.3), V(0.05, 0.79, -0.27), V(0.3, 0.775, -0.15), V(0.38, 0.77, 0),
    V(0.3, 0.775, 0.15), V(0.05, 0.79, 0.27), V(-0.22, 0.76, 0.3), V(-0.36, 0.64, 0.29)]);
  G.halo = new THREE.TubeGeometry(haloPath, 28, 0.02, 7, false);
  G.haloPillar = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.38, 0.77, 0), V(0.48, 0.73, 0), V(0.6, 0.64, 0)]), 6, 0.019, 7, false);
  G.cockpitRim = new THREE.TorusGeometry(1, 0.06, 5, 24); G.cockpitRim.rotateX(Math.PI / 2); G.cockpitRim.scale(0.42, 0.5, 0.25);
  G.cockpitHole = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2); G.cockpitHole.scale(0.42, 1, 0.25);
  // driver
  G.helmet = new THREE.SphereGeometry(0.145, 18, 12); G.helmet.scale(1.12, 1, 0.97);
  G.visor = new THREE.SphereGeometry(0.149, 14, 6, Math.PI - 0.85, 1.7, 1.12, 0.55); G.visor.scale(1.12, 1, 0.97);
  G.hStripe = new THREE.TorusGeometry(0.147, 0.022, 4, 18, Math.PI); G.hStripe.scale(1.12, 1, 1);
  G.hStripe2 = new THREE.TorusGeometry(0.147, 0.008, 3, 18, Math.PI); G.hStripe2.scale(1.12, 1, 1);
  G.spoiler = new THREE.BoxGeometry(0.06, 0.025, 0.16);
  G.shoulders = new THREE.SphereGeometry(1, 14, 8); G.shoulders.scale(0.15, 0.09, 0.23);
  G.collar = new THREE.TorusGeometry(0.1, 0.035, 5, 14); G.collar.rotateX(Math.PI / 2);
  G.wheelRim = (() => {                                // steering wheel: rounded-rect frame
    const s = new THREE.Shape(); const w = 0.12, h = 0.06, r = 0.025;
    s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r);
    s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r);
    s.quadraticCurveTo(-w, -h, -w + r, -h);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: false, curveSegments: 3 });
    g.translate(0, 0, -0.0175); g.rotateY(Math.PI / 2);   // face the driver (-X)
    return g;
  })();
  G.grip = new THREE.CylinderGeometry(0.022, 0.022, 0.1, 6);
  G.screen = new THREE.PlaneGeometry(0.086, 0.043).rotateY(-Math.PI / 2);
  G.screenBezel = new THREE.BoxGeometry(0.008, 0.052, 0.096);
  G.knob = new THREE.CylinderGeometry(0.0075, 0.0085, 0.012, 8).rotateZ(Math.PI / 2);
  G.button = new THREE.CylinderGeometry(0.0055, 0.0055, 0.008, 6).rotateZ(Math.PI / 2);
  G.paddle = plate([[0, -0.02], [0.05, -0.012], [0.055, 0.012], [0, 0.02]], 0.004); G.paddle.rotateX(Math.PI / 2);
  // cockpit padding: a headrest either side of the helmet and a pad at the front of the opening
  G.headrest = new THREE.SphereGeometry(1, 10, 6); G.headrest.scale(0.17, 0.065, 0.055);
  G.dashPad = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2); G.dashPad.scale(0.1, 0.05, 0.2);
  G.glove = new THREE.SphereGeometry(0.042, 8, 6); G.glove.scale(1.2, 1, 0.9);
  G.decalNose = new THREE.PlaneGeometry(0.3, 0.19).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2);
  G.decalFin = new THREE.PlaneGeometry(0.34, 0.2);
  // ---- detail ----
  // cooling louvres on the falling rear of each sidepod: a dark recess with six raked fins (one merged mesh)
  const louvre = [[new THREE.BoxGeometry(0.4, 0.012, 0.15), M4(0, -0.002, 0)]];
  for (let k = 0; k < 6; k++) louvre.push([new THREE.BoxGeometry(0.05, 0.008, 0.14), M4(-0.15 + k * 0.06, 0.012, 0, 0.55)]);
  G.louvreBase = louvre[0][0].clone().applyMatrix4(louvre[0][1]);
  G.louvreFins = mergeGeos(louvre.slice(1));
  // bargeboards: a tall turning vane ahead of each sidepod with two small slotted vanes outboard
  G.barge = plate([[1.38, 0.1], [0.98, 0.1], [0.94, 0.36], [1.04, 0.4], [1.2, 0.3], [1.36, 0.16]], 0.012);
  G.bargeVane = plate([[1.2, 0.1], [0.98, 0.1], [0.98, 0.24], [1.08, 0.24]], 0.01);
  // onboard camera pod on top of the airbox: a small bullet on a blade
  G.camPod = new THREE.SphereGeometry(1, 8, 5); G.camPod.scale(0.075, 0.03, 0.03);
  G.camBlade = plate([[-0.06, 0], [0.04, 0], [0.02, 0.05], [-0.05, 0.05]], 0.012);
  G.camLens = new THREE.CircleGeometry(0.016, 8).rotateY(Math.PI / 2);
  // exhaust tailpipe under the rear wing, with a dark bore
  G.exhaust = new THREE.CylinderGeometry(0.05, 0.045, 0.16, 12, 1, true).rotateZ(Math.PI / 2);
  G.exhaustBore = new THREE.CircleGeometry(0.044, 12).rotateY(-Math.PI / 2);
  // rain light strips on the trailing edge of each rear-wing endplate (LED cells from the lamp atlas)
  G.rainLight = lampUv(new THREE.BoxGeometry(0.02, 0.22, 0.03), 'tail');
  // lamp units: a tail / rain lamp on the crash structure, headlights let into the top of each sidepod inlet
  G.tailHousing = new THREE.BoxGeometry(0.05, 0.095, 0.175);
  G.tailLens = lampUv(new THREE.PlaneGeometry(0.16, 0.08), 'tail').rotateY(-Math.PI / 2);
  G.headLens = lampUv(new THREE.PlaneGeometry(0.2, 0.05), 'head').rotateY(Math.PI / 2);
  G.headHood = new THREE.BoxGeometry(0.03, 0.012, 0.22);
  // wheel internals: carbon disc behind the spokes, caliper, valve stem, motion-blur face
  G.disc = new THREE.CircleGeometry(0.21, 20);
  G.caliper = new THREE.BoxGeometry(0.07, 0.13, 0.03);
  G.valve = new THREE.CylinderGeometry(0.0055, 0.0055, 0.03, 5).rotateX(Math.PI / 2);
  return G;
}

// Shared plain materials.
let M = null;
function sharedMats() {
  if (M) return M;
  M = {
    carbon: paint(0x0f1114, { clearcoat: 0.6, clearcoatRoughness: 0.15 }, 0.5, 0.3, 0.4),
    carbon2: paint(0x1a1c20, { clearcoat: 0.8, clearcoatRoughness: 0.1 }, 0.4, 0.4, 0.5), tyre: mat(0x141414, 0.88, 0),
    // wheel face: one texture for sidewall + rim; the rim is metallic and smoother via a metalness/roughness map
    face: shiny(mat(0xffffff, 1, 1, { map: wheelTexture(), roughnessMap: wheelPbrTexture(), metalnessMap: wheelPbrTexture() })),
    metal: shiny(mat(0xb8bcc2, 0.25, 0.9)),
    hole: mat(0x0a0b0d, 0.9, 0), glass: shiny(mat(0x8fa6bb, 0.05, 0.8)), visor: shiny(mat(0x0b1116, 0.05, 0.6)),
    glove: mat(0x1e2024, 0.75, 0.05),
    screen: shiny(new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x2aff7a, emissiveIntensity: 0.6, roughness: 0.05, metalness: 0.6 })),
    caliper: shiny(mat(0x2c2f35, 0.35, 0.7)), titanium: shiny(mat(0x9a8f86, 0.3, 0.85)),
    pipe: shiny(mat(0xffffff, 0.32, 0.85, { map: heatTintTexture() })),   // VFX: heat-tinted tailpipe
    // stand-ins folded into the vertex-coloured materials when baked: mirror glass, wheel knobs, cockpit padding
    mirror: mat(0x16191c), mirrorSky: mat(0x3c4a5c), knobR: mat(0xd0302a), knobY: mat(0xe8b820), knobB: mat(0x2f6fd8), knobW: mat(0xdadada), alc: mat(0x1a1b1e),
  };
  M.face.alphaTest = 0.5;
  // vertex-coloured materials that the baked (merged) meshes use for plain-colour parts
  const [wv, wr] = carbonWeave();
  M.vcarbon = paint(0xffffff, { vertexColors: true, clearcoat: 0.7, clearcoatRoughness: 0.12, map: wv, roughnessMap: wr }, 0.9, 0.35, 0.45);
  M.vmatte = mat(0xffffff, 0.82, 0.05, { vertexColors: true });
  M.susp = mat(0x15161a, 0.8, 0.1);                   // uprights and ducts (folded into vmatte)
  return M;
}

function add(parent, geo, m, x = 0, y = 0, z = 0, shadow = false) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  parent.add(mesh);
  return mesh;
}

// The wheel texture's hub and rim lip, as flat uv patches for the nut and the valve stem (merged into the face).
const UV_HUB = [0.5 + 15 / 256, 0.5], UV_RIM = [0.5 + 79 / 256, 0.5], UV_LIP = [0.5 + 76 / 256, 0.5];

export function buildCarMesh(livery) {
  const root = new THREE.Group();
  const g = new THREE.Group(); root.add(g);           // sprung mass: pitches and rolls on the suspension
  const G = shared(), M = sharedMats();
  const num = raceNumber(livery);
  const grime = { value: 0 };                          // lower panels get dirtier with damage and laps
  const dmgZ = { value: new THREE.Vector4() };         // DAMAGE VISUALS: dents + scratches per zone (front, rear, left, right)
  const body = addGrime(paint(0xffffff, { map: bodyTexture(livery, num), bumpMap: bodyBump(), bumpScale: 1.2 }), grime, 0.1, 0.4, dmgZ);
  const podM = addGrime(paint(0xffffff, { map: podTexture(livery), bumpMap: podBump(), bumpScale: 1.2 }), grime, 0.16, 0.44, dmgZ);
  // plain-colour parts are built with these stand-in materials, then baked into vertex-coloured meshes
  const main = mat(livery.main), accent = mat(livery.accent), helmetM = mat(livery.helmet), suit = mat(livery.main);
  const vpaint = addGrime(paint(0xffffff, { vertexColors: true }), grime, 0.1, 0.45, dmgZ);   // per car (grime is per car)
  const C = (h) => new THREE.Color(h);
  const vmap = new Map([
    [main, [vpaint, C(livery.main)]], [accent, [vpaint, C(livery.accent)]], [helmetM, [vpaint, C(livery.helmet)]],
    [M.glass, [vpaint, C(0x8fa6bb)]], [M.titanium, [vpaint, C(0x9a8f86)]], [M.mirror, [vpaint, C(0x16191c)]], [M.mirrorSky, [vpaint, C(0x3c4a5c)]],
    [M.knobR, [M.vmatte, C(0xd0302a)]], [M.knobY, [M.vmatte, C(0xe8b820)]], [M.knobB, [M.vmatte, C(0x2f6fd8)]], [M.knobW, [M.vmatte, C(0xdadada)]],
    [M.alc, [M.vmatte, C(0x1a1b1e)]],
    [M.carbon, [M.vcarbon, C(0x0f1114)]], [M.carbon2, [M.vcarbon, C(0x1a1c20)]],
    [suit, [M.vmatte, C(livery.main)]], [M.glove, [M.vmatte, C(0x1e2024)]], [M.tyre, [M.vmatte, C(0x141414)]],
    [M.caliper, [M.vmatte, C(0x2c2f35)]], [M.susp, [M.vmatte, C(0x15161a)]], [M.visor, [M.visor, null]],
  ]);
  const numTex = numberTexture(num, livery);
  // race numbers on the fin are lit panels: they glow a little after dark (see setRainLights' night)
  const decal = paint(0xffffff, { map: numTex, emissive: 0xffffff, emissiveMap: numTex, emissiveIntensity: 0,
    transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

  // ---- chassis ----
  add(g, G.body, body, 0, 0, 0, true);
  add(g, G.airbox, body, 0, 0, 0, true);
  add(g, G.intake, M.hole, -0.415, 0.905, 0);
  add(g, G.fin, body, 0, 0, 0, true);
  add(g, G.floor, M.carbon, 0, 0, 0, true);
  add(g, G.diffuser, M.carbon, 0, 0, 0);
  for (const z of [-0.45, -0.2, 0.2, 0.45]) add(g, G.diffFence, M.carbon, 0, 0, z);
  for (const s of [-1, 1]) {
    const pod = add(g, G.pod, podM, 0, 0, 0, true); pod.scale.z = s;
    add(g, G.podInlet, M.hole, 0.885, 0.375, s * 0.53);
    // louvred cooling exit on the falling rear of the sidepod: dark recess, raked fins
    const lb = add(g, G.louvreBase, M.hole, -0.5, 0.449, s * 0.47); lb.rotation.z = 0.17;
    const lf = add(g, G.louvreFins, M.carbon2, -0.5, 0.449, s * 0.47); lf.rotation.z = 0.17;
    // bargeboards ahead of the sidepod
    add(g, G.barge, M.carbon, 0, 0, s * 0.585, true);
    const bv = add(g, G.bargeVane, M.carbon2, 0, 0, s * 0.665); bv.rotation.y = -s * 0.12;
    // mirrors on stalks, glass facing the driver
    const st = new THREE.Mesh(ROD, M.carbon); rodBetween(st, V(0.6, 0.6, s * 0.3), V(0.62, 0.73, s * 0.47), 0.012); g.add(st);
    add(g, G.mirror, main, 0.63, 0.75, s * 0.5);
    add(g, G.mirrorSky, M.mirrorSky, 0.588, 0.75, s * 0.5);
    add(g, G.mirrorRoad, M.mirror, 0.588, 0.75, s * 0.5);
    // nose pylons down to the front wing
    add(g, G.fwPylon, M.carbon, 2.33, 0.08, s * 0.07);
  }
  // onboard camera pod on the airbox
  add(g, G.camBlade, M.carbon, -0.6, 0.975, 0);
  add(g, G.camPod, M.carbon2, -0.6, 1.03, 0, true);
  add(g, G.camLens, M.hole, -0.524, 1.03, 0);
  // cockpit: padded rim and dark opening
  add(g, G.cockpitHole, M.hole, 0.02, 0.622, 0);
  add(g, G.cockpitRim, M.carbon, 0.02, 0.63, 0);
  add(g, G.halo, M.carbon2, 0, 0, 0, true);
  add(g, G.haloPillar, M.carbon2, 0, 0, 0);
  // race number on both sides of the fin (the nose number is painted into the body texture)
  for (const s of [-1, 1]) {
    const fd = add(g, G.decalFin, decal, -1.38, 0.79, s * 0.0085);
    if (s < 0) fd.rotation.y = Math.PI;
  }

  // ---- front wing (group pivots at its rear attach point; drooped / hidden by damage) ----
  const fw = new THREE.Group(); fw.position.set(2.36, 0.09, 0);
  add(fw, G.fwMain, M.carbon, 0.26, 0.0, 0, true);
  for (const s of [-1, 1]) {
    add(fw, G.fwFlap1, accent, 0.13, 0.07, s * 0.6);
    add(fw, G.fwFlap2, M.carbon, 0.02, 0.13, s * 0.63);
    add(fw, G.fwPlate, main, 0, 0, s * 0.96, true);
  }
  g.add(fw);

  // ---- rear wing, beam wing, exhaust, lights ----
  // the upper rear wing and its endplates are their own group (it can be knocked off); beam wing stays
  const rw = new THREE.Group(); g.add(rw);
  add(rw, G.rwMain, M.carbon, -2.54, 0.84, 0, true);
  add(rw, G.rwFlap, accent, -2.63, 0.97, 0, true);
  add(g, G.rwBeam, M.carbon, -2.44, 0.5, 0);
  for (const s of [-1, 1]) { add(rw, G.rwPlate, main, 0, 0, s * 0.5, true); add(rw, G.rwPlateStripe, accent, 0, 0, s * 0.5); }
  add(g, G.rwPylon, M.carbon, 0, 0, 0);
  const pipe = add(g, G.exhaust, M.pipe, -2.33, 0.6, 0); pipe.scale.x = 1.6;
  add(g, G.exhaustBore, M.hole, -2.455, 0.6, 0);
  // lamps: one material (and one draw call) for the tail / rain lamp and both headlights (vehicleDetail.js)
  const lightMat = lampMaterial(shiny);
  lightMat.emissiveIntensity = 0.6;
  add(g, G.tailHousing, M.carbon2, -2.365, 0.42, 0);
  add(g, G.tailLens, lightMat, -2.392, 0.42, 0);
  for (const s of [-1, 1]) {
    add(g, G.headLens, lightMat, 0.889, 0.452, s * 0.53);
    add(g, G.headHood, M.carbon2, 0.885, 0.483, s * 0.53);
  }
  // rain lights: LED strips on the endplate trailing edges, off until setRainLights(true)
  const [lampMap, lampMask] = lampTextures();
  const rainMat = new THREE.MeshStandardMaterial({ color: 0x2a0808, map: lampMap, emissive: 0xff0d06, emissiveMap: lampMask, emissiveIntensity: 0, roughness: 0.3 });
  for (const s of [-1, 1]) add(rw, G.rainLight, rainMat, -2.655, 0.84, s * 0.5);
  // soft light glows (Medium / High, after dark, braking or in the rain): headlights, tail lamp, rain lights
  const glow = makeGlow([[0.91, 0.455, 0.53, 1, 0, 0, 0.34], [0.91, 0.455, -0.53, 1, 0, 0, 0.34],
    [-2.41, 0.42, 0, -1, 0, 0, 0.6], [-2.68, 0.84, 0.5, -1, 0, 0, 0.4], [-2.68, 0.84, -0.5, -1, 0, 0, 0.4]]);
  g.add(glow);

  // ---- wheels ----
  // Each front wheel: pivot (steer) -> squash (loaded tyre) -> spinner. The two rear wheels share one axle group
  // (same spin, no steer). The tyre is round, so it sits on the squash (not spinning); the spinner carries the
  // faces with nut and valve (one mesh), the motion-blur faces and the brake discs. Wheels stay on the root;
  // the wishbones ride on the sprung body (the motion is a centimetre or two).
  const blurMat = new THREE.MeshStandardMaterial({ map: wheelBlurTexture(), transparent: true, opacity: 0, depthWrite: false, roughness: 0.7, metalness: 0.3 });
  const [dTex, dHeat] = discTextures();
  const discMat = new THREE.MeshStandardMaterial({ map: dTex, emissive: 0xff5a14, emissiveMap: dHeat, emissiveIntensity: 0, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
  const wheels = [];
  const wheelParts = (pivot, squash, spin, z0, w, s, front) => {
    add(squash, front ? G.tyreF : G.tyreR, M.tyre, 0, 0, z0, true);
    const zo = z0 + s * (w / 2 + 0.002);
    const outer = add(spin, G.sideRing, M.face, 0, 0, zo); if (s < 0) outer.rotation.y = Math.PI;
    const spokes = add(spin, G.spokes, M.face, 0, 0, zo - s * G.DISH); if (s < 0) spokes.rotation.y = Math.PI;
    const barrel = add(spin, G.barrel, M.face, 0, 0, zo - s * G.DISH / 2); barrel.userData.uv = UV_RIM;
    if (s < 0) barrel.rotation.y = Math.PI;
    add(spin, G.lip, M.face, 0, 0, zo).userData.uv = UV_LIP;
    const inner = add(spin, G.face, M.face, 0, 0, z0 - s * (w / 2 + 0.002)); if (s > 0) inner.rotation.y = Math.PI;
    const blur = add(spin, G.face, blurMat, 0, 0, z0 + s * (w / 2 + 0.006)); if (s < 0) blur.rotation.y = Math.PI;
    blur.renderOrder = 1;
    add(spin, G.valve, M.face, 0, 0.222, z0 + s * (w / 2 + 0.012)).userData.uv = UV_RIM;
    const disc = add(spin, G.disc, discMat, 0, 0, z0 + s * (w / 2 - 0.085)); if (s < 0) disc.rotation.y = Math.PI;
    add(spin, G.nut, M.face, 0, 0, z0 + s * (w / 2 - 0.012)).userData.uv = UV_HUB;
    const cal = add(squash, G.caliper, M.caliper, -0.11, 0.11, z0 + s * (w / 2 - 0.075)); cal.rotation.z = -0.785;
    add(pivot, G.upright, M.susp, 0, 0, z0 - s * (w / 2 + 0.04));
    if (front) add(pivot, G.duct, M.susp, -0.02, 0.02, z0 - s * (w / 2 + 0.06));
  };
  const wishbones = (x, z, w, front) => {
    const s = Math.sign(z), hubZ = s * (Math.abs(z) - w / 2 - 0.05), cz = s * (front ? 0.17 : 0.16);
    const arms = [
      [V(x + 0.28, R + 0.15, cz), V(x, R + 0.11, hubZ)], [V(x - 0.24, R + 0.15, cz), V(x, R + 0.11, hubZ)],
      [V(x + 0.3, R - 0.1, cz), V(x, R - 0.13, hubZ)], [V(x - 0.26, R - 0.1, cz), V(x, R - 0.13, hubZ)],
      [V(x, R - 0.11, hubZ * 0.97), V(x - 0.12, R + 0.24, cz)],
      [V(x + (front ? 0.08 : -0.1), R - 0.0, cz), V(x + (front ? 0.08 : -0.1), R - 0.01, hubZ)],
    ];
    for (const [a, b] of arms) { const m = new THREE.Mesh(ROD, M.carbon2); rodBetween(m, a, b, 0.016); g.add(m); }
  };
  const axle = (x, zc) => {
    const pivot = new THREE.Group(); pivot.position.set(x, R, zc);
    const squash = new THREE.Group(); squash.scale.set(1, 0.986, 1.035); squash.position.y = -0.005; pivot.add(squash);
    const spin = new THREE.Group(); squash.add(spin);
    root.add(pivot);
    return { pivot, squash, spin };
  };
  // Medium / High: each wheel corner's baked matte mesh (tyre, upright, caliper) gets its own material with the
  // tyre wear shader, in place of the shared matte one, so the draw calls stay the same
  const wearOn = quality().level !== 'low';
  const finish = (a, w) => {
    const m = bake(a.spin, vmap);
    let wear = null, vm = vmap;
    if (wearOn) {
      wear = tyreWearMaterial(R * 0.986, (w / 2) * 1.035, -0.005);
      vm = new Map(vmap);
      vm.set(M.tyre, [wear, TYRE_MARK]); vm.set(M.caliper, [wear, C(0x2c2f35)]); vm.set(M.susp, [wear, C(0x15161a)]);
    }
    bake(a.pivot, vm, true);
    m.get(M.face)[0].castShadow = true;   // wheel faces fill the tyre ring in the shadow (the tyre already casts)
    return { face: m.get(M.face)[0], blur: m.get(blurMat)[0], wear };
  };
  for (const z of [0.85, -0.85]) {
    const a = axle(XF, z);
    wheelParts(a.pivot, a.squash, a.spin, 0, 0.3, Math.sign(z), true);
    wishbones(XF, z, 0.3, true);
    const f = finish(a, 0.3);
    wheels.push({ pivot: a.pivot, spin: a.spin, front: true, face: f.face, blur: f.blur, valve: f.face, wear: f.wear });
  }
  // each rear wheel has its own pivot too, so a damaged corner can camber or come off on its own
  for (const z of [0.8, -0.8]) {
    const a = axle(XR, z);
    wheelParts(a.pivot, a.squash, a.spin, 0, 0.4, Math.sign(z), false); wishbones(XR, z, 0.4, false);
    const f = finish(a, 0.4);
    wheels.push({ pivot: a.pivot, spin: a.spin, front: false, face: f.face, blur: f.blur, valve: f.face, wear: f.wear });
  }
  for (const w of wheels) w.blur.visible = false;

  // ---- driver ----
  const driver = new THREE.Group(); g.add(driver);
  add(driver, G.shoulders, suit, -0.3, 0.66, 0, true);
  add(driver, G.collar, M.carbon, -0.27, 0.74, 0);
  // cockpit padding (baked with the driver's matte parts: no extra draw call)
  for (const s of [-1, 1]) add(driver, G.headrest, M.alc, -0.33, 0.655, s * 0.2);
  add(driver, G.dashPad, M.alc, 0.42, 0.63, 0);
  const helmet = new THREE.Group(); helmet.position.set(-0.24, 0.88, 0); driver.add(helmet);
  add(helmet, G.helmet, helmetM, 0, 0, 0, true);
  add(helmet, G.visor, M.visor);
  add(helmet, G.hStripe, accent);
  const hs2 = add(helmet, G.hStripe2, accent, 0, 0, 0.04); const hs3 = add(helmet, G.hStripe2, accent, 0, 0, -0.04);
  hs2.scale.set(0.98, 0.98, 1); hs3.scale.set(0.98, 0.98, 1);
  add(helmet, G.spoiler, accent, -0.15, 0.08, 0).rotation.z = 0.35;
  // steering wheel with grips and a small display; the gloves hold it
  const swT = new THREE.Group(); swT.position.set(0.34, 0.64, 0); swT.rotation.z = -0.35; driver.add(swT);
  const sw = new THREE.Group(); swT.add(sw);          // turns about the column
  add(sw, G.wheelRim, M.carbon);
  // live display (gear + rev lights): a per-car window into a shared atlas
  const dispTex = displayTexture();
  const screenMat = dispTex ? shiny(new THREE.MeshStandardMaterial({ color: 0x000000, map: dispTex, emissive: 0xffffff, emissiveMap: dispTex,
    emissiveIntensity: 1.15, roughness: 0.08, metalness: 0.3 }), 0.5) : M.screen;
  add(sw, G.screenBezel, M.carbon2, -0.016, 0.012, 0);
  add(sw, G.screen, screenMat, -0.0215, 0.012, 0);
  for (const [z, y, m] of [[0.032, -0.036, M.knobR], [-0.032, -0.036, M.knobY], [0.066, -0.03, M.knobW], [-0.066, -0.03, M.knobW]]) add(sw, G.knob, m, -0.022, y, z);
  for (const [z, y, m] of [[0.072, 0.03, M.knobB], [-0.072, 0.03, M.knobR], [0.072, 0.008, M.knobW], [-0.072, 0.008, M.knobY], [0, -0.045, M.knobB]]) add(sw, G.button, m, -0.02, y, z);
  for (const s of [-1, 1]) add(sw, G.paddle, M.carbon2, 0.02, 0.0, s * 0.07).rotation.y = s * 0.2;
  const gloves = [];
  for (const s of [-1, 1]) {
    add(sw, G.grip, M.carbon, -0.005, 0, s * 0.115);
    // glove marker (poseArms aims the forearm at it); its mesh is baked into the steering wheel
    const gm = new THREE.Object3D(); gm.position.set(-0.02, 0.0, s * 0.115); sw.add(gm);
    add(gm, G.glove, M.glove);
    gloves.push(gm);
  }
  // arms: shoulder -> elbow -> glove, re-aimed as the wheel turns. The four rods share one mesh whose
  // vertices poseArms rewrites; up / lo are the (invisible) transforms it reads.
  const armParts = [-1, 1].map((s) => ({ s, up: new THREE.Object3D(), lo: new THREE.Object3D() }));
  const armGeo = mergeGeos([0, 1, 2, 3].map(() => [ROD, null, C(livery.main), null]));
  const armMesh = new THREE.Mesh(armGeo, M.vmatte); armMesh.userData.keep = true; armMesh.frustumCulled = false;
  driver.add(armMesh);
  bake(helmet, vmap, true);
  bake(sw, vmap, false);
  bake(fw, vmap, true);
  bake(rw, vmap, true);
  bake(driver, vmap, true);
  bake(g, vmap);

  const d = root.userData;
  d.wheels = wheels;
  d.frontWing = fw;
  d.rearLight = lightMat;
  d.rainLight = rainMat;
  d.steeringWheel = sw; d.steeringTilt = swT;
  d.gloves = gloves;
  d.arms = armParts; d.armMesh = armMesh;
  d.number = num;
  d.sprung = g; d.helmet = helmet;
  // detachable parts (hidden when c.partsLost[name]; onPartLost fires once with the part's world matrix)
  // wheels: [FR, FL, RR, RL] (+Z is the car's right)
  d.rearWing = rw;
  d.parts = { frontWing: fw, rearWing: rw, wheelFR: wheels[0].pivot, wheelFL: wheels[1].pivot, wheelRR: wheels[2].pivot, wheelRL: wheels[3].pivot };
  d.lost = { frontWing: false, rearWing: false, wheelFR: false, wheelFL: false, wheelRR: false, wheelRL: false };
  d.motion = new BodyMotion('car', XF - XR);
  d._fire = 0;                                         // parts lost this frame (bits), hook fired after posing
  d.head = { x: 0, z: 0, kick: 0 };                    // driver head offset (m), for a cockpit camera
  d.helmetBase = helmet.position.clone();
  d._imp = null; d._impSev = 0; d._kick = null; d._kseq = 0; d._hc = 0; d._vy = 0;
  d.blurMat = blurMat; d.discMat = discMat; d.numMat = decal; d.grime = grime;
  d.glow = glow; d.disp = dispTex; d.screenMat = screenMat;
  d.dmgZ = dmgZ.value; d.zone = [0, 0, 0, 0];            // DAMAGE VISUALS: shown / accumulated zone damage
  d.phase = (num % 7) * 0.13;
  Object.assign(d, { _t: null, _v: 0, _ax: 0, _ay: 0, _heat: 0, _hy: 0 });
  poseArms(root, 0);
  return root;
}

const _g = new THREE.Vector3(), _sh = new THREE.Vector3(), _el = new THREE.Vector3();
const _v3 = new THREE.Vector3(), _n3 = new THREE.Matrix3();
function poseArms(mesh, wheelAngle) {
  const d = mesh.userData;
  d.steeringWheel.rotation.x = wheelAngle;
  d.steeringWheel.updateMatrix(); d.steeringTilt.updateMatrix();
  const P = d.armMesh.geometry.attributes.position, N = d.armMesh.geometry.attributes.normal;
  const RP = ROD.attributes.position, RN = ROD.attributes.normal, n = RP.count;
  let k0 = 0;
  d.arms.forEach((a, k) => {
    _g.copy(d.gloves[k].position).applyMatrix4(d.steeringWheel.matrix).applyMatrix4(d.steeringTilt.matrix);
    _sh.set(-0.3, 0.68, a.s * 0.19);
    _el.set(0.0, 0.6, a.s * 0.25);
    rodBetween(a.up, _sh, _el, 0.045);
    rodBetween(a.lo, _el, _g, 0.038);
    for (const o of [a.up, a.lo]) {
      o.updateMatrix(); _n3.getNormalMatrix(o.matrix);
      for (let i = 0; i < n; i++) {
        _v3.fromBufferAttribute(RP, i).applyMatrix4(o.matrix); P.setXYZ(k0 + i, _v3.x, _v3.y, _v3.z);
        _v3.fromBufferAttribute(RN, i).applyMatrix3(_n3).normalize(); N.setXYZ(k0 + i, _v3.x, _v3.y, _v3.z);
      }
      k0 += n;
    }
  });
  P.needsUpdate = true; N.needsUpdate = true;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth01 = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
// Wheel faces cross-fade to the motion-blurred face between these speeds (m/s; ~100 -> 140 km/h).
export const BLUR_V0 = 28, BLUR_V1 = 39;

// Detachable parts. partHooks.onPartLost(car, part, worldMatrix) is called once when a part comes off, with the
// part group's world matrix just before it is hidden (copy it: the matrix object is reused). Debris (effects)
// sets the hook; the mesh only hides the part, and shows it again when c.partsLost clears (repair).
export const PART_NAMES = ['frontWing', 'rearWing', 'wheelFR', 'wheelFL', 'wheelRR', 'wheelRL'];
export const partHooks = { onPartLost: null };
export function setPartLostHook(fn) { partHooks.onPartLost = fn; }
const WHEEL_SIDE = [1, -1, 1, -1], WHEEL_FRONT = [1, 1, -1, -1];
// Which corner an impact landed on (c.impact.part), or -1: accepts 'wheelFL', 'front-left wheel', 'FL', ...
export function cornerOf(part) {
  if (!part || typeof part !== 'string') return -1;
  const p = part.toLowerCase();
  if (/(^|[^a-z])fr($|[^a-z])|wheelfr|front.?right/.test(p)) return 0;
  if (/(^|[^a-z])fl($|[^a-z])|wheelfl|front.?left/.test(p)) return 1;
  if (/(^|[^a-z])rr($|[^a-z])|wheelrr|rear.?right/.test(p)) return 2;
  if (/(^|[^a-z])rl($|[^a-z])|wheelrl|rear.?left/.test(p)) return 3;
  return -1;
}
// Impact severity 0..1 from the shared contract (sev), the old {strength}, or vn.
const sevOf = (imp) => (imp.sev !== undefined ? imp.sev : imp.vn !== undefined ? clamp((imp.vn - 1.5) / 28.5, 0, 1) : imp.strength || 0);

// DAMAGE VISUALS: spread a hit of severity sev over the zones [front, rear, left, right]. part (impact.js partOf)
// when known, else the direction of the contact in the car frame (f + forward, l + right).
const NO_PARTS = {};
const PART_ZONE = { nose: [1, 0, 0, 0], rear: [0, 1, 0, 0], sidepodL: [0, 0, 1, 0], sidepodR: [0, 0, 0, 1],
  wheelFL: [0.7, 0, 0.6, 0], wheelFR: [0.7, 0, 0, 0.6], wheelRL: [0, 0.7, 0.6, 0], wheelRR: [0, 0.7, 0, 0.6] };
export function addZoneDamage(zone, part, f, l, sev) {
  const w = PART_ZONE[part] || [Math.max(0, f), Math.max(0, -f), Math.max(0, -l), Math.max(0, l)];
  const amt = clamp(sev * 1.7, 0, 1);
  for (let k = 0; k < 4; k++) zone[k] = Math.min(1, zone[k] + amt * w[k]);
  return zone;
}
export function updateCarMesh(mesh, c) {
  mesh.position.set(c.x, c.airY || 0, c.z);
  mesh.rotation.y = -c.h;
  const d = mesh.userData;
  // ---- detachable parts: hide what is lost (fire the hook once), show again after a repair ----
  const wd = c.wingDamage || 0, pl = c.partsLost;
  for (let k = 0; k < PART_NAMES.length; k++) {
    const name = PART_NAMES[k];
    const lost = !!(pl && pl[name]) || (k === 0 && wd >= 0.9);
    if (lost === d.lost[name]) continue;
    // the debris hook fires once per real loss on a live car (not on replay / podium proxies), after posing
    if (lost && !c.replay) d._fire |= 1 << k;
    d.lost[name] = lost; d.parts[name].visible = !lost;
  }
  d.frontWing.rotation.z = -wd * 0.35;          // a damaged wing droops
  d.frontWing.rotation.x = wd * 0.25;
  // ---- wheels: steer, spin; a bent corner cambers 10-20 deg, toes out and wobbles at wheel-rotation rate ----
  // c.wheelBend [FR, FL, RR, RL] 0..1 is recorded by replay; live cars build it from impacts (below) and
  // c.wheelDamage (physics or test override); impact.js fixParts straightens it on a repair
  if (!c.wheelBend) c.wheelBend = [0, 0, 0, 0];
  const wb = c.wheelBend, wdArr = Array.isArray(c.wheelDamage) ? c.wheelDamage : null;
  if (!c.replay) {
    if ((c.damage || 0) < 0.02 && !(pl && (pl.wheelFR || pl.wheelFL || pl.wheelRR || pl.wheelRL))) wb.fill(0);   // repaired
    if (wdArr) for (let k = 0; k < 4; k++) wb[k] = Math.max(wb[k], clamp(wdArr[k] || 0, 0, 1));
  }
  for (let k = 0; k < 4; k++) {
    const w = d.wheels[k];
    const bend = clamp(wb[k] || 0, 0, 1);
    const wob = bend * 0.05 * Math.sin(c.wheelRot || 0);
    w.pivot.rotation.y = (w.front ? -c.steer : 0) + WHEEL_SIDE[k] * bend * 0.12 + wob;
    w.pivot.rotation.x = -WHEEL_SIDE[k] * bend * 0.3 + wob * 0.6;
    w.spin.rotation.z = -c.wheelRot;
  }
  const brake = c.input?.brake || 0;
  d.rearLight.emissiveIntensity = brake > 0.1 ? 3.5 : 0.6;
  const wa = Math.max(-1.6, Math.min(1.6, (c.steer || 0) * 5));
  if (Math.abs(wa - (d._wa || 0)) > 0.01) { d._wa = wa; poseArms(mesh, wa); }

  // time step from the car's own sim clock (0 while parked in the menu or paused)
  const t = c.t || 0;
  let dt = d._t === null ? 0 : t - d._t;
  const mo = d.motion;
  // time went backward or jumped (R reset, replay seek): settle the springs instead of carrying stale motion
  if (d._t !== null && (dt < 0 || dt > 0.25)) { mo.reset(); d._ax = 0; d._ay = 0; d._v = c.v || 0; d._vy = c.vy || 0; d._hc = c.hitCool || 0; }
  d._t = t;
  if (!(dt > 0) || dt > 0.25) dt = 0;
  const v = c.v || 0, sp = Math.abs(v);
  // ---- impacts: kick the suspension and the driver's head ----
  // Sources, newest contract first: c.kick {pitch, roll, head} (rad/s, from physics), c.impact {sev | vn |
  // strength, x/z or nx/nz, part} when the mesh sees it before it is consumed, else a new hit flagged by
  // c.hitCool rising with its speed in c.lastHit. The push direction falls back to the velocity change.
  const imp = (c.impact || c.meshImpact);
  let fresh = false, sev = 0, dx = 0, dz = 0;
  if (!imp) d._imp = null;
  else if (imp !== d._imp || sevOf(imp) !== d._impSev) {
    d._imp = imp; d._impSev = sev = sevOf(imp); fresh = true;
    if (imp.x !== undefined && imp.z !== undefined) { dx = c.x - imp.x; dz = c.z - imp.z; }
    else if (imp.nx !== undefined) { dx = imp.nx; dz = imp.nz; }
    // a heavy hit on a wheel bends that corner (band Heavy starts at vn 12 m/s, sev ~0.37)
    const corner = cornerOf(imp.part);
    if (corner >= 0 && sev > 0.36 && !c.replay) c.wheelBend[corner] = Math.max(c.wheelBend[corner], clamp((sev - 0.36) / 0.4 + 0.35, 0, 1));
  }
  const hc = c.hitCool || 0;
  if (!fresh && hc > d._hc + 1e-6 && (c.lastHit || 0) > 1.5) { fresh = true; sev = clamp((c.lastHit - 1.5) / 28.5, 0, 1); }
  d._hc = hc;
  // c.kick contract (impact.js): pitch rad/s + nose down, roll rad/s + right side down, head lateral m/s + right;
  // it decays in physics, so apply it once per c.kickSeq (or per new object when there is no sequence)
  const kk = c.kick;
  const kickNew = !!kk && (c.kickSeq !== undefined ? c.kickSeq !== d._kseq : kk !== d._kick);
  if (kickNew) { d._kick = kk; d._kseq = c.kickSeq; }
  if (fresh || kickNew) {
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    let lx = dx * ch + dz * sh, lz = -dx * sh + dz * ch;
    if (Math.hypot(lx, lz) < 1e-6) { lx = v - d._v; lz = (c.vy || 0) - d._vy; }    // impulse direction = dv
    if (Math.hypot(lx, lz) < 1e-3) { lx = -1; lz = 0; }
    const L = Math.hypot(lx, lz); lx /= L; lz /= L;
    if (fresh && !c.replay && sev > 0.03) addZoneDamage(d.zone, imp && imp === d._imp ? imp.part : null, -lx, -lz, sev);
    if (kickNew) {
      // our pitch is + nose up: negate; roll + right side down is our + (top toward +Z)
      mo.front.kick(-(kk.pitch || 0) * mo.wb * 0.5); mo.rear.kick((kk.pitch || 0) * mo.wb * 0.5);
      mo.rollS.kick(kk.roll || 0);
      mo.hz.kick(kk.head || 0); mo.hx.kick(-lx * 0.6 * Math.max(sev, Math.abs(kk.head || 0)));
    } else if (sev > 0.05) mo.kick(sev, lx, lz);
  }
  if (dt > 0) {
    // ---- suspension springs (springs.js, sim clock): dive under braking, squat on throttle, roll to the
    // outside of the corner; the driver's head is pushed out by the lateral g and forward on the brakes ----
    const ax = clamp((v - d._v) / dt, -60, 30), ay = clamp(c.ay !== undefined ? c.ay : v * (c.yawRate || 0), -60, 60);
    const k = 1 - Math.exp(-dt * 20);                   // light filter: one-step spikes from the finite difference
    d._ax += (ax - d._ax) * k; d._ay += (ay - d._ay) * k;
    mo.step(d._ax, d._ay, dt);
    // ---- brakes heat up with hard braking at speed and cool over ~1.5 s ----
    const heatIn = brake * clamp((sp - 12) / 40, 0, 1);
    d._heat = heatIn > 0.05 ? Math.min(1, d._heat + heatIn * 1.3 * dt) : Math.max(0, d._heat - dt / 1.5);
    // ---- the driver looks into the corner; the head is pushed out by the lateral g ----
    const hy = -clamp((c.steer || 0) * 2.5 + d._ay * 0.006, -0.42, 0.42);
    d._hy += (hy - d._hy) * (1 - Math.exp(-dt * 5));
  }
  d._v = v; d._vy = c.vy || 0;
  const sprung = d.sprung;
  // a missing wheel drops its corner onto the floor
  let sagP = 0, sagR = 0;
  for (let k = 0; k < 4; k++) if (d.lost[PART_NAMES[2 + k]]) { sagP += WHEEL_FRONT[k] * 0.035; sagR += WHEEL_SIDE[k] * 0.045; }
  sprung.rotation.z = clamp(mo.pitch, -0.06, 0.06) - sagP;
  sprung.rotation.x = clamp(mo.roll, -0.06, 0.06) + sagR;
  // DAMAGE: a badly damaged car (40%+) or a bent corner shimmies on its springs at speed, AI cars included
  const shim = Math.max(0, (c.damage || 0) - 0.4) * 0.03 + (wb[0] + wb[1] + wb[2] + wb[3]) * 0.006;
  if (shim > 0 && sp > 5) {
    const k = shim * clamp(sp / 30, 0, 1);
    sprung.rotation.x += k * Math.sin(t * 13.7 + (c.pullDir || 1)); sprung.rotation.z += k * 0.5 * Math.sin(t * 9.1);
  }
  sprung.position.y = clamp(mo.heave, -0.05, 0.05) - 0.012 * clamp(sp / 80, 0, 1);   // aero load pulls the car down at speed
  if (c.kerb && sp > 8) sprung.position.y += 0.012 * Math.sin(t * 94) * clamp(sp / 30, 0, 1);   // kerb chatter ~15 Hz
  // driver head: offset on its spring (4 Hz) and tilted with it; looks into the corner
  const hb = d.helmetBase;
  d.head.x = mo.headX; d.head.z = mo.headZ;
  d.helmet.position.set(hb.x + mo.headX, hb.y, hb.z + mo.headZ);
  d.helmet.rotation.set(clamp(mo.headZ * 2.2, -0.14, 0.14), d._hy, clamp(-mo.headX * 2.2, -0.14, 0.14));
  d.discMat.emissiveIntensity = Math.pow(d._heat, 1.5) * 4.5;

  // ---- wheels: cross-fade to the motion-blurred face (not on Low quality) ----
  const bk = quality().level === 'low' ? 0 : smooth01((sp - BLUR_V0) / (BLUR_V1 - BLUR_V0));
  d.blurMat.opacity = bk;
  for (const w of d.wheels) {
    w.blur.visible = bk > 0.01;
    w.face.visible = bk < 0.9;
    if (w.valve !== w.face) w.valve.visible = bk < 0.5;   // the valve stem is baked into the face mesh
  }

  // ---- rain light, lit numbers, grime ----
  const rp = rainPulse(t, d.phase);
  d.rainLight.emissiveIntensity = rp * 0.8;
  d.rainLight.color.setHex(RAIN.on ? 0x5a1010 : 0x2a0808);
  d.numMat.emissiveIntensity = RAIN.night * 0.45;
  // lamps: the tail lamp doubles as the rain light; headlights come up after dark and in the rain, the LED
  // running strips are always on
  const night = RAIN.night, head = clamp(night * 1.5 + (RAIN.on ? 0.45 : 0), 0, 1), braking = brake > 0.1;
  const L = d.rearLight.userData.lamp;
  // (kept below ~2.5: brighter saturated reds skew in the tone mapper; the glows carry the extra punch)
  if (L) { L.x = Math.max(braking ? 2.0 + 0.6 * night : 0.5 + 0.4 * night, rp * 0.9); L.y = 0.12 + 2.2 * head; L.z = 0.8 + 1.0 * head; }
  if (d.glow) {
    const gl = d.glow, tailG = braking ? 0.75 + 0.5 * night : 0.2 * night, rwOn = !d.lost.rearWing;
    const on = quality().level !== 'low' && (head > 0.02 || braking || RAIN.on || night > 0.05);
    gl.visible = on;
    if (on) {
      const hk = head * 0.85;
      setGlow(gl, 0, hk, hk * 0.93, hk * 0.8); setGlow(gl, 1, hk, hk * 0.93, hk * 0.8);
      const tk = Math.max(tailG, rp * 0.55);
      setGlow(gl, 2, tk, tk * 0.07, tk * 0.03);
      const rk = rwOn ? rp * 0.45 : 0;
      setGlow(gl, 3, rk, rk * 0.06, rk * 0.03); setGlow(gl, 4, rk, rk * 0.06, rk * 0.03);
    }
  }
  // steering-wheel display: gear and rev lights
  if (d.disp) { const gr = gearAndRpm(v, 'car'); setDisplay(d.disp, v < -0.3 ? -1 : sp < 0.3 ? 0 : gr.gear, (gr.rpm - 4500) / 7500); }
  // tyre wear, heat and flat spots on the tread (Medium / High)
  for (let k = 0; k < 4; k++) if (d.wheels[k].wear) poseTyreWear(d.wheels[k].wear, c.tyres, k ^ 1, c.wheelRot || 0, sp);
  // part-lost hook, now that the car is posed for this frame: debris starts where the part is drawn
  if (d._fire) {
    if (partHooks.onPartLost) for (let k = 0; k < PART_NAMES.length; k++) {
      if (!(d._fire & (1 << k))) continue;
      const grp = d.parts[PART_NAMES[k]];
      grp.updateWorldMatrix(true, false);
      partHooks.onPartLost(c, PART_NAMES[k], grp.matrixWorld);
    }
    d._fire = 0;
  }
  d.grime.value = clamp(0.12 + (c.damage || 0) * 0.7 + Math.max(0, c.laps || 0) * 0.09, 0, 0.8);   // a light film on the sills from the start
  // DAMAGE VISUALS: zone dents / scratches; a replay or a car with no recorded hits shows its overall damage
  const z = d.zone, dm = c.damage || 0;
  if (dm < (d._dmg0 || 0) - 0.05 && !c.replay) z.fill(0);   // a repair / reset took the damage away
  d._dmg0 = dm;
  const base = dm * 0.3, pl2 = c.partsLost || NO_PARTS;
  d.dmgZ.set(Math.max(z[0], base, pl2.frontWing ? 0.7 : pl2.frontEndplate ? 0.35 : 0), Math.max(z[1], base, pl2.rearWing ? 0.6 : 0),
    Math.max(z[2], base, pl2.sidepodL ? 0.85 : 0), Math.max(z[3], base, pl2.sidepodR ? 0.85 : 0));
  poseTyres(mesh, c, THREE);   // TYRES: a punctured tyre squashes, shreds and runs on the rim
}
