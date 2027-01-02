// Podium celebrations: the top three climb out, helmets off, and celebrate on their steps.
//   const cel = createCelebration(parent, drivers, { calm })
//     drivers: [{ livery: {main, accent, helmet}, player, name, x, y, z, winnerAt: [x, z] }] in P1, P2, P3 order;
//       (x, y, z) is where the driver stands in the parent's frame; every driver faces the parent's +x.
//   cel.update(dt)   cel.figures[k].root (Object3D)   cel.stats()   cel.dispose()
// Each driver is a small jointed figure (capsules and spheres; arms and legs posed by two-bone IK) acting out
// a script of beats: the winner jumps (crouch, take-off, airtime, landing squash), punches the air, turns to
// both grandstands and lifts the trophy; second place is rueful for a moment (hands on hips, a shake of the
// head) and then turns and applauds the winner; third is simply delighted (hops, both arms up, clapping).
// The player's driver, when on the podium, gets the biggest reaction. Beats cross-fade; breathing and blinks
// run underneath; the three start out of step. Faces are canvas textures redrawn when the expression changes
// (open smile, raised brows, eyes squeezed with joy, a pressed-lip rueful look). Detail from quality.js:
// Low uses coarse meshes, small faces, fewer redraws and no shadows. No DOM at import time (Node tests run it:
// without a document the faces are plain skin).
import * as THREE from '../vendor/three.module.js';
import { detail } from './quality.js';
import { useSkyEnv } from './sky.js';
import { identityOf, ROSTER_BY_NUMBER, helmetTexture, visorMaterial, suitTexture } from './identity.js';   // IDENTITY: who each driver is

const SKINS = [0xf1c9a5, 0xe0ae88, 0xc68c62, 0xa36b46, 0x7a4b2f, 0xf5d6bd];
const HAIRS = [0x2a1c14, 0x121010, 0x6a4a2c, 0xc29a58, 0x7f3a1c, 0x3b2a20];
const GRAV = 9.81;
const L_UP = 0.29, L_LO = 0.27, L_TH = 0.45, L_SH = 0.44;      // upper arm, forearm, thigh, shin (m)
const SH_X = 0.2, SH_Y = 0.49;                                  // shoulders in the spine frame
const HIP_X = 0.095, HIP_Y = -0.05, ANKLE = 0.075;
const HIPS_STAND = ANKLE + (L_TH + L_SH) * 0.992 - HIP_Y;       // hips height standing, knees almost straight
const HEAD_R = 0.112;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const easeOut = (x) => { x = clamp(x, 0, 1); return 1 - (1 - x) * (1 - x); };
const lerp = (a, b, k) => a + (b - a) * k;
const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
function rng(seed) { let s = seed || 1; return () => { s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0; return ((s >>> 0) % 100000) / 100000; }; }

// ---------- expressions ----------
// smile -1..1 (mouth corners), open 0..1 (jaw), squint 0..1 (cheeks push the eyes shut), brow -1..1 (raise),
// sad 0..1 (inner brows up), asym 0..1 (one mouth corner down: a rueful twist), blush 0..1
const FACE_KEYS = ['smile', 'open', 'squint', 'brow', 'sad', 'asym', 'blush'];
const FACES = {
  neutral: { smile: 0.1, open: 0, squint: 0.05, brow: 0, sad: 0, asym: 0, blush: 0.05 },
  smile: { smile: 0.65, open: 0.1, squint: 0.3, brow: 0.2, sad: 0, asym: 0, blush: 0.3 },
  grin: { smile: 0.95, open: 0.4, squint: 0.5, brow: 0.4, sad: 0, asym: 0, blush: 0.5 },
  joy: { smile: 1, open: 0.9, squint: 0.85, brow: 0.85, sad: 0, asym: 0, blush: 0.75 },
  proud: { smile: 1, open: 0.6, squint: 0.55, brow: 0.95, sad: 0, asym: 0, blush: 0.6 },
  set: { smile: 0.35, open: 0.05, squint: 0.4, brow: -0.3, sad: 0, asym: 0, blush: 0.35 },   // gathering for the jump
  rueful: { smile: -0.15, open: 0, squint: 0.15, brow: -0.1, sad: 0.9, asym: 0.75, blush: 0 },
};
const faceOf = (name) => ({ ...FACES[name] });
const mixFace = (a, b, k) => { const o = {}; for (const f of FACE_KEYS) o[f] = lerp(a[f], b[f], k); return o; };

const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const shade = (c, k) => hex((Math.min(255, ((c >> 16) & 255) * k) << 16) | (Math.min(255, ((c >> 8) & 255) * k) << 8) | Math.min(255, (c & 255) * k));

// Draw a face on the canvas (the front patch of the head; u across, v down; eyes at v 0.54, mouth at 0.84).
function drawFace(x, S, skin, hair, f, blink, bald = false) {
  x.save(); x.scale(S, S);
  x.fillStyle = hex(skin); x.fillRect(0, 0, 1, 1);
  // cheeks flush with joy
  if (f.blush > 0.05) for (const s of [-1, 1]) {
    const gr = x.createRadialGradient(0.5 + s * 0.22, 0.7, 0, 0.5 + s * 0.22, 0.7, 0.11);
    gr.addColorStop(0, `rgba(215,80,80,${0.32 * f.blush})`); gr.addColorStop(1, 'rgba(215,80,80,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 1, 1);
  }
  const ink = shade(hair, 0.45), dark = '#1d1412';
  // hairline: a fringe across the top of the face patch
  x.fillStyle = hex(bald ? skin : hair);   // IDENTITY: no fringe on a shaved head
  x.beginPath(); x.moveTo(0, 0); x.lineTo(1, 0); x.lineTo(1, 0.36); x.quadraticCurveTo(0.8, 0.27, 0.6, 0.29);
  x.quadraticCurveTo(0.45, 0.31, 0.3, 0.27); x.quadraticCurveTo(0.12, 0.25, 0, 0.36); x.closePath(); x.fill();
  x.lineCap = 'round'; x.lineJoin = 'round';
  // brows: raised with excitement, inner ends lifted when sad, lowered and level when set
  x.strokeStyle = ink; x.lineWidth = 0.05;
  for (const s of [-1, 1]) {
    const yb = 0.43 - f.brow * 0.045;
    const yi = yb - f.sad * 0.05 + Math.max(0, -f.brow) * 0.02, yo = yb + f.sad * 0.025 - f.brow * 0.01;
    x.beginPath(); x.moveTo(0.5 + s * 0.065, yi); x.quadraticCurveTo(0.5 + s * 0.15, Math.min(yi, yo) - 0.03 - f.brow * 0.01, 0.5 + s * 0.235, yo); x.stroke();
  }
  // eyes: open ovals with a dark iris and a catchlight; squeezed into happy arcs by a big smile; shut in a blink
  const sq = Math.max(f.squint, blink ? 1 : 0);
  for (const s of [-1, 1]) {
    const ex = 0.5 + s * 0.155, ey = 0.545;
    if (sq > 0.62) {
      x.strokeStyle = dark; x.lineWidth = 0.036;
      x.beginPath();
      if (blink && f.squint < 0.62) { x.moveTo(ex - 0.045, ey); x.quadraticCurveTo(ex, ey + 0.012, ex + 0.045, ey); }
      else { x.moveTo(ex - 0.05, ey + 0.012); x.quadraticCurveTo(ex, ey - 0.04, ex + 0.05, ey + 0.012); }
      x.stroke();
      continue;
    }
    const h = 0.046 * (1 - sq * 0.75);
    x.save();
    x.beginPath(); x.ellipse(ex, ey, 0.06, h, 0, 0, Math.PI * 2); x.fillStyle = '#f7f4ef'; x.fill(); x.clip();
    x.fillStyle = '#3b2a1e'; x.beginPath(); x.arc(ex, ey + 0.003, 0.036, 0, Math.PI * 2); x.fill();
    x.fillStyle = dark; x.beginPath(); x.arc(ex, ey + 0.003, 0.018, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(ex + 0.01, ey - 0.008, 0.007, 0, Math.PI * 2); x.fill();
    x.restore();
    x.strokeStyle = dark; x.lineWidth = 0.022;                 // upper lid
    x.beginPath(); x.ellipse(ex, ey, 0.061, h, 0, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
    if (f.squint > 0.2) {                                      // lower lid pushed up by the cheeks
      x.strokeStyle = shade(skin, 0.72); x.lineWidth = 0.012;
      x.beginPath(); x.moveTo(ex - 0.04, ey + h + 0.012); x.quadraticCurveTo(ex, ey + h - 0.004, ex + 0.04, ey + h + 0.012); x.stroke();
    }
  }
  // nose: a soft shadow
  x.strokeStyle = shade(skin, 0.62); x.lineWidth = 0.022;
  x.beginPath(); x.moveTo(0.485, 0.7); x.quadraticCurveTo(0.5, 0.725, 0.525, 0.7); x.stroke();
  // mouth
  const cy = 0.835, w = 0.13 + Math.max(0, f.smile) * 0.06 + f.open * 0.02;
  const yl = cy - f.smile * 0.04 + f.asym * 0.025, yr = cy - f.smile * 0.04 - f.asym * 0.012;   // corners (asym: left down)
  if (f.open > 0.12) {
    const drop = 0.025 + f.open * 0.1, top = cy - 0.01 + Math.max(0, f.smile) * 0.012;
    x.beginPath();
    x.moveTo(0.5 - w, yl); x.quadraticCurveTo(0.5, top - 0.02, 0.5 + w, yr);
    x.quadraticCurveTo(0.5, cy + drop * 1.6, 0.5 - w, yl);
    x.closePath();
    x.fillStyle = '#4a1518'; x.fill();
    x.save(); x.clip();
    x.fillStyle = '#f4efe6'; x.fillRect(0.5 - w, top - 0.03, w * 2, 0.02 + drop * 0.22);                 // upper teeth
    x.fillStyle = '#c0545c'; x.beginPath(); x.ellipse(0.5, cy + drop * 0.95, w * 0.55, drop * 0.35, 0, 0, Math.PI * 2); x.fill();   // tongue
    x.restore();
    x.strokeStyle = shade(skin, 0.6); x.lineWidth = 0.012; x.stroke();
  } else {
    x.strokeStyle = '#6a2a28'; x.lineWidth = 0.032;
    x.beginPath(); x.moveTo(0.5 - w, yl); x.quadraticCurveTo(0.5, cy + f.smile * 0.045 - f.sad * 0.01, 0.5 + w, yr); x.stroke();
    if (f.asym > 0.3) {                                        // pressed lips: a small dimple at the raised corner
      x.lineWidth = 0.01; x.beginPath(); x.moveTo(0.5 + w + 0.005, yr - 0.012); x.lineTo(0.5 + w + 0.012, yr + 0.01); x.stroke();
    }
  }
  x.restore();
}

// ---------- beats: each returns a pose for local time t ----------
// Pose: air (m, feet off the step), drop (hips lowered, m), tuck (feet raised when airborne), squash, yaw (body
// turn, + toward the figure's left), lean (+ forward), twist, side, hx hy hz (head pitch + down, yaw, roll),
// L / R (hand targets in the spine frame), pL / pR (elbow poles), face.
const REST_L = [0.25, -0.08, 0.06], REST_R = [-0.25, -0.08, 0.06];
const POLE_L = [1, -0.5, -0.7], POLE_R = [-1, -0.5, -0.7];
function pose() {
  return { air: 0, drop: 0.012, tuck: 0, squash: 0, yaw: 0, lean: 0.03, twist: 0, side: 0, hx: -0.04, hy: 0, hz: 0,
    L: REST_L.slice(), R: REST_R.slice(), pL: POLE_L.slice(), pR: POLE_R.slice(), face: faceOf('smile') };
}
const jumpTimes = (h) => { const ta = 2 * Math.sqrt(2 * h / GRAV); return { T0: 0.3, ta, TL: 0.42, d: 0.3 + ta + 0.42 }; };
const V_L = [0.34, 0.99, 0.12], V_R = [-0.34, 0.99, 0.12];
const BEATS = {
  idle(t, a, c) {
    const p = pose(), b = Math.sin(t * 2.1 + c.ph);
    p.lean = 0.03 + 0.012 * b; p.drop = 0.015 + 0.006 * b; p.side = 0.03 * Math.sin(t * 0.7 + c.ph);
    p.hy = 0.2 * Math.sin(t * 0.55 + c.ph) + (a.look || 0); p.hx = -0.05;
    p.L = [0.25, -0.08 + 0.01 * b, 0.07]; p.R = [-0.25, -0.08 + 0.01 * b, 0.07];
    p.face = faceOf(a.face || 'smile');
    return p;
  },
  // crouch (anticipation), take-off with both fists thrown up, airtime, landing squash; style 'wave' for hops
  jump(t, a, c) {
    const { T0, ta, TL } = jumpTimes(a.h), p = pose(), k0 = Math.min(1, a.h / 0.6);
    const back = [0.21, -0.03, -0.3], up = a.style === 'wave' ? [0.32, 0.95, 0.15] : V_L;
    const land = [0.3, 0.52, 0.18];
    if (t < T0) {
      const k = sm(t / T0);
      p.drop = k * (0.1 + 0.17 * k0); p.lean = 0.05 + 0.3 * k; p.hx = 0.12 * k;
      p.L = lerp3(REST_L, back, k); p.R = lerp3(REST_R, [-back[0], back[1], back[2]], k);
      p.face = mixFace(faceOf('smile'), faceOf('set'), k);
    } else if (t < T0 + ta) {
      const u = (t - T0) / ta, k = easeOut(u * 3);
      p.air = 4 * a.h * u * (1 - u); p.drop = -0.01; p.tuck = 0.24 * Math.sin(Math.PI * u) * k0;
      p.lean = lerp(0.2, -0.14, k); p.hx = lerp(0.1, -0.32, k); p.squash = -0.035 * (1 - u) * k0;
      const wv = a.style === 'wave' ? Math.sin(t * 14) * 0.1 : 0;
      p.L = lerp3(back, [up[0] + wv, up[1], up[2]], k); p.R = lerp3([-back[0], back[1], back[2]], [-up[0] + wv, up[1], up[2]], k);
      p.face = faceOf('joy');
    } else {
      const v = clamp((t - T0 - ta) / TL, 0, 1), s = v < 0.22 ? v / 0.22 : 1 - sm((v - 0.22) / 0.78);
      p.drop = s * (0.08 + 0.15 * k0); p.lean = 0.2 * s; p.hx = 0.1 * s - 0.1 * (1 - s); p.squash = 0.05 * s * k0;
      p.L = lerp3(up, land, easeOut(v)); p.R = lerp3([-up[0], up[1], up[2]], [-land[0], land[1], land[2]], easeOut(v));
      p.face = mixFace(faceOf('joy'), faceOf('grin'), v);
    }
    p.hy = (a.look || 0) * 0.5;
    return p;
  },
  // fist pumps with one arm ("yes!"), the other fist clenched at the chest; knees dip on each pull
  pump(t, a, c) {
    const p = pose(), per = 0.6 / Math.max(0.85, Math.min(1.3, c.e)), f = (t / per) % 1;
    const pull = f < 0.32 ? easeOut(f / 0.32) : 1 - sm((f - 0.32) / 0.68);
    const s = a.side || -1;                                 // -1 right arm, +1 left
    const hand = [s * 0.3, 0.93 - 0.5 * pull, 0.14 + 0.12 * pull], other = [-s * 0.2, 0.17, 0.22];
    if (s < 0) { p.R = hand; p.L = other; p.pR = [-1, -0.2, -0.3]; p.pL = [1, -1, -0.2]; }
    else { p.L = hand; p.R = other; p.pL = [1, -0.2, -0.3]; p.pR = [-1, -1, -0.2]; }
    p.lean = 0.03 + 0.15 * pull; p.drop = 0.03 + 0.07 * pull * Math.min(1.3, c.e); p.hx = 0.14 * pull - 0.12;
    p.twist = s * 0.12 * pull; p.hy = (a.look || 0) * 0.6;
    p.face = mixFace(faceOf('grin'), faceOf('joy'), pull);
    return p;
  },
  // turn to a grandstand and wave with the arm on that side
  wave(t, a, c) {
    const p = pose(), dir = a.dir || 1, env = sm(t / 0.5) * sm((a.d - t) / 0.5);
    p.yaw = dir * 0.55 * env; p.hy = dir * 0.2 * env; p.hx = -0.1;
    const w = Math.sin(t * 8.5 + c.ph) * 0.13, s = dir > 0 ? 1 : -1;
    const hand = [s * (0.31 + w), 0.94, 0.12];
    if (s > 0) { p.L = hand; p.pL = [1, -0.3, -0.2]; } else { p.R = hand; p.pR = [-1, -0.3, -0.2]; }
    p.drop = 0.02 + 0.03 * Math.abs(Math.sin(t * 4.5)) * c.e; p.side = -s * 0.05;
    p.face = faceOf(c.e > 1.1 ? 'joy' : 'grin'); p.face.open = 0.4 + 0.3 * Math.abs(Math.sin(t * 2.2));
    return p;
  },
  // both arms up, waving side to side, bouncing on the knees
  wave2(t, a, c) {
    const p = pose(), w = Math.sin(t * 6.5 + c.ph) * 0.14;
    p.L = [0.3 + w, 0.92, 0.1]; p.R = [-0.3 + w, 0.92, 0.1];
    p.pL = [1, -0.2, -0.2]; p.pR = [-1, -0.2, -0.2];
    p.drop = 0.03 + 0.06 * Math.abs(Math.sin(t * 5.5)) * c.e; p.side = w * 0.35; p.hx = -0.15; p.hy = -w * 0.8;
    p.face = faceOf('joy'); p.face.open = 0.6 + 0.35 * Math.abs(Math.sin(t * 3));
    return p;
  },
  // both hands lift the trophy overhead, thrust it up twice, look up at it, then out to the crowd
  trophy(t, a, c) {
    const p = pose(), th = Math.pow(Math.max(0, Math.sin(t * 3.1)), 2);
    p.L = [0.11, 0.9 + 0.1 * th, 0.24]; p.R = [-0.11, 0.9 + 0.1 * th, 0.24];
    p.pL = [1, 0, -0.3]; p.pR = [-1, 0, -0.3];
    p.lean = -0.1 - 0.05 * th; p.drop = 0.03 * th; p.hx = t < a.d * 0.55 ? -0.38 : -0.15;
    p.hy = t < a.d * 0.55 ? 0 : 0.3 * Math.sin((t - a.d * 0.55) * 1.6);
    p.face = faceOf(th > 0.5 ? 'joy' : 'proud');
    return p;
  },
  // applause toward the winner
  clap(t, a, c) {
    const p = pose(), env = sm(t / 0.45), rate = 2.3 + 0.5 * Math.min(1.3, c.e);
    const g = Math.abs(Math.sin(Math.PI * t * rate)), gap = 0.02 + 0.1 * Math.pow(g, 0.7);
    const cy = 0.2 + 0.03 * Math.sin(t * 1.3);
    p.L = [gap, cy, 0.34]; p.R = [-gap, cy, 0.34]; p.pL = [1, -1, -0.2]; p.pR = [-1, -1, -0.2];
    p.yaw = c.toWin * 0.62 * env; p.hy = c.toWin * 0.28 * env;
    p.drop = 0.015 + 0.02 * (1 - g); p.hx = 0.05 * (1 - g) - 0.03; p.lean = 0.05;
    p.face = faceOf(c.e > 1.1 ? 'grin' : 'smile'); p.face.open = 0.15 + 0.15 * c.e;
    return p;
  },
  // hands on hips, head drops, a shake of the head and a long breath out; then a look across at the winner
  rueful(t, a, c) {
    const p = pose(), d = a.d;
    p.L = [0.27, -0.03, -0.02]; p.R = [-0.27, -0.03, -0.02]; p.pL = [1, 0.35, -1]; p.pR = [-1, 0.35, -1];
    const sigh = Math.sin(clamp((t - 0.2) / 1.2, 0, 1) * Math.PI);
    p.lean = 0.07 + 0.07 * sigh; p.drop = 0.02 + 0.02 * sigh;
    const shake = sm((t - 0.5) / 0.3) * (1 - sm((t - 1.9) / 0.4));
    const up = sm((t - (d - 0.9)) / 0.6);
    p.hx = lerp(0.3, -0.02, up); p.hy = 0.22 * Math.sin(t * 5.5) * shake + c.toWin * 0.45 * up;
    p.hz = 0.05 * shake;
    p.face = mixFace(faceOf('rueful'), faceOf('smile'), up * 0.6);
    return p;
  },
};

// The script for each driver: an opening sequence, then beats drawn from a pool.
function planner(role, player, r, calm) {
  const e = player ? 1.35 : role === 0 ? 1 : role === 2 ? 0.8 : 0.6;
  const H = (h) => h * (calm ? 0.35 : 1) * (0.85 + 0.3 * r());
  const J = (h, style, look) => ({ b: 'jump', h: H(h), style, look, d: jumpTimes(H(h)).d });
  const B = (b, d, o = {}) => ({ b, d, ...o });
  let open, pool;
  if (role === 0) {
    const big = player ? 0.8 : 0.56;
    open = [B('idle', 0.2 + 0.15 * r(), { face: 'grin' }), J(big * 0.85), J(big), B('pump', 1.8 + (player ? 0.6 : 0), { side: -1 }),
      B('wave', 2.3, { dir: 1 }), J(big * 0.9), B('trophy', 3.2), B('idle', 0.9, { face: 'grin' }), B('wave', 2.3, { dir: -1 })];
    pool = [() => J(big * (0.8 + 0.2 * r())), () => J(big * 0.9), () => B('pump', 1.8, { side: r() < 0.5 ? -1 : 1 }),
      () => B('wave', 2.2, { dir: r() < 0.5 ? -1 : 1 }), () => B('trophy', 3), () => B('idle', 0.8 + 0.6 * r(), { face: 'grin' })];
  } else if (role === 1) {
    open = [B('idle', 0.25 + 0.2 * r(), { face: 'neutral' }), B('rueful', player ? 2.9 : 3.4), B('clap', player ? 2.2 : 3.6)];
    if (player) open.push(J(0.75), B('pump', 1.6, { side: -1 }), J(0.72, 'wave'), B('wave', 2.2, { dir: -1 }));
    else open.push(B('idle', 0.7, { face: 'smile' }), B('wave', 2.2, { dir: -1 }), J(0.2, 'wave'));
    pool = player
      ? [() => J(0.72), () => B('pump', 1.6, { side: -1 }), () => B('clap', 2.2), () => B('wave', 2.2, { dir: r() < 0.5 ? -1 : 1 }), () => B('wave2', 2)]
      : [() => B('clap', 2.6), () => B('wave', 2.2, { dir: r() < 0.5 ? -1 : 1 }), () => J(0.18, 'wave'), () => B('idle', 1 + r(), { face: 'smile' })];
  } else {
    const hop = player ? 0.72 : 0.28;
    open = [B('idle', 0.45 + 0.25 * r(), { face: 'grin' }), J(hop, 'wave'), J(hop * 1.1, 'wave'), B('wave2', 2.4), B('clap', 2.6), B('pump', 1.4, { side: 1 })];
    if (player) open.push(J(0.78), B('wave', 2.2, { dir: 1 }));
    pool = [() => J(hop, 'wave'), () => B('wave2', 2.2), () => B('clap', 2.4), () => B('pump', 1.4, { side: 1 }),
      () => B('wave', 2.2, { dir: r() < 0.5 ? -1 : 1 }), () => B('idle', 0.8 + 0.6 * r(), { face: 'grin' })];
  }
  let last = -1;
  return { e, open, next() { let k; do k = Math.floor(r() * pool.length); while (k === last && pool.length > 1); last = k; return pool[k](); } };
}

// ---------- two-bone IK ----------
const DOWN = new THREE.Vector3(0, -1, 0);
const _d = new THREE.Vector3(), _dir = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3();
const _u = new THREE.Vector3(), _f = new THREE.Vector3(), _q = new THREE.Quaternion(), _pole = new THREE.Vector3();
// upper sits at S (parent frame); its child lower sits at (0, -L1, 0). Aims them so the end reaches H (or as
// near as the limb allows), bending toward the pole direction. Writes the reached end point into out.
function ik2(upper, lower, S, H, pole, L1, L2, out) {
  _d.subVectors(H, S);
  const d = _d.length() || 1e-4, dc = clamp(d, Math.abs(L1 - L2) + 0.03, (L1 + L2) * 0.999);
  _dir.copy(_d).divideScalar(d);
  const a = (L1 * L1 - L2 * L2 + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _pole.set(pole[0], pole[1], pole[2]);
  _p.copy(_pole).addScaledVector(_dir, -_pole.dot(_dir));
  if (_p.lengthSq() < 1e-6) _p.set(0, 0, 1).addScaledVector(_dir, -_dir.z);
  _p.normalize();
  _e.copy(S).addScaledVector(_dir, a).addScaledVector(_p, h);
  _u.subVectors(_e, S).normalize();
  upper.quaternion.setFromUnitVectors(DOWN, _u);
  out.copy(S).addScaledVector(_dir, dc);
  _f.subVectors(out, _e).normalize().applyQuaternion(_q.copy(upper.quaternion).invert());
  lower.quaternion.setFromUnitVectors(DOWN, _f);
}

// ---------- the figure ----------
function lathe(pts, seg) { return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); }

export function createCelebration(parent, drivers, { calm = false } = {}) {
  const lvl = detail().post || 'medium';
  const Q = { low: { face: 64, hs: [10, 8], cap: [2, 6], sph: [8, 6], shadow: false, ears: false, redraw: 0.2, lathe: 10 },
    medium: { face: 128, hs: [18, 14], cap: [3, 8], sph: [10, 8], shadow: true, ears: true, redraw: 0.08, lathe: 16 },
    high: { face: 256, hs: [26, 20], cap: [4, 12], sph: [14, 10], shadow: true, ears: true, redraw: 0.05, lathe: 24 } }[lvl] || null;
  const q = Q || { face: 128, hs: [18, 14], cap: [3, 8], sph: [10, 8], shadow: true, ears: true, redraw: 0.08, lathe: 16 };
  const hasDoc = typeof document !== 'undefined';
  const group = new THREE.Group(); parent.add(group);
  const geos = [], mats = [], texs = [];
  const G = (g) => (geos.push(g), g);
  const M = (m) => (mats.push(m), m);
  // shared geometry (capsules hang down from their joint: top at the origin)
  const cap = (r, len) => G(new THREE.CapsuleGeometry(r, len, q.cap[0], q.cap[1]).translate(0, -len / 2, 0));
  // PODIUM LOOK: limbs are lathed with a real profile (shoulder, biceps, elbow; forearm bulge, wrist; thigh, knee;
  // calf, ankle) and a baggy race-suit thickness, instead of even capsules; gloved hands have a palm, a finger block
  // and a thumb; boots have a heel and a rounded toe. Same joints, so every pose and animation is unchanged.
  const limb = (r0, r1, r2, len) => G(lathe([[0.001, r0 * 0.75], [r0 * 0.72, r0 * 0.55], [r0, 0.0], [r1, -len * 0.38], [(r1 + r2) / 2, -len * 0.75], [r2, -len],
    [r2 * 0.78, -len - r2 * 0.45], [0.001, -len - r2 * 0.75]], q.cap[1] + 4));
  const geo = {
    upper: limb(0.064, 0.058, 0.046, L_UP), lower: limb(0.05, 0.052, 0.037, L_LO - 0.015), thigh: limb(0.094, 0.086, 0.064, L_TH), shin: limb(0.066, 0.062, 0.046, L_SH - 0.02),
    delt: G(new THREE.SphereGeometry(0.07, q.sph[0], q.sph[1]).scale(1.1, 0.9, 1)),
    hand: G(new THREE.SphereGeometry(0.042, q.sph[0], q.sph[1]).scale(0.62, 1.05, 1.08).translate(0, -0.03, 0)),          // palm + back of the glove
    fingers: G(new THREE.CapsuleGeometry(0.028, 0.045, q.cap[0], q.cap[1]).scale(0.6, 1, 1.35).translate(0, -0.085, 0.004)),   // the four fingers together
    thumb: G(new THREE.CapsuleGeometry(0.014, 0.04, q.cap[0], q.cap[1]).rotateX(-0.6).translate(0, -0.045, 0.042)),
    cuff: G(new THREE.CylinderGeometry(0.044, 0.04, 0.045, q.cap[1] + 2).translate(0, 0.005, 0)),
    torso: G(new THREE.CapsuleGeometry(0.15, 0.27, q.cap[0], q.cap[1] + 2).scale(1.32, 1, 0.78).translate(0, 0.3, 0)),
    pelvis: G(new THREE.SphereGeometry(0.15, q.sph[0] + 2, q.sph[1]).scale(1.17, 0.78, 0.86)),
    collar: G(new THREE.CylinderGeometry(0.07, 0.085, 0.06, q.cap[1] + 2).translate(0, 0.585, 0)),
    neck: G(new THREE.CylinderGeometry(0.048, 0.055, 0.1, q.sph[0]).translate(0, 0.04, 0)),
    belt: G(new THREE.CylinderGeometry(0.165, 0.17, 0.05, q.cap[1] + 4).scale(1.18, 1, 0.82).translate(0, 0.07, 0)),
    stripe: G(new THREE.BoxGeometry(0.05, 0.42, 0.02).translate(0, 0.3, 0.125)),
    foot: G(new THREE.CapsuleGeometry(0.045, 0.15, q.cap[0], q.cap[1]).rotateX(Math.PI / 2).scale(1.1, 0.85, 1).translate(0, -0.035, 0.065)),
    sole: G(new THREE.BoxGeometry(0.094, 0.018, 0.26).translate(0, -0.074, 0.065)),
    head: G(new THREE.SphereGeometry(HEAD_R, q.hs[0], q.hs[1])),
    face: G(new THREE.SphereGeometry(HEAD_R * 1.006, q.hs[0], q.hs[1], Math.PI / 2 - 1.0, 2.0, 0.5, 1.75)),
    hair: G(new THREE.SphereGeometry(HEAD_R * 1.07, q.hs[0], Math.max(6, q.hs[1] >> 1), 0, Math.PI * 2, 0, 1.5)),
    ear: G(new THREE.SphereGeometry(0.025, 6, 5).scale(0.5, 1, 0.8)),
    // IDENTITY: hair styles beyond the cap (long hair down the back, a ponytail, a bun)
    hairLong: G(new THREE.CapsuleGeometry(0.085, 0.14, q.cap[0], q.cap[1]).scale(1.25, 1, 0.55).translate(0, -0.1, -0.075)),
    pony: G(new THREE.CapsuleGeometry(0.03, 0.12, q.cap[0], q.cap[1]).translate(0, -0.08, 0)),
    bun: G(new THREE.SphereGeometry(0.045, q.sph[0], q.sph[1])),
    helmet: G(new THREE.SphereGeometry(0.145, q.sph[0] + 4, q.sph[1] + 2, 0, Math.PI * 2, 0, 2.3).scale(1.05, 1, 1.12)),
    visor: G(new THREE.SphereGeometry(0.148, q.sph[0] + 2, 4, Math.PI / 2 - 0.85, 1.7, 1.1, 0.5).scale(1.05, 1, 1.12)),
  };
  const gloveM = M(new THREE.MeshStandardMaterial({ color: 0x1c1d21, roughness: 0.8 }));
  const bootM = M(new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.6 }));
  // the trophy: a gold cup with handles on a dark plinth, origin at the grip
  let trophy = null;
  {
    const gold = M(useSkyEnv(new THREE.MeshStandardMaterial({ color: 0xffc640, roughness: 0.22, metalness: 1, emissive: 0x2a1600 }), 1.2));
    const plinth = M(new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.5 }));
    trophy = new THREE.Group();
    const cup = new THREE.Mesh(G(lathe([[0, 0.0], [0.03, 0.0], [0.018, 0.06], [0.016, 0.1], [0.045, 0.14], [0.09, 0.2], [0.11, 0.28], [0.115, 0.34], [0.108, 0.34], [0.0, 0.3]], q.lathe)), gold);
    cup.position.y = 0.0; trophy.add(cup);
    const base = new THREE.Mesh(G(new THREE.CylinderGeometry(0.05, 0.06, 0.08, q.lathe)), plinth); base.position.y = -0.03; trophy.add(base);
    for (const s of [-1, 1]) {
      const hd = new THREE.Mesh(G(new THREE.TorusGeometry(0.05, 0.009, 5, q.lathe >> 1, Math.PI)), gold);
      hd.position.set(s * 0.1, 0.26, 0); hd.rotation.z = s > 0 ? -Math.PI / 2 : Math.PI / 2; trophy.add(hd);
    }
    trophy.traverse((m) => { if (m.isMesh) m.castShadow = q.shadow; });
    trophy.scale.setScalar(0.72);   // a hand-held cup, not a bucket (it dwarfed the driver's head)
  }

  const figures = drivers.map((dv, k) => {
    const h = hash(dv.name || k), r = rng(h ^ 0x5bd1e995);
    // IDENTITY: roster drivers have their own look (skin, hair, height, build, face); others from the name hash
    const id = identityOf(dv.livery), pr = ROSTER_BY_NUMBER.has(dv.livery.number) ? id.person : null;
    const skin = pr ? pr.skin : SKINS[h % SKINS.length], hairC = pr ? pr.hair : HAIRS[(h >> 8) % HAIRS.length];
    const hairStyle = pr ? pr.hairStyle : 'short', size = pr ? pr.height : 1, build = pr ? pr.build : 1;
    // race suit in the team pattern (a shared texture per team), plain main colour without a document
    const suitMap = hasDoc ? suitTexture(dv.livery) : null;
    const suit = M(new THREE.MeshStandardMaterial({ color: suitMap ? 0xffffff : dv.livery.main, map: suitMap, roughness: 0.7 }));
    const acc = M(new THREE.MeshStandardMaterial({ color: dv.livery.accent, roughness: 0.6 }));
    const skinM = M(new THREE.MeshStandardMaterial({ color: skin, roughness: 0.75 }));
    const hairM = M(new THREE.MeshStandardMaterial({ color: hairC, roughness: 0.9 }));
    let canvas = null, ctx = null, faceTex = null, faceM = skinM;
    if (hasDoc) {
      canvas = document.createElement('canvas'); canvas.width = canvas.height = q.face; ctx = canvas.getContext('2d');
      faceTex = new THREE.CanvasTexture(canvas); faceTex.colorSpace = THREE.SRGBColorSpace; texs.push(faceTex);
      faceM = M(new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.72 }));
    }
    const mesh = (g, m, par, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = q.shadow; par.add(o); return o; };
    const root = new THREE.Group(); root.position.set(dv.x, dv.y, dv.z); root.rotation.y = Math.PI / 2; group.add(root);
    const hips = new THREE.Group(); hips.position.y = HIPS_STAND; root.add(hips);
    mesh(geo.pelvis, suit, hips, 0, 0.02, 0).scale.set(build, 1, build);
    const spine = new THREE.Group(); spine.position.y = 0.04; hips.add(spine);
    mesh(geo.torso, suit, spine).scale.set(build, 1, build); mesh(geo.belt, acc, spine).scale.set(build, 1, build);
    if (lvl !== 'low') { mesh(geo.collar, acc, spine); mesh(geo.stripe, acc, spine); }
    const neck = new THREE.Group(); neck.position.y = 0.6; spine.add(neck);
    mesh(geo.neck, skinM, neck);
    const head = new THREE.Group(); head.position.y = 0.1; head.rotation.order = 'YXZ'; neck.add(head);
    const face = pr ? pr.face : [0.9, 1.1];
    const skull = new THREE.Group(); skull.position.y = HEAD_R * 0.95; skull.scale.set(face[0], face[1], 0.97); head.add(skull);
    mesh(geo.head, skinM, skull); mesh(geo.face, faceM, skull).castShadow = false;
    if (hairStyle !== 'bald') {
      const hair = mesh(geo.hair, hairM, skull, 0, 0.006, -0.012); hair.rotation.x = -0.55;
      if (hairStyle === 'buzz') hair.scale.setScalar(0.955);
      if (hairStyle === 'curly') hair.scale.set(1.12, 1.1, 1.1);
    }
    if (hairStyle === 'long') mesh(geo.hairLong, hairM, skull, 0, 0, 0);
    if (hairStyle === 'pony') mesh(geo.pony, hairM, skull, 0, 0.02, -HEAD_R * 1.02).rotation.x = 0.35;
    if (hairStyle === 'bun') mesh(geo.bun, hairM, skull, 0, HEAD_R * 0.55, -HEAD_R * 0.85);
    if (q.ears) for (const s of [-1, 1]) mesh(geo.ear, skinM, skull, s * HEAD_R * 0.98, -0.005, -0.01);
    const arm = (s) => {
      const up = new THREE.Group(); up.position.set(s * SH_X, SH_Y, 0); spine.add(up);
      mesh(geo.upper, suit, up);
      if (lvl !== 'low') mesh(geo.delt, suit, spine, s * (SH_X - 0.005), SH_Y + 0.01, 0);   // shoulder cap: no pinched joint
      const lo = new THREE.Group(); lo.position.y = -L_UP; up.add(lo);
      mesh(geo.lower, suit, lo);
      const hand = mesh(geo.hand, gloveM, lo, 0, -L_LO, 0);
      if (lvl !== 'low') { mesh(geo.fingers, gloveM, hand); mesh(geo.cuff, acc, hand, 0, 0.02, 0); }
      mesh(geo.thumb, gloveM, hand).position.x = s * 0.012;
      return { up, lo, hand, S: new THREE.Vector3(s * SH_X, SH_Y, 0), H: new THREE.Vector3(), out: new THREE.Vector3() };
    };
    const leg = (s) => {
      const up = new THREE.Group(); up.position.set(s * HIP_X, HIP_Y, 0); hips.add(up);
      mesh(geo.thigh, suit, up);
      const lo = new THREE.Group(); lo.position.y = -L_TH; up.add(lo);
      mesh(geo.shin, suit, lo);
      const foot = new THREE.Group(); foot.position.y = -L_SH; lo.add(foot);
      mesh(geo.foot, bootM, foot); if (lvl !== 'low') mesh(geo.sole, gloveM, foot);
      return { up, lo, foot, S: new THREE.Vector3(s * HIP_X, HIP_Y, 0), H: new THREE.Vector3(), out: new THREE.Vector3() };
    };
    const arms = [arm(1), arm(-1)], legs = [leg(1), leg(-1)];
    // the helmet, off, resting on the step by the driver's feet
    const helm = new THREE.Group(); helm.position.set(dv.x + 0.5, dv.y + 0.1, dv.z + (dv.side || 1) * 0.45); helm.rotation.y = Math.PI / 2 + 0.5 * (dv.side || 1); group.add(helm);
    // IDENTITY: the helmet in the driver's own design and visor tint (shared team texture)
    const hTex = hasDoc ? helmetTexture(dv.livery, 256) : null;
    const hm = M(new THREE.MeshStandardMaterial({ color: hTex ? 0xffffff : (dv.livery.helmet ?? 0xffffff), map: hTex, roughness: 0.3 }));
    mesh(geo.helmet, hm, helm); mesh(geo.visor, visorMaterial(dv.livery), helm);
    if (k === 0 && trophy) spine.add(trophy);
    // which way the winner is, as a turn from the driver's forward (+x in the parent frame)
    let toWin = 0;
    if (dv.winnerAt) {
      const dx = dv.winnerAt[0] - dv.x, dz = dv.winnerAt[1] - dv.z;
      // yaw turns toward the figure's left, which is the parent's -z: atan2(dx, dz) - PI/2
      if (dx * dx + dz * dz > 0.5) toWin = clamp(Math.atan2(-dz, dx), -1.3, 1.3);
    }
    const plan = planner(k, !!dv.player, r, calm);
    const f = {
      root, hips, spine, head, arms, legs, canvas, ctx, faceTex, skin, hairC, bald: hairStyle === 'bald', size, name: dv.name, player: !!dv.player, role: k,
      plan, segs: [], i: 0, t: -(k === 0 ? 0 : k === 1 ? 0.18 + 0.15 * r() : 0.38 + 0.2 * r()),
      c: { e: plan.e, ph: r() * 6.28, toWin }, baseY: dv.y, blinkAt: 1 + 3 * r(), blinkT: 0,
      faceKey: '', faceT: 0, maxAir: 0, beats: new Set(), pose: null,
    };
    let at = 0;
    for (const s of plan.open) { f.segs.push({ ...s, start: at }); at += s.d; }
    return f;
  });

  const XF = 0.28;   // cross-fade between beats (s)
  const segAt = (f) => {
    while (f.i < f.segs.length - 1 && f.t >= f.segs[f.i + 1].start) f.i++;
    const last = f.segs[f.segs.length - 1];
    if (f.t >= last.start + last.d) { const s = f.plan.next(); f.segs.push({ ...s, start: last.start + last.d }); f.i = f.segs.length - 1; }
    if (f.segs.length > 40) { f.segs.splice(0, 20); f.i -= 20; }
    return f.segs[f.i];
  };
  const evalSeg = (f, s, t) => BEATS[s.b](clamp(t, 0, s.d), s, f.c);
  function blendPose(a, b, k) {
    const o = { ...b };
    for (const n of ['air', 'drop', 'tuck', 'squash', 'yaw', 'lean', 'twist', 'side', 'hx', 'hy', 'hz']) o[n] = lerp(a[n], b[n], k);
    for (const n of ['L', 'R', 'pL', 'pR']) o[n] = lerp3(a[n], b[n], k);
    o.face = mixFace(a.face, b.face, k);
    return o;
  }
  const _w = new THREE.Vector3();
  function apply(f, p) {
    const { root, hips, spine, head, arms, legs } = f;
    root.position.y = f.baseY + p.air;
    root.rotation.y = Math.PI / 2 + p.yaw;
    root.scale.set((1 + p.squash * 0.5) * f.size, (1 - p.squash) * f.size, (1 + p.squash * 0.5) * f.size);   // IDENTITY: height
    hips.position.y = HIPS_STAND - p.drop;
    spine.rotation.set(p.lean, p.twist, p.side);
    head.rotation.set(p.hx, p.hy, p.hz);
    arms[0].H.set(p.L[0], p.L[1], p.L[2]); arms[1].H.set(p.R[0], p.R[1], p.R[2]);
    ik2(arms[0].up, arms[0].lo, arms[0].S, arms[0].H, p.pL, L_UP, L_LO, arms[0].out);
    ik2(arms[1].up, arms[1].lo, arms[1].S, arms[1].H, p.pR, L_UP, L_LO, arms[1].out);
    // feet: planted on the step (the root lifts when airborne); the knees bend forward
    for (let s = 0; s < 2; s++) {
      const lg = legs[s], sg = s === 0 ? 1 : -1;
      lg.H.set(sg * (HIP_X + 0.02), ANKLE + p.tuck - hips.position.y, 0.03 + p.tuck * 0.3);
      ik2(lg.up, lg.lo, lg.S, lg.H, [0, 0, 1], L_TH, L_SH, lg.out);
      lg.foot.quaternion.copy(lg.up.quaternion).multiply(lg.lo.quaternion).invert();
    }
    if (f.role === 0 && trophy) {
      // held in the left hand; carried between both hands when they are together overhead
      const a = arms[0].out, b = arms[1].out, d = a.distanceTo(b), w = clamp(1 - (d - 0.22) / 0.15, 0, 1);
      _w.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      trophy.position.set(lerp(a.x + 0.02, _w.x, w), lerp(a.y - 0.08, _w.y - 0.02, w), lerp(a.z + 0.1, _w.z + 0.05, w));
      trophy.rotation.set(0, 0, 0);
    }
  }
  function drawIfChanged(f, face, blink, dt) {
    if (!f.ctx) return;
    f.faceT -= dt;
    const key = FACE_KEYS.map((n) => Math.round(face[n] * 8)).join(',') + (blink ? 'b' : '');
    if (key === f.faceKey) return;
    if (f.faceT > 0 && blink === f.faceKey.endsWith('b')) return;   // expression drift waits; blinks never do
    f.faceKey = key; f.faceT = q.redraw;
    drawFace(f.ctx, q.face, f.skin, f.hairC, face, blink, f.bald);
    f.faceTex.needsUpdate = true;
  }

  let clock = 0;
  function update(dt) {
    if (!(dt >= 0)) dt = 0;
    dt = Math.min(dt, 0.1);
    clock += dt;
    for (const f of figures) {
      f.t += dt;
      let p;
      if (f.t < 0) p = BEATS.idle(clock, { face: 'smile' }, f.c);
      else {
        const s = segAt(f), lt = f.t - s.start;
        f.beats.add(s.b);
        p = evalSeg(f, s, lt);
        const prev = f.segs[f.i - 1];
        if (prev && lt < XF) p = blendPose(evalSeg(f, prev, prev.d), p, sm(lt / XF));
      }
      // breathing under everything
      p.lean += 0.01 * Math.sin(clock * 2.3 + f.c.ph);
      // blinks (not mid-shout)
      f.blinkAt -= dt;
      if (f.blinkAt <= 0) { f.blinkT = 0.13; f.blinkAt = 2.5 + 3 * ((f.c.ph * 97 + clock * 13) % 1); }
      const blink = f.blinkT > 0; if (blink) f.blinkT -= dt;
      apply(f, p);
      f.pose = p;
      f.maxAir = Math.max(f.maxAir, p.air);
      drawIfChanged(f, p.face, blink, dt);
    }
  }
  update(0);

  return {
    group, figures, update,
    // where the camera should look for driver k (parent frame of the figure's feet, and its air height)
    stats() {
      return figures.map((f) => ({ name: f.name, player: f.player, role: f.role, air: +(f.pose?.air || 0).toFixed(3), maxAir: +f.maxAir.toFixed(3),
        beat: f.segs[f.i]?.b || 'wait', beats: [...f.beats], face: f.faceKey,
        y: +f.root.position.y.toFixed(3), finite: [f.root.position.y, f.hips.position.y, ...f.arms.flatMap((a) => [a.out.x, a.out.y, a.out.z])].every(Number.isFinite) }));
    },
    dispose() {
      parent.remove(group);
      geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose());
    },
  };
}
