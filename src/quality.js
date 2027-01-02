// Graphics quality: 'low' | 'medium' | 'high', or 'auto' (starts on medium, or low on a phone, and steps down if frames run long).
// Scene builders read detail() when a circuit loads; the renderer settings apply at once.
export const LEVELS = ['low', 'medium', 'high'];
const DETAIL = {
  low: { pixelRatio: 1, shadow: 1024, terrainSeg: 100,   // PERF: terrainSeg 120 -> 100
    tufts: 0.35, post: 'low', sparkle: 0.35 },   // sparkle: Arcade boost visuals (cells, slide sparks, Overdrive trail)
  medium: { pixelRatio: 1.5, shadow: 2048, terrainSeg: 200, tufts: 0.7, post: 'medium', sparkle: 0.7 },
  high: { pixelRatio: 2, shadow: 4096, terrainSeg: 300, tufts: 1, post: 'high', sparkle: 1 },
};
// PERF: triangles per frame (main view + shadow pass) at the race start, the busiest view. tests/budget.mjs checks
// every Earth circuit against these; Low aims for 500k so there is margin under the cap.
export const TRI_BUDGET = { low: 550000, lowTarget: 500000, medium: 1300000 };
// A phone: coarse pointer (touch) and a small screen. Tablets and touch laptops keep medium.
export function isPhone() {
  try {
    if (typeof matchMedia !== 'function' || typeof screen === 'undefined') return false;
    return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 600;
  } catch { return false; }
}
const state = { setting: 'auto', level: isPhone() ? 'low' : 'medium' };
export function setQuality(setting) {
  // anything unknown (a typo in ?quality=, an old or corrupted saved value) falls back to Auto instead of
  // leaving detail() undefined and breaking the boot
  setting = String(setting || '').toLowerCase();
  if (setting !== 'auto' && !LEVELS.includes(setting)) setting = 'auto';
  state.setting = setting;
  state.level = setting === 'auto' ? (isPhone() ? 'low' : (state.level || 'medium')) : setting;
  return state.level;
}
export const quality = () => state;
export const detail = () => DETAIL[state.level];
// Auto mode: average frame time over ~2 s windows. Step down one level when a window is over 22 ms. Step back up
// after UP_WINDOWS windows in a row at a steady 60 fps (under 17.5 ms: on a 60 Hz screen the frame interval can't go
// lower), unless that level already failed this session: a level that had to step down is never tried again, so
// Auto settles instead of see-sawing. One long hitch (a circuit loading) is not a reason to drop for good: windows
// with a single frame over 250 ms are ignored. Desktops start on Medium and can climb to High.
export const UP_WINDOWS = 5;
let acc = 0, n = 0, good = 0, spike = false;
const failed = new Set();
export function autoTick(frameMs) {
  if (state.setting !== 'auto') return false;
  if (frameMs > 250) { spike = true; return false; }
  acc += frameMs; n++;
  if (acc < 2000) return false;
  const avg = acc / n; acc = 0; n = 0;
  const hitch = spike; spike = false;
  const i = LEVELS.indexOf(state.level);
  if (avg > 22 && i > 0) { failed.add(state.level); state.level = LEVELS[i - 1]; good = 0; return true; }
  if (!hitch && avg < 17.5) {
    good++;
    const up = LEVELS[i + 1];
    if (up && good >= UP_WINDOWS && !failed.has(up) && !isPhone()) { state.level = up; good = 0; return true; }
  } else good = 0;
  return false;
}
// tests: forget what Auto learned
export function autoReset() { acc = 0; n = 0; good = 0; spike = false; failed.clear(); }
