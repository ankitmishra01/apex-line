// Keyboard + gamepad + touch. Digital steering is ramped so a tap is a gentle correction.
import { KeyShaper, padSteer, padPedal } from './controls.js';
const keys = new Set();
const pressed = new Set();
const hasDom = typeof document !== 'undefined';
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!keys.has(e.code)) pressed.add(e.code);
  keys.add(e.code);
  setTouchUi(false);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); touch.clear(); });

// ---------- touch ----------
// The overlay (#touch in index.html) shows only on touch devices: a coarse pointer at load or the first touch.
// Left half: drag anywhere to steer (analog, with a knob under the thumb). Right side: hold buttons
// (throttle, brake, fire) and tap buttons that fire the same one-shots as the keys (C camera, X item, R reset, P pause).
const STEER_RANGE = 70;   // px of drag for full lock
const STEER_DEAD = 5;
const touch = {
  ids: new Map(),   // touch identifier -> { role: 'steer' | action, x0, y0, el }
  steer: 0,
  clear() { this.ids.clear(); this.steer = 0; refreshTouchUi(); },
};
let touchUi = false;
function setTouchUi(on) {
  if (!hasDom || touchUi === on) return;
  touchUi = on;
  document.body.classList.toggle('touch', on);
}
const holdOf = (role) => { for (const t of touch.ids.values()) if (t.role === role) return true; return false; };
function refreshTouchUi() {
  if (!hasDom) return;
  for (const b of document.querySelectorAll('#touch [data-hold]')) b.classList.toggle('on', holdOf(b.dataset.hold));
  const base = document.getElementById('stick'), knob = document.getElementById('knob');
  if (!base || !knob) return;
  let st = null;
  for (const t of touch.ids.values()) if (t.role === 'steer') st = t;
  base.classList.toggle('on', !!st);
  if (st) {
    base.style.left = `${st.x0}px`; base.style.top = `${st.y0}px`; base.style.bottom = 'auto';
    knob.style.transform = `translate(${touch.steer * STEER_RANGE}px, 0)`;
  } else {
    base.style.left = ''; base.style.top = ''; base.style.bottom = '';
    knob.style.transform = '';
  }
}
function roleAt(x, y, target) {
  const b = target?.closest?.('[data-hold], [data-key]');
  if (b) return b;
  const el = document.elementFromPoint(x, y);
  return el?.closest?.('#touch [data-hold], #touch [data-key]') || null;
}
function onTouchStart(e) {
  setTouchUi(true);
  e.preventDefault();
  for (const t of e.changedTouches) {
    const b = roleAt(t.clientX, t.clientY, t.target);
    if (b?.dataset.key) { pressed.add(b.dataset.key); b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 140); continue; }
    if (b?.dataset.hold) { touch.ids.set(t.identifier, { role: b.dataset.hold }); continue; }
    if (t.clientX < innerWidth * 0.5) {
      // a new steering thumb replaces an old one
      for (const [k, v] of touch.ids) if (v.role === 'steer') touch.ids.delete(k);
      touch.ids.set(t.identifier, { role: 'steer', x0: t.clientX, y0: t.clientY });
      touch.steer = 0;
    }
  }
  refreshTouchUi();
}
function onTouchMove(e) {
  e.preventDefault();
  for (const t of e.changedTouches) {
    const s = touch.ids.get(t.identifier);
    if (!s) continue;
    if (s.role === 'steer') {
      const d = t.clientX - s.x0;
      const m = Math.max(0, Math.abs(d) - STEER_DEAD) / (STEER_RANGE - STEER_DEAD);
      touch.steer = Math.sign(d) * Math.pow(Math.min(1, m), 1.3);
    } else {
      // slide a thumb between throttle, brake and fire without lifting it
      const b = roleAt(t.clientX, t.clientY, null);
      if (b?.dataset.hold) s.role = b.dataset.hold;
    }
  }
  refreshTouchUi();
}
function onTouchEnd(e) {
  for (const t of e.changedTouches) {
    const s = touch.ids.get(t.identifier);
    if (s?.role === 'steer') touch.steer = 0;
    touch.ids.delete(t.identifier);
  }
  refreshTouchUi();
}
if (hasDom) {
  const bind = () => {
    const pad = document.getElementById('touch');
    if (pad) {
      pad.addEventListener('touchstart', onTouchStart, { passive: false });
      pad.addEventListener('touchmove', onTouchMove, { passive: false });
      pad.addEventListener('touchend', onTouchEnd);
      pad.addEventListener('touchcancel', onTouchEnd);
      pad.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // any touch anywhere (menus included) switches the touch layout on
    addEventListener('touchstart', () => setTouchUi(true), { passive: true, capture: true });
    // no pinch zoom (iOS Safari ignores user-scalable=no) and no double-tap zoom
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
    try { if (matchMedia('(pointer: coarse)').matches) setTouchUi(true); } catch {}
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
  document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); touch.clear(); } });
}

// Keys and touch pedals are on/off: src/controls.js shapes them the way a driver's hands and feet would
// (speed-aware steering ramp, fast counter-steer, throttle squeezed on, a little brake given back while turning).
const keyShaper = new KeyShaper();
const _keys = { throttle: 0, brake: 0, steer: 0 };

// sp: the player's speed in m/s (the keyboard steering gets gentler at speed); optional.
export function readInput(dt, sp = 0) {
  const any = (...c) => c.some((k) => keys.has(k));
  _keys.throttle = any('ArrowUp', 'KeyW') || (touch.ids.size && holdOf('throttle')) ? 1 : 0;
  _keys.brake = any('ArrowDown', 'KeyS', 'Space') || (touch.ids.size && holdOf('brake')) ? 1 : 0;
  _keys.steer = (any('ArrowRight', 'KeyD') ? 1 : 0) - (any('ArrowLeft', 'KeyA') ? 1 : 0);
  const k = keyShaper.step(_keys, dt, sp);
  let throttle = k.throttle, brake = k.brake, steer = k.steer;
  let fire = any('KeyF', 'KeyE', 'ControlLeft', 'ControlRight') ? 1 : 0;

  if (touch.ids.size) {
    if (holdOf('fire')) fire = 1;
    if (holdOf('steer')) steer = touch.steer;
  }

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p) continue;
    const ax = p.axes[0] || 0;
    const ps = padSteer(ax);   // dead zone rescaled, gentle centre (controls.js)
    if (ps !== 0) steer = ps;
    const rt = p.buttons[7]?.value || 0, lt = p.buttons[6]?.value || 0;
    const rp = padPedal(rt), lp = padPedal(lt);
    if (rp > 0) throttle = Math.max(throttle, rp);
    if (lp > 0) brake = Math.max(brake, lp);
    if (p.buttons[0]?.pressed) throttle = 1;
    if (p.buttons[1]?.pressed || p.buttons[2]?.pressed) brake = 1;
    if (p.buttons[5]?.pressed) fire = 1;
    // one-shot buttons (standard mapping), edge-detected per pad: Chrome hands out a fresh Gamepad snapshot
    // every call, so the previous state is kept here by pad index, not on the object
    const was = padPrev.get(p.index) || [];
    const now = p.buttons.map((b) => !!b?.pressed);
    for (const [btn, code] of PAD_ONE_SHOT) if (now[btn] && !was[btn]) pressed.add(code);
    padPrev.set(p.index, now);
    const anyBtn = now.some(Boolean);
    if (Math.abs(ax) > 0.3 || rt > 0.3 || lt > 0.3 || anyBtn) { setTouchUi(false); padUsedAt = performance.now(); }
    if (anyBtn && !p._any) pressed.add('Gamepad');   // FEEL: any new button press (skips the crash cam)
    p._any = anyBtn;
  }
  return { throttle, brake, steer, fire };
}

// Gamepad one-shots (standard mapping) -> the same codes as the keyboard, handled in main.js handleKeys:
// Y camera, Start pause / start race / race again / leave the replay, Back reset, LB use item, D-pad down box,
// D-pad left/right pick the circuit in the menu, A starts the race from the menu
export const PAD_ONE_SHOT = [[3, 'KeyC'], [9, 'PadStart'], [8, 'KeyR'], [4, 'KeyX'], [13, 'KeyB'], [14, 'ArrowLeft'], [15, 'ArrowRight'], [0, 'PadA']];
const padPrev = new Map();

// One-shot key presses since the last call (C, P, R, M, Enter...). Touch buttons add the same codes.
export function takePressed() {
  const out = new Set(pressed);
  pressed.clear();
  return out;
}

// FEEL: rumble only plays while a gamepad is actually being used (any input in the last 20 s).
let padUsedAt = -Infinity;
export const gamepadActive = () => performance.now() - padUsedAt < 20000;

// True while the touch layout is showing (touch device, no keyboard or gamepad use since).
export const touchActive = () => touchUi;
