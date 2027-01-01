// Driver and team identity (IDENTITY): everything that makes one entry look different from the other eleven,
// in one place, keyed by race number. Read by every vehicle mesh (carMesh, stockMesh, truckMesh, bikeMesh), the
// podium figures (celebrate.js) and the HUD (position tower, interval rows, result tables).
//
//   colours   main / accent / third: each team has its own three-colour set (the main colours are at least
//             ΔE 15 apart in OKLab, see tests/identity.mjs)
//   pattern   livery layout, one per team (no two share one): drawn per pixel by paintPattern() on any lofted body
//             whose UVs run u along the body (0 tail .. 1 nose) and v round it (0 bottom, 0.25 +Z side, 0.5 top,
//             0.75 -Z side), so the car, the stock car, the truck cab and the bike fairing all carry it
//   number    plate shape + numeral font + colours, used for the nose / fin / door / roof / fairing numbers and
//             the HUD chip
//   helmet    base colour, second colour, a pattern from HELMET_PATTERNS and a visor tint: all twelve differ
//   parts     per-team wing endplate shape, rim stripe, tyre-sidewall lettering colour, mirror, airbox, halo and
//             T-cam colours (the physics shape stays the same)
//   person    skin, hair colour and style, height, build and face shape for the podium (helmet off)
//
// All names, teams, colours and designs are made up: no real team, sponsor, brand, logo or livery.
// Textures are built once per team (and size) and shared; helmet and visor materials are shared per team across
// every vehicle. No DOM at import time: in Node (tests) the texture builders return null and the materials are
// plain colours.
import * as THREE from '../vendor/three.module.js';
import { useSkyEnv } from './sky.js';

// ---------- the twelve patterns ----------
// pattern(u, t, side) -> w: 0 main, 1 accent, 2 third; a value between 0 and 1 blends main -> accent.
// u: along the body, 0 tail .. 1 nose. t: round the section, 0 the top centre line, 0.5 the middle of the flank,
// 1 the bottom centre line. side: +1 the right (+Z) half, -1 the left.
const fr = (x) => x - Math.floor(x);
const tri = (x) => 1 - 4 * Math.abs(fr(x) - 0.5);                  // triangle wave -1..1
const ss = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
export const PATTERNS = {
  // forward-pointing chevrons stacked down the nose, a single big one on the engine cover
  chevron: (u, t) => {
    if (u > 0.5) { const k = fr(u * 6 - t * 1.6); return k < 0.3 ? 1 : k < 0.36 ? 2 : 0; }
    const k = u * 4 - t * 1.6 - 0.5; return k > 0 && k < 0.45 ? 1 : 0;
  },
  // left and right halves in different colours, split along the centre line by a third-colour seam
  split: (u, t, side) => (t < 0.035 ? 2 : side > 0 ? 0 : 1),
  // a wide diagonal sash from the nose-top sweeping back and down, edged in the third colour
  sash: (u, t) => { const d = Math.abs(u - 0.62 + t * 0.55); return d < 0.085 ? 1 : d < 0.11 ? 2 : 0; },
  // twin stripes nose to tail either side of the centre line, a thin third-colour line between them
  twin: (u, t) => (t > 0.07 && t < 0.15 ? 1 : t < 0.025 ? 2 : 0),
  // a fade from the main colour at the nose to the accent at the tail, a third-colour line low on the flank
  fade: (u, t) => (Math.abs(t - 0.66) < 0.018 ? 2 : ss(0.25, 0.75, 1 - u + (t - 0.5) * 0.25)),
  // hoops round the body
  hoops: (u) => { const k = fr(u * 5 + 0.1); return k < 0.2 ? 1 : k < 0.26 ? 2 : 0; },
  // a checker block on the flank behind the cockpit and a small checker on the nose top
  checker: (u, t) => {
    const chk = (a, b) => ((Math.floor(a) + Math.floor(b)) & 1 ? 1 : 2);
    if (u > 0.14 && u < 0.5 && t > 0.3 && t < 0.72) return chk(u * 30, t * 18);
    if (u > 0.62 && u < 0.86 && t < 0.07) return chk(u * 50, t * 60);
    return 0;
  },
  // a lightning zigzag flash along the flank and a small zigzag down the top
  bolt: (u, t) => {
    const z = 0.5 + 0.13 * tri(u * 4.5), d = Math.abs(t - z);
    if (d < 0.055) return 1; if (d < 0.08) return 2;
    return Math.abs(t - 0.045 * Math.abs(tri(u * 7))) < 0.02 ? 1 : 0;
  },
  // one bold side panel for the number, outlined in the third colour, and a third-colour spine
  panel: (u, t) => {
    const du = Math.abs(u - 0.45) / 0.17, dt = Math.abs(t - 0.5) / 0.22, r = Math.max(du, dt);
    return r < 1 ? 1 : r < 1.14 ? 2 : t < 0.03 ? 2 : 0;
  },
  // half and half: the top in the main colour, the lower half in the accent, a third-colour line between
  tophalf: (u, t) => (t < 0.44 ? (u > 0.9 && t < 0.2 ? 1 : 0) : t < 0.48 ? 2 : 1),
  // a forward arrow along each flank (shaft then head) and an accent spine over the nose
  arrow: (u, t) => {
    const d = Math.abs(t - 0.5);
    const inA = (u > 0.12 && u < 0.66 && d < 0.075) || (u >= 0.66 && u < 0.9 && d < 0.2 * (0.9 - u) / 0.24);
    const inB = (u > 0.1 && u < 0.68 && d < 0.1) || (u >= 0.64 && u < 0.93 && d < 0.24 * (0.93 - u) / 0.27);
    if (inA) return 1; if (inB) return 2;
    return u > 0.5 && t < 0.04 ? 1 : 0;
  },
  // a wave: accent below a sine line along the flank, a third-colour crest line
  wave: (u, t) => { const b = 0.5 + 0.11 * Math.sin(u * Math.PI * 5); return Math.abs(t - b) < 0.025 ? 2 : t > b ? 1 : 0; },
};
export const PATTERN_IDS = Object.keys(PATTERNS);

// ---------- helmet patterns (helmet canvas: x 0 back, 0.25 right, 0.5 front, 0.75 left; y 0 top .. 1 bottom) ----------
export const HELMET_PATTERNS = ['stripe', 'star', 'halo', 'split', 'dots', 'chevron', 'quarters', 'diagonal', 'crown', 'fade', 'zigzag', 'rings'];
export const VISORS = {
  smoke: { color: 0x0b1116, rough: 0.05, metal: 0.6 },
  gold: { color: 0xc89a1e, rough: 0.08, metal: 1 },
  blue: { color: 0x1d5ad8, rough: 0.06, metal: 0.9 },       // blue iridium
  clear: { color: 0x4a5a66, rough: 0.03, metal: 0.2 },
  red: { color: 0xc8341f, rough: 0.06, metal: 0.9 },        // red iridium
  green: { color: 0x22a05a, rough: 0.06, metal: 0.9 },
  silver: { color: 0xc4c9cf, rough: 0.05, metal: 1 },
  violet: { color: 0x6b3fd8, rough: 0.06, metal: 0.9 },
};

// ---------- number styles: plate shape x font ----------
export const PLATES = ['round', 'circle', 'square', 'shield', 'hex', 'diamond', 'oval', 'slant', 'tab', 'none', 'bar', 'ring'];
export const FONTS = {
  sansItalic: { family: 'sans-serif', weight: 900, italic: true, sx: 1 },
  serif: { family: 'Georgia, "Times New Roman", serif', weight: 900, italic: false, sx: 1 },
  mono: { family: '"Courier New", monospace', weight: 700, italic: false, sx: 1.05 },
  block: { family: 'Impact, "Arial Black", sans-serif', weight: 900, italic: false, sx: 0.9 },
  round: { family: '"Trebuchet MS", Verdana, sans-serif', weight: 700, italic: false, sx: 1 },
  condensed: { family: '"Arial Narrow", "Helvetica Neue", sans-serif', weight: 800, italic: false, sx: 0.72 },
  serifItalic: { family: 'Georgia, serif', weight: 700, italic: true, sx: 1 },
  wide: { family: 'Verdana, sans-serif', weight: 900, italic: false, sx: 1.18 },
};

// ---------- the twelve entries (DRIVERS order in main.js) ----------
// skin / hair colours are ordinary human ranges; styles: buzz, short, curly, long, bun, bald, pony
export const ROSTER = [
  { number: 7, team: 'Aqualis Racing', main: 0x0fb5a6, accent: 0xf4f4f4, third: 0x0b2a4a, pattern: 'wave',
    number_: { plate: 'round', font: 'sansItalic', plateCol: 'light', ink: 'third' },
    helmet: { base: 0xf5f5f2, second: 0x0b2a4a, third: 0x0fb5a6, pattern: 'halo', visor: 'blue' },
    parts: { endplate: 0, rim: 0xf4f4f4, letter: 0x3fe6d6, mirror: 0xf4f4f4, airbox: 0x0b2a4a, halo: 0x0fb5a6, tcam: 0x111111 },
    person: { skin: 0x5a3825, hair: 0x121010, hairStyle: 'buzz', height: 1.04, build: 1.08, face: [0.94, 1.08] } },
  { number: 12, team: 'Nordhav Racing', main: 0x5b9bff, accent: 0x0e1a33, third: 0xffffff, pattern: 'split',
    number_: { plate: 'circle', font: 'round', plateCol: 'light', ink: 'accent' },
    helmet: { base: 0x5b9bff, second: 0xffffff, third: 0x0e1a33, pattern: 'split', visor: 'silver' },
    parts: { endplate: 1, rim: 0x5b9bff, letter: 0xffffff, mirror: 0x0e1a33, airbox: 0x0e1a33, halo: 0x0f1114, tcam: 0xffd400 },
    person: { skin: 0xf1d2bd, hair: 0xd9b36a, hairStyle: 'pony', height: 0.98, build: 0.92, face: [0.88, 1.12] } },
  { number: 19, team: 'Norvel GP', main: 0x1c3aa8, accent: 0xffc72c, third: 0xffffff, pattern: 'chevron',
    number_: { plate: 'shield', font: 'serif', plateCol: 'accent', ink: 'main' },
    helmet: { base: 0x1c3aa8, second: 0xffc72c, third: 0xffffff, pattern: 'chevron', visor: 'gold' },
    parts: { endplate: 2, rim: 0xffc72c, letter: 0xffc72c, mirror: 0xffc72c, airbox: 0x1c3aa8, halo: 0xffc72c, tcam: 0xffc72c },
    person: { skin: 0xe8c3a0, hair: 0x3b2a20, hairStyle: 'curly', height: 0.99, build: 1.0, face: [0.92, 1.05] } },
  { number: 21, team: 'Akoma GP', main: 0x8c6434, accent: 0xf3e2c0, third: 0x2b1a10, pattern: 'checker',
    number_: { plate: 'hex', font: 'block', plateCol: 'light', ink: 'third' },
    helmet: { base: 0x1f6b3a, second: 0xf3e2c0, third: 0x8c6434, pattern: 'dots', visor: 'green' },
    parts: { endplate: 0, rim: 0x8c6434, letter: 0xf3e2c0, mirror: 0xf3e2c0, airbox: 0xf3e2c0, halo: 0x2b1a10, tcam: 0x8c6434 },
    person: { skin: 0x3f2718, hair: 0x0f0b09, hairStyle: 'bald', height: 1.06, build: 1.12, face: [0.96, 1.02] } },
  { number: 28, team: 'Hoshiro Works', main: 0xea3f9e, accent: 0x111111, third: 0xffffff, pattern: 'bolt',
    number_: { plate: 'slant', font: 'condensed', plateCol: 'dark', ink: 'main' },
    helmet: { base: 0x141414, second: 0xea3f9e, third: 0xffffff, pattern: 'zigzag', visor: 'red' },
    parts: { endplate: 1, rim: 0xea3f9e, letter: 0xea3f9e, mirror: 0x111111, airbox: 0x111111, halo: 0xea3f9e, tcam: 0x111111 },
    person: { skin: 0xeccfb3, hair: 0x101014, hairStyle: 'short', height: 0.95, build: 0.94, face: [0.9, 1.0] } },
  { number: 36, team: 'Cedrus Racing', main: 0xcc1420, accent: 0xf4f4f4, third: 0x0f6b3a, pattern: 'sash',
    number_: { plate: 'square', font: 'wide', plateCol: 'light', ink: 'main' },
    helmet: { base: 0xcc1420, second: 0xf4f4f4, third: 0x0f6b3a, pattern: 'star', visor: 'smoke' },
    parts: { endplate: 2, rim: 0xf4f4f4, letter: 0xf4f4f4, mirror: 0xf4f4f4, airbox: 0xcc1420, halo: 0x0f1114, tcam: 0x0f6b3a },
    person: { skin: 0xc9956a, hair: 0x1c1412, hairStyle: 'short', height: 1.01, build: 1.0, face: [0.95, 1.1] } },
  { number: 42, team: 'Verdanta Racing', main: 0x74cc2a, accent: 0x0f3b24, third: 0xffffff, pattern: 'twin',
    number_: { plate: 'diamond', font: 'sansItalic', plateCol: 'dark', ink: 'main' },
    helmet: { base: 0x74cc2a, second: 0x0f3b24, third: 0xffffff, pattern: 'stripe', visor: 'clear' },
    parts: { endplate: 0, rim: 0x0f3b24, letter: 0x74cc2a, mirror: 0x0f3b24, airbox: 0x74cc2a, halo: 0x74cc2a, tcam: 0xffffff },
    person: { skin: 0xb07850, hair: 0x2a1c14, hairStyle: 'curly', height: 0.97, build: 1.04, face: [1.0, 1.0] } },
  { number: 58, team: 'Suryan Motorsport', main: 0xf2c800, accent: 0x7a1030, third: 0xff7a1a, pattern: 'fade',
    number_: { plate: 'oval', font: 'serifItalic', plateCol: 'accent', ink: 'main' },
    helmet: { base: 0x6a0f3a, second: 0xf2c800, third: 0xff7a1a, pattern: 'rings', visor: 'gold' },
    parts: { endplate: 1, rim: 0x7a1030, letter: 0xf2c800, mirror: 0x7a1030, airbox: 0x7a1030, halo: 0x0f1114, tcam: 0xf2c800 },
    person: { skin: 0x8a5a3a, hair: 0x0e0b0a, hairStyle: 'short', height: 1.02, build: 0.98, face: [0.9, 1.14] } },
  { number: 64, team: 'Morava Corse', main: 0x7a3fd6, accent: 0xf0f0f0, third: 0xff8fd0, pattern: 'hoops',
    number_: { plate: 'tab', font: 'mono', plateCol: 'light', ink: 'main' },
    helmet: { base: 0xff8fd0, second: 0x7a3fd6, third: 0xf0f0f0, pattern: 'quarters', visor: 'violet' },
    parts: { endplate: 2, rim: 0xff8fd0, letter: 0xff8fd0, mirror: 0xf0f0f0, airbox: 0xf0f0f0, halo: 0x7a3fd6, tcam: 0xff8fd0 },
    person: { skin: 0xf3d9c6, hair: 0x7f3a1c, hairStyle: 'long', height: 0.96, build: 0.9, face: [0.88, 1.08] } },
  { number: 71, team: 'Andesta Corse', main: 0xf0f0f0, accent: 0xff4f5e, third: 0x1f2a44, pattern: 'tophalf',
    number_: { plate: 'none', font: 'block', plateCol: 'none', ink: 'third' },
    helmet: { base: 0x16c7d6, second: 0xff4f5e, third: 0xf0f0f0, pattern: 'diagonal', visor: 'red' },
    parts: { endplate: 0, rim: 0xff4f5e, letter: 0xff4f5e, mirror: 0xff4f5e, airbox: 0x1f2a44, halo: 0xff4f5e, tcam: 0x1f2a44 },
    person: { skin: 0xd8a47c, hair: 0x2a1c14, hairStyle: 'bun', height: 0.99, build: 0.95, face: [0.93, 1.03] } },
  { number: 86, team: 'Hanul Motorsport', main: 0x232428, accent: 0xc6f432, third: 0xb8bec8, pattern: 'panel',
    number_: { plate: 'bar', font: 'wide', plateCol: 'accent', ink: 'main' },
    helmet: { base: 0x7a3fd6, second: 0x232428, third: 0xc6f432, pattern: 'crown', visor: 'smoke' },
    parts: { endplate: 1, rim: 0xc6f432, letter: 0xc6f432, mirror: 0xc6f432, airbox: 0xc6f432, halo: 0x232428, tcam: 0xc6f432 },
    person: { skin: 0xf0cfae, hair: 0x18181c, hairStyle: 'short', height: 1.0, build: 0.97, face: [0.95, 0.98] } },
  { number: 93, team: 'Ember Works', main: 0xff6a13, accent: 0x161616, third: 0xffd400, pattern: 'arrow', player: true,
    number_: { plate: 'ring', font: 'sansItalic', plateCol: 'light', ink: 'accent' },
    helmet: { base: 0xffd400, second: 0x161616, third: 0xff6a13, pattern: 'fade', visor: 'blue' },
    parts: { endplate: 2, rim: 0xff6a13, letter: 0xffd400, mirror: 0x161616, airbox: 0x161616, halo: 0xff6a13, tcam: 0xffd400 },
    person: { skin: 0xd2a07a, hair: 0x3a2618, hairStyle: 'short', height: 1.0, build: 1.0, face: [0.92, 1.06] } },
];
export const ROSTER_BY_NUMBER = new Map(ROSTER.map((r) => [r.number, r]));

// Copy the roster colours onto the DRIVERS livery objects (main.js) and attach the identity, so everything that
// reads livery.main / accent / helmet (minimap, sparks, crowd flags, pit crew) follows the identity table.
export function applyIdentity(drivers) {
  for (const d of drivers) {
    const r = ROSTER_BY_NUMBER.get(d.livery?.number);
    if (!r) continue;
    Object.assign(d.livery, { main: r.main, accent: r.accent, third: r.third, helmet: r.helmet.base });
  }
  return drivers;
}

// ---------- identity lookup (any livery: a roster entry by number, else derived from its colours) ----------
const hash = (n) => { let h = (n >>> 0) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
export const luma = (c) => (((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114) / 255;
const cache = new Map();
export function identityOf(livery = {}) {
  const main = livery.main ?? 0xff6a13, accent = livery.accent ?? 0x161616;
  const key = `${livery.number ?? ''}|${main}|${accent}|${livery.helmet ?? ''}`;
  let id = cache.get(key);
  if (id) return id;
  const r = ROSTER_BY_NUMBER.get(livery.number);
  if (r) {
    id = { key, number: r.number, team: r.team, pattern: r.pattern, main, accent, third: livery.third ?? r.third,
      num: r.number_, helmet: { ...r.helmet, base: livery.helmet ?? r.helmet.base }, parts: r.parts, person: r.person };
  } else {   // a livery not in the roster (tests, ghosts of old saves): a stable identity from its colours
    const h = hash(main * 31 + accent + (livery.helmet || 0));
    const third = luma(main) > 0.5 ? 0x15161a : 0xf4f4f0;
    const helmetBase = livery.helmet ?? accent;
    id = { key, number: livery.number || [7, 12, 19, 21, 28, 36, 42, 58, 64, 71, 86, 93][h % 12], team: '', pattern: PATTERN_IDS[h % PATTERN_IDS.length],
      main, accent, third, num: { plate: PLATES[(h >>> 4) % PLATES.length], font: Object.keys(FONTS)[(h >>> 8) % 8], plateCol: 'light', ink: 'main' },
      helmet: { base: helmetBase, second: main, third, pattern: HELMET_PATTERNS[(h >>> 12) % HELMET_PATTERNS.length], visor: Object.keys(VISORS)[(h >>> 16) % 8] },
      parts: { endplate: (h >>> 20) % 3, rim: accent, letter: 0xd8d8d8, mirror: main, airbox: main, halo: 0x1a1c20, tcam: 0x1a1c20 },
      person: { skin: 0xc68c62, hair: 0x2a1c14, hairStyle: 'short', height: 1, build: 1, face: [0.92, 1.05] } };
  }
  cache.set(key, id);
  return id;
}

// ---------- colour helpers ----------
export const hexCss = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const rgbOf = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mixRgb = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
// OKLab (Björn Ottosson): perceptual distance for the colour checks (ΔE = 100 x Euclidean distance)
export function oklab(c) {
  const lin = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgbOf(c).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363137374 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const deltaE = (a, b) => { const p = oklab(a), q = oklab(b); return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

// ---------- pattern rasteriser ----------
// Fills the canvas rectangle (x0, y0, w, h) with the team pattern. uvAt(px, py) -> [u, v] (loft UVs, v 0.5 top)
// or null to leave a pixel alone. Colours: main / accent / third. Runs once per team texture.
export function paintPattern(ctx, id, x0, y0, w, h, uvAt, patternId = id.pattern) {
  const f = PATTERNS[patternId] || PATTERNS.twin;
  const C = [rgbOf(id.main), rgbOf(id.accent), rgbOf(id.third)];
  const img = ctx.getImageData?.(x0, y0, w, h), D = img?.data;
  if (!D || D.length < w * h * 4) { ctx.fillStyle = hexCss(id.main); ctx.fillRect(x0, y0, w, h); return; }   // a stub canvas (tests)
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const uv = uvAt(x0 + px + 0.5, y0 + py + 0.5);
    if (!uv) continue;
    const [u, v] = uv, t = Math.min(1, Math.abs(v - 0.5) * 2), side = v < 0.5 ? 1 : -1;
    const k = f(u, t, side);
    const col = k >= 2 ? C[2] : k >= 1 ? C[1] : k <= 0 ? C[0] : mixRgb(C[0], C[1], k);
    const o = (py * w + px) * 4;
    D[o] = col[0]; D[o + 1] = col[1]; D[o + 2] = col[2]; D[o + 3] = 255;
  }
  ctx.putImageData(img, x0, y0);
}
// Which colour the pattern puts at (u, t, side): for tests and the HUD chip (no canvas needed).
export const patternAt = (id, u, t, side = 1) => (PATTERNS[id.pattern] || PATTERNS.twin)(u, t, side);

// ---------- race number plates ----------
const colOf = (id, which) => (which === 'light' ? 0xf5f5f2 : which === 'dark' ? 0x141518 : which === 'main' ? id.main
  : which === 'accent' ? id.accent : which === 'third' ? id.third : null);
function platePath(x, shape, w, h) {
  const a = w / 2, b = h / 2;
  x.beginPath();
  switch (shape) {
    case 'circle': case 'ring': x.arc(0, 0, Math.min(a, b), 0, Math.PI * 2); break;
    case 'oval': x.ellipse(0, 0, a, b, 0, 0, Math.PI * 2); break;
    case 'square': x.rect(-a, -b, w, h); break;
    case 'shield': x.moveTo(-a, -b); x.lineTo(a, -b); x.lineTo(a, b * 0.2); x.quadraticCurveTo(a * 0.7, b * 0.8, 0, b); x.quadraticCurveTo(-a * 0.7, b * 0.8, -a, b * 0.2); x.closePath(); break;
    case 'hex': for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3; x.lineTo(Math.cos(an) * a, Math.sin(an) * b * 1.1); } x.closePath(); break;
    case 'diamond': x.moveTo(0, -b); x.lineTo(a, 0); x.lineTo(0, b); x.lineTo(-a, 0); x.closePath(); break;
    case 'slant': x.moveTo(-a + h * 0.35, -b); x.lineTo(a, -b); x.lineTo(a - h * 0.35, b); x.lineTo(-a, b); x.closePath(); break;
    case 'tab': x.moveTo(-a, -b); x.lineTo(a - h * 0.3, -b); x.lineTo(a, -b + h * 0.3); x.lineTo(a, b); x.lineTo(-a + h * 0.3, b); x.lineTo(-a, b - h * 0.3); x.closePath(); break;
    case 'bar': x.rect(-a, -b * 0.7, w, h * 0.7); break;
    default: x.roundRect(-a, -b, w, h, h * 0.24);
  }
}
// Draw a number plate centred at the current origin in a w x h box (no transforms reset).
export function drawNumber(x, id, num, w, h) {
  const st = id.num, F = FONTS[st.font] || FONTS.sansItalic;
  const plate = colOf(id, st.plateCol), ink0 = colOf(id, st.ink) ?? id.main;
  // keep the numerals readable on their plate (or on the body when there is none)
  const back = plate ?? id.main;
  const ink = deltaE(ink0, back) > 30 ? ink0 : luma(back) > 0.55 ? 0x141518 : 0xf5f5f2;
  const shape = st.plate === 'circle' || st.plate === 'ring' ? 'circle' : st.plate;
  const pw = shape === 'circle' ? h : w, ph = h;
  if (st.plate !== 'none') {
    x.fillStyle = hexCss(plate); platePath(x, shape, pw, ph); x.fill();
    x.lineWidth = Math.max(2, h * 0.07);
    x.strokeStyle = hexCss(st.plate === 'ring' ? id.accent : deltaE(id.accent, plate) > 25 ? id.accent : id.third);
    if (st.plate === 'ring' || st.plate === 'hex' || st.plate === 'shield' || st.plate === 'diamond' || st.plate === 'tab') x.stroke();
  }
  const str = String(num);
  const size = Math.round(h * (st.plate === 'diamond' ? 0.5 : st.plate === 'circle' || st.plate === 'ring' ? 0.58 : 0.72));
  x.font = `${F.italic ? 'italic ' : ''}${F.weight} ${size}px ${F.family}`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const mw = x.measureText(str).width * F.sx, room = (shape === 'circle' ? h : w) * (st.plate === 'diamond' ? 0.55 : 0.82);
  x.save(); x.scale(F.sx * Math.min(1, room / Math.max(1, mw)), 1);
  if (st.plate === 'none') {   // outlined numerals straight on the body
    x.lineJoin = 'round'; x.lineWidth = Math.max(3, size * 0.16); x.strokeStyle = hexCss(luma(ink) > 0.5 ? 0x141518 : 0xf5f5f2);
    x.strokeText(str, 0, size * 0.04);
  }
  x.fillStyle = hexCss(ink); x.fillText(str, 0, size * 0.04);
  x.restore();
}

// ---------- shared textures and materials (built once per team) ----------
const hasDoc = () => typeof document !== 'undefined';
const TEX = new Map(), MATS = new Map();
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function toTex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
export function cached(key, make) {   // a texture (or null in Node) per key, shared by every vehicle
  if (TEX.has(key)) return TEX.get(key);
  const t = hasDoc() ? make() : null;
  TEX.set(key, t);
  return t;
}

// Number decal (transparent around the plate): one texture per team and size.
export function numberTexture(livery, w = 256, h = 160) {
  const id = identityOf(livery);
  return cached(`num|${id.key}|${w}x${h}`, () => {
    const [c, x] = canvas(w, h);
    x.translate(w / 2, h / 2); drawNumber(x, id, id.number, w * 0.86, h * 0.84);
    return toTex(c);
  });
}

// Helmet shell texture (SphereGeometry UVs). Also holds a swatch of the second colour at HELMET_UV_SECOND for
// small parts baked onto the same material (spoiler, chin bar).
export const HELMET_UV_SECOND = [0.02, 0.03];
function drawHelmet(x, id, W, H) {
  const hm = id.helmet, A = hexCss(hm.base), B = hexCss(hm.second), Cc = hexCss(hm.third);
  x.fillStyle = A; x.fillRect(0, 0, W, H);
  const X = (u) => u * W, Y = (v) => v * H;
  x.fillStyle = B;
  switch (hm.pattern) {
    case 'stripe':   // a wide centre stripe front to back with thin pinstripes
      for (const u of [0.5, 0]) { x.fillRect(X(u - 0.04), 0, X(0.08), Y(0.75)); }
      x.fillStyle = Cc; for (const u of [0.445, 0.545, -0.055, 0.045, 0.945]) x.fillRect(X(u), 0, X(0.012), Y(0.75));
      break;
    case 'star': {   // a big star on each side and the back, a second-colour brow band
      const star = (cx, cy, r) => { x.beginPath(); for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; x.lineTo(cx + Math.cos(an) * rr * 0.55, cy + Math.sin(an) * rr); } x.closePath(); x.fill(); };
      for (const u of [0.25, 0.75, 0.0, 1.0]) star(X(u), Y(0.42), Y(0.17));
      x.fillStyle = Cc; x.fillRect(0, Y(0.62), W, Y(0.05));
      break;
    }
    case 'halo':   // a ring round the crown and a band at the chin line
      x.fillRect(0, Y(0.2), W, Y(0.1)); x.fillStyle = Cc; x.fillRect(0, Y(0.3), W, Y(0.025)); x.fillRect(0, Y(0.66), W, Y(0.06));
      break;
    case 'split':   // left half base, right half second, a third-colour seam over the top
      x.fillRect(X(0.0), 0, X(0.5), H); x.fillStyle = Cc; x.fillRect(X(0.485), 0, X(0.03), H); x.fillRect(X(-0.015), 0, X(0.03), H); x.fillRect(X(0.985), 0, X(0.03), H);
      break;
    case 'dots':   // polka dots in two sizes
      for (let j = 0; j < 5; j++) for (let i = 0; i < 12; i++) {
        const cx = X((i + (j % 2) * 0.5) / 12), cy = Y(0.14 + j * 0.13), r = Y(j % 2 ? 0.035 : 0.05);
        x.fillStyle = j % 2 ? Cc : B; x.beginPath(); x.ellipse(cx, cy, r * 0.8, r, 0, 0, Math.PI * 2); x.fill();
      }
      break;
    case 'chevron':   // chevrons pointing forward over the top, from the forehead back
      for (let k = 0; k < 4; k++) {
        x.fillStyle = k % 2 ? Cc : B; const y0 = Y(0.08 + k * 0.1);
        x.beginPath(); x.moveTo(0, y0 + Y(0.2)); x.lineTo(X(0.5), y0); x.lineTo(W, y0 + Y(0.2)); x.lineTo(W, y0 + Y(0.26)); x.lineTo(X(0.5), y0 + Y(0.06)); x.lineTo(0, y0 + Y(0.26)); x.closePath(); x.fill();
      }
      break;
    case 'quarters':   // four quarters, alternate colours
      x.fillRect(X(0.0), 0, X(0.25), H); x.fillRect(X(0.5), 0, X(0.25), H);
      x.fillStyle = Cc; for (const u of [0, 0.25, 0.5, 0.75]) x.fillRect(X(u) - 2, 0, 4, H);
      break;
    case 'diagonal':   // diagonal bands wrapping round
      for (let k = -4; k < 8; k++) {
        x.fillStyle = k % 2 ? Cc : B; x.beginPath(); const u0 = X(k * 0.14);
        x.moveTo(u0, 0); x.lineTo(u0 + X(0.07), 0); x.lineTo(u0 + X(0.37), H); x.lineTo(u0 + X(0.3), H); x.closePath(); x.fill();
      }
      break;
    case 'crown':   // the top in the second colour with a jagged third-colour edge
      x.fillRect(0, 0, W, Y(0.3)); x.fillStyle = Cc;
      x.beginPath(); x.moveTo(0, Y(0.3)); for (let i = 0; i <= 24; i++) x.lineTo(X(i / 24), Y(i % 2 ? 0.38 : 0.3)); x.lineTo(W, Y(0.3)); x.closePath(); x.fill();
      break;
    case 'fade': {   // a vertical fade from the second colour on top to the base lower down, a third-colour band
      const g = x.createLinearGradient(0, 0, 0, Y(0.65)); g.addColorStop(0, B); g.addColorStop(0.45, B); g.addColorStop(1, A);
      x.fillStyle = g; x.fillRect(0, 0, W, Y(0.65)); x.fillStyle = Cc; x.fillRect(0, Y(0.6), W, Y(0.04));
      break;
    }
    case 'zigzag':   // a zigzag band round the helmet
      x.beginPath(); x.moveTo(0, Y(0.35));
      for (let i = 0; i <= 16; i++) x.lineTo(X(i / 16), Y(i % 2 ? 0.28 : 0.42));
      for (let i = 16; i >= 0; i--) x.lineTo(X(i / 16), Y(i % 2 ? 0.4 : 0.54));
      x.closePath(); x.fill(); x.fillStyle = Cc; x.fillRect(0, 0, W, Y(0.08));
      break;
    case 'rings':   // concentric rings seen from above
      for (let k = 0; k < 4; k++) { x.fillStyle = k % 2 ? Cc : B; x.fillRect(0, Y(0.06 + k * 0.12), W, Y(0.055)); }
      break;
  }
  // visor seal (dark) and the swatch of the second colour for small parts
  x.fillStyle = hexCss(hm.second); x.fillRect(0, Y(0.94), X(0.08), Y(0.06));
}
export function helmetTexture(livery, size = 256) {
  const id = identityOf(livery);
  return cached(`helm|${id.key}|${size}`, () => { const [c, x] = canvas(size, size / 2); drawHelmet(x, id, size, size / 2); return toTex(c); });
}
// One helmet material per team (shared by every vehicle and the podium), lacquered, the sky in its reflection.
export function helmetMaterial(livery, size = 256) {
  const id = identityOf(livery), key = `helmM|${id.key}|${size}`;
  if (MATS.has(key)) return MATS.get(key);
  const map = helmetTexture(livery, size);
  const m = useSkyEnv(new THREE.MeshPhysicalMaterial({ color: map ? 0xffffff : id.helmet.base, map, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06 }), 0.8);
  m.userData.shared = true;
  MATS.set(key, m);
  return m;
}
export function visorMaterial(livery) {
  const id = identityOf(livery), v = VISORS[id.helmet.visor] || VISORS.smoke, key = `visor|${id.helmet.visor}`;
  if (MATS.has(key)) return MATS.get(key);
  const m = useSkyEnv(new THREE.MeshStandardMaterial({ color: v.color, roughness: v.rough, metalness: v.metal }), 1.2);
  m.userData.shared = true;
  MATS.set(key, m);
  return m;
}

// Race suit (podium figure, capsule UVs: u round the body, v up it): the team pattern, one texture per team.
export function suitTexture(livery, size = 128) {
  const id = identityOf(livery);
  return cached(`suit|${id.key}|${size}`, () => {
    const [c, x] = canvas(size, size);
    // u round the body: 0.25 / 0.75 the sides; height (v) as the pattern's u, so stripes and bands run as on the car
    paintPattern(x, id, 0, 0, size, size, (px, py) => {
      const a = px / size, up = 1 - py / size;
      return [0.15 + up * 0.75, a];
    });
    return toTex(c);
  });
}

// ---------- HUD chip ----------
const PLATE_CSS = {
  round: 'border-radius:3px', circle: 'border-radius:50%', square: 'border-radius:0', shield: 'border-radius:1px 1px 7px 7px',
  hex: 'clip-path:polygon(18% 0,82% 0,100% 50%,82% 100%,18% 100%,0 50%)', diamond: 'clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)',
  oval: 'border-radius:50%/50%', slant: 'clip-path:polygon(22% 0,100% 0,78% 100%,0 100%)', tab: 'clip-path:polygon(0 0,80% 0,100% 30%,100% 100%,20% 100%,0 70%)',
  none: '', bar: 'border-radius:0', ring: 'border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--ring)',
};
export function chipParts(livery) {
  const id = identityOf(livery), st = id.num, F = FONTS[st.font] || FONTS.sansItalic;
  const plate = colOf(id, st.plateCol), back = plate ?? id.main, ink0 = colOf(id, st.ink) ?? id.main;
  const ink = deltaE(ink0, back) > 30 ? ink0 : luma(back) > 0.55 ? 0x141518 : 0xf5f5f2;
  const bg = `linear-gradient(90deg,${hexCss(id.main)} 0 34%,${hexCss(id.accent)} 34% 52%,${hexCss(id.main)} 52%)`;
  const plateCss = `display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:12px;padding:0 1px;margin-left:5px;` +
    `background:${plate == null ? 'transparent' : hexCss(plate)};color:${hexCss(ink)};${PLATE_CSS[st.plate] || ''};--ring:${hexCss(id.accent)};` +
    `font:${F.italic ? 'italic ' : ''}${F.weight} 10px/1 ${F.family.replace(/"/g, "'")};letter-spacing:0;` +
    (st.plate === 'none' ? `text-shadow:0 0 2px ${hexCss(luma(ink) > 0.5 ? 0x141518 : 0xf5f5f2)};` : '');
  return { id, bg, plateCss, number: id.number };
}
const chipBox = 'display:inline-flex;align-items:center;width:24px;height:14px;box-sizing:border-box;overflow:hidden;';
// The chip as HTML (cls: the element's class, e.g. 'c' in the tower or 'dot' in result tables)
export function chipHtml(livery, cls = 'c') {
  const p = chipParts(livery);
  return `<span class="${cls} chip" style="${chipBox}background:${p.bg}" title="#${p.number}"><b style="${p.plateCss}">${p.number}</b></span>`;
}
// Repaint an existing chip element in place (the interval rows reuse theirs)
export function paintChip(el, livery) {
  if (!el) return;
  const p = chipParts(livery);
  el.style.cssText = `${chipBox}background:${p.bg}`;
  el.title = `#${p.number}`;
  el.innerHTML = `<b style="${p.plateCss}">${p.number}</b>`;
}
