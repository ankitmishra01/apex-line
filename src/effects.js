// Particles for contact and tyres: sparks, tyre smoke, dust, and tumbling debris.
import * as THREE from '../vendor/three.module.js';

const VERT = `
  attribute float size; attribute float alpha; attribute vec3 tint;
  varying float vA; varying vec3 vC;
  void main() {
    vA = alpha; vC = tint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * (300.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = `
  varying float vA; varying vec3 vC;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(vC, vA * smoothstep(0.5, 0.15, d));
  }`;

class Pool {
  constructor(scene, n, additive) {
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
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, size, grow, gravity, color, alpha) {
    const k = this.i; this.i = (this.i + 1) % this.n;
    this.p.set([x, y, z], k * 3); this.v.set([vx, vy, vz], k * 3);
    this.life[k] = life; this.max[k] = life; this.size0[k] = size; this.grow[k] = grow; this.g[k] = gravity;
    this.tint.set([color.r, color.g, color.b], k * 3); this.a0[k] = alpha;
  }
  update(dt) {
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
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
    this.geo.attributes.tint.needsUpdate = true;
  }
}

const C = (h) => new THREE.Color(h);
const SPARK = C(0xffb347), SPARK2 = C(0xfff1b0), SMOKE = C(0xd9dcdf), DUST = C(0xb59a72), GRASS = C(0x6f8f3a);

export class Effects {
  constructor(scene, theme) {
    this.scene = scene;
    this.sparks = new Pool(scene, 600, true);
    this.smoke = new Pool(scene, 700, false);
    this.dirt = theme.ground.startsWith('#c') || theme.ground.startsWith('#b') ? DUST : GRASS;
    this.debris = [];
    this.debrisGeo = new THREE.BoxGeometry(0.35, 0.05, 0.25);
    this.shake = 0;
  }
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
    if (c.onGrass && Math.abs(c.v) > 8 && Math.random() < 0.6) {
      this.smoke.emit(c.x - fx * 1.8, 0.2, c.z - fz * 1.8, -fx * 2 + (Math.random() - 0.5) * 2, 1 + Math.random(), -fz * 2 + (Math.random() - 0.5) * 2,
        0.9, 0.8, 3, 1, this.dirt, 0.45);
    }
  }
  update(dt) {
    this.sparks.update(dt); this.smoke.update(dt);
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
