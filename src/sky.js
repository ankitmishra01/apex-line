// Sky dome (gradient, sun or moon, stars), drifting clouds and a time-of-day blend.
// t = 0 day, 0.5 sunset, 1 night. "Live" mode moves t forward during the race.
import * as THREE from '../vendor/three.module.js';
import { quality } from './quality.js';

const C = (h) => new THREE.Color(h);

// Uniform objects shared with other scenery shaders (crowd phones, village windows, mast beacons, birds):
// the live sky writes them every frame, so those materials animate and light up at night with no per-frame
// JavaScript of their own. theme is the theme of the sky built last (read by the crowd for its clothing mix).
export const SKY_SHARED = { uTime: { value: 0 }, uNight: { value: 0 }, uOvercast: { value: 0 }, theme: null, sky: null };
const lum = (c) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
const lerpC = (a, b, k) => a.clone().lerp(b, k);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// One PMREM generator per renderer (created lazily, kept for the page's lifetime).
const PMREMS = new WeakMap();
function pmremFor(renderer) {
  let p = PMREMS.get(renderer);
  if (!p) { p = new THREE.PMREMGenerator(renderer); PMREMS.set(renderer, p); }
  return p;
}
// Vehicle reflections. The sky's PMREM is NOT put on scene.environment (that adds a pale ambient to every
// Standard/Lambert surface in the world); it goes only on materials registered with useSkyEnv(): car and bike
// paint, carbon, rims, visors and screens. Registered materials are held weakly, so meshes from old races can go.
const ENV = { tex: null, intensity: 1, mats: new Set(), owner: null };
export function useSkyEnv(material, scale = 1) {
  if (!material) return material;
  material.userData.skyEnvScale = scale;
  ENV.mats.add(new WeakRef(material));
  applyEnv(material);
  return material;
}
function applyEnv(m) {
  const tex = ENV.tex, k = ENV.intensity * (m.userData.skyEnvScale ?? 1);
  if (m.envMap !== tex) { m.envMap = tex; m.needsUpdate = true; }
  m.envMapIntensity = k;
}
function applyEnvAll() {
  for (const ref of ENV.mats) { const m = ref.deref(); if (m) applyEnv(m); else ENV.mats.delete(ref); }
}

export function createSky(scene, theme) {
  const day = theme.tint.day.map(C), sunset = theme.tint.sunset.map(C);
  const night = [C(0x040817), C(0x14203d)];

  const uniforms = {
    top: { value: day[0].clone() }, horizon: { value: day[1].clone() },
    sunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() },
    sunColor: { value: C(0xfff2d0) }, sunSize: { value: 0.9995 },
    stars: { value: 0 }, time: { value: 0 },
    overcast: { value: 0 }, halo: { value: 0 },
    moonDir: { value: new THREE.Vector3(0.55, 0.36, 0.42).normalize() }, moon: { value: 0 },
    trailA: { value: new THREE.Vector3(1, 0, 0) }, trailB: { value: new THREE.Vector3(0, 0, 1) }, trailN: { value: new THREE.Vector3(0, 1, 0) },
    trailHead: { value: 0 }, trailAlpha: { value: 0 },
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 top, horizon, sunColor, sunDir, moonDir, trailA, trailB, trailN;
      uniform float sunSize, stars, time, overcast, halo, moon, trailHead, trailAlpha; varying vec3 vDir;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float lum3(vec3 c, float k){ return dot(c, vec3(0.2126, 0.7152, 0.0722)) * k; }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col = mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55));
        col = mix(col, horizon*0.85, smoothstep(0.0,-0.15,h));
        float d = dot(dir, normalize(sunDir));
        float vis = (1.0 - moon) * (1.0 - 0.92 * overcast);             // the sun's disc and glow go at night and behind cloud
        col += sunColor * smoothstep(sunSize, 1.0, d) * 2.0 * vis;      // disc
        col += sunColor * pow(max(d,0.0), 64.0) * 0.35 * vis;           // glow
        col += sunColor * pow(max(d,0.0), 8.0) * 0.12 * halo * vis;     // wide soft halo
        float ang = acos(clamp(d, -1.0, 1.0));
        col += sunColor * exp(-pow((ang - 0.384) / 0.014, 2.0)) * 0.035 * halo * vis * smoothstep(0.0, 0.1, h);  // faint 22-degree ring
        // moon: a lit disc with a gibbous terminator and darker maria, a faint glow around it
        if (moon > 0.0) {
          vec3 md = normalize(moonDir);
          float dm = dot(dir, md);
          vec3 mu = normalize(cross(md, vec3(0.0, 1.0, 0.0))), mv = cross(mu, md);
          vec2 q = vec2(dot(dir, mu), dot(dir, mv)) / 0.026;
          float r2 = dot(q, q);
          if (dm > 0.0 && r2 < 1.0) {
            vec3 nrm = vec3(q, sqrt(1.0 - r2));
            float lit = smoothstep(-0.05, 0.12, dot(nrm, normalize(vec3(0.75, 0.25, 0.6))));
            float maria = vn(vec3(q * 3.2, 1.7)) * 0.6 + vn(vec3(q * 7.0, 4.1)) * 0.4;
            vec3 mc = vec3(0.93, 0.94, 0.98) * (0.78 + 0.22 * smoothstep(0.45, 0.7, maria)) * (0.06 + 0.94 * lit);
            col = mix(col, mc * 1.15, moon * smoothstep(1.0, 0.9, r2) * (1.0 - 0.85 * overcast));
          }
          col += vec3(0.55, 0.62, 0.8) * pow(max(dm, 0.0), 900.0) * 0.35 * moon * (1.0 - 0.7 * overcast);
        }
        if (stars > 0.0 && h > 0.05) {
          vec3 q = floor(vDir * 420.0);
          float s = hash(q);
          float tw = 0.6 + 0.4*sin(time*2.0 + s*40.0);
          col += vec3(step(0.9975, s) * tw * stars);
        }
        // contrail: a thin bright line along a great circle behind a moving aircraft, widening and fading with age
        if (trailAlpha > 0.0 && h > 0.02) {
          float th = atan(dot(dir, trailB), dot(dir, trailA));
          float age = trailHead - th;
          float w = 0.0007 + age * 0.012;
          float band = smoothstep(w, w * 0.25, abs(dot(dir, trailN)));
          col = mix(col, vec3(1.0, 1.0, 1.0) * mix(lum3(horizon, 0.95), 1.0, 0.6), band * step(0.0, age) * smoothstep(0.9, 0.0, age) * trailAlpha);
        }
        // overcast: a soft, uneven cloud deck over the whole sky
        if (overcast > 0.0) {
          vec2 p = dir.xz / max(h + 0.12, 0.08) * 1.6 + vec2(time * 0.01, 0.0);
          float n = vn(vec3(p, 0.0)) * 0.55 + vn(vec3(p * 2.3, 3.0)) * 0.3 + vn(vec3(p * 5.1, 7.0)) * 0.15;
          col *= 1.0 - overcast * 0.28 * smoothstep(0.35, 0.8, n) * smoothstep(-0.02, 0.25, h);
        }
        gl_FragColor = vec4(col, 0.0);
      }`,
  }));
  dome.renderOrder = -1;
  scene.add(dome);
  // Aurora (themes with aurora: true): green curtains that show as the sky darkens. See buildAurora below.
  const aurora = theme.aurora ? buildAurora(scene, theme.aurora) : null;

  // Clouds: cumulus built from stacked soft billboards (one instanced draw). Each puff knows its height in its
  // cloud, so tops are lit in the sun's colour and flat bases are shaded; the clusters drift with the wind and
  // wrap around the camera. More clusters appear, puffs swell and darken as the sky turns overcast.
  const lvl = quality().level;
  const CL = lvl === 'low' ? { n: 12, p: 9 } : lvl === 'medium' ? { n: 26, p: 15 } : { n: 34, p: 19 };
  const puffTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    // a cauliflower lump: a dense core and overlapping round bulges with fairly crisp edges
    const blob = (x, y, r, a) => { const e = g.createRadialGradient(x, y, 0, x, y, r); e.addColorStop(0, `rgba(255,255,255,${a})`); e.addColorStop(0.45, `rgba(255,255,255,${a * 0.85})`); e.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = e; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    blob(64, 70, 46, 1);
    for (let i = 0; i < 9; i++) { const a = Math.PI * (1.05 + i / 8 * 0.9) + (Math.random() - 0.5) * 0.3, r = 26 + Math.random() * 10; blob(64 + Math.cos(a) * 30, 70 + Math.sin(a) * 26, r * 0.8, 0.95); }
    g.fillStyle = 'rgba(0,0,0,0)';
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const WRAP = 3000;
  const cloudU = {
    tex: { value: puffTex }, uDrift: { value: new THREE.Vector2() }, uFocus: { value: new THREE.Vector2() },
    uLit: { value: C(0xffffff) }, uShade: { value: C(0xa9b3c4) }, uSunCol: { value: C(0xfff2d0) }, uSunDir: uniforms.sunDir,
    uHorizon: uniforms.horizon, uAlpha: { value: 0.95 }, uThick: { value: 0 }, uCover: { value: 0.55 },
  };
  const cloudGeo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  cloudGeo.index = quad.index; cloudGeo.setAttribute('position', quad.attributes.position); cloudGeo.setAttribute('uv', quad.attributes.uv);
  const NP = CL.n * CL.p;
  const iCenter = new Float32Array(NP * 3), iOff = new Float32Array(NP * 3), iP = new Float32Array(NP * 3);
  let pk = 0;
  for (let c = 0; c < CL.n; c++) {
    const cx = (Math.random() * 2 - 1) * WRAP, cz = (Math.random() * 2 - 1) * WRAP, cy = 430 + Math.random() * 260;
    const w = 380 + Math.random() * 420, ht = w * (0.3 + Math.random() * 0.22);
    const cover = c / CL.n;                              // the order clusters appear in as cover rises
    // the base layer first, then the towers, so lit tops draw over shaded bases
    const puffs = [];
    for (let k = 0; k < CL.p; k++) {
      const r = Math.sqrt(Math.random()), a = Math.random() * 6.283;
      const ox = Math.cos(a) * r * w * 0.42, oz = Math.sin(a) * r * w * 0.28;
      const top = (1 - r * r) * (0.45 + Math.random() * 0.55);
      puffs.push([ox, top * ht, oz, (0.3 + 0.28 * (1 - r)) * w * (0.75 + Math.random() * 0.4), top]);
    }
    puffs.sort((u, v) => u[1] - v[1]);
    for (const [ox, oy, oz, size, top] of puffs) {
      iCenter.set([cx, cy, cz], pk * 3); iOff.set([ox, oy, oz], pk * 3); iP.set([size, top, cover], pk * 3); pk++;
    }
  }
  cloudGeo.setAttribute('iCenter', new THREE.InstancedBufferAttribute(iCenter, 3));
  cloudGeo.setAttribute('iOff', new THREE.InstancedBufferAttribute(iOff, 3));
  cloudGeo.setAttribute('iP', new THREE.InstancedBufferAttribute(iP, 3));
  cloudGeo.instanceCount = NP;
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudU, transparent: true, depthWrite: false, fog: false,
    // keep the destination alpha, so over the sky the pixel stays a display-colour sky pixel for post.js
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec3 iCenter, iOff, iP; uniform vec2 uDrift, uFocus; uniform vec3 uSunDir; uniform float uThick, uCover;
      varying vec2 vUv; varying float vTop, vSun, vFar, vVis;
      void main(){
        vec3 c = iCenter;
        c.x = uFocus.x + mod(c.x + uDrift.x - uFocus.x + ${WRAP.toFixed(1)}, ${(2 * WRAP).toFixed(1)}) - ${WRAP.toFixed(1)};
        c.z = uFocus.y + mod(c.z + uDrift.y - uFocus.y + ${WRAP.toFixed(1)}, ${(2 * WRAP).toFixed(1)}) - ${WRAP.toFixed(1)};
        vVis = smoothstep(iP.z - 0.06, iP.z, uCover);
        vec3 off = iOff * vec3(1.0 + uThick * 0.35, 1.0 + uThick * 0.6, 1.0 + uThick * 0.35);
        vec3 wp = c + off;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        float sz = iP.x * (1.0 + uThick * 0.45) * vVis;
        mv.xy += position.xy * sz * vec2(1.0, mix(0.6, 1.0, smoothstep(0.0, 0.35, iP.y)));   // flat-bottomed base puffs
        gl_Position = projectionMatrix * mv;
        vUv = uv; vTop = iP.y;
        vSun = dot(normalize(iOff + vec3(0.0, 40.0, 0.0)), normalize(uSunDir));
        float dist = length(wp.xz - uFocus);
        vFar = smoothstep(900.0, ${(WRAP * 0.98).toFixed(1)}, dist);
      }`,
    fragmentShader: `
      uniform sampler2D tex; uniform vec3 uLit, uShade, uSunCol, uHorizon; uniform float uAlpha, uThick;
      varying vec2 vUv; varying float vTop, vSun, vFar, vVis;
      void main(){
        float a = texture2D(tex, vUv).a;
        if (a < 0.01 || vVis < 0.01) discard;
        float y = clamp(vTop * 0.55 + vUv.y * 0.75 - 0.1, 0.0, 1.0);          // brighter up the puff and up the cloud
        vec3 col = mix(uShade, uLit, smoothstep(0.0, 0.85, y));
        col += uSunCol * max(vSun, 0.0) * 0.18 * (1.0 - uThick) * y;                // sun side catches more light
        col = mix(col, uHorizon, vFar * 0.65);                                     // distant clouds fade into the haze
        gl_FragColor = vec4(col, a * uAlpha * (1.0 - vFar * vFar) * vVis);
      }`,
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.frustumCulled = false; cloudMesh.renderOrder = 1;
  scene.add(cloudMesh);
  const clouds = [];        // (kept for compatibility: the old flat cloud planes are now the instanced cluster above)
  const drift = new THREE.Vector2();

  // Birds: a few small flocks circling over the circuit, wings flapping in the vertex shader. Not on Low.
  let birds = null;
  if (lvl !== 'low') {
    const NB = lvl === 'high' ? 34 : 20;
    const bg = new THREE.BufferGeometry();
    // a V: two swept wings and a small body, wings along x, flying toward +z
    bg.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.35, -1.0, 0.0, -0.25, 0, 0, -0.1,
      0, 0, 0.35, 0, 0, -0.1, 1.0, 0.0, -0.25,
      0, 0.02, 0.45, -0.08, 0, -0.5, 0.08, 0, -0.5,
    ], 3));
    bg.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(27).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const bird = new THREE.InstancedMesh(bg, new THREE.MeshLambertMaterial({ color: theme.water ? 0xe8ebee : 0x2a2b30, side: THREE.DoubleSide }), NB);
    const orb = new Float32Array(NB * 4), ctr = new Float32Array(NB * 3);
    const flocks = Math.max(2, Math.round(NB / 7));
    for (let k = 0; k < NB; k++) {
      const f = k % flocks;
      orb.set([40 + ((f * 53) % 90) + Math.random() * 14, (0.18 + ((f * 7) % 5) * 0.03) * (f % 2 ? 1 : -1), Math.random() * 0.5 + f * 1.7, Math.random() * 6.283], k * 4);
      ctr.set([f, 0, Math.random() * 8 - 4], k * 3);        // flock id, -, height offset (placed on the first update)
    }
    bg.setAttribute('aOrb', new THREE.InstancedBufferAttribute(orb, 4));
    bg.setAttribute('aCtr', new THREE.InstancedBufferAttribute(ctr, 3));
    const flockPos = Array.from({ length: flocks }, () => new THREE.Vector3());
    const bu = { uFlock: { value: flockPos } };
    bird.material.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = SKY_SHARED.uTime; sh.uniforms.uNight = SKY_SHARED.uNight; sh.uniforms.uFlock = bu.uFlock;
      sh.vertexShader = `uniform float uTime, uNight; uniform vec3 uFlock[${flocks}]; attribute vec4 aOrb; attribute vec3 aCtr;\n` + sh.vertexShader.replace('#include <begin_vertex>', `
        float an = uTime * aOrb.y + aOrb.z;
        vec3 cen = uFlock[int(aCtr.x + 0.5)];
        vec3 pos = cen + vec3(cos(an) * aOrb.x, aCtr.z + sin(uTime * 0.3 + aOrb.w) * 3.0, sin(an) * aOrb.x);
        vec3 fw = normalize(vec3(-sin(an), 0.0, cos(an)) * sign(aOrb.y));
        vec3 rt = vec3(fw.z, 0.0, -fw.x);
        vec3 p = position * 1.6;
        float glide = smoothstep(0.2, 0.6, sin(uTime * 0.35 + aOrb.w));
        p.y += abs(p.x) * sin(uTime * 9.0 + aOrb.w * 5.0) * 0.55 * (1.0 - glide) + abs(p.x) * 0.12 * glide;
        p.y -= p.x * 0.18 * sign(aOrb.y);                                            // bank into the turn
        vec3 transformed = pos + rt * p.x + vec3(0.0, p.y, 0.0) + fw * p.z;
        transformed *= step(uNight, 0.6);`);
    };
    bird.material.customProgramCacheKey = () => 'apex-birds-' + flocks;
    bird.frustumCulled = false;
    scene.add(bird);
    birds = { flockPos, placed: false };
  }

  const hemi = new THREE.HemisphereLight(0xdaeeff, 0x4a6b2f, 1.1);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.Fog(day[1].getHex(), 500, 2600);

  const state = { t: 0, night: 0, overcast: 0, sunOffset: new THREE.Vector3() };
  SKY_SHARED.theme = theme;

  // ---- image-based lighting: a small sky-only scene rendered into a PMREM for the vehicles (see useSkyEnv) ----
  // Same gradient as the dome (shares its uniforms), a big bright sun blob for clear-coat highlights, and a
  // ground hemisphere in the theme's ground colour, lit to match the time of day. No stars or clouds.
  const groundBase = new THREE.Color(theme.ground || '#5a6b45').lerp(new THREE.Color(0x55585c), 0.6);   // mostly asphalt grey
  const envUniforms = {
    top: uniforms.top, horizon: uniforms.horizon, sunDir: uniforms.sunDir, sunColor: uniforms.sunColor,
    ground: { value: groundBase.clone() }, sunBoost: { value: 12 },
  };
  let envScene = null, envRT = null, envKey = null, envRenderer = null, envIntensity = 1;
  function makeEnvScene() {
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: envUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top, horizon, sunColor, sunDir, ground; uniform float sunBoost; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 col = mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55));
          col = mix(col, ground, smoothstep(0.0, -0.08, h));                   // ground below the horizon
          float s = dot(d, normalize(sunDir));
          col += sunColor * smoothstep(0.985, 0.998, s) * sunBoost;           // sun blob (bigger than the disc)
          col += sunColor * pow(max(s,0.0), 24.0) * 0.6;                      // glow
          gl_FragColor = vec4(col, 1.0);
        }`,
    })));
    return s;
  }

  // Time of day, then the overcast layer on top of it (see setOvercast), so the two compose in any order.
  function setTime(t) {
    state.t = t;
    const k = state.overcast;
    const kSun = smooth(0, 0.5, t), kNight = smooth(0.5, 1, t);
    state.night = smooth(0.55, 0.9, t);
    SKY_SHARED.uNight.value = state.night; SKY_SHARED.uOvercast.value = k;
    const topC = lerpC(lerpC(day[0], sunset[0], kSun), night[0], kNight);
    const horC = lerpC(lerpC(day[1], sunset[1], kSun), night[1], kNight);
    if (k > 0) {
      // grey the dome: a flat grey a bit darker than the clear horizon, the zenith darker still
      const lh = lum(horC);
      topC.lerp(new THREE.Color(lh * 0.6, lh * 0.62, lh * 0.66), k * 0.9);
      horC.lerp(new THREE.Color(lh * 0.8, lh * 0.82, lh * 0.85), k * 0.85);
    }
    uniforms.top.value.copy(topC); uniforms.horizon.value.copy(horC);
    uniforms.overcast.value = k;
    // sun goes from high to the horizon; at night it becomes a pale moon high up
    const elev = t < 0.75 ? THREE.MathUtils.lerp(0.95, 0.06, smooth(0, 0.6, t)) : THREE.MathUtils.lerp(0.06, 0.7, smooth(0.75, 1, t));
    const dir = new THREE.Vector3(0.55, elev, 0.35).normalize();
    uniforms.sunDir.value.copy(dir);
    const sunCol = lerpC(lerpC(C(0xfff2d6), C(0xffa060), kSun), C(0xbcd0ff), kNight);
    uniforms.sunColor.value.copy(sunCol).multiplyScalar((1 - 0.6 * kNight) * (1 - 0.9 * k));
    uniforms.sunSize.value = THREE.MathUtils.lerp(0.9995, 0.9997, kNight);
    uniforms.stars.value = state.night * (1 - k);
    uniforms.moon.value = smooth(0.6, 0.9, t);
    uniforms.halo.value = (1 - kNight) * (0.5 + 1.6 * Math.max(0, 1 - Math.abs(k - 0.35) / 0.35)) * (1 - smooth(0.6, 1, k));
    const day1 = 1 - kNight;                                       // overcast dims the sun, not the floodlights
    sun.color.copy(lerpC(sunCol, C(0xffffff), kNight)).lerp(C(0xdde3ea), k * 0.6 * day1);
    sun.intensity = THREE.MathUtils.lerp(THREE.MathUtils.lerp(2.5, 1.5, kSun), 1.25, kNight) * (1 - 0.62 * k * day1);
    state.sunOffset.copy(kNight > 0.5 ? new THREE.Vector3(10, 120, 6) : dir.clone().multiplyScalar(180));
    hemi.color.copy(lerpC(lerpC(C(0xdaeeff), C(0xffc9a0), kSun), C(0x6f7fb0), kNight)).lerp(C(0xb9c0c8), k * 0.7);
    hemi.groundColor.copy(lerpC(C(0x4a5a3a), C(0x101018), kNight)).lerp(C(0x3a3f3a), k * 0.4 * day1);
    hemi.intensity = THREE.MathUtils.lerp(THREE.MathUtils.lerp(1.1, 0.75, kSun), 0.55, kNight) * (1 - 0.22 * k * day1);
    // environment: ground lit like the scene; dimmer reflections at sunset and much dimmer at night
    envUniforms.ground.value.copy(groundBase).multiplyScalar(THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.45, 0.3, kSun), 0.08, kNight) * (1 - 0.35 * k));
    envUniforms.sunBoost.value = THREE.MathUtils.lerp(THREE.MathUtils.lerp(12, 7, kSun), 1.5, kNight) * (1 - 0.88 * k);
    envIntensity = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.9, 0.75, kSun), 0.3, kNight) * (1 - 0.3 * k);
    if (envRT && ENV.tex === envRT.texture && Math.abs(ENV.intensity - envIntensity) > 0.004) { ENV.intensity = envIntensity; applyEnvAll(); }
    scene.fog.color.copy(horC);
    scene.background = horC.clone();
    scene.fog.near = THREE.MathUtils.lerp(500, 220, kNight) * (1 - 0.45 * k);
    scene.fog.far = THREE.MathUtils.lerp(2600, 1300, kNight) * (1 - 0.42 * k);
    // clouds: lit tops and shaded bases by time of day; overcast thickens, spreads and darkens them
    const lit = lerpC(lerpC(C(0xffffff), C(0xffc49a), kSun), C(0x2c3349), kNight);
    const shade = lerpC(lerpC(C(0x9ba7ba), C(0x7a5a72), kSun), C(0x121827), kNight);
    const g = lum(horC);
    cloudU.uLit.value.copy(lit).lerp(new THREE.Color(g * 0.92, g * 0.94, g * 0.98), k * 0.9);
    cloudU.uShade.value.copy(shade).lerp(new THREE.Color(g * 0.42, g * 0.44, g * 0.48), k * 0.92);
    cloudU.uSunCol.value.copy(sunCol).multiplyScalar(1 - kNight);
    cloudU.uAlpha.value = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.95, 0.55, kNight), 1, k);
    cloudU.uThick.value = k;
    cloudU.uCover.value = THREE.MathUtils.lerp(0.55, 1.02, smooth(0, 0.7, k));
  }

  // Overcast for rain (0 clear .. 1 heavy): greys and darkens the dome and horizon, thickens and darkens the
  // clouds, dims the sun, its disc and the hemisphere light, and pulls the fog in toward grey. Applied on top of
  // the time-of-day colours, so it can be called every frame alongside setTime in any order; does nothing
  // unless k moved by more than 0.005.
  function setOvercast(k) {
    k = Math.max(0, Math.min(1, +k || 0));
    if (Math.abs(k - state.overcast) < 0.005) return;
    state.overcast = k;
    setTime(state.t);
  }

  // Contrail: an airliner crossing high up every minute or two in clear weather (Medium/High).
  const trail = { on: false, wait: 5 + Math.random() * 15, head: 0 };
  function updateTrail(dt) {
    if (lvl === 'low') return;
    if (!trail.on) {
      trail.wait -= dt;
      if (trail.wait > 0 || state.overcast > 0.3 || state.night > 0.5) { uniforms.trailAlpha.value = 0; return; }
      const az = Math.random() * 6.283, el = 0.3 + Math.random() * 0.5;
      const A = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      const hd = new THREE.Vector3(-Math.sin(az), 0, Math.cos(az)).applyAxisAngle(A, (Math.random() - 0.5) * 1.2);
      const B = hd.sub(A.clone().multiplyScalar(hd.dot(A))).normalize();
      uniforms.trailA.value.copy(A); uniforms.trailB.value.copy(B); uniforms.trailN.value.copy(A).cross(B).normalize();
      trail.on = true; trail.head = -0.9; trail.life = 0;
    }
    trail.head += dt * 0.012; trail.life += dt;
    uniforms.trailHead.value = trail.head;
    uniforms.trailAlpha.value = smooth(0, 3, trail.life) * (1 - smooth(1.0, 1.6, trail.head)) * (1 - state.overcast) * 0.85;
    if (trail.head > 1.6) { trail.on = false; trail.wait = 60 + Math.random() * 90; uniforms.trailAlpha.value = 0; }
  }

  let clock = 0;
  function update(dt, focus) {
    clock += dt;
    uniforms.time.value = clock;
    SKY_SHARED.uTime.value = clock;
    SKY_SHARED.uNight.value = state.night; SKY_SHARED.uOvercast.value = state.overcast;
    dome.position.set(focus.x, 0, focus.z);
    if (aurora) aurora.position.set(focus.x, 0, focus.z);
    drift.x += dt * 6; drift.y += dt * 1.5;
    cloudU.uDrift.value.copy(drift); cloudU.uFocus.value.set(focus.x, focus.z);
    if (birds && !birds.placed) {
      birds.placed = true;
      birds.flockPos.forEach((p, k) => { const a = k * 2.4 + Math.random(), r = 120 + Math.random() * 380; p.set(focus.x + Math.cos(a) * r, 55 + Math.random() * 70, focus.z + Math.sin(a) * r); });
    }
    updateTrail(dt);
    sun.position.set(focus.x + state.sunOffset.x, state.sunOffset.y, focus.z + state.sunOffset.z);
    sun.target.position.set(focus.x, 0, focus.z);
  }

  // Build (or refresh) the vehicle environment map from this sky. Cheap to call every frame: it only re-renders
  // when the time of day moved a step (1/40 of the day-to-night range), the renderer changed, or another sky
  // took over. Returns true if it rebuilt. Never touches scene.environment.
  function buildEnv(renderer, force = false) {
    if (!renderer) return false;
    const key = Math.round(state.t * 40) + 1000 * Math.round(state.overcast * 12);
    if (!force && key === envKey && renderer === envRenderer && envRT && ENV.tex === envRT.texture) return false;
    if (ENV.owner && ENV.owner !== dispose) ENV.owner();     // a new world's sky: free the previous sky's map
    ENV.owner = dispose;
    envScene ||= makeEnvScene();
    const rt = pmremFor(renderer).fromScene(envScene, 0.04, 0.1, 100);
    const old = envRT;
    envRT = rt; envKey = key; envRenderer = renderer;
    ENV.tex = rt.texture; ENV.intensity = envIntensity;
    applyEnvAll();
    if (old) old.dispose();
    return true;
  }
  function dispose() {
    if (!envRT) return;
    if (ENV.tex === envRT.texture) { ENV.tex = null; applyEnvAll(); }
    if (ENV.owner === dispose) ENV.owner = null;
    envRT.dispose(); envRT = null; envKey = null;
  }

  const api = { setTime, setOvercast, update, state, sun, hemi, clouds, buildEnv, disposeEnv: dispose,
    get envMap() { return envRT ? envRT.texture : null; }, get envIntensity() { return envIntensity; } };
  SKY_SHARED.sky = api;          // the sky built last (handy for debugging and for weather code)
  return api;
}

export const TIME_PRESET = { day: 0.1, sunset: 0.52, night: 1 };
TIME_PRESET.dusk = 0.8;     // late dusk: the last blue in the sky, stars and the aurora coming out

// ---- Aurora: a few folded curtains of light low in the sky (opts.dir: azimuth in radians the curtains centre
// on, measured like atan2(z, x); default north). Additive, unlit, no fog, keeps the destination alpha so the
// pixels still count as sky for post.js. Brightness follows SKY_SHARED.uNight, dims under overcast, and the
// rays shimmer and drift in the vertex/fragment shaders: no per-frame JavaScript. One draw call.
export function buildAurora(scene, opts = {}) {
  const o = typeof opts === 'object' ? opts : {};
  // high in the sky (about 35-70 degrees up), so it clears mountains and fjord walls around the circuit
  const dir = o.dir ?? -Math.PI / 2, R = o.radius ?? 2300;
  const curtains = o.curtains ?? [
    { a0: -1.05, a1: 0.65, y0: 1700, y1: 3900, r: 1.0, ph: 0.0 },
    { a0: -0.4, a1: 1.2, y0: 2100, y1: 4100, r: 0.8, ph: 2.1 },
    { a0: -1.5, a1: -0.25, y0: 1500, y1: 3400, r: 1.25, ph: 4.3 },
  ];
  const pos = [], uvw = [], idx = [];
  const SEG = 90;
  curtains.forEach((c, ci) => {
    const base = pos.length / 3;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG, a = dir + c.a0 + (c.a1 - c.a0) * t;
      // the curtain folds back and forth as it runs across the sky
      const rr = R * c.r * (1 + 0.07 * Math.sin(t * 9.0 + c.ph) + 0.04 * Math.sin(t * 23.0 + c.ph * 2));
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      pos.push(x, c.y0, z, x, c.y1, z);
      uvw.push(t, 0, ci, t, 1, ci);
      if (k > 0) { const b = base + k * 2; idx.push(b - 2, b, b - 1, b - 1, b, b + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(uvw, 3));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SKY_SHARED.uTime, uNight: SKY_SHARED.uNight, uOvercast: SKY_SHARED.uOvercast, uGain: { value: o.gain ?? 1 } },
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      attribute vec3 aUV; uniform float uTime; varying vec3 vUV;
      void main(){
        vec3 p = position;
        float sw = sin(aUV.x * 14.0 + uTime * 0.11 + aUV.z * 2.0) * 70.0 + sin(aUV.x * 31.0 - uTime * 0.07) * 25.0;
        p.xz += normalize(p.xz) * sw * (0.4 + aUV.y);
        vUV = aUV;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime, uNight, uOvercast, uGain; varying vec3 vUV;
      float h1(float x){ return fract(sin(x * 91.7) * 43758.5453); }
      float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
      void main(){
        float u = vUV.x, v = vUV.y, c = vUV.z;
        // vertical rays: fine streaks drifting sideways, grouped into brighter bundles
        float rays = n1(u * 260.0 + uTime * 0.35 + c * 17.0) * 0.55 + n1(u * 90.0 - uTime * 0.12 + c * 5.0) * 0.45;
        float bundles = smoothstep(0.25, 0.85, n1(u * 11.0 + uTime * 0.03 + c * 3.0));
        float lower = smoothstep(0.0, 0.07, v) * pow(1.0 - v, 1.35);            // sharp lower hem, fading upward
        float ends = smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.88, u);
        float I = lower * ends * (0.35 + 0.65 * rays) * (0.35 + 0.65 * bundles);
        vec3 green = vec3(0.16, 1.0, 0.48), teal = vec3(0.1, 0.75, 0.6), violet = vec3(0.55, 0.2, 0.75);
        vec3 col = mix(green, teal, smoothstep(0.1, 0.4, v) * 0.5);
        col = mix(col, violet, smoothstep(0.55, 0.95, v) * 0.7);
        col += vec3(0.5, 0.2, 0.6) * smoothstep(0.08, 0.0, v) * 0.4;             // a pinkish fringe on the hem
        float vis = smoothstep(0.25, 0.75, uNight) * (1.0 - 0.95 * uOvercast) * uGain;
        gl_FragColor = vec4(col * I * vis * 0.9, 0.0);
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.renderOrder = 0;
  m.name = 'aurora';
  scene.add(m);
  return m;
}
