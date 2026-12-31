// Test / debug only (window.__apex.forceCrash): force a crash on a vehicle so the animation can be checked.
//  bike: 'lowside' | 'highside' throws the rider off now with that sequence.
//  car:  a part name ('frontWing', 'rearWing', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR') knocks it off with a
//        Heavy hit on that part; anything else defaults to the front wing.
import { crashBike } from './physics.js';
import { PART_NAMES } from './carMesh.js';

export function forceCrash(c, type = 'lowside') {
  if (!c) return false;
  if (c.kind === 'bike') {
    c.grace = 0;
    if (!c.lean) c.lean = 0.6;                               // a crash needs a side to fall to
    const ok = crashBike(c);
    if (ok) c.crashType = type === 'highside' ? 'highside' : 'lowside';
    return ok;
  }
  // 'bendFL' etc: bend that corner (camber + wobble) without losing the wheel
  const bend = ['bendFR', 'bendFL', 'bendRR', 'bendRL'].indexOf(type);
  if (bend >= 0) { c.wheelDamage = c.wheelDamage || [0, 0, 0, 0]; c.wheelDamage[bend] = 0.8; return true; }
  const part = PART_NAMES.includes(type) ? type : 'frontWing';
  c.partsLost = c.partsLost || {};
  c.partsLost[part] = true;
  // a Heavy hit landing on that part (front of the car for the front wing and front wheels)
  const fwd = part === 'rearWing' || part === 'wheelRL' || part === 'wheelRR' ? -2.3 : 2.3;
  const side = part.endsWith('R') ? 0.9 : part.endsWith('L') ? -0.9 : 0;
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  c.impact = { vn: 20, vt: 0, sev: (20 - 1.5) / 28.5, band: 'heavy', part, barrier: 'wall', strength: 0.67,
    x: c.x + ch * fwd - sh * side, z: c.z + sh * fwd + ch * side, kind: 'wall' };
  // shared-contract kick (pitch / roll velocity, head) and the hit flag the meshes also watch
  // contract: pitch + nose down, roll + right side down, head lateral m/s + right; kickSeq marks a new kick
  c.kick = { pitch: fwd > 0 ? 0.33 : -0.33, roll: side * 0.3, head: side * 0.5 };
  c.kickSeq = (c.kickSeq || 0) + 1;
  c.hitCool = 0.25; c.lastHit = 20;
  return true;
}
