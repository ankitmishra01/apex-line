// Falling rain around the camera: line streaks whose positions are computed on the GPU from time, so a
// heavy shower costs one draw call and no per-frame CPU work. Streaks lean with the wind and with the
// camera's own speed, so driving fast makes the rain rush at you.
import * as THREE from '../vendor/three.module.js';

const BOX = new THREE.Vector3(70, 34, 70);

export function createRain(scene, count = 3000) {
  const n = Math.max(200, count | 0);
  const pos = new Float32Array(n * 2 * 3), seed = new Float32Array(n * 2 * 4);
  for (let i = 0; i < n; i++) {
    const s = [Math.random(), Math.random(), Math.random(), 0.75 + Math.random() * 0.5];
    for (let e = 0; e < 2; e++) {
      seed.set([s[0], s[1], s[2], s[3]], (i * 2 + e) * 4);
      pos.set([0, e, 0], (i * 2 + e) * 3);   // y = 0 top of streak, 1 tail
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const uniforms = {
    uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: BOX.clone() },
    uDrift: { value: new THREE.Vector3(2, -24, 0.8) },   // m/s: wind + fall
    uLen: { value: 0.045 }, uAmount: { value: 0 }, uTint: { value: new THREE.Color(0xc8d2dc) }, uLight: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, fog: false,
    vertexShader: `
      attribute vec4 seed; uniform float uTime, uLen, uAmount; uniform vec3 uCam, uBox, uDrift;
      varying float vA, vTail;
      void main() {
        // each drop loops through a box that follows the camera
        vec3 p = seed.xyz * uBox + uDrift * seed.w * uTime;
        p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
        p -= uDrift * seed.w * uLen * position.y;   // the tail trails behind the drop's motion
        vA = step(seed.x * 0.999, uAmount) * (1.0 - smoothstep(0.30, 0.5, length((p - uCam).xz) / uBox.x));
        vTail = position.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uTint; uniform float uLight; varying float vA, vTail;
      void main() { if (vA <= 0.0) discard; gl_FragColor = vec4(uTint * uLight, vA * (0.75 - 0.5 * vTail)); }`,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false; lines.renderOrder = 5; lines.visible = false;
  scene.add(lines);
  let t = 0;
  const camVel = new THREE.Vector3(), lastCam = new THREE.Vector3();
  return {
    // amount 0..1, light: scene brightness (darker at night), wind: [x, z] m/s
    update(dt, camera, amount, light = 1) {
      t += dt;
      lines.visible = amount > 0.01;
      if (!lines.visible) { lastCam.copy(camera.position); return; }
      if (dt > 0) camVel.subVectors(camera.position, lastCam).divideScalar(dt).clampLength(0, 40);
      lastCam.copy(camera.position);
      uniforms.uTime.value = t;
      uniforms.uCam.value.copy(camera.position);
      uniforms.uAmount.value = amount;
      uniforms.uLight.value = 0.35 + 0.65 * light;
      // streaks stretch toward the camera's own motion so rain rushes past at speed
      uniforms.uDrift.value.set(2 - camVel.x * 0.35, -24 - amount * 6, 0.8 - camVel.z * 0.35);
      uniforms.uLen.value = 0.055 + amount * 0.03;
    },
    dispose() { scene.remove(lines); geo.dispose(); mat.dispose(); },
  };
}
