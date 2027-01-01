// Close-up vehicle detail shared by the car (and usable by the bike and truck): lamp units, light glows,
// the steering-wheel display and the tyre wear shader. Everything here is original artwork drawn on canvas;
// in Node (tests) the textures are null and only the scene graph is built.
//
//   lampMaterial()      one material for a vehicle's head and tail lamps: the lens glows in the atlas's own
//                       colours, and userData.lamp (Vector3: tail, head projectors, head running strip) sets the
//                       brightness of each part, so head and tail lamps share one draw call.
//   lampUv(geo, part)   remaps a geometry's 0..1 uvs into the 'head' or 'tail' cell of the lamp atlas.
//   makeGlow(spots)     soft additive light glows (one Points draw call per vehicle, Medium / High only), fading
//                       as the lamp turns away from the camera. setGlow(points, i, r, g, b) sets one spot.
//   displayTexture()    the steering-wheel screen: an atlas of gear x rev-light cells; setDisplay() picks one.
//   tyreWearMaterial()  per-wheel material for a baked wheel-corner mesh: the tyre (vertex colour pure blue)
//                       gets a slick tread that grains, picks up marbles on the shoulders, shows a flat spot and
//                       turns glossier when hot, from c.tyres; every other part keeps its vertex colour.
import * as THREE from '../vendor/three.module.js';

const hasDoc = () => typeof document !== 'undefined';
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

// ---------- lamps ----------
// Atlas 256 x 128: left half a headlight (smoked lens, three projector cells in chrome reflectors, an LED
// running strip along the top), right half a tail / rain lamp (a grid of red LEDs behind a dark red lens).
let LAMP = null;
export function lampTextures() {
  if (!hasDoc()) return [null, null];
  if (LAMP) return LAMP;
  const [c, x] = canvas(256, 128), [k, y] = canvas(256, 128);
  y.fillStyle = '#000'; y.fillRect(0, 0, 256, 128);
  // headlight
  x.fillStyle = '#0c0e12'; x.fillRect(0, 0, 128, 128);
  const lg = x.createLinearGradient(0, 0, 0, 128);
  lg.addColorStop(0, 'rgba(255,255,255,0.10)'); lg.addColorStop(0.5, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(255,255,255,0.05)');
  x.fillStyle = lg; x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#e9eef4'; x.fillRect(6, 10, 116, 16);          // LED running strip
  y.fillStyle = 'rgb(0,0,255)'; y.fillRect(6, 10, 116, 16);
  for (let i = 0; i < 3; i++) {
    const cx = 24 + i * 40, cy = 76;
    const rg = x.createRadialGradient(cx - 5, cy - 6, 2, cx, cy, 19);   // chrome reflector bowl
    rg.addColorStop(0, '#f4f7fa'); rg.addColorStop(0.45, '#9aa2ac'); rg.addColorStop(0.8, '#4a5058'); rg.addColorStop(1, '#c8ced6');
    x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, 19, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#1a2230'; x.beginPath(); x.arc(cx, cy, 10, 0, Math.PI * 2); x.fill();   // projector lens
    x.fillStyle = 'rgba(255,255,255,0.8)'; x.beginPath(); x.arc(cx - 3, cy - 3, 3, 0, Math.PI * 2); x.fill();
    const mg = y.createRadialGradient(cx, cy, 2, cx, cy, 19);
    mg.addColorStop(0, 'rgb(0,255,0)'); mg.addColorStop(0.55, 'rgb(0,220,0)'); mg.addColorStop(1, 'rgb(0,40,0)');
    y.fillStyle = mg; y.beginPath(); y.arc(cx, cy, 19, 0, Math.PI * 2); y.fill();
  }
  x.strokeStyle = '#2a2e35'; x.lineWidth = 4; x.strokeRect(2, 2, 124, 124);          // bezel
  // tail / rain lamp
  x.fillStyle = '#2a0506'; x.fillRect(128, 0, 128, 128);
  y.fillStyle = 'rgb(70,0,0)'; y.fillRect(132, 4, 120, 120);
  for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) {
    const cx = 141 + q * 19, cy = 16 + r * 19;
    x.fillStyle = '#ff5a40'; x.beginPath(); x.arc(cx, cy, 5.5, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#ffd0b8'; x.beginPath(); x.arc(cx - 1.5, cy - 1.5, 2, 0, Math.PI * 2); x.fill();
    y.fillStyle = 'rgb(255,0,0)'; y.beginPath(); y.arc(cx, cy, 7, 0, Math.PI * 2); y.fill();
  }
  x.strokeStyle = '#151517'; x.lineWidth = 6; x.strokeRect(131, 3, 122, 122);
  LAMP = [tex(c), tex(k, false)];
  return LAMP;
}
const CELL = { head: [0.01, 0.01, 0.49, 0.99], tail: [0.51, 0.01, 0.99, 0.99] };
export function lampUv(geo, part) {
  const [u0, v0, u1, v1] = CELL[part] || CELL.tail, U = geo.attributes.uv;
  for (let i = 0; i < U.count; i++) U.setXY(i, u0 + (u1 - u0) * U.getX(i), v0 + (v1 - v0) * U.getY(i));
  return geo;
}
export function lampMaterial(env = null) {
  const [map] = lampTextures();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map, emissive: 0xffffff, roughness: 0.12, metalness: 0.25 });
  const lamp = new THREE.Vector3(0.6, 0, 0.6);   // tail, head, drl
  // the lens glows in its own colours: the atlas texel times the brightness of its part (tail cell, the head
  // cell's running strip, or its projectors)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = { value: lamp };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uLamp;')
      .replace('#include <emissivemap_fragment>', `#ifdef USE_MAP
        vec3 ltx = texture2D(map, vMapUv).rgb;
        float lk = vMapUv.x > 0.5 ? uLamp.x : (vMapUv.y > 0.78 && vMapUv.y < 0.93 ? uLamp.z : uLamp.y);
        totalEmissiveRadiance = ltx * lk;
      #endif`);
  };
  m.customProgramCacheKey = () => 'apexLamp2';
  m.userData.lamp = lamp;
  if (env) env(m, 0.8);
  return m;
}

// ---------- glows ----------
// spots: [[x, y, z, dx, dy, dz, size m]] in the parent's frame (d = the way the lamp faces).
let GLOW_MAT = null;
const _sz = new THREE.Vector2();
function glowMat() {
  if (GLOW_MAT) return GLOW_MAT;
  GLOW_MAT = new THREE.ShaderMaterial({
    uniforms: { uH: { value: 400 } },
    vertexShader: `
      attribute vec3 aDir; attribute float aSize; attribute vec3 color;
      uniform float uH; varying vec3 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * aDir);
        float f = clamp(dot(n, normalize(-mv.xyz)), 0.0, 1.0);
        vC = color * (0.02 + 0.98 * f * f);
        gl_PointSize = min(aSize * projectionMatrix[1][1] * uH / max(0.3, -mv.z), 512.0);
        gl_Position = projectionMatrix * mv;
        gl_Position.z -= 0.0015 * gl_Position.w;   // sits just in front of its lens
      }`,
    fragmentShader: `
      varying vec3 vC;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 7.0) + 0.35 * exp(-d * d * 60.0);
        gl_FragColor = vec4(vC * a, 1.0);
      }`,
    // additive colour, but the scene's alpha is left alone: the post pass reads alpha as its lit-pixel flag,
    // and alpha above 1 there skews the colour (teal halos)
    transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  return GLOW_MAT;
}
export function makeGlow(spots) {
  const n = spots.length, g = new THREE.BufferGeometry();
  const f = (k0, k1) => new Float32Array(spots.flatMap((s) => s.slice(k0, k1)));
  g.setAttribute('position', new THREE.BufferAttribute(f(0, 3), 3));
  g.setAttribute('aDir', new THREE.BufferAttribute(f(3, 6), 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(f(6, 7), 1));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const p = new THREE.Points(g, glowMat());
  p.frustumCulled = false; p.visible = false; p.renderOrder = 3;
  p.userData.keep = true; p.userData.glow = true;
  p.onBeforeRender = (r) => { r.getDrawingBufferSize(_sz); glowMat().uniforms.uH.value = _sz.y / 2; };
  return p;
}
export function setGlow(p, i, r, g, b) {
  const C = p.geometry.attributes.color;
  if (C.getX(i) === r && C.getY(i) === g && C.getZ(i) === b) return;
  C.setXYZ(i, r, g, b); C.needsUpdate = true;
}

// ---------- steering-wheel display ----------
// 10 columns (N, 1..8, R) x 6 rows (rev lights lit: 0, 2, 4, 6, 8, 10 of 10). Cell 96 x 48.
const DCOL = 10, DROW = 6, DW = 96, DH = 48;
let DISPLAY = null;
function displayAtlas() {
  if (!hasDoc()) return null;
  if (DISPLAY) return DISPLAY;
  const [c, x] = canvas(DCOL * DW, DROW * DH);
  const LED = ['#2bd14f', '#2bd14f', '#2bd14f', '#f0c419', '#f0c419', '#ee3030', '#ee3030', '#ee3030', '#4d7dff', '#4d7dff'];
  for (let r = 0; r < DROW; r++) for (let q = 0; q < DCOL; q++) {
    const ox = q * DW, oy = r * DH, lit = r * 2;
    x.fillStyle = '#040506'; x.fillRect(ox, oy, DW, DH);
    x.fillStyle = '#0b0e12'; x.fillRect(ox + 3, oy + 10, DW - 6, DH - 13);
    for (let k = 0; k < 10; k++) {
      x.fillStyle = k < lit ? LED[k] : '#15181c';
      x.fillRect(ox + 6 + k * 8.6, oy + 3, 6.5, 4.5);
    }
    x.fillStyle = q === 9 ? '#ff5a4a' : '#f4f6f8';
    x.font = 'bold 30px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(q === 0 ? 'N' : q === 9 ? 'R' : String(q), ox + DW / 2, oy + 30);
    // side readouts: small bars and figures (made-up, generic)
    x.font = 'bold 9px sans-serif'; x.textAlign = 'left'; x.fillStyle = '#8fd0ff';
    x.fillText('BB 56', ox + 6, oy + 20); x.fillStyle = '#c9f5a6'; x.fillText('T 3', ox + 6, oy + 34);
    x.textAlign = 'right'; x.fillStyle = '#ffd27a'; x.fillText('+0.2', ox + DW - 6, oy + 20);
    x.fillStyle = '#e6e6e6'; x.fillText('M 4', ox + DW - 6, oy + 34);
    x.fillStyle = '#20262d'; x.fillRect(ox + 6, oy + 40, DW - 12, 3);
    x.fillStyle = '#34c36a'; x.fillRect(ox + 6, oy + 40, (DW - 12) * (0.35 + 0.06 * q), 3);
  }
  DISPLAY = tex(c);
  return DISPLAY;
}
export function displayTexture() {
  const a = displayAtlas();
  if (!a) return null;
  const t = a.clone();
  t.repeat.set(1 / DCOL, 1 / DROW);
  t.offset.set(0, 1 - 1 / DROW);
  return t;
}
// gear: 0 N, 1..8, -1 reverse; rev 0..1
export function setDisplay(t, gear, rev) {
  if (!t) return;
  const col = gear < 0 ? 9 : Math.max(0, Math.min(8, gear | 0));
  const row = Math.max(0, Math.min(DROW - 1, Math.round(rev * (DROW - 1))));
  t.offset.set(col / DCOL, 1 - (row + 1) / DROW);
}

// ---------- tyre wear ----------
// Tyre geometry marker: parts baked with this vertex colour get the tread shader.
export const TYRE_MARK = new THREE.Color(0, 0, 1);
const TYRE_GLSL = `
  float tyH(vec2 p) { p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
  float tyN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(tyH(i), tyH(i + vec2(1.0, 0.0)), f.x), mix(tyH(i + vec2(0.0, 1.0)), tyH(i + vec2(1.0, 1.0)), f.x), f.y); }`;
// r: tyre radius, hw: half width (m), y0: the tyre centre's height in the baked mesh's frame
export function tyreWearMaterial(r, hw, y0 = 0, z0 = 0, axis = 'z') {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.05, vertexColors: true });
  const uTy = new THREE.Vector4(0, 0.25, 0, 0);    // wear, temp, flat, rotation (rad)
  const uTyB = new THREE.Vector4(0, r, hw, y0);    // speed blur 0..1, radius, half width, centre y
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTy = { value: uTy }; sh.uniforms.uTyB = { value: uTyB };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTyP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvTyP = ${axis === 'x' ? 'vec3(position.z, position.y, position.x)' : 'position'} - vec3(0.0, 0.0, ${z0.toFixed(4)});`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vTyP; uniform vec4 uTy, uTyB; float tyK; float tyRough;
        ${TYRE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        tyK = 0.0; tyRough = 0.82;
        #ifdef USE_COLOR
        tyK = step(0.9, vColor.b) * (1.0 - step(0.1, vColor.r));
        #endif
        if (tyK > 0.5) {
          vec2 q = vec2(vTyP.x, vTyP.y - uTyB.w);
          float rr = length(q), ang = atan(q.y, q.x) + uTy.w, ac = clamp(vTyP.z / uTyB.z, -1.0, 1.0);
          float tread = smoothstep(uTyB.y - 0.03, uTyB.y - 0.012, rr);
          float w = uTy.x, hot = smoothstep(0.42, 0.85, uTy.y), fl = uTy.z, blur = uTyB.x;
          float aa = clamp(1.4 - fwidth(ang * 90.0) * 1.2, 0.0, 1.0) * (1.0 - blur);
          vec3 col = vec3(0.021, 0.021, 0.022);
          // moulding: a faint mottle even on a new slick, and two thin wear-indicator grooves
          col *= 0.85 + 0.3 * mix(0.5, tyN(vec2(ang * 40.0, ac * 4.0)), aa);
          col = mix(col, vec3(0.006), tread * smoothstep(0.03, 0.0, abs(abs(ac) - 0.5)) * 0.8 * (1.0 - w));
          // graining: short torn ridges across the tread, growing with wear
          float gn = tyN(vec2(ang * 90.0, ac * 3.5)) * 0.55 + tyN(vec2(ang * 230.0, ac * 11.0)) * 0.45;
          float gw = smoothstep(0.04, 0.45, w) * tread;
          float grain = mix(0.4, smoothstep(0.5, 0.78, gn), aa) * gw;
          col = mix(col, vec3(0.05, 0.049, 0.048), grain * 0.7);
          col = mix(col, vec3(0.034, 0.033, 0.032), w * tread * 0.5);    // a worn tread turns dusty grey
          // marbles: lumps of picked-up rubber along both shoulders
          float shd = smoothstep(0.6, 0.95, abs(ac)) * tread;
          float mb = mix(0.3, smoothstep(0.6, 0.78, tyN(vec2(ang * 60.0, ac * 16.0))), aa) * shd * smoothstep(0.03, 0.35, w);
          col = mix(col, vec3(0.004), mb * 0.9);
          // flat spot: a glazed grey oval where the wheel locked
          float fa = abs(mod(ang + 2.0, 6.2831853) - 3.14159);
          float flatS = fl * tread * smoothstep(0.45, 0.1, fa);
          col = mix(col, vec3(0.09, 0.088, 0.085), flatS * 0.85);
          // heat: a hot tyre goes darker and glossy
          col *= 1.0 - 0.25 * hot * tread;
          diffuseColor.rgb = col;
          tyRough = mix(0.58, 0.86, w) * tread + 0.86 * (1.0 - tread);
          tyRough = mix(tyRough, 0.97, mb);
          tyRough = mix(tyRough, 0.38, flatS);
          tyRough -= 0.3 * hot * tread;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (tyK > 0.5) roughnessFactor = tyRough;`);
  };
  m.customProgramCacheKey = () => `apexTyre${axis}${z0.toFixed(3)}`;
  m.userData.ty = uTy; m.userData.tyB = uTyB;
  return m;
}
// Feed one wheel's tyre state to its material. ty: c.tyres, w: wheel index, rot: wheel angle, sp: speed m/s
export function poseTyreWear(m, ty, w, rot, sp) {
  if (!m) return;
  const u = m.userData.ty, b = m.userData.tyB;
  if (ty && w < ty.n) { u.x = ty.wear[w]; u.y = ty.temp[w]; u.z = ty.flat[w]; } else { u.x = 0; u.y = 0.25; u.z = 0; }
  u.w = rot || 0;
  b.x = Math.max(0, Math.min(1, (sp - 6) / 14));
}
