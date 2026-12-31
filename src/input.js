// Keyboard + gamepad. Digital steering is ramped so a tap is a gentle correction.
const keys = new Set();
const pressed = new Set();
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!keys.has(e.code)) pressed.add(e.code);
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

let steerRamp = 0;

export function readInput(dt) {
  const any = (...c) => c.some((k) => keys.has(k));
  let throttle = any('ArrowUp', 'KeyW') ? 1 : 0;
  let brake = any('ArrowDown', 'KeyS', 'Space') ? 1 : 0;
  let target = (any('ArrowRight', 'KeyD') ? 1 : 0) - (any('ArrowLeft', 'KeyA') ? 1 : 0);
  const rate = target === 0 ? 6 : 3.2;
  steerRamp += Math.max(-rate * dt, Math.min(rate * dt, target - steerRamp));
  let steer = steerRamp;
  let fire = any('KeyF', 'KeyE', 'ControlLeft', 'ControlRight') ? 1 : 0;

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p) continue;
    const ax = p.axes[0] || 0;
    if (Math.abs(ax) > 0.08) steer = ax;
    const rt = p.buttons[7]?.value || 0, lt = p.buttons[6]?.value || 0;
    if (rt > 0.05) throttle = Math.max(throttle, rt);
    if (lt > 0.05) brake = Math.max(brake, lt);
    if (p.buttons[0]?.pressed) throttle = 1;
    if (p.buttons[1]?.pressed || p.buttons[2]?.pressed) brake = 1;
    if (p.buttons[5]?.pressed) fire = 1;
    if (p.buttons[3]?.pressed && !p._cam) pressed.add('KeyC');
    p._cam = p.buttons[3]?.pressed;
  }
  return { throttle, brake, steer, fire };
}

// One-shot key presses since the last call (C, P, R, M, Enter...).
export function takePressed() {
  const out = new Set(pressed);
  pressed.clear();
  return out;
}
