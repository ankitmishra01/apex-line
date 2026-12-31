import * as THREE from '../vendor/three.module.js';
import { buildTrack } from './track.js';
import { makeCar, stepCar, collideCars, spinOut, hop, remount } from './physics.js';
import { buildBikeMesh, updateBikeMesh, emitBikeFx } from './bikeMesh.js';
import { Post } from './post.js';
import { createWeather } from './weather.js';
import { createRain } from './rain.js';
import { createSkids } from './skids.js';
import { buildTrackPeople } from './people.js';
import { setCrowdRain } from './crowd.js';
import { setQuality, quality, detail, autoTick } from './quality.js';
import { Arcade, aiItemDecision, aiHazardOffset, aiShootDecision } from './items.js';
import { aiInput, autoRecover } from './ai.js';
import { buildCarMesh, updateCarMesh, setRainLights } from './carMesh.js';
import { buildWorld } from './world.js';
import { CIRCUITS } from './circuits.js';
import { THEMES } from './themes.js';
import { TIME_PRESET } from './sky.js';
import { Effects } from './effects.js';
import { readInput, takePressed } from './input.js';
import { Engine, gearAndRpm } from './audio.js';
import { Recorder, ghostKey, loadGhost, saveGhostIfBest, sampleGhost, ghostTimeAt, ghostify, ghostBytes } from './ghost.js';
import { newSeason, applyResult, standings, saveSeason, loadSeason, seasonDone, nextCircuit, pointsTable } from './championship.js';
import { Commentary, CommentaryUI } from './commentary.js';

const params = new URLSearchParams(location.search);
let AUTO = params.has('auto');               // computer drives your car too (demo / testing)
const TIME_SCALE = Math.max(1, +params.get('ts') || 1);
const STEP = 1 / 120;

const DRIVERS = [
  { name: 'R. Okafor', livery: { main: 0x0fb5a6, accent: 0xf4f4f4, helmet: 0xffffff }, skill: 0.965 },
  { name: 'L. Moreau', livery: { main: 0x1d3f9a, accent: 0xffc72c, helmet: 0xffc72c }, skill: 0.95 },
  { name: 'S. Tanaka', livery: { main: 0xd6336c, accent: 0x111111, helmet: 0xf4f4f4 }, skill: 0.935 },
  { name: 'M. Ferreira', livery: { main: 0x8bc926, accent: 0x1b1b1b, helmet: 0x8bc926 }, skill: 0.92 },
  { name: 'A. Novak', livery: { main: 0x6b3fd1, accent: 0xf0f0f0, helmet: 0xff8fd0 }, skill: 0.905 },
  { name: 'You', livery: { main: 0xff6a13, accent: 0x161616, helmet: 0xffd400 }, player: true },
];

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
    if (sh.mapSize.x !== d.shadow) { sh.mapSize.set(d.shadow, d.shadow); sh.map?.dispose(); sh.map = null; }
  }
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
const engine = new Engine();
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
const recordKey0 = 'apex-line-best-lap';
let recordKey = recordKey0;
const showRecord = () => {
  const r = +localStorage.getItem(recordKey);
  el.recordLine.textContent = r ? `Your best lap: ${fmt(r)}` : 'No lap record yet';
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
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
  scene = new THREE.Scene();
  T = buildTrack(circuit.layout, circuit);
  world = buildWorld(scene, T, circuit, theme);
  fx = new Effects(scene, theme);
  people = buildTrackPeople(scene, T, theme, { teamColors: DRIVERS.map((d) => d.livery.main) });
  skids = createSkids(scene, { low: 1500, medium: 3000, high: 5000 }[quality().level] || 3000);
  rainFx = createRain(scene, { low: 900, medium: 2200, high: 4000 }[quality().level] || 2200);
  post.setGrade(theme.grade);
  applyQuality();
  makeArcade();
  recordKey = circuit.id === CIRCUITS[0].id ? recordKey0 : `${recordKey0}-${circuit.id}`;
  el.blurb.textContent = circuit.blurb;
  el.place.textContent = `${circuit.name} · ${circuit.region} · ${(T.L / 1000).toFixed(2)} km`;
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
      feed(`${e.by?.name || '?'} <b>${itemOf(e.item)?.icon || ''}</b> ${e.target?.name || ''}`, e.by?.player || e.target?.player);
      if (e.by?.player) flash(`Hit ${e.target.name}!`, 1.2);
      else if (e.target?.player) flash(`${itemOf(e.item)?.name || 'Hit'} from ${e.by?.name || 'a hazard'}!`, 1.4);
    } else if (e.type === 'blocked') feed(`${e.target?.name || ''} shield blocked ${itemOf(e.item)?.name || ''}`, e.target?.player);
  } });
}
function feed(html, mine) {
  const d = document.createElement('div');
  d.innerHTML = html; if (mine) d.className = 'mine';
  el.feed.prepend(d);
  while (el.feed.children.length > 5) el.feed.lastChild.remove();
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
let totalLaps = 3, countdownT = 0, lightsOutAt = 0, raceT = 0, finishOrder = [], doneT = 0;
let camMode = 'chase', paused = false, difficulty = 0.96;

function resetRace() {
  for (const m of meshes) scene.remove(m);
  cars = []; meshes = []; finishOrder = [];
  const timeTrial = el.diffSel?.value === 'tt' && el.modeSel?.value !== 'championship';   // Rivals: None
  DRIVERS.forEach((d, k) => {
    if (timeTrial && !d.player) return;
    const i = (T.n - Math.round((10 + k * 8) / T.ds)) % T.n;
    const kind = el.vehicleSel?.value === 'bike' ? 'bike' : 'car';
    const c = makeCar(T, i, k % 2 ? 3.5 : -3.5, kind);
    Object.assign(c, {
      drv: { skill: (d.skill || 0.9) * difficulty, lane: (k % 3 - 1) * 0.6 }, name: d.name, player: !!d.player,
      laps: -1, check: true, prevS: c.s, lapStart: 0, lastLap: NaN, best: Infinity,
      finished: false, finishTime: 0, livery: d.livery,
    });
    cars.push(c);
    const m = kind === 'bike' ? buildBikeMesh(d.livery) : buildCarMesh(d.livery);
    c.updMesh = kind === 'bike' ? updateBikeMesh : updateCarMesh;
    scene.add(m); meshes.push(m);
    c.updMesh(m, c);
  });
  player = cars.find((c) => c.player);
  skids?.clear();
  // weather for this race: changeable (rain may come part-way through, ~1 race in 3), dry or wet
  const seedP = params.get('seed');
  weather = createWeather({
    mode: el.weatherSel?.value || 'changeable', seed: seedP ? +seedP : undefined,
    raceSecs: (+el.lapsSel.value || 3) * T.L / 50, chance: params.get('rain') === 'soon' ? 1 : 0.35,
  });
  if (params.get('rain') === 'soon' && weather.plan) { weather.plan.start = 8; weather.plan.end = Infinity; }
  T.wet = weather.wet; T.lineDry = weather.lineDry;
  arcade?.reset(cars);
  el.feed && (el.feed.innerHTML = '');
  raceT = 0;
  world.lights.forEach(setLight(false));
  el.lights.forEach((l) => l.classList.remove('on'));
  ghostReset();
}
const setLight = (on) => (m) => { m.color.set(on ? 0xff1a1a : 0x330000); m.emissive.set(on ? 0xff0000 : 0x000000); };

function startCountdown() {
  champPrepare();   // championship: picks the round's circuit, vehicle and laps (no-op in other modes)
  totalLaps = +el.lapsSel.value || 3;
  difficulty = +el.diffSel.value || 0.96;
  timeMode = el.timeSel.value;
  const wantArcade = el.modeSel.value === 'arcade';
  if (wantArcade !== arcadeOn) { arcadeOn = wantArcade; makeArcade(); }
  if (el.circuitSel.value !== circuit.id) loadCircuit(el.circuitSel.value);
  else resetRace();
  applyTime(0);
  state = 'countdown';
  countdownT = 0;
  lightsOutAt = 5.2 + 0.4 + Math.random() * 1.2;
  el.menu.classList.add('hidden'); el.results.classList.add('hidden');
  el.hud.classList.remove('hidden'); el.lightsBox.classList.remove('hidden');
  el.msg.textContent = '';
  engine.start();
  // commentary hook: new race for the booth
  cmtUI.stop();
  commentary.reset({ cars, T, circuit, totalLaps, weather, arcade: !!arcade, night: (world.sky.state?.night || 0) > 0.5 });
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
        const r = +localStorage.getItem(recordKey);
        if (!r || c.lastLap < r) localStorage.setItem(recordKey, c.lastLap);
      }
    }
    if (c.player) ghostLap(c);   // ghost: save the lap if it is the best, start recording the next
    c.lapStart = raceT;
    if (arcade && c.laps >= 1 && (c.damage || c.wingDamage)) {   // Arcade: quick fix each lap
      c.damage = (c.damage || 0) * 0.5; c.wingDamage = 0; c.wingGone = false;
      if (c.player) flash('Lap repair: wing fixed', 1.4);
    }
    if (c.laps >= totalLaps && !c.finished) {
      c.finished = true; c.finishTime = raceT; finishOrder.push(c);
      if (c.player) { flash(finishOrder.length === 1 ? 'You win!' : `Finished P${finishOrder.length}`, 3); doneT = raceT; }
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
    if (countdownT >= lightsOutAt) {
      state = 'race'; raceT = 0;
      cars.forEach((c) => (c.lapStart = 0));
      flash('GO!', 1);
      setTimeout(() => el.lightsBox.classList.add('hidden'), 900);
    }
    cmtTick(dt);   // commentary hook (intro only; quiet while the lights come on)
    return;
  }
  if (state !== 'race' && state !== 'done') return;
  raceT += dt;
  {
    const ev = weather.update(dt, state === 'race');
    T.wet = weather.wet; T.lineDry = weather.lineDry;
    if (ev === 'rain') flash('Rain! Grip is dropping', 2.4);
    else if (ev === 'clearing') flash('Rain easing: a dry line will form', 2.2);
  }
  const human = readInput(dt);
  for (const c of cars) {
    let inp;
    if (c.player && !AUTO && !c.finished) inp = human;
    else {
      const drv = c.player ? { skill: 0.93, lane: 0 } : c.drv;
      const lane = drv.lane + (arcade ? aiHazardOffset(c, T, arcade, drv.lane) : 0);
      inp = aiInput(c, T, c.finished ? { skill: drv.skill * 0.75, lane } : { ...drv, lane }, cars);
    }
    c.input = inp;
    stepCar(c, inp, dt, T);
    if (state === 'race' && (!c.player || AUTO)) autoRecover(c, T, dt);
    updateLaps(c);
  }
  collideCars(cars, dt);
  ghostRecord();
  if (arcade && state === 'race') {
    arcade.update(dt, cars, raceT);
    for (const c of cars) if ((!c.player || AUTO) && !c.finished && aiItemDecision(c, cars, T, arcade)) arcade.use(c);
    for (const c of cars) {
      if (c.finished) continue;
      const pull = c.player && !AUTO ? !paused && human.fire : aiShootDecision(c, cars, arcade);
      if (pull) arcade.shoot(c);
    }
  }
  cmtTick(dt);   // commentary hook: before impacts are consumed below
  for (const c of cars) {
    if (c.impact) {
      const im = c.impact; c.impact = null;
      fx.impact(im.x ?? c.x, im.z ?? c.z, im.strength || 0.3, c.livery.main);
      if (c.player) fx.shake = Math.min(1.2, fx.shake + (im.strength || 0.3) * 1.4);
    }
    if (c.wingDamage >= 0.9 && !c.wingGone) { c.wingGone = true; fx.parts(c.x + Math.cos(c.h) * 2.8, c.z + Math.sin(c.h) * 2.8, 7, c.livery.main); if (c.player) flash('Front wing gone: expect understeer', 2.5); }
    if (c.kind === 'bike') {
      emitBikeFx(fx, c);
      if (c.player && c.fallen > 0 && !c.crashFlashed) { c.crashFlashed = true; flash('Crash! Remounting...', 2); }
      if (!(c.fallen > 0)) c.crashFlashed = false;
    } else fx.tyre(c);
  }
  if (flashT > 0) { flashT -= dt; if (flashT <= 0) el.msg.textContent = ''; }
  if (player.finished && state === 'race' && raceT - doneT > 4) showResults();
}

function showResults() {
  state = 'done';
  const order = [...cars].sort((a, b) => progress(b) - progress(a));
  const winner = finishOrder[0];
  el.resultsBody.innerHTML = `<tr class="head"><td></td><td>Driver</td><td>Time</td><td>Best lap</td>${arcade ? '<td>Hits</td>' : ''}</tr>` + order.map((c, k) => {
    let gap;
    if (c.finished) gap = c === winner ? fmt(c.finishTime) : `+${(c.finishTime - winner.finishTime).toFixed(3)}s`;
    else gap = `on lap ${Math.min(totalLaps, Math.max(1, c.laps + 1))}`;
    return `<tr class="${c.player ? 'me' : ''}"><td>${k + 1}</td><td><span class="dot" style="background:#${c.livery.main.toString(16).padStart(6, '0')}"></span>${c.name}</td><td>${gap}</td><td>${fmt(c.best)}</td>${arcade ? `<td>${c.hits || 0}</td>` : ''}</tr>`;
  }).join('');
  champResults(order);
  el.results.classList.remove('hidden');
  showRecord();
}

// ---------- camera + HUD ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camInit = false;
function updateCamera(dt) {
  if (camMode === 'free' && freeCam) { camera.position.set(...freeCam.pos); camera.lookAt(...freeCam.at); camera.fov = freeCam.fov || 50; camera.updateProjectionMatrix(); return; }
  const c = player; if (!c) return;
  const hx = Math.cos(c.h), fz = Math.sin(c.h);
  const sp = Math.max(0, c.v);
  const bikeUd = c.kind === 'bike' ? meshes[cars.indexOf(c)]?.userData : null;
  if (camMode === 'cockpit' && bikeUd) {
    if (bikeUd.eyeValid) camera.position.copy(bikeUd.eye);
    else camera.position.set(c.x - hx * 6, 2.5, c.z - fz * 6);
    camera.lookAt(c.x + hx * 30, 0.8, c.z + fz * 30);
    camera.rotateZ(-(bikeUd.camLean || 0) * 0.7);
    camera.fov = 62 + sp * 0.06;
  } else if (camMode === 'cockpit') {
    camera.position.set(c.x - hx * 0.15, 0.92, c.z - fz * 0.15);
    camera.lookAt(c.x + hx * 30, 0.75, c.z + fz * 30);
    camera.fov = 58 + sp * 0.06;
  } else {
    const back = bikeUd ? 5.5 : 7, up = bikeUd ? 2.0 : 2.2;
    const want = new THREE.Vector3(c.x - hx * back, up, c.z - fz * back);
    const look = new THREE.Vector3(c.x + hx * 6, 1.0, c.z + fz * 6);
    const k = camInit ? 1 - Math.exp(-dt * 9) : 1;
    camPos.lerp(want, k); camLook.lerp(look, camInit ? 1 - Math.exp(-dt * 14) : 1);
    camInit = true;
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    camera.fov = 62 + sp * 0.17;
  }
  if (fx && fx.shake > 0) {
    const a = fx.shake * 0.12;
    camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a; camera.position.z += (Math.random() - 0.5) * a;
  }
  // kerb rumble
  if (c.kerb && sp > 10) camera.position.y += (Math.random() - 0.5) * 0.03;
  camera.updateProjectionMatrix();
}

function updateHud() {
  if (el.wx) {
    const lbl = weather.rain > 0.12 ? 'Rain' : weather.label();
    el.wx.textContent = lbl === 'Dry' && !weather.plan ? '' : `${lbl === 'Rain' ? '☂' : lbl === 'Dry' ? '☁' : '💧'} ${lbl}${weather.wet > 0.08 && weather.lineDry > 0.5 ? ': dry line' : ''}`;
    el.wx.className = lbl === 'Dry' ? '' : 'wet';
  }
  const c = player; if (!c) return;
  const order = [...cars].sort((a, b) => progress(b) - progress(a));
  el.pos.innerHTML = `${order.indexOf(c) + 1}<small>/${cars.length}</small>`;
  el.lap.innerHTML = `${Math.min(totalLaps, Math.max(1, c.laps + 1))}<small>/${totalLaps}</small>`;
  el.cur.textContent = state === 'race' && !c.finished ? fmt(raceT - c.lapStart) : fmt(NaN);
  el.last.textContent = fmt(c.lastLap);
  el.best.textContent = fmt(c.best);
  el.speed.textContent = Math.round(Math.abs(c.v) * 3.6);
  const g = gearAndRpm(c.v);
  el.gear.textContent = c.v < -0.3 ? 'R' : g.gear;
  const it = arcade && c.item && Arcade.ITEMS[c.item];
  el.item.innerHTML = arcade ? (it ? `<span class="ic">${it.icon}</span>${it.name}${c.itemCount > 1 ? ' ×' + c.itemCount : ''}<small>X / Shift to use</small>` : '<span class="ic">·</span>No item<small>drive through a drone</small>') : '';
  el.item.style.borderColor = it ? it.color : '';
  el.item.classList.toggle('hidden', !arcade);
  el.hud.classList.toggle('arcade', !!arcade);   // touch Fire and Item buttons show only in Arcade
  el.ammo.classList.toggle('hidden', !arcade);
  if (arcade) {
    const n = c.ammo ?? Arcade.GUN.ammo, max = Arcade.GUN.ammo;
    const cold = state === 'race' && raceT < Arcade.GUN.safe;
    el.ammo.innerHTML = `<span class="bars">${'<i class="on"></i>'.repeat(n)}${'<i></i>'.repeat(Math.max(0, max - n))}</span>` +
      `<b>${n}</b><small>${cold ? `guns live in ${Math.ceil(Arcade.GUN.safe - raceT)}` : n ? 'F / Ctrl to fire' : 'reloads next lap'}</small>`;
    el.ammo.classList.toggle('empty', n === 0);
  }
  const dmg = Math.round((c.damage || 0) * 100);
  el.damage.textContent = dmg ? `Damage ${dmg}%${(c.wingDamage || 0) >= 0.9 ? ' · no front wing' : ''}` : '';
  el.damage.classList.toggle('bad', dmg >= 40);
  engine.update(g.rpm, (c.input?.throttle || (state === 'countdown' ? 0.3 : 0)), state === 'race' || state === 'countdown');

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
  ghost.mesh = ghostify(THREE, ghost.kind === 'bike' ? buildBikeMesh(player.livery) : buildCarMesh(player.livery));
  ghost.mesh.visible = false;
  scene.add(ghost.mesh);
}
function ghostReset() {
  ghostDropMesh();
  ghost.kind = player?.kind === 'bike' ? 'bike' : 'car';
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
  if (pose) { pose.t = raceT; (ghost.kind === 'bike' ? updateBikeMesh : updateCarMesh)(ghost.mesh, pose); }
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
// Mode "Championship": every circuit in CIRCUITS order (or 4 of them for a short season), Grand Prix rules, points
// for every finishing position (the table scales with the grid size), saved in localStorage.
const cEl = { box: $('champ'), status: $('champ-status'), len: $('champ-len'), cont: $('champ-continue'), fresh: $('champ-new'), results: $('champ-results'), next: $('champ-next'), again: $('again') };
let season = (() => { try { return loadSeason(localStorage, CIRCUITS.map((c) => c.id)); } catch { return null; } })();
let champRace = false, champApplied = false;
if (cEl.len?.options[0]) cEl.len.options[0].textContent = `Full season: ${CIRCUITS.length} races`;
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
      `You: P${me + 1}, ${tab[me]?.points || 0} pts · ${season.vehicle === 'bike' ? 'Superbikes' : 'Single-seaters'}, ${season.laps} laps`;
  } else if (season) {
    cEl.status.textContent = `Last season's champion: ${standings(season)[0].name}. Start a new season.`;
  } else cEl.status.textContent = 'Race every circuit in turn under Grand Prix rules. Points for each finishing position; the season is saved in this browser.';
}
function champNew() {
  const diff = +el.diffSel.value;
  season = newSeason({
    circuits: CIRCUITS.map((c) => c.id), drivers: DRIVERS.map((d) => ({ name: d.name, color: d.livery.main, player: !!d.player })),
    short: cEl.len?.value === 'short', vehicle: el.vehicleSel.value === 'bike' ? 'bike' : 'car',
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

// ---------- keys, buttons ----------
function handleKeys() {
  const p = takePressed();
  if (p.has('Enter') && (state === 'menu' || state === 'done')) startCountdown();
  if ((p.has('KeyX') || p.has('ShiftLeft') || p.has('ShiftRight')) && state === 'race' && !paused && arcade && player && !player.finished) arcade.use(player);
  if (p.has('KeyC')) camMode = camMode === 'chase' ? 'cockpit' : 'chase';
  if (p.has('KeyM')) cmtUI.onMute(engine.toggleMute());
  if (p.has('KeyV')) flash(cmtUI.toggleCaptions() ? 'Commentary captions on' : 'Commentary captions off', 1.2);
  if (p.has('KeyP') || p.has('Escape')) {
    if (state === 'race') { paused = !paused; el.pause.classList.toggle('hidden', !paused); cmtUI.pause(paused); }
  }
  if (p.has('KeyR') && state === 'race' && player && !player.finished) {
    const i = player.idx;
    if (player.kind === 'bike') remount(player, T); else Object.assign(player, { x: T.px[i], z: T.pz[i], h: T.ang[i], v: 0, vy: 0, yawRate: 0, steer: 0, lat: 0 });
  }
}
$('start').addEventListener('click', startCountdown);
$('again').addEventListener('click', startCountdown);
$('to-menu').addEventListener('click', () => {
  champMenu();
  state = 'menu'; cmtUI.stop(); el.results.classList.add('hidden'); el.menu.classList.remove('hidden'); el.hud.classList.add('hidden');
});
$('resume').addEventListener('click', () => { paused = false; el.pause.classList.add('hidden'); cmtUI.pause(false); });
$('sound')?.addEventListener('click', () => cmtUI.onMute(engine.toggleMute()));
$('quit')?.addEventListener('click', () => {
  paused = false; state = 'menu'; cmtUI.stop();
  el.pause.classList.add('hidden'); el.hud.classList.add('hidden'); el.lightsBox.classList.add('hidden');
  el.menu.classList.remove('hidden'); el.msg.textContent = '';
  engine.update(0, 0, false);
  resetRace();
});

// ---------- main loop ----------
el.circuitSel.innerHTML = CIRCUITS.map((c) => `<option value="${c.id}">${c.name} (${c.region})</option>`).join('');
const savedCircuit = params.get('circuit') || (() => { try { return localStorage.getItem('apex-line-circuit'); } catch { return null; } })();
el.circuitSel.value = CIRCUITS.some((c) => c.id === savedCircuit) ? savedCircuit : CIRCUITS[0].id;
if (params.get('time')) el.timeSel.value = params.get('time');
if (params.get('mode')) el.modeSel.value = params.get('mode');
champMenu();
if (params.get('vehicle')) el.vehicleSel.value = params.get('vehicle');
if (params.get('weather') && el.weatherSel) el.weatherSel.value = params.get('weather');
el.vehicleSel.addEventListener('change', () => { if (state === 'menu') resetRace(); });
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
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.max(0, Math.min(0.1, (now - last) / 1000));   // the first rAF time can be earlier than last
  last = now;
  handleKeys();
  if (!paused) {
    acc += real * TIME_SCALE;
    let steps = 0;
    while (acc >= STEP && steps < 240 * TIME_SCALE) { update(STEP); acc -= STEP; steps++; }
  }
  cars.forEach((c, k) => c.updMesh(meshes[k], c));
  if (state === 'menu' && camMode !== 'free') {
    // slow orbit around the grid as an attract screen
    menuOrbit += real * 0.15;
    const c = player;
    camera.position.set(c.x + Math.cos(menuOrbit) * 16, 4.5, c.z + Math.sin(menuOrbit) * 16);
    camera.lookAt(c.x + T.tx[0] * 10, 0.8, c.z + T.tz[0] * 10);
    camera.fov = 55; camera.updateProjectionMatrix();
  } else {
    updateCamera(real);
    updateHud();
  }
  ghostFrame();
  if (!paused) { applyTime(real * TIME_SCALE); fx.update(real * TIME_SCALE); }
  {
    // the crowd jumps for the start lights, the first laps and the finish
    let e = 0.25;
    if (state === 'countdown') e = 0.7;
    else if (state === 'race' && raceT < 6) e = 1;
    else if (state === 'done' || (player && player.finished)) e = 1;
    else if (flashT > 0) e = 0.6;
    world.setExcite(e);
  }
  world.update(real, player);
  if (!paused && (state === 'race' || state === 'done')) {
    for (const c of cars) skids.add(c, real * TIME_SCALE);
    // timing tower by the pits: running order, refreshed once a second
    towerT -= real;
    if (towerT <= 0 && world.setTower) {
      towerT = 1;
      const order = [...cars].sort((a, b) => progress(b) - progress(a));
      const lead = order[0];
      world.setTower(order.map((c, k) => {
        const nm = c.name.split(' ').pop().toUpperCase().slice(0, 8);
        if (k === 0) return `${nm}  L${Math.max(1, Math.min(totalLaps, c.laps + 1))}`;
        const gap = c.finished && lead.finished ? c.finishTime - lead.finishTime : (progress(lead) - progress(c)) / Math.max(20, c.v || 20);
        return `${nm}  +${gap.toFixed(1)}`;
      }));
    }
  }
  skids.update();
  people.update(paused ? 0 : real, cars);
  {
    // weather visuals: rain, darker sky, wet road, spray, rain lights, umbrellas in the stands
    const night = world.sky.state.night || 0;
    rainFx.update(paused ? 0 : real, camera, weather.rain, 1 - 0.8 * night);
    world.sky.setOvercast?.(weather.overcast);
    world.setWet?.(weather.wet * (1 - 0.35 * weather.lineDry));
    fx.setWet?.(weather.wet);
    setRainLights?.(weather.rain > 0.1 || weather.wet > 0.5, night);
    setCrowdRain(weather.rain);
    post.rain = camMode === 'cockpit' ? weather.rain : 0;
  }
  post.night = world.sky.state.night || 0;
  const kmh = player && state === 'race' ? Math.max(0, player.v) * 3.6 : 0;
  post.render(scene, camera, { speed: Math.min(1, Math.max(0, (kmh - 190) / 140)), t: now / 1000 });
  frameMs = frameMs * 0.9 + (performance.now() - now) * 0.1;
  if (autoTick(real * 1000)) { applyQuality(); el.qualitySel && (el.qualitySel.title = `Auto: ${quality().level}`); }
}
requestAnimationFrame(frame);

// Test / debug options: ?auto (computer drives you), ?ts=N (speed up time), ?autostart, ?cam=cockpit, ?laps=N, ?debug
if (params.get('laps')) el.lapsSel.value = params.get('laps');
if (params.get('cam') === 'cockpit') camMode = 'cockpit';
if (params.has('autostart')) startCountdown();
if (params.has('debug')) {
  const pre = document.createElement('pre');
  pre.id = 'dbg'; pre.style.cssText = 'position:fixed;left:250px;bottom:10px;color:#fff;font:11px monospace;margin:0;pointer-events:none';
  document.body.appendChild(pre);
  setInterval(() => {
    pre.textContent = JSON.stringify({ state, t: +raceT.toFixed(1), cars: cars.map((c) => [c.name, c.laps, +c.v.toFixed(1), +c.lat.toFixed(1), c.finished]) });
  }, 250);
}

// Test / debug hook
window.__apex = {
  get state() { return state; }, get cars() { return cars; }, get T() { return T; },
  get circuit() { return circuit; }, get fans() { return world.fans; }, circuits: CIRCUITS.map((c) => c.id),
  load: (id) => { el.circuitSel.value = id; loadCircuit(id); },
  setTime: (m) => { el.timeSel.value = m; timeMode = m; applyTime(0); },
  start: (laps) => { if (laps) el.lapsSel.value = String(laps); startCountdown(); },
  setCam: (m) => (camMode = m),
  view: (pos, at, fov) => { freeCam = { pos, at, fov }; camMode = 'free'; },  // debug: fixed camera for screenshots
  setAuto: (on) => (AUTO = on),
  get arcade() { return arcade; },
  fire: () => arcade && player && arcade.use(player),
  shoot: () => arcade && player && arcade.shoot(player),
  get ammo() { return player?.ammo; },
  give: (id) => { if (player) { player.item = id; player.itemCount = Arcade.ITEMS[id]?.shots || 1; } },
  setMode: (m) => { el.modeSel.value = m; },
  setVehicle: (v) => { el.vehicleSel.value = v; },
  get player() { return player; },
  get quality() { return { ...quality(), frameMs }; },
  get weather() { return weather; },
  get post() { return post; }, get scene() { return scene; }, get renderer() { return renderer; },
  setQuality: (q) => { setQuality(q); loadCircuit(circuit.id); },
  // ghost + championship
  get ghost() { return { has: !!ghost.best, time: ghost.best?.time, frames: ghost.best?.frames.length, key: ghost.key, visible: !!ghost.mesh?.visible, delta: gEl.delta?.textContent, deltaClass: gEl.delta?.className, saved: ghost.saved, lastBytes: ghost.lastBytes, storeBytes: ghostStore ? ghostBytes(ghostStore) : 0, recording: ghost.recording, recFrames: ghost.rec?.frames.length }; },
  get ghostMesh() { return ghost.mesh; },
  setGhost: (v) => { if (gEl.sel) gEl.sel.value = v; },
  get season() { return season; },
  newSeason: () => champNew(),
  // commentary: log of every line said this race ({ t, speaker, name, text, bank, pri, lap })
  get commentary() { return commentary.log; },
  setCommentary: (m) => cmtUI.setMode(m),
  get commentaryMode() { return cmtUI.mode; },
};
