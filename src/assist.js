// Driving aids for the player only: a racing line on the road coloured by the speed you need, corner coaching
// (brake point chevrons, apex dot, a compact HUD hint), overtake / slipstream cues and an Arcade "Fire now" tip.
// Levels: 'full' (Easy), 'light' (Medium, time trial), 'off' (Hard). Nothing here touches the computer drivers
// or the physics; the only thing that can change the car is assistInput() (traction control on Light; on Full
// also ABS, a stability aid and a little brake when you arrive far too fast), which main.js applies to the
// player's own keys and pad only.
//
//   const a = createAssist(scene, T, { hud });   // hud: an element for the hint (optional: none in Node)
//   a.setLevel('full'); a.update(player, cars, dt, { active, arcade, raceT, touch }); a.clear();
import * as THREE from '../vendor/three.module.js';
import { P, brakeDecel } from './physics.js';
import { nextCorner } from './ai.js';
import { GUN } from './items.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const LEVELS = ['off', 'light', 'full'];

// Level from the menu setting ('auto' | 'full' | 'light' | 'off') and the Rivals value ('0.9', '0.96', '1', 'tt').
export function levelFor(setting, difficulty) {
  if (setting === 'full' || setting === 'light' || setting === 'off') return setting;
  if (difficulty === 'tt') return 'light';
  const d = +difficulty;
  if (!(d > 0)) return 'light';
  return d <= 0.92 ? 'full' : d < 0.99 ? 'light' : 'off';
}
// ?assist=full|light|off (anything else: null, so the menu setting stands)
export const parseAssist = (v) => (v === 'full' || v === 'light' || v === 'off' || v === 'auto' ? v : null);

// ---------- speed profile for the player's vehicle ----------
// Same method as ai.js speedProfile (corner speed from grip, braking zones from the brakes at S.AI_BRAKE), with the
// grip scaled by rain (g), an optional track grip T.mu (ice) and gravity T.gF / T.g (space circuits; optional).
const profiles = new WeakMap();
export function gripOf(T, S = P) {
  const wet = T.wet > 0 ? 1 - (S.WET_MU ?? (S.KIND === 'bike' ? 0.3 : 0.27)) * 1.12 * T.wet * (1 - 0.6 * (T.lineDry || 0)) : 1;
  return wet * (typeof T.mu === 'number' && T.mu > 0 ? T.mu : 1);   // a per-sample T.mu (ice) is applied in profileFor
}
export const gravityOf = (T) => (T.gravity > 0 ? T.gravity : T.gF > 0 ? T.gF : T.g > 0 ? T.g / 9.81 : 1);   // T.gravity: space circuits
export function profileFor(T, S = P) {
  const grip = Math.round(gripOf(T, S) * 50) / 50, gF = Math.round(gravityOf(T) * 50) / 50;
  let m = profiles.get(T);
  if (!m) { m = new Map(); profiles.set(T, m); }
  const key = `${S.KIND || 'car'}|${grip}|${gF}`;
  let vm = m.get(key);
  if (vm) return vm;
  const n = T.n, mu = S.MU * 0.96 * grip, G = S.G * gF, sm = Array.isArray(T.mu) || ArrayBuffer.isView(T.mu) ? T.mu : null;   // sm: polished ice
  vm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const mi = sm ? mu * sm[i] : mu, den = Math.abs(T.curvS[i]) * 0.9 - mi * S.DF;
    vm[i] = den <= 0 ? S.VTOP : Math.min(S.VTOP, Math.sqrt((mi * G) / den));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = (i + 1) % n;
      const v2 = vm[j] ** 2 + 2 * brakeDecel(vm[j], S) * grip * (sm ? sm[j] : 1) * gF * (S.AI_BRAKE ?? 0.8) * T.ds;
      if (vm[i] ** 2 > v2) vm[i] = Math.sqrt(v2);
    }
  }
  if (m.size > 24) m.clear();
  m.set(key, vm);
  return vm;
}
// Braking distance (m) from v down to vc with the planning brakes (pure; for tests and the hint).
export function brakingDistance(v, vc, S = P, grip = 1) {
  let d = 0;
  for (let u = Math.max(vc, 0); u < v; u += 0.5) {
    const du = Math.min(0.5, v - u), um = u + du / 2;
    d += (um * du) / (brakeDecel(um, S) * grip * (S.AI_BRAKE ?? 0.8));
  }
  return d;
}

// Colour of the line at a point whose target speed is vk, for a player doing v. 0 green, 1 amber, 2 red.
export function colourFor(v, vk, vtop) {
  if (vk >= vtop * 0.95) return 0;
  if (v > vk + 1.5) return 2;
  if (v > vk - 6) return 1;
  return 0;
}

// Corner runs, numbered like the menu map (turn 1 is the first run of real curvature after the line).
function turnTable(T) {
  const n = T.n, turn = new Int16Array(n);
  let k0 = 0; while (k0 < n && Math.abs(T.curvS[k0]) > 0.0016) k0++;
  let num = 0, inC = false;
  for (let jj = 0; jj < n; jj++) {
    const i = (k0 + jj) % n, a = Math.abs(T.curvS[i]);
    if (a > 0.0065) { if (!inC) { inC = true; num++; } }
    else if (a < 0.003) inC = false;
    if (inC) turn[i] = num;
  }
  return turn;
}

const COL = [[0.22, 0.92, 0.42], [1, 0.72, 0.12], [1, 0.2, 0.16]];
const SEG = 128;           // ribbon segments (one track sample each, ~2 m)
const MARGIN = 0.97;       // the hints keep a little in hand

const roomBeside = (T, ahead, sd) => (sd > 0 ? T.hw - 1.6 - ahead.lat : ahead.lat + T.hw - 1.6);

export function createAssist(scene, T, opts = {}) {
  const hud = opts.hud || null;
  const turnOf = turnTable(T);
  let level = 'off', group = null, ribbon = null, chev = null, board = null, apex = null, pos = null, col = null;
  const st = {
    level: 'off', colour: 0, colourName: 'green', brakeIn: null, brakeLen: null, target: null, turn: 0,
    overtake: null, fire: false, hint: null, brakeHelp: 0, tc: 0, abs: 0, esc: 0,
  };
  // hint debounce: the shown hint stays at least MIN_SHOW s; a new one must be wanted for SWITCH_T s first
  // keys are numbers (kind * 1e5 + corner index) so the per-frame path allocates nothing; text is rebuilt only on change
  const H = { key: 0, text: '', cls: '', pri: 0, age: 0, cand: 0, candT: 0, domText: null, domCls: null, memo: { kind: -1, a: 0, b: 0, touch: false, ot: '', text: '' } };
  const cand = { key: 0, kind: 0, a: 0, b: 0, cls: '', pri: 0 };
  const hintOut = { key: 0, text: '', cls: '' };
  const K = { BRAKE: 1, BRAKEIN: 2, TURNIN: 3, EXIT: 4, OT: 5, FIRE: 6 };
  const ot = { kind: '', side: 0, turn: 0, text: '', tk: '' };
  let fireTouch = false;
  const coach = { j: -1, exitT: 0, exitTurn: 0 };
  const inp = { throttle: 0, brake: 0, steer: 0, fire: false };
  let pulse = 0;

  function build() {
    if (group) return;
    group = new THREE.Group(); group.name = 'assist'; group.userData.assist = true;
    // racing line: independent quads (crisp dashes on Light), positions and colours rewritten in place
    const g = new THREE.BufferGeometry();
    pos = new Float32Array(SEG * 4 * 3); col = new Float32Array(SEG * 4 * 4);
    const idx = new Uint16Array(SEG * 6);
    for (let s = 0; s < SEG; s++) idx.set([s * 4, s * 4 + 2, s * 4 + 1, s * 4 + 1, s * 4 + 2, s * 4 + 3], s * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    const lineMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    ribbon = new THREE.Mesh(g, lineMat);
    ribbon.frustumCulled = false; ribbon.renderOrder = 3;
    // brake point: three chevrons flat on the road, pointing the way you drive (+x = along the track, +z = right)
    const cg = new THREE.BufferGeometry(), cp = [], ci = [];
    for (let k = 0; k < 3; k++) {
      const u0 = -k * 1.5, b = cp.length / 3;
      for (const [u, w] of [[0.55, 0], [-0.3, 1.5], [-0.8, 1.5], [0.05, 0], [-0.8, -1.5], [-0.3, -1.5]]) cp.push(u + u0, 0, w);
      ci.push(b, b + 1, b + 3, b + 1, b + 2, b + 3, b, b + 3, b + 5, b + 3, b + 4, b + 5);
    }
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); cg.setIndex(ci);
    chev = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, depthWrite: false, toneMapped: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
    chev.renderOrder = 4; chev.visible = false;
    // brake board: an upright red board with white bars at the track edge, facing the driver (reads from far away,
    // where flat road markings shrink to nothing). Local +x along the track, +y up, +z to the right.
    const bp = [], bc = [], bi = [];
    const quad = (x, y0, y1, z0, z1, c) => {
      const b = bp.length / 3;
      bp.push(x, y0, z0, x, y0, z1, x, y1, z0, x, y1, z1);
      for (let k = 0; k < 4; k++) bc.push(c[0], c[1], c[2]);
      bi.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    };
    const RED = [1, 0.16, 0.12], WHITE = [1, 1, 1], GREY = [0.35, 0.37, 0.4];
    quad(0.02, 0, 1.2, -0.08, 0.08, GREY);
    quad(0, 1.1, 3.5, -1.2, 1.2, RED);
    for (const y of [1.55, 2.15, 2.75]) quad(-0.02, y, y + 0.3, -0.9, 0.9, WHITE);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3));
    bg.setIndex(bi);
    board = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
    board.visible = false;
    // apex: an amber dot on the line
    const ag = new THREE.CircleGeometry(0.65, 20); ag.rotateX(-Math.PI / 2);
    apex = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0xffb21f, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
    apex.renderOrder = 4; apex.visible = false;
    for (const m of [ribbon, chev, board, apex]) { m.userData.assist = true; m.castShadow = m.receiveShadow = false; group.add(m); }
    group.visible = false;
    scene.add(group);
  }
  function clear() {
    if (group) {
      scene.remove(group);
      for (const m of [ribbon, chev, board, apex]) { m.geometry.dispose(); m.material.dispose(); }
    }
    group = ribbon = chev = board = apex = pos = col = null;
    showHint(null, 0, true);
  }
  function hide() {
    if (group) group.visible = false;
    showHint(null, 0, true);
    st.hint = null; st.overtake = null; st.fire = false;
  }
  function setLevel(l) {
    level = LEVELS.includes(l) ? l : 'off';
    st.level = level;
    coach.j = -1; coach.exitT = 0;
    hide();
  }

  // ---------- HUD hint ----------
  function hintText(c) {   // only called when the shown hint or its numbers change
    const m = H.memo;
    if (m.kind === c.kind && m.a === c.a && m.b === c.b && m.touch === fireTouch && m.ot === ot.tk) return m.text;
    m.kind = c.kind; m.a = c.a; m.b = c.b; m.touch = fireTouch; m.ot = ot.tk;
    m.text = hintTextNew(c);
    return m.text;
  }
  function hintTextNew(c) {
    const tName = c.b ? `Turn ${c.b}` : 'The corner';
    switch (c.kind) {
      case K.BRAKE: return `Brake → ${c.a} km/h`;
      case K.BRAKEIN: return `${tName} · Brake in ${Math.floor(c.a / 1000)} m → ${c.a % 1000} km/h`;
      case K.TURNIN: return `Turn in · ${c.a} km/h`;
      case K.EXIT: return 'On throttle';
      case K.OT: return ot.text;
      case K.FIRE: return fireTouch ? 'Fire now: tap FIRE' : 'Fire now (F)';
    }
    return '';
  }
  function showHint(c, dt, now) {   // c: the candidate (cand) or null
    if (now) { H.key = 0; H.text = ''; H.cls = ''; H.pri = 0; H.age = 0; H.cand = 0; H.candT = 0; H.memo.kind = -1; }
    else {
      H.age += dt;
      const want = c ? c.key : 0;
      if (want === H.key) { H.cand = 0; if (c) { H.text = hintText(c); H.cls = c.cls; } }
      else {
        if (want === H.cand) H.candT += dt; else { H.cand = want; H.candT = 0; }
        const urgent = c && c.pri >= 3 && H.pri < 3;   // a brake-now cue cuts in at once
        if (urgent || (H.candT >= (c ? 0.2 : 0.45) && H.age >= (H.key ? 0.9 : 0))) {
          H.key = want; H.text = c ? hintText(c) : ''; H.cls = c ? c.cls : ''; H.pri = c ? c.pri : 0; H.age = 0; H.cand = 0; H.candT = 0;
        }
      }
    }
    if (H.key) { hintOut.key = H.key; hintOut.text = H.text; hintOut.cls = H.cls; st.hint = hintOut; } else st.hint = null;
    if (!hud) return;
    const text = H.key ? H.text : '';
    if (text !== H.domText) { H.domText = text; hud.textContent = text; }
    const cls = H.key ? (H.cls ? 'on ' + H.cls : 'on') : '';
    if (cls !== H.domCls) { H.domCls = cls; hud.className = cls; }
  }
  const setCand = (kind, j, a, b, cls, pri) => { cand.key = kind * 1e5 + j + 1; cand.kind = kind; cand.a = a; cand.b = b; cand.cls = cls; cand.pri = pri; return cand; };

  // lateral offset of world point (x, z) from the centreline, searching near index `hint` (no allocation)
  let latIdx = 0;
  function latAt(x, z, hint) {
    let best = hint, bd = Infinity;
    for (let k = -12; k <= 40; k++) {
      const i = (hint + k + T.n) % T.n, d = (x - T.px[i]) ** 2 + (z - T.pz[i]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    latIdx = best;
    return (x - T.px[best]) * T.nx[best] + (z - T.pz[best]) * T.nz[best];
  }

  // ---------- per frame ----------
  function update(c, cars, dt, ctx = {}) {
    st.overtake = null; st.fire = false; st.brakeIn = null; st.brakeLen = null; st.target = null; st.turn = 0;
    if (level === 'off' || !c || !ctx.active || c.finished || (c.fallen || 0) > 0) { hide(); return st; }
    build();
    group.visible = true;
    const S = c.spec || P, VM = profileFor(T, S), n = T.n;
    const v = Math.max(0, c.v), i0 = c.idx | 0, full = level === 'full';
    pulse += dt;

    // brake point for the current speed: the first point ahead whose target speed is below yours
    const window = clamp(160 + v * 1.2, 200, 250);
    const segs = Math.min(SEG, Math.floor(window / T.ds));
    let kb = -1;
    for (let k = 0; k <= segs; k++) if (VM[(i0 + k) % n] * MARGIN < v - 0.5) { kb = k; break; }
    // the corner that point belongs to (ai.js corner detection)
    const cn = nextCorner(c, T, Math.max(60, window + 40), VM);
    const vc = cn.minV * MARGIN, realCorner = cn.minV < S.VTOP * 0.9;
    const needBrake = realCorner && vc < v - 3;
    const turn = turnOf[cn.j] || turnOf[(cn.j + 4) % n] || 0;
    const here = colourFor(v, VM[i0] * MARGIN, S.VTOP);
    st.colour = here; st.colourName = ['green', 'amber', 'red'][here];
    if (realCorner) { st.target = Math.round(vc * 3.6); st.turn = turn; }
    if (needBrake && kb >= 0) { st.brakeIn = kb * T.ds; st.brakeLen = Math.max(0, cn.at - kb * T.ds); }
    else if (needBrake && here === 2) { st.brakeIn = 0; st.brakeLen = cn.at; }

    // ---------- racing line ----------
    const w = full ? 0.55 : 0.45, y = 0.055;
    let q = 0;
    for (let k = 1; k <= segs; k++) {
      const a = (i0 + k) % n, b = (a + 1) % n, d = k * T.ds;
      const vk = VM[a] * MARGIN, cc = colourFor(v, vk, S.VTOP);
      let alpha = Math.min(1, (d - T.ds) / 18) * Math.min(1, (window - d) / 40) * (full ? 0.82 : 0.9);
      if (!full) {   // Light: short dashes in braking and turn-in zones only
        const inZone = cc > 0 || (turnOf[a] && VM[(a + 1) % n] <= VM[a] + 0.05 && vk < S.VTOP * 0.9);
        if (!inZone || ((a >> 1) & 1)) alpha = 0;
      }
      if (alpha <= 0.01) continue;
      const la = T.line[a], lb = T.line[b];
      const wa = w * Math.min(2.6, 1 + d / 90), wb = w * Math.min(2.6, 1 + (d + T.ds) / 90);   // wider far away: still readable at a grazing angle
      const o = q * 12;
      pos[o] = T.px[a] + T.nx[a] * (la - wa); pos[o + 1] = y; pos[o + 2] = T.pz[a] + T.nz[a] * (la - wa);
      pos[o + 3] = T.px[a] + T.nx[a] * (la + wa); pos[o + 4] = y; pos[o + 5] = T.pz[a] + T.nz[a] * (la + wa);
      pos[o + 6] = T.px[b] + T.nx[b] * (lb - wb); pos[o + 7] = y; pos[o + 8] = T.pz[b] + T.nz[b] * (lb - wb);
      pos[o + 9] = T.px[b] + T.nx[b] * (lb + wb); pos[o + 10] = y; pos[o + 11] = T.pz[b] + T.nz[b] * (lb + wb);
      const rgb = COL[cc], p = q * 16;
      for (let m = 0; m < 4; m++) { col[p + m * 4] = rgb[0]; col[p + m * 4 + 1] = rgb[1]; col[p + m * 4 + 2] = rgb[2]; col[p + m * 4 + 3] = alpha; }
      q++;
    }
    const g = ribbon.geometry;
    g.setDrawRange(0, q * 6);
    g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true;
    if (g.attributes.position.updateRanges) {
      g.attributes.position.clearUpdateRanges?.(); g.attributes.position.addUpdateRange?.(0, q * 12);
      g.attributes.color.clearUpdateRanges?.(); g.attributes.color.addUpdateRange?.(0, q * 16);
    }

    // ---------- brake chevrons (Full and Light) and apex dot (Full) ----------
    if (st.brakeIn != null && kb > 2) {
      const b = (i0 + kb) % n;
      chev.visible = true;
      chev.position.set(T.px[b] + T.nx[b] * T.line[b], y + 0.006, T.pz[b] + T.nz[b] * T.line[b]);
      chev.rotation.y = -T.ang[b];
      chev.material.opacity = 0.7 + 0.25 * Math.sin(pulse * 9);
      const out = -(cn.side || -1) * (T.hw + 1.7);   // the board stands on the outside of the corner
      board.visible = true;
      board.position.set(T.px[b] + T.nx[b] * out, 0, T.pz[b] + T.nz[b] * out);
      board.rotation.y = -T.ang[b];
    } else chev.visible = board.visible = false;
    if (full && coach.j >= 0) {
      const j = coach.j;
      apex.visible = true;
      apex.position.set(T.px[j] + T.nx[j] * T.line[j], y + 0.008, T.pz[j] + T.nz[j] * T.line[j]);
    } else apex.visible = false;

    // ---------- hint candidates ----------
    let hint = null;
    // corner coaching (Full): brake countdown, brake now, turn-in speed, then "On throttle" at the exit
    if (full) {
      if (coach.j >= 0) {
        const ahead = ((coach.j - i0) % n + n) % n;
        if (ahead > n / 2) {   // the coached apex is behind us now
          if (n - ahead < 60 / T.ds) { coach.exitT = 1.4; coach.exitTurn = turnOf[coach.j] || 0; }
          coach.j = -1;
        }
      }
      // nextCorner samples every other point, so its index wobbles by one as you move: keep the coached corner
      // (and the hint key) steady unless it is really a different corner
      if (needBrake && cn.at > 2 && cn.at < 320) {
        const dj = Math.abs(cn.j - coach.j), far = Math.min(dj, n - dj) > 12;
        if (coach.j < 0 || far) coach.j = cn.j;
      }
      const vcC = coach.j >= 0 ? VM[coach.j] * MARGIN : vc, kmh = Math.round(vcC * 3.6);
      if (coach.j >= 0) {
        if (st.brakeIn === 0 || (needBrake && here === 2)) hint = setCand(K.BRAKE, coach.j, kmh, 0, 'red', 3);
        else if (needBrake && st.brakeIn != null && st.brakeIn < 260) {
          const m = Math.max(10, Math.round(st.brakeIn / 10) * 10);
          hint = setCand(K.BRAKEIN, coach.j, m * 1000 + kmh, turn, st.brakeIn < v * 0.9 ? 'amber' : '', 1);
        } else if (!needBrake && ((coach.j - i0) % n + n) % n * T.ds < 90) hint = setCand(K.TURNIN, coach.j, kmh, 0, 'amber', 2);
      }
      if (!hint && coach.exitT > 0) { coach.exitT -= dt; hint = setCand(K.EXIT, coach.exitTurn, 0, 0, 'green', 1); }
    }

    // overtake: Light gets the inside-into-a-corner cue, Full also the slipstream cue
    if (overtakeCue(c, cars, cn, needBrake, st.brakeIn, v, full, turn)) {
      st.overtake = ot;
      if (!hint || hint.pri < 2) hint = setCand(K.OT, (ot.kind === 'inside' ? 2 : 0) + (ot.side > 0 ? 1 : 0), 0, 0, 'blue', 2);
    }
    // Arcade: fire now
    if (ctx.arcade && fireCue(c, cars, ctx)) {
      st.fire = true;
      fireTouch = !!ctx.touch;
      if (!hint || hint.pri < 3) hint = setCand(K.FIRE, 0, 0, 0, 'fire', 2.5);
    }
    showHint(hint, dt, false);
    return st;
  }

  // Is the side `side` (+1 right, -1 left) of car `ahead` clear for the player c? No car alongside the player on
  // that side, and nobody else in the gap beside `ahead`.
  function sideFree(c, cars, ahead, side, gap) {
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    for (const o of cars) {
      if (o === c || o === ahead || o.finished) continue;
      const dx = o.x - c.x, dz = o.z - c.z, fwd = dx * ch + dz * sh, dl = o.lat - c.lat;
      if (Math.abs(fwd) < 8 && Math.abs(dl) < 6 && Math.sign(dl) === side) return false;                // alongside, that side
      if (fwd > -8 && fwd < gap + 10 && Math.abs(o.lat - (ahead.lat + side * 3.8)) < 2.8) return false;   // in the space we'd use
    }
    return true;
  }
  function setOt(kind, side, turn) {
    ot.kind = kind; ot.side = side; ot.turn = turn;
    const tk = `${kind}${side}${turn}`;
    if (tk !== ot.tk) {
      ot.tk = tk;
      const ar = side > 0 ? '▶' : '◀';
      ot.text = kind === 'inside'
        ? `${side < 0 ? ar + ' ' : ''}Overtake on the inside into ${turn ? 'Turn ' + turn : 'the corner'}${side > 0 ? ' ' + ar : ''}`
        : side < 0 ? `${ar} Slipstream: pull out now` : `Slipstream: pull out now ${ar}`;
    }
    return ot;
  }
  function overtakeCue(c, cars, cn, needBrake, brakeIn, v, full, turn) {
    if (!cars) return null;
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    let ahead = null, gap = Infinity;
    for (const o of cars) {
      if (o === c || o.finished || (o.fallen || 0) > 0) continue;
      const dx = o.x - c.x, dz = o.z - c.z, fwd = dx * ch + dz * sh;
      if (fwd > 3 && fwd < 60 && Math.abs(o.lat - c.lat) < 3.2 && fwd < gap) { ahead = o; gap = fwd; }
    }
    if (!ahead) return null;
    // never while someone is right alongside us (either side): finish that fight first
    for (const o of cars) {
      if (o === c || o === ahead || o.finished) continue;
      const dx = o.x - c.x, dz = o.z - c.z, fwd = dx * ch + dz * sh;
      if (Math.abs(fwd) < 6 && Math.abs(o.lat - c.lat) < 5.5) return null;
    }
    const closing = v - Math.max(0, ahead.v);
    // inside into a braking zone
    if (needBrake && cn.side && cn.at > 35 && cn.at < 220 && gap < 35 && (closing > 0.5 || (c.tow || 0) > 0.2) && (brakeIn == null || brakeIn > 8)) {
      const side = cn.side;
      if (roomBeside(T, ahead, side) >= 3.8 && sideFree(c, cars, ahead, side, gap)) {
        return setOt('inside', side, turn);
      }
    }
    // slipstream on a straight (Full)
    if (full && (c.tow || 0) > 0.3 && gap < 40 && closing > -1 && (!needBrake || brakeIn == null || brakeIn > 120)) {
      let side = ahead.lat > 0 ? -1 : 1;
      if (roomBeside(T, ahead, side) < 3.8 || !sideFree(c, cars, ahead, side, gap)) side = -side;
      if (roomBeside(T, ahead, side) >= 3.8 && sideFree(c, cars, ahead, side, gap)) {
        return setOt('tow', side, turn);
      }
    }
    return null;
  }

  // Arcade: guns loaded and live, a rival in the cone the computer drivers use, and the shot stays inside the walls
  function fireCue(c, cars, ctx) {
    if (!((c.ammo ?? GUN.ammo) > 0) || (ctx.raceT ?? 0) < GUN.safe) return false;
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    for (const o of cars) {
      if (o === c || o.finished) continue;
      const dx = o.x - c.x, dz = o.z - c.z, fwd = dx * ch + dz * sh, side = -dx * sh + dz * ch;
      if (!(fwd > 6 && fwd < 80 && Math.abs(side) < 1.0 + fwd * 0.008)) continue;
      // line of sight: the round flies straight along the nose; it must not leave the track walls on the way
      let clear = true, hint = c.idx | 0;
      for (let m = 1; m <= 6 && clear; m++) {
        const f = (fwd * m) / 6, x = c.x + ch * f, z = c.z + sh * f;
        if (Math.abs(latAt(x, z, hint)) > T.wall - 0.6) clear = false;
        hint = latIdx;
      }
      if (clear) return true;
    }
    return false;
  }

  // DRIVING AIDS on the player's own inputs (never the AI: main.js calls this only for the player's keys and pad).
  //   Light (Medium): traction control: past ~1.35x the rear's peak slip with the power on, the throttle is cut in
  //                   proportion (a slide still happens, it just doesn't become a spin)
  //   Full (Easy):    earlier traction control, ABS (the pedal is held just under the lock-up point while the wheel
  //                   is turned, so the car still steers), a stability aid (eases the brake when the rear steps out
  //                   under braking), and the brake help: a little brake when you arrive far too fast
  // Returns `human` untouched when nothing intervenes, else a reused object (st.tc / abs / esc / brakeHelp: what did).
  function assistInput(c, human) {
    inp.throttle = human.throttle; inp.brake = human.brake; inp.steer = human.steer; inp.fire = human.fire;
    st.brakeHelp = 0; st.tc = 0; st.abs = 0; st.esc = 0;
    if (level === 'off' || !c || (c.fallen || 0) > 0) return human;
    const S = c.spec || P, full = level === 'full', v = c.v || 0;
    let changed = false;
    // traction control
    const slide = Math.abs(c.slipAngle || 0) / (S.ALPHA_PEAK_R || 0.07), tcAt = full ? 1.0 : 1.35;
    if (human.throttle > 0 && v > 3 && slide > tcAt) {
      inp.throttle = human.throttle * clamp(1 - (slide - tcAt) * 1.6, 0.15, 1);
      st.tc = 1 - inp.throttle / human.throttle; changed = true;
    }
    if (!full) return changed ? inp : human;
    if (human.brake > 0 && v > 5) {
      // ABS: physics locks the fronts once brake x (0.55 + 4 |wheel angle|) passes 0.85
      const maxB = 0.84 / (0.55 + Math.min(1.2, Math.abs(c.steer || 0) * 4));
      if (inp.brake > maxB) { st.abs = inp.brake - maxB; inp.brake = maxB; changed = true; }
      // stability: the rear stepping out under braking: give some pedal back
      if (slide > 1.1) { const k = clamp(1 - (slide - 1.1) * 1.2, 0.4, 1); st.esc = 1 - k; inp.brake *= k; changed = true; }
    }
    if (c.onGrass || v < 15) return changed ? inp : human;
    const VM = profileFor(T, S), vk = VM[c.idx | 0] * MARGIN;
    const over = v - vk;
    if (over < 4 || vk >= S.VTOP * 0.95) return changed ? inp : human;
    const help = clamp((over - 4) / 16, 0, 0.35);   // at most a third of the pedal
    if (help <= inp.brake) return changed ? inp : human;
    inp.brake = help; inp.throttle = Math.min(inp.throttle, 0.3);
    st.brakeHelp = help;
    return inp;
  }

  const info = () => ({ level, colour: st.colourName, brakeIn: st.brakeIn, brakeLen: st.brakeLen, target: st.target, turn: st.turn,
    overtake: st.overtake && { kind: st.overtake.kind, side: st.overtake.side, text: st.overtake.text }, fire: st.fire,
    hint: st.hint && st.hint.text, visible: !!group?.visible, objects: group ? group.children.length : 0,
    chevrons: !!chev?.visible, board: !!board?.visible, apex: !!apex?.visible, segments: ribbon ? ribbon.geometry.drawRange.count / 6 : 0, brakeHelp: st.brakeHelp, tc: st.tc, abs: st.abs, esc: st.esc });
  return { setLevel, get level() { return level; }, update, hide, clear, assistInput, info, state: st };
}
