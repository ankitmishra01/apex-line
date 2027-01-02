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
// Auto mode: average frame time over ~2 s; step down one level when it is over 22 ms.
let acc = 0, n = 0;
export function autoTick(frameMs) {
  if (state.setting !== 'auto') return false;
  acc += frameMs; n++;
  if (acc < 2000) return false;
  const avg = acc / n; acc = 0; n = 0;
  const i = LEVELS.indexOf(state.level);
  if (avg > 22 && i > 0) { state.level = LEVELS[i - 1]; return true; }
  return false;
}
