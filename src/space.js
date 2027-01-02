// Scenery for the space circuits (theme.space; sky in spacesky.js, spectators in aliens.js). Procedural only:
//   red      rust ground, dunes and flat-topped mesas, a huge shield volcano, scattered rocks, dust devils,
//            dust storms (weather 'dust': haze, a dusty track and blowing grit)
//   ice      blue-white ice with a frozen sea of glowing fissures, pressure ridges, venting geysers and
//            polished-ice sectors marked on the track (circuit.surface)
//   lava     black basalt with glowing cracks, lava lakes and rivers, volcanoes erupting in the distance,
//            falling ash (weather 'ash': ash storms)
//   crystal  a forest of giant translucent crystal spires, glowing plants and floating rocks
//   station  a metal deck with panel lines, habitat modules, tunnels through the modules over the track,
//            neon trackside light strips, light gantries, solar arrays and the planet below
//   asteroid cratered regolith on a small world whose horizon falls away, boulders, kicker ramps at the
//            crests (circuit.crests), nearby asteroids drifting across the starfield
// buildSpaceWorld returns { update(dt), setWet(k, roadMat) (true when it handled the road for dust/ash),
// setWeather(w) }.
import * as THREE from '../vendor/three.module.js';
import { makeNoise, terrainPatch, terrainMaterial, buildGlows } from './terrain.js';
import { locate } from './track.js';
import { detail, quality } from './quality.js';
import { useSkyEnv } from './sky.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const C = (h) => new THREE.Color(h);
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const wrapDot = (g, w, h, x, y, r, fill) => { for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.beginPath(); g.arc(x + ox, y + oy, r, 0, 6.2832); fill(); } };
function speckle(g, w, h, base, spread, n) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * spread;
    g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`;
    g.fillRect(Math.random() * w, Math.random() * h, rnd(1, 3), rnd(1, 3));
  }
}
function blotches(g, w, h, n, rgba, r0, r1) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = rnd(r0, r1);
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, rgba); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, 2 * r, 2 * r);
    }
  }
}
function crackLines(g, w, h, n, style, width) {
  g.strokeStyle = style; g.lineWidth = width; g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    let x = Math.random() * w, y = Math.random() * h, a = Math.random() * 6.28;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 12; k++) { a += rnd(-0.7, 0.7); x += Math.cos(a) * rnd(6, 18); y += Math.sin(a) * rnd(6, 18); g.lineTo(x, y); }
    g.stroke();
  }
}

// Distance to the centreline on a coarse grid (bilinear), for masking terrain and scattering props quickly.
function distField(T, cx, cz, half, res = 24) {
  const n = Math.ceil((2 * half) / res) + 1, d = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx - half + i * res, z = cz - half + j * res;
    let best = Infinity;
    for (let k = 0; k < T.n; k += 3) { const dd = (x - T.px[k]) ** 2 + (z - T.pz[k]) ** 2; if (dd < best) best = dd; }
    d[j * n + i] = Math.sqrt(best);
  }
  return (x, z) => {
    const gx = clamp((x - cx + half) / res, 0, n - 1.001), gz = clamp((z - cz + half) / res, 0, n - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j;
    const a = d[j * n + i], b = d[j * n + i + 1], c = d[(j + 1) * n + i], e = d[(j + 1) * n + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v;
  };
}

// ---- particles in a box that follows the camera (dust, ash, grit): one draw call, all on the GPU ----
function boxParticles(scene, { count, box, vel, size, color, swirl = 0, glow = 0 }) {
  const n = count, seed = new Float32Array(n * 4), pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const U = { uTime: { value: 0 }, uAmount: { value: 0 }, uBox: { value: new THREE.Vector3(...box) }, uVel: { value: new THREE.Vector3(...vel) },
    uSize: { value: size }, uColor: { value: C(color) }, uSwirl: { value: swirl }, uGlow: { value: glow } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec4 seed; uniform float uTime, uAmount, uSize, uSwirl; uniform vec3 uBox, uVel; varying float vA;
      void main(){
        vec3 p = seed.xyz * uBox + uVel * (0.6 + 0.8 * seed.w) * uTime;
        p.x += sin(uTime * 0.7 + seed.w * 30.0) * uSwirl; p.z += cos(uTime * 0.6 + seed.x * 30.0) * uSwirl;
        p = mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5 + cameraPosition;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = length(p - cameraPosition);
        vA = step(fract(seed.w * 7.31), uAmount) * (1.0 - smoothstep(0.35, 0.5, d / uBox.x));
        gl_PointSize = clamp(uSize * 700.0 / max(1.0, -mv.z), 1.0, 48.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uGlow; varying float vA;
      void main(){ if (vA <= 0.0) discard; float r = length(gl_PointCoord - 0.5); float a = (1.0 - smoothstep(0.1, 0.5, r)) * vA;
        gl_FragColor = vec4(uColor * (1.0 + uGlow), a * 0.8); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 4;
  scene.add(pts);
  return { U, pts };
}

// World-space bursts: geysers (cold plumes) and eruptions (glowing lava bombs). emitters: [{x, y, z, h, period, phase}]
// g: the world's gravity (m/s^2): plumes rise and fall slower on a small moon
function bursts(scene, emitters, { per, color, size, spread, hot = 0, life = 4, g = 9.81 }) {
  const n = emitters.length * per, base = new Float32Array(n * 4), prm = new Float32Array(n * 4), pos = new Float32Array(n * 3);
  emitters.forEach((e, k) => {
    for (let j = 0; j < per; j++) {
      const i = k * per + j;
      base.set([e.x, e.y, e.z, e.h], i * 4);
      prm.set([Math.random(), rnd(-1, 1), rnd(-1, 1), e.phase], i * 4);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aBase', new THREE.BufferAttribute(base, 4));
  geo.setAttribute('aPrm', new THREE.BufferAttribute(prm, 4));
  const U = { uTime: { value: 0 }, uColor: { value: C(color) }, uSize: { value: size }, uSpread: { value: spread }, uHot: { value: hot }, uLife: { value: life }, uPeriod: { value: emitters[0]?.period || 10 }, uG: { value: g } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec4 aBase, aPrm; uniform float uTime, uSize, uSpread, uLife, uPeriod, uHot, uG; varying float vA, vAge;
      void main(){
        // each emitter erupts for a while every uPeriod seconds; particles loop through their life inside it
        float cyc = mod(uTime + aPrm.w * uPeriod, uPeriod);
        float on = smoothstep(0.0, 1.0, cyc) * (1.0 - smoothstep(uLife * 1.6, uLife * 2.0, cyc));
        float age = fract(uTime / uLife + aPrm.x);
        float H = aBase.w;
        vec3 p = aBase.xyz;
        float v0 = sqrt(2.0 * uG * H) * (0.7 + 0.3 * fract(aPrm.x * 13.0));
        float t = age * uLife;
        p.y += max(0.0, v0 * t - 0.5 * uG * t * t * (uHot > 0.5 ? 1.0 : 0.6));
        p.xz += vec2(aPrm.y, aPrm.z) * uSpread * (0.3 + age * (uHot > 0.5 ? 2.5 : 1.6));
        vA = on * (1.0 - age) * smoothstep(0.0, 0.05, age);
        vAge = age;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(uSize * (uHot > 0.5 ? 1.0 : 0.5 + 1.5 * age) * 700.0 / max(1.0, -mv.z), 1.0, 96.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uHot; varying float vA, vAge;
      void main(){ if (vA <= 0.001) discard; float r = length(gl_PointCoord - 0.5); float a = (1.0 - smoothstep(0.05, 0.5, r)) * vA;
        vec3 c = uHot > 0.5 ? mix(vec3(1.0, 0.85, 0.4) * 2.2, vec3(0.6, 0.12, 0.02), vAge) : uColor;
        gl_FragColor = vec4(c, a * (uHot > 0.5 ? 1.0 : 0.55)); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 4;
  scene.add(pts);
  return U;
}

// A lumpy rock: icosahedron pushed about by noise.
function rockGeo(r, detailLevel, seed, flat = 0.8) {
  const N = makeNoise(seed);
  const g = new THREE.IcosahedronGeometry(r, detailLevel);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.35 * N.fbm(v.x / r * 1.3 + 5, v.z / r * 1.3 + v.y / r, 4);
    v.multiplyScalar(k); v.y *= flat;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Glowing animated surface (lava): emissive flowing noise, HDR so it blooms.
function lavaMaterial(U) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float uTime; varying vec3 vW;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float f = 0.0, a = 0.5; for (int k = 0; k < 5; k++) { f += a * vn(p); p = p * 2.07 + 3.1; a *= 0.5; } return f; }
      void main(){
        vec2 p = vW.xz * 0.06;
        float n = fbm(p + vec2(uTime * 0.05, uTime * 0.03) + fbm(p * 1.7 - uTime * 0.04) * 1.5);
        float crust = smoothstep(0.45, 0.62, n);
        vec3 hot = mix(vec3(3.2, 1.3, 0.25), vec3(4.0, 2.6, 0.8), smoothstep(0.2, 0.35, n));
        vec3 col = mix(hot, vec3(0.06, 0.03, 0.025), crust);
        col += vec3(1.6, 0.4, 0.05) * (1.0 - smoothstep(0.5, 0.66, n)) * crust * 0.6;     // glowing seams in the crust
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// PERF (QA: Meridian Station had 571 draw calls on Low): the scenery here is hundreds of small static meshes
// (habitat modules, solar wings, gantries, masts, tunnel rings). Once built, the static ones are merged per
// material and per 400 m cell into one mesh each, in world space: same look, a fraction of the draw calls, and the
// cells still let off-screen scenery be culled. Left alone: anything animated (it carries userData), instanced,
// transparent, sorted (renderOrder), shader-driven, or parented to something that moves.
const BAKE_CELL = 400;
export function bakeStatic(scene, before) {
  const groups = new Map(), taken = [];
  const still = (o) => { for (let p = o; p && p !== scene; p = p.parent) if (Object.keys(p.userData || {}).length) return false; return true; };
  for (const top of scene.children) {
    if (before.has(top)) continue;
    top.updateMatrixWorld(true);
    top.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.visible || o.renderOrder) return;
      const m = o.material, g = o.geometry;
      if (Array.isArray(m) || !m || m.transparent || m.isShaderMaterial || m.isRawShaderMaterial || !g?.attributes?.position || !g.attributes.normal) return;
      if (Object.keys(g.morphAttributes || {}).length || g.groups?.length > 1 || !still(o)) return;
      if (o.children.some((c) => c.isMesh && !still(c))) return;
      const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
      const sig = ['uv', 'color'].map((a) => (g.attributes[a] ? a : '')).join('');
      const key = `${m.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${sig}|${Math.floor(p.x / BAKE_CELL)},${Math.floor(p.z / BAKE_CELL)}`;
      (groups.get(key) || groups.set(key, []).get(key)).push(o);
    });
  }
  let merged = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    let nv = 0, ni = 0;
    for (const o of list) { nv += o.geometry.attributes.position.count; ni += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; }
    const hasUv = !!list[0].geometry.attributes.uv, hasCol = !!list[0].geometry.attributes.color;
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), UV = hasUv ? new Float32Array(nv * 2) : null, C = hasCol ? new Float32Array(nv * 3) : null;
    const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    let vo = 0, io = 0;
    for (const o of list) {
      const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, n = pos.count;
      nm.getNormalMatrix(o.matrixWorld);
      for (let k = 0; k < n; k++) {
        v.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld); P.set([v.x, v.y, v.z], (vo + k) * 3);
        v.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize(); N.set([v.x, v.y, v.z], (vo + k) * 3);
        if (UV) UV.set([g.attributes.uv.getX(k), g.attributes.uv.getY(k)], (vo + k) * 2);
        if (C) C.set([g.attributes.color.getX(k), g.attributes.color.getY(k), g.attributes.color.getZ(k)], (vo + k) * 3);
      }
      // a mirrored transform flips the winding: swap two corners so the faces still point out
      const flip = o.matrixWorld.determinant() < 0;
      const idx = g.index ? g.index.array : null, m = idx ? idx.length : n;
      for (let k = 0; k < m; k += 3) {
        const a = idx ? idx[k] : k, b = idx ? idx[k + 1] : k + 1, c = idx ? idx[k + 2] : k + 2;
        I[io++] = vo + a; I[io++] = vo + (flip ? c : b); I[io++] = vo + (flip ? b : c);
      }
      vo += n;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    if (UV) geo.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    if (C) geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
    geo.setIndex(new THREE.BufferAttribute(I, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, list[0].material);
    mesh.castShadow = list[0].castShadow; mesh.receiveShadow = list[0].receiveShadow; mesh.name = 'baked';
    scene.add(mesh);
    for (const o of list) { o.parent.remove(o); taken.push(o); }
    merged += list.length;
  }
  // drop groups left empty, and the source geometries nothing else uses
  for (const top of [...scene.children]) if (!before.has(top) && top.isGroup && !top.children.length) scene.remove(top);
  const live = new Set(); scene.traverse((o) => { if (o.geometry) live.add(o.geometry); });
  for (const o of taken) if (!live.has(o.geometry)) o.geometry.dispose();
  return merged;
}

export function buildSpaceWorld(scene, T, circuit, theme, ctx) {
  const before = new Set(scene.children);
  const kind = theme.space;
  const AIRLESS = kind === 'ice' || kind === 'station' || kind === 'asteroid';
  const { cx, cz, span, WALL } = ctx;
  const D = detail(), lvl = quality().level, lo = lvl === 'low', hi = lvl === 'high';
  const U = { uTime: { value: 0 } };
  const updaters = [];
  const seed = Math.round(T.L) ^ 0x51ac;
  const N = makeNoise(seed);
  const R0 = span * 0.5 + 260;
  const df = distField(T, cx, cz, span * 0.5 + 1200, 30);
  const free = (x, z, r) => df(x, z) > WALL + r;
  const ground = ctx.ground;
  const HEAD = Math.atan2(T.tz[0], T.tx[0]);       // start-straight direction: big landmarks go where the grid looks
  const gMat = ground.material;
  const setGround = (tex, extra = {}) => {
    const rep = gMat.map ? gMat.map.repeat.clone() : new THREE.Vector2(100, 100);
    tex.repeat.copy(rep);
    gMat.map = tex;
    Object.assign(gMat, extra);
    gMat.needsUpdate = true;
  };
  const seg = Math.round(D.terrainSeg * 0.85);
  let dustK = 0, stormFx = null, stormColor = null, weather = null;

  // ---- shared: a ring of far terrain from height/paint functions (masked off near the circuit)
  const terrain = (H, paint, R1 = R0 + 3400, base = -6) => {
    const mask = (x, z) => smooth(WALL + 140, WALL + 520, df(x, z));
    const m = terrainPatch({ x0: cx - R1, z0: cz - R1, x1: cx + R1, z1: cz + R1, nx: seg, nz: seg,
      height: (x, z) => { const k = mask(x, z); return k > 0 ? k * H(x, z) : 0; }, paint, base });
    // no cloud shadows; airless worlds get almost no aerial haze (terrain.js terrainMaterial)
    m.material.dispose();
    m.material = terrainMaterial(900, AIRLESS ? 60000 : 7500, 0.62, { shadows: false });
    m.name = 'space-terrain';
    scene.add(m);
    return m;
  };

  // ---- glass canopies over the grandstands on airless worlds (people need air, aliens too)
  const canopies = () => {
    if (!ctx.placedStands?.length) return;
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
    useSkyEnv(glass, 1.4);
    const frame = std(0x8a929c, { metalness: 0.6, roughness: 0.4 });
    for (const st of ctx.placedStands) {
      const i = st.i, side = st.side, lat = side * (WALL + 5);
      const g = new THREE.Group();
      // a half-cylinder vault along the stand (local x), over the seats (local z -1..11, roof at 9.5 m)
      const vault = new THREE.CylinderGeometry(10.5, 10.5, st.len + 3, 24, 1, true, 0, Math.PI);
      vault.rotateZ(Math.PI / 2); vault.scale(1, 1.25, 1); vault.translate(0, 1.8, 6);
      g.add(new THREE.Mesh(vault, glass));
      const ribGeo = new THREE.TorusGeometry(10.5, 0.12, 5, 20, Math.PI); ribGeo.rotateY(Math.PI / 2); ribGeo.scale(1, 1.25, 1);
      for (let x = -st.len / 2 - 1.5; x <= st.len / 2 + 1.6; x += 8) {
        const rib = new THREE.Mesh(ribGeo, frame); rib.position.set(x, 1.8, 6); g.add(rib);
      }
      g.position.set(T.px[i] + T.nx[i] * lat, 0, T.pz[i] + T.nz[i] * lat);
      g.rotation.y = -T.ang[i] + (side > 0 ? 0 : Math.PI);
      scene.add(g);
    }
  };

  // ---- shared: scattered boulders
  const boulders = (count, color, rMin, rMax, near = 12, far = 420, flat = 0.7) => {
    const geo = rockGeo(1, 1, seed + 3, flat);
    const inst = new THREE.InstancedMesh(geo, std(color, { flatShading: true, roughness: 0.95 }), count);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    let k = 0, tries = 0;
    while (k < count && tries < count * 30) {
      tries++;
      const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (WALL + rnd(near, far));
      const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
      const r = rnd(rMin, rMax) * (Math.random() < 0.1 ? 3 : 1);
      if (!free(x, z, near + r)) continue;
      q.setFromEuler(new THREE.Euler(rnd(-0.3, 0.3), rnd(0, 6.28), rnd(-0.3, 0.3)));
      m4.compose(p.set(x, r * 0.15, z), q, s.set(r, r, r)); inst.setMatrixAt(k, m4);
      inst.setColorAt(k, col.setHex(color).offsetHSL(0, 0, rnd(-0.08, 0.06)));
      k++;
    }
    inst.count = k; inst.castShadow = true; inst.receiveShadow = true;
    scene.add(inst);
    return inst;
  };

  // =====================================================================================================
  if (kind === 'red') {
    setGround(canvasTex(512, 512, (g, w, h) => {
      speckle(g, w, h, '#b25a35', 60, 26000);
      blotches(g, w, h, 40, 'rgba(230,150,90,.18)', 30, 90);
      blotches(g, w, h, 40, 'rgba(60,20,10,.16)', 20, 70);
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '50,22,14' : '220,150,110'},${rnd(0.3, 0.7)})`; const r = rnd(0.6, 2.4); wrapDot(g, w, h, Math.random() * w, Math.random() * h, r, () => g.fill()); }
      g.strokeStyle = 'rgba(255,200,150,.08)'; g.lineWidth = 2;
      for (let y = 0; y < h; y += 7) { g.beginPath(); g.moveTo(0, y + Math.sin(y) * 2); g.bezierCurveTo(w / 3, y + 4, 2 * w / 3, y - 4, w, y + Math.sin(y) * 2); g.stroke(); }   // wind ripples
    }));
    const sand = C(0xc0683a), rust = C(0x8a3a1e), dark = C(0x5a2414), pale = C(0xd99a66);
    terrain((x, z) => {
      const w = N.fbm(x * 0.0007, z * 0.0007, 3) * 900;
      const ph = (x * 0.6 + z * 0.4 + w) / 220;
      const dune = Math.pow(Math.abs(Math.sin(ph * Math.PI)), 0.6) * 55 * (0.5 + N.fbm(x * 0.002, z * 0.002, 3));
      const f = N.fbm(x * 0.0011 + 7, z * 0.0011, 5) + 0.12;
      const mesa = smooth(0.12, 0.16, f) * 160 + smooth(0.27, 0.3, f) * 90;     // flat tops with cliff bands
      return Math.max(dune, mesa) + 6 * N.fbm(x * 0.01, z * 0.01, 3);
    }, (x, y, z, slope, out) => {
      out.copy(sand).lerp(pale, smooth(0, 60, y) * 0.4);
      out.lerp(rust, smooth(0.2, 0.45, slope));
      const band = 0.5 + 0.5 * Math.sin(y * 0.25 + N.n2(x * 0.01, z * 0.01) * 2);
      out.multiplyScalar(1 - smooth(0.25, 0.5, slope) * (0.25 - band * 0.2));
      out.lerp(dark, smooth(0.5, 0.8, slope) * 0.5);
      out.multiplyScalar(0.92 + 0.15 * N.fbm(x * 0.004, z * 0.004, 3));
    });
    // near mesas: tall flat-topped buttes with strata, a few hundred metres from the circuit
    {
      const mats = std(0xffffff, { vertexColors: true, flatShading: true });
      for (let k = 0, tries = 0; k < 7 && tries < 400; tries++) {
        const a = Math.random() * 6.283, r = rnd(span * 0.3, span * 0.5 + 500);
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, rad = rnd(45, 110), hgt = rnd(60, 150);
        if (!free(x, z, rad * 1.25 + 40)) continue;
        const geo = new THREE.CylinderGeometry(rad * 0.82, rad * 1.18, hgt, 22, 8);
        const p = geo.attributes.position, v = new THREE.Vector3(), cols = new Float32Array(p.count * 3), col = new THREE.Color();
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i);
          const ang = Math.atan2(v.z, v.x), wob = 1 + 0.18 * N.n2(Math.cos(ang) * 3 + k * 7, Math.sin(ang) * 3 + v.y * 0.02);
          if (Math.abs(v.y) < hgt / 2 - 0.1) { v.x *= wob; v.z *= wob; }
          p.setXYZ(i, v.x, v.y, v.z);
          const yy = (v.y + hgt / 2) / hgt;
          col.copy(rust).lerp(pale, 0.5 + 0.5 * Math.sin(yy * 26 + k)).lerp(dark, yy < 0.15 ? 0.4 : 0);
          if (v.y > hgt / 2 - 0.1) col.copy(sand);
          cols.set([col.r, col.g, col.b], i * 3);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, mats); m.position.set(x, hgt / 2 - 2, z); m.castShadow = true; m.receiveShadow = true;
        scene.add(m); k++;
      }
    }
    // the shield volcano: a vast, gentle cone with a caldera, far beyond the circuit
    {
      const a = HEAD + 0.32, dist = span * 0.5 + 4600, vx = cx + Math.cos(a) * dist, vz = cz + Math.sin(a) * dist;
      const prof = [];
      for (let k = 0; k <= 24; k++) { const t = k / 24; prof.push(new THREE.Vector2(3600 * (1 - t) + 380 * t, 1350 * Math.pow(Math.sin(t * Math.PI / 2), 1.6))); }
      prof.push(new THREE.Vector2(330, 1250), new THREE.Vector2(0, 1230));
      const geo = new THREE.LatheGeometry(prof, 48);
      const cols = new Float32Array(geo.attributes.position.count * 3), p = geo.attributes.position, col = new THREE.Color();
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i); col.copy(rust).lerp(pale, smooth(200, 1300, y) * 0.55).multiplyScalar(0.85 + 0.2 * N.n2(p.getX(i) * 0.004, p.getZ(i) * 0.004));
        cols.set([col.r, col.g, col.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
      m.position.set(vx, -20, vz); scene.add(m);
    }
    boulders(lo ? 120 : 320, 0x6a2c18, 0.3, 1.4, 6, 260);
    // dust devils: tall, twisting, see-through columns wandering across the plain
    {
      const geo = new THREE.CylinderGeometry(14, 3, 160, 24, 16, true); geo.translate(0, 80, 0);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime }, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
        blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        vertexShader: `uniform float uTime; varying vec2 vUv; varying float vY; void main(){ vUv = uv; vY = position.y / 160.0; vec3 p = position;
          p.x += sin(vY * 5.0 + uTime * 0.8) * 6.0 * vY; p.z += cos(vY * 4.0 + uTime * 0.7) * 6.0 * vY;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vY;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
          void main(){ float n = vn(vec2(vUv.x * 10.0 + uTime * 1.6 + vY * 6.0, vY * 14.0 - uTime * 0.6)) * 0.6 + vn(vec2(vUv.x * 23.0 - uTime * 2.0, vY * 30.0)) * 0.4;
            float a = smoothstep(0.35, 0.8, n) * (1.0 - smoothstep(0.55, 1.0, vY)) * smoothstep(0.0, 0.08, vY) * 0.55;
            gl_FragColor = vec4(vec3(0.78, 0.5, 0.32), a); }`,
      });
      const devils = [];
      for (let k = 0; k < (lo ? 2 : 4); k++) {
        const m = new THREE.Mesh(geo, mat); m.renderOrder = 3;
        const a = rnd(0, 6.28), r = rnd(span * 0.45, span * 0.5 + 700);
        m.userData = { a, r, w: rnd(0.004, 0.01) * (Math.random() < 0.5 ? -1 : 1), s: rnd(0.6, 1.3) };
        m.scale.setScalar(m.userData.s); scene.add(m); devils.push(m);
      }
      updaters.push((dt) => { for (const m of devils) { const u = m.userData; u.a += u.w * dt; m.position.set(cx + Math.cos(u.a) * u.r, 0, cz + Math.sin(u.a) * u.r); m.rotation.y += dt * 1.5; } });
    }
    stormFx = boxParticles(scene, { count: lo ? 1500 : 4000, box: [90, 30, 90], vel: [16, -0.5, 6], size: 0.14, color: 0xd09a6a, swirl: 2 });
    stormColor = C(0xc98a58);
  }

  // =====================================================================================================
  if (kind === 'ice') {
    setGround(canvasTex(512, 512, (g, w, h) => {
      speckle(g, w, h, '#cfe1ef', 30, 18000);
      blotches(g, w, h, 30, 'rgba(120,170,220,.18)', 30, 110);
      blotches(g, w, h, 20, 'rgba(255,255,255,.35)', 20, 60);
      crackLines(g, w, h, 40, 'rgba(70,120,170,.35)', 1.2);
      crackLines(g, w, h, 18, 'rgba(255,255,255,.6)', 0.8);
      for (let i = 0; i < 600; i++) { g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
    }), { roughness: 0.35, metalness: 0.05 });
    // the frozen sea: glowing blue fissures in the ice all around (below the track surfaces)
    {
      const tex = canvasTex(1024, 1024, (g, w, h) => {
        g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
        g.shadowColor = '#3ad0ff'; g.shadowBlur = 10;
        crackLines(g, w, h, 46, 'rgba(70,200,255,.95)', 2.6);
        g.shadowBlur = 0;
        crackLines(g, w, h, 30, 'rgba(160,240,255,.8)', 1);
      });
      const size = span + 3000;
      tex.repeat.set(size / 260, size / 260);
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 2.2, 2.8), transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        polygonOffset: true, polygonOffsetFactor: 5, polygonOffsetUnits: 5 });
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      sea.rotation.x = -Math.PI / 2; sea.position.set(cx, -0.06, cz); sea.renderOrder = 1;
      scene.add(sea);
      updaters.push(() => { mat.color.setRGB(1.6, 2.2, 2.8).multiplyScalar(0.8 + 0.25 * Math.sin(U.uTime.value * 0.9)); });
    }
    const snow = C(0xeaf3fb), blue = C(0x9cc4e4), deep = C(0x4a78a8), grey = C(0x8a9aac);
    terrain((x, z) => {
      const r = N.ridged(x * 0.0012, z * 0.0012, 5);
      const ridge = Math.pow(r, 2.2) * 140;
      const far = smooth(R0 + 600, R0 + 2600, Math.hypot(x - cx, z - cz));
      return ridge * (0.4 + 0.6 * far) + far * 380 * Math.pow(N.ridged(x * 0.0006 + 3, z * 0.0006, 5), 1.8);
    }, (x, y, z, slope, out) => {
      out.copy(snow).lerp(blue, smooth(0.15, 0.4, slope)).lerp(deep, smooth(0.45, 0.75, slope) * 0.7);
      out.lerp(grey, smooth(200, 420, y) * smooth(0.3, 0.6, slope) * 0.5);
      out.multiplyScalar(0.95 + 0.08 * N.fbm(x * 0.005, z * 0.005, 3));
    });
    boulders(lo ? 80 : 200, 0xb8d0e6, 0.4, 1.6, 6, 300, 0.6);
    // ice spikes (pressure shards) poking out of the plain
    {
      const geo = new THREE.ConeGeometry(1, 1, 5); geo.translate(0, 0.5, 0);
      const n = lo ? 60 : 160, inst = new THREE.InstancedMesh(geo, std(0xd8ecff, { roughness: 0.15, metalness: 0.1, flatShading: true, transparent: true, opacity: 0.85 }), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
      let k = 0;
      for (let t = 0; t < n * 20 && k < n; t++) {
        const x = cx + rnd(-span * 0.5 - 500, span * 0.5 + 500), z = cz + rnd(-span * 0.5 - 500, span * 0.5 + 500), r = rnd(1, 4);
        if (!free(x, z, 25 + r)) continue;
        q.setFromEuler(new THREE.Euler(rnd(-0.35, 0.35), rnd(0, 6), rnd(-0.35, 0.35)));
        m4.compose(p.set(x, -0.5, z), q, s.set(r, r * rnd(2.5, 6), r)); inst.setMatrixAt(k++, m4);
      }
      inst.count = k; inst.castShadow = true; scene.add(inst);
    }
    // geysers: vents with icy mounds, erupting in turn
    {
      const em = [];
      for (let t = 0; t < 400 && em.length < (lo ? 4 : 7); t++) {
        const a = rnd(0, 6.28), r = rnd(span * 0.15, span * 0.5 + 300), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (!free(x, z, 60) || em.some((e) => Math.hypot(e.x - x, e.z - z) < 160)) continue;
        em.push({ x, y: 2, z, h: rnd(60, 140), period: 14, phase: Math.random() });
        const mound = new THREE.Mesh(new THREE.ConeGeometry(12, 5, 12, 1, true), std(0xe4f2ff, { roughness: 0.4 }));
        mound.position.set(x, 2.3, z); scene.add(mound);
      }
      const B = bursts(scene, em, { per: lo ? 90 : 200, color: 0xeef6ff, size: 2.2, spread: 5, life: 4.5, g: 9.81 * (T.gravity ?? 1) });
      updaters.push(() => { B.uTime.value = U.uTime.value; });
    }
    // polished-ice sectors: a mirror-like glaze over the asphalt (circuit.surface)
    if (T.mu) {
      const pos = [], idx = [];
      const hw = T.hw;
      let run = 0;
      for (let i = 0; i <= T.n; i++) {
        const k = i % T.n, on = T.mu[k] < 0.97;
        if (!on) { run = 0; continue; }
        const b = pos.length / 3;
        for (const l of [-hw, hw]) pos.push(T.px[k] + T.nx[k] * l, 0.036, T.pz[k] + T.nz[k] * l);
        if (run > 0) idx.push(b - 2, b - 1, b, b - 1, b + 1, b);
        run++;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      if (g.attributes.normal.count && g.attributes.normal.getY(0) < 0) { for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; } g.setIndex(idx); g.computeVertexNormals(); }
      const glaze = new THREE.MeshStandardMaterial({ color: 0xc8e6ff, transparent: true, opacity: 0.55, roughness: 0.04, metalness: 0.4, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      useSkyEnv(glaze, 1.2);
      const m = new THREE.Mesh(g, glaze); m.renderOrder = 2; m.receiveShadow = true; scene.add(m);
    }
    canopies();
  }

  // =====================================================================================================
  if (kind === 'lava') {
    const crackTex = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.shadowColor = '#ff6010'; g.shadowBlur = 6;
      crackLines(g, w, h, 30, 'rgba(255,120,30,.95)', 1.6);
    });
    setGround(canvasTex(512, 512, (g, w, h) => {
      speckle(g, w, h, '#2a2624', 50, 24000);
      blotches(g, w, h, 30, 'rgba(0,0,0,.3)', 20, 80);
      blotches(g, w, h, 20, 'rgba(90,70,60,.15)', 20, 60);
      crackLines(g, w, h, 30, 'rgba(10,8,8,.8)', 2.2);
    }), { emissive: new THREE.Color(1, 1, 1), emissiveMap: crackTex, emissiveIntensity: 1.6, roughness: 0.85 });
    crackTex.repeat.copy(gMat.map.repeat);
    const basalt = C(0x1e1a1a), ash = C(0x4a4442), rust = C(0x5a2a18);
    terrain((x, z) => {
      const r = N.ridged(x * 0.0014, z * 0.0014, 5);
      const far = smooth(R0 + 400, R0 + 2400, Math.hypot(x - cx, z - cz));
      return Math.pow(r, 1.8) * (70 + 380 * far);
    }, (x, y, z, slope, out) => {
      out.copy(basalt).lerp(ash, smooth(80, 300, y) * 0.5).lerp(rust, smooth(0.3, 0.6, slope) * 0.25);
      out.multiplyScalar(0.85 + 0.25 * N.fbm(x * 0.006, z * 0.006, 3));
    });
    // lava lakes and rivers beside the circuit
    const lavaMat = lavaMaterial(U);
    {
      const lakes = [];
      for (let t = 0; t < 600 && lakes.length < (lo ? 6 : 11); t++) {
        const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, rad = rnd(18, 70);
        const lat = side * (WALL + rad + rnd(14, 120));
        const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
        if (!free(x, z, rad + 12) || lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.rad + rad + 30)) continue;
        lakes.push({ x, z, rad });
        const g = new THREE.CircleGeometry(rad, 28);
        const p = g.attributes.position;
        for (let v = 1; v < p.count; v++) { const a = Math.atan2(p.getY(v), p.getX(v)), k = 0.75 + 0.35 * N.n2(Math.cos(a) * 2 + i, Math.sin(a) * 2); p.setXY(v, p.getX(v) * k, p.getY(v) * k); }
        g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, lavaMat); m.position.set(x, 0.02, z); scene.add(m);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(rad * 0.92, rad * 0.12, 5, 28), std(0x1a1414, { flatShading: true }));
        rim.rotation.x = -Math.PI / 2; rim.scale.set(1, 1, 0.35); rim.position.set(x, 0, z); scene.add(rim);
      }
      // rivers: meandering glowing ribbons that keep clear of the circuit
      for (let r = 0; r < (lo ? 2 : 4); r++) {
        let a = rnd(0, 6.28), x = cx + Math.cos(a) * (span * 0.5 + 700), z = cz + Math.sin(a) * (span * 0.5 + 700);
        let h = a + Math.PI + rnd(-0.5, 0.5);
        const pts = [];
        for (let k = 0; k < 160; k++) {
          h += N.n2(k * 0.15, r * 10) * 0.25;
          const nx = x + Math.cos(h) * 14, nz = z + Math.sin(h) * 14;
          if (!free(nx, nz, 22)) { h += 0.6; continue; }
          x = nx; z = nz; pts.push([x, z]);
        }
        if (pts.length < 8) continue;
        const pos = [], idx = [];
        pts.forEach(([px, pz], k) => {
          const [qx, qz] = pts[Math.min(pts.length - 1, k + 1)], [ox, oz] = pts[Math.max(0, k - 1)];
          let tx = qx - ox, tz = qz - oz; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
          const w = 5 + 4 * Math.sin(k * 0.3 + r);
          pos.push(px - tz * w, 0.025, pz + tx * w, px + tz * w, 0.025, pz - tx * w);
          if (k) { const b = k * 2; idx.push(b - 2, b, b - 1, b - 1, b, b + 1); }
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
        const m = new THREE.Mesh(g, lavaMat); m.material.side = THREE.DoubleSide; scene.add(m);
      }
    }
    // volcanoes on the horizon: cones with glowing craters, erupting now and then
    {
      const em = [];
      for (let k = 0; k < 3; k++) {
        const a = HEAD - 0.25 + k * 2.1 + rnd(-0.15, 0.15), d = span * 0.5 + rnd(1800, 3000), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        const hgt = rnd(500, 900), rad = hgt * 2.2;
        const geo = new THREE.LatheGeometry([new THREE.Vector2(rad, 0), new THREE.Vector2(rad * 0.45, hgt * 0.6), new THREE.Vector2(rad * 0.12, hgt), new THREE.Vector2(rad * 0.08, hgt * 0.93)], 28);
        const m = new THREE.Mesh(geo, std(0x161212, { flatShading: true })); m.position.set(x, -10, z); scene.add(m);
        const glow = new THREE.Mesh(new THREE.CircleGeometry(rad * 0.085, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.4, 0.3), fog: false }));
        glow.rotation.x = -Math.PI / 2; glow.position.set(x, hgt * 0.93 - 9, z); scene.add(glow);
        em.push({ x, y: hgt - 10, z, h: rnd(250, 420), period: 9, phase: k / 3 });
      }
      const B = bursts(scene, em, { per: lo ? 120 : 260, color: 0xff6020, size: 18, spread: 60, hot: 1, life: 6, g: 9.81 * (T.gravity ?? 1) });
      updaters.push(() => { B.uTime.value = U.uTime.value; });
    }
    boulders(lo ? 100 : 240, 0x221c1a, 0.4, 1.8, 6, 300);
    // ash: always a light fall; ash storms ('ash' weather) thicken it
    stormFx = boxParticles(scene, { count: lo ? 1500 : 3800, box: [80, 40, 80], vel: [2, -3, 1], size: 0.12, color: 0x6a6260, swirl: 1.5 });
    stormFx.base = 0.25;
    stormColor = C(0x3a3230);
    // embers drifting up from the lava
    const embers = boxParticles(scene, { count: lo ? 300 : 800, box: [120, 50, 120], vel: [0.5, 2.5, 0.3], size: 0.09, color: 0xff7020, swirl: 1.2, glow: 2.5 });
    embers.U.uAmount.value = 0.6;
    updaters.push(() => { embers.U.uTime.value = U.uTime.value; });
  }

  // =====================================================================================================
  if (kind === 'crystal') {
    const dotTex = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) { g.fillStyle = pick(['#40ffe0', '#c060ff', '#60a0ff']); wrapDot(g, w, h, Math.random() * w, Math.random() * h, rnd(0.8, 2.2), () => g.fill()); }
    });
    setGround(canvasTex(512, 512, (g, w, h) => {
      speckle(g, w, h, '#2f4f52', 50, 22000);
      blotches(g, w, h, 40, 'rgba(120,60,160,.22)', 20, 80);
      blotches(g, w, h, 30, 'rgba(40,140,130,.22)', 20, 70);
      for (let i = 0; i < 4000; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '90,200,180' : '150,90,200'},${rnd(0.1, 0.3)})`; const x = Math.random() * w, y = Math.random() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-2, 2), y - rnd(2, 5)); g.stroke(); }
    }), { emissive: new THREE.Color(1, 1, 1), emissiveMap: dotTex, emissiveIntensity: 1.2 });
    dotTex.repeat.copy(gMat.map.repeat);
    const moss = C(0x2e5a58), violet = C(0x5a3a80), teal = C(0x3a9a98), pale = C(0xb8a8e0);
    terrain((x, z) => {
      const f = N.fbm(x * 0.0009, z * 0.0009, 5) * 0.5 + 0.5;
      const far = smooth(R0 + 400, R0 + 2400, Math.hypot(x - cx, z - cz));
      return 30 + Math.pow(f, 1.5) * (120 + 380 * far) + 40 * Math.pow(N.ridged(x * 0.003, z * 0.003, 4), 3);
    }, (x, y, z, slope, out) => {
      out.copy(moss).lerp(violet, smooth(-0.1, 0.3, N.fbm(x * 0.002, z * 0.002, 4)) * 0.7).lerp(teal, smooth(0.25, 0.5, slope) * 0.5);
      out.lerp(pale, smooth(250, 450, y) * 0.4);
    });
    // crystal spires: hexagonal prisms with pointed tips, in clusters; a few giants over the circuit
    {
      const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1); geo.translate(0, 0.5, 0);
      const tip = new THREE.ConeGeometry(1, 0.6, 6); tip.translate(0, 1.3, 0);
      const merged = new THREE.BufferGeometry();
      {
        const a = geo.toNonIndexed(), b = tip.toNonIndexed();
        const pos = new Float32Array(a.attributes.position.array.length + b.attributes.position.array.length);
        pos.set(a.attributes.position.array); pos.set(b.attributes.position.array, a.attributes.position.array.length);
        merged.setAttribute('position', new THREE.BufferAttribute(pos, 3)); merged.computeVertexNormals();
      }
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0.1, flatShading: true,
        emissive: 0xffffff, emissiveIntensity: 0.35, depthWrite: true });
      useSkyEnv(mat, 1.5);
      mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;'); };
      const n = lo ? 480 : hi ? 1200 : 800;
      const inst = new THREE.InstancedMesh(merged, mat, n);
      const COLS = [0xb070ff, 0x60f0e0, 0xff80d0, 0x80b0ff, 0xd0a0ff, 0x40d8c0];
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
      let k = 0;
      const clusters = [];
      for (let t = 0; t < 3000 && clusters.length < (lo ? 60 : 110); t++) {
        const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (WALL + (Math.random() < 0.6 ? rnd(14, 120) : rnd(120, 420)));
        const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
        if (free(x, z, 16)) clusters.push([x, z, Math.random() < 0.22 ? 1 : 0]);
      }
      for (const [x0, z0, giant] of clusters) {
        const cnt = giant ? 5 : Math.round(rnd(4, 10)), base = pick(COLS);
        for (let j = 0; j < cnt && k < n; j++) {
          const r = giant ? rnd(3.5, 8) : rnd(0.6, 2.8), hgt = giant ? rnd(45, 110) : r * rnd(5, 14);
          const x = x0 + rnd(-6, 6) * (giant ? 2 : 1), z = z0 + rnd(-6, 6) * (giant ? 2 : 1);
          if (!free(x, z, 6 + r + hgt * 0.15)) continue;
          q.setFromEuler(new THREE.Euler(rnd(-0.35, 0.35), rnd(0, 6), rnd(-0.35, 0.35)));
          m4.compose(p.set(x, -0.3, z), q, s.set(r, hgt, r)); inst.setMatrixAt(k, m4);
          inst.setColorAt(k, col.setHex(Math.random() < 0.7 ? base : pick(COLS)));
          k++;
        }
      }
      inst.count = k; inst.castShadow = true; inst.renderOrder = 2;
      scene.add(inst);
    }
    // glowing plants: stalks with luminous bulbs and fronds
    {
      const stalk = new THREE.CylinderGeometry(0.05, 0.09, 1, 5); stalk.translate(0, 0.5, 0);
      const bulb = new THREE.IcosahedronGeometry(0.28, 0); bulb.scale(1, 1.3, 1); bulb.translate(0, 1.05, 0);
      const n = lo ? 300 : 900;
      const sInst = new THREE.InstancedMesh(stalk, std(0x2a4a48), n);
      const bInst = new THREE.InstancedMesh(bulb, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
      let k = 0;
      for (let t = 0; t < n * 20 && k < n; t++) {
        const i = Math.floor(Math.random() * T.n), side = Math.random() < 0.5 ? -1 : 1, lat = side * (WALL + rnd(2, 160));
        const x = T.px[i] + T.nx[i] * lat + rnd(-4, 4), z = T.pz[i] + T.nz[i] * lat + rnd(-4, 4);
        if (!free(x, z, 1.5)) continue;
        const sc = rnd(0.6, 2.4);
        q.setFromEuler(new THREE.Euler(rnd(-0.2, 0.2), rnd(0, 6), rnd(-0.2, 0.2)));
        m4.compose(p.set(x, 0, z), q, s.set(sc, sc, sc)); sInst.setMatrixAt(k, m4); bInst.setMatrixAt(k, m4);
        bInst.setColorAt(k, col.setHex(pick([0x40ffe0, 0xd070ff, 0x70a8ff, 0xff70c0])).multiplyScalar(rnd(1.4, 2.6)));
        k++;
      }
      sInst.count = bInst.count = k;
      scene.add(sInst, bInst);
    }
    // floating rocks drifting and bobbing overhead, some crowned with crystals
    {
      const rocks = [];
      const mat = std(0x8a78b0, { flatShading: true, emissive: 0x2a1a48, emissiveIntensity: 1 });
      for (let k = 0; k < (lo ? 10 : 22); k++) {
        const a = rnd(0, 6.28), r = rnd(span * 0.1, span * 0.5 + 500), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const sz = rnd(6, 30), m = new THREE.Mesh(rockGeo(sz, 1, seed + k, 0.6), mat);
        const y = rnd(40, 220);
        m.position.set(x, y, z); m.castShadow = sz < 20;
        const under = new THREE.Mesh(new THREE.ConeGeometry(sz * 0.7, sz * 1.6, 7), mat); under.rotation.x = Math.PI; under.position.y = -sz * 0.7; m.add(under);
        m.userData = { y, ph: rnd(0, 6), w: rnd(0.02, 0.08) };
        scene.add(m); rocks.push(m);
      }
      updaters.push((dt) => { const t = U.uTime.value; for (const m of rocks) { m.position.y = m.userData.y + Math.sin(t * 0.3 + m.userData.ph) * 3; m.rotation.y += m.userData.w * dt; } });
    }
  }

  // =====================================================================================================
  if (kind === 'station') {
    // The deck is a band of metal plates either side of the circuit (HB from the centreline), so space opens up
    // in the gaps between stretches of track and the planet shows through them. Past both ends of the deck the
    // habitat ring itself curves up into the sky, lit windows and all, and closes overhead.
    const HB = WALL + 78;
    const plates = canvasTex(512, 512, (g, w, h) => {
      speckle(g, w, h, '#6a7078', 26, 9000);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const v = rnd(-14, 14);
        g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`; g.fillRect(x * 128 + 2, y * 128 + 2, 124, 124);
        g.strokeStyle = 'rgba(20,22,26,.85)'; g.lineWidth = 3; g.strokeRect(x * 128 + 1.5, y * 128 + 1.5, 125, 125);
        g.fillStyle = 'rgba(200,205,215,.5)'; for (const [a, b] of [[8, 8], [120, 8], [8, 120], [120, 120]]) g.fillRect(x * 128 + a - 1, y * 128 + b - 1, 3, 3);
      }
      for (let k = 0; k < 6; k++) { g.save(); g.translate(rnd(0, w), rnd(0, h)); g.rotate(Math.random() < 0.5 ? 0 : Math.PI / 2); for (let s = 0; s < 6; s++) { g.fillStyle = s % 2 ? '#1a1a1a' : '#d8a818'; g.beginPath(); g.moveTo(s * 10, 0); g.lineTo(s * 10 + 10, 0); g.lineTo(s * 10 + 2, 12); g.lineTo(s * 10 - 8, 12); g.fill(); } g.restore(); }
      blotches(g, w, h, 10, 'rgba(0,0,0,.12)', 20, 60);
    });
    // a band along the centreline at height y, uv in world metres / 24 so overlapping stretches line up
    const deckBand = (y, half) => {
      const pos = [], uv = [], nor = [], idx = [];
      for (let i = 0; i <= T.n; i += 2) {
        const k = i % T.n, b = pos.length / 3;
        for (const l of [-half, half]) {
          const x = T.px[k] + T.nx[k] * l, z = T.pz[k] + T.nz[k] * l;
          pos.push(x, y, z); uv.push(x / 24, z / 24); nor.push(0, 1, 0);
        }
        if (i) idx.push(b - 2, b - 1, b, b - 1, b + 1, b);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
      return g;
    };
    ground.geometry.dispose();
    ground.geometry = deckBand(0, HB);
    ground.rotation.set(0, 0, 0); ground.position.set(0, -0.08, 0);
    gMat.map = plates; gMat.roughness = 0.6; gMat.metalness = 0.15; gMat.side = THREE.DoubleSide; gMat.needsUpdate = true;
    const hullMat = std(0x262a32, { metalness: 0.5, roughness: 0.6, side: THREE.DoubleSide });
    scene.add(new THREE.Mesh(deckBand(-7, HB), hullMat));
    // the open edges of the deck (not those inside another stretch of deck): hull wall, light strip
    const edges = [];
    {
      const wall = [], wIdx = [], lite = [], lIdx = [];
      for (const o of [-1, 1]) {
        let run = 0;
        for (let i = 0; i <= T.n; i += 2) {
          const k = i % T.n, x = T.px[k] + T.nx[k] * o * HB, z = T.pz[k] + T.nz[k] * o * HB;
          if (df(x, z) < HB - 6) { run = 0; continue; }
          if (i % 40 === 0) edges.push({ k, o, x, z });
          const b = wall.length / 3;
          wall.push(x, -7, z, x, 0.6, z); lite.push(x, 0.62, z, x, 0.9, z);
          if (run) { wIdx.push(b - 2, b, b - 1, b - 1, b, b + 1); lIdx.push(b - 2, b, b - 1, b - 1, b, b + 1); }
          run++;
        }
      }
      const mk = (arr, idx, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.setIndex(idx); g.computeVertexNormals(); scene.add(new THREE.Mesh(g, mat)); };
      mk(wall, wIdx, hullMat);
      mk(lite, lIdx, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.9, 2.8), side: THREE.DoubleSide }));
    }
    // window panels: a lit grid with a few dark rooms
    const winTex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#c9ced6'; g.fillRect(0, 0, w, h); for (let y = 8; y < h; y += 24) for (let x = 6; x < w; x += 14) { g.fillStyle = Math.random() < 0.7 ? '#ffd890' : '#20242c'; g.fillRect(x, y, 8, 10); } g.fillStyle = '#8a9098'; g.fillRect(0, 0, w, 4); });
    const modMat = std(0xffffff, { map: winTex, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.6, metalness: 0.3, roughness: 0.5 });
    const panelTex = canvasTex(128, 64, (g, w, h) => { g.fillStyle = '#0d1a3a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#4a6aa8'; g.lineWidth = 1; for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } }, false);
    const panelMat = std(0xffffff, { map: panelTex, metalness: 0.6, roughness: 0.25, side: THREE.DoubleSide });
    useSkyEnv(panelMat, 1);
    const truss = std(0x8a9098, { metalness: 0.6, roughness: 0.4 });
    const beacons = [];
    // along the open edges: habitat modules hanging off the side, solar arrays and docking arms reaching out
    {
      const shipMat = std(0xd8dce2, { metalness: 0.4, roughness: 0.45 });
      edges.forEach(({ k, o, x, z }, n) => {
        const g = new THREE.Group();
        const type = n % 3;
        if (type === 0) {                                   // habitat module: a long lit cylinder along the edge
          const L = rnd(40, 70), r = rnd(5, 8);
          const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 14, 1), modMat); m.rotation.z = Math.PI / 2; m.position.set(0, -3, r + 1); g.add(m);
          for (const sx of [-1, 1]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 6), truss); cap.scale.x = 0.4; cap.position.set(sx * L / 2, -3, r + 1); g.add(cap); }
        } else if (type === 1) {                            // solar array: a boom with two wings of panels
          const L = rnd(70, 110);
          const boom = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, L), truss); boom.position.set(0, -2, L / 2); g.add(boom);
          for (let q = 0; q < 4; q++) for (const sx of [-1, 1]) {
            const p = new THREE.Mesh(new THREE.PlaneGeometry(26, 14), panelMat); p.rotation.x = -Math.PI / 2 + 0.5; p.position.set(sx * 15, -2, 16 + q * (L - 20) / 3.2); g.add(p);
          }
        } else {                                            // docking arm: a truss, a lit collar and a small ship moored at its end
          const L = rnd(45, 70);
          const arm = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, L, 8), truss); arm.rotation.x = Math.PI / 2; arm.position.set(0, -2, L / 2); g.add(arm);
          const collar = new THREE.Mesh(new THREE.TorusGeometry(4, 0.6, 6, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.6, 2.6) })); collar.position.set(0, -2, L); g.add(collar);
          const hull = new THREE.Mesh(new THREE.CapsuleGeometry(5, 26, 4, 10), shipMat); hull.rotation.z = Math.PI / 2; hull.position.set(0, -2, L + 6); g.add(hull);
          const wing = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, 18), shipMat); wing.position.set(-6, -2, L + 6); g.add(wing);
          beacons.push({ x: 0, y: 0, z: 0, _g: g, _l: [0, -2, L + 12], color: 0x40ff60, size: 1.6, mode: 1, rate: 1.4 });
        }
        g.position.set(x, 0, z);
        g.rotation.y = Math.atan2(T.nx[k] * o, T.nz[k] * o);   // local +z points out from the deck edge
        g.traverse((m) => { if (m.isMesh) { m.castShadow = !lo; m.receiveShadow = true; } });
        scene.add(g);
      });
      for (const bk of beacons) if (bk._g) {
        bk._g.updateMatrixWorld(true);
        const v = new THREE.Vector3(...bk._l).applyMatrix4(bk._g.matrixWorld);
        bk.x = v.x; bk.y = v.y; bk.z = v.z; delete bk._g; delete bk._l;
      }
    }
    // the habitat ring: the deck is its floor, and past both ends it bends up into the sky and meets overhead
    {
      const fx = Math.cos(HEAD), fz = Math.sin(HEAD), sx = -fz, sz = fx;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (let i = 0; i < T.n; i++) {
        const al = (T.px[i] - cx) * fx + (T.pz[i] - cz) * fz, si = (T.px[i] - cx) * sx + (T.pz[i] - cz) * sz;
        a0 = Math.min(a0, al); a1 = Math.max(a1, al); b0 = Math.min(b0, si); b1 = Math.max(b1, si);
      }
      const Lh = (a1 - a0) / 2 + HB + 60, B = (b1 - b0) + 2 * HB + 160, Rr = 2200;
      const ox = cx + fx * (a0 + a1) / 2 + sx * (b0 + b1) / 2, oz = cz + fz * (a0 + a1) / 2 + sz * (b0 + b1) / 2;
      const path = [], N = lo ? 40 : 64;
      for (let k = 0; k <= N; k++) { const q = (k / N) * Math.PI; path.push([Lh + Rr * Math.sin(q), Rr * (1 - Math.cos(q))]); }
      for (let k = 0; k <= N; k++) { const q = Math.PI + (k / N) * Math.PI; path.push([-Lh + Rr * Math.sin(q), Rr * (1 - Math.cos(q))]); }
      const ringTex = canvasTex(256, 512, (g, w, h) => {
        g.fillStyle = '#3a4048'; g.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 32) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y, w, 2); }
        for (let k = 0; k < 40; k++) { g.fillStyle = Math.random() < 0.45 ? '#2f6a3c' : '#5a606a'; g.fillRect(rnd(12, w - 70), rnd(0, h - 30), rnd(20, 60), rnd(10, 30)); }   // parks and roofs
        for (let k = 0; k < 1400; k++) { g.fillStyle = Math.random() < 0.8 ? '#ffd890' : '#9ad8ff'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }   // lit windows
        g.fillStyle = '#7ad8ff'; g.fillRect(0, 0, 5, h); g.fillRect(w - 5, 0, 5, h);
      });
      ringTex.repeat.set(1, 36);
      const ringMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: ringTex, emissive: 0xffffff, emissiveMap: ringTex, emissiveIntensity: 0.8, roughness: 0.7, metalness: 0.3, side: THREE.DoubleSide, fog: false });
      const wallMat = std(0x5a626c, { metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide, fog: false, emissive: 0x18202a });
      const pos = [], uv = [], idx = [], wpos = [], widx = [];
      const total = 2 * Math.PI * Rr + 2 * Lh;
      let u = 0;
      path.forEach(([al, y], k) => {
        if (k) u += Math.hypot(al - path[k - 1][0], y - path[k - 1][1]);
        const ca = al >= 0 ? Lh : -Lh, dl = Math.hypot(ca - al, Rr - y) || 1, da = (ca - al) / dl, dy = (Rr - y) / dl;   // toward the ring's axis
        const b = pos.length / 3, wb = wpos.length / 3;
        for (const sd of [-1, 1]) {
          const lx = sx * sd * B / 2, lz = sz * sd * B / 2;
          pos.push(ox + fx * al + lx, y, oz + fz * al + lz); uv.push(sd < 0 ? 0 : 1, u / total);
          for (const hgt of [0, 140]) wpos.push(ox + fx * (al + da * hgt) + lx, y + dy * hgt, oz + fz * (al + da * hgt) + lz);   // side walls
        }
        if (k) {
          idx.push(b - 2, b - 1, b, b - 1, b + 1, b);
          for (const q of [0, 2]) widx.push(wb - 4 + q, wb - 3 + q, wb + q, wb - 3 + q, wb + 1 + q, wb + q);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3)); wg.setIndex(widx); wg.computeVertexNormals();
      const ring = new THREE.Mesh(g, ringMat), walls = new THREE.Mesh(wg, wallMat);
      ring.frustumCulled = walls.frustumCulled = false;
      scene.add(ring, walls);
    }
    // neon light strips along the top of the barriers, alternating colours by sector
    {
      const pos = [], cols = [], idx = [];
      const COL = [new THREE.Color(0.2, 2.2, 3.0), new THREE.Color(3.0, 0.3, 1.8), new THREE.Color(2.6, 2.0, 0.3)];
      for (const o of [-1, 1]) {
        let run = 0;
        for (let i = 0; i <= T.n; i++) {
          const k = i % T.n, l = o * (WALL - 0.05);
          const b = pos.length / 3, c = COL[Math.floor(T.s[k] / 90) % 3];
          pos.push(T.px[k] + T.nx[k] * l, 0.95, T.pz[k] + T.nz[k] * l, T.px[k] + T.nx[k] * l, 1.12, T.pz[k] + T.nz[k] * l);
          cols.push(c.r, c.g, c.b, c.r, c.g, c.b);
          if (run > 0) idx.push(b - 2, b, b - 1, b - 1, b, b + 1);
          run++;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setIndex(idx);
      scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    }
    // tunnels through habitat modules on two straights, and light gantries over the track
    {
      const hw = WALL + 2.5, metal = std(0x4a505a, { metalness: 0.65, roughness: 0.4, side: THREE.DoubleSide });
      const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.0, 2.8) });
      const winTex = canvasTex(256, 64, (g, w, h) => { g.fillStyle = '#2a2f38'; g.fillRect(0, 0, w, h); for (let x = 4; x < w; x += 16) { g.fillStyle = Math.random() < 0.8 ? '#ffe6b0' : '#1a1e26'; g.fillRect(x, 20, 10, 24); } });
      const shell = std(0xb8bec8, { metalness: 0.4, roughness: 0.5, map: winTex, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.5 });
      // candidate straights: 140 m of near-zero curvature, away from the start and from each other
      const cands = [];
      const step = Math.round(10 / T.ds), len = Math.round(130 / T.ds);
      for (let i = 0; i < T.n; i += step) {
        const s0 = T.s[i];
        if (Math.min(s0, T.L - s0) < 260) continue;
        let ok = true;
        for (let j = 0; j <= len && ok; j += 2) if (Math.abs(T.curvS[(i + j) % T.n]) > 0.0008) ok = false;
        if (ok && !cands.some((c) => Math.abs(T.s[c] - s0) < 400)) cands.push(i);
      }
      for (const i0 of cands.slice(0, 2)) {
        const iM = (i0 + Math.round(len / 2)) % T.n, Lt = 110;
        const g = new THREE.Group();
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(hw, hw, Lt, 28, 1, true, -Math.PI / 2, Math.PI), metal);
        tube.rotation.z = Math.PI / 2; g.add(tube);
        const outer = new THREE.Mesh(new THREE.CylinderGeometry(hw + 1.2, hw + 1.2, Lt - 4, 28, 1, true, -Math.PI / 2, Math.PI), shell);
        outer.rotation.z = Math.PI / 2; g.add(outer);
        for (let x = -Lt / 2 + 4; x <= Lt / 2 - 4; x += 12) {
          const r = new THREE.Mesh(new THREE.TorusGeometry(hw - 0.15, 0.12, 4, 24, Math.PI), ringMat); r.rotation.y = Math.PI / 2; r.position.x = x; g.add(r);
        }
        for (const x of [-Lt / 2, Lt / 2]) {
          const portal = new THREE.Mesh(new THREE.TorusGeometry(hw + 0.6, 0.7, 6, 24, Math.PI), std(0x2a2e36, { metalness: 0.7 }));
          portal.rotation.y = Math.PI / 2; portal.position.x = x; g.add(portal);
          const pr = new THREE.Mesh(new THREE.TorusGeometry(hw + 1.25, 0.14, 4, 24, Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 1.8) }));
          pr.rotation.y = Math.PI / 2; pr.position.x = x; g.add(pr);
        }
        g.position.set(T.px[iM], 0, T.pz[iM]);
        g.rotation.y = -T.ang[iM];
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g);
      }
      // gantries
      const beam = std(0x30343c, { metalness: 0.7, roughness: 0.4 });
      const bar = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.6, 3.0) });
      for (let s = 150; s < T.L - 100; s += 260) {
        const k = Math.floor(s / T.ds) % T.n;
        if (Math.abs(T.curvS[k]) > 0.004) continue;
        const g = new THREE.Group();
        for (const o of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9, 0.6), beam); p.position.set(0, 4.5, o * (WALL + 0.8)); g.add(p); }
        const top = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 2 * WALL + 2.4), beam); top.position.y = 9; g.add(top);
        const light = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 2 * WALL), bar); light.position.y = 8.5; g.add(light);
        g.position.set(T.px[k], 0, T.pz[k]); g.rotation.y = -T.ang[k];
        scene.add(g);
      }
    }
    // habitat modules, domes, solar arrays and masts on the deck
    {
      const domeMat = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.3 });
      useSkyEnv(domeMat, 1.5);
      let placed = 0;
      for (let t = 0; t < 1500 && placed < (lo ? 14 : 28); t++) {
        const i = Math.floor(Math.random() * T.n), lat = (Math.random() < 0.5 ? -1 : 1) * rnd(WALL + 30, HB - 16);
        const x = T.px[i] + T.nx[i] * lat, z = T.pz[i] + T.nz[i] * lat;
        const type = Math.random();
        const size = type < 0.5 ? rnd(14, 30) : type < 0.75 ? rnd(10, 18) : rnd(16, 26);
        if (!free(x, z, size + 8) || df(x, z) + size > HB - 4) continue;
        if (type < 0.5) {
          const h = rnd(8, 26), m = new THREE.Mesh(new THREE.BoxGeometry(size, h, size * rnd(0.5, 1)), modMat);
          m.position.set(x, h / 2, z); m.rotation.y = rnd(0, 3); m.castShadow = true; m.receiveShadow = true; scene.add(m);
          if (Math.random() < 0.5) beacons.push({ x, y: h + 0.5, z, color: 0xff3030, size: 1.2, mode: 1, rate: 1.2 });
        } else if (type < 0.75) {
          const m = new THREE.Mesh(new THREE.SphereGeometry(size, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
          m.position.set(x, 0, z); scene.add(m);
          const inner = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.5, size * 0.6, size * 0.4, 12), std(0x3a8a5a)); inner.position.set(x, size * 0.2, z); scene.add(inner);
        } else {
          for (let r = 0; r < 3; r++) {
            const p = new THREE.Mesh(new THREE.BoxGeometry(size, 0.2, 5), panelMat);
            p.position.set(x, 3.2, z + (r - 1) * 6); p.rotation.x = -0.35; p.castShadow = true; scene.add(p);
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3, 0.3), std(0x6a7078, { metalness: 0.6 })); post.position.set(x, 1.5, z + (r - 1) * 6); scene.add(post);
          }
        }
        placed++;
      }
      for (let k = 0; k < 6; k++) {
        const i = Math.floor(((k + 0.5) / 6) * T.n), sd = k % 2 ? 1 : -1, x = T.px[i] + T.nx[i] * sd * (HB - 10), z = T.pz[i] + T.nz[i] * sd * (HB - 10);
        if (!free(x, z, 10)) continue;
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.8, 60, 6), std(0x8a9098, { metalness: 0.6 })); mast.position.set(x, 30, z); scene.add(mast);
        beacons.push({ x, y: 61, z, color: 0xff2020, size: 2.4, mode: 1, rate: 0.8 });
      }
      buildGlows(scene, beacons);
    }
    canopies();
  }

  // =====================================================================================================
  if (kind === 'asteroid') {
    setGround(canvasTex(512, 512, (g, w, h) => {
      speckle(g, w, h, '#6a625a', 60, 26000);
      blotches(g, w, h, 30, 'rgba(0,0,0,.18)', 20, 80);
      blotches(g, w, h, 20, 'rgba(160,150,140,.15)', 20, 60);
      for (let i = 0; i < 40; i++) {                       // small craters: a dark floor and a lit rim
        const x = Math.random() * w, y = Math.random() * h, r = rnd(4, 22);
        g.fillStyle = 'rgba(0,0,0,.22)'; wrapDot(g, w, h, x, y, r, () => g.fill());
        g.strokeStyle = 'rgba(200,190,180,.3)'; g.lineWidth = rnd(1, 3); for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) { g.beginPath(); g.arc(x + ox, y + oy, r, Math.PI * 0.9, Math.PI * 1.9); g.stroke(); }
      }
    }), { roughness: 1 });
    // a small world: the ground is a disc, its edge hidden by a crater rim; beyond, the surface curves away
    const Rg = span * 0.5 + 520;
    ground.geometry.dispose();
    ground.geometry = new THREE.CircleGeometry(Rg, 96);
    ground.position.set(cx, -0.08, cz);
    const regA = C(0x6e665c), regB = C(0x4a443e), light = C(0x9a9288);
    const RC = 5200;     // radius of curvature of the asteroid
    terrain((x, z) => {
      const r = Math.hypot(x - cx, z - cz);
      let h = 0;
      // crater field: rims from ridged noise, plus the rim that hides the deck edge
      h += 30 * Math.pow(N.ridged(x * 0.003, z * 0.003, 4), 3);
      h += 26 * Math.exp(-(((r - Rg - 60) / 70) ** 2));
      const drop = Math.max(0, r - Rg - 120);
      return h - (drop * drop) / (2 * RC) * 1.0;
    }, (x, y, z, slope, out) => {
      out.copy(regA).lerp(regB, smooth(0.25, 0.55, slope)).lerp(light, smooth(15, 40, y) * 0.4);
      out.multiplyScalar(0.85 + 0.25 * N.fbm(x * 0.006, z * 0.006, 3));
    }, Rg + 2600, -2);
    boulders(lo ? 140 : 360, 0x5e5850, 0.4, 2.2, 6, 380, 0.75);
    // kicker ramps at the crests: chevron-painted humps across the track
    if (T.crests) {
      const chev = canvasTex(128, 64, (g, w, h) => {
        g.fillStyle = '#ffb000'; g.fillRect(0, 0, w, h); g.fillStyle = '#1a1a1a';
        for (let k = -1; k < 5; k++) { g.beginPath(); g.moveTo(k * 32, 0); g.lineTo(k * 32 + 16, 0); g.lineTo(k * 32 + 32, h / 2); g.lineTo(k * 32 + 16, h); g.lineTo(k * 32, h); g.lineTo(k * 32 + 16, h / 2); g.fill(); }
      });
      const mat = std(0xffffff, { map: chev, roughness: 0.6 });
      for (const cr of T.crests) {
        const pos = [], uv = [], idx = [];
        const prof = [[-12, 0], [-6, 0.22], [0, 0.42], [1.2, 0.1], [4, 0]];
        prof.forEach(([ds, y], j) => {
          const s = cr.s + ds, f = ((s % T.L) + T.L) % T.L / T.ds, k = Math.floor(f) % T.n;
          for (const l of [-T.hw, T.hw]) { pos.push(T.px[k] + T.nx[k] * l + T.tx[k] * (f - Math.floor(f)) * T.ds, y + 0.035, T.pz[k] + T.nz[k] * l + T.tz[k] * (f - Math.floor(f)) * T.ds); uv.push(l > 0 ? 4 : 0, j / 2); }
          if (j) { const b = j * 2; idx.push(b - 2, b - 1, b, b - 1, b + 1, b); }
        });
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        if (g.attributes.normal.getY(0) < 0) { for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; } g.setIndex(idx); g.computeVertexNormals(); }
        const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
      }
    }
    // nearby asteroids drifting slowly across the starfield
    {
      const rocks = [];
      const mat = std(0xa49888, { flatShading: true, roughness: 1 });
      for (let k = 0; k < (lo ? 7 : 14); k++) {
        const az = rnd(0, 6.28), el = rnd(0.08, 0.7), d = rnd(1400, 4200), size = rnd(40, 380) * (d / 3000);
        const m = new THREE.Mesh(rockGeo(size, 2, seed + 40 + k, rnd(0.5, 0.9)), mat);
        m.position.set(cx + Math.cos(az) * Math.cos(el) * d, Math.sin(el) * d, cz + Math.sin(az) * Math.cos(el) * d);
        m.userData = { d, v: new THREE.Vector3(rnd(-1, 1), rnd(-0.2, 0.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(3, 14)), w: new THREE.Vector3(rnd(-0.05, 0.05), rnd(-0.05, 0.05), rnd(-0.05, 0.05)) };
        m.material.fog = false;
        scene.add(m); rocks.push(m);
      }
      // each rock drifts over the surface of its own sphere around the circuit (1.4 to 4.2 km out), bouncing between
      // 5 and 43 degrees up, so it never comes down onto the track or out past the sky
      const r = new THREE.Vector3();
      updaters.push((dt) => {
        for (const m of rocks) {
          const { v, w, d } = m.userData;
          m.position.addScaledVector(v, dt);
          r.set(m.position.x - cx, m.position.y, m.position.z - cz);
          const el = Math.asin(Math.max(-1, Math.min(1, r.y / r.length())));
          if ((el < 0.08 && v.y < 0) || (el > 0.75 && v.y > 0)) v.y = -v.y;
          r.setLength(d);
          m.position.set(cx + r.x, r.y, cz + r.z);
          r.normalize(); v.addScaledVector(r, -v.dot(r));   // keep the drift tangent to the sphere
          m.rotation.x += w.x * dt; m.rotation.y += w.y * dt;
        }
      });
    }
    canopies();
  }

  // ---------------------------------------------------------------------------------------------------
  function update(dt) {
    U.uTime.value += dt;
    for (const u of updaters) u(dt);
    if (stormFx) {
      const storm = weather && weather.precip === circuit.precip ? weather.rain : 0;
      stormFx.U.uTime.value = U.uTime.value;
      stormFx.U.uAmount.value = Math.min(1, (stormFx.base || 0) + storm);
    }
  }
  // dust or ash on the track: a lighter, duller surface instead of a wet shine (main calls world.setWet)
  function setWet(k, roadMat) {
    if (!stormColor || !roadMat) return false;
    if (Math.abs(k - dustK) < 0.01 && k !== 0) return true;
    dustK = k;
    roadMat.color.setRGB(1, 1, 1).lerp(stormColor, 0.55 * k);
    roadMat.roughness = 1;
    return true;
  }
  const baked = bakeStatic(scene, before);
  return { update, setWet, setWeather: (w) => { weather = w; }, baked };
}
