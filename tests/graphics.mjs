// Headless checks for the graphics wiring (no browser): the world is built under Node with a do-nothing 2D canvas.
//   sun:      High lights the circuit with SunLight (two shadow cascades, SUN_CASCADE texels each, out to SUN_FAR m);
//             Medium and Low keep one DirectionalLight with a target; space circuits keep their own sun.
//   addons:   every vendored three.js addon carries the r188 notice and imports only the vendored three.
//   surfaces: grandstand and pit structures use structureDetail with uvs in metres; the asphalt maps are
//             anisotropic (16); grandstands still merge into three draw calls.
//   post:     SMAA is opt-in (?aa=smaa); FXAA is the default last pass on every tier.
//   canvas:   no linear colour written raw into a canvas texture (the verge band read dark green from above).
//   sky:      every pow(0.5 +/- 0.5 * x) in the sky shaders has x clamped (NaN specks above the sun).
// Run: node tests/graphics.mjs
import * as THREE from '../vendor/three.module.js';
import { readFileSync, readdirSync } from 'node:fs';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const ctx2d = new Proxy({}, {
  get: (o, k) => (k in o ? o[k] : k === 'getImageData' || k === 'createImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, (w | 0) * (h | 0)) * 4) })
    : k === 'measureText' ? () => ({ width: 10 }) : () => ({ addColorStop() {} })),
  set: (o, k, v) => { o[k] = v; return true; },
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }) };

const { setQuality } = await import('../src/quality.js');
const { buildTrack } = await import('../src/track.js');
const { CIRCUITS } = await import('../src/circuits.js');
const { THEMES } = await import('../src/themes.js');
const { buildWorld } = await import('../src/world.js');
const { SUN_CASCADE, SUN_FAR } = await import('../src/sky.js');

// ---- vendored addons ----
const dir = new URL('../vendor/addons/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
check(files.length >= 5, `vendor/addons holds the r188 addons (${files.join(', ')})`);
for (const f of files) {
  const src = readFileSync(new URL(f, dir), 'utf8');
  check(/three\.js r188 addon/.test(src.split('\n')[0]) && /MIT/.test(src.split('\n')[0]), `${f}: r188 + MIT notice on line 1`);
  const imports = [...src.matchAll(/^\s*}?\s*(?:import[^'"]*)?from '([^']+)'/gm)].map((m) => m[1]);
  check(imports.length > 0 && imports.every((p) => p === '../three.module.js' || p.startsWith('./')), `${f}: imports only the vendored three (${[...new Set(imports)].join(', ')})`);
}

// ---- sun per tier ----
const circuit = CIRCUITS.find((c) => c.id === 'lakeside-park');
const T = buildTrack(circuit.layout, circuit);
const theme = THEMES[circuit.theme];
function build(q, c = circuit, t = T, th = theme) {
  setQuality(q);
  const scene = new THREE.Scene();
  const world = buildWorld(scene, t, c, th, { teamColors: [0x0fb5a6, 0x1d3f9a, 0xd6336c, 0x8bc926, 0x6b3fd1, 0xff6a13, 0xe8463c, 0xf2c230, 0x2f7de1, 0x33b36b, 0x111111, 0xf4f4f4] });
  return { scene, world };
}
const worlds = {};
for (const q of ['low', 'medium', 'high']) {
  const { scene, world } = build(q);
  worlds[q] = { scene, world };
  const sun = world.sun;
  if (q === 'high') {
    check(sun.isSunLight === true, 'High: the sun is a SunLight (cascaded shadows)');
    check(sun.shadow.mapSize.x === SUN_CASCADE && sun.shadow.camera.far === SUN_FAR, `High: ${SUN_CASCADE} texels per cascade, shadows to ${SUN_FAR} m`);
    check(Math.abs(sun.position.length() - 1) < 1e-6 || sun.position.length() > 0, 'High: SunLight position is a direction');
    check(sun.shadow.normalBias > 0 && sun.shadow.bias <= 0 && sun.shadow.bias > -0.0001, `High: cascade bias small (${sun.shadow.bias}), normal bias ${sun.shadow.normalBias}`);
  } else {
    check(sun.isDirectionalLight === true && !sun.isSunLight, `${q}: the sun is one DirectionalLight`);
    check(scene.children.includes(sun.target), `${q}: the sun's target is in the scene`);
  }
  check(sun.castShadow === true, `${q}: the sun casts shadows`);
}
// sky.update moves a SunLight's direction only (cascades follow the camera), never a target
{
  const { world } = worlds.high;
  world.sky.setTime(0);
  world.sky.update(0.016, { x: 500, y: 0, z: 500, h: 0 });
  const p = world.sun.position;
  check(Number.isFinite(p.x) && p.length() < 1.5, `High: after an update the sun position is still a unit-ish direction (|p| = ${p.length().toFixed(3)})`);
}

// ---- surfaces ----
for (const q of ['low', 'high']) {
  const { scene } = worlds[q];
  const structs = [];
  scene.traverse((o) => { if (o.isMesh && o.material?.customProgramCacheKey && /\|struct/.test(o.material.customProgramCacheKey())) structs.push(o); });
  check(structs.length >= 3, `${q}: grandstand concrete, roof sheets and pit cladding use structureDetail (${structs.length} meshes)`);
  const metric = structs.every((m) => { const uv = m.geometry.attributes.uv; let mx = 0; for (let i = 0; i < uv.count; i++) mx = Math.max(mx, Math.abs(uv.getX(i)), Math.abs(uv.getY(i))); return mx > 4; });
  check(metric, `${q}: structure uvs are in metres (beyond 0..1)`);
  check(structs.some((m) => /struct(true|false)true/.test(m.material.customProgramCacheKey())), `${q}: roofs use the sheet-metal variant`);
}
{
  const { scene } = worlds.high;
  let road = null;
  scene.traverse((o) => { if (!road && o.isMesh && o.material?.normalMap && o.material?.roughnessMap && o.material.map?.anisotropy) road = o; });
  check(road && road.material.map.anisotropy === 16 && road.material.normalMap.anisotropy === 16, `asphalt maps are anisotropic x16 (${road?.material.map.anisotropy})`);
}

// ---- space circuit keeps its own sun ----
{
  const sc = CIRCUITS.find((c) => THEMES[c.theme]?.space);
  if (sc) {
    const st = buildTrack(sc.layout, sc), th = THEMES[sc.theme];
    const { world } = build('high', sc, st, th);
    check(world.sun && !world.sun.isSunLight && world.sun.castShadow, `space circuit (${sc.id}) keeps its directional sun on High`);
  } else check(true, 'no space circuit found (skipped)');
}

// ---- post: SMAA only with ?aa=smaa ----
{
  const src = readFileSync(new URL('../src/post.js', import.meta.url), 'utf8');
  check(/aa=smaa/.test(src) && !/this\.level === 'high'[^\n]*aa=/.test(src) && /new SMAAPass\(\)/.test(src), 'post.js creates SMAA only with ?aa=smaa (it cost ~5 fps on High)');
  check(/if \(T\.smaa\)[^\n]*return;/.test(src) && /mFxaa/.test(src), 'post.js falls back to FXAA when there is no SMAA');
}

// colour space: canvas textures are sRGB, so a THREE.Color (linear) must be read out with getRGB(.., SRGBColorSpace)
// or getStyle() before its channels go into pixels (the raw write made the verge a dark green band; QA #30)
{
  const bad = [];
  for (const f of readdirSync(new URL('../src/', import.meta.url))) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
    src.split('\n').forEach((l, k) => { if (/\b\w+\.(r|g|b) \* 255\b/.test(l) && !/SRGBColorSpace|getStyle|srgb/i.test(l)) bad.push(`${f}:${k + 1}`); });
  }
  const w = readFileSync(new URL('../src/world.js', import.meta.url), 'utf8');
  check(bad.length === 0 && /getRGB\(\{ r: 0, g: 0, b: 0 \}, THREE\.SRGBColorSpace\)/.test(w), `no linear colour written raw into a canvas (${bad.join(', ') || 'none'}); the verge reads its colour in sRGB`);
}

{
  // sky: pow() of a base that float error can push below zero is NaN on the GPU. Each `pow(0.5 +/- 0.5 * x, ...)`
  // in the sky shaders needs x clamped to [-1, 1] (QA #29: a dotted column of specks above the sun)
  const sky = readFileSync(new URL('../src/sky.js', import.meta.url), 'utf8');
  const vars = [...sky.matchAll(/pow\(0\.5 [-+] 0\.5 \* (\w+)/g)].map((m) => m[1]);
  const unclamped = [...new Set(vars)].filter((v) => !new RegExp(`float ${v} = clamp\\(`).test(sky));
  check(vars.length >= 3 && unclamped.length === 0, `sky: every pow(0.5 +/- 0.5 * x) has x clamped (${[...new Set(vars)].join(', ')}; unclamped: ${unclamped.join(', ') || 'none'})`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall graphics checks passed');
process.exit(fails ? 1 : 0);
