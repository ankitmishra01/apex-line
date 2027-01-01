// Artificial light after dark, scaled by the Graphics setting. Everything here is off by day (no cost beyond a
// few draw calls of zero-area instances).
//   Floodlight pools: each tower lights an oval of track. Drawn as ground decals that multiply what is under them
//     (dst * (1 + light)), so asphalt, kerbs and grass brighten by their own colour, like real light, and the
//     scene's alpha (the post pass's "lit pixel" flag) is left untouched. All tiers (no lights, no shadow maps).
//   Real spot lights: the nearest N towers to the player also get a three.js SpotLight with a shadow map, so cars
//     cast floodlight shadows near the camera (N = 0 Low, 1 Medium, 2 High).
//   Vehicle lights: a headlight cone on the road ahead of every car or bike and a red glow behind it, after dark
//     or in rain; per-vehicle profiles (setLightProfile) so new vehicle kinds (trucks) can register theirs.
//   Wet reflections: on a wet track at night each floodlight, headlight and tail light also lays a long streak
//     on the road toward the camera (the mirror image smeared by the wet asphalt), oriented in the vertex shader.
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';

// Where each vehicle kind carries its lights (metres from the car's centre along its heading) and how bright.
const PROFILES = {
  car: { front: 2.9, rear: -2.75, rearY: 0.55, spread: 0.55, head: 1, tail: 1 },
  bike: { front: 1.0, rear: -1.05, rearY: 0.85, spread: 0, head: 0.8, tail: 0.7 },
  truck: { front: 3.6, rear: -3.6, rearY: 1.1, spread: 0.9, head: 1.3, tail: 1.2 },
};
// Hook for other vehicle kinds: setLightProfile('truck', { front: 4, ... }) before the race.
export function setLightProfile(kind, p) { PROFILES[kind] = { ...(PROFILES.car), ...p }; }

const MAX_CARS = 24;

// Shared shader bits: ground decals with a radial (or cone) falloff, faded by uK (night x on).
const DECAL_VERT = `
  attribute float aK;
  varying vec2 vUv; varying float vK;
  void main() {
    vUv = uv; vK = aK;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;
const POOL_FRAG = `
  uniform vec3 uColor; uniform float uK;
  varying vec2 vUv; varying float vK;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float f = pow(clamp(1.0 - r * r, 0.0, 1.0), 1.7);   // broad, flat-topped pool: neighbouring towers overlap
    gl_FragColor = vec4(uColor * f * uK * vK, 1.0);
  }`;
// headlight: a cone opening forward (uv.y 0 at the car, 1 far), brightest a few metres ahead
const CONE_FRAG = `
  uniform vec3 uColor; uniform float uK;
  varying vec2 vUv; varying float vK;
  void main() {
    float y = vUv.y, x = (vUv.x - 0.5) * 2.0;
    float w = 0.18 + 0.82 * y;                       // cone widens with distance
    float side = 1.0 - smoothstep(0.55 * w, w, abs(x));
    float along = smoothstep(0.0, 0.08, y) * pow(1.0 - y, 1.4) / (0.25 + 1.5 * y);
    gl_FragColor = vec4(uColor * side * along * uK * vK, 1.0);
  }`;
// streak on a wet road: lies on the ground along the line from the light toward the camera
const STREAK_VERT = `
  attribute float aK; attribute vec3 aColor;
  varying vec2 vUv; varying float vK; varying vec3 vC;
  void main() {
    vUv = uv; vK = aK; vC = aColor;
    vec3 base = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float len = length(instanceMatrix[0].xyz);          // instance scale x = streak length, z = width
    float wid = length(instanceMatrix[2].xyz);
    vec2 d = cameraPosition.xz - base.xz; float dl = length(d);
    d = dl > 0.01 ? d / dl : vec2(1.0, 0.0);
    len = min(len, dl * 0.9);
    vec2 n = vec2(-d.y, d.x);
    vec3 wp = vec3(base.x + d.x * position.x * len + n.x * position.z * wid, base.y, base.z + d.y * position.x * len + n.y * position.z * wid);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }`;
const STREAK_FRAG = `
  uniform float uK;
  varying vec2 vUv; varying float vK; varying vec3 vC;
  void main() {
    float x = vUv.x, z = abs(vUv.y - 0.5) * 2.0;
    float f = smoothstep(0.0, 0.12, x) * pow(1.0 - x, 0.7) * pow(1.0 - z, 2.2);
    gl_FragColor = vec4(vC * f * uK * vK, 1.0);
  }`;
// tail-light glow: camera-facing quad
const GLOW_VERT = `
  attribute float aK;
  varying vec2 vUv; varying float vK;
  void main() {
    vUv = uv; vK = aK;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float s = length(instanceMatrix[0].xyz);
    mv.xy += position.xy * s;
    gl_Position = projectionMatrix * mv;
  }`;
const GLOW_FRAG = `
  uniform vec3 uColor; uniform float uK;
  varying vec2 vUv; varying float vK;
  void main() {
    float r = length(vUv * 2.0 - 1.0);
    float f = exp(-r * r * 14.0) + 0.12 * exp(-r * 4.0);
    gl_FragColor = vec4(uColor * f * uK * vK * (1.0 - smoothstep(0.85, 1.0, r)), 1.0);
  }`;

// dst * (1 + src): light that brightens what it falls on by that surface's own colour; alpha kept
function lightBlend(m) {
  return Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, toneMapped: false, fog: false });
}
// plain additive (emitted light: glows, mirror streaks); alpha kept
function addBlend(m) {
  return Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    toneMapped: false, fog: false });
}
function instanced(geo, mat, n, kAttr = true) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  if (kAttr) geo.setAttribute('aK', new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  return m;
}

// T: track, spots: [{ x, z, i, side }] floodlight towers (lamp head at 16 m), opts.street for city circuits.
export function createTrackLights(scene, T, spots = []) {
  const lvl = quality().level;
  const nSpot = spots.length ? { low: 0, medium: 1, high: 2 }[lvl] ?? 0 : 0;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const uNight = { value: 0 }, uWet = { value: 0 }, uCar = { value: 0 };
  const group = new THREE.Group(); group.name = 'track-lights'; scene.add(group);

  // ---- floodlight pools on the track ----
  let pools = null;
  if (spots.length) {
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
    const mat = lightBlend(new THREE.ShaderMaterial({ vertexShader: DECAL_VERT, fragmentShader: POOL_FRAG,
      uniforms: { uColor: { value: new THREE.Color(1.0, 0.93, 0.8).multiplyScalar(0.85) }, uK: uNight } }));
    pools = instanced(g, mat, spots.length);
    spots.forEach((s, k) => {
      // the pool sits on the track in front of the tower, stretched along the track
      const lat = s.side * 1.5, x = T.px[s.i] + T.nx[s.i] * lat, z = T.pz[s.i] + T.nz[s.i] * lat;
      Q.setFromAxisAngle(UP, -T.ang[s.i]);
      M.compose(P.set(x, 0.05, z), Q, S.set(84, 1, T.width + 26)); pools.setMatrixAt(k, M);
      pools.geometry.attributes.aK.array[k] = 0.8 + 0.4 * ((k * 0.618) % 1);
    });
    pools.renderOrder = 4;
    group.add(pools);
  }

  // ---- real spot lights for the nearest towers ----
  const spotLights = [];
  for (let k = 0; k < nSpot; k++) {
    const L = new THREE.SpotLight(0xfff0d8, 0, 90, 0.75, 0.55, 2);
    L.castShadow = true;
    L.shadow.mapSize.set(lvl === 'high' ? 1024 : 512, lvl === 'high' ? 1024 : 512);
    L.shadow.camera.near = 4; L.shadow.camera.far = 90; L.shadow.bias = -0.0004; L.shadow.normalBias = 0.03;
    L.shadow.autoUpdate = false;
    group.add(L, L.target);
    spotLights.push(L);
  }

  // ---- vehicle lights ----
  const coneGeo = new THREE.PlaneGeometry(1, 1); coneGeo.rotateX(-Math.PI / 2); coneGeo.translate(0, 0, -0.5);   // local -z forward, 0..1
  const cones = instanced(coneGeo, lightBlend(new THREE.ShaderMaterial({ vertexShader: DECAL_VERT, fragmentShader: CONE_FRAG,
    uniforms: { uColor: { value: new THREE.Color(0.95, 0.97, 1.0).multiplyScalar(5.0) }, uK: uCar } })), MAX_CARS);
  cones.renderOrder = 5;
  const glowGeo = new THREE.PlaneGeometry(1, 1);
  const glows = instanced(glowGeo, addBlend(new THREE.ShaderMaterial({ vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    uniforms: { uColor: { value: new THREE.Color(1.0, 0.06, 0.03).multiplyScalar(1.1) }, uK: uCar } })), MAX_CARS);
  glows.renderOrder = 6;
  cones.count = glows.count = 0;
  group.add(cones, glows);

  // ---- wet mirror streaks: floodlights + every car's head and tail lights ----
  const nStreak = spots.length + MAX_CARS * 2;
  const sGeo = new THREE.PlaneGeometry(1, 1); sGeo.rotateX(-Math.PI / 2); sGeo.translate(0.5, 0, 0);   // x 0..1 along, z -0.5..0.5
  // uv.x runs 0..1 along x after the translate (PlaneGeometry uv.x follows +x), uv.y across
  sGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(nStreak * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const streaks = instanced(sGeo, addBlend(new THREE.ShaderMaterial({ vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG, uniforms: { uK: uWet } })), nStreak);
  streaks.renderOrder = 6;
  {
    const col = sGeo.attributes.aColor.array, kA = sGeo.attributes.aK.array;
    spots.forEach((s, k) => {
      // starts on the track under the tower (the mirror image lies on the road, not behind the barrier)
      const lat = s.side * (T.width * 0.35), x = T.px[s.i] + T.nx[s.i] * lat, z = T.pz[s.i] + T.nz[s.i] * lat;
      M.compose(P.set(x, 0.06, z), Q.identity(), S.set(45, 1, 2.2)); streaks.setMatrixAt(k, M);
      col.set([1.0, 0.9, 0.75], k * 3); kA[k] = 0.7;
    });
  }
  streaks.count = spots.length;
  group.add(streaks);
  const showStreaks = lvl !== 'low';

  let headOn = 0;
  // cars: the race field ({x, z, h, kind}); focus: the player (spot lights follow it); night 0..1; wet 0..1; rain 0..1
  function update(cars, focus, night, wet = 0, rain = 0) {
    uNight.value = smooth(0.25, 0.8, night);
    const want = Math.max(smooth(0.35, 0.85, night), Math.min(1, rain * 1.2) * 0.35);
    headOn += (want - headOn) * 0.08;
    uCar.value = headOn;
    uWet.value = showStreaks ? wet * Math.max(uNight.value, headOn) : 0;
    group.visible = uNight.value > 0.002 || headOn > 0.01;
    if (!group.visible) return;
    // nearest towers get the real lights
    if (spotLights.length && focus) {
      const near = spots.map((s, k) => [(s.x - focus.x) ** 2 + (s.z - focus.z) ** 2, k]).sort((a, b) => a[0] - b[0]);
      spotLights.forEach((L, j) => {
        const s = spots[near[j]?.[1]];
        if (!s) { L.intensity = 0; return; }
        L.position.set(s.x, 16, s.z);
        L.target.position.set(T.px[s.i] - T.nx[s.i] * s.side * 4, 0, T.pz[s.i] - T.nz[s.i] * s.side * 4);
        L.target.updateMatrixWorld();
        L.intensity = 1400 * uNight.value;
        L.shadow.needsUpdate = true;                 // cars move under it: refresh every frame while lit
      });
    }
    // vehicles
    const n = Math.min(MAX_CARS, cars ? cars.length : 0);
    const kc = cones.geometry.attributes.aK.array, kg = glows.geometry.attributes.aK.array;
    const sCol = streaks.geometry.attributes.aColor.array, sK = streaks.geometry.attributes.aK.array;
    let ns = spots.length;
    for (let k = 0; k < n; k++) {
      const c = cars[k], pr = PROFILES[c.kind] || PROFILES.car;
      const ch = Math.cos(c.h), sh = Math.sin(c.h);
      const off = c.fallen > 0 ? 0 : 1;
      // cone: starts at the nose, 26 m long, 11 m wide at the far end; local -z is forward
      Q.setFromAxisAngle(UP, -c.h - Math.PI / 2);
      M.compose(P.set(c.x + ch * pr.front, 0.06, c.z + sh * pr.front), Q, S.set(11 * pr.head, 1, 26 * pr.head)); cones.setMatrixAt(k, M);
      kc[k] = pr.head * off;
      M.compose(P.set(c.x + ch * pr.rear, pr.rearY, c.z + sh * pr.rear), Q.identity(), S.set(0.42 * pr.tail, 1, 1)); glows.setMatrixAt(k, M);
      kg[k] = pr.tail * off;
      // wet streaks: one white from the headlights, one red from the tail light
      M.compose(P.set(c.x + ch * (pr.front + 1), 0.06, c.z + sh * (pr.front + 1)), Q.identity(), S.set(14, 1, 0.9)); streaks.setMatrixAt(ns, M);
      sCol.set([0.9, 0.92, 1.0], ns * 3); sK[ns++] = 0.25 * headOn * pr.head * off;
      M.compose(P.set(c.x + ch * pr.rear, 0.06, c.z + sh * pr.rear), Q.identity(), S.set(12, 1, 0.7)); streaks.setMatrixAt(ns, M);
      sCol.set([1.0, 0.08, 0.04], ns * 3); sK[ns++] = 0.6 * headOn * pr.tail * off;
    }
    cones.count = glows.count = n;
    streaks.count = ns;
    for (const m of [cones, glows, streaks]) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aK.needsUpdate = true; }
    streaks.geometry.attributes.aColor.needsUpdate = true;
  }
  function dispose() {
    group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); o.shadow?.map?.dispose(); });
    scene.remove(group);
  }
  return { update, dispose, group };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Tunnel strip lights: a warm pool on the road under each lamp of a covered section, lit day and night (the
// vault shades the road from the sun). tun = { kMid, half } in track samples; lamps every ~12 m like the
// emissive lamp boxes along the crown (landmarks.js). One instanced draw on every setting.
export function createTunnelLights(scene, T, tun, opts = {}) {
  const width = opts.width ?? T.width + 2, every = Math.max(1, Math.round(12 / T.ds));
  const ks = [];
  for (let j = -tun.half + 2; j <= tun.half - 2; j += every) ks.push((tun.kMid + j + T.n) % T.n);
  if (!ks.length) return null;
  const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
  const mat = lightBlend(new THREE.ShaderMaterial({ vertexShader: DECAL_VERT, fragmentShader: POOL_FRAG,
    uniforms: { uColor: { value: new THREE.Color(1.0, 0.86, 0.62).multiplyScalar(opts.k ?? 3.2) }, uK: { value: 1 } } }));
  const pools = instanced(g, mat, ks.length);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  ks.forEach((k, i) => {
    Q.setFromAxisAngle(UP, -T.ang[k]);
    M.compose(P.set(T.px[k], 0.05, T.pz[k]), Q, S.set(15, 1, width)); pools.setMatrixAt(i, M);
    pools.geometry.attributes.aK.array[i] = 1;
  });
  pools.renderOrder = 4; pools.name = 'tunnel-lights';
  scene.add(pools);
  return { mesh: pools, dispose() { scene.remove(pools); g.dispose(); mat.dispose(); } };
}
