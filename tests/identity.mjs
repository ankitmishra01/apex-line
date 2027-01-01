// Headless checks for the driver / team identity system (src/identity.js, IDENTITY): every entry has its own
// livery pattern, helmet design, number plate style and person; the team colours are far enough apart (OKLab);
// the roster matches DRIVERS in main.js; every vehicle mesh builds for all twelve with finite geometry, the
// driver's own number and the team's shared helmet / visor / wheel materials; the bike stays under its
// triangle cap; the HUD chip carries both colours and the number; the podium figures differ.
// Run: node tests/identity.mjs
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { ROSTER, PATTERNS, PATTERN_IDS, HELMET_PATTERNS, VISORS, PLATES, FONTS, identityOf, patternAt, deltaE, oklab,
  helmetMaterial, visorMaterial, chipHtml, applyIdentity } from '../src/identity.js';
import { setQuality } from '../src/quality.js';
import { buildCarMesh } from '../src/carMesh.js';
import { buildStockMesh } from '../src/stockMesh.js';
import { buildTruckMesh } from '../src/truckMesh.js';
import { buildBikeMesh } from '../src/bikeMesh.js';
import { createCelebration } from '../src/celebrate.js';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };
const h6 = (c) => c.toString(16).padStart(6, '0');
const liveryOf = (r) => ({ main: r.main, accent: r.accent, helmet: r.helmet.base, number: r.number });
const pairs = (n) => { const o = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) o.push([i, j]); return o; };

// ---------------------------------------------------------------------------------------------
console.log('== Roster');
check(ROSTER.length === 12, `twelve entries (${ROSTER.length})`);
const uniq = (f) => new Set(ROSTER.map(f)).size === ROSTER.length;
check(uniq((r) => r.number), 'unique race numbers');
check(uniq((r) => r.team), 'unique team names');
check(uniq((r) => r.pattern) && ROSTER.every((r) => PATTERNS[r.pattern]), `every team its own livery pattern (${ROSTER.map((r) => r.pattern).join(', ')})`);
check(uniq((r) => r.helmet.pattern) && ROSTER.every((r) => HELMET_PATTERNS.includes(r.helmet.pattern)), 'every driver its own helmet pattern');
check(ROSTER.every((r) => VISORS[r.helmet.visor]) && new Set(ROSTER.map((r) => r.helmet.visor)).size >= 6, `visor tints varied (${new Set(ROSTER.map((r) => r.helmet.visor)).size} kinds)`);
check(uniq((r) => `${r.helmet.base}|${r.helmet.pattern}|${r.helmet.visor}`), 'unique helmet designs (base, pattern, visor)');
check(uniq((r) => r.number_.plate) && ROSTER.every((r) => PLATES.includes(r.number_.plate) && FONTS[r.number_.font]), 'every team its own number plate shape (and a known font)');
check(new Set(ROSTER.map((r) => r.number_.font)).size >= 6, `number fonts varied (${new Set(ROSTER.map((r) => r.number_.font)).size})`);
check(ROSTER.every((r) => r.parts && [0, 1, 2].includes(r.parts.endplate)) && new Set(ROSTER.map((r) => r.parts.endplate)).size === 3, 'three endplate shapes in use');
check(uniq((r) => `${r.person.skin}|${r.person.hairStyle}|${r.person.hair}`), 'every driver a different look (skin, hair, style)');
check(new Set(ROSTER.map((r) => r.person.hairStyle)).size >= 6 && new Set(ROSTER.map((r) => r.person.skin)).size === 12, 'hair styles and skin tones varied');
const ember = ROSTER.find((r) => r.player);
check(ember && ember.main === 0xff6a13 && ember.number === 93 && ember.team === 'Ember Works', 'player stays Ember Works #93 orange');
{ const [, a, b] = oklab(ember.main), hue = Math.atan2(b, a) * 180 / Math.PI; check(hue > 35 && hue < 75 && Math.hypot(a, b) > 0.15, `player colour reads orange (OKLab hue ${hue.toFixed(0)}°)`); }

// DRIVERS in main.js carry the same colours as the roster (parsed from the source; main.js needs a browser)
{
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const rows = [...src.matchAll(/livery: \{ main: 0x([0-9a-f]{6}), accent: 0x([0-9a-f]{6}), helmet: 0x([0-9a-f]{6}), number: (\d+) \}/g)];
  const bad = rows.filter(([, m, a, hl, n]) => { const r = ROSTER.find((x) => x.number === +n); return !r || h6(r.main) !== m || h6(r.accent) !== a || h6(r.helmet.base) !== hl; });
  check(rows.length === 12 && bad.length === 0, `DRIVERS in main.js match the roster (${rows.length} rows${bad.length ? ', mismatch #' + bad.map((b) => b[4]).join(' #') : ''})`);
  check(/applyIdentity\(DRIVERS\)/.test(src), 'main.js applies the identity to DRIVERS');
  const ds = [{ livery: { main: 1, accent: 2, helmet: 3, number: 7 } }];
  applyIdentity(ds);
  check(ds[0].livery.main === ROSTER[0].main && ds[0].livery.third === ROSTER[0].third, 'applyIdentity copies the roster colours and the third colour');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Colour distances (OKLab ΔE x100)');
{
  let min = [1e9], minH = [1e9];
  for (const [i, j] of pairs(12)) {
    const d = deltaE(ROSTER[i].main, ROSTER[j].main); if (d < min[0]) min = [d, i, j];
    const e = deltaE(ROSTER[i].helmet.base, ROSTER[j].helmet.base); if (e < minH[0]) minH = [e, i, j];
  }
  console.log(`  closest main colours: ${ROSTER[min[1]].team} / ${ROSTER[min[2]].team} ΔE ${min[0].toFixed(1)}`);
  console.log(`  closest helmet bases: #${ROSTER[minH[1]].number} / #${ROSTER[minH[2]].number} ΔE ${minH[0].toFixed(1)}`);
  check(min[0] >= 15, `every pair of team main colours ΔE >= 15 (min ${min[0].toFixed(1)})`);
  check(minH[0] >= 15, `every pair of helmet base colours ΔE >= 15 (min ${minH[0].toFixed(1)})`);
  // each livery's colours contrast with each other (the pattern is visible)
  const weak = ROSTER.filter((r) => deltaE(r.main, r.accent) < 25 || Math.max(deltaE(r.third, r.main), deltaE(r.third, r.accent)) < 30);
  check(weak.length === 0, `main / accent / third contrast within each livery${weak.length ? ' (weak: ' + weak.map((r) => r.team).join(', ') + ')' : ''}`);
  // helmet pattern colours readable on the helmet base
  const hw = ROSTER.filter((r) => deltaE(r.helmet.base, r.helmet.second) < 30);
  check(hw.length === 0, `helmet pattern colour contrasts with its base${hw.length ? ' (weak: #' + hw.map((r) => r.number).join(' #') + ')' : ''}`);
  // combined main colour + pattern: the rendered livery (sampled) differs between every pair of teams
  const sample = (r) => { const id = identityOf(liveryOf(r)); const out = []; for (let i = 0; i < 24; i++) for (let j = 0; j < 12; j++) for (const s of [1, -1]) {
    const k = patternAt(id, (i + 0.5) / 24, (j + 0.5) / 12, s); out.push(k >= 2 ? id.third : k >= 0.5 ? id.accent : id.main); } return out; };
  const S = ROSTER.map(sample);
  let minCombo = [1e9];
  for (const [i, j] of pairs(12)) {
    let sum = 0; for (let k = 0; k < S[i].length; k++) sum += deltaE(S[i][k], S[j][k]);
    const d = sum / S[i].length; if (d < minCombo[0]) minCombo = [d, i, j];
  }
  check(minCombo[0] >= 15, `every pair of liveries (colour + pattern, sampled) mean ΔE >= 15 (min ${minCombo[0].toFixed(1)}: ${ROSTER[minCombo[1]].team} / ${ROSTER[minCombo[2]].team})`);
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Patterns');
{
  const sig = (p) => { const o = []; for (let i = 0; i < 40; i++) for (let j = 0; j < 20; j++) for (const s of [1, -1]) { const k = PATTERNS[p]((i + 0.5) / 40, (j + 0.5) / 20, s); o.push(k >= 1.5 ? 2 : k >= 0.5 ? 1 : 0); } return o; };
  const sigs = Object.fromEntries(PATTERN_IDS.map((p) => [p, sig(p)]));
  const multi = PATTERN_IDS.filter((p) => new Set(sigs[p]).size >= 2 && sigs[p].filter((k) => k).length / sigs[p].length > 0.04);
  check(multi.length === PATTERN_IDS.length, `every pattern paints at least two colours over a real share of the body (${multi.length}/${PATTERN_IDS.length})`);
  let minDiff = [1];
  for (const [i, j] of pairs(PATTERN_IDS.length)) {
    const a = sigs[PATTERN_IDS[i]], b = sigs[PATTERN_IDS[j]]; let d = 0; for (let k = 0; k < a.length; k++) if ((a[k] > 0) !== (b[k] > 0)) d++;
    if (d / a.length < minDiff[0]) minDiff = [d / a.length, PATTERN_IDS[i], PATTERN_IDS[j]];
  }
  check(minDiff[0] > 0.08, `pattern layouts differ from each other (closest ${minDiff[1]} / ${minDiff[2]}: ${(minDiff[0] * 100).toFixed(0)}% of the body)`);
  const vals = PATTERN_IDS.flatMap((p) => sigs[p]);
  check(vals.every((v) => v === 0 || v === 1 || v === 2), 'pattern values in range');
  // a livery not in the roster still gets a stable identity
  const a = identityOf({ main: 0x123456, accent: 0xabcdef, helmet: 0x777777 }), b = identityOf({ main: 0x123456, accent: 0xabcdef, helmet: 0x777777 });
  check(a === b && PATTERNS[a.pattern] && HELMET_PATTERNS.includes(a.helmet.pattern) && Number.isInteger(a.number), 'non-roster livery: stable derived identity');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Vehicle meshes (scene graph only, no renderer)');
const builders = { car: buildCarMesh, stock: buildStockMesh, truck: buildTruckMesh, bike: buildBikeMesh };
const DRAW_CAP = { car: 39, stock: 36, truck: 32, bike: 43 };   // meshes per vehicle: at most one more than before IDENTITY (38 / 36 / 32 / 42; the
// extra one is the textured helmet; the bike's is on the thrown rider, hidden while riding)
for (const level of ['medium', 'low']) {
  setQuality(level);
  for (const [kind, build] of Object.entries(builders)) {
    let finite = true, numbers = true, helmets = true, maxMesh = 0, maxTris = 0;
    const helmetMats = new Set(), materialsOf = [];
    for (const r of ROSTER) {
      const lv = liveryOf(r), m = build(lv);
      let meshes = 0, tris = 0;
      const mats = new Set();
      m.updateMatrixWorld(true);
      m.traverse((o) => {
        if (!o.isMesh) return;
        meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        for (const x of [].concat(o.material)) mats.add(x);
        const p = o.geometry.attributes.position.array;
        for (let k = 0; k < p.length; k++) if (!Number.isFinite(p[k])) { finite = false; break; }
        if (![...o.matrixWorld.elements].every(Number.isFinite)) finite = false;
      });
      if (m.userData.number !== r.number) numbers = false;
      const hm = helmetMaterial(lv, level === 'low' ? 128 : 256);
      if (!mats.has(hm) || !mats.has(visorMaterial(lv))) helmets = false;
      helmetMats.add(hm);
      materialsOf.push(mats);
      maxMesh = Math.max(maxMesh, meshes); maxTris = Math.max(maxTris, tris);
    }
    check(finite, `${level} ${kind}: builds for all 12 drivers with finite geometry`);
    check(numbers, `${level} ${kind}: every vehicle carries its driver's own race number`);
    check(helmets && helmetMats.size === 12, `${level} ${kind}: each driver's helmet and visor are the team's shared materials (${helmetMats.size} distinct helmets)`);
    check(maxMesh <= DRAW_CAP[kind], `${level} ${kind}: at most ${DRAW_CAP[kind]} meshes per vehicle (${maxMesh})`);
    if (kind === 'bike') check(maxTris < 6000, `${level} bike + rider under the triangle cap for every driver (max ${maxTris.toFixed(0)})`);
    // a second build of the same driver reuses the team's helmet / visor material (shared, not rebuilt)
    const again = build(liveryOf(ROSTER[3])), mats2 = new Set();
    again.traverse((o) => { if (o.isMesh) for (const x of [].concat(o.material)) mats2.add(x); });
    const shared = [...materialsOf[3]].filter((x) => x.userData?.shared);
    check(shared.length >= 2 && shared.every((x) => mats2.has(x)), `${level} ${kind}: shared team materials are reused by a second vehicle of the same team (${shared.length})`);
  }
}
setQuality('medium');

// ---------------------------------------------------------------------------------------------
console.log('\n== HUD chip');
{
  const okAll = ROSTER.every((r) => { const s = chipHtml(liveryOf(r)); return s.includes(`>${r.number}<`) && s.includes('#' + h6(r.main)) && s.includes('#' + h6(r.accent)); });
  check(okAll, 'chip shows the number and both team colours for every driver');
  check(chipHtml(liveryOf(ROSTER[0]), 'dot').startsWith('<span class="dot chip"'), 'chip takes the class of the element it replaces');
  check(new Set(ROSTER.map((r) => chipHtml(liveryOf(r)))).size === 12, 'twelve different chips');
}

// ---------------------------------------------------------------------------------------------
console.log('\n== Podium people');
{
  const parent = new THREE.Group();
  const drivers = [ROSTER[3], ROSTER[8], ROSTER[11]].map((r, k) => ({ livery: liveryOf(r), name: r.team, player: !!r.player, x: 0, y: 0, z: k * 2 - 2 }));
  const cel = createCelebration(parent, drivers);
  let finite = true;
  for (let k = 0; k < 120; k++) { cel.update(1 / 30); for (const s of cel.stats()) if (!s.finite) finite = false; }
  check(finite, 'celebration with three roster drivers runs (finite poses)');
  const f = cel.figures;
  check(f.length === 3 && new Set(f.map((x) => x.skin)).size === 3 && new Set(f.map((x) => x.size)).size === 3, 'the three differ in skin tone and height');
  check(f[0].bald === true && f[1].bald === false, 'hair styles follow the roster (a shaved head, long hair)');
  cel.dispose?.();
}

console.log(`\n${fails ? fails + ' FAILED' : 'all identity checks passed'}`);
process.exit(fails ? 1 : 0);
