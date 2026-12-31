// Particles for contact and tyres: sparks, tyre smoke, dust, and tumbling debris; exhaust heat haze and
// pops on lift-off and downshifts; spray (rooster tail + mist) behind every vehicle on a wet track.
//
// API: new Effects(scene, theme); tyre(car) each physics step for cars (bikes: emitBikeFx in bikeMesh.js,
// which calls vehicle(car, true)); update(dt) each frame; setWet(k) with k 0..1 (track wetness, 0 = dry).
// Every pool is a fixed-size ring buffer, so the per-frame cost is bounded however many cars emit.
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';
import { gearAndRpm } from './audio.js';

const VERT = `
  attribute float size; attribute float alpha; attribute vec3 tint;
  varying float vA; varying vec3 vC;
  void main() {
    vC = tint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vA = alpha * smoothstep(0.8, 3.5, -mv.z);   // fade sprites the camera is about to fly through
    gl_PointSize = size * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
// uLight dims lit particles (smoke, dust, spray) at dusk and night; sparks and flames pass 1.
const FRAG = `
  uniform float uLight;
  varying float vA; varying vec3 vC;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(vC * uLight, vA * smoothstep(0.5, 0.15, d));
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

class Pool {
  constructor(scene, n, additive, frag = FRAG) {
    this.n = n; this.i = 0;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.size0 = new Float32Array(n); this.grow = new Float32Array(n); this.g = new Float32Array(n);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.tint = new Float32Array(n * 3);
    this.a0 = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3));
    this.geo = geo;
    this.uniforms = { uLight: { value: 1 }, uTime: { value: 0 } };
    this.lit = !additive;
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false,
      uniforms: this.uniforms, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, gravity, color, alpha) {
    const k = this.i; this.i = (this.i + 1) % this.n;
    const j = k * 3;
    this.p[j] = x; this.p[j + 1] = y; this.p[j + 2] = z;
    this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz;
    this.life[k] = life; this.max[k] = life; this.size0[k] = size; this.grow[k] = grow; this.g[k] = gravity;
    this.tint[j] = color.r; this.tint[j + 1] = color.g; this.tint[j + 2] = color.b; this.a0[k] = alpha;
    this.live = true;
  }
  update(dt) {
    if (!this.live) return;                            // nothing emitted since the pool last went idle
    let any = false;
    for (let k = 0; k < this.n; k++) {
      if (this.life[k] <= 0) { this.alpha[k] = 0; continue; }
      this.life[k] -= dt;
      const j = k * 3;
      this.v[j + 1] -= this.g[k] * dt;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (this.p[j + 1] < 0.05 && this.g[k] > 0) { this.p[j + 1] = 0.05; this.v[j + 1] *= -0.3; this.v[j] *= 0.6; this.v[j + 2] *= 0.6; }
      const t = 1 - this.life[k] / this.max[k];
      this.size[k] = this.size0[k] + this.grow[k] * t;
      this.alpha[k] = this.a0[k] * (1 - t);
      any = true;
    }
    this.live = any;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
    this.geo.attributes.tint.needsUpdate = true;
  }
}

const C = (h) => new THREE.Color(h);
const SPARK = C(0xffb347), SPARK2 = C(0xfff1b0), SMOKE = C(0xd9dcdf), DUST = C(0xb59a72), GRASS = C(0x6f8f3a);
const SPRAY = C(0xe4e8ee), MIST = C(0xc9cfd6), HAZE = C(0xb8bcc2), FLAME = C(0xff7a1c), FLAME2 = C(0x6fa8ff), RUBBER = C(0x2a2826);
const KERB_DUST = C(0xc9bfae);
// Per quality level: spray pool size and emission scale, heat haze on/off.
const FX_LEVEL = {
  low: { spray: 360, rate: 0.35, haze: false },
  medium: { spray: 900, rate: 0.7, haze: true },
  high: { spray: 1500, rate: 1, haze: true },
};
// Exhaust exits in the vehicle frame (forward, up, right): car tailpipe under the rear wing, bike silencer.
const EXHAUST = { car: [-2.47, 0.6, 0], bike: [-0.6, 0.55, 0.19], truck: [0.52, 3.28, 1.02] };
// Rear contact patches (forward offset, half track) for spray.
const REAR = { car: [-1.95, 0.8], bike: [-0.8, 0], truck: [-2.1, 1.08] };

export class Effects {
  constructor(scene, theme) {
    this.scene = scene;
    this.sparks = new Pool(scene, 600, true);
    this.smoke = new Pool(scene, 700, false);
    this.dirt = theme.ground.startsWith('#c') || theme.ground.startsWith('#b') ? DUST : GRASS;
    this.debris = [];
    this.debrisGeo = new THREE.BoxGeometry(0.35, 0.05, 0.25);
    this.shake = 0;
    this.level = FX_LEVEL[quality().level] || FX_LEVEL.medium;
    this.spray = new Pool(scene, this.level.spray, false);
    this.haze = this.level.haze ? new Pool(scene, 160, false, HAZE_FRAG) : null;
    this.wet = 0;
    this.time = 0;
    this.state = new WeakMap();                        // per car: last gear and throttle, for exhaust pops
    Effects.current = this;                            // debug / test hook (the latest instance)
  }
  // Track wetness 0..1. Above 0.05 every vehicle over ~15 m/s throws spray; dust is damped.
  setWet(k) { this.wet = Math.max(0, Math.min(1, +k || 0)); }
  impact(x, z, strength, color) {
    const n = Math.round(12 + strength * 60);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 14 * (0.4 + strength);
      this.sparks.emit(x, 0.3 + Math.random() * 0.4, z, Math.cos(a) * sp, 2 + Math.random() * 6, Math.sin(a) * sp,
        0.25 + Math.random() * 0.45, 0.18, -0.1, 18, Math.random() < 0.5 ? SPARK : SPARK2, 1);
    }
    for (let k = 0; k < 4 + strength * 10; k++) {
      this.smoke.emit(x + Math.random() - 0.5, 0.5, z + Math.random() - 0.5, (Math.random() - 0.5) * 3, 1.2, (Math.random() - 0.5) * 3,
        1.2 + Math.random(), 1.2, 4, 0, SMOKE, 0.35);
    }
    if (strength > 0.35) this.parts(x, z, Math.round(strength * 6), color);
  }
  parts(x, z, n, color) {
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(this.debrisGeo, new THREE.MeshStandardMaterial({ color: k % 2 ? 0x15171c : color, roughness: 0.5 }));
      m.position.set(x, 0.5, z); m.castShadow = true;
      this.scene.add(m);
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 9;
      this.debris.push({ m, vx: Math.cos(a) * sp, vy: 3 + Math.random() * 5, vz: Math.sin(a) * sp, wx: Math.random() * 12, wz: Math.random() * 12, t: 8 });
    }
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
    const dry = 1 - Math.min(1, this.wet * 1.5);
    if (c.onGrass && Math.abs(c.v) > 8 && Math.random() < 0.6 * (0.3 + 0.7 * dry)) {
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
  // Exhaust (heat haze, pops) and wet-weather spray for one vehicle; call once per physics step.
  vehicle(c, bike) {
    if (bike && c.fallen > 0) return;
    const fx = Math.cos(c.h), fz = Math.sin(c.h), rx = -fz, rz = fx;
    const v = c.v || 0, sp = Math.abs(v), L = this.level;
    const thr = c.input?.throttle || 0;
    // ---- exhaust ----
    const kind = bike ? 'bike' : c.kind === 'truck' ? 'truck' : 'car';   // TRUCK: diesel smoke is in truckMesh.emitTruckFx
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
        this.sparks.emit(ex, ey, ezw, fx * (v - out) + (Math.random() - 0.5) * 1.5, (Math.random() - 0.3) * 1.2, fz * (v - out) + (Math.random() - 0.5) * 1.5,
          0.05 + Math.random() * 0.08, bike ? 0.16 : 0.22, 0.25, 0, Math.random() < 0.7 ? FLAME : FLAME2, 0.9);
      }
      this.sparks.emit(ex - fx * 0.1, ey, ezw - fz * 0.1, fx * v, 0, fz * v, 0.06, bike ? 0.35 : 0.5, 0.2, 0, FLAME, 0.8);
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
          0.4 + Math.random() * 0.35, bike ? 0.14 : 0.2, (bike ? 0.45 : 0.8) * (0.6 + k), 7, SPRAY, 0.1 + 0.16 * k);
      }
    }
    if (Math.random() < 0.35 * k + 0.05) {
      const x = c.x + fx * (back - 0.5), z = c.z + fz * (back - 0.5);
      this.spray.emit(x + (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.5, z + (Math.random() - 0.5) * 1.2,
        fx * v * 0.55 + (Math.random() - 0.5), 0.3 + Math.random() * 0.5, fz * v * 0.55 + (Math.random() - 0.5),
        1.2 + Math.random() * 0.8, bike ? 1.0 : 1.6, (bike ? 3 : 5.5) * (0.5 + k), -0.15, MIST, (0.05 + 0.09 * k) * (bike ? 0.7 : 1));
    }
  }
  update(dt) {
    this.time += dt;
    // lit particles follow the ambient light: the fog colour tracks the sky (bright by day, dark at night)
    const f = this.scene.fog?.color;
    const light = f ? Math.max(0.42, Math.min(1, (f.r * 0.3 + f.g * 0.59 + f.b * 0.11) / 0.4)) : 1;   // never inky: smoke and spray scatter light
    for (const p of [this.smoke, this.haze]) if (p) p.uniforms.uLight.value = light;
    this.spray.uniforms.uLight.value = 0.7 + 0.3 * light;   // water droplets catch what light there is
    if (this.haze) this.haze.uniforms.uTime.value = this.time;
    this.sparks.update(dt); this.smoke.update(dt); this.spray.update(dt);
    if (this.haze) this.haze.update(dt);
    for (let k = this.debris.length - 1; k >= 0; k--) {
      const d = this.debris[k];
      d.t -= dt; d.vy -= 9.8 * dt;
      d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt;
      if (d.m.position.y < 0.05) { d.m.position.y = 0.05; d.vy *= -0.25; d.vx *= 0.5; d.vz *= 0.5; d.wx *= 0.5; d.wz *= 0.5; }
      d.m.rotation.x += d.wx * dt; d.m.rotation.z += d.wz * dt;
      if (d.t <= 0) { this.scene.remove(d.m); d.m.material.dispose(); this.debris.splice(k, 1); }
    }
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }
}
