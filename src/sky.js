// Sky dome (gradient, sun or moon, stars), drifting clouds and a time-of-day blend.
// t = 0 day, 0.5 sunset, 1 night. "Live" mode moves t forward during the race.
import * as THREE from '../vendor/three.module.js';

const C = (h) => new THREE.Color(h);
const lerpC = (a, b, k) => a.clone().lerp(b, k);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createSky(scene, theme) {
  const day = theme.tint.day.map(C), sunset = theme.tint.sunset.map(C);
  const night = [C(0x040817), C(0x14203d)];

  const uniforms = {
    top: { value: day[0].clone() }, horizon: { value: day[1].clone() },
    sunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2).normalize() },
    sunColor: { value: C(0xfff2d0) }, sunSize: { value: 0.9995 },
    stars: { value: 0 }, time: { value: 0 },
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 top, horizon, sunColor, sunDir; uniform float sunSize, stars, time; varying vec3 vDir;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        float h = vDir.y;
        vec3 col = mix(horizon, top, pow(clamp(h,0.0,1.0), 0.55));
        col = mix(col, horizon*0.85, smoothstep(0.0,-0.15,h));
        float d = dot(normalize(vDir), normalize(sunDir));
        col += sunColor * smoothstep(sunSize, 1.0, d) * 2.0;           // disc
        col += sunColor * pow(max(d,0.0), 64.0) * 0.35;                // glow
        if (stars > 0.0 && h > 0.05) {
          vec3 q = floor(vDir * 420.0);
          float s = hash(q);
          float tw = 0.6 + 0.4*sin(time*2.0 + s*40.0);
          col += vec3(step(0.9975, s) * tw * stars);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  dome.renderOrder = -1;
  scene.add(dome);

  // Clouds: soft puffs on flat planes that drift with the wind and wrap around.
  const cloudTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    for (let i = 0; i < 16; i++) {
      const x = 50 + Math.random() * 156, y = 90 + Math.random() * 76, r = 30 + Math.random() * 45;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.85)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const cloudMat = new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  const clouds = [];
  for (let i = 0; i < 26; i++) {
    const s = 260 + Math.random() * 380;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s * 0.55), cloudMat);
    m.rotation.x = Math.PI / 2;
    m.position.set(-2200 + Math.random() * 4400, 380 + Math.random() * 220, -2200 + Math.random() * 4400);
    scene.add(m); clouds.push(m);
  }

  const hemi = new THREE.HemisphereLight(0xdaeeff, 0x4a6b2f, 1.1);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0005;
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.Fog(day[1].getHex(), 500, 2600);

  const state = { t: 0, night: 0, sunOffset: new THREE.Vector3() };

  function setTime(t) {
    state.t = t;
    const kSun = smooth(0, 0.5, t), kNight = smooth(0.5, 1, t);
    state.night = smooth(0.55, 0.9, t);
    const topC = lerpC(lerpC(day[0], sunset[0], kSun), night[0], kNight);
    const horC = lerpC(lerpC(day[1], sunset[1], kSun), night[1], kNight);
    uniforms.top.value.copy(topC); uniforms.horizon.value.copy(horC);
    // sun goes from high to the horizon; at night it becomes a pale moon high up
    const elev = t < 0.75 ? THREE.MathUtils.lerp(0.95, 0.06, smooth(0, 0.6, t)) : THREE.MathUtils.lerp(0.06, 0.7, smooth(0.75, 1, t));
    const dir = new THREE.Vector3(0.55, elev, 0.35).normalize();
    uniforms.sunDir.value.copy(dir);
    const sunCol = lerpC(lerpC(C(0xfff2d6), C(0xffa060), kSun), C(0xbcd0ff), kNight);
    uniforms.sunColor.value.copy(sunCol).multiplyScalar(1 - 0.6 * kNight);
    uniforms.sunSize.value = THREE.MathUtils.lerp(0.9995, 0.9997, kNight);
    uniforms.stars.value = state.night;
    sun.color.copy(lerpC(sunCol, C(0xffffff), kNight));          // at night: stadium floodlights
    sun.intensity = THREE.MathUtils.lerp(THREE.MathUtils.lerp(2.5, 1.5, kSun), 1.25, kNight);
    state.sunOffset.copy(kNight > 0.5 ? new THREE.Vector3(10, 120, 6) : dir.clone().multiplyScalar(180));
    hemi.color.copy(lerpC(lerpC(C(0xdaeeff), C(0xffc9a0), kSun), C(0x6f7fb0), kNight));
    hemi.groundColor.copy(lerpC(C(0x4a5a3a), C(0x101018), kNight));
    hemi.intensity = THREE.MathUtils.lerp(THREE.MathUtils.lerp(1.1, 0.75, kSun), 0.55, kNight);
    scene.fog.color.copy(horC);
    scene.background = horC.clone();
    scene.fog.near = THREE.MathUtils.lerp(500, 220, kNight);
    scene.fog.far = THREE.MathUtils.lerp(2600, 1300, kNight);
    cloudMat.color.copy(lerpC(lerpC(C(0xffffff), C(0xffc2a0), kSun), C(0x39415a), kNight));
    cloudMat.opacity = THREE.MathUtils.lerp(0.9, 0.45, kNight);
  }

  let clock = 0;
  function update(dt, focus) {
    clock += dt;
    uniforms.time.value = clock;
    dome.position.set(focus.x, 0, focus.z);
    for (const m of clouds) {
      m.position.x += dt * 6;
      if (m.position.x - focus.x > 2300) m.position.x -= 4600;
      if (m.position.x - focus.x < -2300) m.position.x += 4600;
      if (m.position.z - focus.z > 2300) m.position.z -= 4600;
      if (m.position.z - focus.z < -2300) m.position.z += 4600;
    }
    sun.position.set(focus.x + state.sunOffset.x, state.sunOffset.y, focus.z + state.sunOffset.z);
    sun.target.position.set(focus.x, 0, focus.z);
  }

  return { setTime, update, state, sun };
}

export const TIME_PRESET = { day: 0.1, sunset: 0.52, night: 1 };
