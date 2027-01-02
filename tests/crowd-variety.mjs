// Headless checks for spectator variety (src/crowd.js fans, src/aliens.js space spectators): every circuit's
// world is built under Node (a do-nothing 2D canvas, a seeded Math.random), then
//   fans:   per-instance looks vary (distinct combos, no identical neighbours along a row, height / build spread,
//           hair, headwear, tops and patterns, poses, phases), values are finite, circuits dress for their climate;
//   aliens: each space world has its own species body plan, individuals vary (size, colour morph, markings,
//           eyes, antennae, accessories, idle style), values are finite;
//   cost:   on Low, crowd triangles (start-grid view and all-far view) and draw calls are not above the numbers
//           measured on integrate 8aeb088 before this change (BASE below).
// Run: node tests/crowd-variety.mjs            (node tests/crowd-variety.mjs --measure prints the cost table)
import * as THREE from '../vendor/three.module.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const MEASURE = process.argv.includes('--measure');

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
const crowdMod = await import('../src/crowd.js');
const alienMod = await import('../src/aliens.js');

// seeded Math.random, so the cost comparison is like for like
const realRandom = Math.random;
function seed(s) { let a = s >>> 0; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const tris = (m) => { const g = m.geometry; return ((g.index ? g.index.count : g.attributes.position.count) / 3) * (m.isInstancedMesh ? m.count : 1); };
function cost(crowd, cam) {
  if (crowd.view) crowd.view(cam);
  let t = 0, calls = 0;
  const all = crowd.meshes.concat(crowd.phones ? [crowd.phones] : []);
  for (const m of all) if (m.visible !== false && (!m.isInstancedMesh || m.count > 0)) { t += tris(m); calls++; }
  const nearCells = (crowd.cells || []).filter((c) => c.cur === 1 || c.cur === 0).length;
  return { t: Math.round(t), calls, nearCells };
}
function startCam(T) {
  const i = (T.n - Math.round(30 / T.ds)) % T.n;
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
  cam.position.set(T.px[i] - T.tx[i] * 6, 2.6, T.pz[i] - T.tz[i] * 6);
  cam.lookAt(T.px[i] + T.tx[i] * 20, 1, T.pz[i] + T.tz[i] * 20); cam.updateMatrixWorld(true);
  return cam;
}
function build(c, level, s = 1) {
  setQuality(level);
  seed(0x9e3779b1 ^ (CIRCUITS.indexOf(c) * 7919 + s));
  const scene = new THREE.Scene();
  const T = buildTrack(c.layout, c);
  const w = buildWorld(scene, T, c, THEMES[c.theme], { teamColors: [0x0fb5a6, 0x1d3f9a, 0xd6336c, 0x8bc926, 0x6b3fd1, 0xff6a13, 0xe8463c, 0xf2c230, 0x2f7de1, 0x33b36b, 0x111111, 0xf4f4f4],
    teamAccents: [0xf4f4f4, 0xffc72c, 0x111111, 0x1b1b1b, 0xf0f0f0, 0x161616, 0xffffff, 0x1d3f9a, 0xffffff, 0x111111, 0xe8463c, 0xd6336c] });
  Math.random = realRandom;
  const far = new THREE.PerspectiveCamera(60, 1, 0.1, 3000); far.position.set(0, 20000, 0); far.updateMatrixWorld(true);
  const crowd = w.userData.crowd;
  return { w, T, crowd, near: cost(crowd, startCam(T)), far: cost(crowd, far) };
}

// Low, measured on integrate 8aeb088 (before this change) with the seeds above: [start-view tris, all-far tris,
// start-view draw calls]
const BASE = {
  'lakeside-park': [78076, 66196, 43], 'dune-lights': [80740, 67060, 42], 'marina-quay': [114496, 77468, 59], 'palm-reef': [96816, 71568, 60],
  'maple-ridge': [84570, 69080, 55], 'red-gum-downs': [82088, 66920, 40], 'rani-bagh': [86950, 71180, 56], 'cape-point': [91282, 71964, 72],
  'ravnfjord-ring': [94276, 79964, 49], 'cerro-viento': [94272, 72064, 51], 'nyika-plains': [98188, 72500, 53], 'porto-lefko': [94190, 70720, 53],
  'ochre-mesa': [167492, 167492, 3], rimefall: [199612, 199612, 3], 'cinder-reach': [114736, 114736, 3], 'prism-grove': [77294, 77294, 3],
  'meridian-station': [128558, 128558, 15], driftstone: [148750, 148750, 4],
};

const earth = CIRCUITS.filter((c) => c.group !== 'space'), space = CIRCUITS.filter((c) => c.group === 'space');
if (MEASURE) {
  const out = {};
  for (const c of CIRCUITS) { const r = build(c, 'low'); out[c.id] = [r.near.t, r.far.t, r.near.calls]; console.log(c.id, JSON.stringify(out[c.id]), 'fans', r.w.fans); }
  console.log(JSON.stringify(out));
  process.exit(0);
}

const uniq = (a) => new Set(a).size;
const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
function finiteAttrs(meshes) {
  let bad = 0, n = 0;
  for (const m of meshes) {
    const g = m.geometry;
    for (const k in g.attributes) { const a = g.attributes[k]; if (!a.isInstancedBufferAttribute) continue; for (const v of a.array) { n++; if (!Number.isFinite(v)) bad++; } }
    if (m.instanceMatrix) for (const v of m.instanceMatrix.array) { n++; if (!Number.isFinite(v)) bad++; }
    if (m.instanceColor) for (const v of m.instanceColor.array) { n++; if (!Number.isFinite(v)) bad++; }
  }
  return { bad, n };
}

// ---- API kept for people.js (marshals, crews): new attributes default to "as before" ----
{
  const A = crowdMod.personAttributes(2); A.set(0, {});
  check([...A.aLook.subarray(0, 4)].every((v) => v === 0), 'personAttributes: aLook defaults to zero (plain top, no bulk) for people.js');
  check(Object.values(crowdMod.FACE).flat().every((v) => v >= 0 && v < 16) && crowdMod.FACE.MAN.join() === '0,1,2' && crowdMod.FACE.WOMAN.join() === '3,4', 'FACE cells fit the 4 x 4 atlas, old cells unchanged');
  const hs = crowdMod.headSet([{ m: new THREE.Matrix4(), skin: 0xffffff, cell: 0, phase: 0, hair: 1, hairCol: 0, hat: 11, hatCol: 0 }]);
  const ms = hs.meshes(1, crowdMod.headMaterial({ uTime: { value: 0 }, uExcite: { value: 0 }, uRain: { value: 0 } }), crowdMod.wearMaterial({ uTime: { value: 0 }, uExcite: { value: 0 }, uRain: { value: 0 } }));
  check(ms.length === 3 && ms[1].geometry.attributes.aWearVol?.array[0] === 0, 'headSet: head + one mesh per wear type in first-use order, wear volume 0 by default');
  for (const t of [7, 8, 16, 17, 18]) { const g = crowdMod.wearGeometry(t, 1); check(g.index.count > 0 && [...g.attributes.position.array].every(Number.isFinite), `wear type ${t} builds (mid detail ${g.index.count / 3} tris)`); }
}

// ---- Low cost against integrate ----
console.log('\n== Low cost (start-grid view, all-far view, draw calls) vs integrate 8aeb088');
const lowTab = [];
for (const c of CIRCUITS) {
  const r = build(c, 'low'), b = BASE[c.id];
  const callCap = b[2] + (c.group === 'space' ? 0 : 2 * r.near.nearCells);
  lowTab.push(`${c.id}: ${b[0]} -> ${r.near.t} (far ${b[1]} -> ${r.far.t}, calls ${b[2]} -> ${r.near.calls})`);
  check(r.near.t <= b[0] && r.far.t <= b[1], `${c.id} Low crowd triangles ${r.near.t} <= ${b[0]}, all-far ${r.far.t} <= ${b[1]}`);
  check(r.near.calls <= callCap, `${c.id} Low crowd draw calls ${r.near.calls} <= ${callCap} (${b[2]} + 2 per near cell, ${r.near.nearCells} near)`);
}

// ---- fans: variety on every Earth circuit (Medium) ----
const regionStats = {};
for (const c of earth) {
  console.log(`\n== ${c.name} (${c.theme}) fans`);
  const { crowd } = build(c, 'medium', 2);
  const R = crowd.roster;
  check(crowd.region === c.theme, `dressed for ${c.theme}`);
  check(R.length > 300, `${R.length} fans`);
  const combos = uniq(R.map((r) => r.sig)) / R.length;
  check(combos > 0.9, `distinct looks ratio ${combos.toFixed(3)} > 0.9`);
  let same = 0; for (let i = 1; i < R.length; i++) if (R[i].sig === R[i - 1].sig) same++;
  check(same === 0, `no identical neighbours along the rows (${same})`);
  const adults = R.filter((r) => !r.child), kids = R.filter((r) => r.child);
  const H = adults.map((r) => r.sy), B = adults.map((r) => r.build);
  check(kids.length > 0 && Math.min(...kids.map((r) => r.sy)) < 0.62, `children in the crowd (${kids.length})`);
  check(sd(H) > 0.03 && Math.max(...H) - Math.min(...H) > 0.2, `adult heights spread sd ${sd(H).toFixed(3)} range ${Math.min(...H).toFixed(2)}..${Math.max(...H).toFixed(2)}`);
  check(Math.min(...B) < 0.1 && Math.max(...B) > 0.85 && sd(B) > 0.2, `builds slim to broad (sd ${sd(B).toFixed(2)})`);
  check(sd(R.map((r) => r.hw)) > 0.025, 'head widths vary');
  const hairs = uniq(R.map((r) => r.hair)), hats = uniq(R.map((r) => r.hat)), pats = uniq(R.map((r) => r.pattern)), poses = uniq(R.map((r) => r.pose)), skins = uniq(R.map((r) => r.skin));
  check(hairs >= 6, `${hairs} hair styles (incl. bald)`);
  check(hats >= 3, `${hats} kinds of headwear (incl. none)`);
  check(pats >= 7, `${pats} top patterns`);
  check(poses >= 8, `${poses} poses`);
  check(skins >= 8, `${skins} skin tones`);
  check(uniq(R.map((r) => r.shirt)) >= 15 && R.filter((r) => r.pants === r.shirt && r.pattern !== 14).length === 0, 'tops in many colours, trousers never the same colour as the top');
  const teamFans = R.filter((r) => r.team >= 0);
  check(teamFans.length / R.length > 0.15 && uniq(teamFans.map((r) => r.team)) >= 6, `${(100 * teamFans.length / R.length).toFixed(0)}% in team colours, ${uniq(teamFans.map((r) => r.team))} teams`);
  let run = 1, best = 1; for (let i = 1; i < R.length; i++) { run = R[i].team >= 0 && R[i].team === R[i - 1].team ? run + 1 : 1; best = Math.max(best, run); }
  check(best >= 3, `groups of friends in one team's colours (longest run ${best})`);
  const f = finiteAttrs(crowd.meshes);
  check(f.bad === 0 && f.n > 0, `instance attributes finite (${f.n} values)`);
  const body = crowd.cells[0].lods[0][0].geometry.attributes;
  const ph = [...crowd.cells.flatMap((cl) => [...cl.lods[0][0].geometry.attributes.aPhase.array])];
  check(uniq(ph.map((v) => v.toFixed(3))) / ph.length > 0.85, 'not in sync: phases differ');
  check(body.aLook && body.aLook.itemSize === 4, 'body carries aLook (pattern, second colour)');
  const share = (fn) => R.filter(fn).length / R.length;
  regionStats[c.theme] = { beanie: share((r) => r.hat === 12), sun: share((r) => r.hat === 13 || r.hat === 16), wide: share((r) => r.hat === 13), scarf: share((r) => r.hat === 17), turban: share((r) => r.hat === 18),
    kurta: share((r) => r.pattern === 14), wax: share((r) => r.pattern === 13), knit: share((r) => r.pattern === 11), coily: share((r) => r.hair === 7 || r.hair === 8) };
}
console.log('\n== region dress');
const S = regionStats;
check(S['nordic-fjord'].beanie > 0.15 && S['nordic-fjord'].knit > 0.05 && S['nordic-fjord'].sun === 0, `Norwegian fjord: beanies ${(S['nordic-fjord'].beanie * 100).toFixed(0)}%, knit yokes, no sun hats`);
check(S['south-asia'].turban > 0.03 && S['south-asia'].kurta > 0.1 && S['south-asia'].scarf > 0.03, 'Rajasthan: turbans, kurtas and headscarves');
check(S.savanna.wax > 0.05 && S.savanna.coily > 0.2, 'East African savanna: wax prints, afros and braids');
check(S['tropical-coast'].beanie === 0 && S['tropical-coast'].coily > 0.15, 'Caribbean coast: no beanies, afros and braids');
check(S.outback.sun > 0.08, 'Outback: sun and bucket hats');
check(S['desert-night'].scarf > 0.05 && S['desert-night'].wide === 0, `Arabian desert at night: headscarves ${(S['desert-night'].scarf * 100).toFixed(0)}%, no wide sun hats`);
check(S.alpine.turban === 0 && S.alpine.wax === 0, 'Alps: no turbans or wax prints');

// ---- aliens: a different species on every space world, individuals vary ----
const dominant = [], planSig = [];
for (const c of space) {
  console.log(`\n== ${c.name} (${c.theme}) aliens`);
  const { crowd } = build(c, 'medium', 3);
  const top = Object.entries(crowd.counts).sort((a, b) => b[1] - a[1])[0];
  dominant.push(top[0]);
  check(top[1] / crowd.count > 0.6, `${top[0]} ${(100 * top[1] / crowd.count).toFixed(0)}% of ${crowd.count}`);
  const bodyMesh = crowd.meshes.find((m) => m.material.customProgramCacheKey?.() === `apex-alien2-${top[0]}-body`);
  bodyMesh.geometry.computeBoundingBox();
  const bb = bodyMesh.geometry.boundingBox;
  planSig.push(`${bodyMesh.geometry.attributes.position.count}|${(bb.max.y - bb.min.y).toFixed(2)}|${(bb.max.x - bb.min.x).toFixed(2)}`);
  const R = crowd.roster.filter((r) => r.species === top[0]);
  const combos = uniq(R.map((r) => `${r.color}|${r.mark}|${r.markCol}|${r.bits}|${r.idle}|${r.glow}`)) / R.length;
  check(combos > 0.6, `distinct individuals ${combos.toFixed(2)}`);
  const sizes = R.map((r) => r.size);
  check(Math.max(...sizes) / Math.min(...sizes) > 1.5 && R.some((r) => r.young), 'sizes vary, young ones among them');
  check(uniq(R.map((r) => r.mark)) >= 3 && uniq(R.map((r) => r.markCol)) >= 4, `markings: ${uniq(R.map((r) => r.mark))} kinds, ${uniq(R.map((r) => r.markCol))} colours`);
  check(uniq(R.map((r) => r.bits)) >= 4, `optional parts: ${uniq(R.map((r) => r.bits))} combinations`);
  check(uniq(R.map((r) => r.idle)) === 4 && uniq(R.map((r) => r.glow)) >= 3 && uniq(R.map((r) => r.color)) >= 5, 'idle styles, glow colours and colour morphs vary');
  const f = finiteAttrs(crowd.meshes);
  check(f.bad === 0 && f.n > 0, `instance attributes finite (${f.n} values)`);
}
check(uniq(dominant) === space.length, `each space world has its own species: ${dominant.join(', ')}`);
check(uniq(planSig) === space.length, 'and its own body plan (geometry and proportions differ)');
check(uniq(alienMod.SPECIES_NAMES) === 6, '6 species');

// AUTO QUALITY on space circuits: the alien crowd built on High follows a step down to Low live (fewer, simpler
// fans) and comes back on the way up; Meridian Station's world then fits the Low budget (QA: 1.17M triangles on
// Low because the world was built on High and never thinned)
{
  const c = CIRCUITS.find((x) => x.id === 'meridian-station');
  const t = buildTrack(c.layout, c);
  setQuality('high');
  const world = buildWorld(new THREE.Scene(), t, c, THEMES[c.theme], { teamColors: [0x0fb5a6, 0x1d3f9a, 0xd6336c, 0x8bc926] });
  const crowd = world.userData.crowd;
  const hi = crowd.drawnTris(), nHi = crowd.count;
  const lo = crowd.setDetail('low'), nLo = crowd.count;
  check(lo < hi * 0.2 && nLo < nHi * 0.5, `Meridian crowd on a step down to Low: ${Math.round(hi / 1000)}k -> ${Math.round(lo / 1000)}k triangles, ${nHi} -> ${nLo} fans`);
  const med = crowd.setDetail('medium');
  check(med > lo && med < hi && crowd.count > nLo, `and back up to Medium (${Math.round(med / 1000)}k, ${crowd.count} fans)`);
  check(crowd.setDetail('high') === hi && crowd.count === nHi, 'and High again restores the full crowd');
  check(world.userData.crowd.meshes.every((m) => m.count <= m.instanceMatrix.count), 'instance counts never exceed what was built');
  // PERF: the station's static scenery is merged per material and 400 m cell (space.js bakeStatic)
  setQuality('low');
  const sc = new THREE.Scene();
  buildWorld(sc, t, c, THEMES[c.theme], { teamColors: [0x0fb5a6, 0x1d3f9a, 0xd6336c, 0x8bc926] });
  let draws = 0, baked = 0, bad = 0;
  sc.traverse((o) => {
    let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) vis = false;
    if (!vis || !(o.isMesh || o.isPoints || o.isLine)) return;
    draws++;
    if (o.name === 'baked') { baked++; if (!(o.geometry.boundingSphere?.radius < 1000) || o.geometry.attributes.position.array.some((x) => !Number.isFinite(x))) bad++; }
  });
  check(draws <= 360 && baked >= 10 && !bad, `Meridian Station on Low: ${draws} objects to draw (was 571), ${baked} merged scenery meshes, all finite and within one cell`);
}

console.log('\n' + lowTab.join('\n'));
console.log(fails ? `\n${fails} check(s) failed` : '\nall crowd-variety checks passed');
process.exit(fails ? 1 : 0);
