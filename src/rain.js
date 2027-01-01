// Falling rain around the camera: line streaks whose positions are computed on the GPU from time, so a
// heavy shower costs one draw call and no per-frame CPU work. Streaks lean with the wind and with the
// camera's own speed, so driving fast makes the rain rush at you. Also:
//   - splashes: small crowns bursting on the ground around the camera (GPU points, one draw call)
//   - rain sheets: a veil of falling streaks 60-250 m out that greys the middle distance (Medium/High)
//   - lightning in heavy storms (rare, visual only): writes SKY_SHARED.uFlash, which the sky and clouds use
// It also publishes the rain amount to SKY_SHARED.uRain, so the sky, fog and far terrain darken and haze over.
import * as THREE from '../vendor/three.module.js';
import { SKY_SHARED } from './sky.js';
import { quality } from './quality.js';

const BOX = new THREE.Vector3(70, 34, 70);

export function createRain(scene, count = 3000) {
  const lvl = quality().level;
  const n = Math.max(200, count | 0);
  // Low: 1-pixel line streaks (no triangles). Medium/High: each drop is a thin camera-facing ribbon with soft
  // edges, at least about a pixel wide at any distance, brighter when it is backlit by the sun or the sky
  // (water scatters light forward), so a shower reads as a dense, glinting curtain rather than hairlines.
  const quads = lvl !== 'low';
  const vpd = quads ? 4 : 2;
  const pos = new Float32Array(n * vpd * 3), seed = new Float32Array(n * vpd * 4);
  for (let i = 0; i < n; i++) {
    const s = [Math.random(), Math.random(), Math.random(), 0.75 + Math.random() * 0.5];
    for (let e = 0; e < vpd; e++) {
      seed.set([s[0], s[1], s[2], s[3]], (i * vpd + e) * 4);
      // x: side of the ribbon (-1, 1), y = 0 top of streak, 1 tail
      pos.set(quads ? [(e & 1) ? 1 : -1, e >> 1, 0] : [0, e, 0], (i * vpd + e) * 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  if (quads) {
    const idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) { const b = i * 4; idx.set([b, b + 2, b + 1, b + 1, b + 2, b + 3], i * 6); }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const uniforms = {
    uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: BOX.clone() },
    uDrift: { value: new THREE.Vector3(2, -24, 0.8) },   // m/s: wind + fall
    uLen: { value: 0.045 }, uAmount: { value: 0 }, uTint: { value: new THREE.Color(0xc8d2dc) }, uLight: { value: 1 },
    uFlash: SKY_SHARED.uFlash, uSunDir: SKY_SHARED.uSunDir, uNight: SKY_SHARED.uNight, uWidth: { value: 0.0045 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,   // ribbons face either way
    defines: quads ? { RIBBON: '' } : {},
    vertexShader: `
      attribute vec4 seed; uniform float uTime, uLen, uAmount, uWidth, uNight; uniform vec3 uCam, uBox, uDrift, uSunDir;
      varying float vA, vTail, vSide, vGlint;
      void main() {
        // each drop loops through a box that follows the camera
        vec3 p = seed.xyz * uBox + uDrift * seed.w * uTime;
        p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
        vec3 tailV = -uDrift * seed.w * uLen;        // the tail trails behind the drop's motion
        float r = length((p - uCam).xz) / uBox.x;
        // near drops are few and faint (they would be huge blurs), most of the rain reads 3-20 m out
        vA = step(seed.x * 0.999, uAmount) * (1.0 - smoothstep(0.30, 0.5, r)) * smoothstep(0.015, 0.06, r);
        vTail = position.y;
        vSide = position.x;
        vec3 toCam = normalize(uCam - p);
        vGlint = pow(max(dot(-toCam, normalize(uSunDir)), 0.0), 4.0) * (1.0 - uNight);   // looking toward the light
        p += tailV * position.y;
      #ifdef RIBBON
        float dist = length(uCam - p);
        float w = max(uWidth * (0.7 + 0.6 * seed.y), dist * 0.0011);
        vA *= clamp(uWidth * 1.6 / w, 0.35, 1.0);    // widened far drops are fainter, not brighter
        vec3 side = normalize(cross(normalize(tailV), toCam));
        p += side * position.x * w;
      #endif
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uTint; uniform float uLight, uFlash; varying float vA, vTail, vSide, vGlint;
      void main() {
        if (vA <= 0.0) discard;
        float a = vA * (0.42 - 0.32 * vTail);
      #ifdef RIBBON
        a *= 1.0 - vSide * vSide;                      // soft edges across the ribbon
        a *= 1.25;
      #endif
        gl_FragColor = vec4(uTint * (uLight * (1.0 + 0.9 * vGlint) + uFlash * 1.5), a * (1.0 + 0.6 * vGlint));
      }`,
  });
  const lines = quads ? new THREE.Mesh(geo, mat) : new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false; lines.renderOrder = 5; lines.visible = false;
  scene.add(lines);

  // --- splashes: each point is reborn at a new random spot every cycle, a crown that expands and fades ---
  const NS = { low: 160, medium: 420, high: 800 }[lvl] || 420;
  const sGeo = new THREE.BufferGeometry();
  const sSeed = new Float32Array(NS * 4);
  for (let i = 0; i < NS; i++) sSeed.set([Math.random(), Math.random(), Math.random(), 0.7 + Math.random() * 0.6], i * 4);
  sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NS * 3), 3));
  sGeo.setAttribute('seed', new THREE.BufferAttribute(sSeed, 4));
  const sU = { uTime: uniforms.uTime, uCam: uniforms.uCam, uAmount: uniforms.uAmount, uLight: uniforms.uLight, uTint: uniforms.uTint, uScale: { value: 400 } };
  const sMat = new THREE.ShaderMaterial({
    uniforms: sU, transparent: true, depthWrite: false, fog: false,
    vertexShader: `
      attribute vec4 seed; uniform float uTime, uAmount, uScale; uniform vec3 uCam;
      varying float vLife, vA;
      float h1(float x){ return fract(sin(x * 91.345) * 47453.5453); }
      void main() {
        float rate = 2.2 * seed.w;
        float cyc = uTime * rate + seed.z * 17.0;
        float id = floor(cyc);
        vLife = fract(cyc);
        // a fresh spot each cycle, in a 36 m square round the camera, denser close in
        vec2 rp = vec2(h1(id + seed.x * 131.0), h1(id * 1.7 + seed.y * 77.0)) - 0.5;
        rp *= mix(0.35, 1.0, seed.y) * 36.0;
        vec3 p = vec3(uCam.x + rp.x, 0.06, uCam.z + rp.y);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA = step(seed.x, uAmount * 1.1) * (1.0 - smoothstep(14.0, 18.0, length(rp)));
        gl_PointSize = uScale * (0.05 + 0.13 * vLife) / max(1.0, -mv.z) * vA;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uTint; uniform float uLight; varying float vLife, vA;
      void main() {
        if (vA <= 0.0) discard;
        vec2 q = (gl_PointCoord - 0.5) * vec2(1.0, 2.6);         // squashed: a ripple seen at a grazing angle
        float r = length(q);
        // a thin ripple ring spreading out and fading, and for the first instant a bright fleck where the drop hit
        float rr = 0.12 + 0.34 * vLife;
        float ring = smoothstep(0.06, 0.0, abs(r - rr)) * (1.0 - vLife) * 0.42;
        vec2 qf = (gl_PointCoord - vec2(0.5, 0.56)) * vec2(1.0, 0.7);
        float fleck = smoothstep(0.14, 0.0, length(qf)) * smoothstep(0.25, 0.0, vLife) * 0.8;
        float a = ring + fleck;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uTint * uLight * 1.1, a);
      }`,
  });
  const splashes = new THREE.Points(sGeo, sMat);
  splashes.frustumCulled = false; splashes.renderOrder = 5; splashes.visible = false;
  scene.add(splashes);

  // --- rain sheets: two open cylinders round the camera with scrolling streaks, greying the middle distance ---
  let sheets = null, shU = null;
  if (lvl !== 'low') {
    const cg = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
    shU = { uTime: uniforms.uTime, uAmount: uniforms.uAmount, uCol: { value: new THREE.Color(0x8a939e) }, uFlash: SKY_SHARED.uFlash };
    const shMat = new THREE.ShaderMaterial({
      uniforms: shU, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; varying float vR; void main(){ vUv = uv; vR = length(modelMatrix[0].xyz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime, uAmount, uFlash; uniform vec3 uCol; varying vec2 vUv; varying float vR;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          // a soft grey veil with gusty, slowly falling density and only a faint vertical grain (no hard streaks,
          // which alias into patterns at this distance)
          float near = vR < 150.0 ? 1.0 : 0.0;
          float x = vUv.x * (near > 0.5 ? 60.0 : 110.0);
          float gust = vnoise(vec2(x * 0.25, vUv.y * 1.5 + uTime * 0.25));
          float grain = vnoise(vec2(x * 6.0, vUv.y * 2.0 + uTime * 2.2));
          float fade = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          float a = (0.55 + 0.45 * gust) * (0.85 + 0.15 * grain) * fade * smoothstep(0.05, 0.6, uAmount) * (near > 0.5 ? 0.16 : 0.26);
          gl_FragColor = vec4(uCol * (1.0 + uFlash * 1.2), a);
        }`,
    });
    sheets = [new THREE.Mesh(cg, shMat), new THREE.Mesh(cg, shMat)];
    sheets[0].scale.set(70, 60, 70); sheets[1].scale.set(240, 140, 240);
    for (const s of sheets) { s.frustumCulled = false; s.renderOrder = 4; s.visible = false; scene.add(s); }
  }

  // --- lightning: only in heavy rain, every 15-60 s, a double or triple flicker ---
  const storm = { wait: 12 + Math.random() * 20, t: -1, pulses: [], hold: 0 };
  function updateLightning(dt, amount) {
    if (SKY_SHARED.strikeNow) {           // debug/screenshot hook: a strike now, held for that many seconds
      storm.hold = +SKY_SHARED.strikeNow || 0; SKY_SHARED.strikeNow = 0; storm.t = -1; storm.wait = 0; amount = Math.max(amount, 0.75);
    }
    if (storm.hold > 0) { storm.hold -= dt; if (storm.t >= 0) { SKY_SHARED.uFlash.value = 0.85; return; } amount = Math.max(amount, 0.75); }
    if (amount < 0.72) { storm.t = -1; SKY_SHARED.uFlash.value = 0; storm.wait = Math.max(storm.wait, 8); return; }
    if (storm.t < 0) {
      storm.wait -= dt;
      if (storm.wait > 0) { SKY_SHARED.uFlash.value = 0; return; }
      storm.t = 0; storm.wait = 15 + Math.random() * 45;
      const np = 2 + (Math.random() < 0.4 ? 1 : 0);
      storm.pulses.length = 0;
      let at = 0;
      for (let k = 0; k < np; k++) { storm.pulses.push(at, 0.5 + Math.random() * 0.5); at += 0.07 + Math.random() * 0.12; }
      SKY_SHARED.flashAz = Math.random() * 6.283;
      SKY_SHARED.bolt = Math.random() < 0.55;
    }
    storm.t += dt;
    let f = 0;
    for (let k = 0; k < storm.pulses.length; k += 2) { const x = storm.t - storm.pulses[k]; if (x >= 0) f = Math.max(f, storm.pulses[k + 1] * Math.exp(-x * 18)); }
    SKY_SHARED.uFlash.value = f < 0.01 ? 0 : f;
    if (storm.t > 1.2) { storm.t = -1; SKY_SHARED.uFlash.value = 0; }
  }

  let t = 0;
  const camVel = new THREE.Vector3(), lastCam = new THREE.Vector3();
  return {
    // amount 0..1, light: scene brightness (darker at night), wind: [x, z] m/s
    update(dt, camera, amount, light = 1) {
      t += dt;
      SKY_SHARED.uRain.value = amount > 0.01 ? amount : 0;
      updateLightning(dt, amount);
      const on = amount > 0.01;
      lines.visible = on; splashes.visible = on;
      if (sheets) for (const s of sheets) s.visible = amount > 0.05;
      if (!on) { lastCam.copy(camera.position); return; }
      if (dt > 0) camVel.subVectors(camera.position, lastCam).divideScalar(dt).clampLength(0, 40);
      lastCam.copy(camera.position);
      uniforms.uTime.value = t;
      uniforms.uCam.value.copy(camera.position);
      uniforms.uAmount.value = amount;
      uniforms.uLight.value = 0.35 + 0.65 * light;
      // streaks stretch toward the camera's own motion so rain rushes past at speed
      uniforms.uDrift.value.set(2 - camVel.x * 0.35, -24 - amount * 6, 0.8 - camVel.z * 0.35);
      uniforms.uLen.value = 0.034 + amount * 0.024;   // shorter ribbons read as drops, not strings
      sU.uScale.value = (camera.isPerspectiveCamera ? 0.5 / Math.tan(camera.fov * Math.PI / 360) : 1) * 720;
      if (sheets) {
        for (const s of sheets) s.position.set(camera.position.x, s.scale.y * 0.5 - 2, camera.position.z);
        shU.uCol.value.setRGB(0.55, 0.59, 0.64).multiplyScalar(0.3 + 0.7 * light);
      }
    },
    dispose() {
      scene.remove(lines, splashes); geo.dispose(); mat.dispose(); sGeo.dispose(); sMat.dispose();
      if (sheets) { scene.remove(...sheets); sheets[0].geometry.dispose(); sheets[0].material.dispose(); }
      SKY_SHARED.uRain.value = 0; SKY_SHARED.uFlash.value = 0;
    },
  };
}
