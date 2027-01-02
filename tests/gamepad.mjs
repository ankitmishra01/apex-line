// GAMEPAD: the one-shot buttons (standard mapping) reach the game as the same codes as the keyboard, once per
// press (edge-detected per pad, since browsers hand out a fresh Gamepad snapshot every call), and main.js acts
// on every one of them.   Run: node tests/gamepad.mjs
import { readFileSync } from 'node:fs';

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) fails++; };

// just enough browser for src/input.js
globalThis.addEventListener = () => {};
const body = { classList: { toggle() {}, contains: () => false } };
globalThis.document = { body, readyState: 'complete', addEventListener() {}, getElementById: () => null, querySelectorAll: () => [], elementFromPoint: () => null };
globalThis.matchMedia = () => ({ matches: false });
let buttons = Array(17).fill(false);
const snap = () => [{ index: 0, axes: [0, 0], buttons: buttons.map((b) => ({ pressed: b, value: b ? 1 : 0 })) }];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: snap, maxTouchPoints: 0 }, configurable: true });
const { readInput, takePressed, PAD_ONE_SHOT } = await import('../src/input.js');

const frame = () => { readInput(1 / 60); return takePressed(); };
frame();
for (const [btn, code] of PAD_ONE_SHOT) {
  buttons = Array(17).fill(false); buttons[btn] = true;
  const a = frame(), b = frame();   // held for two frames: one press
  buttons[btn] = false; frame();
  check(a.has(code) && !b.has(code), `pad button ${btn} -> ${code}, once per press`);
}
const names = Object.fromEntries(PAD_ONE_SHOT.map(([b, c]) => [b, c]));
check(names[9] === 'PadStart' && names[8] === 'KeyR' && names[4] === 'KeyX' && names[13] === 'KeyB' && names[3] === 'KeyC',
  'Start, Back (reset), LB (item), D-pad down (box) and Y (camera) are all mapped');

// main.js handles each code the pad sends
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
for (const code of ['PadStart', 'PadA', 'PadGo', 'KeyR', 'KeyX', 'KeyB', 'KeyC', 'ArrowLeft', 'ArrowRight']) check(main.includes(`p.has('${code}')`), `main.js handleKeys acts on ${code}`);
check(/p\.has\('PadStart'\)[\s\S]{0,300}state === 'replay'[\s\S]{0,120}KeyP/.test(main), 'Start leaves a replay, pauses a race, starts from the menu and the results');

console.log(fails ? `\n${fails} FAILED` : '\nall gamepad checks passed');
process.exit(fails ? 1 : 0);
