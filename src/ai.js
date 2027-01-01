// Computer drivers: pure-pursuit steering on the racing line, braking to the circuit's speed profile,
// scaled by each driver's skill. On top of that they race: they use the tow and pull out before a
// braking zone to pass, cover the inside when a car is close behind, leave room for a car alongside,
// vary their braking points a little, make the odd small mistake (lower skill = more often), manage
// wheelspin, drive within a damaged car's real limits and recover from spins and barrier hits.
// DAMAGE: the physics makes a damaged car slower (the same for the player and the AI); the AI only plans
// with the grip that is really left (damageGrip), runs wide more often, stops defending and moves off the
// line on a straight to let faster cars through when it is badly hurt.
// Works for any vehicle spec (c.spec: single-seater, superbike or race truck). The track's speed profile T.vmax is
// built for the car; other specs get their own profile from their grip and brakes (speedProfile).
import { P, maxSteerAt, latLimit, brakeDecel, remount, damageGrip, damagePower } from './physics.js';
import { tyreState } from './tyres.js';   // TYRES: worn / flat-spotted tyres brake earlier; a puncture limps off line

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// Computer drivers keep a little grip in hand for traffic and slides: spec.AI_MARGIN (car 0.985).
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Small deterministic generator per car, so races and tests are repeatable.
function rng(st) {
  st.seed = (st.seed * 1664525 + 1013904223) >>> 0;
  return st.seed / 4294967296;
}

function brain(c, drv) {
  if (!c.ai) {
    c.ai = {
      // drv.seed (set per race by main.js) makes each race play out differently; without it (tests) races repeat
      seed: (Math.round((drv.skill || 0.9) * 1e4) * 7919 + (c.idx || 0) * 104729 + (drv.seed || 0)) >>> 0,
      zone: false, bv: 0, mistake: null, mistakeT: 0, wideSide: 0,
      defend: 0, defendT: 0, attack: 0, attackT: 0,
      slowT: 0, reverseT: 0, revSteer: 0, lastT: c.t || 0,
      // TYRES: a separate generator for over-braking, so the rest of the AI's choices stay as they were
      tseed: (Math.round((drv.skill || 0.9) * 1e4) * 31337 + (c.idx || 0) * 7919 + 0x5bd1e995 + Math.imul(drv.seed || 0, 3)) >>> 0, lockPlan: 0, lockT: 0,
    };
  }
  return c.ai;
}

// Speed profile for a vehicle spec on track T: corner speed from its grip, then braking zones from its
// brakes (same method as track.js uses for T.vmax). The car's spec returns T.vmax itself. Cached per track.
const profiles = new WeakMap();
// g < 1 (rain): corner speeds from the reduced grip and longer braking zones; cached in steps of 0.02.
export function speedProfile(T, S = P, g = 1) {
  g = g >= 0.995 ? 1 : Math.max(0.4, Math.round(g * 50) / 50);
  if (S === P && g === 1) return T.vmax;
  let m = profiles.get(T);
  if (!m) { m = new Map(); profiles.set(T, m); }
  let byG = m.get(S);
  if (!byG) { byG = new Map(); m.set(S, byG); }
  let vm = byG.get(g);
  if (vm) return vm;
  const n = T.n;
  vm = new Float64Array(n);
  const mu0 = S.MU * 0.96 * g, gF = T.gravity ?? 1, sm = T.mu;   // space circuits: gravity and polished ice
  for (let i = 0; i < n; i++) {
    const c = Math.abs(T.curvS[i]) * (gF < 1 ? 0.97 : 0.9);   // low gravity: no downforce margin, plan the corner tighter
    const mu = sm ? mu0 * sm[i] : mu0;
    const den = c - mu * S.DF;
    vm[i] = den <= 0 ? S.VTOP : Math.min(S.VTOP, Math.sqrt((mu * S.G * gF) / den));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = (i + 1) % n;
      const v2 = vm[j] ** 2 + 2 * brakeDecel(vm[j], S, gF) * (sm ? sm[j] : 1) * g * (S.AI_BRAKE ?? 0.8) * T.ds;   // TRUCK: AI_BRAKE 0.7, brakes early; space: gravity and ice
      if (vm[i] ** 2 > v2) vm[i] = Math.sqrt(v2);
    }
  }
  byG.set(g, vm);
  return vm;
}

// Upcoming corner within `dist` metres: the curvature sign of the tightest point, and its speed.
export function nextCorner(c, T, dist, VM = T.vmax) {   // also used by assist.js
  let minV = Infinity, side = 0, at = 0, j0 = c.idx;
  const steps = Math.round(dist / T.ds);
  for (let k = 0; k <= steps; k += 2) {
    const j = (c.idx + k) % T.n;
    if (VM[j] < minV) { minV = VM[j]; side = Math.sign(T.curvS[j]); at = k * T.ds; j0 = j; }
  }
  return { minV, side, at, j: j0 };
}

// Inverse of the physics tyre curve below the peak: slip (as a fraction of peak) for a force fraction u.
function invTyre(u) {
  u = clamp(u, 0, 0.999);
  let x = u / 1.5;
  for (let k = 0; k < 6; k++) x -= (x * (1.5 - 0.5 * x * x) - u) / Math.max(0.05, 1.5 - 1.5 * x * x);
  return clamp(x, 0, 1);
}

// Cornering speed for path curvature `cv` with grip `mu` (same formula as the track's speed profile).
function vCorner(cv, mu, S = P, df = 1, gF = 1) {   // gF: SPACE low gravity
  const den = cv - mu * S.DF * df;
  return den <= 0 ? S.VTOP : Math.min(S.VTOP, Math.sqrt((mu * S.G * gF) / den));
}

export function aiInput(c, T, drv, cars) {
  const st = brain(c, drv);
  const now = c.t || 0, dt = clamp(now - st.lastT, 0, 0.1); st.lastT = now;
  const S = c.spec || P;
  const gF = T.gravity ?? 1;   // space circuits: gravity as a fraction of Earth's
  // in the rain the AI plans with the grip on the racing line (drier once a line forms)
  const g = T.wet > 0 ? 1 - (S.WET_MU ?? (S.KIND === 'bike' ? 0.3 : 0.27)) * 1.12 * T.wet * (1 - 0.6 * (T.lineDry || 0)) : 1;   // a little margin: wet grip is less predictable
  const VM = speedProfile(T, S, g);
  // A fallen bike: the rider is off, no input until the physics remounts it.
  if (c.fallen > 0) {
    st.reverseT = 0; st.slowT = 0; st.mistake = null; st.attack = 0; st.defend = 0; st.ext = 0;
    return { throttle: 0, brake: 0, steer: 0 };
  }
  const v = Math.max(0, c.v);
  const skill = drv.skill;
  const dh = wrap(c.h - T.ang[c.idx]);   // heading error vs the track direction

  // ---------- recovery: stuck against a barrier, or facing the wrong way ----------
  if (st.reverseT > 0) {
    st.reverseT -= dt;
    st.revMoved = Math.max(st.revMoved || 0, Math.abs(c.v));
    if (st.revFwd) return { throttle: 0.6, brake: 0, steer: -st.revSteer };   // the forward leg of a three-point turn
    return { throttle: 0, brake: 1, steer: st.revSteer };
  }
  if (Math.abs(c.v) < 2) st.slowT += dt; else st.slowT = 0;
  const nearWall = Math.abs(c.lat) > T.wall - 4;
  if ((st.slowT > (S.AI_UNSTICK ?? 0.7) && (nearWall || Math.abs(dh) > 1.2)) || (Math.abs(c.v) < 2 && Math.abs(dh) > 2.2)) {
    // Reverse away: steering while reversing turns the nose back toward the track direction.
    st.reverseT = Math.abs(dh) > 1.2 ? 1.4 : 0.9;
    st.revSteer = Math.abs(dh) > 0.25 ? Math.sign(dh) : -Math.sign(c.lat);
    // If the last reverse got nowhere (the rear is against the wall), go forward this time.
    st.revFwd = st.revMoved !== undefined && st.revMoved < 1 ? !st.revFwd : false;
    st.revMoved = 0;
    st.slowT = 0;
    return { throttle: 0, brake: 1, steer: st.revSteer };
  }
  // Spun by an item: wait it out on the brakes.
  if (c.fx && c.fx.spin > 0) return { throttle: 0, brake: 1, steer: 0 };
  // Spinning or sliding badly: both feet in until it is under control.
  if (Math.abs(dh) > 1.3 && v > 4) return { throttle: 0, brake: 1, steer: 0 };

  const look = (8 + v * 0.34) * (S.AI_LOOK ?? 1);   // TRUCK: looks further ahead (heavy, slow to turn)
  const j = (c.idx + Math.round(look / T.ds)) % T.n;
  const base = T.line[j] + (drv.lane || 0);
  let off = base;
  const corner = nextCorner(c, T, 40 + v * 2.2, VM);
  const realCorner = corner.minV < S.VTOP * 0.9;
  const brakingSoon = realCorner && corner.minV < v - 6;

  // ---------- braking-zone bookkeeping: braking point variance and mistakes ----------
  if (brakingSoon && !st.zone) {
    st.zone = true;
    st.bv = (rng(st) * 2 - 1) * Math.max(0.004, 1.03 - skill) * 0.12;
    // DAMAGE: a damaged car is harder to place: more mistakes, mostly running wide
    const hurt = (Math.max(0, (c.damage || 0) - 0.3) * 0.25 + (c.wingDamage || 0) * 0.08 + (c.partsFx?.wobble || 0) * 12) * Math.min(1, gF);   // SPACE: on ice / in low gravity a wide moment already costs far more
    const pm = Math.max(0, 0.95 - skill) * 0.8 + hurt;
    if (!st.mistake && rng(st) < pm) {
      // FEEL: or too much throttle on the way out ('power': the rear steps out and the driver catches it)
      const mr = rng(st);
      st.mistake = mr < 0.45 + hurt * 2 || corner.minV > 45 ? 'wide' : mr < 0.7 || gF < 1 ? 'lock' : 'power';
      st.mistakeT = st.mistake === 'wide' ? 2.5 : st.mistake === 'power' ? 4 : 0.35;
      st.powerT = 0;
      st.wideSide = -corner.side;
    }
    // TYRES: now and then the driver over-brakes into the turn-in and locks a front wheel (lower skill = more
    // often: ~14% of braking zones on Easy rivals, ~5% on Hard). Same LCG as rng(), on its own seed.
    st.tseed = (st.tseed * 1664525 + 1013904223) >>> 0;
    const pl = st.tseed / 4294967296;
    if (st.lockPlan !== 2) { st.lockPlan = gF >= 1 && pl < clamp((0.99 - skill) * 0.9, 0.004, 0.25) ? 1 : 0; st.lockT = 0; }   // SPACE: no planned lock-ups in low gravity (a locked wheel on ice slides off for good)
  } else if (!brakingSoon && corner.minV > v + 4) { st.zone = false; st.defended = false; }
  if (st.mistake) { st.mistakeT -= dt; if (st.mistakeT <= 0) st.mistake = null; }
  if (st.mistake === 'wide') off += st.wideSide * 2.2;
  // TYRES: tyre state; a punctured car keeps off the racing line (the tyre is gone, let the others by)
  const tys = tyreState(c);
  if (tys && tys.punct) off = base + (T.line[j] > 0 ? -1 : 1) * 3.4;

  // ---------- racing: tow, attack, defend, leave room ----------
  let ahead = null, aheadGap = Infinity, behindGap = Infinity, followCap = Infinity, hazard = false, chaser = null, chaserGap = Infinity;
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  if (cars) {
    for (const o of cars) {
      if (o === c) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      const fwd = dx * ch + dz * sh;
      if (Math.abs(fwd) > 130) continue;
      const dl = o.lat - c.lat;
      const range = Math.max(50, Math.min(125, 12 + (v * v - o.v * o.v) / 30));
      if (fwd > 2 && fwd < range && Math.abs(dl) < 6 && fwd < aheadGap) { ahead = o; aheadGap = fwd; }
      if (fwd < -2 && fwd > -14 && Math.abs(dl) < 6) behindGap = Math.min(behindGap, -fwd);
      if (fwd < -2 && fwd > -40 && -fwd < chaserGap && o.v > v + 1 && !o.finished) { chaser = o; chaserGap = -fwd; }   // DAMAGE
    }
  }
  if (ahead) {
    const closing = v - ahead.v;
    // FEEL: a car turned across the track (spun, crashed) sticks out further sideways than one pointing down it
    const aI = ahead.idx ?? c.idx, aH = Math.abs(wrap((ahead.h ?? 0) - (T.ang[aI] ?? 0))), xw = aH > 0.5 ? 1.3 * Math.abs(Math.sin(aH)) : 0;
    const inLine = Math.abs(ahead.lat - off) < 3.2 + xw;
    // A much slower car in the way (spun, crashed, recovering) is a hazard: go round it now.
    hazard = closing > 8 && aheadGap < 12 + (v * v - ahead.v * ahead.v) / 25;
    // Attack: in the tow and a braking zone coming, or simply faster; go for the inside of the corner.
    if ((c.tow > 0.25 && brakingSoon && aheadGap < 50) || (aheadGap < 24 && closing > 0.5 && inLine) || (hazard && inLine)) {
      if (!st.attack) {
        let side = (!hazard && realCorner && corner.side) || (ahead.lat > 0 ? -1 : 1);
        const room = (sd) => (sd > 0 ? T.hw - 1.6 - ahead.lat : ahead.lat + T.hw - 1.6) - xw;
        if (room(side) < 3.8) side = -side;
        st.attack = side; st.attackT = 3;
      }
    }
    if (st.attack) {
      const want = ahead.lat + st.attack * (4.2 + xw);
      off = st.attack > 0 ? Math.max(off, want) : Math.min(off, want);
    }
    // Don't drive into the back of it: match speed if there is no room to pass.
    const stillInLine = Math.abs(ahead.lat - c.lat) < 2.6 + xw || Math.abs(ahead.lat - off) < 2.6 + xw;
    if (stillInLine && aheadGap < 7 + Math.max(0, closing) * 1.3) followCap = Math.max(0, ahead.v - 0.5 - (aheadGap < 5 ? 2 : 0));
    // Not past it yet and it is a hazard: brake so we could stop behind it if the gap doesn't open.
    if (hazard && stillInLine) {
      const room = Math.max(0, aheadGap - 9);
      followCap = Math.min(followCap, Math.sqrt(ahead.v * ahead.v + 2 * S.AI_FOLLOW_DECEL * gF * room));
    }
  }
  if (st.attack) { st.attackT -= dt; if (st.attackT <= 0 || !ahead) st.attack = 0; }

  // DAMAGE: badly hurt (60%+ damage, no front wing or a limping car): no defending, and on a straight it
  // moves off the line to let a faster car through.
  const crippled = (c.damage || 0) >= 0.6 || (c.wingDamage || 0) >= 0.9;
  if (crippled && chaser && !brakingSoon && !st.attack && v > 15) { st.yieldT = 2; st.yieldSide = chaser.lat >= c.lat ? -1 : 1; }
  if (st.yieldT > 0) {
    st.yieldT -= dt;
    if (!brakingSoon) off = st.yieldSide * (T.hw - 2.6);
  }
  // Defend: a car close behind and a braking zone coming: cover the inside, once per corner.
  if (!crippled && behindGap < 12 && brakingSoon && corner.at < 160 && !st.defend && !st.defended && !st.attack && corner.side) {
    st.defended = true;
    st.defend = corner.side; st.defendT = 2.2;
  }
  if (st.defend) {
    off = st.defend * (T.hw - 2.6);
    st.defendT -= dt; if (st.defendT <= 0) st.defend = 0;
  }

  // Move across the track progressively, never as a sudden swerve (about 3.5 m/s sideways).
  if (st.ext === undefined) st.ext = 0;
  const sideRate = hazard ? 7 : gF < 1 ? 2.4 : 3.5;   // low gravity: gentler moves, a nudge there is hard to catch
  st.ext += clamp(off - base - st.ext, -sideRate * dt, sideRate * dt);
  off = base + st.ext;

  // Leave room: never steer onto a car alongside.
  if (cars) {
    for (const o of cars) {
      if (o === c) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      const fwd = dx * ch + dz * sh;
      if (Math.abs(fwd) > (S.AI_ALONG ?? 6)) continue;   // TRUCK: longer vehicles
      const dl = o.lat - c.lat;
      if (Math.abs(dl) > 5.5) continue;
      const gap = (S.AI_GAP ?? 3.0) + (gF < 1 && S.KIND === 'truck' ? 0.6 : 0);   // TRUCK: wider vehicles leave a wider gap (more in low gravity)
      if (dl > 0) off = Math.min(off, o.lat - gap);
      else off = Math.max(off, o.lat + gap);
    }
  }

  // low gravity: stay further from the edge, there is little grip to catch a slide (and on polished ice, keep to the middle)
  const lim = T.hw - (gF < 1 ? 2.6 + (T.mu ? 6 * (1 - Math.min(T.mu[c.idx], T.mu[j])) : 0) : 1.6);
  off = clamp(off, -lim, lim);

  // ---------- steering: pure pursuit plus a little counter-steer when the rear slides ----------
  // Aim from the direction the car is actually travelling, not where its nose points (body slip).
  const hv = c.h + (v > 5 ? Math.atan2(c.vy || 0, v) : 0);
  const cv = Math.cos(hv), sv = Math.sin(hv);
  const tx = T.px[j] + T.nx[j] * off, tz = T.pz[j] + T.nz[j] * off;
  const dx = tx - c.x, dz = tz - c.z;
  const fwd = dx * cv + dz * sv;
  const side = -dx * sv + dz * cv;
  const alpha = Math.atan2(side, Math.max(0.1, fwd));
  const kappa = (2 * Math.sin(alpha)) / look;           // path curvature pure pursuit asks for
  let ang = Math.atan(S.WB * kappa);
  // The tyres need slip angles to corner (front more than rear: understeer). Add them, so the car
  // actually follows the curvature asked for instead of drifting wide near the limit.
  const use = Math.min(0.98, (v * v * Math.abs(kappa)) / Math.max(1, latLimit(v, undefined, S, gF)));
  ang += Math.sign(kappa) * (S.ALPHA_PEAK * invTyre(use / S.MU_F) - S.ALPHA_PEAK_R * invTyre(use / S.MU_R));
  const saX = Math.abs(c.slipAngle || 0) - 0.08;   // counter-steer only once the rear is really sliding
  if (saX > 0) ang += 0.8 * Math.sign(c.slipAngle) * saX;
  const steer = clamp(ang / maxSteerAt(v, S), -1, 1);
  let steerOut = steer;   // TYRES: the over-brake below may add to it

  // ---------- speed ----------
  // TYRES: worn or flat-spotted tyres: look further down the speed profile, so the braking starts earlier
  const early = tys ? 1 + 0.25 * tys.wear + 0.5 * tys.flat : 1;
  const k = (c.idx + Math.round((v * 0.35 + 4) * early / T.ds)) % T.n;
  let target = Math.min(VM[k], VM[c.idx] * 1.04) * skill * (1 + st.bv) * S.AI_MARGIN;
  // The speed profile assumes the racing line and clean air. Off the line (passing, defending, giving
  // room), in dirty air, on cold tyres or with a broken wing, the next corner is slower: scale for it.
  if (VM[k] < S.VTOP * 0.98 && corner.j !== undefined) {
    const cv = Math.abs(T.curvS[corner.j]) * 0.9;
    const offLine = Math.abs(off - T.line[corner.j]);
    const warm = 1 - S.WARM_GRIP * Math.max(0, 1 - (c.tyreT || 0) / S.WARM_T);
    // Big steering angles tilt the front tyre force backwards, so slow corners give a bit less grip.
    const steerCost = Math.cos(S.WB * cv + S.ALPHA_PEAK) * 0.985;
    // DAMAGE: the grip the damaged car really has (physics damageGrip); the weaker axle sets the corner
    // speed (the rear has MU_R / MU_F more in hand, so a front loss bites first)
    const DG = damageGrip(c, S);
    const axle = Math.min(1, DG.front, DG.rear * S.MU_R / S.MU_F);
    const mu = S.MU * 0.96 * steerCost * (1 - S.DIRTY_GRIP * (c.dirty || 0)) * warm * axle;
    const ratio = vCorner(cv * (1 + 0.05 * offLine), mu, S, DG.df, gF) / vCorner(cv, S.MU * 0.96, S, 1, gF);
    target *= Math.min(1, ratio);
  }
  if (gF < 1) target *= 1 - (S.KIND === 'truck' ? 0.2 : S.KIND === 'stock' ? 0.12 : 0.03) * (1 - gF) * (T.mu ? 2 - T.mu[k] : 1);   // low gravity / polished ice: more in hand (TRUCK: 5.3 t slides a long way; STOCK: 1.55 t on hard tyres, less)
  if (tys && tys.punct) target *= 0.85;   // TYRES: limping on a puncture (physics also caps the speed)
  if (st.mistake === 'wide') target *= 1.015;
  // FEEL: attacking into a braking zone: brakes a touch later than usual (the pass is made on the brakes)
  if (st.attack && brakingSoon && ahead && aheadGap < 30) target *= 1 + 0.012 * clamp((skill - 0.88) / 0.08, 0, 1);
  target = Math.min(target, followCap);
  let throttle = 0, brake = 0;
  if (v < target - 0.6) throttle = 1;
  else if (v > target + 1.2) brake = clamp((v - target) / (gF < 1 ? 7 * Math.max(0.25, gF) : 7), 0.2, 1);   // low gravity: brake harder for the same overspeed
  else throttle = Math.min(1, 0.45 * (gF < 1 ? Math.max(0.15, gF) : 1) / Math.max(0.3, damagePower(c, S)));   // DAMAGE: weaker engine needs more pedal; SPACE: low gravity needs less
  if (st.mistake === 'lock' && v > 15) { brake = 1; throttle = 0; }
  // TYRES: the over-brake: still on the pedal as the wheel turns in, full pedal for up to ~0.5 s. Armed at the
  // start of the braking zone; given up if the corner never asks for real steering (a fast sweeper).
  if (st.lockPlan === 1) {
    st.lockT += dt;
    if (v > 12 && Math.abs(c.steer || 0) > 0.06 && behindGap > 15) { st.lockPlan = 2; st.lockT = 0; }   // not with a car on its gearbox
    else if (st.lockT > 6) { st.lockPlan = 0; st.lockT = 0; }
  }
  if (st.lockPlan === 2) {
    st.lockT += dt;
    if (st.lockT > 0.5 || v < 12) { st.lockPlan = 0; st.lockT = 0; } else { brake = 1; throttle = 0; }
  }
  // ...and turns in a little too eagerly on it (locked fronts understeer, so it runs a touch wide)
  if (st.lockPlan === 2) steerOut = clamp(steer + Math.sign(steer) * 0.06 / Math.max(0.05, maxSteerAt(v, S)), -1, 1);
  // Running out of road on the outside of a corner: lift, and brake a little if it is getting worse.
  const outward = -Math.sign(T.curvS[c.idx] || 0);
  // JAM: only at speed. At walking pace the 0.2 cap kept a car in the outside runoff below 2 m/s, so the
  // unstick reverse fired again and again (reverse, creep, reverse) until race control remounted it.
  if (outward && v > 6 && Math.sign(c.lat) === outward && Math.abs(c.lat) > T.hw - 1.2 && Math.abs(T.curvS[c.idx]) > 0.003) {
    throttle = Math.min(throttle, 0.2 * (gF < 1 ? Math.max(0.15, gF) : 1));
    if (Math.abs(c.lat) > T.hw - 0.3 && v > target - 3 && v > 15) brake = Math.max(brake, 0.2);
  }
  // Traction control by feel: ease the throttle when the rear starts to step out.
  const sa = Math.abs(c.slipAngle || 0);
  // FEEL: the 'power' mistake: on the exit (past the slowest point, still turning) the driver goes to full throttle
  // too early for ~0.45 s and skips the feel for traction; the counter-steer above catches the slide
  let gun = false;
  if (st.mistake === 'power' && !brakingSoon && v > 8 && v < 45 && Math.abs(c.steer || 0) > 0.05 && throttle > 0) {
    st.powerT = (st.powerT || 0) + dt;
    if (st.powerT < 0.45) { throttle = 1; gun = true; } else st.mistake = null;
  }
  if (throttle > 0 && sa > 0.05 && !gun) throttle *= clamp(1 - (sa - 0.05) * 10, 0.15, 1);
  // FEEL: brakes by feel too: braking moves the weight forward and shares the rear tyres' grip, so when the rear
  // starts to step out under braking the driver gives some pedal back (unless a planned lock-up is playing out);
  // only at speed and only while the slide can still be caught: once it is a spin (slip past ~3.5x peak) it is
  // both feet in, and at crawling speed after a spin the brakes are needed to gather the car up
  const saK = sa / (S.ALPHA_PEAK_R || 0.07);
  if (brake > 0 && v > 15 && saK > 0.6 && saK < 3.5 && st.lockPlan !== 2 && st.mistake !== 'lock') brake *= clamp(1 - (saK - 0.6) * 1.5, 0, 1);
  if (c.onGrass) throttle = Math.min(throttle, 0.6);
  if (c.onGrass && gF < 1 && v < 8 && !brake) throttle = Math.max(throttle, 0.4);   // low gravity: keep driving back to the track
  st.off = off; st.target = target;
  return { throttle, brake, steer: steerOut };
}

// Race-control recovery for computer drivers: a car stuck below 2 m/s for `after` seconds (spun into a
// barrier, pinned in a pile-up) is put back on the track pointing the right way, like the player's R key.
export function autoRecover(c, T, dt, after = 3) {
  if (c.finished || (c.fallen || 0) > 0 || (c.air || 0) > 0) { c.stuckT = 0; return false; }
  // stuck: nearly stopped, or off the track and crawling (on ice a stranded car rocks back and forth above 2 m/s)
  const slow = Math.abs(c.v) < 2 || (c.onGrass && Math.abs(c.v) < 6 && Math.abs(c.lat || 0) > T.hw + 1);
  c.stuckT = slow ? (c.stuckT || 0) + dt : 0;
  if (c.stuckT < after) return false;
  c.stuckT = 0;
  remount(c, T);
  c.recoveries = (c.recoveries || 0) + 1;
  return true;
}
