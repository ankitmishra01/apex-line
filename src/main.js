import * as THREE from '../vendor/three.module.js';
import { buildTrack } from './track.js';
import { makeCar, stepCar, collideCars, spinOut, hop, remount, crashBike } from './physics.js';
import { fixParts, partEffects } from './impact.js';   // IMPACT
import { buildBikeMesh, updateBikeMesh, emitBikeFx } from './bikeMesh.js';
import { buildTruckMesh, updateTruckMesh, emitTruckFx, truckEye } from './truckMesh.js';   // TRUCK
import { buildStockMesh, updateStockMesh, stockEye } from './stockMesh.js';   // STOCK
import { Post } from './post.js';
import { createWeather } from './weather.js';
import { createRain } from './rain.js';
import { createSkids } from './skids.js';
import { buildTrackPeople } from './people.js';
import { setCrowdRain } from './crowd.js';
import { setQuality, quality, detail, autoTick } from './quality.js';
import { Arcade, aiItemDecision, aiHazardOffset, aiShootDecision, launchGrade, CELL } from './items.js';
import { aiInput, autoRecover } from './ai.js';
import { buildCarMesh, updateCarMesh, setRainLights } from './carMesh.js';
import { forceCrash } from './forceCrash.js';   // WP-B hook: test-only crash trigger
import { buildWorld } from './world.js';
import { gridSlot } from './grid.js';
import { vehicleLod, lodStats } from './lod.js';
import { CIRCUITS, circuitGroup } from './circuits.js';
import { THEMES } from './themes.js';
import { TIME_PRESET, SUN_CASCADE } from './sky.js';
import { Effects } from './effects.js';
import { readInput, takePressed, gamepadActive } from './input.js';
import { setPartLostHook, PART_NAMES as MESH_PARTS } from './carMesh.js';   // FEEL: mesh parts fly off as debris
import { Feel, feelMode, readImpact, crashCamSpot, diagramSvg, partKey, partStyle, DIAGRAM_PARTS } from './feel.js';   // FEEL
import { Engine, gearAndRpm } from './audio.js';
import { Sfx } from './sfx.js';   // AUDIO HOOK
import { CamRig } from './camrig.js';   // DRIVING CAMERA: chase / cockpit rig (see updateCamera)
// ---- replay + podium (see the "REPLAY + PODIUM" block further down) ----
import { ReplayRecorder, ReplayPlayer, makeProxies } from './replay.js';
import { createPodium } from './podium.js';
import { Recorder, ghostKey, loadGhost, saveGhostIfBest, sampleGhost, ghostTimeAt, ghostify, ghostBytes } from './ghost.js';
import { newSeason, applyResult, standings, saveSeason, loadSeason, seasonDone, nextCircuit, pointsTable } from './championship.js';
import { Commentary, CommentaryUI } from './commentary.js';
// TYRES: wear, flat spots and punctures for every driver (physics hooks in physics.js; this file: seed, HUD, captions, fx)
import { seedTyres, tyreState, wheelLabel, emitTyreFx, withTyres, tyreClass, forcePuncture } from './tyres.js';
import { createPits, pitAdvice, pitIssue, inPits } from './pits.js';   // PITS: pit stops for repairs (see the PITS block)
import { poseVehicle, stopSummary } from './pitcrew.js';   // PITCREW: the stop acted out (jacks, wheels, wing; HUD line)
import { touchActive } from './input.js';
import { createAssist, levelFor, parseAssist } from './assist.js';   // ASSIST: driving aids (player only)
import { controlsHtml } from './ui/help.js';   // UI: controls help (pause screen, first-race coach card)
import { LapTiming, neighbours, signed, gapToLeader } from './ui/timing.js';   // UI: sectors, lap delta, gaps either side
import { applyIdentity, chipHtml, paintChip } from './identity.js';   // IDENTITY: per-driver livery pattern, helmet, number plate, HUD chip
import { parseGrid, backGrid, randomGrid, gridFromTimes, qualiOrder, qualiPace, aiQualiTimes, rollingStart } from './qualifying.js';   // QUALI

const params = new URLSearchParams(location.search);
let AUTO = params.has('auto');               // computer drives your car too (demo / testing)
const TIME_SCALE = Math.min(8, Math.max(1, +params.get('ts') || 1));   // test option; capped at 8x (higher froze the tab, QA #65)
const STEP = 1 / 120;

// The field: 11 computer drivers (quickest first) and you. QUALI: the grid comes from the menu's Start option
// (qualifying lap, back of the grid = this order, or random); team, livery and pit box stay with the driver.
// All names, teams and liveries are made up. Bikes use the same roster. number = race number.
// IDENTITY: colours retuned so every team and helmet is at least OKLab ΔE 15 from the others (tests/identity.mjs)
const DRIVERS = [
  { name: 'R. Okafor', team: 'Aqualis Racing', livery: { main: 0x0fb5a6, accent: 0xf4f4f4, helmet: 0xf5f5f2, number: 7 }, skill: 0.965 },
  { name: 'E. Lindqvist', team: 'Nordhav Racing', livery: { main: 0x5b9bff, accent: 0x0e1a33, helmet: 0x5b9bff, number: 12 }, skill: 0.958 },
  { name: 'L. Moreau', team: 'Norvel GP', livery: { main: 0x1c3aa8, accent: 0xffc72c, helmet: 0x1c3aa8, number: 19 }, skill: 0.95 },
  { name: 'K. Mensah', team: 'Akoma GP', livery: { main: 0x8c6434, accent: 0xf3e2c0, helmet: 0x1f6b3a, number: 21 }, skill: 0.943 },
  { name: 'S. Tanaka', team: 'Hoshiro Works', livery: { main: 0xea3f9e, accent: 0x111111, helmet: 0x141414, number: 28 }, skill: 0.935 },
  { name: 'Y. Haddad', team: 'Cedrus Racing', livery: { main: 0xcc1420, accent: 0xf4f4f4, helmet: 0xcc1420, number: 36 }, skill: 0.928 },
  { name: 'M. Ferreira', team: 'Verdanta Racing', livery: { main: 0x74cc2a, accent: 0x0f3b24, helmet: 0x74cc2a, number: 42 }, skill: 0.92 },
  { name: 'P. Raghavan', team: 'Suryan Motorsport', livery: { main: 0xf2c800, accent: 0x7a1030, helmet: 0x6a0f3a, number: 58 }, skill: 0.913 },
  { name: 'A. Novak', team: 'Morava Corse', livery: { main: 0x7a3fd6, accent: 0xf0f0f0, helmet: 0xff8fd0, number: 64 }, skill: 0.905 },
  { name: 'I. Valdivia', team: 'Andesta Corse', livery: { main: 0xf0f0f0, accent: 0xff4f5e, helmet: 0x16c7d6, number: 71 }, skill: 0.898 },
  { name: 'H. Seo', team: 'Hanul Motorsport', livery: { main: 0x232428, accent: 0xc6f432, helmet: 0x7a3fd6, number: 86 }, skill: 0.89 },
  { name: 'You', team: 'Ember Works', livery: { main: 0xff6a13, accent: 0x161616, helmet: 0xffd400, number: 93 }, player: true },
];
applyIdentity(DRIVERS);   // IDENTITY: colours above match src/identity.js; adds the third colour (pattern, helmet, number style live there)

// ---------- renderer, scene, camera ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
const post = new Post(renderer);
// graphics quality: menu select, ?quality=, saved in localStorage; 'auto' steps down if frames run long
const qSaved = (() => { try { return localStorage.getItem('apex-line-quality'); } catch { return null; } })();
setQuality(new URLSearchParams(location.search).get('quality') || qSaved || 'auto');
function applyQuality() {
  const d = detail();
  renderer.setPixelRatio(Math.min(devicePixelRatio, d.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  post.setLevel(d.post);
  if (world?.sun) {
    const sh = world.sun.shadow;
    const size = world.sun.isSunLight ? SUN_CASCADE : d.shadow;   // SunLight (High): per cascade
    if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
  }
  world?.userData?.crowd?.setDetail?.(quality().level);   // AUTO QUALITY: the alien crowd follows the level live
}
renderer.setPixelRatio(Math.min(devicePixelRatio, detail().pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.getElementById('app').appendChild(renderer.domElement);
let scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.2, 7000);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

let circuit, T, world, fx, theme;
let freeCam = null;
let timeMode = 'circuit', timeNow = 0;
let arcade = null, arcadeOn = true;
let weather = createWeather({ mode: 'dry' }), rainFx = null, skids = null, towerT = 0, people = null;
let pits = createPits(null, null);   // PITS: rebuilt with each circuit (inactive where the circuit has no pit lane)
const engine = new Engine();
const sfx = new Sfx(engine, () => ({ state, paused, world, T, circuit, wet: weather?.wet || 0 }));   // AUDIO HOOK
// ---------- commentary (src/commentary.js): booth logic + lower-third captions + optional voice ----------
const commentary = new Commentary({ pace: TIME_SCALE, seed: params.get('seed') ? +params.get('seed') : undefined });
const cmtUI = new CommentaryUI({ engine, select: document.getElementById('commentary'), commentary });
commentary.onLine = (line) => cmtUI.show(line);
const cmtTick = (dt) => commentary.update(dt, { state, raceT, progress, finishOrder });
// ---------- end commentary setup ----------

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const el = {
  pos: $('pos'), lap: $('lap'), cur: $('cur'), last: $('last'), best: $('best'), speed: $('speed'), gear: $('gear'),
  lights: [...document.querySelectorAll('#lights i')], lightsBox: $('lights'), msg: $('msg'),
  menu: $('menu'), results: $('results'), resultsBody: $('results-body'), pause: $('pause'),
  map: $('map'), lapsSel: $('laps'), diffSel: $('difficulty'), recordLine: $('record'), hud: $('hud'),
  circuitSel: $('circuit'), timeSel: $('time'), modeSel: $('mode'), vehicleSel: $('vehicle'), qualitySel: $('quality'), weatherSel: $('weather'), wx: $('wx'), item: $('item'), ammo: $('ammo'), feed: $('feed'), blurb: $('blurb'), place: $('place'), damage: $('damage'),
};
const fmt = (t) => {
  if (!isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
};
const vehicleKind = (v) => (v === 'bike' || v === 'truck' || v === 'stock' ? v : 'car');   // STOCK
// best lap per circuit and vehicle (cars keep the original keys, so old records still show)
// Safe storage: browsers that deny storage (Safari "block all cookies", sandboxed iframes) throw on any touch of
// localStorage, even reading the property. Fall back to memory for the session so the game still runs.
const store = (() => {
  const mem = new Map();
  let ls = null; try { ls = localStorage; ls.getItem('apex-line-probe'); } catch { ls = null; }
  return {
    get: (k) => { try { return ls ? ls.getItem(k) : (mem.has(k) ? mem.get(k) : null); } catch { return mem.has(k) ? mem.get(k) : null; } },
    set: (k, v) => { mem.set(k, String(v)); try { ls?.setItem(k, String(v)); } catch {} },
  };
})();
const recordKey0 = 'apex-line-best-lap';
let recordBase = recordKey0;
const recordKeyFor = (kind = vehicleKind(el.vehicleSel?.value)) => (kind === 'car' ? recordBase : `${recordBase}-${kind}`);
const showRecord = () => {
  const r = +store.get(recordKeyFor());
  const v = { car: 'in a single-seater', bike: 'on a superbike', truck: 'in a race truck', stock: 'in a stock car' }[vehicleKind(el.vehicleSel?.value)];   // STOCK
  el.recordLine.textContent = r ? `Your best lap here ${v}: ${fmt(r)}` : `No lap record here ${v} yet`;
};
showRecord();

// ---------- minimap ----------
const mapCtx = el.map.getContext('2d');
const mapBase = document.createElement('canvas');
const MAPW = el.map.width, MAPH = el.map.height;
let mx, mz;
function drawMapBase() {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < T.n; i++) {
    minX = Math.min(minX, T.px[i]); maxX = Math.max(maxX, T.px[i]);
    minZ = Math.min(minZ, T.pz[i]); maxZ = Math.max(maxZ, T.pz[i]);
  }
  const mScale = Math.min((MAPW - 24) / (maxX - minX), (MAPH - 24) / (maxZ - minZ));
  mx = (x) => 12 + (x - minX) * mScale + ((MAPW - 24) - (maxX - minX) * mScale) / 2;
  mz = (z) => 12 + (z - minZ) * mScale + ((MAPH - 24) - (maxZ - minZ) * mScale) / 2;
  mapBase.width = MAPW; mapBase.height = MAPH;
  const c = mapBase.getContext('2d');
  c.clearRect(0, 0, MAPW, MAPH);
  c.lineJoin = 'round';
  c.beginPath();
  for (let i = 0; i <= T.n; i++) { const k = i % T.n; i ? c.lineTo(mx(T.px[k]), mz(T.pz[k])) : c.moveTo(mx(T.px[k]), mz(T.pz[k])); }
  c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 5; c.stroke();
  c.strokeStyle = '#2a2d33'; c.lineWidth = 3; c.stroke();
  c.fillStyle = '#fff'; c.fillRect(mx(T.px[0]) - 1.5, mz(T.pz[0]) - 6, 3, 12);
}

// ---------- circuits ----------
function loadCircuit(id) {
  circuit = CIRCUITS.find((c) => c.id === id) || CIRCUITS[0];
  theme = THEMES[circuit.theme];
  arcade?.dispose(); arcade = null;
  assist?.clear();   // ASSIST: its line, chevrons and apex dot are disposed with the old circuit
  // free the old world: geometry, materials and every texture a material holds (map, emissiveMap, normalMap ...)
  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) [].concat(o.material).forEach((m) => { for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); });
  });
  scene = new THREE.Scene();
  T = buildTrack(circuit.layout, circuit);
  world = buildWorld(scene, T, circuit, theme, { teamColors: DRIVERS.map((d) => d.livery.main), teamAccents: DRIVERS.map((d) => d.livery.accent) });   // CROWDVAR: accents
  fx = new Effects(scene, theme);
  assist = createAssist(scene, T, { hud: $('aid') }); assist.setLevel(assistLevel());   // ASSIST
  fx.attachBarriers(world.feel);   // FEEL: tyre-wall squash, barrier types, gravel
  people = buildTrackPeople(scene, T, theme, { teamColors: DRIVERS.map((d) => d.livery.main), teamAccents: DRIVERS.map((d) => d.livery.accent), pit: world.pit });
  pits = createPits(T, world.pit, { boxes: DRIVERS.length, onEvent: pitEvent });   // PITS: null world.pit -> no pits here
  skids = createSkids(scene, { low: 1500, medium: 3000, high: 5000 }[quality().level] || 3000);
  rainFx = createRain(scene, { low: 900, medium: 2200, high: 4000 }[quality().level] || 2200);
  post.setGrade(theme.grade);
  applyQuality();
  makeArcade();
  recordBase = circuit.id === CIRCUITS[0].id ? recordKey0 : `${recordKey0}-${circuit.id}`;
  el.blurb.textContent = circuit.blurb;
  // airless worlds have no weather: only Dry; dust and ash worlds call the wet option a storm
  if (el.weatherSel) {
    const none = circuit.precip === 'none', words = { dust: 'Dust storm', ash: 'Ash fall' }[circuit.precip] || 'Wet';
    for (const o of el.weatherSel.options) {
      if (o.value !== 'dry') o.disabled = none;
      if (o.value === 'wet') o.textContent = words;
    }
    if (none && el.weatherSel.value !== 'dry') { el.weatherSel.dataset.prev = el.weatherSel.value; el.weatherSel.value = 'dry'; }
    else if (!none && el.weatherSel.dataset.prev) { el.weatherSel.value = el.weatherSel.dataset.prev; delete el.weatherSel.dataset.prev; }
  }
  el.place.textContent = `${circuit.name}, ${(T.L / 1000).toFixed(2)} km`;
  drawMenuPreview();
  applyTime(0);
  drawMapBase();
  showRecord();
  camInit = false;
  resetRace();
  try { localStorage.setItem('apex-line-circuit', circuit.id); } catch {}
}
function makeArcade() {
  arcade?.dispose(); arcade = null;
  if (!arcadeOn) return;
  const itemOf = (id) => (id === 'gun' ? Arcade.GUN : Arcade.ITEMS[id]);
  arcade = new Arcade(scene, T, { spinOut, hop, effects: fx, onEvent: (e) => {
    commentary.event(e);   // commentary hook
    if (e.type === 'shot') {
      if (e.by?.player) { el.ammo.classList.remove('hit'); void el.ammo.offsetWidth; el.ammo.classList.add('hit'); }
    } else if (e.type === 'reload') {
      if (e.target?.player || e.by?.player) flash('Guns reloaded', 1);
    } else if (e.type === 'dry') {
      if (e.by?.player) flash('Out of ammo: reloads next lap', 1.3);
    } else if (e.type === 'hit') {
      e.target && (e.target.hitsTaken = (e.target.hitsTaken || 0) + 1);
      e.by && (e.by.hits = (e.by.hits || 0) + 1);
      // the feed names the weapon in words (a lone symbol such as the guns' read as a broken character; QA #24)
      const it = itemOf(e.item);
      feed(`${e.by?.name || '?'} <b style="color:${it?.color || 'inherit'}">${(it?.name || 'hit').replace(/^(Twin |Pulse |Spike )/, '')}</b> ${e.target?.name || ''}`, e.by?.player || e.target?.player);
      if (e.by?.player) flash(`Hit ${e.target.name}!`, 1.2);
      else if (e.target?.player) flash(`${itemOf(e.item)?.name || 'Hit'} from ${e.by?.name || 'a hazard'}!`, 1.4);
    } else if (e.type === 'blocked') feed(`${e.target?.name || ''} shield blocked ${itemOf(e.item)?.name || ''}`, e.target?.player);
    // ARCADE BOOST: captions for your own boosts, and the two sounds (silent unless sound is on)
    else if (e.by?.player && (e.type === 'boost' || e.type === 'bog' || e.type === 'haul' || e.type === 'cell')) {
      if (e.type === 'boost' && e.item === 'launch') flash('Launch Boost!', 1.2);
      else if (e.type === 'bog') flash('Too early: bogged down', 1.4);
      else if (e.type === 'boost' && e.item === 'slide2') flash('Big Slide Boost!', 1);
      else if (e.type === 'haul') flash(`${CELL.max} Charge Cells: top speed up`, 1.4);
      sfx.arcade?.(e.type === 'cell' || e.type === 'haul' ? 'cell' : e.type === 'bog' ? 'bog' : 'boost', e.by, player);
    }
  } });
}
function feed(html, mine) {
  const d = document.createElement('div');
  d.innerHTML = html; if (mine) d.className = 'mine';
  el.feed.prepend(d);
  while (el.feed.children.length > 3) el.feed.lastChild.remove();   // UI: three lines at most, clear of the racing line
  setTimeout(() => d.remove(), 5000);
}
function applyTime(dt) {
  const base = TIME_PRESET[circuit.timeOfDay] ?? 0.1;
  if (timeMode === 'circuit') timeNow = base;
  else if (timeMode === 'live') {
    if (dt === 0) timeNow = TIME_PRESET.day;
    else if (state === 'race') timeNow = Math.min(1, timeNow + dt / 240);   // day to night over 4 minutes of racing
  } else timeNow = TIME_PRESET[timeMode];
  world.sky.setTime(timeNow);
  world.sky.buildEnv?.(renderer);   // reflections follow the sky (rebuilt only when it changes enough)
}

// ---------- race state ----------
let state = 'menu';
let cars = [], meshes = [], player = null;
let launchPressT = NaN;   // ARCADE BOOST: when the player's throttle went down during the countdown
let totalLaps = 3, countdownT = 0, lightsOutAt = 0, raceT = 0, finishOrder = [], doneT = 0;
let camMode = 'chase', paused = false, difficulty = 0.96;
// ---- ASSIST: driving aids setting (menu "Driving aids", ?assist=, saved like the other settings) ----
let assist = null;
const assistSel = document.getElementById('assist');
{
  const want = parseAssist(params.get('assist')) || (() => { try { return parseAssist(localStorage.getItem('apex-line-assist')); } catch { return null; } })();
  if (want && assistSel) assistSel.value = want;
  assistSel?.addEventListener('change', () => { try { localStorage.setItem('apex-line-assist', assistSel.value); } catch {} assist?.setLevel(assistLevel()); });
}
const assistLevel = () => levelFor(assistSel?.value || 'auto', el.diffSel?.value);

// Free the GPU resources of the previous race's vehicle meshes that the new ones don't reuse (each mesh bakes
// its own geometry and livery textures). Shared materials / textures still in use are kept; any shared one
// that is freed (a vehicle switch) is simply uploaded again by three.js if a later mesh uses it.
function disposeUnused(oldRoots, keepRoots) {
  const each = (root, fn) => root.traverse((o) => {
    if (o.geometry) fn(o.geometry);
    for (const m of [].concat(o.material || [])) { fn(m); for (const v of Object.values(m)) if (v && v.isTexture) fn(v); }
  });
  const keep = new Set(), done = new Set();
  for (const r of keepRoots) if (r) each(r, (x) => keep.add(x));
  for (const r of oldRoots) each(r, (x) => { if (!keep.has(x) && !done.has(x)) { done.add(x); x.dispose(); } });
}
function resetRace(qs = false) {   // QUALI: qs = a qualifying session (you alone, rolling start)
  quali = null; qualiHide();   // QUALI
  for (const m of meshes) scene.remove(m);
  const oldMeshes = meshes;
  cars = []; meshes = []; finishOrder = [];
  const timeTrial = el.diffSel?.value === 'tt' && el.modeSel?.value !== 'championship';   // Rivals: None
  // DYNAMIC START: a fresh seed every race (or ?seed=N to replay one), so the AI's choices, reactions at the
  // lights, launches and first-corner lines differ from race to race instead of repeating the same opening
  const raceSeed = (params.get('seed') ? +params.get('seed') : Math.floor(Math.random() * 2 ** 32)) >>> 0;
  let rs = raceSeed || 1;
  const rnd = () => { rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0; return rs / 4294967296; };
  const slots = qualiSlots(timeTrial, raceSeed);   // QUALI: grid slot per driver
  DRIVERS.forEach((d, k) => {
    if ((timeTrial || qs) && !d.player) return;   // QUALI
    const kind = vehicleKind(el.vehicleSel?.value);   // trucks race only trucks, stock cars only stock cars
    const g = qs ? { i: rollingStart(T, kind).i, lat: 0 } : gridSlot(T, slots[k]);   // QUALI: k stays the driver (box, lane, livery)
    const c = makeCar(T, g.i, g.lat, kind);
    Object.assign(c, {
      drv: { skill: (d.skill || 0.9) * difficulty, lane: (k % 3 - 1) * 0.6 + (rnd() - 0.5) * 0.7, seed: Math.floor(rnd() * 2 ** 31) },
      // reaction to the lights (0.12-0.5 s, sharper for the stronger drivers) and how cleanly the car gets off the line
      launch: { react: 0.12 + rnd() * 0.3 + (1 - (d.skill || 0.9)) * 0.8, grip: 0.72 + rnd() * 0.28,
        calm: 6 + rnd() * 6 },   // ARCADE: rivals keep attack items for 6-12 s after the start, not all at once into the first corner
      name: d.name, team: d.team, player: !!d.player,
      box: k,   // PITS: this team's garage box (the same team index people.js uses for the crews)
      laps: -1, check: true, prevS: c.s, lapStart: 0, lastLap: NaN, best: Infinity,
      finished: false, finishTime: 0, livery: d.livery,
    });
    cars.push(c);
    const m = kind === 'bike' ? buildBikeMesh(d.livery) : kind === 'truck' ? buildTruckMesh(d.livery) : kind === 'stock' ? buildStockMesh(d.livery) : buildCarMesh(d.livery);   // STOCK
    c.updMesh = kind === 'bike' ? updateBikeMesh : kind === 'truck' ? updateTruckMesh : kind === 'stock' ? updateStockMesh : updateCarMesh;
    scene.add(m); meshes.push(m);
    c.updMesh(m, c);
  });
  player = cars.find((c) => c.player);
  if (qs) player.v = rollingStart(T, player.kind).v0;   // QUALI: rolling start
  pitsReset(timeTrial || qs);   // PITS: time trial (no rivals) has no pit stops; QUALI: nor qualifying
  feelReset();   // FEEL
  disposeUnused(oldMeshes, [...meshes, ghost.mesh]);
  skids?.clear();
  replayReset(); hudReset();   // REPLAY + PODIUM: fresh recording, podium and replay cleared; HUD interval timing
  // weather for this race: changeable (rain may come part-way through, ~1 race in 3), dry or wet
  const seedP = params.get('seed');
  weather = createWeather({
    mode: el.weatherSel?.value || 'changeable', seed: seedP ? +seedP : undefined,
    raceSecs: (+el.lapsSel.value || 3) * T.L / 50, chance: params.get('rain') === 'soon' ? 1 : 0.35, precip: circuit.precip || 'rain',
  });
  world.setWeather?.(weather);
  if (params.get('rain') === 'soon' && weather.plan) { weather.plan.start = 8; weather.plan.end = Infinity; }
  T.wet = weather.wet; T.lineDry = weather.lineDry;
  cars.forEach((c, k) => seedTyres(c, (weather.seed ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0));   // TYRES: puncture odds seeded per race
  tyreCapT = -99;
  if (arcade) arcade.raceSeed = raceSeed;   // DYNAMIC START: item draws differ race to race
  arcade?.reset(cars);
  el.feed && (el.feed.innerHTML = '');
  raceT = 0;
  world.lights.forEach(setLight(false));
  el.lights.forEach((l) => l.classList.remove('on'));
  ghostReset();
}
const setLight = (on) => (m) => { m.color.set(on ? 0xff1a1a : 0x330000); m.emissive.set(on ? 0xff0000 : 0x000000); };

function startCountdown() {
  resultsClose();   // RESULTS: points for the race just run, if you move on before the field is home
  champPrepare();   // championship: picks the round's circuit, vehicle and laps (no-op in other modes)
  totalLaps = +el.lapsSel.value || 3;
  difficulty = +el.diffSel.value || 0.96;
  assist.setLevel(assistLevel());   // ASSIST: Auto follows Rivals (championship rounds use the season's)
  timeMode = el.timeSel.value;
  const wantArcade = el.modeSel.value === 'arcade';
  if (wantArcade !== arcadeOn) { arcadeOn = wantArcade; makeArcade(); }
  if (qualiWanted()) { startQuali(); return; }   // QUALI: one timed lap first; its table starts the race
  if (el.circuitSel.value !== circuit.id) loadCircuit(el.circuitSel.value);
  else resetRace();
  const qualified = qualiGrid; lastGrid = qualiGrid; qualiGrid = null;   // QUALI: a grid is used once
  applyTime(0);
  state = 'countdown';
  countdownT = 0;
  lightsOutAt = 5.2 + 0.4 + Math.random() * 1.2;
  el.menu.classList.add('hidden'); el.results.classList.add('hidden');
  el.hud.classList.remove('hidden'); el.lightsBox.classList.remove('hidden');
  el.msg.textContent = '';
  coachStart();   // UI: first race only
  recordBefore = +store.get(recordKeyFor()) || NaN;   // UI: to flag a new lap record on the results card
  engine.start();
  // commentary hook: new race for the booth
  cmtUI.stop();
  commentary.reset({ cars, T, circuit, totalLaps, weather, arcade: !!arcade, night: (world.sky.state?.night || 0) > 0.5, quali: !!qualified });   // QUALI
}

function progress(c) {
  if (c.finished) return 1e9 - finishOrder.indexOf(c);
  return c.laps * T.L + c.s;
}

function updateLaps(c) {
  if (c.s > T.L * 0.4 && c.s < T.L * 0.6) c.check = true;
  if (c.prevS > T.L * 0.8 && c.s < T.L * 0.2 && c.check) {
    c.laps++; c.check = false;
    if (c.laps >= 1) {
      c.lastLap = raceT - c.lapStart;
      c.best = Math.min(c.best, c.lastLap);
      if (c.player) {
        const key = recordKeyFor(c.kind), r = +store.get(key);
        if (!r || c.lastLap < r) store.set(key, c.lastLap);
      }
    }
    if (c.player) ghostLap(c);   // ghost: save the lap if it is the best, start recording the next
    if (c.player && lapTiming) { if (c.laps >= 1) lapTiming.endLap(raceT, c.lastLap); if (c.laps < totalLaps) lapTiming.startLap(raceT); }   // UI: splits
    c.lapStart = raceT;
    if (arcade && c.laps >= 1 && (c.damage || c.wingDamage)) {   // Arcade: quick fix each lap
      c.damage = (c.damage || 0) * 0.5; c.wingDamage = 0; c.wingGone = false;
      fixParts(c);   // IMPACT: broken parts are fixed too
      if (c.player) flash(c.kind === 'truck' || c.kind === 'stock' ? 'Lap repair' : 'Lap repair: wing fixed', 1.4);   // STOCK
    }
    if (c.laps >= totalLaps && !c.finished) {
      c.finished = true; c.finishTime = raceT; finishOrder.push(c);
      if (c.player && quali) qualiEnd(c.lastLap);   // QUALI
      else if (c.player) { flash(finishOrder.length === 1 ? 'You win!' : `Finished P${finishOrder.length}`, 3); doneT = raceT; }
    } else if (c.player && totalLaps > 1 && c.laps === totalLaps - 1) flash('Final lap', 1.6);
  }
  c.prevS = c.s;
}

let flashT = 0;
function flash(text, secs) { el.msg.textContent = text; flashT = secs; }

function update(dt) {
  if (state === 'countdown') {
    countdownT += dt;
    const on = Math.min(5, Math.floor(countdownT));
    world.lights.forEach((m, k) => setLight(k < on && countdownT < lightsOutAt)(m));
    el.lights.forEach((l, k) => l.classList.toggle('on', k < on && countdownT < lightsOutAt));
    if (arcade && player && !AUTO) {   // ARCADE BOOST: Launch Boost: on the throttle after the fifth light, not before
      const down = readInput(dt, 0).throttle > 0.5;
      if (!down) launchPressT = NaN; else if (!Number.isFinite(launchPressT)) launchPressT = countdownT;
    }
    if (countdownT >= lightsOutAt) {
      if (arcade && player && !AUTO) arcade.launch(player, launchGrade(launchPressT, 5));
      launchPressT = NaN;
      state = 'race'; raceT = 0;
      cars.forEach((c) => (c.lapStart = 0));
      flash('GO!', 1);
      coachEnd();   // UI
      setTimeout(() => el.lightsBox.classList.add('hidden'), 900);
    }
    cmtTick(dt);   // commentary hook (intro only; quiet while the lights come on)
    return;
  }
  if (state !== 'race' && state !== 'done') return;
  raceT += dt;
  if (quali) qualiTick();   // QUALI
  {
    const ev = weather.update(dt, state === 'race');
    T.wet = weather.wet; T.lineDry = weather.lineDry;
    if (ev === 'rain') flash(weather.words.start, 2.4);
    else if (ev === 'clearing') flash(weather.words.clear, 2.2);
  }
  const human = readInput(dt, player ? Math.abs(player.v) : 0);   // DRIVING: speed for the keyboard steering ramp
  for (const c of cars) {
    pits.update(c, dt, raceT, { racing: state === 'race', autoPlayer: c.player && touchActive(), aiPlayer: c.player && AUTO });   // PITS
    let inp;
    if (pits.driving(c)) inp = pits.input(c);   // PITS: the pit autopilot (box, stop, pull out; the whole lane on touch)
    else if (c.player && !AUTO && !c.finished) inp = assist.assistInput(c, human);   // ASSIST: Full only, a little brake when far too fast
    else {
      const drv = c.player ? { skill: 0.93, lane: 0 } : c.drv;
      const lane = drv.lane + (arcade ? aiHazardOffset(c, T, arcade, drv.lane) : 0);
      inp = aiInput(c, T, c.finished ? { skill: drv.skill * 0.75, lane } : { ...drv, lane }, cars);
      // DYNAMIC START: rivals hold on the brake until they react to the lights, then some bog down or spin up
      if (!c.player && c.launch && state === 'race' && raceT < c.launch.react + 1.6) {
        inp = raceT < c.launch.react ? { ...inp, throttle: 0, brake: 1 } : { ...inp, throttle: inp.throttle * c.launch.grip };
      }
    }
    inp = pits.limit(c, inp);   // PITS: pit-lane speed limiter
    c.input = inp;
    stepCar(c, inp, dt, T);
    pits.hold(c);   // PITS: held in the box during the stop
    if (state === 'race' && (!c.player || AUTO) && !inPits(c)) autoRecover(c, T, dt);
    updateLaps(c);
    hudSplit(c);   // HUD: interval timing for the position tower
  }
  collideCars(cars, dt);
  if (state === 'race') replayRec?.sample(raceT, cars, T.L);   // REPLAY: ~30 Hz ring buffer
  ghostRecord();
  if (arcade && state === 'race' && !quali) {   // QUALI: no items in qualifying
    arcade.update(dt, cars, raceT);
    for (const c of cars) if ((!c.player || AUTO) && !c.finished && (c.item === 'nitro' || c.item === 'shield' || raceT > (c.launch?.calm ?? 0)) && aiItemDecision(c, cars, T, arcade)) arcade.use(c);
    for (const c of cars) {
      if (c.finished) continue;
      const pull = c.player && !AUTO ? !paused && human.fire : raceT > (c.launch?.calm ?? 0) - 2 && aiShootDecision(c, cars, arcade);
      if (pull) arcade.shoot(c);
    }
  }
  if (!quali) cmtTick(dt);   // commentary hook: before impacts are consumed below (QUALI: quiet in qualifying)
  for (const c of cars) {
    if (c.impact) { const im = c.impact; c.impact = null; c.meshImpact = im; feelImpact(c, im); sfx.impact(c, im, player); }   // FEEL: effects, shake, hit-stop, crash cam; AUDIO HOOK
    feelParts(c);                                                                // FEEL: parts off -> debris
    fx.damage(c);                                                                // DAMAGE: smoke / sparks, every driver
    tyreEvents(c, dt);                                                          // TYRES: captions, commentary, sound, particles
    if (c.kind === 'bike') {
      emitBikeFx(fx, c);
      if (c.player && c.fallen > 0 && !c.crashFlashed) { c.crashFlashed = true; flash('Crash! Remounting...', 2); }
      if (!(c.fallen > 0)) c.crashFlashed = false;
    } else if (c.kind === 'truck') {
      // ---- TRUCK: diesel smoke, brake water spray; air-brake hiss as the player comes off a big stop ----
      emitTruckFx(fx, c);
      if (c.player) {
        const b = c.input?.brake || 0;
        c.brakeHold = b > 0.5 ? (c.brakeHold || 0) + dt : c.brakeHold || 0;
        if (b < 0.1 && c.brakeHold > 0.35) { engine.hiss(Math.min(1, c.brakeHold / 1.5)); c.brakeHold = 0; }
        else if (b < 0.1) c.brakeHold = 0;
      }
    } else fx.tyre(c);
  }
  if (flashT > 0) { flashT -= dt; if (flashT <= 0) el.msg.textContent = ''; }
  if (player.finished && state === 'race' && !quali && raceT - doneT > 4) showResults();   // QUALI
  resultsLive(dt);   // RESULTS: fill in the rows as the rest of the field finishes
}

// RESULTS: the card opens 4 s after you finish, but the rest of the field is still racing behind the podium.
// The table stays live (rows below you show "Running, lap N" and fill in as each car takes the flag) until every
// car is home or RESULTS_CUTOFF seconds have passed; only then is the order final and championship points given.
const RESULTS_CUTOFF = 45;
let resultsT0 = 0, resultsFinal = true, resultsTick = 0;
const raceOrder = () => [...cars].sort((a, b) => progress(b) - progress(a));
function resultsLive(dt) {
  if (state !== 'done' || resultsFinal) return;
  resultsTick += dt;
  const all = cars.every((c) => c.finished);
  if (!all && raceT - resultsT0 < RESULTS_CUTOFF && resultsTick < 0.5) return;
  resultsTick = 0;
  if (all || raceT - resultsT0 >= RESULTS_CUTOFF) resultsFinal = true;
  const order = raceOrder();
  renderResults(order);
  if (resultsFinal) champResults(order);
}
// leaving the results early (next race, race again, menu): classify the cars still running by where they are now
function resultsClose() {
  if (state !== 'done' || resultsFinal) return;
  resultsFinal = true;
  const order = raceOrder();
  renderResults(order); champResults(order);
}
function showResults() {
  state = 'done';
  resultsT0 = raceT; resultsTick = 0;
  resultsFinal = cars.every((c) => c.finished);
  const order = raceOrder();
  renderResults(order);
  resultsSummary(order, finishOrder[0]);   // UI: your result, big, above the table
  champResults(order);
  el.results.classList.remove('hidden');
  showRecord();
  podiumStart(order);   // REPLAY + PODIUM: podium scene; the results card slides in over it
}
function renderResults(order) {
  const winner = finishOrder[0];
  const stopsCol = pits.enabled;   // PITS: pit stops per driver
  const fastest = cars.reduce((b, c) => (isFinite(c.best) && (!b || c.best < b.best) ? c : b), null);   // UI: fastest lap tag
  el.resultsBody.innerHTML = `<tr class="head"><td></td><td>Driver</td><td>Time</td><td>Best lap</td>${stopsCol ? '<td>Stops</td>' : ''}${arcade ? '<td>Hits</td>' : ''}</tr>` + order.map((c, k) => {
    let gap;
    if (c.finished) gap = c === winner ? fmt(c.finishTime) : `+${(c.finishTime - winner.finishTime).toFixed(3)}s`;
    else if (!resultsFinal) gap = `<span class="running">Running, lap ${Math.min(totalLaps, Math.max(1, c.laps + 1))}</span>`;
    else { const down = totalLaps - Math.max(0, c.laps); gap = down >= 1 && c.laps >= 0 ? `+${down} lap${down > 1 ? 's' : ''}` : 'Not classified'; }
    return `<tr class="${c.player ? 'me' : ''}"><td>${k + 1}</td><td>${chipHtml(c.livery, 'dot')}${c.name}</td><td>${gap}</td><td>${fmt(c.best)}${c === fastest ? '<span class="fl" title="Fastest lap of the race">FASTEST</span>' : ''}</td>${stopsCol ? `<td>${c.pit?.stops || 0}</td>` : ''}${arcade ? `<td>${c.hits || 0}</td>` : ''}</tr>`;   // IDENTITY
  }).join('');
}
// UI: the player's own result on top of the results card, and keyboard focus on the main action
let recordBefore = NaN;   // your stored best lap when the race started (to flag a new record)
function resultsSummary(order, winner) {
  const box = $('res-sum'), c = player; if (!box || !c) return;
  const pos = order.indexOf(c) + 1, solo = cars.length === 1;
  $('res-where').textContent = `${circuit.name} · ${totalLaps} lap${totalLaps > 1 ? 's' : ''}${solo ? ' · time trial' : ''}`;
  $('res-h').textContent = solo ? 'Time trial' : pos === 1 ? 'You win!' : 'Results';
  const gap = !c.finished ? 'Did not finish' : c === winner ? fmt(c.finishTime) : `+${(c.finishTime - winner.finishTime).toFixed(3)}`;
  const rec = isFinite(c.best) && (!(recordBefore > 0) || c.best < recordBefore - 1e-6);
  box.innerHTML = (solo ? '' : `<div class="pos"><span>Position</span><b>P${pos}</b></div><div><span>${c === winner ? 'Race time' : 'To the winner'}</span><b>${gap}</b></div>`) +
    `<div><span>Your best lap</span><b>${fmt(c.best)}</b>${rec ? '<span class="rec">NEW RECORD</span>' : ''}</div>`;
  const main = [$('champ-next'), $('again')].find((b) => b && !b.classList.contains('hidden'));
  setTimeout(() => { if (state === 'done' && !el.results.classList.contains('hidden')) main?.focus({ preventScroll: true }); }, 60);
}

// ---------- camera + HUD ----------
// DRIVING CAMERA (src/camrig.js): chase cam on springs (yaw lag, slides show the flank, range breathes with
// acceleration, looks into the corner), cockpit head moving with g, FOV with speed, a fine road buzz. Reduced motion
// (prefers-reduced-motion or the Camera shake menu at Reduced / Off) shrinks all of it and drops the buzz.
const camRig = new CamRig(), _eye = new THREE.Vector3();
let camInit = false;
function updateCamera(dt) {
  if (camMode === 'free' && freeCam) { camera.position.set(...freeCam.pos); camera.lookAt(...freeCam.at); camera.fov = freeCam.fov || 50; camera.updateProjectionMatrix(); return; }
  const c = player; if (!c) return;
  if (feelCameraOverride()) { feelCamera(c, 'chase', dt); camera.updateProjectionMatrix(); camInit = false; return; }   // FEEL: slow-mo crash cam
  const bikeUd = c.kind === 'bike' ? meshes[cars.indexOf(c)]?.userData : null;
  const truck = c.kind === 'truck';
  if (!camInit) camRig.reset();
  camInit = true;
  const calm = reducedMotion || feel.mode === 'calm' ? 0.35 : feel.mode === 'off' ? 0.5 : 1;
  let eye = null;
  if (camMode === 'cockpit' && truck) eye = truckEye(meshes[cars.indexOf(c)], _eye);
  else if (camMode === 'cockpit' && c.kind === 'stock') eye = stockEye(meshes[cars.indexOf(c)], _eye);   // STOCK: the driver's seat
  else if (camMode === 'cockpit' && bikeUd) eye = bikeUd.eyeValid ? bikeUd.eye : null;
  const rig = camRig.update(c, { mode: camMode === 'cockpit' && (!bikeUd || eye) ? 'cockpit' : 'chase', calm, eye, buzz: feel.mode !== 'off' });
  camera.position.set(rig.pos.x, rig.pos.y, rig.pos.z);
  camera.lookAt(rig.look.x, rig.look.y, rig.look.z);
  camera.fov = rig.fov;
  if (camMode === 'cockpit' && truck) {
    // TRUCK: from the driver's seat, rolling and pitching with the cab (its lagged attitude + impact kick, if any)
    const cab = meshes[cars.indexOf(c)].userData.cab, kick = c.kick || {};
    camera.rotateX(cab.p + (kick.pitch || 0));
    camera.rotateZ(-(cab.r + (kick.roll || 0)));
    if (kick.head) camera.rotateX(-kick.head);
  } else if (camMode === 'cockpit' && c.kind === 'stock') {
    // STOCK: from the driver's seat, pitching and rolling a little with the body on its springs
    const sp = meshes[cars.indexOf(c)].userData.sprung, kick = c.kick || {};
    camera.rotateX(sp.rotation.z * 0.8 + (kick.pitch || 0) * 0.5);
    camera.rotateZ(-(sp.rotation.x * 0.8 + (kick.roll || 0) * 0.5));
  } else if (camMode === 'cockpit' && bikeUd && eye) {
    camera.rotateZ(-(bikeUd.camLean || 0) * 0.7);
  } else if (rig.roll) camera.rotateZ(-rig.roll);
  feelCamera(c, camMode === 'cockpit' ? (bikeUd ? 'bikeCockpit' : 'cockpit') : 'chase', dt);   // FEEL: FOV punch + trauma shake (kerb/gravel floors)
  camera.updateProjectionMatrix();
}

const tItemBtn = $('t-item');
function updateHud() {
  if (el.wx) {
    const lbl = weather.rain > 0.12 ? weather.words.now : weather.label();
    el.wx.textContent = lbl === 'Dry' && !weather.plan ? '' : `${weather.precip !== 'rain' && lbl !== 'Dry' ? '≋' : lbl === 'Rain' ? '☂' : lbl === 'Dry' ? '☁' : '💧'} ${lbl}${weather.wet > 0.08 && weather.lineDry > 0.5 ? ': dry line' : ''}`;
    el.wx.className = lbl === 'Dry' ? '' : 'wet';
  }
  const c = player; if (!c) return;
  const order = [...cars].sort((a, b) => progress(b) - progress(a));
  el.pos.innerHTML = `${order.indexOf(c) + 1}<small>/${cars.length}</small>`;
  el.lap.innerHTML = `${Math.min(totalLaps, Math.max(1, c.laps + 1))}<small>/${totalLaps}</small>`;
  el.cur.textContent = state === 'race' && !c.finished && !(quali && c.laps < 0) ? fmt(raceT - c.lapStart) : fmt(NaN);   // QUALI: clock from the line
  el.last.textContent = fmt(c.lastLap);
  el.best.textContent = fmt(c.best);
  el.speed.textContent = Math.round(Math.abs(c.v) * 3.6);
  const g = gearAndRpm(c.v, c.kind);
  el.gear.textContent = c.v < -0.3 ? 'R' : g.gear;
  updateRevs(c, g);
  // the tower refreshes 5x a second, and at once when the order changes, so the big P and the tower never disagree
  const orderKey = order.indexOf(c);
  if (performance.now() > towerHudT || orderKey !== towerOrderKey) { towerHudT = performance.now() + 200; towerOrderKey = orderKey; updateTower(order); relHud(order); }
  splitHud();   // UI: sector / lap splits
  const it = arcade && c.item && Arcade.ITEMS[c.item];
  const itemHtml = arcade ? (it ? `<span class="ic">${it.icon}</span>${it.name}${c.itemCount > 1 ? ' ×' + c.itemCount : ''}<small>X / Shift to use</small>` : `<span class="ic">·</span>No item${c.laps < 1 ? '<small>drive through a drone</small>' : ''}`) : '';
  if (itemHtml !== el.item._h) { el.item._h = itemHtml; el.item.innerHTML = itemHtml; el.item.classList.toggle('none', !it); }   // UI: rebuilt only on change
  el.item.style.borderColor = it ? it.color : '';
  if (arcade && tItemBtn) {   // UI: on touch the ITEM button shows what you hold
    const h = it ? `<span class="ic">${it.icon}${c.itemCount > 1 ? `<small>×${c.itemCount}</small>` : ''}</span>` : 'ITEM';
    if (h !== tItemBtn._h) { tItemBtn._h = h; tItemBtn.innerHTML = h; tItemBtn.style.borderColor = it ? it.color : ''; tItemBtn.style.opacity = it ? '' : '.55'; }
  }
  el.item.classList.toggle('hidden', !arcade);
  el.hud.classList.toggle('arcade', !!arcade);   // touch Fire and Item buttons show only in Arcade
  const keysOff = state === 'race' && raceT > 15;   // UI: the key hint line fades once the race is under way
  if (keysOff !== el.hud.classList.contains('keys-off')) el.hud.classList.toggle('keys-off', keysOff);
  el.ammo.classList.toggle('hidden', !arcade);
  if (arcade) {
    const n = c.ammo ?? Arcade.GUN.ammo, max = Math.max(Arcade.GUN.ammo, n);   // ARCADE BOOST: cells top it up past 20
    const cold = state === 'race' && raceT < Arcade.GUN.safe;
    const cells = c.cells || 0, tier = c.slideTier || 0;
    const h = `<span class="bars">${'<i class="on"></i>'.repeat(Math.min(n, Arcade.GUN.ammo))}${'<i class="on x"></i>'.repeat(Math.max(0, n - Arcade.GUN.ammo))}${'<i></i>'.repeat(Math.max(0, max - n))}</span>` +
      `<b>${n}</b><span class="cells${cells >= CELL.max ? ' full' : ''}${tier ? ' t' + tier : ''}" title="${CELL.name}: ammo and top speed">${CELL.icon} ${cells}</span>` +
      `<small>${cold ? `guns live in ${Math.ceil(Arcade.GUN.safe - raceT)}` : n ? 'F / Ctrl to fire' : 'reloads next lap'}</small>`;
    if (h !== el.ammo._h) { el.ammo._h = h; el.ammo.innerHTML = h; }   // UI: rebuilt only on change
    el.ammo.classList.toggle('empty', n === 0);
  }
  const dmg = Math.round((c.damage || 0) * 100);
  el.damage.textContent = dmg ? `Damage ${dmg}%${(c.wingDamage || 0) >= 0.9 ? ' · no front wing' : ''}` : '';
  el.damage.classList.toggle('bad', dmg >= 40);
  uiTick(c, order);   // UI: places gained / lost, wrong way
  feelHud(c);   // FEEL: damage diagram
  tyreHud(c);   // TYRES: tyre marks on the same diagram
  pitHud(c);    // PITS: limiter, service panel, Box suggestion
  engine.update(g.rpm, (c.input?.throttle || (state === 'countdown' ? 0.3 : 0)), state === 'race' || state === 'countdown', c.kind);
  engine.updateFrom(c, undefined);   // AUDIO HOOK: virtual gearbox + per-class voice

  mapCtx.clearRect(0, 0, MAPW, MAPH);
  mapCtx.drawImage(mapBase, 0, 0);
  for (const o of cars) {
    mapCtx.beginPath();
    mapCtx.arc(mx(o.x), mz(o.z), o.player ? 5 : 3.5, 0, Math.PI * 2);
    mapCtx.fillStyle = '#' + o.livery.main.toString(16).padStart(6, '0');
    mapCtx.fill();
    if (o.player) { mapCtx.strokeStyle = '#fff'; mapCtx.lineWidth = 2; mapCtx.stroke(); }
  }
}

// ======================= PITS: pit stops for repairs (src/pits.js) =======================
// Every driver can box. You: steer into the pit entry road, or press B (touch: BOX) to arm a stop on the next
// pass; B again picks Full repair, Tyres only, then cancels. The lane has a limiter; the last metres into your
// box, the stop and pulling out are automatic (on touch the whole lane is). HUD: the limiter tag, the service
// panel with a countdown, a polite "Box this lap?" once per problem, and the time the stop cost.
const pitEl = $('pit'), boxBtn = $('t-box');
const pitUi = { html: null, adviceT: 0, advice: '', seen: new Set(), doneT: 0, done: '', lim: false, guns: new Map(), boxable: null, t: 0 };
const PLAN_LABEL = { auto: 'Repair what is needed', full: 'Full repair', tyres: 'Tyres only' };
function pitsReset(timeTrial) {
  pits.reset(cars, { totalLaps, enabled: !timeTrial });
  pitUi.seen.clear(); pitUi.adviceT = 0; pitUi.doneT = 0; pitUi.html = null; pitUi.lim = false; pitUi.guns.clear();
}
function pitEvent(e) {
  commentary.event(e);   // commentary hook: "X dives into the pits", "a 21-second stop for Y", "comes out in P7"
  const c = e.car;
  if (e.type === 'pit_out' && c?.player) {
    pitUi.done = `${stopSummary(c.pit?.lastSv, e.stop || 0)} · pit lane ${(e.secs || 0).toFixed(1)} s`; pitUi.doneT = 6;   // PITCREW: what was done
    pitUi.seen.clear();   // a new problem after the stop gets its own suggestion
  }
}
function pitSounds() {   // AUDIO: wheel guns and your limiter beep (through the master mute and one-shot budget)
  for (const c of cars) {
    const w = pits.gunWheel(c), was = pitUi.guns.get(c) ?? -1;
    if (w !== was) { pitUi.guns.set(c, w); if (w >= 0) sfx.pit?.('gun', c, player); }
  }
  const lim = !!player?.pit?.lim;
  if (lim && !pitUi.lim) sfx.pit?.('limiter', player, player);
  pitUi.lim = lim;
}
function pitHud(c) {
  if (!pitEl) return;
  pitSounds();
  // timers in race time (so ?ts= and pauses behave)
  const real = Math.max(0, raceT - pitUi.t); pitUi.t = raceT;
  let html = '';
  const st = pits.status(c);
  if (st && state === 'race' && !c.finished) {
    // a polite suggestion, once per problem
    const why = pitIssue(c, true);
    if (why && !pitUi.seen.has(why) && !st.phase && !st.want) { pitUi.seen.add(why); pitUi.advice = pitAdvice(c) || ''; pitUi.adviceT = 7; }
    if (pitUi.adviceT > 0) pitUi.adviceT -= real;
    if (pitUi.doneT > 0) pitUi.doneT -= real;
    const touch = document.body.classList.contains('touch');
    if (st.phase === 'service' || st.phase === 'release') {
      // PITCREW: each job with a progress bar (in 5% steps, so the panel is not rebuilt every frame), the stop's total
      const rows = (st.items || []).map((it) => `<li class="${it.done ? 'ok' : it.p > 0 ? 'on' : ''}"><span>${it.label}</span><span>${it.done ? '✓' : it.t.toFixed(1) + ' s'}</span>` +
        `<i style="width:${Math.round(it.p * 20) * 5}%"></i></li>`).join('');
      html = `<div class="ph">Pit stop <small>${PLAN_LABEL[st.plan] || ''} · ${st.total.toFixed(1)} s</small></div><div class="cd">${st.phase === 'service' ? st.left.toFixed(1) : 'GO'}</div><ul>${rows}</ul>` +
        (st.held ? '<div class="hold">Wait: car passing in the fast lane</div>' : '');
    } else if (st.phase === 'box' && st.queued) html = `<div class="lim">PIT LIMITER ${st.limit}</div><div class="sub">Box busy: waiting for your teammate</div>`;
    else if (st.lim) html = `<div class="lim">PIT LIMITER ${st.limit}</div>`;
    else if (st.phase) html = '<div class="sub">Pit lane</div>';
    else if (st.want) html = `<div class="arm">BOX THIS LAP</div><div class="sub">${PLAN_LABEL[st.plan]} · ${touch ? 'tap BOX to change' : 'B to change'}</div>`;
    else if (pitUi.doneT > 0) html = `<div class="sub">${pitUi.done}</div>`;
    else if (pitUi.adviceT > 0 && pitUi.advice) html = `<div class="ask">${pitUi.advice}</div><div class="sub">${touch ? 'Tap BOX' : 'Press B'} to come in</div>`;
  }
  if (html !== pitUi.html) {
    pitUi.html = html; pitEl.innerHTML = html;
    pitEl.className = !html ? 'hidden' : st?.phase === 'service' || st?.phase === 'release' ? 'svc' : '';
  }
  // touch: the BOX button only when it matters (a problem, armed, or coming up to the pit entry)
  const boxable = !!(st && state === 'race' && !c.finished && (!st.phase || st.phase === 'in') && (st.want || pitUi.adviceT > 0 || pitIssue(c, true) || st.toEntry < 900));
  if (boxable !== pitUi.boxable) { pitUi.boxable = boxable; el.hud.classList.toggle('boxable', boxable); }
  if (boxBtn) boxBtn.classList.toggle('armed', !!st?.want);
}
// ======================= end PITS =======================

// ======================= FEEL: impact feedback (src/feel.js) =======================
// Camera trauma shake, hit-stop, FOV punch, slow-mo crash cam, gamepad rumble, barrier responses and the HUD
// damage diagram. Hit-stop and slow-mo only change how much sim time runs per real frame (feel.simScale in
// frame()); the sim still steps at a fixed 120 Hz, so lap times, replays and ghosts are unchanged.
// Camera shake: menu "Camera shake" (Full / Reduced / Off), ?shake=0|calm|1; prefers-reduced-motion -> Reduced.
// ?slowmo=0 turns hit-stop and slow-mo off (time never changes); ?rumble=0 turns gamepad rumble off.
const feelStore = (() => { try { return localStorage; } catch { return null; } })();
const feel = new Feel({
  mode: feelMode(params, feelStore?.getItem('apex-line-shake')),
  slowmo: params.get('slowmo') !== '0', rumble: params.get('rumble') !== '0', padActive: gamepadActive,
});
const shakeSel = $('shake');
if (shakeSel) {
  shakeSel.value = feel.mode;
  shakeSel.addEventListener('change', () => { feel.setMode(shakeSel.value); try { feelStore?.setItem('apex-line-shake', shakeSel.value); } catch {} });
}
const _imp = {}, _fxo = { y: 0.3, band: 0, barrier: null, nx: 0, nz: 0, vt: 0 }, _spot = { x: 0, y: 0, z: 0 };
const crashLog = [];   // Big crashes this race { t, k (car index), x, z, sx, sy, sz } for the replay's crash cut
function feelReset() {
  feel.reset(); crashLog.length = 0; dmgDiag.key = ''; dmgDiag.lost = null;
  for (const c of cars) { c._feelParts = null; c._feelLost = null; c._feelDmg = 0; }
}
// Another car within 1 s ahead or behind the player (close racing: no hit-stop, no slow-mo while in control)
function closeRacing(c) {
  const v = Math.max(10, Math.abs(c.v || 0));
  for (const o of cars) if (o !== c && !o.finished && Math.abs(progress(o) - progress(c)) < v) return true;
  return false;
}
function feelImpact(c, im) {
  const info = readImpact(im, _imp);
  if (im.band == null) im.band = info.band;            // commentary reads the band off the same object
  const side = (c.lat || 0) >= 0 ? 1 : -1, k = c.idx | 0;
  if (info.x == null) { info.x = c.x; info.z = c.z; }
  if (info.kind === 'wall') {
    if (!info.barrier) info.barrier = world.feel?.barrierAt?.(k, side) || 'concrete';
    if (!info.nx && !info.nz) { info.nx = T.nx[k] * side; info.nz = T.nz[k] * side; }   // into the barrier
    if (!info.vt) info.vt = (c.v || 0) * (Math.cos(c.h) * -info.nz + Math.sin(c.h) * info.nx);
  } else if (!info.nx && !info.nz) {
    const dx = info.x - c.x, dz = info.z - c.z, d = Math.hypot(dx, dz) || 1;
    info.nx = dx / d; info.nz = dz / d;
  }
  _fxo.y = info.y; _fxo.kind = info.kind; _fxo.band = info.band; _fxo.barrier = info.barrier; _fxo.nx = info.nx; _fxo.nz = info.nz; _fxo.vt = info.vt;
  fx.impact(info.x, info.z, info.sev, c.livery.main, _fxo);
  // HUD diagram: which part took it
  if (c === player && info.band >= 2) {
    const ch = Math.cos(c.h), sh = Math.sin(c.h), dx = info.x - c.x, dz = info.z - c.z;
    const key = partKey(c.kind, info.part, dx * ch + dz * sh, -dx * sh + dz * ch);
    const P = c._feelParts || (c._feelParts = {});
    P[key] = Math.min(1, (P[key] || 0) + 0.15 + info.sev * 1.1);
  }
  if (state === 'replay') return;
  const isP = c === player;
  const dist = Math.hypot(camera.position.x - info.x, camera.position.z - info.z);
  const before = feel.crashCam.count;
  feel.onImpact(info, {
    player: isP, dist, close: isP && closeRacing(c), inControl: !(c.fallen > 0) && !c.crashType, replay: false,
    spectating: AUTO || !!player?.finished, target: c,
    camSpot: info.band >= 4 ? crashCamSpot(T, k, info.kind === 'wall' ? side : -side, feel.crashCam.count % 2, _spot) : null,
  });
  if (info.band >= 4 && crashLog.length < 64) {
    crashCamSpot(T, k, info.kind === 'wall' ? side : -side, crashLog.length % 2, _spot);
    crashLog.push({ t: raceT, k: cars.indexOf(c), sx: _spot.x, sy: _spot.y, sz: _spot.z, vn: info.vn });
  }
  if (feel.crashCam.count !== before && isP) flash(c.kind === 'bike' ? 'Crash!' : 'Big hit!', 1);
}
// Parts off: the physics contract's c.partsLost map, else the legacy front-wing flag. Car wings and wheels fly off
// through carMesh's setPartLostHook (real pose); other parts (endplates, sidepods, fairings, panels) spawn here.
function feelParts(c) {
  const lost = c.partsLost;
  if (lost && typeof lost === 'object') {
    const seen = c._feelLost || (c._feelLost = new Set()), P = c === player ? (c._feelParts || (c._feelParts = {})) : null;
    const names = Array.isArray(lost) ? lost : null;
    if (names) { for (const n of names) feelPartOff(c, seen, P, typeof n === 'string' ? n : n?.name || 'frontWing'); }
    else for (const n in lost) if (lost[n]) feelPartOff(c, seen, P, n);
    if (seen.size) for (const n of seen) if (names ? !names.includes(n) : !lost[n]) {   // repaired (fixParts / lap repair)
      seen.delete(n);
      if (P) delete P['lost:' + partKey(c.kind, n, 0, 0)];
    }
  }
  if (c.wingDamage >= 0.9 && !c.wingGone) {
    c.wingGone = true;
    if (!lost && !c._partSeen?.has('frontWing')) fx.partLost(c, 'frontWing', null);
    if (c.player) flash('Front wing gone: expect understeer', 2.5);
  }
}
// a part newly broken: debris (unless the mesh agent already detached the real one), and the diagram outline
function feelPartOff(c, seen, P, name) {
  if (seen.has(name)) return;
  seen.add(name);
  // car wings and wheels come from the mesh's own part-lost hook (with the real pose); the rest spawn here
  if (!(c.kind === 'car' && MESH_PARTS.includes(name)) && !c._partSeen?.has(name) && name !== 'fork') fx.partLost(c, name, null);   // DAMAGE: a bent fork stays on
  if (P && !/endplate/i.test(name)) P['lost:' + partKey(c.kind, name, 0, 0)] = 1;
}
const _partM = new THREE.Matrix4();
function onPartLost(car, part, worldMatrix) {
  if (!car || !fx) return;
  (car._partSeen || (car._partSeen = new Set())).add(String(part));
  fx.partLost(car, part, worldMatrix ? _partM.copy(worldMatrix) : null);   // the hook's matrix is reused: copy it
}
setPartLostHook(onPartLost);
// Camera: crash cam override, FOV punch, trauma shake (after the gameplay camera is placed)
function feelCameraOverride() {
  const cc = feel.crashCam;
  if (!cc.active || !cc.target) return false;
  const t = cc.target;
  cc.look.x += (t.x - cc.look.x) * 0.25; cc.look.z += (t.z - cc.look.z) * 0.25;
  camera.position.set(cc.pos.x, cc.pos.y, cc.pos.z);
  camera.lookAt(cc.look.x, 0.8, cc.look.z);
  const d = Math.hypot(cc.pos.x - t.x, cc.pos.z - t.z);
  camera.fov = THREE.MathUtils.clamp(2 * Math.atan(7 / Math.max(1, d)) * 180 / Math.PI, 18, 50);
  return true;
}
function feelCamera(c, view, dt) {
  camera.fov = feel.fov(camera.fov);
  feel.surface(!!c.kerb, !!c.inGravel, Math.abs(c.v || 0), dt, c.onGrass ? 1 : c.edge || 0);   // DRIVING: grass / two wheels off shake a little
  feel.applyCamera(camera, view);
}
// Replay: cut to the crash spot for ~1 s when the replay passes a Big crash (no time change; controls untouched)
function feelReplayCam() {
  if (!replay || !replay.playing || reducedMotion || feel.mode !== 'full' || !crashLog.length || !proxies) return;
  for (const e of crashLog) {
    const dt = replay.t - e.t;
    if (dt < -0.15 || dt > 1.1) continue;
    const p = proxies[e.k]; if (!p) continue;
    camera.position.set(e.sx, e.sy, e.sz);
    camera.lookAt(p.x, 0.8, p.z);
    camera.fov = THREE.MathUtils.clamp(2 * Math.atan(7 / Math.max(1, Math.hypot(e.sx - p.x, e.sz - p.z))) * 180 / Math.PI, 18, 50);
    camera.updateProjectionMatrix();
    if (rp.cam) rp.cam.textContent = 'Crash cam';
    return;
  }
}
// HUD damage diagram: the player's vehicle from above, parts tinted by damage, lost parts outlined
const dmgDiag = { box: $('dmgmap'), kind: '', key: '', lost: null, t: 0, els: null, tyEls: null, flEls: null, tyT: 0, tyKey: '', tyHurt: false };   // TYRES: ty* fields
function feelHud(c) {
  if (!dmgDiag.box) return;
  if (performance.now() < dmgDiag.t) return;
  dmgDiag.t = performance.now() + 120;
  const kind = DIAGRAM_PARTS[c.kind] ? c.kind : 'car';
  if (kind !== dmgDiag.kind) {
    dmgDiag.kind = kind; dmgDiag.key = '';
    dmgDiag.box.innerHTML = withTyres(diagramSvg(kind), kind);   // TYRES: tyre outlines + flat-spot bars on top
    dmgDiag.els = [...dmgDiag.box.querySelectorAll('[data-p]')];
    dmgDiag.tyEls = [...dmgDiag.box.querySelectorAll('[data-t]')]; dmgDiag.flEls = [...dmgDiag.box.querySelectorAll('[data-f]')]; dmgDiag.tyKey = '';
  }
  // repairs (Arcade lap fix) scale the diagram down with the overall damage
  const P = c._feelParts || (c._feelParts = {});
  const d = c.damage || 0;
  if (d < (c._feelDmg || 0) - 1e-6) { const f = (c._feelDmg || 0) > 0 ? d / c._feelDmg : 0; for (const k in P) if (!k.startsWith('lost:')) P[k] *= f; if (!(c.wingDamage >= 0.9)) delete P['lost:nose']; }
  c._feelDmg = d;
  let key = '', worst = 0;
  for (const el of dmgDiag.els) {
    const p = el.dataset.p;
    let lvl = Math.max(P[p] || 0, partLevel(c, p));
    if (p === 'nose') lvl = Math.max(lvl, c.wingDamage || 0);
    if (p === 'floor' || p === 'body' || p === 'cab') lvl = Math.max(lvl, d * 0.8);
    const lost = !!P['lost:' + p] || (p === 'nose' && (c.wingDamage || 0) >= 0.9) || partIsLost(c, p);
    const st = partStyle(lvl, lost);
    key += st[0];
    worst = Math.max(worst, lost ? 1 : lvl);
    if (el.getAttribute('class') !== st) el.setAttribute('class', st);
  }
  if (key !== dmgDiag.key) { dmgDiag.key = key; dmgDiag.box.classList.toggle('hurt', worst >= 0.12 || dmgDiag.tyHurt); }
}
// physics-side part health if WP-A provides it: c.partDamage[name] (0..1) or c.parts[name].health (1 = fine)
function partLevel(c, p) {
  const pd = c.partDamage; if (pd && pd[p] != null) return +pd[p] || 0;
  const pp = c.parts?.[p]; if (pp && pp.health != null) return 1 - pp.health;
  return 0;
}
function partIsLost(c, p) { const pp = c.parts?.[p]; return !!(pp && (pp.lost || pp.detached)); }
// ======================= end FEEL =======================

// ======================= TYRES (src/tyres.js) =======================
// Physics wears, flat-spots and punctures every vehicle's tyres. Here: the player's captions ("Lock-up! Flat spot
// front-left", debounced; "Puncture! Rear-right"), the booth for anyone's puncture, the puncture sound (sfx: muted
// unless M, one-shot budget), lock-up puffs, shredded rubber and rim sparks (every car), and the HUD tyre marks.
let tyreCapT = -99;
function tyreEvents(c, dt) {
  const ty = c.tyres;
  if (!ty) return;
  if (ty.evFlat >= 0) {
    if (c === player && raceT - tyreCapT > 4) { tyreCapT = raceT; flash(`Lock-up! Flat spot ${wheelLabel(c.kind, ty.evFlat).toLowerCase()}`, 1.4); }
    ty.evFlat = -1;
  }
  if (ty.evPunct >= 0) {
    const w = ty.evPunct; ty.evPunct = -1;
    if (c === player) { flash(`Puncture! ${wheelLabel(c.kind, w)}`, 2.6); tyreCapT = raceT; }
    commentary.event({ type: 'puncture', target: c, wheel: wheelLabel(c.kind, w).toLowerCase() });
    sfx.puncture?.(c, player);
  }
  if (c === player) sfx.tyreFlap?.(c, dt);
  if (!(c.fallen > 0)) emitTyreFx(fx, c, quality().level === 'low');
}
function tyreHud(c) {
  if (!dmgDiag.tyEls || performance.now() < dmgDiag.tyT) return;
  dmgDiag.tyT = performance.now() + 120;
  const ty = c.tyres; if (!ty) return;
  let key = '', hurt = false;
  for (let k = 0; k < dmgDiag.tyEls.length; k++) {
    const el = dmgDiag.tyEls[k], w = +el.dataset.t, cls = tyreClass(ty, w), fl = ty.flat[w] > 0.12 && !ty.punct[w] ? 'on' : '';
    key += cls + fl;
    if (cls !== 'tw0' || fl) hurt = true;
    if (el.getAttribute('class') !== cls) el.setAttribute('class', cls);
    const f = dmgDiag.flEls[k];
    if (f && f.getAttribute('class') !== fl) f.setAttribute('class', fl);
  }
  dmgDiag.tyHurt = hurt;
  if (key !== dmgDiag.tyKey) { dmgDiag.tyKey = key; if (hurt) dmgDiag.box.classList.add('hurt'); }
}
// ======================= end TYRES =======================

// ======================= HUD: position tower, revs (any grid size) =======================
// Interval timing: the track is cut into SPLITS pieces a lap; a car's gap is how long after the first car
// it reached its latest piece. Works for any number of cars.
const SPLITS = 48;
const splitFirst = new Map();
let towerHudT = 0, towerOrderKey = -1;
function hudReset() { splitFirst.clear(); towerHudT = 0; towerHtml = ''; lapTiming = new LapTiming(T.L); splitUi.until = 0; splitUi.el?.classList.add('hidden'); relUi.key = ''; }
function hudSplit(c) {
  if (state !== 'race' && state !== 'done') return;
  if (c === player && lapTiming && !c.finished) lapTiming.update(c.s, raceT);   // UI: sector lines
  const k = c.laps * SPLITS + Math.floor((c.s / T.L) * SPLITS);
  if (k === c._splitK) return;
  c._splitK = k;
  if (!splitFirst.has(k)) splitFirst.set(k, raceT);
  c._gap = raceT - splitFirst.get(k);
}
// Live gap to the leader, read at the same instant for every car: how long ago the first car was where this car
// is now (the split times interpolated within the split). First-arrival times only grow with distance, so a car
// further back always shows a bigger gap: the tower reads in order. (The old gap froze at each car's last split
// line, so cars measured at different moments could show +2.3 above +2.2.)
function liveGap(c) {
  const g = gapToLeader(splitFirst, c.laps, c.s, T.L, SPLITS, raceT);
  return g == null ? (c.laps < 0 ? null : c._gap ?? null) : g;
}
const towerEl = $('tower'), revEls = [...document.querySelectorAll('#revs i')], revBox = $('revs'), mapBox = $('bl');
const shortName = (c) => (c.player ? 'You' : c.name.split(' ').pop());
let towerHtml = '';
function updateTower(order) {
  if (el.hud.classList.contains('hidden')) return;
  const N = order.length, me = order.indexOf(player);
  const tw = towerEl.getBoundingClientRect(), mr = mapBox.getBoundingClientRect();
  let bottom = mr.width && mr.left < tw.right ? mr.top - 10 : innerHeight - 10;
  if (document.body.classList.contains('touch')) bottom = Math.min(bottom, innerHeight - 240);   // clear of the steering stick
  const rowH = innerHeight <= 520 ? 17 : 22;
  const fit = Math.max(5, Math.floor((bottom - tw.top - 8) / rowH));
  let show = order.map((_, k) => k);
  if (N > fit) {
    // the leaders, then you and the cars either side of you
    const keep = new Set();
    for (let k = 0; k < Math.max(1, fit - 4); k++) keep.add(k);
    for (const d of [-1, 0, 1]) if (me + d >= 0 && me + d < N) keep.add(me + d);
    show = [...keep].sort((a, b) => a - b);
  }
  const lead = order[0];
  // gaps for everyone at this instant, never smaller than the car ahead's (a car that has just been passed keeps
  // a true order even before the next split)
  const gaps = []; let gMax = 0;
  for (let k = 0; k < N; k++) { const gg = k === 0 ? 0 : liveGap(order[k]); gaps.push(gg == null ? null : (gMax = Math.max(gMax, gg))); }
  let html = '', prev = -1;
  for (const k of show) {
    if (k !== prev + 1) html += '<li class="gap" aria-hidden="true"></li>';
    prev = k;
    const c = order[k];
    let g;
    if (c.finished) g = k === 0 ? 'Winner' : lead.finished ? `+${(c.finishTime - lead.finishTime).toFixed(3)}` : 'Finished';
    else if (k === 0) g = state === 'race' || state === 'done' ? 'Leader' : '';
    else {
      const down = Math.floor((progress(lead) - progress(c)) / T.L);
      g = down >= 1 && !lead.finished ? `+${down} lap${down > 1 ? 's' : ''}` : gaps[k] != null && state !== 'countdown' && c.laps >= 0 ? `+${gaps[k].toFixed(1)}` : '';   // UI: no gap until over the line (grid order)
    }
    html += `<li class="${c.player ? 'me' : ''}${k === 0 ? ' lead' : ''}${c.finished ? ' fin' : ''}"><span class="p">${k + 1}</span>${chipHtml(c.livery)}<span class="n">${shortName(c)}</span><span class="g">${g}</span></li>`;   // IDENTITY
  }
  if (html !== towerHtml) { towerHtml = html; towerEl.innerHTML = html; }   // rebuild only when order or gaps change
}
// Sector / lap splits: a small banner under the timing box for a few seconds at each sector line
let lapTiming = null;
const splitUi = { el: $('split'), until: 0 };
const fmtSplit = (t) => (t < 60 ? t.toFixed(3) : fmt(t));
function splitHud() {
  if (!lapTiming || !splitUi.el) return;
  const evs = lapTiming.take();
  const now = performance.now();
  if (evs.length) {
    const e = evs.find((x) => x.type === 'lap') || evs[evs.length - 1];   // the lap beats its own last sector
    const pb = e.grade === 'pb', lap = e.type === 'lap';
    const tag = lap ? `Lap ${Math.max(1, player.laps)}` : `S${e.sector + 1}`;
    const d = isFinite(e.delta) ? signed(e.delta, lap ? 3 : 2) : pb ? 'PB' : '';
    splitUi.el.className = `${e.grade}${lap ? ' lap' : ''}`;
    splitUi.el.innerHTML = `<b>${tag}${pb && d !== 'PB' ? ' · PB' : ''}</b><span class="t">${fmtSplit(e.time)}</span><span class="d">${d}</span>`;
    splitUi.el.setAttribute('aria-label', `${tag} ${fmtSplit(e.time)}${pb ? ', personal best' : ''}${d && d !== 'PB' ? `, ${d} to your best lap` : ''}`);
    splitUi.until = now + (lap ? 5000 : 3200);
  } else if (splitUi.until && now > splitUi.until) { splitUi.until = 0; splitUi.el.classList.add('hidden'); }
}
// Gaps to the cars directly ahead and behind (interval timing from hudSplit)
const relUi = { box: $('rel'), a: $('rel-a'), b: $('rel-b'), key: '' };
function relHud(order) {
  if (!relUi.box) return;
  const live = (state === 'race' || state === 'done') && player && !player.finished && player.laps >= 0 && order.length > 1 && raceT > 2;
  const nb = live ? neighbours(order, player, (c) => { const g = c === order[0] ? 0 : liveGap(c); return g == null ? NaN : g; }) : null;
  const row = (r, x) => {
    if (!x) return 'h';
    const lapped = Math.abs(progress(x.car) - progress(player)) > T.L;
    const g = lapped ? 'lap' : isFinite(x.gap) ? x.gap.toFixed(1) : '';
    return `${x.car.name}|${g}|${!lapped && x.gap < 1 ? 1 : 0}`;
  };
  const key = nb ? row('a', nb.ahead) + '/' + row('b', nb.behind) : '';
  if (key === relUi.key) return;
  relUi.key = key;
  relUi.box.classList.toggle('hidden', !nb);
  if (!nb) return;
  for (const [elr, x] of [[relUi.a, nb.ahead], [relUi.b, nb.behind]]) {
    elr.classList.toggle('hidden', !x);
    if (!x) continue;
    const lapped = Math.abs(progress(x.car) - progress(player)) > T.L;
    elr.classList.toggle('close', !lapped && x.gap < 1);
    paintChip(elr.querySelector('.c'), x.car.livery);   // IDENTITY
    elr.querySelector('.n').textContent = shortName(x.car);
    elr.querySelector('.g').textContent = lapped ? '1 lap' : isFinite(x.gap) ? x.gap.toFixed(1) : '';
  }
}
function updateRevs(c, g) {
  const f = Math.max(0, Math.min(1, (g.rpm - 4500) / 7500));
  const lit = Math.round(f * revEls.length);
  revEls.forEach((e, k) => e.classList.toggle('on', k < lit));
  revBox.classList.toggle('shift', f > 0.93 && g.gear < 8 && c.v > 1);
}

// ======================= MENU: circuit preview, picker cards =======================
const cmap = $('c-map'), cctx = cmap.getContext('2d');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let menuBase = null, menuDot = 0, menuXf = null;
function circuitStats() {
  // corners: runs of real curvature; longest straight: longest run with almost none
  const n = T.n; let corners = 0, inC = false, run = 0, best = 0;
  let k0 = 0; while (k0 < n && Math.abs(T.curvS[k0]) > 0.0016) k0++;
  for (let j = 0; j < n; j++) {
    const i = (k0 + j) % n, a = Math.abs(T.curvS[i]);
    if (a > 0.0065 && !inC) { corners++; inC = true; } else if (a < 0.003) inC = false;
    if (a < 0.0016) { run += T.ds; best = Math.max(best, run); } else run = 0;
  }
  return { corners, straight: best };
}
function drawMenuPreview() {
  if (!T || !circuit) return;
  $('c-name').textContent = circuit.name;
  $('c-region').textContent = circuit.region;
  $('c-len').textContent = `${(T.L / 1000).toFixed(2)} km`;
  const st = circuitStats();
  $('c-turns').textContent = st.corners;
  $('c-str').textContent = `${Math.round(st.straight)} m`;
  document.querySelectorAll('#c-thumbs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === circuit.id)));
  menuBase = null;            // redrawn at the right size on the next menu frame
}
function buildMenuBase() {
  const r = cmap.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  if (r.width < 20 || r.height < 20) return false;
  cmap.width = Math.round(r.width * dpr); cmap.height = Math.round(r.height * dpr);
  const W = cmap.width, H = cmap.height, pad = 26 * dpr;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < T.n; i++) { minX = Math.min(minX, T.px[i]); maxX = Math.max(maxX, T.px[i]); minZ = Math.min(minZ, T.pz[i]); maxZ = Math.max(maxZ, T.pz[i]); }
  const sc = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxZ - minZ));
  const ox = W - pad - (maxX - minX) * sc, oz = pad + ((H - pad * 2) - (maxZ - minZ) * sc) / 2;   // right-aligned
  menuXf = { X: (x) => ox + (x - minX) * sc, Z: (z) => oz + (z - minZ) * sc, dpr };
  const { X, Z } = menuXf;
  const base = document.createElement('canvas'); base.width = W; base.height = H;
  const c = base.getContext('2d');
  c.lineJoin = c.lineCap = 'round';
  const path = () => { c.beginPath(); for (let i = 0; i <= T.n; i++) { const k = i % T.n; i ? c.lineTo(X(T.px[k]), Z(T.pz[k])) : c.moveTo(X(T.px[k]), Z(T.pz[k])); } };
  path(); c.strokeStyle = 'rgba(8,12,18,.75)'; c.lineWidth = 16 * dpr; c.stroke();
  path(); c.strokeStyle = 'rgba(238,241,244,.16)'; c.lineWidth = 9 * dpr; c.stroke();
  // centre line coloured by the speed the computer drivers aim for: chalk where it's flat out, amber where you brake
  c.lineWidth = 3 * dpr;
  for (let i = 0; i < T.n; i++) {
    const j = (i + 1) % T.n, f = Math.max(0, Math.min(1, (T.vmax[i] - 22) / 50));
    c.strokeStyle = `rgb(${Math.round(255 - 17 * f)},${Math.round(178 + 63 * f)},${Math.round(31 + 213 * f)})`;
    c.beginPath(); c.moveTo(X(T.px[i]), Z(T.pz[i])); c.lineTo(X(T.px[j]), Z(T.pz[j])); c.stroke();
  }
  // corner numbers, outside each bend, in race order
  c.font = `600 ${12 * dpr}px "DIN Alternate", Bahnschrift, Arial, sans-serif`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  let n = 0, inC = false, peak = -1;
  let k0 = 0; while (k0 < T.n && Math.abs(T.curvS[k0]) > 0.0016) k0++;
  const label = (i) => {
    n++; const side = -Math.sign(T.curvS[i]) * 20 * dpr / sc;
    c.fillStyle = 'rgba(238,241,244,.62)';
    c.fillText(String(n), X(T.px[i] + T.nx[i] * side), Z(T.pz[i] + T.nz[i] * side));
  };
  for (let jj = 0; jj < T.n; jj++) {
    const i = (k0 + jj) % T.n, a = Math.abs(T.curvS[i]);
    if (a > 0.0065) { if (!inC) { inC = true; peak = i; } else if (a > Math.abs(T.curvS[peak])) peak = i; }
    else if (a < 0.003 && inC) { inC = false; label(peak); }
  }
  if (inC) label(peak);
  // start/finish: a chalk bar across the track and a chevron for the direction
  const x0 = X(T.px[0]), z0 = Z(T.pz[0]), nx = T.nx[0], nz = T.nz[0], tx = T.tx[0], tz = T.tz[0];
  c.strokeStyle = '#eef1f4'; c.lineWidth = 4 * dpr; c.lineCap = 'butt';
  c.beginPath(); c.moveTo(x0 - nx * 11 * dpr, z0 - nz * 11 * dpr); c.lineTo(x0 + nx * 11 * dpr, z0 + nz * 11 * dpr); c.stroke();
  c.fillStyle = '#eef1f4'; c.beginPath();
  const ax = x0 + tx * 26 * dpr, az = z0 + tz * 26 * dpr;
  c.moveTo(ax + tx * 9 * dpr, az + tz * 9 * dpr); c.lineTo(ax - nx * 6 * dpr, az - nz * 6 * dpr); c.lineTo(ax + nx * 6 * dpr, az + nz * 6 * dpr); c.fill();
  menuBase = base;
  return true;
}
function menuPreviewTick(dt) {
  if (el.menu.classList.contains('hidden')) return;
  if (!menuBase && !buildMenuBase()) return;
  const { X, Z, dpr } = menuXf;
  cctx.clearRect(0, 0, cmap.width, cmap.height);
  cctx.drawImage(menuBase, 0, 0);
  // a marker laps the circuit at 4x the computer's target speed, so the slow corners show
  if (!reducedMotion) menuDot = (menuDot + T.vmax[Math.floor(menuDot / T.ds) % T.n] * dt * 4) % T.L;
  for (let k = 6; k >= 0; k--) {
    const s = ((menuDot - k * 9) % T.L + T.L) % T.L, i = Math.floor(s / T.ds) % T.n;
    cctx.fillStyle = k ? `rgba(255,178,31,${(0.5 * (7 - k) / 7).toFixed(3)})` : '#ffb21f';
    cctx.beginPath(); cctx.arc(X(T.px[i]), Z(T.pz[i]), (k ? 3.5 : 6) * dpr, 0, Math.PI * 2); cctx.fill();
  }
}
addEventListener('resize', () => { menuBase = null; });
let stepCircuit = null;
function setupMenuCards() {
  const sync = () => document.querySelectorAll('[data-for]').forEach((g) => {
    const sel = $(g.dataset.for);
    g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === sel.value)));
  });
  document.querySelectorAll('[data-for] button').forEach((b) => b.addEventListener('click', () => {
    const sel = $(b.parentElement.dataset.for);
    if (sel.value !== b.dataset.v) { sel.value = b.dataset.v; sel.dispatchEvent(new Event('change')); }
    sync();
  }));
  document.querySelectorAll('[data-for]').forEach((g) => $(g.dataset.for).addEventListener('change', sync));
  sync();
  // circuit thumbnails from the layout control points
  const thumbs = $('c-thumbs');
  const thumb = (c) => {
    const pts = c.layout; let a = Infinity, b = -Infinity, d = Infinity, e = -Infinity;
    for (const [x, z] of pts) { a = Math.min(a, x); b = Math.max(b, x); d = Math.min(d, z); e = Math.max(e, z); }
    const path = pts.map(([x, z], k) => `${k ? 'L' : 'M'}${(x - a).toFixed(0)} ${(z - d).toFixed(0)}`).join('') + 'Z';
    const p = Math.max(b - a, e - d) * 0.08;
    return `<button type="button" data-v="${c.id}" title="${c.name}" aria-label="${c.name}, ${c.region}"><svg viewBox="${(-p).toFixed(0)} ${(-p).toFixed(0)} ${(b - a + 2 * p).toFixed(0)} ${(e - d + 2 * p).toFixed(0)}"><path d="${path}"/></svg></button>`;
  };
  // grouped: Earth, then Space (circuits.js circuitGroup)
  const groups = [...new Set(CIRCUITS.map(circuitGroup))];
  thumbs.innerHTML = groups.map((g) => `<div class="c-grp" data-g="${g}" role="group" aria-label="${g} circuits"><span class="c-grp-lbl">${g}</span>${CIRCUITS.filter((c) => circuitGroup(c) === g).map(thumb).join('')}</div>`).join('');
  const pick = (id) => { if (state !== 'menu' || id === el.circuitSel.value) return; el.circuitSel.value = id; el.circuitSel.dispatchEvent(new Event('change')); };
  thumbs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pick(b.dataset.v); });
  const step = (d) => { const i = CIRCUITS.findIndex((c) => c.id === el.circuitSel.value); pick(CIRCUITS[(i + d + CIRCUITS.length) % CIRCUITS.length].id); };
  stepCircuit = step;   // UI: ← → in the menu
  $('c-prev').addEventListener('click', () => step(-1));
  $('c-next').addEventListener('click', () => step(1));
  return sync;
}
const syncMenuCards = setupMenuCards();

// ======================= REPLAY + PODIUM =======================
let replayRec = null, replay = null, proxies = null;
let podium = null, podiumT = 0, podiumOrder = [], podiumProxies = [], podiumSeated = [];
let replayFollow = 'leader', rpUiT = 0, replayFocus = null;
const rp = {
  ui: $('replay-ui'), play: $('rp-play'), track: $('rp-track'), fill: $('rp-fill'), time: $('rp-time'), speed: $('rp-speed'),
  follow: $('rp-follow'), end: $('rp-end'), exit: $('rp-exit'), cam: $('rp-cam'), who: $('rp-who'), cap: $('podium-cap'), watch: $('watch-replay'),
};
const fmtClock = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60); return `${m}:${String(Math.floor(t - m * 60)).padStart(2, '0')}`; };
function replayReset() {
  if (!replayRec || replayRec.n !== cars.length) replayRec = new ReplayRecorder(cars.length); else replayRec.clear();
  replayStop(true);
  podiumStop();
}
// meshes the podium or replay is posing this frame (the race loop leaves them alone)
const posedElsewhere = (c) => state === 'replay' || (podium && podiumOrder.includes(c));
function podiumStart(order) {
  podiumStop();
  el.results.classList.remove('hidden');
  el.results.classList.add('podium');
  el.hud.classList.add('hidden');
  el.msg.textContent = '';
  rp.watch.disabled = !replayRec || replayRec.count < 30;
  if (!world.podium) return;
  podiumOrder = order.slice(0, Math.min(3, order.length));
  podium = createPodium(scene, world.podium, {
    colors: podiumOrder.map((c) => c.livery.main),
    count: { low: 160, medium: 380, high: 650 }[quality().level] || 380,
    drivers: podiumOrder.map((c) => ({ livery: c.livery, player: !!c.player, name: c.name, kind: c.kind })),
    calm: reducedMotion,
  });
  // the drivers have climbed out (podium.js stands them beside their cars): hide the seated ones
  podiumSeated = podiumOrder.map((c) => { const d = meshes[cars.indexOf(c)]?.userData || {}; return d.rider || d.driver || d.helmet?.parent || null; }).filter(Boolean);
  const poses = podium.poses(podiumOrder.length);
  podiumProxies = makeProxies(podiumOrder).map((p, k) => Object.assign(p, poses[k], { laps: podiumOrder[k].laps, damage: podiumOrder[k].damage || 0, t: 0 }));
  podiumT = 0;
  const who = (c) => (c.player ? 'You' : c.name);
  rp.cap.innerHTML = `<div class="what">${podiumOrder[0].player ? 'You won' : 'Winner'} at ${circuit.name}</div><div class="who">${who(podiumOrder[0])}</div>` +
    `<ol>${podiumOrder.map((c, k) => `<li><b>${k + 1}</b>${who(c)}</li>`).join('')}</ol>`;
  rp.cap.classList.remove('hidden');
}
function podiumStop() {
  if (podium) { podium.dispose(); podium = null; }
  for (const o of podiumSeated) o.visible = true;
  podiumOrder = []; podiumProxies = []; podiumSeated = [];
  camera.clearViewOffset();
  rp.cap.classList.add('hidden');
  el.results.classList.remove('podium');
}
function podiumFrame(real) {
  podiumOrder.forEach((c, k) => { podiumProxies[k].t += real; c.updMesh(meshes[cars.indexOf(c)], podiumProxies[k]); poseVehicle(meshes[cars.indexOf(c)], c.kind, null); });   // PITCREW: off the jacks
  for (const o of podiumSeated) o.visible = false;   // (a bike's update shows its rider again)
  podium.update(reducedMotion ? 0 : real, real);   // reduced motion: the confetti hangs still; the drivers celebrate calmly
  podiumT += real;
  podium.camera(camera, podiumT, reducedMotion);
  // push the podium into the left part of the screen, clear of the results card
  if (innerWidth > 700) camera.setViewOffset(innerWidth, innerHeight, innerWidth * (innerWidth < 1000 ? 0.3 : 0.2), 0, innerWidth, innerHeight);
  else camera.clearViewOffset();
}
function replayStart() {
  resultsClose();   // RESULTS: the replay stops the race behind the podium, so classify the field now
  if (!replayRec || replayRec.count < 30) return;
  proxies = makeProxies(cars);
  replay = new ReplayPlayer(replayRec, T, cars);
  replay.follow = replayFollow;
  if (reducedMotion) { replay.calm = true; replay.playing = false; }   // no fast cuts; you press Play
  state = 'replay'; cmtUI.stop();
  podium?.setVisible(false);
  camera.clearViewOffset();
  el.results.classList.add('hidden'); rp.cap.classList.add('hidden'); el.hud.classList.add('hidden');
  rp.ui.classList.remove('hidden');
  rpUiT = 0;
  rpSync();
}
function replayStop(silent) {
  if (!replay) return;
  replay = null; proxies = null; replayFocus = null;
  rp.ui.classList.add('hidden');
  if (silent) return;
  state = 'done';
  if (podium) { podium.setVisible(true); rp.cap.classList.remove('hidden'); }
  el.results.classList.remove('hidden');
  takePressed();   // the Enter/Escape that closed the replay must not also start a race
  rp.watch.focus();
}
function rpSync() {
  if (!replay) return;
  rp.play.textContent = replay.playing ? 'Pause' : replay.done ? 'Watch again' : 'Play';
  rp.speed.textContent = replay.speed === 0.5 ? '½×' : `${replay.speed}×`;
  rp.follow.textContent = replay.follow === 'leader' ? 'Follow leader' : 'Follow you';
}
function replayFrame(real) {
  replay.step(real);
  replay.apply(proxies);
  cars.forEach((c, k) => { c.updMesh(meshes[k], proxies[k]); if (pits.active) poseVehicle(meshes[k], c.kind, pits.vehiclePose(proxies[k])); });   // PITCREW
  const info = replay.camera(camera, proxies, meshes, real);
  replayFocus = info.target;
  feelReplayCam();   // FEEL: cut to the crash spot as the replay passes a Big crash
  if (replay.playing) for (const p of proxies) emitTyreFx(fx, p, quality().level === 'low');   // TYRES: puffs, rubber, rim sparks
  rpUiT -= real;
  if (rpUiT <= 0) {
    rpUiT = 0.1;
    const span = Math.max(0.001, replay.t1 - replay.t0), f = (replay.t - replay.t0) / span;
    rp.fill.style.width = `${(f * 100).toFixed(1)}%`;
    rp.track.setAttribute('aria-valuenow', Math.round(f * 100));
    rp.time.textContent = `${fmtClock(replay.t - replay.t0)} / ${fmtClock(span)}`;
    rp.cam.textContent = info.name;
    const c = info.target;
    rp.who.innerHTML = `${chipHtml(c.livery, 'dot')}${c.player ? 'You' : c.name}`;   // IDENTITY
    rpSync();
  }
}
rp.watch.addEventListener('click', replayStart);
rp.exit.addEventListener('click', () => replayStop(false));
let rpToggleT = 0;
function rpToggle() {
  if (!replay || performance.now() - rpToggleT < 150) return;   // Space on a focused Play button: key handler + native click
  rpToggleT = performance.now();
  if (replay.done) { replay.seek(replay.t0); replay.playing = true; } else replay.playing = !replay.playing;
  rpSync();
}
rp.play.addEventListener('click', rpToggle);
rp.speed.addEventListener('click', () => { if (!replay) return; replay.speed = replay.speed === 1 ? 2 : replay.speed === 2 ? 0.5 : 1; rpSync(); });
rp.follow.addEventListener('click', () => { if (!replay) return; replay.follow = replayFollow = replay.follow === 'leader' ? 'player' : 'leader'; replay.shot = null; rpSync(); });
rp.end.addEventListener('click', () => { if (!replay) return; replay.seek(replay.t1); replay.playing = false; rpSync(); });
const rpSeekAt = (e) => { if (!replay) return; const r = rp.track.getBoundingClientRect(); replay.seek(replay.t0 + (replay.t1 - replay.t0) * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); };
rp.track.addEventListener('pointerdown', (e) => { rpSeekAt(e); rp.track.setPointerCapture(e.pointerId); });
rp.track.addEventListener('pointermove', (e) => { if (e.buttons) rpSeekAt(e); });
function replayKeys(p) {
  if (!replay) return;
  if (p.has('Escape') || p.has('KeyP')) replayStop(false);
  else if (p.has('KeyK') || (p.has('Space') && !(document.activeElement?.matches?.('button, [role="slider"]') && document.activeElement !== rp.play))) rpToggle();
  else if (p.has('ArrowLeft')) replay.seek(replay.t - 5);
  else if (p.has('ArrowRight')) replay.seek(replay.t + 5);
  else if (p.has('End')) rp.end.click();
}
// ======================= end REPLAY + PODIUM =======================
// ================= GHOST: best-lap ghost car (src/ghost.js) =================
// Records the player's pose at 20 Hz each lap, saves the lap when it beats the stored ghost for this
// circuit + vehicle + rules, and plays the best lap back as a see-through copy from each crossing of the line.
// The ghost is only a mesh: it is never in `cars`, so physics, AI, items and guns ignore it.
const gEl = { sel: $('ghost'), row: $('gd-row'), delta: $('gdelta') };
const ghost = { rec: null, best: null, mesh: null, shown: true, dText: null, dClass: null, pose: {}, key: '', kind: 'car', recording: false, saved: 0, lastBytes: 0 };
const ghostStore = (() => { try { return localStorage; } catch { return null; } })();
try { const g = ghostStore?.getItem('apex-line-ghost-setting'); if (g && gEl.sel) gEl.sel.value = g; } catch {}
gEl.sel?.addEventListener('change', () => { try { ghostStore?.setItem('apex-line-ghost-setting', gEl.sel.value); } catch {} });
const ghostWanted = () => gEl.sel?.value !== 'off';
function ghostDropMesh() {
  if (!ghost.mesh) return;
  ghost.mesh.parent?.remove(ghost.mesh);
  for (const m of ghost.mesh.userData.ghostMats || []) m.dispose();   // the geometry is shared: leave it
  ghost.mesh = null;
}
function ghostBuildMesh() {   // built before the race (not at the line) so the first crossing doesn't hitch
  if (ghost.mesh || !player) return;
  const build = { bike: buildBikeMesh, truck: buildTruckMesh, stock: buildStockMesh }[ghost.kind] || buildCarMesh;   // STOCK
  ghost.mesh = ghostify(THREE, build(player.livery));
  ghost.mesh.visible = false;
  scene.add(ghost.mesh);
}
function ghostReset() {
  ghostDropMesh();
  ghost.kind = vehicleKind(player?.kind);   // ghosts are keyed by vehicle
  ghost.key = ghostKey(circuit.id, ghost.kind, arcadeOn ? 'arcade' : 'gp');
  ghost.rec = new Recorder(ghost.kind, T.L);
  ghost.best = ghostStore ? loadGhost(ghostStore, ghost.key) : null;
  ghost.recording = false;
  ghost.shown = true; ghost.dText = null; ghost.dClass = null;
  if (ghost.best && ghostWanted()) ghostBuildMesh();
}
function ghostLap(c) {
  if (c.finished) { ghost.recording = false; return; }        // cool-down laps after the flag don't count
  if (c.laps >= 1 && isFinite(c.lastLap) && ghost.rec.frames.length > 20 && ghostStore && (!AUTO || params.has('ghostauto'))) {   // computer-driven laps aren't yours (?ghostauto: test override)
    const r = saveGhostIfBest(ghostStore, ghost.key, ghost.rec.finish(c.lastLap));
    ghost.lastBytes = r.bytes;
    if (r.saved) { ghost.best = loadGhost(ghostStore, ghost.key); ghost.saved++; if (ghostWanted()) ghostBuildMesh(); }   // chase the new best from now on
  }
  ghost.rec.reset(); ghost.recording = true;
}
function ghostRecord() {
  if (ghost.recording && player && state === 'race' && !player.finished) ghost.rec.push(raceT - player.lapStart, player);
}
function ghostFrame() {
  const p = player;
  const live = ghostWanted() && ghost.best && p && state === 'race' && p.laps >= 0 && !p.finished;
  if (!live) {
    if (ghost.shown) { ghost.shown = false; if (ghost.mesh) ghost.mesh.visible = false; gEl.row?.classList.add('hidden'); }
    return;
  }
  if (!ghost.shown) { ghost.shown = true; gEl.row?.classList.remove('hidden'); }
  if (!ghost.mesh) ghostBuildMesh();      // only if Ghost was switched on after the race was set up
  const elapsed = raceT - p.lapStart;
  const pose = sampleGhost(ghost.best, elapsed, ghost.pose);
  ghost.mesh.visible = !!pose;
  if (pose) { pose.t = raceT; ({ bike: updateBikeMesh, truck: updateTruckMesh, stock: updateStockMesh }[ghost.kind] || updateCarMesh)(ghost.mesh, pose); }   // STOCK
  // live delta: your lap time now minus the ghost's time at the same distance round the lap
  let s = p.s;
  if (s > T.L * 0.75 && elapsed < ghost.best.time * 0.3) s -= T.L;
  const tg = ghostTimeAt(ghost.best, s), d = elapsed - tg;
  const text = isFinite(d) ? `${d >= 0 ? '+' : '\u2212'}${Math.abs(d).toFixed(2)}` : '--';
  const cls = !isFinite(d) ? '' : d <= 0 ? 'ahead' : 'behind';
  if (gEl.delta && text !== ghost.dText) { ghost.dText = text; gEl.delta.textContent = text; }
  if (gEl.delta && cls !== ghost.dClass) { ghost.dClass = cls; gEl.delta.className = cls; }
}

// ================= CHAMPIONSHIP: a season of Grand Prix races (src/championship.js) =================
// Mode "Championship": every Earth circuit in CIRCUITS order (or 4 of them for a short season), Grand Prix rules,
// points for every finishing position (the table scales with the grid size), saved in localStorage. The space
// worlds (low gravity, dust and ash) stay one-off races: CHAMP_IDS is the one calendar the label, the saved-season
// check and a new season all use.
const CHAMP_IDS = CIRCUITS.filter((c) => circuitGroup(c) === 'Earth').map((c) => c.id);
const cEl = { box: $('champ'), status: $('champ-status'), len: $('champ-len'), cont: $('champ-continue'), fresh: $('champ-new'), results: $('champ-results'), next: $('champ-next'), again: $('again') };
let season = (() => { try { return loadSeason(localStorage, CHAMP_IDS, DRIVERS.map((d) => d.name)); } catch { return null; } })();
let champRace = false, champApplied = false;
if (cEl.len?.options[0]) cEl.len.options[0].textContent = `Full season: ${CHAMP_IDS.length} races`;
const champOn = () => el.modeSel.value === 'championship';
const champStore = (s) => { try { saveSeason(localStorage, s); } catch {} };
const cName = (id) => CIRCUITS.find((c) => c.id === id)?.name || id;
const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');
const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
function champMenu() {
  if (!cEl.box) return;
  cEl.box.classList.toggle('hidden', !champOn());
  if (!champOn()) return;
  const going = season && !seasonDone(season);
  cEl.cont.classList.toggle('hidden', !going);
  if (going) {
    const tab = standings(season), me = tab.findIndex((d) => d.player);
    cEl.status.textContent = `Round ${season.round + 1} of ${season.order.length} · next: ${cName(nextCircuit(season))} · ` +
      `You: P${me + 1}, ${tab[me]?.points || 0} pts · ${({ bike: 'Superbikes', truck: 'Race trucks', stock: 'Stock cars' })[season.vehicle] || 'Single-seaters'}, ${season.laps} laps`;
  } else if (season) {
    cEl.status.textContent = `Last season's champion: ${standings(season)[0].name}. Start a new season.`;
  } else cEl.status.textContent = 'Race every Earth circuit in turn under Grand Prix rules. Points for each finishing position; the season is saved in this browser.';
}
function champNew() {
  const diff = +el.diffSel.value;
  season = newSeason({
    circuits: CHAMP_IDS, drivers: DRIVERS.map((d) => ({ name: d.name, color: d.livery.main, player: !!d.player })),
    short: cEl.len?.value === 'short', vehicle: vehicleKind(el.vehicleSel.value),
    laps: +el.lapsSel.value || 3, difficulty: diff > 0 ? diff : 0.96,
  });
  champStore(season);
  champMenu();
}
function champPrepare() {
  champRace = false;
  if (!champOn()) return;
  if (!season || seasonDone(season)) champNew();
  el.circuitSel.value = nextCircuit(season);
  el.vehicleSel.value = season.vehicle;
  el.lapsSel.value = String(season.laps);
  if (!el.lapsSel.value) el.lapsSel.value = '3';
  el.diffSel.value = String(season.difficulty);
  if (!el.diffSel.value) el.diffSel.value = '0.96';
  champRace = true; champApplied = false;
}
function champResults(order) {
  if (!cEl.results) return;
  cEl.results.innerHTML = '';
  cEl.next.classList.toggle('hidden', !champRace);
  cEl.again.classList.toggle('hidden', champRace);
  if (!champRace || !season) return;
  let scored = {};
  if (!resultsFinal) {   // RESULTS: no points from a half-run race; they come when the last car is home
    cEl.results.innerHTML = `<h2>Standings after this race</h2><div class="foot">Points are given when every car has finished.</div>`;
    return;
  }
  if (!champApplied) { scored = applyResult(season, order.map((c) => c.name)); champApplied = true; champStore(season); }
  const tab = standings(season), done = seasonDone(season);
  cEl.results.innerHTML = `<h2>${done ? 'Final standings' : `Standings after round ${season.round} of ${season.order.length}`}</h2>` +
    (done ? `<div class="champion">Champion: ${esc(tab[0].name)}${tab[0].player ? ' (you!)' : ''}</div>` : '') +
    `<table><tbody><tr class="head"><td></td><td>Driver</td><td>Points</td><td>Wins</td><td>This race</td></tr>` +
    tab.map((d, k) => `<tr class="${d.player ? 'me' : ''}"><td>${k + 1}</td><td><span class="dot" style="background:${hex(d.color)}"></span>${esc(d.name)}</td>` +
      `<td>${d.points}</td><td>${d.wins}</td><td>${scored[d.name] ? '+' + scored[d.name] : ''}</td></tr>`).join('') +
    `</tbody></table><div class="foot">Points: ${pointsTable(order.length).join('-')}</div>`;
  cEl.next.textContent = done ? 'New season' : `Next race: ${cName(nextCircuit(season))}`;
}
cEl.next?.addEventListener('click', startCountdown);   // champPrepare starts a new season if this one is over
cEl.cont?.addEventListener('click', startCountdown);
cEl.fresh?.addEventListener('click', () => { champNew(); startCountdown(); });
el.modeSel.addEventListener('change', champMenu);

// ======================= UI: pause screen, first-race coach card =======================
const isTouchUi = () => document.body.classList.contains('touch');
function syncSoundBtn() {
  const b = $('sound'); if (!b) return;
  b.setAttribute('aria-pressed', String(!engine.muted));
  b.textContent = engine.muted ? 'Sound: off' : 'Sound: on';
}
function setPaused(on) {
  paused = !!on;
  el.pause.classList.toggle('hidden', !paused);
  cmtUI.pause(paused);
  if (!paused) return;
  const c = player;
  if (c) {
    const order = [...cars].sort((a, b) => progress(b) - progress(a));
    $('pause-info').textContent = `${circuit.name} · lap ${Math.min(totalLaps, Math.max(1, c.laps + 1))} of ${totalLaps} · P${order.indexOf(c) + 1} of ${cars.length}.`;
  }
  $('pause-keys').innerHTML = controlsHtml({ touch: isTouchUi(), arcade: !!arcade, full: true });
  pauseSettings();
  syncSoundBtn();
  $('resume').focus({ preventScroll: true });
}
// Settings you may want mid-race, on the pause screen: each mirrors the menu's own select (same options, same
// saving), so changing one here is exactly like changing it in the menu.
const PAUSE_SETS = [['commentary', 'Commentary'], ['shake', 'Camera shake'], ['assist', 'Driving aids'], ['ghost', 'Ghost']];
function pauseSettings() {
  const box = $('pause-set'); if (!box) return;
  if (!box.childElementCount) {
    for (const [id, label] of PAUSE_SETS) {
      const src = $(id); if (!src) continue;
      const lab = document.createElement('label');
      const sel = document.createElement('select');
      sel.id = `p-${id}`; sel.innerHTML = src.innerHTML;
      sel.addEventListener('change', () => { src.value = sel.value; src.dispatchEvent(new Event('change')); });
      lab.append(label, sel); box.append(lab);
    }
  }
  for (const [id] of PAUSE_SETS) { const src = $(id), sel = $(`p-${id}`); if (src && sel) sel.value = src.value; }
}
// The first race in this browser: a small "How to drive" card under the start lights, gone at the green light.
// ?coach shows it every time (screenshots).
const coach = { el: $('coach'), on: false, t: 0 };
function coachStart() {
  let seen = null; try { seen = localStorage.getItem('apex-line-coached'); } catch {}
  if (!coach.el || AUTO || (seen && !params.has('coach'))) return;
  $('coach-keys').innerHTML = controlsHtml({ touch: isTouchUi(), arcade: !!arcade });
  coach.el.classList.remove('hidden', 'out');
  coach.on = true;
}
function coachEnd(now) {
  if (!coach.on) return;
  coach.on = false;
  try { localStorage.setItem('apex-line-coached', '1'); } catch {}
  coach.el.classList.add('out');
  clearTimeout(coach.t);
  coach.t = setTimeout(() => coach.el.classList.add('hidden'), now ? 0 : 600);
}
// Places gained or lost (a short ▲2 / ▼1 tag by the position) and a Wrong way warning
const uiT = { pos: 0, posT: 0, posd: $('posd'), wrong: $('wrong'), wrongT: 0, last: performance.now() };
function uiTick(c, order) {
  const now = performance.now(), dt = Math.min(0.1, (now - uiT.last) / 1000); uiT.last = now;
  const pos = order.indexOf(c) + 1;
  if (state !== 'race') uiT.pos = pos;
  else if (pos !== uiT.pos) {
    const d = uiT.pos ? uiT.pos - pos : 0; uiT.pos = pos;
    if (d && uiT.posd && raceT > 3) { uiT.posd.textContent = `${d > 0 ? '▲' : '▼'}${Math.abs(d)}`; uiT.posd.className = d > 0 ? 'up' : 'down'; uiT.posT = now + 1800; }
  }
  if (uiT.posT && now > uiT.posT) { uiT.posT = 0; uiT.posd.className = ''; }
  // wrong way: rolling forwards against the direction of the track for a second
  const i = c.idx | 0, along = Math.cos(c.h) * T.tx[i] + Math.sin(c.h) * T.tz[i];
  const bad = state === 'race' && !paused && !c.finished && !AUTO && !(c.fallen > 0) && !c.pit?.phase && c.v > 3 && along < -0.35;
  uiT.wrongT = bad ? uiT.wrongT + dt : 0;
  const show = uiT.wrongT > 1;
  if (uiT.wrong && show === uiT.wrong.classList.contains('hidden')) uiT.wrong.classList.toggle('hidden', !show);
}
// Keyboard focus stays inside the pause and results dialogs (Tab wraps round)
addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const box = !el.pause.classList.contains('hidden') ? el.pause : state === 'done' && !el.results.classList.contains('hidden') ? el.results : null;
  if (!box) return;
  const f = [...box.querySelectorAll('button:not([disabled]):not(.hidden), select, [tabindex="0"]')].filter((b) => b.offsetParent);
  if (!f.length) return;
  const i = f.indexOf(document.activeElement);
  if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
});
// Switching tab or app mid-race pauses the game
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'race' && !paused && !AUTO) setPaused(true); });
// ======================= end UI =======================

// ======================= QUALI: qualifying (src/qualifying.js) =======================
// Start: Qualifying lap (default) = you drive one timed flying lap alone, from a rolling start 220 m before the
// line (K or Skip: no time). Meanwhile two reference laps by the real AI and physics set the rivals' pace (a slice
// per step, no hitch); each rival's time is placed by skill with a small spread from the session seed (?seed=N
// replays). The table then starts the race from the grid the times set; no time (skip, reset, out of time) = the
// back. Championship rounds qualify too; time trial never does. Back of grid / Random grid (race seed) skip it.
let quali = null, qualiGrid = null, lastGrid = null;   // the session; the grid it set (used once); the grid of this race (Restart)
const qEl = { bar: $('qbar'), barT: $('qbar-t'), box: $('quali-res'), body: $('q-body'), sum: $('q-sum'), where: $('q-where') };
const gridMode = () => $('grid')?.value || 'quali';
const qualiKey = () => `${el.circuitSel.value}|${vehicleKind(el.vehicleSel?.value)}|${el.diffSel.value}`;
const qualiWanted = () => gridMode() === 'quali' && !(el.diffSel.value === 'tt' && !champOn()) && qualiGrid?.key !== qualiKey();
const meIdx = DRIVERS.findIndex((d) => d.player);
function qualiSlots(tt, seed) {   // grid slot for each driver index
  const n = DRIVERS.length, m = gridMode();
  if (tt || m === 'back') return backGrid(n);
  if (m === 'random') return randomGrid(n, seed);
  return qualiGrid?.key === qualiKey() ? qualiGrid.slots : backGrid(n);
}
function startQuali() {
  if (el.circuitSel.value !== circuit.id) loadCircuit(el.circuitSel.value);
  resetRace(true);
  applyTime(0);
  totalLaps = 1;
  const skills = DRIVERS.map((d) => (d.player ? null : (d.skill || 0.9) * difficulty));
  quali = { phase: 'lap', key: qualiKey(), skills, pace: qualiPace(T, player.kind, skills.filter((s) => s != null)), time: NaN, times: null, why: '', endT: 0, laps: -2,
    seed: (params.get('seed') ? +params.get('seed') : Math.floor(Math.random() * 2 ** 32)) >>> 0 };
  state = 'race'; raceT = 0;
  el.menu.classList.add('hidden'); el.results.classList.add('hidden'); el.lightsBox.classList.add('hidden');
  el.hud.classList.remove('hidden'); el.hud.classList.add('quali'); qEl.bar?.classList.remove('hidden');
  flash('Qualifying', 1.6);
  coachStart();   // UI: a first-timer's first press of Start is usually this qualifying lap, so teach the keys here too
  if (coach.on) { clearTimeout(coach.qt); coach.qt = setTimeout(() => { if (quali) coachEnd(); }, 14000); }
  recordBefore = +store.get(recordKeyFor()) || NaN;
  engine.start(); cmtUI.stop();
}
function qualiTick() {
  if (quali.phase === 'lap') {
    quali.pace.run(40);   // the rivals' reference laps, 40 steps per game step
    if (player.laps !== quali.laps && qEl.barT) { quali.laps = player.laps; qEl.barT.textContent = player.laps < 0 ? 'Cross the line to start the clock' : 'Flying lap'; }
    const cap = quali.pace.ref.tLo * 2 + 20;
    if (raceT > (isFinite(cap) ? cap : 600)) qualiEnd(NaN, 'Out of time: you start from the back');
  } else if (quali.phase === 'end' && raceT > quali.endT) qualiShow();
}
function qualiEnd(t, why = '') {
  if (!quali || quali.phase !== 'lap') return;
  const times = aiQualiTimes(quali.skills, quali.pace, quali.seed);   // finishes the reference laps if still running
  times[meIdx] = isFinite(t) ? t : NaN;
  const slots = gridFromTimes(times);
  Object.assign(quali, { phase: 'end', time: times[meIdx], times, why, endT: raceT + (isFinite(t) ? 2.5 : 0.6) });
  qualiGrid = { key: quali.key, slots };
  player.finished = true;   // the computer brings your car round while the table shows
  qEl.bar?.classList.add('hidden');
  flash(isFinite(t) ? (slots[meIdx] ? `P${slots[meIdx] + 1} on the grid` : 'Pole position!') : why || 'No time', 2.5);
}
function qualiShow() {
  quali.phase = 'table'; state = 'done';
  const order = qualiOrder(quali.times), pole = quali.times[order[0]], pos = order.indexOf(meIdx) + 1;
  qEl.where.textContent = `${circuit.name} · one flying lap`;
  qEl.sum.innerHTML = !isFinite(quali.time) ? `<b>P${pos}</b>${esc(quali.why || 'No time: you start from the back')}`
    : pos === 1 ? `<b>Pole</b>You start from pole position, ${fmt(quali.time)}` : `<b>P${pos}</b>on the grid, +${(quali.time - pole).toFixed(3)} s off pole`;
  qEl.body.innerHTML = '<tr class="head"><td></td><td>Driver</td><td>Time</td><td>Gap</td></tr>' + order.map((k, p) => {
    const d = DRIVERS[k], t = quali.times[k];
    return `<tr class="${d.player ? 'me' : ''}"><td>${p + 1}</td><td>${chipHtml(d.livery, 'dot')}${esc(d.name)}${p === 0 && isFinite(t) ? '<span class="fl" title="Pole position">POLE</span>' : ''}</td>` +   // IDENTITY
      `<td>${isFinite(t) ? fmt(t) : 'No time'}</td><td>${p && isFinite(t) ? '+' + (t - pole).toFixed(3) : ''}</td></tr>`;
  }).join('');
  el.hud.classList.add('hidden'); qEl.box.classList.remove('hidden'); el.msg.textContent = ''; flashT = 0;
  setTimeout(() => { if (quali?.phase === 'table') $('q-go')?.focus({ preventScroll: true }); }, 60);
}
function qualiHide() { qEl.bar?.classList.add('hidden'); qEl.box?.classList.add('hidden'); el.hud.classList.remove('quali'); }
function qualiKeys(p) {
  if (quali.phase === 'lap' && p.has('KeyK') && !paused) { qualiEnd(NaN, 'Skipped: you start from the back'); return true; }
  if (quali.phase === 'table' && p.has('Escape')) { $('q-menu').click(); return true; }
  return false;
}
$('q-skip')?.addEventListener('click', () => { if (quali?.phase === 'lap' && !paused) qualiEnd(NaN, 'Skipped: you start from the back'); });
$('q-go')?.addEventListener('click', startCountdown);
$('q-menu')?.addEventListener('click', () => { resetRace(); $('to-menu').click(); });
// ======================= end QUALI =======================

// ---------- keys, buttons ----------
function handleKeys() {
  const p = takePressed();
  if (p.size && feel.crashCam.active) feel.crashCam.skip();   // FEEL: any input skips the crash cam
  // GAMEPAD: Start is the one button for "go" and "stop": start the race from the menu (A too), race again from
  // the results, pause and resume in a race, leave a replay
  if (p.has('PadStart')) {
    if (state === 'replay') p.add('KeyP');
    else if (state === 'race' || state === 'countdown') p.add('KeyP');
    else if (state === 'menu' || state === 'done') p.add('PadGo');
  }
  if (p.has('PadA') && state === 'menu') p.add('PadGo');
  if (state === 'replay') { replayKeys(p); return; }
  // Enter starts a race, unless a button, slider or select has focus (Enter is then that control's own action);
  // from the results it is "Race again" (same grid after qualifying)
  const ae = document.activeElement, onCtl = !!ae?.matches?.('button, select, summary, [role="slider"], input');
  if (((p.has('Enter') && !onCtl) || p.has('PadGo')) && (state === 'menu' || state === 'done')) {
    if (state === 'done' && !el.results.classList.contains('hidden')) $('again').click(); else startCountdown();
  }
  // UI: ← → pick the circuit in the menu (not while a dropdown has focus); the focused thumbnail follows
  if (state === 'menu' && !ae?.matches?.('select') && (p.has('ArrowLeft') || p.has('ArrowRight')) && !champOn()) {
    stepCircuit?.(p.has('ArrowRight') ? 1 : -1);
    if (ae?.closest?.('#c-thumbs')) document.querySelector(`#c-thumbs button[data-v="${el.circuitSel.value}"]`)?.focus();
  }
  if ((p.has('KeyX') || p.has('ShiftLeft') || p.has('ShiftRight')) && state === 'race' && !paused && arcade && player && !player.finished) arcade.use(player);
  if (p.has('KeyC')) camMode = camMode === 'chase' ? 'cockpit' : 'chase';
  if (p.has('KeyM')) cmtUI.onMute(engine.toggleMute());
  if (p.has('KeyV')) flash(cmtUI.toggleCaptions() ? 'Commentary captions on' : 'Commentary captions off', 1.2);
  if (p.has('KeyP') || p.has('Escape')) {
    if (state === 'race' || state === 'countdown') setPaused(!paused);   // the start lights wait too (countdownT runs in update)
  }
  if (p.has('Escape') && state === 'done' && !el.results.classList.contains('hidden')) $('to-menu').click();   // UI: Esc leaves the results
  if (quali && qualiKeys(p)) return;   // QUALI: K skips the lap; Esc on the table goes to the menu
  if (p.has('KeyB') && state === 'race' && !paused && player && !player.finished) pits.cycle(player);   // PITS: Box this lap / plan / cancel
  // R puts you back on the track; it never repairs anything (that is what the pits are for). Not while in your box.
  if (p.has('KeyR') && state === 'race' && player && !player.finished && !['box', 'service', 'release', 'out'].includes(player.pit?.phase)) {
    pits.cancel(player);   // PITS
    if (quali) qualiEnd(NaN, 'Lap invalid: you reset the car');   // QUALI: a reset ends the lap (back of the grid)
    const i = player.idx;
    if (player.kind !== 'car') remount(player, T); else Object.assign(player, { x: T.px[i], z: T.pz[i], h: T.ang[i], v: 0, vy: 0, yawRate: 0, steer: 0, lat: 0, air: 0, airT: 0, airY: 0 });
  }
}
$('start').addEventListener('click', startCountdown);
// QUALI: "Race again" reuses the grid you just qualified for (same circuit, vehicle and rivals); qualify again from the menu
$('again').addEventListener('click', () => { if (!quali && lastGrid && lastGrid.key === qualiKey()) qualiGrid = lastGrid; startCountdown(); });
$('to-menu').addEventListener('click', () => {
  resultsClose();
  replayStop(true); podiumStop();
  champMenu(); syncMenuCards();   // the season may have changed the vehicle, laps and rivals
  state = 'menu'; cmtUI.stop(); el.results.classList.add('hidden'); el.menu.classList.remove('hidden'); el.hud.classList.add('hidden');
});
$('resume').addEventListener('click', () => setPaused(false));
$('restart')?.addEventListener('click', () => { setPaused(false); if (!quali) qualiGrid = lastGrid; startCountdown(); });   // QUALI: a restarted race keeps its grid
$('sound')?.addEventListener('click', () => { cmtUI.onMute(engine.toggleMute()); syncSoundBtn(); });
$('quit')?.addEventListener('click', () => {
  coachEnd(true);
  paused = false; state = 'menu'; cmtUI.stop();
  el.pause.classList.add('hidden'); el.hud.classList.add('hidden'); el.lightsBox.classList.add('hidden');
  el.menu.classList.remove('hidden'); el.msg.textContent = '';
  engine.update(0, 0, false);
  resetRace();
});

// ---------- main loop ----------
{ // circuits grouped: Earth, then Space
  const opt = (c) => `<option value="${c.id}">${c.name} (${c.region})</option>`;
  const groups = [...new Set(CIRCUITS.map(circuitGroup))];
  el.circuitSel.innerHTML = groups.map((g) => `<optgroup label="${g}">${CIRCUITS.filter((c) => circuitGroup(c) === g).map(opt).join('')}</optgroup>`).join('');
}
// UI: the race setup (type, vehicle, laps, rivals, time, weather) is remembered between visits; URL parameters win
{
  const KEY = 'apex-line-setup';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  for (const id of ['mode', 'vehicle', 'laps', 'difficulty', 'time', 'weather', 'grid']) {   // QUALI: + grid
    const sel = $(id); if (!sel) continue;
    const v = saved[id];
    if (typeof v === 'string' && [...sel.options].some((o) => o.value === v)) sel.value = v;
    sel.addEventListener('change', () => { saved[id] = sel.value; try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} });
  }
}
const savedCircuit = params.get('circuit') || (() => { try { return localStorage.getItem('apex-line-circuit'); } catch { return null; } })();
el.circuitSel.value = CIRCUITS.some((c) => c.id === savedCircuit) ? savedCircuit : CIRCUITS[0].id;
// URL options set a menu only to a value it offers: an unknown ?time=, ?mode=, ?vehicle= or ?weather= is ignored
// (setting a <select> to a missing value blanks it, and the race then read an empty setting; QA #64)
const offer = (sel, v) => { if (sel && v && [...sel.options].some((o) => o.value === v)) sel.value = v; };
offer(el.timeSel, params.get('time'));
offer(el.modeSel, params.get('mode'));
champMenu();
offer(el.vehicleSel, params.get('vehicle'));
offer(el.weatherSel, params.get('weather'));
{ const g = parseGrid(params.get('grid')); if (g && $('grid')) $('grid').value = g; }   // QUALI: ?grid=quali|back|random
el.vehicleSel.addEventListener('change', () => { showRecord(); if (state === 'menu') resetRace(); });
arcadeOn = el.modeSel.value === 'arcade';
timeMode = el.timeSel.value;
loadCircuit(el.circuitSel.value);
if (el.qualitySel) {
  el.qualitySel.value = quality().setting;
  el.qualitySel.addEventListener('change', () => {
    setQuality(el.qualitySel.value);
    try { localStorage.setItem('apex-line-quality', el.qualitySel.value); } catch {}
    if (state === 'menu') loadCircuit(circuit.id); else applyQuality();   // scenery detail is rebuilt with the circuit
  });
}
el.circuitSel.addEventListener('change', () => { if (state === 'menu') loadCircuit(el.circuitSel.value); });
el.timeSel.addEventListener('change', () => { timeMode = el.timeSel.value; applyTime(0); });
el.hud.classList.add('hidden');
let last = performance.now(), acc = 0, menuOrbit = 0, frameMs = 0;
let bootEl = $('boot');   // UI: the loading screen goes once the first frame is drawn
// MOBILE: body.racing while a race (or its start) is on screen, for the portrait card in index.html; turning a
// phone upright mid-race pauses it (the HUD does not fit), and the pause menu waits for you when you turn back.
let racingCls = false;
function mobileOrientation() {
  const on = state === 'race' || state === 'countdown';
  if (on !== racingCls) { racingCls = on; document.body.classList.toggle('racing', on); }
  if (on && !paused && isTouchUi() && innerHeight > innerWidth * 1.05) setPaused(true);   // the start lights wait too
}
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.max(0, Math.min(0.1, (now - last) / 1000));   // the first rAF time can be earlier than last
  last = now;
  handleKeys();
  mobileOrientation();
  if (!paused) {
    feel.update(real);                               // FEEL
    acc += real * TIME_SCALE * feel.simScale;          // FEEL: hit-stop / slow-mo (fixed sim step either way)
    let steps = 0;
    while (acc >= STEP && steps < 240 * TIME_SCALE) { update(STEP); acc -= STEP; steps++; }
  }
  // Low: fewer shadows and parts on distant vehicles, only while racing (replay, podium, menu: full detail).
  // Runs before the mesh updates, so they still decide the parts they manage (wheel faces, valves, wing, rider).
  vehicleLod(meshes, camera, state === 'race' || state === 'countdown' ? quality().level : 'full');
  cars.forEach((c, k) => { if (!posedElsewhere(c)) { c.updMesh(meshes[k], c); if (pits.active) poseVehicle(meshes[k], c.kind, pits.vehiclePose(c)); } });   // PITCREW: jacks, wheels, wing
  if (state === 'menu' && camMode !== 'free') {
    // slow orbit around the grid as an attract screen
    menuOrbit += real * 0.15;
    const c = player;
    camera.position.set(c.x + Math.cos(menuOrbit) * 16, 4.5, c.z + Math.sin(menuOrbit) * 16);
    camera.lookAt(c.x + T.tx[0] * 10, 0.8, c.z + T.tz[0] * 10);
    camera.fov = 55; camera.updateProjectionMatrix();
  } else if (state === 'replay') {
    replayFrame(real);
  } else {
    updateCamera(real);
    updateHud();
    if (podium) podiumFrame(real);
  }
  if (state === 'menu') menuPreviewTick(real);
  // ASSIST: only while you race (never in the menu, replay, podium or results, never for the ghost or the AI)
  assist.update(player, cars, real, { active: state === 'race' && !paused && !feel.crashCam.active && !el.hud.classList.contains('hidden'),
    arcade: !!arcade, raceT, touch: document.body.classList.contains('touch') });
  ghostFrame();
  if (!paused) { applyTime(real * TIME_SCALE); fx.update(real * TIME_SCALE * feel.fxScale); }
  {
    // the crowd jumps for the start lights, the first laps and the finish
    let e = 0.25;
    if (state === 'countdown') e = 0.7;
    else if (state === 'race' && raceT < 6) e = 1;
    else if (state === 'done' || (player && player.finished)) e = 1;
    else if (flashT > 0) e = 0.6;
    world.setExcite(e);
  }
  world.update(real, replayFocus || podium?.centre || player);
  sfx.update(cars, player, camMode, real);   // AUDIO HOOK: tyres, kerbs, AI voices, reverb, crowd, mute/pause gate
  if (!paused && (state === 'race' || state === 'done')) {
    for (const c of cars) skids.add(c, real * TIME_SCALE);
    // timing tower by the pits: running order, refreshed once a second
    towerT -= real;
    if (towerT <= 0 && world.setTower) {
      towerT = 1;
      const order = [...cars].sort((a, b) => progress(b) - progress(a));
      const lead = order[0];
      world.setTower(order.map((c, k) => {
        const nm = c.name.split(' ').pop().toUpperCase().slice(0, 10);
        if (k === 0) return `${nm}  L${Math.max(1, Math.min(totalLaps, c.laps + 1))}`;
        const gap = c.finished && lead.finished ? c.finishTime - lead.finishTime : (progress(lead) - progress(c)) / Math.max(20, c.v || 20);
        return `${nm}  +${gap.toFixed(1)}`;
      }));
    }
  }
  skids.update();
  people.update(paused ? 0 : real, cars);
  if (pits.active) people.setCrews?.(pits.crewTargets(state === 'replay' && proxies ? proxies : cars, people.crewRoles), paused ? 0 : real * (state === 'replay' ? replay?.speed || 1 : TIME_SCALE));   // PITS: crews at work; PITCREW: the crew people.js built
  {
    // weather visuals: rain, darker sky, wet road, spray, rain lights, umbrellas in the stands
    const night = world.sky.state.night || 0;
    const rainK = weather.precip === 'rain' ? weather.rain : 0;    // dust and ash storms draw their own particles (space.js)
    rainFx.update(paused ? 0 : real, camera, rainK, 1 - 0.8 * night);
    world.sky.setOvercast?.(weather.overcast);
    world.setWet?.(weather.wet * (1 - 0.35 * weather.lineDry));
    fx.setWet?.(weather.precip === 'rain' ? weather.wet : 0);
    setRainLights?.(weather.rain > 0.1 || weather.wet > 0.5, night);
    setCrowdRain(rainK);
    world.updateLights?.(cars, player, rainK);   // floodlight pools, headlights, wet reflections (lights.js); dust and ash are not rain
    post.rain = camMode === 'cockpit' ? rainK : 0;
  }
  post.night = world.sky.state.night || 0;
  const kmh = player && state === 'race' ? Math.max(0, player.v) * 3.6 : 0;
  post.render(scene, camera, { speed: Math.min(1, Math.max(0, (kmh - 190) / 140)), t: now / 1000 });
  frameMs = frameMs * 0.9 + (performance.now() - now) * 0.1;
  if (bootEl) { bootEl.classList.add('gone'); bootEl.setAttribute('aria-busy', 'false'); bootEl = null; }
  if (autoTick(real * 1000)) { applyQuality(); el.qualitySel && (el.qualitySel.title = `Auto: ${quality().level}`); }
}
requestAnimationFrame(frame);

// Test / debug options: ?auto (computer drives you), ?ts=N (speed up time), ?autostart, ?cam=cockpit, ?laps=N, ?debug
if (params.get('laps')) {   // a lap count the menu doesn't list is added to it (?laps=2)
  const n = String(Math.max(1, Math.min(99, parseInt(params.get('laps'), 10) || 3)));
  if (![...el.lapsSel.options].some((o) => o.value === n)) el.lapsSel.add(new Option(n, n));
  el.lapsSel.value = n;
}
if (params.get('cam') === 'cockpit') camMode = 'cockpit';
syncMenuCards();
if (params.has('autostart')) startCountdown();
if (params.has('debug')) {
  const pre = document.createElement('pre');
  pre.id = 'dbg'; pre.style.cssText = 'position:fixed;left:250px;bottom:10px;color:#fff;font:11px monospace;margin:0;pointer-events:none';
  document.body.appendChild(pre);
  setInterval(() => {
    pre.textContent = JSON.stringify({ state, t: +raceT.toFixed(1), cars: cars.map((c) => [c.name, c.laps, +c.v.toFixed(1), +c.lat.toFixed(1), c.finished, c.pit?.phase || undefined]) });
  }, 250);
}

// Test / debug hook
window.__apex = {
  get state() { return state; }, get cars() { return cars; }, get T() { return T; }, get meshes() { return meshes; },
  get circuit() { return circuit; }, get fans() { return world.fans; }, circuits: CIRCUITS.map((c) => c.id),
  load: (id) => { el.circuitSel.value = id; loadCircuit(id); },
  setTime: (m) => { el.timeSel.value = m; timeMode = m; applyTime(0); },
  start: (laps) => { if (laps) el.lapsSel.value = String(laps); startCountdown(); },
  setCam: (m) => (camMode = m),
  view: (pos, at, fov) => { freeCam = { pos, at, fov }; camMode = 'free'; },  // debug: fixed camera for screenshots
  setAuto: (on) => (AUTO = on),
  forceCrash: (type) => forceCrash(player, type),   // WP-B hook: 'lowside' | 'highside' (bike), part name (car)
  get arcade() { return arcade; },
  fire: () => arcade && player && arcade.use(player),
  shoot: () => arcade && player && arcade.shoot(player),
  get ammo() { return player?.ammo; },
  give: (id) => { if (player) { player.item = id; player.itemCount = Arcade.ITEMS[id]?.shots || 1; } },
  setMode: (m) => { el.modeSel.value = m; },
  setVehicle: (v) => { el.vehicleSel.value = v; },
  get player() { return player; },
  get quality() { return { ...quality(), frameMs }; },
  get lod() { return lodStats(meshes); },
  get weather() { return weather; },
  get post() { return post; }, get scene() { return scene; }, get renderer() { return renderer; },
  get assist() { return assist?.info(); },   // ASSIST
  setAssist: (v) => { if (assistSel) assistSel.value = v; assist?.setLevel(assistLevel()); },   // ASSIST
  setQuality: (q) => { setQuality(q); loadCircuit(circuit.id); },
  get resultsFinal() { return resultsFinal; },   // RESULTS: false while the table is still filling in
  // replay + podium
  get replay() { return replay && { t: replay.t, t0: replay.t0, t1: replay.t1, playing: replay.playing, speed: replay.speed, follow: replay.follow, shot: replay.shot?.type }; },
  get replayFrames() { return replayRec ? { count: replayRec.count, cap: replayRec.cap, mb: +(replayRec.bytes / 1048576).toFixed(1) } : null; },
  watchReplay: () => replayStart(),
  exitReplay: () => replayStop(false),
  replaySeek: (f) => replay && replay.seek(replay.t0 + (replay.t1 - replay.t0) * f),
  replayShot: (type) => { if (replay) { replay.shot = null; replay.forceShot = type || null; } },   // debug: hold a shot type (null = director)
  get podium() { return !!podium; },
  // podium celebration: per driver { name, player, role, air, maxAir, beat, beats, face, y, finite }
  get podiumCel() { return podium?.celebration?.stats() || null; },
  get podiumT() { return podium ? podiumT : null; },
  // debug: show the podium now with the player in position pos (0-2; -1 = off the podium)
  podiumDemo: (pos = 0) => {
    const order = cars.filter((c) => c !== player);
    if (player) order.splice(pos >= 0 ? pos : 3, 0, player);
    state = 'done'; cmtUI.stop(); el.menu.classList.add('hidden'); podiumStart(order);
  },
  // UI: lap timing (sectors this lap, best sectors, best lap) and the split banner's text
  get timing() { return lapTiming && { sector: lapTiming.sector, cur: [...lapTiming.cur], best: [...lapTiming.best], bestLap: lapTiming.bestLap, split: splitUi.el?.textContent || '', rel: relUi.box?.classList.contains('hidden') ? '' : relUi.box?.textContent.replace(/\s+/g, ' ').trim() }; },
  // ghost + championship
  get ghost() { return { has: !!ghost.best, time: ghost.best?.time, frames: ghost.best?.frames.length, key: ghost.key, visible: !!ghost.mesh?.visible, delta: gEl.delta?.textContent, deltaClass: gEl.delta?.className, saved: ghost.saved, lastBytes: ghost.lastBytes, storeBytes: ghostStore ? ghostBytes(ghostStore) : 0, recording: ghost.recording, recFrames: ghost.rec?.frames.length }; },
  get ghostMesh() { return ghost.mesh; },
  setGhost: (v) => { if (gEl.sel) gEl.sel.value = v; },
  get season() { return season; },
  // QUALI: the session ({ phase: lap|end|table, time, times per driver, grid slot per driver }) and a skip
  get quali() { return quali && { phase: quali.phase, time: quali.time, times: quali.times, slots: qualiGrid?.slots, ref: quali.pace.ref }; },
  get gridMode() { return gridMode(); }, setGrid: (m) => { if ($('grid')) $('grid').value = m; }, skipQuali: () => qualiEnd(NaN, 'Skipped: you start from the back'),
  newSeason: () => champNew(),
  // commentary: log of every line said this race ({ t, speaker, name, text, bank, pri, lap })
  get commentary() { return commentary.log; },
  setCommentary: (m) => cmtUI.setMode(m),
  get commentaryMode() { return cmtUI.mode; },
  // FEEL: impact feedback state, effects counts, and a forced impact on the player for screenshots/tests
  get feel() { const f = feel; return { mode: f.mode, trauma: f.trauma.t, shake: f.trauma.shake, simScale: f.simScale, fxScale: f.fxScale, fov: f.fovPunch.value, hitStop: f.hitStop.active, hitStops: f.hitStop.count, hitStopMs: f.hitStop.totalMs, crashCam: f.crashCam.active, stats: { ...f.stats }, crashes: crashLog.length }; },
  get fx() { return fx.stats(); },
  setFeel: (m) => { feel.setMode(m); if (shakeSel) shakeSel.value = feel.mode; },
  impact: (o = {}) => { const c = o.car != null ? cars[o.car] : player; if (!c) return null; c.impact = { strength: (o.vn ?? 20) / 30, x: c.x + Math.cos(c.h) * 2.2, z: c.z + Math.sin(c.h) * 2.2, kind: o.kind || 'wall', ...o }; return c.impact; },
  partLost: (part) => player && onPartLost(player, part || 'front wing', null),
  // DAMAGE debug: set car k's damage state { damage, wing, parts: [...], bend: [FR, FL, RR, RL] } (physics applies it)
  setDamage: (k, o = {}) => { const c = cars[k]; if (!c) return null; if (o.damage != null) c.damage = o.damage;
    c.partsLost = c.partsLost || {}; if (o.wing) { c.partsLost.frontWing = c.partsLost.frontEndplate = true; c.wingDamage = 1; }
    for (const p of o.parts || []) c.partsLost[p] = true; if (o.bend) c.wheelDamage = o.bend.slice();
    c.partsFx = partEffects(c); return { damage: c.damage, wing: c.wingDamage, fx: { ...c.partsFx } }; },
  // FEEL debug: a hard hit from another vehicle throws the player's bike rider off (physics classifies lowside/highside)
  crashBike: (vn = 30) => { if (!player || player.kind !== 'bike') return null; const ok = crashBike(player, vn); player.impact = { strength: vn / 30, vn, kind: 'car', barrier: null, x: player.x, z: player.z }; return ok && player.crashType; },
  // TYRES: state of a car's tyres, and forcing one for screenshots / tests (who: car index, default the player)
  tyres: (who) => { const c = who != null ? cars[who] : player; return c && { ...tyreState(c), wear: [...c.tyres.wear], flat: [...c.tyres.flat], punct: [...c.tyres.punct], puncT: [...c.tyres.puncT] }; },
  puncture: (w = 0, who) => { const c = who != null ? cars[who] : player; if (c) forcePuncture(c, w); },
  setTyres: (o = {}, who) => { const c = who != null ? cars[who] : player; if (!c) return; for (const k of ['wear', 'flat']) if (o[k]) o[k].forEach((x, w) => { if (w < c.tyres.n) c.tyres[k][w] = x; }); },
  tyreSpots: () => (world.feel?.tyres?.spots || []).map((s) => s.slice()),
  // PITS: state, a Box request for you or any car, and lane points for debug cameras
  get pits() { return { active: pits.active, enabled: pits.enabled, pit: world.pit, status: player ? pits.status(player) : null, crewAway: people?.crewAway ?? 0,
    cars: cars.map((c) => ({ name: c.name, phase: c.pit?.phase || '', stops: c.pit?.stops || 0, laps: c.laps, box: c.box })) }; },
  box: (plan = 'auto') => player && pits.request(player, plan),
  pitCar: (k, plan = 'auto') => cars[k] && pits.request(cars[k], plan),
  setDamage: (k, d, wing) => { const c = k == null ? player : cars[k]; if (c) { c.damage = d; if (wing != null) c.wingDamage = wing; } },
  pitPoint: (rel, m) => pits.point(rel, m),
  surfaceAt: (k, side) => world.feel?.surfaceAt?.(k, side),
};
