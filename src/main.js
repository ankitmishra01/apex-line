import * as THREE from '../vendor/three.module.js';
import { buildTrack } from './track.js';
import { makeCar, stepCar, collideCars } from './physics.js';
import { aiInput } from './ai.js';
import { buildCarMesh, updateCarMesh } from './carMesh.js';
import { buildWorld } from './world.js';
import { readInput, takePressed } from './input.js';
import { Engine, gearAndRpm } from './audio.js';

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
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.getElementById('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.15, 2500);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

const T = buildTrack();
const world = buildWorld(scene, T);
const engine = new Engine();

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const el = {
  pos: $('pos'), lap: $('lap'), cur: $('cur'), last: $('last'), best: $('best'), speed: $('speed'), gear: $('gear'),
  lights: [...document.querySelectorAll('#lights i')], lightsBox: $('lights'), msg: $('msg'),
  menu: $('menu'), results: $('results'), resultsBody: $('results-body'), pause: $('pause'),
  map: $('map'), lapsSel: $('laps'), diffSel: $('difficulty'), recordLine: $('record'), hud: $('hud'),
};
const fmt = (t) => {
  if (!isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
};
const recordKey = 'apex-line-best-lap';
const showRecord = () => {
  const r = +localStorage.getItem(recordKey);
  el.recordLine.textContent = r ? `Your best lap: ${fmt(r)}` : 'No lap record yet';
};
showRecord();

// ---------- minimap ----------
const mapCtx = el.map.getContext('2d');
const mapBase = document.createElement('canvas');
const MAPW = el.map.width, MAPH = el.map.height;
let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
for (let i = 0; i < T.n; i++) {
  minX = Math.min(minX, T.px[i]); maxX = Math.max(maxX, T.px[i]);
  minZ = Math.min(minZ, T.pz[i]); maxZ = Math.max(maxZ, T.pz[i]);
}
const mScale = Math.min((MAPW - 24) / (maxX - minX), (MAPH - 24) / (maxZ - minZ));
const mx = (x) => 12 + (x - minX) * mScale + ((MAPW - 24) - (maxX - minX) * mScale) / 2;
const mz = (z) => 12 + (z - minZ) * mScale + ((MAPH - 24) - (maxZ - minZ) * mScale) / 2;
mapBase.width = MAPW; mapBase.height = MAPH;
{
  const c = mapBase.getContext('2d');
  c.lineJoin = 'round';
  c.beginPath();
  for (let i = 0; i <= T.n; i++) { const k = i % T.n; i ? c.lineTo(mx(T.px[k]), mz(T.pz[k])) : c.moveTo(mx(T.px[k]), mz(T.pz[k])); }
  c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 5; c.stroke();
  c.strokeStyle = '#2a2d33'; c.lineWidth = 3; c.stroke();
  c.fillStyle = '#fff'; c.fillRect(mx(T.px[0]) - 1.5, mz(T.pz[0]) - 6, 3, 12);
}

// ---------- race state ----------
let state = 'menu';
let cars = [], meshes = [], player = null;
let totalLaps = 3, countdownT = 0, lightsOutAt = 0, raceT = 0, finishOrder = [], doneT = 0;
let camMode = 'chase', paused = false, difficulty = 0.96;

function resetRace() {
  for (const m of meshes) scene.remove(m);
  cars = []; meshes = []; finishOrder = [];
  DRIVERS.forEach((d, k) => {
    const i = (T.n - Math.round((10 + k * 8) / T.ds)) % T.n;
    const c = makeCar(T, i, k % 2 ? 3.5 : -3.5);
    Object.assign(c, {
      drv: { skill: (d.skill || 0.9) * difficulty, lane: (k % 3 - 1) * 0.6 }, name: d.name, player: !!d.player,
      laps: -1, check: true, prevS: c.s, lapStart: 0, lastLap: NaN, best: Infinity,
      finished: false, finishTime: 0, livery: d.livery,
    });
    cars.push(c);
    const m = buildCarMesh(d.livery);
    scene.add(m); meshes.push(m);
    updateCarMesh(m, c);
  });
  player = cars.find((c) => c.player);
  raceT = 0;
  world.lights.forEach(setLight(false));
  el.lights.forEach((l) => l.classList.remove('on'));
}
const setLight = (on) => (m) => { m.color.set(on ? 0xff1a1a : 0x330000); m.emissive.set(on ? 0xff0000 : 0x000000); };

function startCountdown() {
  totalLaps = +el.lapsSel.value || 3;
  difficulty = +el.diffSel.value || 0.96;
  resetRace();
  state = 'countdown';
  countdownT = 0;
  lightsOutAt = 5.2 + 0.4 + Math.random() * 1.2;
  el.menu.classList.add('hidden'); el.results.classList.add('hidden');
  el.hud.classList.remove('hidden'); el.lightsBox.classList.remove('hidden');
  el.msg.textContent = '';
  engine.start();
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
    c.lapStart = raceT;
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
    return;
  }
  if (state !== 'race' && state !== 'done') return;
  raceT += dt;
  const human = readInput(dt);
  for (const c of cars) {
    let inp;
    if (c.player && !AUTO && !c.finished) inp = human;
    else {
      const drv = c.player ? { skill: 0.93, lane: 0 } : c.drv;
      inp = aiInput(c, T, c.finished ? { skill: drv.skill * 0.75, lane: drv.lane } : drv, cars);
    }
    c.input = inp;
    stepCar(c, inp, dt, T);
    updateLaps(c);
  }
  collideCars(cars);
  if (flashT > 0) { flashT -= dt; if (flashT <= 0) el.msg.textContent = ''; }
  if (player.finished && state === 'race' && raceT - doneT > 4) showResults();
}

function showResults() {
  state = 'done';
  const order = [...cars].sort((a, b) => progress(b) - progress(a));
  const winner = finishOrder[0];
  el.resultsBody.innerHTML = '<tr class="head"><td></td><td>Driver</td><td>Time</td><td>Best lap</td></tr>' + order.map((c, k) => {
    let gap;
    if (c.finished) gap = c === winner ? fmt(c.finishTime) : `+${(c.finishTime - winner.finishTime).toFixed(3)}s`;
    else gap = `on lap ${Math.min(totalLaps, Math.max(1, c.laps + 1))}`;
    return `<tr class="${c.player ? 'me' : ''}"><td>${k + 1}</td><td><span class="dot" style="background:#${c.livery.main.toString(16).padStart(6, '0')}"></span>${c.name}</td><td>${gap}</td><td>${fmt(c.best)}</td></tr>`;
  }).join('');
  el.results.classList.remove('hidden');
  showRecord();
}

// ---------- camera + HUD ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camInit = false;
function updateCamera(dt) {
  const c = player; if (!c) return;
  const fx = Math.cos(c.h), fz = Math.sin(c.h);
  const sp = Math.max(0, c.v);
  if (camMode === 'cockpit') {
    camera.position.set(c.x + fx * 0.62, 1.17, c.z + fz * 0.62);
    camera.lookAt(c.x + fx * 30, 0.9, c.z + fz * 30);
    camera.fov = 72 + sp * 0.08;
  } else {
    const want = new THREE.Vector3(c.x - fx * 8.2, 2.7, c.z - fz * 8.2);
    const look = new THREE.Vector3(c.x + fx * 6, 1.1, c.z + fz * 6);
    const k = camInit ? 1 - Math.exp(-dt * 9) : 1;
    camPos.lerp(want, k); camLook.lerp(look, camInit ? 1 - Math.exp(-dt * 14) : 1);
    camInit = true;
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    camera.fov = 62 + sp * 0.17;
  }
  camera.updateProjectionMatrix();
  world.sun.position.set(c.x + 60, 120, c.z + 40);
  world.sun.target.position.set(c.x, 0, c.z);
}

function updateHud() {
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

// ---------- keys, buttons ----------
function handleKeys() {
  const p = takePressed();
  if (p.has('Enter') && (state === 'menu' || state === 'done')) startCountdown();
  if (p.has('KeyC')) camMode = camMode === 'chase' ? 'cockpit' : 'chase';
  if (p.has('KeyM')) engine.toggleMute();
  if (p.has('KeyP') || p.has('Escape')) {
    if (state === 'race') { paused = !paused; el.pause.classList.toggle('hidden', !paused); }
  }
  if (p.has('KeyR') && state === 'race' && player && !player.finished) {
    const i = player.idx;
    Object.assign(player, { x: T.px[i], z: T.pz[i], h: T.ang[i], v: 0, steer: 0, lat: 0 });
  }
}
$('start').addEventListener('click', startCountdown);
$('again').addEventListener('click', startCountdown);
$('to-menu').addEventListener('click', () => {
  state = 'menu'; el.results.classList.add('hidden'); el.menu.classList.remove('hidden'); el.hud.classList.add('hidden');
});
$('resume').addEventListener('click', () => { paused = false; el.pause.classList.add('hidden'); });

// ---------- main loop ----------
resetRace();
el.hud.classList.add('hidden');
let last = performance.now(), acc = 0, menuOrbit = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  handleKeys();
  if (!paused) {
    acc += real * TIME_SCALE;
    let steps = 0;
    while (acc >= STEP && steps < 240 * TIME_SCALE) { update(STEP); acc -= STEP; steps++; }
  }
  cars.forEach((c, k) => updateCarMesh(meshes[k], c));
  if (state === 'menu') {
    // slow orbit around the grid as an attract screen
    menuOrbit += real * 0.15;
    const c = player;
    camera.position.set(c.x + Math.cos(menuOrbit) * 16, 4.5, c.z + Math.sin(menuOrbit) * 16);
    camera.lookAt(c.x + T.tx[0] * 10, 0.8, c.z + T.tz[0] * 10);
    camera.fov = 55; camera.updateProjectionMatrix();
    world.sun.position.set(c.x + 60, 120, c.z + 40); world.sun.target.position.set(c.x, 0, c.z);
  } else {
    updateCamera(real);
    updateHud();
  }
  renderer.render(scene, camera);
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
  get state() { return state; }, get cars() { return cars; }, T,
  start: (laps) => { if (laps) el.lapsSel.value = String(laps); startCountdown(); },
  setCam: (m) => (camMode = m),
  setAuto: (on) => (AUTO = on),
  get player() { return player; },
};
