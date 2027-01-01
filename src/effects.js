// Particles for contact and tyres: sparks, tyre smoke, dust, and tumbling debris; exhaust heat haze and
// pops on lift-off and downshifts; spray (rooster tail + mist) behind every vehicle on a wet track;
// barrier responses (tyre stacks squash and stay pushed, plastic energy blocks shift back, guardrail
// spark trails, gravel dust plumes).
//
// API: new Effects(scene, theme); tyre(car) each physics step for cars (bikes: emitBikeFx in bikeMesh.js,
// which calls vehicle(car, true)); update(dt) each frame; setWet(k) with k 0..1 (track wetness, 0 = dry).
// impact(x, z, strength, color, opts) for a contact (opts: { y, band, barrier, nx, nz, vt, tx, tz }),
// partLost(car, part, worldMatrix) when a big part comes off, attachBarriers(world.feel) once per circuit.
// Every pool is a fixed-size ring buffer sized by the quality budget (sparks 200/400/600, smoke + dust
// 300/600/900, shards 16/48/96, big parts 2/6/12), and debris is instanced with one shared material:
// an impact allocates nothing, so 200 impacts leave the scene's child and material counts unchanged.
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';
import { gearAndRpm } from './audio.js';
import { VEHICLE_WET } from './carMesh.js';   // VFX: wet bodywork follows the track wetness

// extra = (seed 0..1 fixed per particle, age 0..1 over its life), shared by every particle shader.
const VERT = `
  attribute float size; attribute float alpha; attribute vec3 tint; attribute vec2 extra;
  varying float vA; varying vec3 vC; varying vec2 vX;
  void main() {
    vC = tint; vX = extra;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vA = alpha * smoothstep(0.8, 3.5, -mv.z);   // fade sprites the camera is about to fly through
    gl_PointSize = size * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
// uLight dims lit particles (smoke, dust, spray) at dusk and night; sparks and flames pass 1.
const FRAG = `
  uniform float uLight;
  varying float vA; varying vec3 vC; varying vec2 vX;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(vC * uLight, vA * smoothstep(0.5, 0.15, d));
  }`;
// VFX: billowing smoke (Medium / High). Each puff is a soft blob broken up by two octaves of value noise,
// turned by its own seed and slowly churning with age, lit a little brighter on top (sun from above) and
// thinner at the rim, so overlapping puffs read as a rolling cloud instead of a stack of discs.
const SMOKE_FRAG = `
  uniform float uLight, uTime;
  varying float vA; varying vec3 vC; varying vec2 vX;
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q);
    if (d > 0.5) discard;
    float a = vX.x * 6.2832 + vX.y * 1.3;
    vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
    vec2 o = vec2(vX.x * 37.0, vX.x * 11.0);
    float n = vnoise(r * 4.2 + o + vX.y * 0.9) * 0.62 + vnoise(r * 9.0 - o * 0.5 - vX.y * 1.7) * 0.38;
    float body = smoothstep(0.5, 0.08, d + (n - 0.5) * 0.34);
    float dens = body * (0.5 + 0.75 * n);
    float shade = 0.84 + 0.3 * (0.5 - q.y) + 0.12 * (n - 0.5);   // gl_PointCoord y runs down the screen
    gl_FragColor = vec4(vC * uLight * shade, clamp(vA * dens * 1.15, 0.0, 1.0));
  }`;
// VFX: exhaust flame. A soft, flickering teardrop of burning fuel: blue-white at the core, the tint (orange or
// blue) toward the edge, broken up by noise so a pop reads as a lick of flame rather than a disc.
const FLAME_FRAG = `
  varying float vA; varying vec3 vC; varying vec2 vX;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q);
    if (d > 0.5) discard;
    float a = atan(q.y, q.x);
    float edge = 0.38 + 0.1 * sin(a * 5.0 + vX.x * 40.0 + vX.y * 20.0) + 0.05 * sin(a * 11.0 - vX.x * 17.0);
    float k = smoothstep(edge, edge * 0.2, d);
    vec3 col = mix(vC, vec3(1.0, 0.95, 0.85), smoothstep(0.35, 0.95, k));
    gl_FragColor = vec4(col * (0.6 + 0.9 * k), vA * k);
  }`;
// VFX: sparks stretched along their motion relative to the camera (a ~1/28 s shutter), so a spark
// reads as a bright streak rather than a dot; hot white at the head, cooling to orange and red with age.
// uVp: drawing-buffer size in pixels, uCamV: camera velocity (world m/s, from onBeforeRender).
const STREAK_VERT = `
  attribute float size; attribute float alpha; attribute vec3 tint; attribute vec2 extra; attribute vec3 vel;
  uniform vec2 uVp; uniform vec3 uCamV;
  varying float vA; varying vec3 vC; varying vec2 vX; varying vec2 vDir; varying float vW;
  void main() {
    vC = tint; vX = extra;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec4 c0 = projectionMatrix * mv;
    vec4 c1 = projectionMatrix * modelViewMatrix * vec4(position - (vel - uCamV) * 0.036, 1.0);
    vec2 s0 = c0.xy / c0.w * 0.5 * uVp, s1 = c1.xy / max(c1.w, 0.05) * 0.5 * uVp;
    vec2 dl = s0 - s1;
    float len = min(length(dl), 90.0);
    float w = clamp(size * (300.0 / -mv.z) * 0.3, 1.5, 5.0);   // a spark is a thin hot thread, whatever its glow size
    float ps = max(w, len + w);
    vDir = len > 0.5 ? normalize(dl) * len / ps : vec2(0.0);
    vDir.y = -vDir.y;                           // gl_PointCoord y runs down
    vW = w / ps * 0.5;
    vA = alpha * smoothstep(0.6, 2.5, -mv.z) * clamp(w / max(len, w) * 2.2, 0.35, 1.0);   // long streaks spread their light
    gl_PointSize = ps;
    gl_Position = c0;
  }`;
const STREAK_FRAG = `
  varying float vA; varying vec3 vC; varying vec2 vX; varying vec2 vDir; varying float vW;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    // segment from the tail (-vDir / 2) to the head (+vDir / 2)
    vec2 a = -vDir * 0.5, b = vDir * 0.5, ab = b - a;
    float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
    float dist = length(p - (a + ab * t));
    float core = smoothstep(vW, vW * 0.25, dist);
    if (core <= 0.0) discard;
    float cool = vX.y;
    vec3 hot = mix(vec3(1.0, 0.97, 0.85), vC, smoothstep(0.0, 0.45, cool));
    hot = mix(hot, vec3(0.95, 0.25, 0.05), smoothstep(0.5, 1.0, cool) * 0.8);
    float head = 0.55 + 0.45 * t;
    gl_FragColor = vec4(hot * (1.0 + core * 0.6), vA * core * head);
  }`;
// Heat haze: faint rippling rings that wobble with time, so the air behind the exhaust seems to shimmer.
const HAZE_FRAG = `
  uniform float uLight, uTime;
  varying float vA; varying vec3 vC;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q);
    if (d > 0.5) discard;
    float w = sin(d * 38.0 - uTime * 17.0 + q.x * 9.0 + sin(q.y * 21.0 + uTime * 11.0) * 1.6);
    float a = vA * smoothstep(0.5, 0.1, d) * (0.45 + 0.55 * w);
    gl_FragColor = vec4(vC * uLight * (0.92 + 0.12 * w), max(a, 0.0));
  }`;

// opts: { streak: draw motion-stretched sparks (STREAK_VERT / FRAG), drag: 1/s air drag on velocity (smoke hangs
// in the air instead of coasting), fadeIn: seconds-fraction of life spent fading in (puffs swell into view) }
const _cp = new THREE.Vector3(), _vp = new THREE.Vector2();
class Pool {
  constructor(scene, n, additive, frag = FRAG, opts = {}) {
    this.n = n; this.i = 0;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.size0 = new Float32Array(n); this.grow = new Float32Array(n); this.g = new Float32Array(n);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.tint = new Float32Array(n * 3);
    this.a0 = new Float32Array(n); this.extra = new Float32Array(n * 2);
    this.drag = opts.drag || 0; this.fadeIn = opts.fadeIn || 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3));
    geo.setAttribute('extra', new THREE.BufferAttribute(this.extra, 2));
    if (opts.streak) geo.setAttribute('vel', new THREE.BufferAttribute(this.v, 3));
    this.geo = geo;
    this.uniforms = { uLight: { value: 1 }, uTime: { value: 0 }, uVp: { value: new THREE.Vector2(1280, 760) }, uCamV: { value: new THREE.Vector3() } };
    this.lit = !additive;
    const mat = new THREE.ShaderMaterial({ vertexShader: opts.streak ? STREAK_VERT : VERT, fragmentShader: opts.streak ? STREAK_FRAG : frag,
      transparent: true, depthWrite: false, uniforms: this.uniforms, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    if (opts.streak) {
      // camera velocity for the relative-motion streaks: a spark riding along with a chase camera stays a dot
      let last = null, lt = 0;
      const U = this.uniforms;
      this.points.onBeforeRender = (renderer, scene_, camera) => {
        const t = (globalThis.performance ? performance.now() : Date.now()) / 1000;
        _cp.setFromMatrixPosition(camera.matrixWorld);
        if (last && t - lt > 1e-3 && t - lt < 0.25) {
          const k = 1 / (t - lt);
          U.uCamV.value.set((_cp.x - last.x) * k, (_cp.y - last.y) * k, (_cp.z - last.z) * k);
          if (U.uCamV.value.lengthSq() > 250 * 250) U.uCamV.value.set(0, 0, 0);   // a camera cut, not motion
        } else U.uCamV.value.set(0, 0, 0);
        if (t - lt > 1e-3) { last = last || new THREE.Vector3(); last.copy(_cp); lt = t; }
        renderer.getDrawingBufferSize(_vp); U.uVp.value.copy(_vp);
      };
    }
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, gravity, color, alpha) {
    const k = this.i; this.i = (this.i + 1) % this.n;
    const j = k * 3;
    this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z;
    this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.life[k] = life; this.max[k] = life; this.size0[k] = size; this.grow[k] = grow; this.g[k] = gravity;
    this.tint[j] = color.r; this.tint[j + 1] = color.g; this.tint[j + 2] = color.b; this.a0[k] = alpha;
    this.extra[k * 2] = Math.random(); this.extra[k * 2 + 1] = 0;
    this.live = true;
  }
  update(dt) {
    if (!this.live) return;                            // nothing emitted since the pool last went idle
    let any = false;
    const drag = this.drag ? Math.exp(-this.drag * dt) : 1, fi = this.fadeIn;
    for (let k = 0; k < this.n; k++) {
      if (this.life[k] <= 0) { this.alpha[k] = 0; continue; }
      this.life[k] -= dt;
      const j = k * 3;
      this.v[j + 1] -= this.g[k] * dt;
      if (drag !== 1 && this.g[k] <= 1) { this.v[j] *= drag; this.v[j + 1] *= drag; this.v[j + 2] *= drag; }   // stones and clods fly on
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (this.p[j + 1] < 0.05 && this.g[k] > 0) { this.p[j + 1] = 0.05; this.v[j + 1] *= -0.3; this.v[j] *= 0.6; this.v[j + 2] *= 0.6; }
      const t = Math.min(1, 1 - this.life[k] / this.max[k]);
      this.size[k] = this.size0[k] + this.grow[k] * t;
      this.alpha[k] = this.a0[k] * (1 - t) * (fi && t < fi ? 0.25 + 0.75 * t / fi : 1);
      this.extra[k * 2 + 1] = t;
      any = true;
    }
    this.live = any;
    const A = this.geo.attributes;
    A.position.needsUpdate = true; A.size.needsUpdate = true; A.alpha.needsUpdate = true; A.tint.needsUpdate = true;
    A.extra.needsUpdate = true;
    if (A.vel) A.vel.needsUpdate = true;
  }
}

const C = (h) => new THREE.Color(h);
const SPARK = C(0xffb347), SPARK2 = C(0xfff1b0), SMOKE = C(0xd9dcdf), DUST = C(0xb59a72), GRASS = C(0x6f8f3a);
const SPRAY = C(0xe4e8ee), MIST = C(0xc9cfd6), HAZE = C(0xb8bcc2), FLAME = C(0xff7a1c), FLAME2 = C(0x6fa8ff), RUBBER = C(0x2a2826);
const KERB_DUST = C(0xc9bfae);
const DMG_SMOKE = C(0x9a9ca0), DMG_SMOKE2 = C(0x4a4c50);   // DAMAGE: grey from 60%, dark oily smoke from 85%
// DAMAGE: where a damaged vehicle smokes from (forward, up): car engine cover, bike engine, truck engine under the cab
const DMG_AT = { car: [-1.5, 0.85], bike: [-0.1, 0.55], truck: [1.1, 1.6], stock: [1.7, 0.8] };   // STOCK: from under the bonnet
// Per quality level: spray pool size and emission scale, heat haze on/off.
const FX_LEVEL = {
  // dmg: damage smoke / spark particles per frame for the whole field (DAMAGE)
  low: { spray: 360, rate: 0.35, haze: false, sparks: 200, smoke: 300, shards: 16, big: 2, blocks: 8, shadows: false, dmg: 4 },
  medium: { spray: 900, rate: 0.7, haze: true, sparks: 400, smoke: 600, shards: 48, big: 6, blocks: 16, shadows: true, dmg: 10 },
  high: { spray: 1500, rate: 1, haze: true, sparks: 600, smoke: 900, shards: 96, big: 12, blocks: 32, shadows: true, dmg: 18 },
};
const GRAVEL_DUST = C(0xcdb894), RUBBER_DUST = C(0x5a5650);

// ---------- instanced debris ----------
// A flat, jagged piece of broken composite: polygon [[x, z]] extruded t thick, lying in the X/Z plane.
function shardGeo(pts, t) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))), { depth: t, bevelEnabled: false });
  g.rotateX(Math.PI / 2); g.translate(0, t / 2, 0);
  return g;
}
// A broken-off wing element: a cambered aerofoil section 0.45 m chord, 1.7 m span (along Z), one end snapped.
function wingGeo() {
  const sh = new THREE.Shape(), N = 6;
  for (let k = 0; k <= N; k++) { const t = k / N, x = 0.225 - 0.45 * t; const y = 0.035 * Math.sin(Math.PI * Math.sqrt(t)) + 0.01; if (k) sh.lineTo(x, y); else sh.moveTo(x, y); }
  for (let k = N; k >= 0; k--) { const t = k / N, x = 0.225 - 0.45 * t; sh.lineTo(x, -0.025 * Math.sin(Math.PI * t)); }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 1.7, bevelEnabled: false });
  g.translate(0, 0, -0.85);
  return g;
}
// One InstancedMesh per shard shape, all sharing one material (per-instance colour). Fixed ring buffer:
// spawning overwrites the oldest piece. Pieces fly, bounce (e 0.3), slide to rest and lie on the track for 20-35 s (big parts ~30 s), then sink away.
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _col = new THREE.Color();
class DebrisPool {
  constructor(scene, geo, mat, cap, halfH, shadows) {
    this.cap = cap; this.halfH = halfH; this.i = 0; this.alive = 0; this.top = 0;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3);
    this.r = new Float32Array(cap * 3); this.w = new Float32Array(cap * 3);
    this.t = new Float32Array(cap); this.sc = new Float32Array(cap); this.rest = new Uint8Array(cap);
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.frustumCulled = false; m.castShadow = shadows; m.visible = false; m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    _m4.makeScale(0, 0, 0);
    for (let k = 0; k < cap; k++) { m.setMatrixAt(k, _m4); m.setColorAt(k, _col.setHex(0xffffff)); }   // colour buffer made up front
    this.mesh = m;
    scene.add(m);
  }
  spawn(x, y, z, vx, vy, vz, color, scale, life, rx = 0, ry = 0, rz = 0) {
    const k = this.i; this.i = (this.i + 1) % this.cap;
    const j = k * 3;
    if (this.t[k] <= 0) this.alive++;
    this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z;
    this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.r[j] = rx; this.r[j + 1] = ry; this.r[j + 2] = rz;
    this.w[j] = (Math.random() - 0.5) * 24; this.w[j + 1] = (Math.random() - 0.5) * 10; this.w[j + 2] = (Math.random() - 0.5) * 24;
    this.t[k] = life; this.sc[k] = scale; this.rest[k] = 0;
    this.mesh.setColorAt(k, _col.setHex(color));
    this.mesh.instanceColor.needsUpdate = true;
    this.top = Math.max(this.top, k + 1);
    this.mesh.count = this.top; this.mesh.visible = true;
    return k;
  }
  clear() { this.t.fill(0); this.alive = 0; this.top = 0; this.mesh.count = 0; this.mesh.visible = false; }
  update(dt) {
    if (!this.alive) return;
    let alive = 0, top = 0;
    const m = this.mesh;
    for (let k = 0; k < this.top; k++) {
      if (this.t[k] <= 0) continue;
      const j = k * 3;
      this.t[k] -= dt;
      if (this.t[k] <= 0) { _m4.makeScale(0, 0, 0); m.setMatrixAt(k, _m4); continue; }
      alive++; top = k + 1;
      const floor = this.halfH * this.sc[k];
      if (!this.rest[k]) {
        this.v[j + 1] -= 9.8 * dt;
        this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
        this.r[j] += this.w[j] * dt; this.r[j + 1] += this.w[j + 1] * dt; this.r[j + 2] += this.w[j + 2] * dt;
        if (this.p[j + 1] < floor) {
          this.p[j + 1] = floor;
          this.v[j + 1] = Math.abs(this.v[j + 1]) > 1.2 ? -this.v[j + 1] * 0.3 : 0;   // bounce, e 0.3
          const f = Math.max(0, 1 - 7 * dt);                                          // ground friction
          this.v[j] *= f; this.v[j + 2] *= f;
          for (let a = 0; a < 3; a++) this.w[j + a] *= Math.max(0, 1 - 6 * dt);      // spin damping
          if (this.v[j + 1] === 0 && Math.hypot(this.v[j], this.v[j + 2]) < 0.4) {    // at rest: lie flat
            this.rest[k] = 1;
            this.r[j] = Math.round(this.r[j] / Math.PI) * Math.PI; this.r[j + 2] = Math.round(this.r[j + 2] / Math.PI) * Math.PI;
          }
        }
      }
      // sink into the ground over the last 1.5 s
      const y = this.t[k] < 1.5 ? this.p[j + 1] - (floor + 0.2) * (1 - this.t[k] / 1.5) : this.p[j + 1];
      _e.set(this.r[j], this.r[j + 1], this.r[j + 2]);
      _q.setFromEuler(_e);
      const s = this.sc[k];
      m.setMatrixAt(k, _m4.compose(_p.set(this.p[j], y, this.p[j + 2]), _q, _s.set(s, s, s)));
    }
    this.alive = alive; this.top = top;
    m.count = top; m.visible = top > 0;
    m.instanceMatrix.needsUpdate = true;
  }
}

// ---------- tyre walls: stacks squash along the hit normal, spring back, and stay partly pushed ----------
const TY_ACT = 24;
class TyreWall {
  constructor(info) {
    this.inst = info.inst; this.n = info.spots.length;
    this.xz = new Float32Array(this.n * 4);
    info.spots.forEach((s, i) => { this.xz[i * 4] = s[0]; this.xz[i * 4 + 1] = s[1]; this.xz[i * 4 + 2] = s[2] || 0; this.xz[i * 4 + 3] = s[3] || 0; });
    this.base = new Float32Array(this.inst.instanceMatrix.array);   // rest matrices
    this.pushed = new Float32Array(this.n);                           // permanent set-back, m
    this.act = new Int32Array(TY_ACT).fill(-1);
    this.comp = new Float32Array(TY_ACT); this.compV = new Float32Array(TY_ACT);
    this.push = new Float32Array(TY_ACT); this.pushV = new Float32Array(TY_ACT);
    this.live = false; this.hits = 0;
  }
  // world point, normal into the barrier (nx, nz; 0 = use the stored outward normal), severity 0..1
  hit(x, z, nx, nz, sev) {
    const R = 1.1 + 1.6 * sev, R2 = R * R;
    let moved = 0;
    for (let i = 0; i < this.n; i++) {
      const dx = this.xz[i * 4] - x, dz = this.xz[i * 4 + 1] - z, d2 = dx * dx + dz * dz;
      if (d2 > R2) continue;
      const f = 1 - Math.sqrt(d2) / R;
      let a = -1;
      for (let q = 0; q < TY_ACT; q++) if (this.act[q] === i) { a = q; break; }
      if (a < 0) {
        let best = 0, bv = Infinity;   // a free slot, else the calmest tyre's
        for (let q = 0; q < TY_ACT; q++) { const v = this.act[q] < 0 ? -1 : Math.abs(this.comp[q]) + Math.abs(this.compV[q]); if (v < bv) { bv = v; best = q; } }
        a = best;
        if (this.act[a] >= 0) this._write(a, true);
        this.act[a] = i; this.comp[a] = 0; this.compV[a] = 0; this.push[a] = this.pushed[i]; this.pushV[a] = 0;
      }
      this.compV[a] += (2.5 + 9 * sev) * f;                    // squash as a velocity kick: the spring overshoots once
      this.pushV[a] += (1.2 + 5 * sev) * f;
      this.pushed[i] = Math.min(0.7, this.pushed[i] + 0.45 * sev * f);   // part of it stays pushed
      if (!this.xz[i * 4 + 2] && !this.xz[i * 4 + 3]) { this.xz[i * 4 + 2] = nx; this.xz[i * 4 + 3] = nz; }
      moved++;
    }
    if (moved) { this.live = true; this.hits++; }
    return moved;
  }
  _write(a, settle) {
    const i = this.act[a]; if (i < 0) return;
    const nx = this.xz[i * 4 + 2], nz = this.xz[i * 4 + 3];
    const c = settle ? 0 : Math.max(-0.25, Math.min(0.6, this.comp[a]));
    const push = settle ? this.pushed[i] : this.push[a];
    // M = T(p + n push) * Squash(n, 1 - c) * T(-p) * Base: squash along the horizontal normal, bulge up a little
    const k = 1 - c, b = this.base, o = i * 16, out = this.inst.instanceMatrix.array;
    const sxx = 1 + (k - 1) * nx * nx, sxz = (k - 1) * nx * nz, szz = 1 + (k - 1) * nz * nz, sy = 1 + 0.15 * c;
    for (let col = 0; col < 3; col++) {
      const x = b[o + col * 4], y = b[o + col * 4 + 1], z = b[o + col * 4 + 2];
      out[o + col * 4] = sxx * x + sxz * z; out[o + col * 4 + 1] = sy * y; out[o + col * 4 + 2] = sxz * x + szz * z;
    }
    out[o + 12] = b[o + 12] + nx * push; out[o + 13] = b[o + 13]; out[o + 14] = b[o + 14] + nz * push;
  }
  update(dt) {
    if (!this.live) return;
    let any = false;
    const w = 2 * Math.PI * 3, z = 0.35, w2 = 2 * Math.PI * 2.2;
    for (let a = 0; a < TY_ACT; a++) {
      const i = this.act[a]; if (i < 0) continue;
      this.compV[a] += (-w * w * this.comp[a] - 2 * z * w * this.compV[a]) * dt; this.comp[a] += this.compV[a] * dt;
      this.pushV[a] += (w2 * w2 * (this.pushed[i] - this.push[a]) - 2 * 0.7 * w2 * this.pushV[a]) * dt; this.push[a] += this.pushV[a] * dt;
      this._write(a, false);
      if (Math.abs(this.comp[a]) + Math.abs(this.compV[a]) < 1e-3 && Math.abs(this.push[a] - this.pushed[i]) < 1e-3) { this._write(a, true); this.act[a] = -1; }
      else any = true;
    }
    this.inst.instanceMatrix.needsUpdate = true;
    this.live = any;
  }
}

// Exhaust exits in the vehicle frame (forward, up, right): car tailpipe under the rear wing, bike silencer.
const EXHAUST = { car: [-2.47, 0.6, 0], bike: [-0.6, 0.55, 0.19], truck: [0.52, 3.28, 1.02], stock: [-0.62, 0.2, 1.02] };   // STOCK: side pipes, right
// Rear contact patches (forward offset, half track) for spray.
const REAR = { car: [-1.95, 0.8], bike: [-0.8, 0], truck: [-2.1, 1.08], stock: [-1.45, 0.82] };   // STOCK

export class Effects {
  constructor(scene, theme) {
    this.scene = scene;
    this.level = FX_LEVEL[quality().level] || FX_LEVEL.medium;
    const L = this.level;
    // VFX: streaked sparks everywhere (cheap: same point count); billowing noise smoke on Medium / High
    const rich = quality().level !== 'low';
    this.sparks = new Pool(scene, L.sparks, true, FRAG, { streak: true });
    this.flames = new Pool(scene, L.sparks >= 400 ? 96 : 48, true, FLAME_FRAG);   // VFX: exhaust pops (additive, round licks)
    this.smoke = new Pool(scene, L.smoke, false, rich ? SMOKE_FRAG : FRAG, { drag: 0.7, fadeIn: 0.1 });
    this.dirt = theme.ground.startsWith('#c') || theme.ground.startsWith('#b') ? DUST : GRASS;
    // debris: shards (carbon chips, endplates) and big parts (wing, wheel); one shared material
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.15 });
    // VFX: jagged carbon shards and a broken endplate instead of boxes; the wing is an aerofoil section
    const chip = shardGeo([[0.17, 0.02], [0.07, 0.12], [-0.04, 0.09], [-0.17, 0.11], [-0.12, -0.02], [-0.16, -0.12], [0.02, -0.08], [0.11, -0.12]], 0.03);
    const plate = shardGeo([[0.25, 0.16], [-0.2, 0.16], [-0.25, 0.02], [-0.14, -0.05], [-0.22, -0.16], [0.08, -0.16], [0.02, -0.06], [0.25, -0.1]], 0.025);
    plate.rotateX(Math.PI / 2); plate.rotateY(Math.PI / 2);   // stands on edge like the old plate (0.05 x 0.32 x 0.5)
    const wing = wingGeo(), wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.32, 14);
    wheel.rotateX(Math.PI / 2);
    const nChip = Math.max(4, Math.round(L.shards * 0.75));
    this.debris = {
      chip: new DebrisPool(scene, chip, this.debrisMat, nChip, 0.025, L.shadows),
      plate: new DebrisPool(scene, plate, this.debrisMat, L.shards - nChip, 0.025, L.shadows),
      wing: new DebrisPool(scene, wing, this.debrisMat, L.big, 0.035, L.shadows),
      wheel: new DebrisPool(scene, wheel, this.debrisMat, L.big, 0.16, L.shadows),
    };
    // plastic energy blocks shoved back by a hit (persist until the circuit reloads)
    const blockGeo = new THREE.BoxGeometry(0.9, 0.85, 1.6); blockGeo.translate(0, 0.425, 0);
    this.blocks = new THREE.InstancedMesh(blockGeo, this.debrisMat, L.blocks);
    this.blocks.frustumCulled = false; this.blocks.count = 0; this.blocks.visible = false; this.blockI = 0;
    for (let k = 0; k < L.blocks; k++) this.blocks.setColorAt(k, _col.setHex(k % 2 ? 0xd8322a : 0xf2f2f2));
    scene.add(this.blocks);
    this.tyreWall = null; this.surfaceAt = null; this.barrierAt = null;
    this.impacts = 0;
    this.spray = new Pool(scene, this.level.spray, false, FRAG, { drag: 0.5, fadeIn: 0.15 });
    this.haze = this.level.haze ? new Pool(scene, 160, false, HAZE_FRAG) : null;
    this.wet = 0;
    this.time = 0;
    this.dmgLeft = this.level.dmg; this.dmgEmitted = 0;   // DAMAGE: per-frame budget, running count (tests)
    this.state = new WeakMap();                        // per car: last gear and throttle, for exhaust pops
    Effects.current = this;                            // debug / test hook (the latest instance)
  }
  // Track wetness 0..1. Above 0.05 every vehicle over ~15 m/s throws spray; dust is damped.
  setWet(k) { this.wet = Math.max(0, Math.min(1, +k || 0)); VEHICLE_WET.value = Math.min(1, this.wet * 1.4); }
  // A contact. strength 0..1 (vn / 30). opts (optional; reuse one object): { y, band, barrier, nx, nz, vt }
  // nx, nz: normal pointing into the barrier / other car. barrier: 'concrete' | 'armco' | 'energy' | 'tyres' |
  // 'blocks' | 'car' | null ('energy' = 'safer', the steel-and-foam wall). Allocates nothing.
  impact(x, z, strength, color, opts) {
    this.impacts++;
    const band = opts?.band ?? (strength < 0.13 ? 1 : strength < 0.4 ? 2 : strength < 0.83 ? 3 : 4);
    const bar = opts?.barrier || null, y0 = opts?.y ?? 0.3;
    const nx = opts?.nx || 0, nz = opts?.nz || 0;
    const soft = bar === 'tyres' || bar === 'blocks';
    // sparks: metal and carbon on hard barriers and car-to-car; few off tyres or plastic
    const n = Math.round((12 + strength * 60) * (soft ? 0.25 : 1) * (band <= 1 ? 0.4 : 1));
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 14 * (0.4 + strength);
      this.sparks.emit(x, y0 + Math.random() * 0.4, z, Math.cos(a) * sp - nx * sp * 0.6, 2 + Math.random() * 6, Math.sin(a) * sp - nz * sp * 0.6,
        0.25 + Math.random() * 0.45, 0.18, -0.1, 18, Math.random() < 0.5 ? SPARK : SPARK2, 1);
    }
    const puff = bar === 'tyres' ? RUBBER_DUST : SMOKE;
    for (let k = 0; k < 4 + strength * 10; k++) {
      this.smoke.emit(x + Math.random() - 0.5, 0.5, z + Math.random() - 0.5, (Math.random() - 0.5) * 3 - nx, 1.2, (Math.random() - 0.5) * 3 - nz,
        1.2 + Math.random(), 1.2, 4, 0, puff, soft ? 0.45 : 0.35);
    }
    // guardrail / wall: a long spark trail along the scrape
    const vt = opts?.vt || 0;
    if ((bar === 'armco' || bar === 'concrete' || bar === 'safer' || bar === 'energy') && Math.abs(vt) > 4) this.scrape(x, z, -nz, nx, vt, strength);
    // barrier responses
    if (bar === 'tyres' && this.tyreWall) this.tyreWall.hit(x, z, nx, nz, strength);
    if (bar === 'blocks') this.shoveBlocks(x, z, nx, nz, strength);
    if (band >= 3 || strength > 0.35) this.parts(x, z, Math.round(2 + strength * 6), color, y0);
    // car-to-car contact: each car in the contact sheds a few bits of its own bodywork (this runs once per car)
    else if (opts?.kind === 'car' && band >= 2) this.parts(x, z, 1 + Math.round(Math.random() * 2 + strength * 4), color, y0);
  }
  // spark trail along the barrier (tangent tx, tz; vt: signed scrape speed along it)
  scrape(x, z, tx, tz, vt, strength) {
    const sg = Math.sign(vt) || 1, sp = Math.min(40, Math.abs(vt));
    const n = Math.round(10 + strength * 40);
    for (let k = 0; k < n; k++) {
      const back = Math.random() * 3.5, f = 0.45 + Math.random() * 0.5;
      this.sparks.emit(x - tx * sg * back, 0.25 + Math.random() * 0.5, z - tz * sg * back,
        tx * sg * sp * f + (Math.random() - 0.5) * 2, 0.5 + Math.random() * 2.5, tz * sg * sp * f + (Math.random() - 0.5) * 2,
        0.2 + Math.random() * 0.35, 0.14, -0.08, 9, Math.random() < 0.6 ? SPARK2 : SPARK, 1);
    }
  }
  // plastic energy blocks: three slide back along the normal and stay there
  shoveBlocks(x, z, nx, nz, sev) {
    const B = this.blocks, cap = B.instanceMatrix.count;
    const tx = -nz, tz = nx, push = 0.3 + 0.9 * sev, ang = Math.atan2(tx, tz);
    for (let j = -1; j <= 1; j++) {
      const k = this.blockI; this.blockI = (this.blockI + 1) % cap;
      const f = 1 - Math.abs(j) * 0.45;
      _e.set(0, ang + (j * 0.12 + (Math.random() - 0.5) * 0.15) * sev, 0); _q.setFromEuler(_e);
      B.setMatrixAt(k, _m4.compose(_p.set(x + tx * j * 1.65 + nx * (0.5 + push * f), 0, z + tz * j * 1.65 + nz * (0.5 + push * f)), _q, _s.set(1, 1, 1)));
      B.count = Math.max(B.count, k + 1);
    }
    B.visible = true; B.instanceMatrix.needsUpdate = true;
    for (let k = 0; k < 3 + sev * 6; k++) this.debris.chip.spawn(x, 0.6, z, (Math.random() - 0.5) * 6 - nx * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 6 - nz * 3, 0xf2f2f2, 0.8, 6 + Math.random() * 3);
  }
  // n shards (carbon chips and livery-coloured bits, the odd endplate) from a point
  parts(x, z, n, color, y = 0.5) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 9;
      const pool = k % 4 === 3 ? this.debris.plate : this.debris.chip;
      pool.spawn(x, y + 0.2, z, Math.cos(a) * sp, 3 + Math.random() * 5, Math.sin(a) * sp,
        k % 2 ? 0x15171c : color, 0.8 + Math.random() * 0.5, 20 + Math.random() * 15, Math.random() * 6, Math.random() * 6, Math.random() * 6);
    }
  }
  // A big part came off (front wing, rear wing, wheel). worldMatrix (optional, Matrix4): its pose as it left.
  partLost(car, part, worldMatrix) {
    const p = String(part || 'wing').toLowerCase();
    const wheel = /wheel|tyre|tire|corner/.test(p), wing = /wing/.test(p);
    // wheels and wings fly as big parts; endplates, sidepods, fairings, bumpers and panels as panel shards
    const pool = wheel ? this.debris.wheel : wing ? this.debris.wing : this.debris.plate;
    const h = car?.h || 0, fx = Math.cos(h), fz = Math.sin(h), v = car?.v || 0;
    let x, y, z;
    let ry = -h, rx = 0, rz = 0;
    if (worldMatrix?.elements) {
      const e = worldMatrix.elements; x = e[12]; y = e[13]; z = e[14];
      _e.setFromRotationMatrix(worldMatrix); rx = _e.x; ry = _e.y; rz = _e.z;   // start in the part's own pose
    }
    else {
      const fwd = /rear|rl$|rr$/.test(p) ? -2.2 : /sidepod|panel|side/.test(p) ? 0 : 2.6, side = /left|l$/.test(p) ? -0.8 : /right|r$/.test(p) ? 0.8 : 0;
      x = (car?.x || 0) + fx * fwd - fz * side; z = (car?.z || 0) + fz * fwd + fx * side; y = 0.35;
    }
    const color = wheel ? 0x1a1a1c : (car?.livery?.main ?? 0x888888);
    pool.spawn(x, y + 0.2, z, fx * v * 0.6 + (Math.random() - 0.5) * 4, 2.5 + Math.random() * 3, fz * v * 0.6 + (Math.random() - 0.5) * 4, color, 1, 28 + Math.random() * 10, rx, ry, rz);
    this.parts(x, z, 4, car?.livery?.main ?? 0x888888, y);
  }
  // world.feel from buildWorld: { tyres: { inst, spots: [[x, z, nx, nz]] }, barrierAt(k, side), surfaceAt(k, side) }
  attachBarriers(h) {
    if (!h) return;
    this.tyreWall = h.tyres ? new TyreWall(h.tyres) : null;
    this.barrierAt = h.barrierAt || null;
    this.surfaceAt = h.surfaceAt || null;
  }
  // counts for tests: live debris vs caps, and scene totals
  stats() {
    let alive = 0, cap = 0;
    for (const k in this.debris) { alive += this.debris[k].alive; cap += this.debris[k].cap; }
    const mats = new Set();
    let objects = 0;
    this.scene.traverse((o) => { objects++; if (o.material) [].concat(o.material).forEach((m) => mats.add(m)); });
    return { alive, cap, shards: this.debris.chip.alive + this.debris.plate.alive, shardCap: this.level.shards,
      big: this.debris.wing.alive + this.debris.wheel.alive, bigCap: this.level.big * 2, children: this.scene.children.length, objects,
      materials: mats.size, sparks: this.sparks.n, smoke: this.smoke.n, impacts: this.impacts, dmgFx: this.dmgEmitted, tyresHit: this.tyreWall?.hits || 0, blocks: this.blocks.count };
  }
  tyre(c) {
    // smoke from sliding or locked tyres, dust off the track edge
    const fx = Math.cos(c.h), fz = Math.sin(c.h), rx = -fz, rz = fx;
    const slide = Math.min(1, Math.abs(c.slipAngle || 0) * 4) * Math.min(1, Math.abs(c.v) / 15);
    const lock = (c.lockup || 0) * Math.min(1, Math.abs(c.v) / 20);
    const amt = Math.max(slide, lock);
    if (amt > 0.15 && Math.random() < amt) {
      for (const s of [-1, 1]) {
        const back = lock > slide ? 1.75 : -1.75;
        this.smoke.emit(c.x + fx * back + rx * s * 0.95, 0.3, c.z + fz * back + rz * s * 0.95,
          -fx * c.v * 0.1 + (Math.random() - 0.5), 0.6 + Math.random() * 0.6, -fz * c.v * 0.1 + (Math.random() - 0.5),
          1.4 + Math.random(), 0.9, 5, 0, SMOKE, 0.28 * amt + 0.1);
      }
    }
    const spd = Math.abs(c.v || 0);
    // VFX: the floor's titanium skid blocks strike the road at high speed over kerbs and bumps and when the nose
    // dives under heavy braking: a shower of white-hot sparks from under the car, left hanging behind it
    if (c.kind !== 'truck' && c.kind !== 'bike' && !c.onGrass && !(c.air > 0)) {
      const v = c.v || 0, brk = c.input?.brake || 0;
      const p = spd < 55 ? 0 : (c.kerb ? 0.7 : brk > 0.7 ? 0.35 : 0.025) * Math.min(1, (spd - 55) / 20) * (0.4 + 0.6 * this.level.rate);
      if (p > 0 && Math.random() < p) {
        const n = 2 + Math.floor(Math.random() * (c.kerb ? 6 : 4));
        for (let k = 0; k < n; k++) {
          const at = -0.3 - Math.random() * 1.2, lat = (Math.random() - 0.5) * 0.5;
          this.sparks.emit(c.x + fx * at + rx * lat, 0.05, c.z + fz * at + rz * lat,
            fx * v * (0.45 + Math.random() * 0.25) + rx * (Math.random() - 0.5) * 3, 0.3 + Math.random() * 1.6, fz * v * (0.45 + Math.random() * 0.25) + rz * (Math.random() - 0.5) * 3,
            0.12 + Math.random() * 0.22, 0.12, -0.06, 9.8, Math.random() < 0.6 ? SPARK2 : SPARK, 1);
        }
      }
    }
    // VFX: wheelspin (full throttle, rears spinning up, not locked): smoke boils off the rear tyres and rolls
    // forward round them, thickest at low speed (a launch, a slow corner exit)
    const thr = c.input?.throttle || 0;
    let spin = thr > 0.7 && lock < 0.1 && spd > 1 && spd < 35 ? Math.min(1, Math.max(0, ((c.slip || 0) - 0.6) / 0.3)) : 0;
    if (thr > 0.9 && spd > 0.3 && spd < 9 && c.kind !== 'truck') spin = Math.max(spin, 0.4 * (1 - spd / 9));   // a standing start: a little launch smoke
    if (spin > 0.1 && !c.onGrass && Math.random() < spin * (0.5 + 0.5 * this.level.rate)) {
      const k = 1 - spd / 35;
      for (const s of [-1, 1]) {
        this.smoke.emit(c.x - fx * 1.85 + rx * s * 0.82, 0.25, c.z - fz * 1.85 + rz * s * 0.82,
          fx * c.v * 0.35 + rx * s * (0.6 + Math.random()), 0.5 + Math.random() * 0.8, fz * c.v * 0.35 + rz * s * (0.6 + Math.random()),
          1.6 + Math.random() * 1.2, 0.8, 4 + 3 * k, -0.1, SMOKE, (0.16 + 0.22 * k) * spin);
      }
    }
    const dry = 1 - Math.min(1, this.wet * 1.5);
    // gravel trap: a dust plume off every wheel that hangs behind the car, and stones flicked up
    const gravel = c.onGrass && (c.surface === 'gravel' || (this.surfaceAt ? this.surfaceAt(c.idx, c.lat >= 0 ? 1 : -1) === 'gravel' : false));
    c.inGravel = gravel;
    if (gravel && Math.abs(c.v) > 4 && Math.random() < 0.3 * (0.25 + 0.75 * dry)) {
      const k = Math.min(1, Math.abs(c.v) / 30);
      const s = Math.random() < 0.5 ? -1 : 1;
      this.smoke.emit(c.x - fx * 1.6 + rx * s * 0.9, 0.3, c.z - fz * 1.6 + rz * s * 0.9,
        fx * c.v * 0.3 + (Math.random() - 0.5) * 3, 0.8 + Math.random() * 1.6 * k, fz * c.v * 0.3 + (Math.random() - 0.5) * 3,
        1.2 + Math.random() * 1.2, 0.8 + 0.6 * k, 3 + 2 * k, 0.1, GRAVEL_DUST, 0.26 * (0.4 + 0.6 * dry));
      if (Math.random() < 0.6) {
        const s = Math.random() < 0.5 ? -1 : 1;
        this.smoke.emit(c.x + fx * 1.4 + rx * s * 0.9, 0.15, c.z + fz * 1.4 + rz * s * 0.9, fx * c.v * 0.4 + (Math.random() - 0.5) * 3, 2 + Math.random() * 3,
          fz * c.v * 0.4 + (Math.random() - 0.5) * 3, 0.5, 0.1, 0.02, 9.8, DUST, 0.95);
      }
    }
    if (!gravel && c.onGrass && Math.abs(c.v) > 8 && Math.random() < 0.6 * (0.3 + 0.7 * dry)) {
      this.smoke.emit(c.x - fx * 1.8, 0.2, c.z - fz * 1.8, -fx * 2 + (Math.random() - 0.5) * 2, 1 + Math.random(), -fz * 2 + (Math.random() - 0.5) * 2,
        0.9, 0.8, 3, 1, this.dirt, 0.45);
      // clods and grit flicked up by the rear tyres
      if (Math.random() < 0.5) {
        const s = Math.random() < 0.5 ? -1 : 1;
        this.smoke.emit(c.x - fx * 1.9 + rx * s * 0.8, 0.15, c.z - fz * 1.9 + rz * s * 0.8, fx * c.v * 0.25 + (Math.random() - 0.5) * 2, 2.5 + Math.random() * 2.5,
          fz * c.v * 0.25 + (Math.random() - 0.5) * 2, 0.6, 0.12, 0.05, 9.8, RUBBER, 0.9);
      }
    }
    // dust off a dirty kerb edge
    if (c.kerb && dry > 0.5 && Math.abs(c.v) > 12 && Math.random() < 0.18) {
      const s = Math.random() < 0.5 ? -1 : 1;
      this.smoke.emit(c.x - fx * 1.9 + rx * s * 0.85, 0.15, c.z - fz * 1.9 + rz * s * 0.85, fx * c.v * 0.15 + (Math.random() - 0.5), 0.4 + Math.random() * 0.4,
        fz * c.v * 0.15 + (Math.random() - 0.5), 0.8, 0.5, 2.2, 0, KERB_DUST, 0.18 * dry);
    }
    this.vehicle(c, false);
  }
  // DAMAGE: any driver's damaged vehicle, once per physics step: smoke from 60% damage (heavier and darker from
  // 85%), sparks from a dragging part (a car on a lost wheel, a truck's bumper) or a floor scraping at 85%+.
  // Shares the smoke / spark pools and stays inside a per-frame budget (FX_LEVEL dmg), so a wrecked field
  // cannot flood Low.
  damage(c) {
    const d = c.damage || 0, L = c.partsLost;
    const dragging = c.kind === 'truck' ? !!L?.bumper : c.kind === 'bike' ? false : !!(L && (L.wheelFL || L.wheelFR || L.wheelRL || L.wheelRR));
    if ((d < 0.6 && !dragging) || this.dmgLeft <= 0 || c.fallen > 0) return false;
    const v = c.v || 0, sp = Math.abs(v), fx = Math.cos(c.h), fz = Math.sin(c.h), rx = -fz, rz = fx;
    const kind = c.kind === 'bike' || c.kind === 'truck' || c.kind === 'stock' ? c.kind : 'car', A = DMG_AT[kind];   // STOCK
    const heavy = d >= 0.85, rate = this.level.rate;
    let n = 0;
    if (d >= 0.6 && Math.random() < (heavy ? 0.55 : 0.12 + (d - 0.6)) * (0.5 + 0.5 * rate)) {
      const big = kind === 'truck' ? 1.6 : kind === 'bike' ? 0.7 : 1;
      this.smoke.emit(c.x + fx * A[0] + rx * (Math.random() - 0.5) * 0.6, A[1] + (c.airY || 0), c.z + fz * A[0] + rz * (Math.random() - 0.5) * 0.6,
        fx * v * 0.12 + (Math.random() - 0.5) * 0.8, 1.2 + Math.random() * (heavy ? 1.6 : 0.8), fz * v * 0.12 + (Math.random() - 0.5) * 0.8,
        (heavy ? 2.2 : 1.5) + Math.random(), (heavy ? 1.1 : 0.8) * big, (heavy ? 6 : 4) * big, -0.2, heavy ? DMG_SMOKE2 : DMG_SMOKE, heavy ? 0.42 : 0.24);
      n++;
    }
    if ((dragging || heavy) && sp > 12 && this.dmgLeft > n && Math.random() < (dragging ? 0.3 : 0.08) * rate) {
      const s = Math.random() < 0.5 ? -1 : 1;
      this.sparks.emit(c.x - fx * 1.2 + rx * s * 0.6, 0.06, c.z - fz * 1.2 + rz * s * 0.6, fx * v * 0.55 + (Math.random() - 0.5) * 3,
        0.8 + Math.random() * 2.2, fz * v * 0.55 + (Math.random() - 0.5) * 3, 0.12 + Math.random() * 0.15, 0.18, 0.1, 9.8,
        Math.random() < 0.6 ? SPARK : SPARK2, 0.95);
      n++;
    }
    this.dmgLeft -= n; this.dmgEmitted += n;
    return n > 0;
  }
  // Exhaust (heat haze, pops) and wet-weather spray for one vehicle; call once per physics step.
  vehicle(c, bike) {
    if (bike && c.fallen > 0) return;
    const fx = Math.cos(c.h), fz = Math.sin(c.h), rx = -fz, rz = fx;
    const v = c.v || 0, sp = Math.abs(v), L = this.level;
    const thr = c.input?.throttle || 0;
    // ---- exhaust ----
    const kind = bike ? 'bike' : c.kind === 'truck' || c.kind === 'stock' ? c.kind : 'car';   // TRUCK: diesel smoke is in truckMesh.emitTruckFx; STOCK: side pipes
    const E = EXHAUST[kind];
    const lean = bike ? c.lean || 0 : 0;
    // a bike's silencer swings with the lean (roll about the contact line)
    const cl = Math.cos(lean), sl = Math.sin(lean);
    const ez = E[1] * sl + E[2] * cl, ey = E[1] * cl - E[2] * sl + (c.airY || 0);
    const ex = c.x + fx * E[0] + rx * ez, ezw = c.z + fz * E[0] + rz * ez;
    const { gear, rpm } = gearAndRpm(v);
    if (kind !== 'truck' && this.haze && thr > 0.6 && rpm > 9800 && Math.random() < 0.35) {
      this.haze.emit(ex - fx * 0.15, ey + 0.03, ezw - fz * 0.15, fx * v * 0.6 + (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.4,
        fz * v * 0.6 + (Math.random() - 0.5) * 0.4, 0.35 + Math.random() * 0.2, bike ? 0.35 : 0.5, bike ? 0.5 : 0.9, -0.5, HAZE, 0.13);
    }
    let st = this.state.get(c);
    if (!st) { st = { gear, thr, cool: 0 }; this.state.set(c, st); }
    st.cool = Math.max(0, st.cool - 1 / 120);
    const downshift = gear < st.gear && sp > 15, lift = st.thr > 0.8 && thr < 0.15 && rpm > 9000;
    if (kind !== 'truck' && (downshift || lift) && st.cool === 0 && Math.random() < (downshift ? 0.7 : 0.5)) {
      st.cool = 0.12;
      const n = 3 + Math.floor(Math.random() * 4);
      for (let k = 0; k < n; k++) {
        const out = 2 + Math.random() * 5;
        this.flames.emit(ex, ey, ezw, fx * (v - out) + (Math.random() - 0.5) * 1.5, (Math.random() - 0.3) * 1.2, fz * (v - out) + (Math.random() - 0.5) * 1.5,
          0.05 + Math.random() * 0.08, bike ? 0.2 : 0.3, 0.3, 0, Math.random() < 0.7 ? FLAME : FLAME2, 0.9);
      }
      this.flames.emit(ex - fx * 0.1, ey, ezw - fz * 0.1, fx * v, 0, fz * v, 0.07, bike ? 0.4 : 0.6, 0.2, 0, FLAME, 0.8);
      // a few glowing carbon flecks spat out with the pop
      for (let k = 0; k < 2; k++) this.sparks.emit(ex, ey, ezw, fx * (v - 6 - Math.random() * 6) + (Math.random() - 0.5) * 2, Math.random() * 1.5,
        fz * (v - 6 - Math.random() * 6) + (Math.random() - 0.5) * 2, 0.15 + Math.random() * 0.15, 0.1, 0, 4, SPARK, 0.9);
    }
    st.gear = gear; st.thr = thr;
    // ---- spray: a rooster tail off each rear tyre and a mist cloud that hangs behind ----
    const w = this.wet;
    if (w <= 0.05 || sp < 15 || c.air > 0) return;
    const k = Math.min(1, (sp - 15) / 45) * Math.min(1, w * 1.2) * L.rate * (bike ? 0.5 : 1);
    const [back, half] = REAR[kind];
    const sides = bike ? [0] : [-1, 1];
    for (const s of sides) {
      for (let n = 0; n < 2; n++) {
        if (Math.random() > 0.85 * k + 0.08) continue;
        const x = c.x + fx * (back + Math.random() * 0.3) + rx * s * half, z = c.z + fz * (back + Math.random() * 0.3) + rz * s * half;
        // thrown up and back off the tread; in the world it hangs where it left the tyre and falls
        const up = 1.8 + Math.random() * 3.4 * (0.5 + k), lat = (Math.random() - 0.5) * 1.4 + s * 0.5;
        this.spray.emit(x, 0.2 + Math.random() * 0.15, z, fx * v * 0.3 + rx * lat, up, fz * v * 0.3 + rz * lat,
          0.4 + Math.random() * 0.35, bike ? 0.12 : 0.16, (bike ? 0.3 : 0.5) * (0.6 + k), 7, SPRAY, 0.09 + 0.14 * k);   // VFX: finer droplets
      }
    }
    // VFX: wet, humid air condenses in the rear wing's tip vortices: two thin grey threads trailing off the
    // endplates at speed (cars only)
    if (kind === 'car' && sp > 42 && !c.partsLost?.rearWing && Math.random() < (sp - 42) / 30 * L.rate * Math.min(1, w * 1.5)) {
      for (const s of [-1, 1]) {
        const x = c.x + fx * -2.66 + rx * s * 0.5, z = c.z + fz * -2.66 + rz * s * 0.5;
        this.spray.emit(x, 1.0 + (c.airY || 0), z, fx * v * 0.82 + rx * s * 0.3, -0.1, fz * v * 0.82 + rz * s * 0.3,
          0.45 + Math.random() * 0.2, 0.07, 0.35, 0, MIST, 0.16);
      }
    }
    // the mist veil: more, bigger, fainter puffs, so they merge into one cloud instead of reading as blobs
    if (Math.random() < 0.6 * k + 0.08) {
      const x = c.x + fx * (back - 0.5), z = c.z + fz * (back - 0.5);
      this.spray.emit(x + (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.5, z + (Math.random() - 0.5) * 1.2,
        fx * v * 0.55 + (Math.random() - 0.5), 0.3 + Math.random() * 0.5, fz * v * 0.55 + (Math.random() - 0.5),
        1.2 + Math.random() * 0.8, bike ? 1.3 : 2.2, (bike ? 3.5 : 6.5) * (0.5 + k), -0.15, MIST, (0.035 + 0.065 * k) * (bike ? 0.7 : 1));
    }
  }
  update(dt) {
    this.time += dt;
    this.dmgLeft = this.level.dmg;   // DAMAGE: fresh budget every frame
    // lit particles follow the ambient light: the fog colour tracks the sky (bright by day, dark at night)
    const f = this.scene.fog?.color;
    const light = f ? Math.max(0.42, Math.min(1, (f.r * 0.3 + f.g * 0.59 + f.b * 0.11) / 0.4)) : 1;   // never inky: smoke and spray scatter light
    for (const p of [this.smoke, this.haze]) if (p) p.uniforms.uLight.value = light;
    this.smoke.uniforms.uTime.value = this.time;
    this.spray.uniforms.uLight.value = 0.7 + 0.3 * light;   // water droplets catch what light there is
    if (this.haze) this.haze.uniforms.uTime.value = this.time;
    this.sparks.update(dt); this.flames.update(dt); this.smoke.update(dt); this.spray.update(dt);
    if (this.haze) this.haze.update(dt);
    for (const k in this.debris) this.debris[k].update(dt);
    this.tyreWall?.update(dt);
  }
}
