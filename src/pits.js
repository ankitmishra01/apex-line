// Pit stops for repairs. Every driver (you and the computer, cars, bikes and trucks) can come into the pit lane,
// stop in front of their own team's garage, get repaired and go again. Pure logic, no DOM and no three.js: the
// Node tests drive it headless.
//
// Layout (all from world.js's pit { side, s, len, front } and the track): the lane runs between the concrete
// pit wall (T.wall) and the garage fronts (pit.front) beside the start straight. The entry road leaves the track
// edge ENTRY_RUN metres before the garages, crosses the run-off and a gap in the pit wall and joins the fast
// lane; the exit road mirrors it after the garages. Distances along the lap are "rel": metres from the pit's
// centre (pit.s), negative before it. Lateral distances are magnitudes on the pit side (o = pit.side).
//   fast lane  Lf = wall + 2.4      cars drive through here
//   box line   Lb = front - 3.6     cars stop here, in front of their garage; the crew works around them
// A car in the pits carries c.pit = { phase, ... }. phase:
//   ''        racing (the pit object may still hold a Box request: want / plan)
//   'in'      committed: entry road and lane, heading for the box
//   'box'     the last metres into its own box (always auto-driven)
//   'service' stopped, the crew is working (timer)
//   'release' service done, waiting for a clear fast lane (unsafe-release protection)
//   'out'     pulling out of the box into the fast lane (auto-driven)
//   'exit'    down the fast lane, the exit road and back onto the track
// Lap timing is untouched: a car in the lane keeps its track distance c.s (the lane is parallel to the start
// straight), so crossing the line in the pit lane counts the lap exactly like crossing it on the track, and the
// lane cannot cut any part of the lap.
import { P, maxSteerAt, brakeDecel } from './physics.js';
import { speedProfile } from './ai.js';
import { fixParts } from './impact.js';
import { tyreState as tyreSum, freshTyres } from './tyres.js';   // TYRES: the real tyre model (wear, punctures)

export const PITS = {
  LIMIT: { car: 80 / 3.6, bike: 70 / 3.6, truck: 60 / 3.6 },   // pit-lane speed limit (m/s)
  ENTRY_RUN: 90,       // m of entry road from the track edge to the fast lane
  EXIT_RUN: 90,        // m of exit road from the fast lane back to the track edge
  LIM_OUT: 20,         // the limiter lines sit this far before / after the garages
  LEAD: 150,           // a car that has asked to box starts moving over to the pit side this far before the entry road
  APP: { car: 12, bike: 10, truck: 14 },   // m to swing from the fast lane into the box (trucks: a longer box)
  QUEUE: { car: 9.5, bike: 8, truck: 10.5 }, // a teammate waits this far short of an occupied box
  // service times (s): tune here
  OVERHEAD: 1.0,       // jack up / down, lollipop
  BODY_PER_10: 1.5,    // body damage: 1.5 s per 10% of damage
  WING: 4.0,           // a new nose / front wing (wing gone); a chipped wing costs less
  PART: 1.5,           // any other broken part refitted (rear wing 3 s)
  TYRES: { car: 3.0, truck: 4.0 },  // all four tyres
  BIKE_WHEEL: 2.8,     // bikes: per wheel (two), slower than a car's four at once
  // when to box
  AI_DAMAGE: 0.45, AI_WHEEL: 0.6, AI_WEAR: 0.8, CRIPPLED: 0.75,
  ADVICE_DAMAGE: 0.35, ADVICE_WEAR: 0.75,
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sstep = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const mix = (a, b, f) => a + (b - a) * f;
const kindOf = (c) => (c.kind === 'bike' || c.kind === 'truck' ? c.kind : 'car');
export const pitLimit = (c) => PITS.LIMIT[kindOf(c)];
export const inPits = (c) => !!(c && c.pit && c.pit.phase);
const MOVING = new Set(['in', 'box', 'out', 'exit']);

// ---------------------------------------------------------------------------------------------
// Service hooks: other modules (tyres.js at integration) add work done during a stop.
// registerPitService(fn) -> unregister(); fn(c, plan) runs once when a stop's service is complete.
// plan: { tyres, body, wing, parts, wheels, mode } (booleans + 'auto' | 'full' | 'tyres').
const HOOKS = [(c, plan) => { if (plan && plan.tyres) freshTyres(c); }];   // TYRES: a stop fits new tyres
export function registerPitService(fn) {
  if (typeof fn === 'function' && !HOOKS.includes(fn)) HOOKS.push(fn);
  return () => { const k = HOOKS.indexOf(fn); if (k >= 0) HOOKS.splice(k, 1); };
}
export function pitService(c, plan) {
  for (const fn of HOOKS.slice()) { try { fn(c, plan); } catch { /* a hook never breaks a stop */ } }
}

// ---------------------------------------------------------------------------------------------
// Reasons to stop. Tyre state is only read when a tyre model provides c.tyres (optional, any of:
// array of wheels, { wheels: [...] } or an object of wheels; each { wear 0..1, puncture bool|0..1 }).
export function tyreState(c) {
  const t = c?.tyres;
  if (!t || typeof t !== 'object') return null;
  if (t.punct && t.wear && typeof t.n === 'number') { const s = tyreSum(c); return s && { wear: s.wear, punct: s.punct > 0 }; }   // TYRES: tyres.js model
  const list = Array.isArray(t) ? t : Array.isArray(t.wheels) ? t.wheels : Object.values(t).filter((w) => w && typeof w === 'object');
  let wear = typeof t.wear === 'number' ? t.wear : 0, punct = !!(t.puncture && t.puncture !== 0);
  for (const w of list) {
    if (!w) continue;
    wear = Math.max(wear, +w.wear || 0);
    if (w.puncture === true || +w.puncture > 0 || w.punctured === true || w.flat === true) punct = true;
  }
  return { wear, punct };
}
const lostWheel = (c) => { const L = c.partsLost || {}; return !!(L.wheelFL || L.wheelFR || L.wheelRL || L.wheelRR); };
const bentMax = (c) => {
  let b = 0;
  for (const a of [c.wheelBend, c.wheelDamage]) if (Array.isArray(a)) for (const x of a) b = Math.max(b, +x || 0);
  return b;
};
const wingGone = (c) => (c.wingDamage || 0) >= 0.9 || !!c.partsLost?.frontWing;
// Why this car should box (null = no reason). soft: the player's advice thresholds.
export function pitIssue(c, soft = false) {
  if (!c) return null;
  const ts = tyreState(c);
  if (ts?.punct) return 'puncture';
  if (wingGone(c) && kindOf(c) === 'car') return 'wing';
  if (lostWheel(c) || bentMax(c) >= PITS.AI_WHEEL) return 'wheel';
  if ((c.damage || 0) >= (soft ? PITS.ADVICE_DAMAGE : PITS.AI_DAMAGE)) return 'damage';
  if (ts && ts.wear >= (soft ? PITS.ADVICE_WEAR : PITS.AI_WEAR)) return 'tyres';
  return null;
}
// Too broken to finish the race without a stop.
export const crippled = (c) => (c.damage || 0) >= PITS.CRIPPLED || lostWheel(c) || !!tyreState(c)?.punct;
// The computer's decision: a reason to box, and not on the last lap unless the car is crippled.
export function wantsPit(c, totalLaps) {
  if (!c || c.finished) return false;
  if (!pitIssue(c)) return false;
  const lastLap = (c.laps ?? -1) >= (totalLaps || 1) - 1;
  return !lastLap || crippled(c);
}
// Driver assists (assist.js) and the HUD: a short suggestion for this car, or null.
export function pitAdvice(c) {
  if (!c || c.finished || inPits(c) || c.pit?.want) return null;
  const why = pitIssue(c, true);
  if (!why) return null;
  return {
    puncture: 'Box now: puncture',
    wing: 'Box this lap? Front wing gone',
    wheel: 'Box this lap? Bent wheel',
    damage: `Box this lap? Damage ${Math.round((c.damage || 0) * 100)}%`,
    tyres: 'Box this lap? Tyres are worn',
  }[why];
}

// Service plan and its timeline for a car, mode 'auto' (what is needed + tyres), 'full' or 'tyres'.
export function servicePlan(c, mode = 'auto') {
  const k = kindOf(c), full = mode !== 'tyres';
  const items = [];
  const tyresT = k === 'bike' ? PITS.BIKE_WHEEL * 2 : PITS.TYRES[k] ?? PITS.TYRES.car;
  const plan = { mode, tyres: true, body: false, wing: false, parts: false, wheels: bentMax(c) > 0.05 || lostWheel(c) };
  const bentN = [0, 1, 2, 3].filter((i) => Math.max(+c.wheelBend?.[i] || 0, +c.wheelDamage?.[i] || 0) > 0.05).length;
  items.push({ id: 'tyres', label: k === 'bike' ? 'Tyres (2 wheels)' : plan.wheels ? `Tyres + ${bentN || 'lost'} wheel${bentN === 1 ? '' : 's'}` : 'Tyres', t: tyresT, par: true });
  let wingT = 0, bodyT = 0, partsT = 0;
  if (full) {
    const wd = c.wingDamage || 0;
    if (k === 'car' && (wd > 0.05 || c.partsLost?.frontWing || c.partsLost?.frontEndplate)) {
      wingT = wingGone(c) ? PITS.WING : Math.max(1.5, wd * PITS.WING);
      plan.wing = true; items.push({ id: 'wing', label: wingGone(c) ? 'New front wing' : 'Front wing', t: +wingT.toFixed(2), par: true });
    }
    if ((c.damage || 0) > 0.01) {
      bodyT = (c.damage || 0) * 10 * PITS.BODY_PER_10;
      plan.body = true; items.push({ id: 'body', label: `Body ${Math.round((c.damage || 0) * 100)}%`, t: +bodyT.toFixed(2) });
    }
    const L = c.partsLost || {};
    for (const n in L) {
      if (!L[n] || /^wheel/.test(n) || n === 'frontWing' || n === 'frontEndplate') continue;
      const t = n === 'rearWing' ? PITS.PART * 2 : PITS.PART;
      partsT += t; plan.parts = true;
      items.push({ id: 'part:' + n, label: PART_LABEL[n] || n.replace(/([A-Z])/g, ' $1').toLowerCase(), t });
    }
  }
  // tyres and the wing are changed together; body and parts after; a fixed overhead for the jacks
  const total = PITS.OVERHEAD + Math.max(tyresT, wingT) + bodyT + partsT;
  return { plan, items, total, tyresT, wingT, bodyT, partsT };
}
const PART_LABEL = { rearWing: 'Rear wing', sidepodL: 'Left sidepod', sidepodR: 'Right sidepod', fairing: 'Fairing', bumper: 'Bumper', frontEndplate: 'Endplate' };

// Apply a finished service to the car.
function applyService(c, sv) {
  const p = sv.plan;
  if (p.body || p.wing || p.parts) {
    if (p.body) c.damage = 0;
    if (p.wing) { c.wingDamage = 0; c.wingGone = false; }
    fixParts(c);                          // refits every lost part and straightens bent wheels
  } else {
    // tyres only: new wheels too (lost or bent ones are replaced), nothing else
    const L = c.partsLost;
    if (L) for (const n of ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR']) delete L[n];
    if (Array.isArray(c.wheelBend)) c.wheelBend.fill(0);
    c.wheelDamage = null;
  }
  c.tyreT = 0;                            // fresh tyres start cold
  pitService(c, p);
}

// ---------------------------------------------------------------------------------------------
// Geometry from world.js's pit ({ side, s, len, front }) and the track. null without a pit.
export function pitGeometry(T, pit) {
  if (!pit || !T) return null;
  const o = pit.side >= 0 ? 1 : -1, PL = pit.len || 110, W = T.wall, F = pit.front || W + 9.2, hw = T.hw, L = T.L;
  const sc = ((pit.s % L) + L) % L;
  const Lf = W + 2.4, Lb = F - 3.6, edge = hw - 0.5;
  const rE1 = -(PL / 2 + 8), rE0 = rE1 - PITS.ENTRY_RUN, rX0 = PL / 2 + 8, rX1 = rX0 + PITS.EXIT_RUN;
  const mEntry = (r) => mix(edge, Lf, sstep((r - rE0) / (rE1 - rE0)));
  const mExit = (r) => mix(Lf, edge, sstep((r - rX0) / (rX1 - rX0)));
  // the gap in the pit wall: from a little before the entry road reaches the wall to the start of the lane
  let cross = rE1;
  for (let r = rE0; r <= rE1; r += 0.5) if (mEntry(r) >= W - 1.6) { cross = r; break; }
  const gapE = [cross - 4, -(PL / 2 + 4)], gapX = [PL / 2 + 4, -(cross - 4)];
  // rel works in the sample-index frame world.js draws the pit in (s = index * ds), not raw arc length: the two
  // drift apart by a few metres on some circuits, and the garages, the lane and the cars must agree to the metre
  const rel = (s) => { let d = (((idxS(T, s) - sc) % L) + L) % L; if (d > L / 2) d -= L; return d; };
  return {
    o, sc, PL, W, F, hw, L, Lf, Lb, edge, rE0, rE1, rX0, rX1, gapE, gapX, mEntry, mExit, rel,
    limIn: -(PL / 2 + PITS.LIM_OUT), limOut: PL / 2 + PITS.LIM_OUT,
    boxRel: (t, n) => -PL / 2 + (clamp(t | 0, 0, n - 1) + 0.5) * (PL / n),
    inGap: (r) => (r >= gapE[0] && r <= gapE[1]) || (r >= gapX[0] && r <= gapX[1]),
    // the pit road surface (entry road, lane, exit road) at (rel, lateral magnitude)
    paved: (r, m) => (r >= rE0 && r <= rE1 + 4 && Math.abs(m - mEntry(r)) < 2.6) || (r >= rX0 - 4 && r <= rX1 && Math.abs(m - mExit(r)) < 2.6)
      || (r > gapE[0] && r < gapX[1] && m > W - 0.2 && m < F + 0.5),
  };
}

// A point at arc length s, lateral offset lat (interpolated between samples).
// arc length s -> the same point's position in the uniform index frame (k * ds), by binary search on T.s
function idxS(T, s) {
  const L = T.L, S = T.s, n = T.n; s = ((s % L) + L) % L;
  let lo = 0, hi = n - 1;
  if (s >= S[hi]) return (hi + (s - S[hi]) / Math.max(1e-6, L - S[hi])) * T.ds;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid] <= s) lo = mid; else hi = mid; }
  return (lo + (s - S[lo]) / Math.max(1e-6, S[hi] - S[lo])) * T.ds;
}
function at(T, s, lat) {
  const L = T.L; s = ((s % L) + L) % L;
  const f = s / T.ds, k = Math.floor(f) % T.n, k2 = (k + 1) % T.n, t = f - Math.floor(f);
  const nx = mix(T.nx[k], T.nx[k2], t), nz = mix(T.nz[k], T.nz[k2], t);
  return { x: mix(T.px[k], T.px[k2], t) + nx * lat, z: mix(T.pz[k], T.pz[k2], t) + nz * lat,
    ang: Math.atan2(mix(T.tz[k], T.tz[k2], t), mix(T.tx[k], T.tx[k2], t)) };
}

// ---------------------------------------------------------------------------------------------
// The pit lane for one race. createPits(T, world.pit, { boxes, onEvent }) -> PitLane. With no pit (world.pit
// null, e.g. a circuit without a pit building) it is inactive and every method is a no-op.
//   reset(cars, { totalLaps, enabled })    new race; enabled false (time trial) turns the pits off
//   update(c, dt, t, { racing, autoPlayer, aiPlayer }) each physics step before the input: decisions, phases, lane walls
//   driving(c) / input(c)                  the pit autopilot owns this car's controls, and its input
//   limit(c, inp)                          the pit-lane speed limiter on any input
//   hold(c, dt)                            after stepCar: keeps a car in its box during service
//   request(c, plan) / cycle(c)            a Box request ('auto' | 'full' | 'tyres' | null) / the B key
//   status(c)                              HUD state; crewTargets(cars) crew poses for people.js
export function createPits(T, pit, opts = {}) { return new PitLane(T, pit, opts); }

export class PitLane {
  constructor(T, pit, { boxes = 12, onEvent = null } = {}) {
    this.T = T; this.g = pitGeometry(T, pit); this.active = !!this.g;
    this.boxes = Math.max(1, boxes | 0); this.onEvent = onEvent;
    this.enabled = this.active; this.totalLaps = 3; this.cars = [];
  }
  reset(cars, { totalLaps = 3, enabled = true } = {}) {
    this.cars = cars || []; this.totalLaps = totalLaps; this.enabled = this.active && enabled !== false;
    for (const c of this.cars) { c.pit = null; c.pitBounds = null; c.pitPaved = false; }
  }
  _p(c) {
    if (!c.pit) c.pit = { phase: '', want: false, plan: 'auto', by: '', auto: false, stops: 0, lim: false, t0: 0, laneT: 0, stopT: 0,
      served: false, box: 0, boxRel: 0, stopRel: 0, queued: false, sv: null, left: 0, el: 0, held: 0, prevRel: 0, m: 0, tIn: 0, lastLoss: 0 };
    return c.pit;
  }
  boxOf(c) { const b = c.box ?? c.teamIdx ?? this.cars.indexOf(c); return clamp(b | 0, 0, this.boxes - 1); }

  // ---- Box request: arm (plan) or cancel (null). Player: B key / touch button. ----
  request(c, plan = 'auto') {
    if (!this.enabled || !c || c.finished) return false;
    const p = this._p(c);
    if (p.phase && p.phase !== 'in') return false;
    if (plan == null) { if (!p.phase) { p.want = false; p.by = ''; } return true; }
    p.plan = plan; if (!p.phase) { p.want = true; p.by = c.player ? 'player' : 'team'; }   // 'team': a call the AI won't undo
    return true;
  }
  // B: arm (auto) -> Full repair -> Tyres only -> cancel
  cycle(c) {
    if (!this.enabled || !c) return null;
    const p = this._p(c);
    if (p.phase && p.phase !== 'in') return p.plan;
    if (!p.want && !p.phase) { this.request(c, 'auto'); return 'auto'; }
    const next = { auto: 'full', full: 'tyres', tyres: null }[p.plan];
    if (next == null && !p.phase) { this.request(c, null); p.plan = 'auto'; return null; }
    p.plan = next || 'auto';
    return p.plan;
  }
  cancel(c) {
    const p = c?.pit; if (!p) return;
    p.phase = ''; p.want = false; p.auto = false; p.lim = false; p.queued = false; p.sv = null; p.served = false;
    c.pitBounds = null; c.pitPaved = false;
  }

  // ---- every physics step, before the car's input ----
  update(c, dt, t, ctx = {}) {
    if (!this.enabled) return;
    const g = this.g, p = this._p(c), rel = g.rel(c.s), m = g.o * (c.lat || 0);
    const prev = p.prevRel; p.prevRel = rel;
    const crossed = (r) => prev < r && rel >= r && rel - prev < 60;
    // ctx.aiPlayer: the computer drives you (?auto), so it also decides your stops; ctx.autoPlayer: the pit
    // autopilot drives you through the whole lane (touch controls)
    const aiPlayer = !!ctx.aiPlayer, autoPlayer = !!ctx.autoPlayer || aiPlayer;
    if (!p.phase) {
      c.pitBounds = null; c.pitPaved = false;
      if (c.finished || ctx.racing === false) return;
      // the computer decides as it comes up to the pit entry (you decide with B, or by steering in)
      if (!c.player || aiPlayer) {
        if (rel > g.rE0 - PITS.LEAD - 350 && rel < g.rE0 - PITS.LEAD) {
          const w = wantsPit(c, this.totalLaps);
          if (w && !p.want) { p.want = true; p.by = c.player ? 'player' : 'ai'; }
          else if (!w && p.by === 'ai') p.want = false;
        }
      }
      if (p.want && crossed(g.rE0 - PITS.LEAD)) { this._enter(c, true, t); return; }
      // steering into the entry road commits you to the pits
      if (c.player && !aiPlayer && rel >= g.rE0 && rel <= g.gapE[1] && m > g.hw + 1 && m > g.mEntry(rel) - 3.5 && c.v > 0) {
        this._enter(c, !!p.want, t);
      }
      return;
    }
    if (p.phase === 'in' && c.player) p.auto = p.auto || autoPlayer || p.by === 'player';
    if (p.phase === 'exit' && c.player && autoPlayer) p.auto = true;
    // out of the pit area altogether (reset, a spin across the grass): back to racing
    if (rel < g.rE0 - PITS.LEAD - 60 || rel > g.rX1 + 60) { this.cancel(c); return; }
    // you drove back onto the track before the pit wall: no stop after all
    if (p.phase === 'in' && !p.auto && ((rel >= g.rE0 && rel < g.gapE[1] - 2 && m < g.hw - 0.5) || (rel >= g.gapE[1] - 1 && m < g.W + 0.3))) { this.cancel(c); return; }
    if (p.phase === 'in' && p.auto && rel >= g.gapE[1] - 1 && m < g.W + 0.3) { this.cancel(c); return; }   // never through the wall
    // limiter lines
    if (!p.lim && crossed(g.limIn)) {
      p.lim = true; p.t0 = t;
      this.onEvent?.({ type: 'pit_in', car: c });
    }
    if (p.lim && p.served && crossed(g.limOut)) {
      p.lim = false; p.laneT = t - p.t0; p.lastLoss = p.laneT;
      this.onEvent?.({ type: 'pit_out', car: c, secs: p.laneT, stop: p.stopT });
    }
    // heading for the box: is it free? (a teammate ahead, or one still in it, means wait short of it)
    if (!p.served && (p.phase === 'in' || p.phase === 'box')) {
      const busy = this._boxBusy(c, rel);
      if (!busy && p.queued && p.phase === 'box') p.wasQueued = true;
      p.queued = busy;
      p.stopRel = p.boxRel - (busy ? PITS.QUEUE[kindOf(c)] : 0);
      if (p.phase === 'in' && rel >= p.stopRel - PITS.APP[kindOf(c)] - 10) p.phase = 'box';
      if (p.phase === 'box' && !busy && rel > p.stopRel - 0.6 && rel < p.stopRel + 8 && Math.abs(c.v) < 0.8) this._startService(c, t);   // + 8: a car that slid a few metres long (ice, low gravity) is still served
    } else if (p.phase === 'service') {
      p.el += dt; p.left = Math.max(0, p.sv.total - p.el);
      if (p.left <= 0) {
        applyService(c, p.sv);
        p.phase = 'release'; p.held = 0;
        this.onEvent?.({ type: 'pit_service', car: c, secs: p.sv.total });
      }
    } else if (p.phase === 'release') {
      if (this._unsafe(c)) p.held += dt;
      else { p.phase = 'out'; p.stopT = t - p.tStop; }
    } else if (p.phase === 'out') {
      if (rel >= p.boxRel + PITS.APP[kindOf(c)] + 2) { p.phase = 'exit'; if (c.player && !autoPlayer) p.auto = false; }
    } else if (p.phase === 'exit') {
      if (rel >= g.rX1 || (rel > g.gapX[1] && m < g.hw + 0.5)) { this._leave(c); return; }
    }
    this._bounds(c, rel, m);
  }
  _enter(c, auto, t) {
    const p = this._p(c);
    p.phase = 'in'; p.auto = !!auto || !c.player; p.want = false; p.served = false; p.lim = false; p.queued = false; p.wasQueued = false;
    p.box = this.boxOf(c); p.boxRel = this.g.boxRel(p.box, this.boxes); p.stopRel = p.boxRel; p.tIn = t;
    p.m = this.g.o * (c.lat || 0); p.sv = null; p.el = 0; p.left = 0;
  }
  _leave(c) {
    const p = c.pit;
    p.phase = ''; p.auto = false; p.lim = false; p.served = false; p.sv = null; p.by = ''; p.plan = c.player ? p.plan : 'auto';
    c.pitBounds = null; c.pitPaved = false;
  }
  _startService(c, t) {
    const g = this.g, p = c.pit;
    // settle exactly in the box, square to the lane
    const q = at(this.T, g.sc + p.boxRel, g.o * g.Lb);
    c.x = q.x; c.z = q.z; c.h = q.ang; c.v = 0; c.vy = 0; c.yawRate = 0; c.steer = 0;
    c._lx = c.x; c._lz = c.z;
    p.phase = 'service'; p.served = true; p.stops++; p.tStop = t; p.el = 0;
    p.sv = servicePlan(c, p.plan || 'auto'); p.left = p.sv.total;
    p.hold = { x: c.x, z: c.z, h: c.h };
    this.onEvent?.({ type: 'pit_stop', car: c, plan: p.sv });
  }
  _boxBusy(c, rel) {
    const b = c.pit.box;
    for (const q of this.cars) {
      if (q === c || !q.pit || !q.pit.phase || q.pit.box !== b) continue;
      const ph = q.pit.phase;
      if (ph === 'service' || ph === 'release') return true;
      const rq = this.g.rel(q.s);
      if (ph === 'out' && rq < q.pit.boxRel + 6) return true;
      if ((ph === 'in' || ph === 'box') && !q.pit.served && rq > rel) return true;   // the teammate ahead goes first
    }
    return false;
  }
  // Unsafe release: a car in the fast lane right beside the box or coming up to it.
  _unsafe(c) {
    const g = this.g, br = c.pit.boxRel;
    for (const q of this.cars) {
      if (q === c || !q.pit || !MOVING.has(q.pit.phase)) continue;
      const rq = g.rel(q.s), mq = g.o * (q.lat || 0);
      if (rq > br - 30 && rq < br + 5 && mq < g.Lf + 1.8 && mq > g.W - 1 && Math.abs(q.v) > 1) return true;
    }
    return false;
  }
  // Lane walls for a car in the pits: the pit wall and the garage fronts; open at the entry / exit gaps.
  _bounds(c, rel, m) {
    const g = this.g, face = this.T.wall - 0.15, far = g.o * (g.F - 0.15), near = g.o * (g.W + 0.4);
    let b = null;
    if (g.inGap(rel)) b = g.o > 0 ? [-face, far] : [far, face];
    else if (rel > g.gapE[1] && rel < g.gapX[0]) b = g.o > 0 ? [near, far] : [far, near];
    else if (m > g.W - 1) b = g.o > 0 ? [-face, far] : [far, face];
    c.pitBounds = b;
    c.pitPaved = g.paved(rel, m);
  }

  // ---- controls ----
  driving(c) {
    const p = c.pit;
    if (!this.enabled || !p || !p.phase) return false;
    return p.auto || c.finished || p.phase === 'box' || p.phase === 'service' || p.phase === 'release' || p.phase === 'out';
  }
  // world point at (rel, lateral magnitude on the pit side): debug cameras and tests
  point(rel, m) { return this.g ? at(this.T, this.g.sc + rel, this.g.o * m) : null; }
  // the path's lateral magnitude at rel for this car
  _path(c, r) {
    const g = this.g, p = c.pit, k = kindOf(c), APP = PITS.APP[k];
    if (r < g.rE0) return p.m;
    if (r < g.rE1) return g.mEntry(r);
    if (!p.served) {
      if (p.wasQueued && r > p.boxRel - PITS.QUEUE[k] - 1) return g.Lb;
      const a = p.stopRel - APP;
      if (r < a) return g.Lf;
      if (r < p.stopRel) return mix(g.Lf, g.Lb, sstep((r - a) / APP));
      return g.Lb;
    }
    if (r < p.boxRel) return g.Lb;
    if (r < p.boxRel + APP) return mix(g.Lb, g.Lf, sstep((r - p.boxRel) / APP));
    if (r < g.rX0) return g.Lf;
    if (r < g.rX1) return g.mExit(r);
    return g.edge - 1.5;
  }
  input(c) {
    const T = this.T, g = this.g, p = c.pit, S = c.spec || P, k = kindOf(c);
    if (p.phase === 'service' || p.phase === 'release') return { throttle: 0, brake: 0, steer: 0 };
    const v = Math.max(0, c.v), rel = g.rel(c.s), dt = 1 / 120;
    // before the entry road: ease over to the pit side of the track (~4 m/s sideways)
    if (rel < g.rE0) p.m += clamp(g.hw - 2 - p.m, -4 * dt, 4 * dt);
    // steering: pure pursuit on the pit path
    const look = clamp(2.5 + v * 0.42, p.phase === 'out' || p.phase === 'box' ? 7 : 3.5, 40);   // long enough to pull out of the box without a swerve
    const mA = this._path(c, rel + look);
    const q = at(T, g.sc + rel + look, g.o * mA);
    const hv = c.h + (v > 5 ? Math.atan2(c.vy || 0, v) : 0), cv = Math.cos(hv), sv = Math.sin(hv);
    const dx = q.x - c.x, dz = q.z - c.z, fwd = dx * cv + dz * sv, side = -dx * sv + dz * cv;
    const alpha = Math.atan2(side, Math.max(0.1, fwd));
    const kappa = (2 * Math.sin(alpha)) / Math.max(1, Math.hypot(dx, dz));
    const steer = clamp(Math.atan(S.WB * kappa) / maxSteerAt(v, S), -1, 1);
    // speed
    const LIM = pitLimit(c) - 0.4;
    const B = k === 'truck' ? 5 : k === 'bike' ? 7 : 10;        // comfortable braking (m/s^2)
    let vt;
    const wetG = T.wet > 0 ? 1 - (S.WET_MU ?? (S.KIND === 'bike' ? 0.3 : 0.27)) * 1.12 * T.wet : 1;
    if (rel < g.limIn || rel > g.limOut) {
      const VM = speedProfile(T, S, wetG);
      const j = (c.idx + Math.round((v * 0.35 + 4) / T.ds)) % T.n;
      vt = Math.min(VM[j], VM[c.idx] * 1.04) * 0.95;
      if (rel < g.limIn) vt = Math.min(vt, Math.sqrt(LIM * LIM + 2 * B * Math.max(0, g.limIn - rel - 6)));
      if (rel > g.rE0 && rel < g.limIn) vt = Math.min(vt, 30 + Math.max(0, g.limIn - rel) * 0.5);   // the entry road is narrow
    } else vt = LIM;
    // SPACE: low gravity and ice give less braking, so stop for the box sooner
    const gS = clamp((T.gravity ?? 1) * (T.mu ? T.mu[c.idx] ?? 1 : 1), 0.15, 1);
    if (!p.served) vt = Math.min(vt, Math.sqrt(2 * (k === 'truck' ? 3 : 3.5) * gS * Math.max(0, p.stopRel - rel - 0.25)) + (p.stopRel - rel > 0.6 ? 0.6 : 0));
    else if (p.phase === 'out') vt = Math.min(vt, 9);
    // never into the back of a slower car in the lane
    for (const o of this.cars) {
      if (o === c || !inPits(o)) continue;
      const ro = g.rel(o.s), gap = ro - rel;
      if (gap <= 0 || gap > 25 || Math.abs(g.o * (o.lat || 0) - g.o * (c.lat || 0)) > 2.3) continue;
      vt = Math.min(vt, Math.max(0, o.v) + Math.sqrt(2 * 4 * Math.max(0, gap - (k === 'truck' || o.kind === 'truck' ? 9 : 7.5))));
    }
    let throttle = 0, brake = 0;
    if (vt < 0.3 && v < 0.6) return { throttle: 0, brake: 0, steer };   // rolling to a stop (a held brake would reverse)
    if (v < vt - 0.5) throttle = clamp((vt - v) / 2, 0.35, 1);
    else if (v > vt + 0.6) brake = clamp((v - vt) / 5, 0.15, 1);
    else throttle = 0.3;
    return { throttle, brake, steer };
  }
  // The pit limiter: past the pit-entry line no throttle above the limit, and the brakes bring you down to it.
  limit(c, inp) {
    const p = c.pit;
    if (!this.enabled || !p || !p.lim) return inp;
    const LIM = pitLimit(c), v = c.v;
    const out = { ...inp };
    if (v > LIM - 0.3) out.throttle = 0;
    else out.throttle = Math.min(out.throttle || 0, clamp((LIM - 0.3 - v) / 1.5, 0, 1));
    if (v > LIM + 0.4) out.brake = Math.max(out.brake || 0, clamp((v - LIM) / 3, 0.2, 1));
    return out;
  }
  // After stepCar: hold a car in its box during the stop (bikes up on the rear stand, rider upright).
  hold(c) {
    const p = c.pit;
    if (!p || (p.phase !== 'service' && p.phase !== 'release') || !p.hold) return;
    c.x = p.hold.x; c.z = p.hold.z; c.h = p.hold.h; c.v = 0; c.vy = 0; c.yawRate = 0; c._lx = c.x; c._lz = c.z;
    if (c.kind === 'bike') { c.lean = 0; c.stoppie = p.phase === 'service' ? 0.12 : 0; c.wheelie = 0; c.tuck = 0; }
  }

  // the wheel the gun is on during the tyre change (0..3, a bike 0..1), else -1 (sound cue)
  gunWheel(c) {
    const p = c?.pit;
    if (!p || p.phase !== 'service' || !p.sv) return -1;
    const t = p.el - PITS.OVERHEAD * 0.5;
    if (t < 0 || t >= p.sv.tyresT) return -1;
    return Math.floor((t / p.sv.tyresT) * (kindOf(c) === 'bike' ? 2 : 4));
  }

  // ---- HUD ----
  status(c) {
    if (!this.enabled || !c) return null;
    const p = c.pit || null, g = this.g;
    const st = { active: true, phase: p?.phase || '', want: !!p?.want, plan: p?.plan || 'auto', lim: !!p?.lim, limit: Math.round(pitLimit(c) * 3.6),
      stops: p?.stops || 0, laneT: p?.laneT || 0, stopT: p?.stopT || 0, held: p?.phase === 'release' && p.held > 0.05, queued: !!p?.queued,
      left: p?.left || 0, total: p?.sv?.total || 0, items: null, el: p?.el || 0 };
    if (p?.sv) {
      // tyres and wing together from the start, then body, then parts, after the overhead
      let tb = PITS.OVERHEAD + Math.max(p.sv.tyresT, p.sv.wingT);
      st.items = p.sv.items.map((it) => {
        let end;
        if (it.par) end = PITS.OVERHEAD * 0.5 + it.t; else { tb += it.t; end = tb; }
        return { label: it.label, t: it.t, done: p.phase !== 'service' || p.el >= end };
      });
    }
    // how far to the pit entry (for the touch Box button): metres along the lap to the entry road
    if (g) { let d = g.rE0 - g.rel(c.s); if (d < 0) d += g.L; st.toEntry = d; }
    return st;
  }

  // ---- crew: where each team's crew should stand this frame (world x, z, yaw), for people.js ----
  // Returns Map(team index -> { gun, tyre, chief }), each [x, z, yaw] (null = at home by the garage).
  // Works on live cars and on replay proxies (they carry c.pitCode from the replay).
  crewTargets(cars) {
    const out = new Map();
    if (!this.active) return out;
    const g = this.g;
    for (const c of cars) {
      let phase = c.pit?.phase || '', frac = 0, box = c.pit?.box;
      if (c.replay) { const code = c.pitCode || 0; phase = code >= 3 && code < 4 ? 'service' : code >= 4 && code < 5 ? 'release' : code >= 2 && code < 3 ? 'box' : ''; frac = code % 1; box = c.box ?? 0; }
      if (!phase || phase === 'in' || phase === 'out' || phase === 'exit') continue;
      box = clamp(box | 0, 0, this.boxes - 1);
      const br = g.boxRel(box, this.boxes);
      let x, z, h;
      if (phase === 'box') {
        const d = br - g.rel(c.s);
        if (d > 45 || d < -3) continue;
        const q = at(this.T, g.sc + br, g.o * g.Lb); x = q.x; z = q.z; h = q.ang;
      } else { x = c.x; z = c.z; h = c.h; }
      if (!c.replay && phase === 'service' && c.pit.sv) frac = clamp(c.pit.el / c.pit.sv.total, 0, 0.999);
      out.set(box, crewPoses(kindOf(c), g.o, x, z, h, phase, frac, !c.replay && c.pit?.sv ? c.pit.sv : null));
    }
    return out;
  }
}

// Crew stations around a car at (x, z) heading h in its box; o = garage side (+1 = driver's right).
// phase 'box' (waiting for it), 'service' (frac 0..1 through the stop), 'release' (stepping back).
const FACE = (fx, fz) => Math.atan2(-fx, -fz);   // people.js yaw that faces direction (fx, fz)
export function crewPoses(kind, o, x, z, h, phase, frac = 0, sv = null) {
  const ch = Math.cos(h), sh = Math.sin(h), rx = -sh, rz = ch;   // forward and right of the car
  const W = kind === 'truck' ? { fF: 1.55, fR: -2.15, l: 2.3, nose: 4.3 } : kind === 'bike' ? { fF: 0.7, fR: -0.7, l: 0.8, nose: 2.2 } : { fF: 1.75, fR: -1.7, l: 1.75, nose: 3.4 };
  const pt = (f, l, look) => {
    const px = x + ch * f + rx * l, pz = z + sh * f + rz * l;
    const lx = look ? look[0] - px : x - px, lz = look ? look[1] - pz : z - pz;
    return [px, pz, FACE(lx, lz)];
  };
  // wheel stations: near front, near rear, far rear, far front (a bike: rear then front, from the garage side)
  const wheels = kind === 'bike' ? [[W.fR, o * W.l], [W.fF, o * W.l]] : [[W.fF, o * W.l], [W.fR, o * W.l], [W.fR, -o * W.l], [W.fF, -o * W.l]];
  const nose = pt(W.nose, 0);
  if (phase === 'box') return { gun: pt(W.fF, o * (W.l + 0.9)), tyre: pt(W.fR, o * (W.l + 0.9)), chief: nose };
  if (phase === 'release') return { gun: pt(W.fF + 0.6, o * (W.l + 1.2)), tyre: pt(W.fR - 0.4, o * (W.l + 1.2)), chief: pt(W.nose - 0.8, o * (W.l + 0.9)) };
  // service timeline: tyres (and the wing) first, then body / parts
  const total = sv ? sv.total : 1, tT = sv ? sv.tyresT : 0.7 * total, t = frac * total - PITS.OVERHEAD * 0.5;
  if (t < 0 || !sv || t < tT) {
    const u = clamp(t / Math.max(0.1, tT), 0, 0.999), w = wheels[Math.floor(u * wheels.length)];
    const sgn = Math.sign(w[1]) || o;
    return { gun: pt(w[0], w[1] + sgn * 0.15, [x + ch * w[0] + rx * w[1], z + sh * w[0] + rz * w[1]]),
      tyre: pt(w[0] - 0.75, w[1] + sgn * 0.7, [x + ch * w[0] + rx * w[1], z + sh * w[0] + rz * w[1]]), chief: nose };
  }
  // repairs: two at the bodywork on the garage side / at the nose, the chief in front
  return { gun: pt(0.2, o * (W.l - 0.6)), tyre: pt(W.fF + 0.7, -o * (W.l - 0.6)), chief: nose };
}

// Replay code for a car's pit state: 0 racing, 1 in / out / exit (lane), 2 box, 3 + frac service, 4 release.
export function pitCode(c) {
  const p = c.pit; if (!p || !p.phase) return 0;
  if (p.phase === 'box') return 2;
  if (p.phase === 'service') return 3 + clamp(p.sv ? p.el / p.sv.total : 0, 0, 0.999);
  if (p.phase === 'release') return 4;
  return 1;
}
