// Graphics quality: 'low' | 'medium' | 'high', or 'auto' (starts on medium and steps down if frames run long).
// Scene builders read detail() when a circuit loads; the renderer settings apply at once.
export const LEVELS = ['low', 'medium', 'high'];
const DETAIL = {
  low: { pixelRatio: 1, shadow: 1024, terrainSeg: 120, tufts: 0.35, post: 'low' },
  medium: { pixelRatio: 1.5, shadow: 2048, terrainSeg: 200, tufts: 0.7, post: 'medium' },
  high: { pixelRatio: 2, shadow: 4096, terrainSeg: 300, tufts: 1, post: 'high' },
};
const state = { setting: 'auto', level: 'medium' };
export function setQuality(setting) {
  state.setting = setting;
  state.level = setting === 'auto' ? (state.level || 'medium') : setting;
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
